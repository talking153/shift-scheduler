import { LangToggle } from '../demo/DemoBar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { shiftKey } from '@shift-scheduler/shared';
import { api, ApiFailure, type LinkView } from '../setup/api';
import { dateOf, dayName, Disclaimer, toHHMM } from '../setup/ui';
import MyShifts from './MyShifts';

// Employee route (token link, E03): mobile first, no app or signup. Must never import the engine worker or highs
// (AD-15, bundle test). Can = nothing stored; Prefer = prefer[shiftKey]; Can't = an unavailable interval equal to the shift.
type Choice = 'can' | 'pref' | 'no';
type Phase = 'loading' | 'invalid' | 'ready';
const CHOICES: Choice[] = ['can', 'pref', 'no'];
const label: Record<Choice, string> = { can: 'employee.can', pref: 'employee.prefer', no: 'employee.no' };
const style: Record<Choice, string> = {
  can: 'bg-success text-on-success', pref: 'bg-primary text-on-primary', no: 'bg-ink text-paper',
};

export default function EmployeeAvailability() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const { token = '' } = useParams();
  const [phase, setPhase] = useState<Phase>('loading');
  const [view, setView] = useState<LinkView | null>(null);
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);
  const [submitMs, setSubmitMs] = useState<number | null>(null);
  const opened = useRef(0);
  const [mode, setMode] = useState<'shifts' | 'form' | null>(null); // null: decided from the first load (E05)

  useEffect(() => {
    let live = true;
    api.link(token).then((v) => {
      if (!live) return;
      opened.current = performance.now();
      setView(v); setMode((m) => m ?? (v.published && v.state !== 'expired' ? 'shifts' : 'form')); setNote(v.availability?.note ?? ''); setSent(v.availability !== null);
      const init: Record<string, Choice> = {};
      for (const tpl of v.templates) for (const d of tpl.days) {
        const k = shiftKey(d, tpl.id);
        const covered = v.availability?.unavailable.some((u) => u.day === d && u.start <= tpl.start && u.end >= tpl.end);
        if (covered) init[k] = 'no'; else if (v.availability?.prefer.includes(k)) init[k] = 'pref';
      }
      setChoice(init); setPhase('ready');
    }).catch(() => { if (live) setPhase('invalid'); });
    return () => { live = false; };
  }, [token]);

  const days = useMemo(() => {
    if (!view) return [];
    return [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, shifts: view.templates.filter((x) => x.days.includes(d)).sort((a, b) => a.start - b.start) })).filter((x) => x.shifts.length > 0);
  }, [view]);

  const pick = (k: string, c: Choice) => { setChoice((cur) => ({ ...cur, [k]: c })); setSent(false); setFailed(false); };

  async function send() {
    if (!view) return;
    setBusy(true); setFailed(false);
    const unavailable = []; const prefer: string[] = [];
    for (const tpl of view.templates) for (const d of tpl.days) {
      if (view.blocked[shiftKey(d, tpl.id)]) continue; // not open to this employee: nothing to say about it
      const c = choice[shiftKey(d, tpl.id)];
      if (c === 'pref') prefer.push(shiftKey(d, tpl.id));
      if (c === 'no') unavailable.push({ day: d, start: tpl.start, end: tpl.end });
    }
    // `avoid` is not edited here; keep what is stored unless this page now sets that shift.
    const touched = new Set(Object.entries(choice).filter(([, c]) => c !== 'can').map(([k]) => k));
    const avoid = (view.availability?.avoid ?? []).filter((k) => !touched.has(k));
    try {
      await api.submitAvailability(token, { unavailable, prefer, avoid, ...(note.trim() ? { note: note.trim() } : {}) });
      if (submitMs === null) setSubmitMs(Math.round(performance.now() - opened.current)); // OKR-6: open to first send
      setSent(true);
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'LINK_CLOSED') setView({ ...view, state: (e.params.state as LinkView['state']) ?? 'readonly' });
      else if (e instanceof ApiFailure && e.code === 'LINK_INVALID') setPhase('invalid');
      else setFailed(true);
    } finally { setBusy(false); }
  }

  if (phase === 'loading') return <main className="mx-auto max-w-lg p-4"><p className="text-muted" role="status">{t('employee.loading')}</p></main>;
  if (phase === 'invalid' || !view) return <main className="mx-auto max-w-lg p-4"><div className="flex justify-end"><LangToggle /></div><h1 className="font-display text-2xl font-bold">{t('employee.title')}</h1><p className="mt-4" role="alert">{t('employee.invalid')}</p></main>;

  const accepting = view.state === 'accepting';
  if (mode === 'shifts') return <MyShifts token={token} view={view} lang={lang} onForm={accepting ? () => setMode('form') : undefined} />;
  return (
    <main className="mx-auto max-w-lg px-4 pb-32 pt-5" data-testid="availability">
      <div className="flex justify-end"><LangToggle /></div>
      <h1 className="font-display text-2xl font-extrabold">{t('employee.hello', { name: `⁨${view.employee.name}⁩` })}</h1>
      <p className="text-muted">{view.business.name} · {t('employee.week', { from: dateOf(view.weekStart, 0, lang, { day: 'numeric', month: 'numeric' }), to: dateOf(view.weekStart, 6, lang, { day: 'numeric', month: 'numeric' }) })}</p>
      {!accepting && <p className="mt-4 rounded-md border border-ink/40 px-3 py-2" role="status">{t(view.state === 'expired' ? 'employee.expired' : 'employee.closed')}</p>}
      {view.published && view.state !== 'expired' && <button type="button" className="mt-3 min-h-11 underline" onClick={() => setMode('shifts')} data-testid="to-shifts">{t('employee.shifts.back')}</button>}
      {accepting && <p className="mt-3">{t('employee.intro')}</p>}

      <div className="mt-4 space-y-3">
        {days.map(({ d, shifts }) => (
          <section key={d} className="rounded-md border border-ink/30 bg-surface p-3" aria-labelledby={`day-${d}`}>
            <h2 id={`day-${d}`} className="flex justify-between font-display text-lg font-semibold">{dayName(d, lang)}<small className="font-body text-sm font-normal text-muted">{dateOf(view.weekStart, d, lang, { day: 'numeric', month: 'numeric' })}</small></h2>
            {shifts.map((tpl) => {
              const k = shiftKey(d, tpl.id);
              const cur = choice[k] ?? 'can';
              const block = view.blocked[k];
              if (block) {
                return (
                  <div key={tpl.id} className="border-t border-ink/20 py-2 first-of-type:border-0" data-testid={`blocked-${k}`}>
                    <span className="block font-semibold text-muted" id={`l-${k}`}>{tpl.label[lang]}<bdi className="block font-normal" dir="ltr">{toHHMM(tpl.start)}–{toHHMM(tpl.end)}</bdi></span>
                    <p className="mt-1 text-sm" aria-labelledby={`l-${k}`}>
                      <span className="me-2 font-bold"><bdi>{block.rule}</bdi></span>{t('law.blockedPrefix')} {t(`law.rule.${block.rule}`, block.params)}
                    </p>
                  </div>
                );
              }
              return (
                <div key={tpl.id} className="flex flex-wrap items-center gap-2 border-t border-ink/20 py-2 first-of-type:border-0">
                  <span className="min-w-28 flex-1 font-semibold" id={`l-${k}`}>{tpl.label[lang]}<bdi className="block font-normal text-muted" dir="ltr">{toHHMM(tpl.start)}–{toHHMM(tpl.end)}</bdi></span>
                  <div role="group" aria-labelledby={`l-${k}`} className="inline-flex overflow-hidden rounded-md border-2 border-ink/50">
                    {CHOICES.map((c) => (
                      <button key={c} type="button" aria-pressed={cur === c} disabled={!accepting} onClick={() => pick(k, c)}
                        className={`min-h-11 min-w-11 px-3 text-sm font-medium disabled:opacity-60 ${cur === c ? style[c] : 'bg-surface text-ink'} ${c !== 'can' ? 'border-s-2 border-ink/50' : ''}`}>
                        {t(label[c])}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      {Object.keys(view.blocked).length > 0 && <div className="mt-4"><Disclaimer /></div>}

      {accepting && (
        <label className="mt-4 block space-y-1">
          <span className="block font-semibold">{t('employee.noteLabel')}</span>
          <textarea className="min-h-20 w-full rounded-md border border-ink/40 bg-surface px-3 py-2" maxLength={280} value={note} onChange={(e) => { setNote(e.target.value); setSent(false); }} />
        </label>
      )}

      {accepting && (
        <div className="fixed inset-x-0 bottom-0 border-t border-ink/30 bg-surface px-4 pt-3" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
          <div className="mx-auto flex max-w-lg items-center gap-3">
            <span className="flex-1 text-sm" role="status" aria-live="polite" data-testid="status" data-submit-ms={submitMs ?? ''}>
              {failed ? <span className="text-danger">{t('employee.failed')}</span> : sent ? <span className="text-success">{t('employee.sent')}</span> : ''}
            </span>
            <button type="button" onClick={() => void send()} disabled={busy} className="min-h-12 rounded-md bg-primary px-6 font-semibold text-on-primary disabled:opacity-60" data-testid="send">
              {busy ? t('employee.sending') : view.availability || submitMs !== null ? t('employee.update') : t('employee.send')}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
