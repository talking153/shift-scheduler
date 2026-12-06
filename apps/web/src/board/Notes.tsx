// Explanation surfaces (MASTER WhyNote / validation panel / unfilled reasons). Everything is rendered from codes.
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Explanations } from '@shift-scheduler/engine';
import type { RuleSet } from '@shift-scheduler/shared';
import { LawText } from '../setup/ui';
import { Alert, CircleAlert, Info } from './icons';
import { CodeLine, type Names } from './texts';
import type { BoardView, Placed } from './view';

type Params = Record<string, string | number>;

/** Anchored note under a ticket: why this person is here. Esc or the close button returns focus to the opener. */
export function WhyNote({ view, ruleSet, names, ex, chip, onClose }: { view: BoardView; ruleSet: RuleSet; names: Names; ex: Explanations | null; chip: Placed; onClose: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button')?.focus(); }, []);
  const e = view.inst.employees.find((x) => x.key === chip.employeeId);
  const s = view.inst.shifts.find((x) => `${x.day}:${x.templateId}` === chip.shift);
  const a = ex && e && s ? ex.assignments.find((x) => x.e === e.id && x.s === s.id && x.role === chip.role) : undefined;
  const name = names.name(chip.employeeId);
  type Alt = Explanations['assignments'][number]['alternatives'][number];
  const swaps = a?.alternatives.filter((x): x is Extract<Alt, { swapDelta: number }> => 'swapDelta' in x).sort((p, q) => p.swapDelta - q.swapDelta).slice(0, 2) ?? [];
  const blocked = a?.alternatives.filter((x): x is Extract<Alt, { blockedBy: unknown }> => 'blockedBy' in x).slice(0, 3) ?? [];
  return (
    <div ref={ref} className="why-note" role="dialog" aria-label={t('board.why.title', { name })} onKeyDown={(k) => { if (k.key === 'Escape') { k.stopPropagation(); onClose(); } }}>
      <h3>{t('board.why.title', { name })}</h3>
      {!a && <p className="text-muted" role="status">{t('board.why.loading')}</p>}
      {a && (
        <ul>
          {a.reasons.map((r) => (
            <li key={r.code} className={r.code === 'ASSIGNED_DESPITE_AVOID' ? '' : 'text-success'}>
              {r.code === 'RULES_OK' ? <LawText ruleSet={ruleSet} k="rulesOk" /> : <span className="text-ink">{t(`board.why.${r.code}`, { role: names.role(chip.role) })}</span>}
            </li>
          ))}
        </ul>
      )}
      {swaps.length > 0 && <p className="mt-2">{t('board.why.canSwap', { names: swaps.map((x) => names.nameOf(x.e)).join(t('board.listJoin')) })}</p>}
      {blocked.length > 0 && (
        <div className="mt-2">
          <p className="font-semibold">{t('board.why.blockedHeading')}</p>
          <ul>{blocked.map((b) => <li key={b.e}><bdi>{names.nameOf(b.e)}</bdi>: <CodeLine t={t} ruleSet={ruleSet} kind="block" code={b.blockedBy.code} rule={b.blockedBy.rule} /></li>)}</ul>
        </div>
      )}
      <button type="button" className="mt-3 min-h-11 rounded-md border-2 border-line-strong px-4 font-semibold" onClick={onClose}>{t('board.close')}</button>
    </div>
  );
}

/** Slots nobody could fill, with why and what would fix it (OKR-5). Red here is actionable: someone has to act. */
export function UnfilledPanel({ view, ruleSet, names, ex, onJump }: { view: BoardView; ruleSet: RuleSet; names: Names; ex: Explanations | null; onJump: (shift: string) => void }) {
  const { t } = useTranslation();
  if (view.unfilled.length === 0) return null;
  const hours = (m: unknown) => Math.round((Number(m) / 60) * 10) / 10;
  return (
    <section aria-labelledby="unfilled-title" className="rounded-lg border-2 border-danger bg-surface p-4" data-testid="unfilled">
      <h2 id="unfilled-title" className="flex items-center gap-2 font-display text-lg font-semibold text-danger"><CircleAlert />{t('board.unfilled.title', { count: view.unfilled.reduce((n, u) => n + u.missing, 0) })}</h2>
      <ul className="mt-2 space-y-3">
        {view.unfilled.map((u) => {
          const x = ex?.unfilled.find((y) => `${view.inst.shifts[y.shift]!.day}:${view.inst.shifts[y.shift]!.templateId}` === u.shift && y.role === u.role);
          return (
            <li key={`${u.shift}|${u.role}`} className="text-sm">
              <button type="button" className="min-h-11 text-start font-semibold underline" onClick={() => onJump(u.shift)}>{t('board.unfilled.item', { shift: names.shift(u.shift), role: names.role(u.role), count: u.missing })}</button>
              {!x && <p className="text-muted">{t('board.why.loading')}</p>}
              {x && (
                <div className="ps-3">
                  <p>{t('board.unfilled.summary', { k: x.summary.k, n: x.summary.n })}</p>
                  {x.candidates.filter((c) => c.blockedBy.code !== 'NOT_CHOSEN').slice(0, 4).map((c) => (
                    <p key={c.e} className="text-muted"><bdi>{names.nameOf(c.e)}</bdi>: <CodeLine t={t} ruleSet={ruleSet} kind="block" code={c.blockedBy.code} rule={c.blockedBy.rule as string | undefined} /></p>
                  ))}
                  <p className="mt-1 font-semibold">{t('board.unfilled.fixes')}</p>
                  <ul className="list-disc ps-5">
                    {x.fixes.slice(0, 3).map((f, i) => {
                      const p: Params = {
                        name: typeof f.e === 'number' ? names.nameOf(f.e) : '', role: names.role(String(f.role ?? u.role)), hours: f.byMin ? hours(f.byMin) : 0,
                        from: typeof f.fromShift === 'number' ? names.shift(`${view.inst.shifts[f.fromShift]!.day}:${view.inst.shifts[f.fromShift]!.templateId}`) : '',
                        cover: typeof f.coverBy === 'number' ? names.nameOf(f.coverBy) : '',
                      };
                      return <li key={i}>{t(`board.fix.${f.code}`, p)}</li>;
                    })}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every violation, with a jump link (MASTER: validation failure state). Overrides the manager confirmed are listed apart, in the warning tone. */
export function ValidationPanel({ view, ruleSet, names, overrideKeys, onJump }: { view: BoardView; ruleSet: RuleSet; names: Names; overrideKeys: Set<string>; onJump: (shift: string) => void }) {
  const { t } = useTranslation();
  const flagged = (f: BoardView['found'][number]) => f.overridable && f.employeeId !== undefined && f.shifts.some((s) => [...overrideKeys].some((k) => k.startsWith(`${s}|`) && k.endsWith(`|${f.employeeId}`)));
  return (
    <section aria-labelledby="valid-title" className="rounded-lg border border-line-strong bg-surface p-4" data-testid="validation">
      <h2 id="valid-title" className="font-display text-lg font-semibold">{t('board.validation.title')}</h2>
      {view.found.length === 0 ? <p className="mt-1 flex items-center gap-2 text-success"><Info /><LawText ruleSet={ruleSet} k="noViolations" /></p> : (
        <ul className="mt-2 space-y-2">
          {view.found.map((f, i) => {
            const warn = flagged(f);
            return (
              <li key={i} className="flex flex-wrap items-start gap-2 text-sm" data-testid="violation">
                <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${warn ? 'border-warning text-warning' : 'border-danger text-danger'}`}>{warn ? <Alert size={16} /> : <CircleAlert size={16} />}{t(warn ? 'board.badge.override' : f.overridable ? 'board.badge.hard' : 'board.badge.locked')}</span>
                <span className="min-w-0 flex-1">{f.employeeId && <><bdi className="font-semibold">{names.name(f.employeeId)}</bdi>{': '}</>}<CodeLine t={t} ruleSet={ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>
                {f.shifts[0] && <button type="button" className="min-h-11 underline" onClick={() => onJump(f.shifts[0]!)}>{t('board.validation.jump')}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
