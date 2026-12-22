import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { explain, type Explanations, type RaceEvent } from '@shift-scheduler/engine';
import type { Found } from '@shift-scheduler/engine';
import type { RuleSet, WeekInput } from '@shift-scheduler/shared';
import { BoardGrid, Sheet } from '../board/BoardGrid';
import { Alert, ChevronEnd, ChevronStart, CircleAlert, Clipboard, Cup, MoonSun, Sparkles } from '../board/icons';
import PublishPanel from '../board/PublishPanel';
import { UnfilledPanel, ValidationPanel } from '../board/Notes';
import { CodeLine, codeText, namesFor } from '../board/texts';
import { addDays, assignKey, buildView, fromEngine, sundayOnOrBefore, toEngine, withPlaced, type DropResult, type Placed } from '../board/view';
import { fairnessRelation } from '../fairnessCopy';
import { toggleTheme } from '../main-theme';
import { api, ApiFailure, type BoardOverride } from '../setup/api';
import { dayName, Disclaimer, LawText } from '../setup/ui';
import { DemoBar } from '../demo/DemoBar';
import { createSolverClient, type SolveResult } from '../worker/solverClient';
import '../board/board.css';

// Manager week board (E04): the one route that creates the solver worker (AD-15). It reads the saved setup and the
// submitted availability through the board API and saves every change through the validator gate (AD-4).
type Load = 'loading' | 'ready' | 'welcome' | 'incomplete' | 'error';
type Phase = 'idle' | 'drafting' | 'improving' | 'done' | 'error';
type Save = 'idle' | 'saving' | 'saved' | 'failed';
const isSunday = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
const toPlaced = (input: WeekInput): Placed[] => input.week.assignments.map((a) => ({ shift: a.shift, role: a.role, employeeId: a.employeeId, locked: a.locked }));

