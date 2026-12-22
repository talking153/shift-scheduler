import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { explain, type EngineAssignment, type Explanations, type RaceEvent } from '@shift-scheduler/engine';
import type { Found } from '@shift-scheduler/engine';
import type { RuleSet, WeekInput } from '@shift-scheduler/shared';
import { BoardGrid, Sheet } from '../board/BoardGrid';
import { Alert, Check, ChevronDown, ChevronEnd, ChevronStart, CircleAlert, RoleIcon, roleSign } from '../board/icons';
import { headline, outcomeOf, type Outcome } from '../board/outcome';
import Publish from '../board/PublishPanel';
import { FairnessPanel, UnfilledPanel, ValidationPanel } from '../board/Notes';
import { CodeLine, codeText, namesFor, type Names } from '../board/texts';
import { addDays, assignKey, buildView, fromEngine, mostlyFilled, sundayOnOrBefore, toEngine, withPlaced, type DropResult, type Placed } from '../board/view';
import { api, ApiFailure, logFailure, type BoardOverride } from '../setup/api';
import { dayName, Disclaimer, LawText } from '../setup/ui';
import { useLatest } from '../setup/useLatest';
import { Pop } from '../ui/Pop';
import { TopBar } from '../ui/TopBar';
import { createSolverClient } from '../worker/solverClient';
import '../board/board.css';

