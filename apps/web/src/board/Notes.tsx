// Explanation surfaces (MASTER WhyNote / validation panel / unfilled reasons). Everything is rendered from codes.
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { fairnessReport, type Explanations, type FairnessLine } from '@shift-scheduler/engine';
import { fairnessRelation } from '../fairnessCopy';
import type { RuleSet } from '@shift-scheduler/shared';
import { LawText } from '../setup/ui';
import { Tally } from '../ui/Tally';
import { Alert, Check, CircleAlert, Swap } from './icons';
import { CodeLine, type Names } from './texts';
import { adviceFor, isFlagged, toEngine, unfilledByDay, type BoardView, type Placed } from './view';

type Params = Record<string, string | number>;

/** The body of the note beside a name: why this person is here (the frame, Esc and focus are Pop's). */
export function WhyNote({ view, ruleSet, names, ex, chip, onClose }: { view: BoardView; ruleSet: RuleSet; names: Names; ex: Explanations | null; chip: Placed; onClose: () => void }) {
  const { t } = useTranslation();
  const e = view.inst.employees.find((x) => x.key === chip.employeeId);
  const s = view.inst.shifts.find((x) => `${x.day}:${x.templateId}` === chip.shift);
  const a = ex && e && s ? ex.assignments.find((x) => x.e === e.id && x.s === s.id && x.role === chip.role) : undefined;
  const name = names.name(chip.employeeId);
  type Alt = Explanations['assignments'][number]['alternatives'][number];
  const swaps = a?.alternatives.filter((x): x is Extract<Alt, { swapDelta: number }> => 'swapDelta' in x).sort((p, q) => p.swapDelta - q.swapDelta).slice(0, 2) ?? [];
  const blocked = a?.alternatives.filter((x): x is Extract<Alt, { blockedBy: unknown }> => 'blockedBy' in x).slice(0, 3) ?? [];
  return (
    <>
      <h3>{t('board.why.title', { name })}</h3>
      <p className="text-muted">{names.shift(chip.shift)}, {names.role(chip.role)}</p>
      {!a && <p className="mt-2 text-muted" role="status">{t('board.why.loading')}</p>}
      {a && (
        <ul className="mt-2 space-y-1">
          {a.reasons.map((r) => (
            <li key={r.code} className="flex gap-2">
              {r.code === 'ASSIGNED_DESPITE_AVOID' ? <Alert size={17} className="mt-1 text-warning" /> : <Check size={17} className="mt-1 text-success" />}
              {r.code === 'RULES_OK' ? <LawText ruleSet={ruleSet} k="rulesOk" /> : <span>{t(`board.why.${r.code}`, { role: names.role(chip.role) })}</span>}
            </li>
          ))}
        </ul>
      )}
      {swaps.length > 0 && <p className="mt-2 flex gap-2"><Swap size={17} className="mt-1" /><span>{t('board.why.canSwap', { names: swaps.map((x) => names.nameOf(x.e)).join(t('board.listJoin')) })}</span></p>}
      {blocked.length > 0 && (
        <div className="dash mt-3 pt-2">
          <p className="font-bold">{t('board.why.blockedHeading')}</p>
          <ul className="mt-1 space-y-1">{blocked.map((b) => <li key={b.e}><bdi className="font-medium">{names.nameOf(b.e)}</bdi>: <CodeLine t={t} ruleSet={ruleSet} kind="block" code={b.blockedBy.code} rule={b.blockedBy.rule} /></li>)}</ul>
        </div>
      )}
      <button type="button" className="btn mt-3" onClick={onClose}>{t('board.close')}</button>
    </>
  );
}

/** More open slots than this are shown as a summary by day, collapsed: an unplanned week is not a list of problems. */
const LIST_MAX = 8;
type UnfilledProps = { view: BoardView; ruleSet: RuleSet; names: Names; ex: Explanations | null; onJump: (shift: string) => void };

/** Open slots, with why and what would fix it (OKR-5). Red here is actionable: someone has to act. */
export function UnfilledPanel(p: UnfilledProps & { dayName: (day: number) => string; planned: boolean }) {
  const { t } = useTranslation();
  const { view, planned } = p;
  if (view.unfilled.length === 0) return null;
  const list = (items: BoardView['unfilled']) => <ul className="mt-2 space-y-3">{items.map((u) => <UnfilledItem key={`${u.shift}|${u.role}`} {...p} u={u} />)}</ul>;
  return (
    <section aria-labelledby="unfilled-title" className={`slip ${planned ? 'alert' : ''}`} data-testid="unfilled">
      <h2 id="unfilled-title" className={`flex items-center gap-2 ${planned ? 'text-danger' : ''}`}>{planned && <CircleAlert />}{t('board.unfilled.title', { count: view.unfilled.reduce((n, u) => n + u.missing, 0) })}</h2>
      {view.unfilled.length <= LIST_MAX ? list(view.unfilled) : unfilledByDay(view.unfilled).map((d) => (
        <details key={d.day} className="dash first-of-type:mt-2" data-testid="unfilled-day">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">{t('board.unfilled.day', { day: p.dayName(d.day), count: d.count })}</summary>
          <div className="pb-3">{list(d.items)}</div>
        </details>
      ))}
    </section>
  );
}