export default function WeekBoard() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const [sp, setSp] = useSearchParams();
  const today = useMemo(() => new Date(), []);
  const weekStart = isSunday(sp.get('week')) ? sp.get('week')! : sundayOnOrBefore(today);
  const [load, setLoad] = useState<Load>('loading');
  const [input, setInput] = useState<WeekInput | null>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [overrides, setOverrides] = useState<BoardOverride[]>([]);
  const [save, setSave] = useState<Save>('idle');
  const [notice, setNotice] = useState<{ tone: 'danger' | 'warning'; text: string } | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [last, setLast] = useState<RaceEvent | null>(null);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [ex, setEx] = useState<Explanations | null>(null);
  const [jump, setJump] = useState<{ shift: string } | null>(null);
  const [manual, setManual] = useState(false); // the manager chose to fill an empty week by hand
  const jumpTo = useCallback((shift: string) => setJump({ shift }), []);
  const [pending, setPending] = useState<{ res: Extract<DropResult, { kind: 'warn' }>; what: { name: string; shift: string } } | null>(null);
  const [ready, setReady] = useState(false);
  const client = useRef<ReturnType<typeof createSolverClient> | null>(null);

  useEffect(() => { client.current = createSolverClient(() => setReady(true)); return () => client.current?.terminate(); }, []);

  const reload = useCallback(async () => {
    setLoad('loading'); setNotice(null); setResult(null); setLast(null); setPhase('idle'); setManual(false); setJump(null);
    try {
      const r = await api.board(weekStart);
      setInput(r.input); setPlaced(toPlaced(r.input)); setOverrides(r.overrides); setSave('idle'); setLoad('ready');
    } catch (e) {
      setLoad(e instanceof ApiFailure && e.code === 'NO_SESSION' ? 'welcome' : e instanceof ApiFailure && e.code === 'SETUP_INCOMPLETE' ? 'incomplete' : 'error');
    }
  }, [weekStart]);
  useEffect(() => { void reload(); }, [reload]);

  const view = useMemo(() => (input ? buildView(input, placed) : null), [input, placed]);
  // Explanations are the costly part: computed after the board paints, never during a drag.
  useEffect(() => {
    if (!view) return;
    setEx(null);
    const id = setTimeout(() => setEx(explain(view.inst, view.model, toEngine(view.inst, placed))), 60);
    return () => clearTimeout(id);
  }, [view, placed]);

  const names = useMemo(() => (view && input ? namesFor(view, input.business.roles, lang, (d) => dayName(d, lang), input.templates) : null), [view, input, lang]);
  const overrideKeys = useMemo(() => new Set(overrides.map(assignKey)), [overrides]);

  /** Saves through the gate; on any failure the board goes back to what is stored and says what happened. */
  async function commit(next: Placed[], acknowledge: string[]) {
    const before = { placed, overrides };
    setPlaced(next); setSave('saving'); setNotice(null);
    try {
      const r = await api.saveBoard(weekStart, next, acknowledge);
      setOverrides(r.overrides); setSave('saved');
    } catch (e) {
      setPlaced(before.placed); setOverrides(before.overrides); setSave('failed');
      // Name what the server refused: the person and shift at fault may be far from the one just edited.
      const f = e instanceof ApiFailure ? (e.params.violations as Found[] | undefined)?.[0] : undefined;
      const where = f && names ? [f.employeeId && names.name(f.employeeId), ...f.shifts.map((s) => names.shift(s))].filter(Boolean).join(' · ') : '';
      setNotice({ tone: 'danger', text: t(`errors.${e instanceof ApiFailure ? e.code : 'INTERNAL'}`) + (f && input ? ` (${where}: ${codeText(t, input.ruleSet, 'violation', f.code, f.rule)})` : '') });
    }
  }
  const stillFlagged = (next: Placed[]) => overrides.map(assignKey).filter((k) => next.some((a) => assignKey(a) === k));

  function attempt(res: DropResult, what: { name: string; shift: string }) {
    if (!view || !input || !names) return;
    if (res.kind === 'blocked') {
      const f = res.added[0];
      setNotice({ tone: 'danger', text: t('board.notice.blocked', { name: what.name, target: names.shift(what.shift), why: res.reason === 'RULES' && f ? codeText(t, input.ruleSet, 'violation', f.code, f.rule) : t(res.reason === 'NO_SLOT' ? 'board.drop.noSlot' : res.reason === 'ROLE' ? 'board.drop.role' : 'board.drop.same') }) });
      return;
    }
    if (res.kind === 'warn') {
      setPending({ res, what });
      return;
    }
    void commit(res.placed, stillFlagged(res.placed));
  }
  const confirmOverride = () => {
    if (!pending) return;
    const { res } = pending;
    setPending(null);
    void commit(res.placed, [...stillFlagged(res.placed), ...res.touched.map(assignKey)]);
  };
  const remove = (a: Placed) => { const next = placed.filter((x) => assignKey(x) !== assignKey(a)); void commit(next, stillFlagged(next)); };
  const lock = (a: Placed) => { const next = placed.map((x) => (assignKey(x) === assignKey(a) ? { ...x, locked: !x.locked } : x)); void commit(next, stillFlagged(next)); };

  // Arriving from the landing ("Build a schedule"): build the first schedule once, as soon as the board and solver are ready.
  const autoBuilt = useRef(false);
  useEffect(() => {
    if (sp.get('build') !== '1' || autoBuilt.current || load !== 'ready' || !ready || busy || !input || !view) return;
    autoBuilt.current = true;
    setSp((p) => { p.delete('build'); return p; }, { replace: true });
    if (placed.length === 0) void solve();
  });

  async function solve() {
    if (!input || !client.current) return;
    setPhase('drafting'); setLast(null); setResult(null); setNotice(null);
    const keep = placed.filter((a) => a.locked); // manual placements stay (locks); everything else is re-planned
    const inp = withPlaced(input, keep);
    const locked = new Set(keep.map(assignKey));
    const inst = view!.inst;
    let latest: Placed[] = keep;
    try {
      const r = await client.current.solve(inp, (e) => {
        if (e.type === 'draft') setPhase('improving'); else setLast(e);
        latest = fromEngine(inst, e.assignments, locked); setPlaced(latest);
      });
      setResult(r); setPhase('done');
      await commit(latest, overrides.map(assignKey).filter((k) => latest.some((a) => assignKey(a) === k)));
    } catch { setPhase('error'); }
  }

  const other = lang === 'en' ? 'he' : 'en';
  const q = (o: Record<string, string>) => { const n = new URLSearchParams(sp); for (const [k, v] of Object.entries(o)) n.set(k, v); return `?${n}`; };
  const range = (n: number) => new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.parse(`${weekStart}T00:00:00Z`) + n * 86400000));
  const busy = phase === 'drafting' || phase === 'improving';
  const pct = view && view.coverage.total ? Math.round((view.coverage.filled / view.coverage.total) * 100) : 0;
  const ruleSet: RuleSet | null = input?.ruleSet ?? null;

  return (
    <main className="mx-auto max-w-[1400px] pb-16" aria-busy={load === 'loading' || busy}>
      <header className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2 font-display text-xl font-extrabold"><Cup size={26} className="text-primary" /><span>{input?.business.name ?? t('board.title')}</span></div>
        <div className="ms-auto"><DemoBar /></div>
        <nav aria-label={t('board.nav.label')} className="flex items-center gap-1">
          <button type="button" className="grid size-11 place-items-center rounded-full border-[1.5px] border-line-strong bg-surface" aria-label={t('board.nav.prev')} onClick={() => setSp(q({ week: addDays(weekStart, -7) }))}><ChevronStart /></button>
          <h1 className="mx-2 font-display text-xl font-bold" data-testid="week-title"><bdi>{range(0)}</bdi> – <bdi>{range(6)}</bdi></h1>
          <button type="button" className="grid size-11 place-items-center rounded-full border-[1.5px] border-line-strong bg-surface" aria-label={t('board.nav.next')} onClick={() => setSp(q({ week: addDays(weekStart, 7) }))}><ChevronEnd /></button>
        </nav>
        <button type="button" onClick={() => void solve()} disabled={busy || load !== 'ready' || !ready} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-60" data-testid="solve">
          <Sparkles />{busy ? t('board.solving') : placed.length ? t('board.resolve') : t('board.solve')}
        </button>
      </header>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-3 text-sm sm:px-6">
        <Link className="min-h-11 content-center underline" to={`/manager/setup?week=${weekStart}`} data-testid="to-setup">{t('board.toSetup')}</Link>
        <Link className="min-h-11 content-center underline" to={`/manager/links?week=${weekStart}`} data-testid="to-links">{t('landing.toLinks')}</Link>
        <a className="min-h-11 content-center underline" href={q({ lang: other })} lang={other}>{t('setup.langToggle')}</a>
        <button type="button" className="inline-flex min-h-11 items-center gap-1 underline" onClick={() => toggleTheme()} data-testid="theme-toggle"><MoonSun size={18} />{t('board.theme')}</button>
        <span className="text-muted" aria-live="polite">{ready ? '' : t('board.solverLoading')}</span>
      </div>

      {load === 'loading' && (
        <div className="board-grid px-4 sm:px-6" role="status" aria-label={t('board.loading')}>{Array.from({ length: 7 }, (_, i) => <div key={i} className="day-col">{[0, 1, 2].map((j) => <div key={j} className="ticket t-afternoon opacity-50" style={{ minBlockSize: 96 }} />)}</div>)}</div>
      )}
      {load === 'welcome' && <section className="mx-4 rounded-lg border border-line-strong bg-surface p-6 sm:mx-6"><p>{t('board.welcome')}</p><Link className="mt-3 inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-semibold text-on-primary" to="/manager/setup">{t('board.toSetup')}</Link></section>}
      {load === 'incomplete' && <section role="alert" className="mx-4 rounded-lg border-2 border-danger bg-surface p-6 sm:mx-6"><p>{t('errors.SETUP_INCOMPLETE')}</p><Link className="mt-3 inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-semibold text-on-primary" to="/manager/setup">{t('board.toSetup')}</Link></section>}
      {load === 'error' && <section role="alert" className="mx-4 rounded-lg border-2 border-danger bg-surface p-6 sm:mx-6"><p>{t('board.loadFailed')}</p><button type="button" className="mt-3 min-h-11 rounded-md border-2 border-line-strong px-5 font-semibold" onClick={() => void reload()}>{t('board.retry')}</button></section>}

      {load === 'ready' && input && view && names && ruleSet && (
        <div className="space-y-4 px-4 sm:px-6">
          {input.business.operatesOnWeeklyRestDay && (
            <div role="note" className="flex items-start gap-3 rounded-lg border-[1.5px] border-warning bg-surface p-3 text-sm"><Alert className="mt-0.5 text-warning" /><LawText ruleSet={ruleSet} k="restDayWarning" /></div>
          )}

          <div className="space-y-2" data-testid="status">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-live="polite">
              {phase === 'drafting' && <span className="text-muted" data-testid="phase">{t('board.phase.drafting')}</span>}
              {phase === 'improving' && <span className="text-muted" data-testid="phase">{t('board.phase.improving')}</span>}
              {phase === 'done' && last?.type === 'improved' && <span className="improved-in inline-flex items-center gap-1 font-semibold text-success" data-testid="improved">{t('board.improved', { points: Math.round(last.deltaPoints).toLocaleString(), changes: last.changes.length })}</span>}
              {phase === 'done' && last?.type === 'kept' && <span className="text-muted" data-testid="kept" data-reason={last.reason}>{t(`board.kept.${last.reason}`)}</span>}
              {phase === 'error' && <span className="text-danger" role="alert">{t('board.error')}</span>}
              <span className="text-muted" data-testid="save-state">{save === 'saving' ? t('board.saving') : save === 'saved' ? t('board.saved') : ''}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-48 max-w-md flex-1"><div className="meter" role="meter" aria-valuemin={0} aria-valuemax={view.coverage.total} aria-valuenow={view.coverage.filled} aria-label={t('board.coverage.label')}><i style={{ inlineSize: `${pct}%` }} /></div></div>
              <p className="text-sm" data-testid="coverage"><bdi>{view.coverage.filled}/{view.coverage.total}</bdi> {t('board.coverage.text')}{view.coverage.filled < view.coverage.total && <strong className="ms-2 text-danger">{t('board.coverage.missing', { count: view.coverage.total - view.coverage.filled })}</strong>}</p>
            </div>
          </div>

          {placed.length > 0 && <p className="text-sm text-muted" data-testid="edit-hint">{t('board.hint')}</p>}

          <PublishPanel weekStart={weekStart} view={view} ruleSet={ruleSet} names={names} overrides={overrides} assigned={placed.length} busy={busy || save === 'saving'} lang={lang} refresh={`${save}|${placed.length}`} />

          {notice && <p role="alert" className={`flex items-start justify-between gap-3 rounded-lg border-2 bg-surface p-3 text-sm ${notice.tone === 'danger' ? 'border-danger' : 'border-warning'}`} data-testid="notice"><span className="flex items-start gap-2"><CircleAlert className="mt-0.5 shrink-0 text-danger" />{notice.text}</span><button type="button" className="min-h-11 underline" onClick={() => setNotice(null)}>{t('board.close')}</button></p>}

          {placed.length === 0 && phase === 'idle' && !manual && (
            <section className="grid place-items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface p-8 text-center" aria-labelledby="empty-title" data-testid="empty">
              <Clipboard /><h2 id="empty-title" className="font-display text-xl font-semibold">{t('board.empty.title')}</h2>
              <p className="max-w-md text-muted">{t('board.empty.body')}</p>
              <div className="flex flex-wrap justify-center gap-3"><button type="button" onClick={() => void solve()} disabled={!ready} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-60"><Sparkles />{t('board.solve')}</button>
                <button type="button" className="min-h-11 underline" onClick={() => { const first = view.tickets.filter((x) => x.missing > 0).sort((a, b) => a.day - b.day || a.start - b.start)[0]; setManual(true); if (first) jumpTo(first.key); }} data-testid="fill-manually">{t('board.empty.manual')}</button></div>
            </section>
          )}

          {placed.length === 0 && phase === 'idle' && manual && <p className="text-sm font-semibold" role="status" data-testid="manual-hint">{t('board.manualHint')}</p>}

          <BoardGrid view={view} business={input.business} ruleSet={ruleSet} names={names} placed={placed} overrideKeys={overrideKeys} ex={ex} weekStart={weekStart} disabled={save === 'saving' || busy} onAttempt={attempt} onRemove={remove} onLock={lock} jumpTo={jump} today={today.toISOString().slice(0, 10)} />

          <div className="grid gap-4 lg:grid-cols-2">
            <ValidationPanel view={view} ruleSet={ruleSet} names={names} overrideKeys={overrideKeys} onJump={jumpTo} />
            <UnfilledPanel view={view} ruleSet={ruleSet} names={names} ex={ex} onJump={jumpTo} dayName={(d) => dayName(d, lang)} planned={placed.length > 0} />
          </div>
          {pending && (
            <Sheet title={t('board.confirm.title')} onClose={() => setPending(null)}>
              <div className="space-y-3 p-3" data-testid="confirm">
                <p>{t('board.confirm.body', { name: pending.what.name })}</p>
                <ul className="space-y-2 text-sm">{[...new Map(pending.res.added.map((f) => [`${f.code}|${f.rule ?? ''}`, f])).values()].map((f) => <li key={`${f.code}|${f.rule ?? ''}`} className="rounded-md border border-warning p-2"><CodeLine t={t} ruleSet={ruleSet} kind="violation" code={f.code} rule={f.rule} /></li>)}</ul>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="min-h-11 rounded-md bg-primary px-5 font-semibold text-on-primary" onClick={confirmOverride} data-testid="confirm-keep">{t('board.confirm.keep')}</button>
                  <button type="button" className="min-h-11 rounded-md border-2 border-line-strong px-5 font-semibold" onClick={() => setPending(null)}>{t('board.confirm.cancel')}</button>
                </div>
              </div>
            </Sheet>
          )}
          {result && result.fairness.length > 0 && <FairnessNotes lines={result.fairness} />}
          <footer className="space-y-2 border-t border-line pt-3"><Disclaimer /></footer>
        </div>
      )}
    </main>
  );
}