// Manager week board (E04): the one route that creates the solver worker (AD-15). It reads the saved setup and the
// submitted availability through the board API and saves every change through the validator gate (AD-4).
type Load = 'loading' | 'ready' | 'welcome' | 'incomplete' | 'error';
type Phase = 'idle' | 'drafting' | 'improving' | 'done' | 'error';
type Save = 'idle' | 'saving' | 'saved' | 'failed';
const isSunday = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
const isoDay = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); // the manager's own calendar day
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
  const [outcome, setOutcome] = useState<Outcome | null>(null); // what the last solve gained over its draft; gone once the board is edited by hand
  const [changed, setChanged] = useState<Map<string, string | null> | null>(null); // the marked names
  const [only, setOnly] = useState<boolean | null>(null); // "only changes"; null until first used, so the marker strokes play once
  const clearMarks = () => { setChanged(null); setOnly(null); };
  const [ex, setEx] = useState<Explanations | null>(null);
  const [jump, setJump] = useState<{ shift: string } | null>(null);
  const [manual, setManual] = useState(false); // the manager chose to fill an empty week by hand
  const jumpTo = useCallback((shift: string) => setJump({ shift }), []);
  const [pending, setPending] = useState<{ res: Extract<DropResult, { kind: 'warn' }>; what: { name: string; shift: string } } | null>(null);
  const [ready, setReady] = useState(false);
  const client = useRef<ReturnType<typeof createSolverClient> | null>(null);

  useEffect(() => { client.current = createSolverClient(() => setReady(true)); return () => client.current?.terminate(); }, []);

  // The signal of the board on screen. It aborts when another board loads (a change of week, Retry), the demo is reset or the
  // manager leaves: that cancels a running build, and whatever answers late for this board no longer touches the screen.
  const board = useRef<AbortSignal>(AbortSignal.abort());
  const supersede = useLatest();
  const reload = useCallback(async () => {
    const signal = board.current = supersede();
    setLoad('loading'); setNotice(null); setOutcome(null); setChanged(null); setOnly(null); setLast(null); setPhase('idle'); setManual(false); setJump(null);
    try {
      const r = await api.board(weekStart, signal);
      if (signal.aborted) return;
      setInput(r.input); setPlaced(toPlaced(r.input)); setOverrides(r.overrides); setSave('idle'); setLoad('ready');
    } catch (e) {
      if (signal.aborted) return; // a newer load owns the screen
      const known = e instanceof ApiFailure ? ({ NO_SESSION: 'welcome', SETUP_INCOMPLETE: 'incomplete' } as const)[e.code] : undefined;
      if (!known) logFailure('Loading the board', e);
      setLoad(known ?? 'error');
    }
  }, [weekStart, supersede]);
  useEffect(() => { void reload(); }, [reload]);

  const view = useMemo(() => (input ? buildView(input, placed) : null), [input, placed]);
  // Explanations are the costly part: computed after the board paints, never during a drag.
  useEffect(() => {
    if (!view) return;
    setEx(null);
    const id = setTimeout(() => setEx(explain(view.inst, view.model, toEngine(view.inst, placed))), 60);
    return () => clearTimeout(id);
  }, [view, placed]);

  const names = useMemo(() => (view && input ? namesFor(view, input.business.roles, lang, input.templates) : null), [view, input, lang]);
  const overrideKeys = useMemo(() => new Set(overrides.map(assignKey)), [overrides]);

  /** Saves through the gate; on any failure the board goes back to what is stored and says what happened. */
  async function commit(next: Placed[], acknowledge: string[], solved = false) {
    const { current: on } = board;
    if (!solved) setOutcome(null);
    const before = { placed, overrides };
    setPlaced(next); setSave('saving'); setNotice(null);
    try {
      const r = await api.saveBoard(weekStart, next, acknowledge);
      if (on.aborted) return;
      setOverrides(r.overrides); setSave('saved');
    } catch (e) {
      if (on.aborted) return;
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
    const { current: signal } = board;
    if (!input || !client.current || signal.aborted) return;
    setPhase('drafting'); setLast(null); setOutcome(null); clearMarks(); setNotice(null);
    const keep = placed.filter((a) => a.locked); // manual placements stay (locks); everything else is re-planned
    const inp = withPlaced(input, keep);
    const locked = new Set(keep.map(assignKey));
    const { inst, model } = view!;
    let latest: Placed[] = keep;
    let draft: EngineAssignment[] = [];
    setPlaced(keep);
    try {
      await client.current.solve(inp, (e) => {
        if (e.type === 'draft') { draft = e.assignments; setPhase('improving'); } else setLast(e);
        if (e.type === 'improved') { const o = outcomeOf(inst, model, draft, e); setOutcome(o); setChanged(o.replaced); }
        latest = fromEngine(inst, e.assignments, locked); setPlaced(latest);
      }, { signal });
      if (signal.aborted) return;
      setPhase('done');
      await commit(latest, overrides.map(assignKey).filter((k) => latest.some((a) => assignKey(a) === k)), true);
    } catch { if (!signal.aborted) setPhase('error'); }
  }

  /** The new demo must not receive the old one's build. If the reset fails, the stored week comes back. */
  const resetDemo = async () => {
    supersede();
    try { await api.resetDemo(); } catch (e) { void reload(); throw e; }
  };

  const toWeek = (days: number) => { const n = new URLSearchParams(sp); n.set('week', addDays(weekStart, days)); n.delete('build'); setSp(n); }; // a build is asked for one week
  const range = (n: number) => new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.parse(`${weekStart}T00:00:00Z`) + n * 86400000));
  const busy = phase === 'drafting' || phase === 'improving';
  const shown = load === 'ready' && input && view && names ? { input, view, names, ruleSet: input.ruleSet } : null;
  const empty = placed.length === 0 && phase === 'idle';
  const roles = input?.business.roles ?? [];

  return (
    <main className="mx-auto max-w-[1680px]" aria-busy={load === 'loading' || busy}>
      <Publish weekStart={weekStart} view={shown?.view ?? null} ruleSet={shown?.ruleSet ?? null} names={shown?.names ?? null} overrides={overrides} assigned={placed.length} busy={busy || save === 'saving'} lang={lang} refresh={`${save}|${placed.length}`}>
        {({ button, state, panel }) => (
          <>
            <TopBar board onReset={resetDemo} brand={input?.business.name ?? t('board.title')}
              links={[{ to: `/manager/setup?week=${weekStart}`, label: t('board.toSetup'), testId: 'to-setup' }, { to: `/manager/links?week=${weekStart}`, label: t('landing.toLinks'), testId: 'to-links' }]}
              help={<ul className="list-disc space-y-1 ps-4">{(['helpWhy', 'helpDrag', 'helpOpen', 'helpMenu'] as const).map((k) => <li key={k}>{t(`board.${k}`)}</li>)}</ul>}
              actions={(load === 'ready' || load === 'loading') && <>
                <button type="button" onClick={() => void solve()} disabled={busy || !shown || !ready} className={`btn ${placed.length ? '' : 'pri'}`} data-testid="solve">{busy ? t('board.solving') : placed.length ? t('board.resolve') : t('board.solve')}</button>
                {button}
              </>}>
              <nav aria-label={t('board.nav.label')} className="week-nav">
                <button type="button" className="sq" aria-label={t('board.nav.prev')} onClick={() => toWeek(-7)}><ChevronStart /></button>
                <h1 data-testid="week-title"><bdi>{range(0)}</bdi> – <bdi>{range(6)}</bdi></h1>
                <button type="button" className="sq" aria-label={t('board.nav.next')} onClick={() => toWeek(7)}><ChevronEnd /></button>
              </nav>
              {shown && <p className="cov" data-testid="coverage"><b className="num">{shown.view.coverage.filled}/{shown.view.coverage.total}</b> {t('board.coverage.text')}{!empty && !busy && shown.view.coverage.filled < shown.view.coverage.total && <strong className="text-danger">{t('board.coverage.missing', { count: shown.view.coverage.total - shown.view.coverage.filled })}</strong>}</p>}
            </TopBar>

            {shown?.input.business.operatesOnWeeklyRestDay && (
              <details className="notice" role="note" data-testid="rest-day">
                <summary><Alert size={17} className="shrink-0 text-warning" /><span>{t('law.restDayShort')}</span><u>{t('board.noticeMore')}</u><ChevronDown size={16} /></summary>
                <div><LawText ruleSet={shown.ruleSet} k="restDayWarning" /></div>
              </details>
            )}

            <div className="rail track" data-phase={phase} data-testid="status">
              {phase !== 'idle' && phase !== 'error' && <Steps phase={phase} kept={last?.type === 'kept'} />}
              <div className="say" aria-live="polite">
                {phase === 'drafting' && shown && <span data-testid="phase">{t('board.phase.drafting', { total: shown.view.coverage.total })}</span>}
                {phase === 'improving' && shown && <span data-testid="phase">{t('board.phase.improving', { filled: shown.view.coverage.filled, total: shown.view.coverage.total })}</span>}
                {phase === 'done' && outcome && names && <ResultLine o={outcome} names={names} lang={lang} />}
                {phase === 'done' && last?.type === 'kept' && <strong data-testid="kept" data-reason={last.reason}>{t(`board.kept.${last.reason}`)}</strong>}
                {phase === 'error' && <strong role="alert">{t('board.error')}</strong>}
                {!busy && !ready && load === 'ready' && <span>{t('board.solverLoading')}</span>}
                {empty && manual && <span role="status" data-testid="manual-hint">{t('board.manualHint')}</span>}
                {placed.length > 0 && (phase === 'idle' || (phase === 'done' && last?.type === 'improved' && !outcome)) && <span data-testid="edit-hint">{t('board.hint')}</span>}
              </div>
              {changed && !busy && <div className="flex gap-1">
                <button type="button" className="rb" aria-pressed={only === true} onClick={() => setOnly(only !== true)} data-testid="only-changes">{t('board.result.only')}</button>
                <button type="button" className="rb" onClick={clearMarks} data-testid="clear-changes">{t('board.result.clear')}</button>
              </div>}
              <div className="rail-end"><span role="status" data-testid="save-state">{save === 'saving' ? t('board.saving') : save === 'saved' ? t('board.saved') : ''}</span>{state}</div>
            </div>

            <div className="under-rail">
              {load === 'welcome' && <section className="slip"><p>{t('board.welcome')}</p><Link className="btn pri mt-3" to="/manager/setup">{t('board.toSetup')}</Link></section>}
              {load === 'incomplete' && <section role="alert" className="slip alert"><p>{t('errors.SETUP_INCOMPLETE')}</p><Link className="btn pri mt-3" to="/manager/setup">{t('board.toSetup')}</Link></section>}
              {load === 'error' && <section role="alert" className="slip alert"><p>{t('board.loadFailed')}</p><button type="button" className="btn mt-3" onClick={() => void reload()}>{t('board.retry')}</button></section>}
              {notice && <p role="alert" className="slip alert flex items-center justify-between gap-3" data-testid="notice"><span className="flex items-start gap-2"><CircleAlert className="mt-0.5 shrink-0 text-danger" />{notice.text}</span><button type="button" className="under" onClick={() => setNotice(null)}>{t('board.close')}</button></p>}
              {panel}
            </div>

            {load === 'loading' && <div className="board-grid" role="status" aria-label={t('board.loading')}>{Array.from({ length: 7 }, (_, i) => <div key={i} className="bon torn ghost" />)}</div>}

            {shown && empty && !manual && (
              <section className="blank torn" aria-labelledby="empty-title" data-testid="empty">
                <h2 id="empty-title">{t('board.empty.title')}</h2>
                <p className="mt-2">{shown.input.availability.length > 0 && <>{t('board.empty.answers', { sent: shown.input.availability.length, total: shown.input.employees.filter((e) => e.active).length })} </>}{t('board.empty.body')}</p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1"><button type="button" onClick={() => void solve()} disabled={!ready} className="btn pri">{t('board.solve')}</button>
                  <button type="button" className="under" onClick={() => { const first = shown.view.tickets.filter((x) => x.missing > 0).sort((a, b) => a.day - b.day || a.start - b.start)[0]; setManual(true); if (first) jumpTo(first.key); }} data-testid="fill-manually">{t('board.empty.manual')}</button></div>
              </section>
            )}

            {shown && <>
              <BoardGrid view={shown.view} business={shown.input.business} ruleSet={shown.ruleSet} names={shown.names} placed={placed} overrideKeys={overrideKeys} ex={ex} weekStart={weekStart} disabled={save === 'saving' || busy} onAttempt={attempt} onRemove={remove} onLock={lock} jumpTo={jump} today={isoDay(today)} changed={changed} onlyChanged={only} />
              <div className="foot">
                <ul className="legend" aria-label={t('board.legend')}>{roles.map((x) => { const sign = roleSign(x.id, shown.input.business.leadRole); return <li key={x.id} className={`r-${sign}`}><RoleIcon sign={sign} size={16} />{x.label[lang]}</li>; })}</ul>
                <div className="foot-grid">
                  <UnfilledPanel view={shown.view} ruleSet={shown.ruleSet} names={shown.names} ex={ex} onJump={jumpTo} dayName={(d) => dayName(d, lang)} planned={placed.length > 0} />
                  <ValidationPanel view={shown.view} ruleSet={shown.ruleSet} names={shown.names} overrideKeys={overrideKeys} onJump={jumpTo} />
                  {mostlyFilled(shown.view) && !busy && <FairnessPanel view={shown.view} placed={placed} names={shown.names} />}
                </div>
                <footer><Disclaimer /></footer>
              </div>
            </>}

            {pending && shown && (
              <Sheet title={t('board.confirm.title')} onClose={() => setPending(null)}>
                <div className="space-y-3 p-3" data-testid="confirm">
                  <p>{t('board.confirm.body', { name: pending.what.name })}</p>
                  <ul className="space-y-2">{[...new Map(pending.res.added.map((f) => [`${f.code}|${f.rule ?? ''}`, f])).values()].map((f) => <li key={`${f.code}|${f.rule ?? ''}`} className="flex gap-2 rounded border-2 border-warning p-2"><Alert size={18} className="mt-1 shrink-0 text-warning" /><span><CodeLine t={t} ruleSet={shown.ruleSet} kind="violation" code={f.code} rule={f.rule} /></span></li>)}</ul>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className="btn pri" onClick={confirmOverride} data-testid="confirm-keep">{t('board.confirm.keep')}</button>
                    <button type="button" className="btn" onClick={() => setPending(null)}>{t('board.confirm.cancel')}</button>
                  </div>
                </div>
              </Sheet>
            )}
          </>
        )}
      </Publish>
    </main>
  );
}