function UnfilledItem({ view, ruleSet, names, ex, onJump, u }: UnfilledProps & { u: BoardView['unfilled'][number] }) {
  const { t } = useTranslation();
  const hours = (m: unknown) => Math.round((Number(m) / 60) * 10) / 10;
  const x = ex?.unfilled.find((y) => `${view.inst.shifts[y.shift]!.day}:${view.inst.shifts[y.shift]!.templateId}` === u.shift && y.role === u.role);
  const advice = x && adviceFor(x, u.missing);
  return (
    <li className="text-sm" data-testid="unfilled-item">
      <button type="button" className="min-h-11 text-start font-semibold underline" onClick={() => onJump(u.shift)}>{t('board.unfilled.item', { shift: names.shift(u.shift), role: names.role(u.role), count: u.missing })}</button>
      {!x && <p className="text-muted">{t('board.why.loading')}</p>}
      {x && advice && advice.free >= u.missing && <p className="ps-3">{t('board.unfilled.free', { n: advice.free })}</p>}
      {x && advice && advice.free < u.missing && (
        <div className="ps-3">
          <p>{t('board.unfilled.summary', { k: x.summary.k, n: x.summary.n })}</p>
          {x.candidates.filter((c) => c.blockedBy.code !== 'NOT_CHOSEN').slice(0, 4).map((c) => (
            <p key={c.e} className="text-muted"><bdi>{names.nameOf(c.e)}</bdi>: <CodeLine t={t} ruleSet={ruleSet} kind="block" code={c.blockedBy.code} rule={c.blockedBy.rule as string | undefined} /></p>
          ))}
          <p className="mt-1 font-semibold">{t('board.unfilled.fixes')}</p>
          <ul className="list-disc ps-5">
            {advice.fixes.map((f, i) => {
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
}

/** Every violation, with a jump link (MASTER: validation failure state). Overrides the manager confirmed are listed apart, in the warning tone. */
export function ValidationPanel({ view, ruleSet, names, overrideKeys, onJump }: { view: BoardView; ruleSet: RuleSet; names: Names; overrideKeys: Set<string>; onJump: (shift: string) => void }) {
  const { t } = useTranslation();
  const flagged = (f: BoardView['found'][number]) => isFlagged(f, overrideKeys);
  return (
    <section aria-labelledby="valid-title" className="slip" data-testid="validation">
      <h2 id="valid-title" >{t('board.validation.title')}</h2>
      {view.found.length === 0 ? <p className="mt-1 flex items-center gap-2 text-success"><Check /><LawText ruleSet={ruleSet} k="noViolations" /></p> : (
        <ul className="mt-2 space-y-2">
          {view.found.map((f, i) => {
            const warn = flagged(f);
            return (
              <li key={i} className="flex flex-wrap items-start gap-2 text-sm" data-testid="violation">
                <span className={`stamp shrink-0 ${warn ? 'text-warning' : 'text-danger'}`}>{warn ? <Alert size={16} /> : <CircleAlert size={16} />}{t(warn ? 'board.badge.override' : f.overridable ? 'board.badge.hard' : 'board.badge.locked')}</span>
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

/**
 * OKR-3: closings and weekends over the window, for the board as it stands (also after edits by hand). People away from their
 * fair share are listed, the rest counted. Whole shifts; the exact share and a share reduced by availability in small print.
 */
export function FairnessPanel({ view, placed, names }: { view: BoardView; placed: Placed[]; names: Names }) {
  const { t } = useTranslation();
  const lines = useMemo(() => fairnessReport(view.inst, view.model, toEngine(view.inst, placed)), [view, placed]);
  if (lines.length === 0) return null;
  const group = (metric: FairnessLine['metric']) => {
    const all = lines.filter((l) => l.metric === metric).sort((a, b) => b.deviation - a.deviation);
    const off = all.filter((l) => fairnessRelation(l.deviation).kind !== 'about'), near = all.filter((l) => !off.includes(l));
    if (all.length === 0) return null;
    return (
      <section aria-labelledby={`fair-${metric}`}>
        <h3 id={`fair-${metric}`} className="dash mt-3 pt-2 font-bold">{t(`board.fairness.${metric}Title`)}</h3>
        {off.length === 0 ? <p className="text-sm text-muted">{t('board.fairness.allNear')}</p> : <ul>{off.map((l) => <FairRow key={l.e} l={l} name={names.nameOf(l.e)} />)}</ul>}
        {off.length > 0 && near.length > 0 && <details><summary className="under text-sm">{t('board.fairness.rest', { count: near.length })}</summary><ul>{near.map((l) => <FairRow key={l.e} l={l} name={names.nameOf(l.e)} />)}</ul></details>}
      </section>
    );
  };
  return (
    <section data-testid="fairness" aria-labelledby="fairness-title" className="slip fairness">
      <h2 id="fairness-title">{t('board.fairness.title', { weeks: lines[0]!.weeks })}</h2>
      <div>{group('closing')}{group('weekend')}</div>
    </section>
  );
}

function FairRow({ l, name }: { l: FairnessLine; name: string }) {
  const { t } = useTranslation();
  const metric = t(`board.fairness.metric.${l.metric}`), rel = fairnessRelation(l.deviation);
  const reduced = l.code === 'FAIR_SHARE_REDUCED_BY_AVAILABILITY';
  return (
    <li className="py-1" data-testid={reduced ? 'fairness-reduced' : 'fairness-line'} title={t('board.fairness.exact', { share: l.share.toFixed(1), metric, weeks: l.weeks })}>
      <span className="flex flex-wrap items-center gap-x-3"><span className="font-medium">{name}</span><Tally n={l.worked} label={t('board.fairness.line', { name, count: l.worked, metric })} /><span className="text-sm text-muted">{rel.kind === 'about' ? t('board.fairness.about') : t(`board.fairness.${rel.kind}`, { count: rel.count })}</span></span>
      {reduced && <small className="block text-sm text-muted">{t(`board.fairness.${l.code}`, { metric, availableWeeks: l.availableWeeks, weeks: l.weeks })}</small>}
    </li>
  );
}
