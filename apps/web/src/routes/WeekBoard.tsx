import { demoCafe } from '@shift-scheduler/shared';
import type { RaceEvent } from '@shift-scheduler/engine';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createSolverClient, type SolveResult } from '../worker/solverClient';
import { fairnessRelation } from '../fairnessCopy';

// Manager-only route: the one place that creates the solver worker (AD-15). E04 builds the real board; this
// screen runs the race on the demo café and shows its states (AD-3): draft -> improving... -> improved / kept.
const DEMO_WEEK = '2026-12-06';
type Phase = 'idle' | 'drafting' | 'improving' | 'done' | 'error';

export default function WeekBoard() {
  const { t } = useTranslation();
  const client = useRef<ReturnType<typeof createSolverClient> | null>(null);
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [draft, setDraft] = useState<{ n: number; objective: number } | null>(null);
  const [last, setLast] = useState<RaceEvent | null>(null);
  const [result, setResult] = useState<SolveResult | null>(null);

  useEffect(() => {
    client.current = createSolverClient(() => setReady(true));
    return () => client.current?.terminate();
  }, []);

  async function build() {
    setPhase('drafting'); setDraft(null); setLast(null); setResult(null);
    try {
      const r = await client.current!.solve(demoCafe(DEMO_WEEK), (e) => {
        if (e.type === 'draft') { setDraft({ n: e.assignments.length, objective: e.objective }); setPhase('improving'); } else setLast(e);
      });
      setResult(r); setPhase('done');
    } catch { setPhase('error'); }
  }

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="font-display text-2xl font-bold">{t('board.title')}</h1>
      <p className="text-muted" aria-live="polite">{ready ? t('board.solverReady') : t('board.solverLoading')}</p>
      <button type="button" onClick={build} disabled={phase === 'drafting' || phase === 'improving'}
        className="mt-4 rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60">{t('board.build')}</button>
      <section className="mt-6 space-y-2" aria-live="polite" data-testid="race">
        {draft && <p data-testid="draft">{t('board.draft', { n: draft.n, points: Math.round(draft.objective).toLocaleString() })}</p>}
        {phase === 'improving' && <p className="text-muted" data-testid="improving">{t('board.improving')}</p>}
        {last?.type === 'improved' && <p data-testid="improved">{t('board.improved', { points: Math.round(last.deltaPoints).toLocaleString(), changes: last.changes.length })}</p>}
        {last?.type === 'kept' && <p data-testid="kept" data-reason={last.reason}>{t(`board.kept.${last.reason}`)}</p>}
        {phase === 'error' && <p className="text-danger">{t('board.error')}</p>}
        {result && <p className="text-muted text-sm" data-testid="final" data-hash={result.hash ?? ''} data-draft-ms={Math.round(result.timings.draftMs)} data-final-ms={Math.round(result.timings.finalMs)}>
          {t('board.timings', { draft: (result.timings.draftMs / 1000).toFixed(1), final: (result.timings.finalMs / 1000).toFixed(1) })}</p>}
        {result && result.fairness.length > 0 && <FairnessNotes lines={result.fairness} />}
      </section>
    </main>
  );
}

/** OKR-3: whose fair share was reduced by their availability (the full per-person view comes with the E04 board).
 *  Primary text in whole shifts; the exact (fractional) share and the availability reason go in the details. */
function FairnessNotes({ lines }: { lines: SolveResult['fairness'] }) {
  const { t } = useTranslation();
  const reduced = lines.filter((l) => l.code === 'FAIR_SHARE_REDUCED_BY_AVAILABILITY');
  return (
    <section className="mt-6" data-testid="fairness" aria-labelledby="fairness-title">
      <h2 id="fairness-title" className="font-display text-lg font-semibold">{t('board.fairness.title', { weeks: lines[0]!.weeks })}</h2>
      {reduced.length === 0 ? <p className="text-muted">{t('board.fairness.none')}</p> : (
        <ul className="mt-2 list-disc ps-5">
          {reduced.map((l) => {
            const metric = t(`board.fairness.metric.${l.metric}`);
            const rel = fairnessRelation(l.deviation);
            return (
              <li key={`${l.e}-${l.metric}`} data-testid="fairness-reduced">
                {t('board.fairness.line', { name: l.name, count: l.worked, metric })}
                {' — '}
                {rel.kind === 'about' ? t('board.fairness.about') : t(`board.fairness.${rel.kind}`, { count: rel.count })}
                <details className="text-muted text-sm">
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