/** OKR-3: whose fair share was reduced by their availability. Primary text in whole shifts; exact share in the details. */
function FairnessNotes({ lines }: { lines: SolveResult['fairness'] }) {
  const { t } = useTranslation();
  const reduced = lines.filter((l) => l.code === 'FAIR_SHARE_REDUCED_BY_AVAILABILITY');
  return (
    <section data-testid="fairness" aria-labelledby="fairness-title" className="rounded-lg border border-line-strong bg-surface p-4">
      <h2 id="fairness-title" className="font-display text-lg font-semibold">{t('board.fairness.title', { weeks: lines[0]!.weeks })}</h2>
      {reduced.length === 0 ? <p className="text-muted">{t('board.fairness.none')}</p> : (
        <ul className="mt-2 list-disc ps-5">
          {reduced.map((l) => {
            const metric = t(`board.fairness.metric.${l.metric}`);
            const rel = fairnessRelation(l.deviation);
            return (
              <li key={`${l.e}-${l.metric}`} data-testid="fairness-reduced">
                {t('board.fairness.line', { name: l.name, count: l.worked, metric })}{' — '}
                {rel.kind === 'about' ? t('board.fairness.about') : t(`board.fairness.${rel.kind}`, { count: rel.count })}
                <details className="text-sm text-muted">
                  <summary className="cursor-pointer">{t('board.fairness.details')}</summary>
                  <p>{t('board.fairness.exact', { share: l.share.toFixed(1), metric, weeks: l.weeks })}</p>
                  <p>{t(`board.fairness.${l.code}`, { metric, availableWeeks: l.availableWeeks, weeks: l.weeks })}</p>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
