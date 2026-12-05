// OKR-3 benchmark sequences (story 1.8): 4 consecutive weeks for the SAME café staff, so the rolling 4-week fairness
// ledger has something real to balance. Roles, FTE, ages, observance and hour caps are fixed per sequence; each week
// gets its own availability ("can't" blocks) and prefer / avoid marks, drawn from the spike generator.
//
// (The spike's 4-week simulation regenerated a different staff every week, so its cumulative spreads of 2-6 mixed up
// four different cafés; this is the first benchmark that matches OKR-3's definition.)
//
// FROZEN 2026-12-04, committed BEFORE any fairness tuning (story 1.8): HELDOUT_SEQUENCES are never run while the ledger
// is being tuned; the decision is made on TUNING_SEQUENCES, then held-out is run once. Staff seeds 800+ / 900+ are used
// nowhere else (spike weeks: 1-20, 500+; tests: 1-100; spike simulations: 1000*sim + week).
import type { WeekInput } from '@shift-scheduler/shared';
// @ts-ignore spike code is plain JS without types
import { generateInstance } from '../spikes/solver/src/generate.js';
import { toWeekInput } from './spike-weeks';

export const TUNING_SEQUENCES = [801, 802, 803, 804, 805];
// HELD-OUT v2, FROZEN 2026-12-05 (the project owner): the first held-out set (901-905) was run once by accident before tuning, so it
// is kept as a reference only. This set is committed before any tuning for OKR-3 option A and run once at the end.
// Staff seeds 701-705 (week seeds 7010-7053) are used nowhere else.
export const HELDOUT_SEQUENCES = [701, 702, 703, 704, 705];
// HELD-OUT v3, FROZEN 2026-12-05 before further tuning: v2 (701-705) was evaluated once with the option-A engine and
// failed Passable on 2/5 (weekend 2.36, 2.23); the 5-sequence tuning set had not shown that failure mode. DEFAULT -
// pending the project owner: v3 replaces v2 as the pass/fail set once approved. Staff seeds 721-730 are used nowhere else.
export const HELDOUT_V3_SEQUENCES = [721, 722, 723, 724, 725, 726, 727, 728, 729, 730];
/** Extended tuning set (added with v3): the first 5 tuning sequences all passed and hid the failure mode. */
export const TUNING_EXTRA_SEQUENCES = [811, 812, 813, 814, 815, 816, 817, 818, 819, 820];
/** Held-out v2, evaluated once (2026-12-05). Reference only from now on. */
export const HELDOUT_V2_SEQUENCES = [701, 702, 703, 704, 705];
/** Exposed once (untuned baseline, 2026-12-05). Reference only: never a pass/fail decision. */
export const EXPOSED_HELDOUT_SEQUENCES = [901, 902, 903, 904, 905];
export const WEEKS_PER_SEQUENCE = 4;

const DAY = 1440, H = 60;
const OBSERVANT_BLOCK: [number, number] = [5 * DAY + 16 * H, 6 * DAY + 20 * H]; // as in the spike generator

/** The 4 weeks of one sequence, as stored inputs without history (the runner fills history from earlier weeks). */
export function sequenceWeeks(staffSeed: number): WeekInput[] {
  const first = Date.UTC(2027, 0, 3) + 7 * ((staffSeed * 5) % 48) * 864e5; // a Sunday; 4 weeks stay inside 2027
  const staff = generateInstance({ seed: staffSeed, variant: 'standard', weekStartDate: first }).employees as any[];
  const weeks = Array.from({ length: WEEKS_PER_SEQUENCE }, (_, w) => {
    const g = generateInstance({ seed: staffSeed * 10 + w, variant: 'standard', weekStartDate: first + 7 * w * 864e5 });
    // Fixed staff; this week's availability and marks (the week generator's observant set is replaced by the staff's).
    g.employees = staff.map((e, i) => {
      const wk = g.employees[i];
      const own = wk.unavailable.filter(([a, b]: [number, number]) => !(wk.observant && a === OBSERVANT_BLOCK[0] && b === OBSERVANT_BLOCK[1]));
      return { ...e, unavailable: e.observant ? [OBSERVANT_BLOCK, ...own] : own, prefer: wk.prefer, avoid: wk.avoid };
    });
    g.id = `seq${staffSeed}-w${w + 1}`;
    return toWeekInput(g);
  });
  // toWeekInput derives birth dates from each week's date; the same people keep week 1's records (ages have a 100-day margin).
  for (const w of weeks) { w.employees = weeks[0]!.employees; w.business.id = `seq${staffSeed}`; w.week.businessId = `seq${staffSeed}`; }
  return weeks;
}
