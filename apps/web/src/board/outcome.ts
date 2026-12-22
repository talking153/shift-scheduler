// What changed between the solver's draft and its final schedule, in the manager's terms. Everything is counted from the two
// schedules, so the board can only claim what really happened; the score (points) is a detail.
import { evaluate, fairnessReport, shiftKeyOf, type EngineAssignment, type Instance, type Model, type RaceEvent } from '@shift-scheduler/engine';
import { fairnessRelation } from '../fairnessCopy';
import { assignKey } from './view';

type Pair = { before: number; after: number };
export interface Outcome {
  /** Seats that were open in the draft and are filled now. */
  filled: { shift: string; role: string }[];
  seats: Pair & { total: number };
  changes: number; points: number;
  requests: Pair & { total: number };
  /** People placed on a shift they asked to avoid. */
  avoided: Pair;
  /** Fairness lines (a person's weekends or closings over the window) within half a shift of the fair share. */
  nearShare: Pair & { total: number };
  /** By placement on the board now: who was there in the draft (null: nobody). */
  replaced: Map<string, string | null>;
}

export function outcomeOf(inst: Instance, model: Model, before: readonly EngineAssignment[], e: Pick<Extract<RaceEvent, { type: 'improved' }>, 'assignments' | 'changes' | 'deltaPoints'>): Outcome {
  const a = evaluate(model, before), b = evaluate(model, e.assignments);
  const total = inst.demands.reduce((n, d) => n + d.count, 0);
  const stillOpen = new Map(b.unfilledList.map((u) => [u.demand, u.missing]));
  const key = (s: number) => shiftKeyOf(inst.shifts[s]!);
  const near = (x: readonly EngineAssignment[]) => fairnessReport(inst, model, x).filter((l) => fairnessRelation(l.deviation).kind === 'about').length;
  return {
    filled: a.unfilledList.flatMap((u) => Array.from({ length: Math.max(0, u.missing - (stillOpen.get(u.demand) ?? 0)) }, () => ({ shift: key(u.shift), role: u.role }))),
    seats: { before: total - a.unfilled, after: total - b.unfilled, total },
    changes: e.changes.length, points: Math.round(e.deltaPoints),
    requests: { before: model.preferPairs.length - a.preferMissedCount, after: model.preferPairs.length - b.preferMissedCount, total: model.preferPairs.length },
    avoided: { before: a.avoidHit, after: b.avoidHit },
    nearShare: { before: near(before), after: near(e.assignments), total: fairnessReport(inst, model, e.assignments).length },
    replaced: new Map(e.changes.flatMap((c) => (c.to === null ? [] : [[assignKey({ shift: key(c.shift), role: c.role, employeeId: inst.employees[c.to]!.key }), c.from === null ? null : inst.employees[c.from]!.key] as const]))),
  };
}

export type Headline = { kind: 'seat'; shift: string; role: string } | { kind: 'seats' | 'requests'; count: number } | { kind: 'neutral' };
/** The one thing to say first. A gain is named only when the numbers show it; otherwise the line is neutral. */
export function headline(o: Outcome): Headline {
  const gained = o.seats.after - o.seats.before;
  if (gained === 1 && o.filled.length === 1) return { kind: 'seat', ...o.filled[0]! };
  if (gained > 0) return { kind: 'seats', count: gained };
  if (o.seats.after === o.seats.before && o.requests.after > o.requests.before) return { kind: 'requests', count: o.requests.after - o.requests.before };
  return { kind: 'neutral' };
}