/** Draft, improving, improved: where the solver is. When the draft wins, the last step reads "final". */
function Steps({ phase, kept }: { phase: 'drafting' | 'improving' | 'done'; kept: boolean }) {
  const { t } = useTranslation();
  const at = phase === 'drafting' ? 0 : phase === 'improving' ? 1 : 2;
  return <ol className="steps">{(['draft', 'improving', kept ? 'final' : 'improved'] as const).map((k, i) => <li key={k} data-on={i === at ? 'now' : i < at ? 'done' : undefined} aria-current={i === at ? 'step' : undefined}>{i < at && <Check size={15} />}{t(`board.step.${k}`)}</li>)}</ol>;
}

/** The human result: what was gained, how many roles are filled, how many names changed. Points are in the details. */
function ResultLine({ o, names, lang }: { o: Outcome; names: Names; lang: 'he' | 'en' }) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const h = headline(o);
  const midSentence = (s: string) => (lang === 'en' && /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
  const lead = h.kind === 'seat' ? t('board.result.seat', { role: midSentence(names.role(h.role)), day: dayName(Number(h.shift.split(':')[0]), lang) }) : h.kind === 'neutral' ? t('board.result.neutral') : t(`board.result.${h.kind}`, { count: h.count });
  const rows: [string, number, number][] = [
    [t('board.result.rowSeats', { total: o.seats.total }), o.seats.before, o.seats.after],
    [t('board.result.rowRequests', { total: o.requests.total }), o.requests.before, o.requests.after],
    [t('board.result.rowAvoided'), o.avoided.before, o.avoided.after],
    [t('board.result.rowShare', { total: o.nearShare.total }), o.nearShare.before, o.nearShare.after],
  ];
  return (
    <>
      <span className="improved-in contents" data-testid="improved"><strong>{lead}</strong><span>{t('board.result.seatsNow', { after: o.seats.after, total: o.seats.total })}</span><span>{t('board.result.changes', { count: o.changes })}</span></span>
      <button type="button" className="rb" aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} data-testid="result-details">{t('board.result.details')}</button>
      {anchor && (
        <Pop anchor={anchor} label={t('board.result.detailsTitle')} testId="result-note" onClose={() => setAnchor(null)}>
          <h3>{t('board.result.detailsTitle')}</h3>
          <table className="compare">
            <thead><tr><td /><th scope="col">{t('board.result.colDraft')}</th><th scope="col">{t('board.result.colFinal')}</th></tr></thead>
            <tbody>{rows.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td className="num">{a}</td><td className="num">{b}</td></tr>)}</tbody>
          </table>
          <p className="text-sm">{t('board.result.score', { points: o.points.toLocaleString(lang) })}</p>
          <button type="button" className="btn mt-3" onClick={() => { setAnchor(null); anchor.focus(); }}>{t('board.close')}</button>
        </Pop>
      )}
    </>
  );
}
