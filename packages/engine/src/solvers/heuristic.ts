// @ts-nocheck
// Heuristic solver (ADR-001 option 3, first leg of the race). Greedy construction by scarcity, then seeded
// simulated annealing over reassign / swap / fill / ejection moves. Deterministic for a given seed: the budget is
// an iteration count, never wall time (AD-2). Ported line by line from spikes/solver/src/solvers/heuristic.js;
// the parity test checks it returns the spike's exact schedule. One addition: per-day caps summed over shifts
// (the spike always had onePerDay on, where a single shift's static check suffices; the property test found the gap).
// @ts-nocheck (line 1): type checking is off inside this file only: the hot loop indexes typed arrays thousands of times per iteration and
// strict index checks would mean ~150 non-null assertions. The exported signature below is still typed for callers,
// and correctness is pinned by the parity test (bit-exact vs the spike) and the property tests (zero violations).
import { fairnessValue, type Model } from '../model';
import type { Assignment } from '../validate';
import { mulberry32, randInt } from '../rng';

export interface HeuristicResult {
  assignments: Assignment[]; objective: number; status: 'HEURISTIC';
  stats: { greedyObjective: number; iterations: number; accepted: number };
}

export function solveHeuristic(model: Model, { seed = 1, iterations = 150000 }: { seed?: number; iterations?: number } = {}): HeuristicResult {
  const K = Math.max(model.shifts.length, model.demands.length) + 1; // pair key multiplier (spike: 1000)
  const rand = mulberry32(seed);
  const n = model.nEmp, S = model.shifts.length, D = model.demands.length;
  const W = model.weights;
  const conflict = Array.from({ length: S }, () => new Uint8Array(S));
  for (const [a, b] of model.conflicts) { conflict[a][b] = 1; conflict[b][a] = 1; }
  for (let s = 0; s < S; s++) conflict[s][s] = 1;
  const legalByDemand = Array.from({ length: D }, () => []);
  const legalSet = new Set();
  for (const [e, d] of model.legal) { legalByDemand[d].push(e); legalSet.add(e * K + d); }
  const isW = new Uint8Array(S), isC = new Uint8Array(S);
  for (const s of model.weekend) isW[s] = 1;
  for (const s of model.closing) isC[s] = 1;
  const prefer = new Set(model.preferPairs.map(([e, s]) => e * K + s));
  const avoid = new Set(model.avoidPairs.map(([e, s]) => e * K + s));

  // State
  const empShift = Array.from({ length: n }, () => new Int16Array(S).fill(-1)); // demand id or -1
  const empList = Array.from({ length: n }, () => []); // shift ids
  const minutes = new Int32Array(n), wk = new Int32Array(n), cl = new Int32Array(n);
  const dayMin = new Int32Array(n * 7); // minutes per (employee, start day): per-day caps when onePerDay is off
  const fill = Array.from({ length: D }, () => []); // employees on demand
  let unfilledCost = model.demands.reduce((t, d) => t + d.count * d.weight, 0);
  let avoidHits = 0, preferHits = 0, filled = 0;

  const restBuf = [];
  const restOk = (e, add) => {
    // Same result as sorting [...empList[e], add] by start, without allocating (hot path).
    const list = restBuf; list.length = 0;
    for (const sid of empList[e]) list.push(model.shifts[sid]);
    list.push(model.shifts[add]);
    for (let i = 1; i < list.length; i++) { const t = list[i]; let j = i - 1; while (j >= 0 && list[j].start > t.start) { list[j + 1] = list[j]; j--; } list[j + 1] = t; }
    let prev = 0, best = 0;
    for (const t of list) { if (t.start - prev > best) best = t.start - prev; if (t.end > prev) prev = t.end; }
    if (model.horizon - prev > best) best = model.horizon - prev;
    return best >= model.weeklyRestMin;
  };
  const canAdd = (e, d) => {
    const s = model.demands[d].shift;
    if (!legalSet.has(e * K + d) || empShift[e][s] !== -1) return false;
    for (const o of empList[e]) if (conflict[s][o]) return false;
    if (minutes[e] + model.shifts[s].dur > model.maxWeekMin[e]) return false;
    const sh = model.shifts[s], today = dayMin[e * 7 + sh.day] + sh.dur;
    if (today > model.dayMaxMin[e] || (sh.day === model.restDay && today > model.eveMaxMin[e])) return false;
    return restOk(e, s);
  };
  const add = (e, d) => {
    const dm = model.demands[d], s = dm.shift;
    empShift[e][s] = d; empList[e].push(s); filled++; minutes[e] += model.shifts[s].dur;
    dayMin[e * 7 + model.shifts[s].day] += model.shifts[s].dur;
    wk[e] += isW[s]; cl[e] += isC[s]; fill[d].push(e); unfilledCost -= dm.weight;
    if (avoid.has(e * K + s)) avoidHits++;
    if (prefer.has(e * K + s)) preferHits++;
  };
  const remove = (e, d) => {
    const dm = model.demands[d], s = dm.shift;
    empShift[e][s] = -1; empList[e].splice(empList[e].indexOf(s), 1); filled--; minutes[e] -= model.shifts[s].dur;
    dayMin[e * 7 + model.shifts[s].day] -= model.shifts[s].dur;
    wk[e] -= isW[s]; cl[e] -= isC[s]; fill[d].splice(fill[d].indexOf(e), 1); unfilledCost += dm.weight;
    if (avoid.has(e * K + s)) avoidHits--;
    if (prefer.has(e * K + s)) preferHits--;
  };
  const spread = (elig, cnt, hist) => fairnessValue(model, elig, cnt, hist);
  const cost = () => unfilledCost + W.fairWeekend * spread(model.eligibleWeekend, wk, model.histWeekend)
    + W.fairClosing * spread(model.eligibleClosing, cl, model.histClosing)
    + W.avoid * avoidHits + W.preferMissed * (model.preferPairs.length - preferHits);

  // ---- Locks (INV-9, story 1.9): placed first, never removed. A lock may break an adult rule (the manager overrode
  // it and acknowledges at publish); it is placed anyway, and the validator reports it. ----
  const fixed = new Set();
  const LOCKED = {};
  for (const l of model.locks) { if (empShift[l.e][model.demands[l.d].shift] === -1) { add(l.e, l.d); fixed.add(l.e * K + l.d); } }

  // ---- Greedy: scarcest demands first (leads first), cheapest feasible employee ----
  const order = [...Array(D).keys()].sort((a, b) => {
    const ra = legalByDemand[a].length / model.demands[a].count, rb = legalByDemand[b].length / model.demands[b].count;
    return (model.demands[b].weight - model.demands[a].weight) || ra - rb || a - b;
  });
  for (const d of order) {
    const s = model.demands[d].shift;
    for (let k = fill[d].length; k < model.demands[d].count; k++) {
      let best = -1, bestScore = Infinity;
      for (const e of legalByDemand[d]) {
        if (!canAdd(e, d)) continue;
        const score = minutes[e] / model.maxWeekMin[e] + (avoid.has(e * K + s) ? 0.5 : 0) - (prefer.has(e * K + s) ? 0.3 : 0)
          + (isW[s] ? 0.2 * model.coef[e] * (wk[e] + model.histWeekend[e]) / 100 : 0) + (isC[s] ? 0.2 * model.coef[e] * (cl[e] + model.histClosing[e]) / 100 : 0) + rand() * 1e-3;
        if (score < bestScore) { bestScore = score; best = e; }
      }
      if (best >= 0) add(best, d);
    }
  }
  const greedyCost = cost();

  // Ejection chain used by the directed moves: put employee x on demand d, displacing `out` (an employee on d, or -1).
  // If x is blocked (conflicting shift, or weekly-hours cap), x first drops one of their own assignments d2, avoiding
  // shifts flagged by `keep` (so a fairness move does not just shuffle the same metric). d2 then goes to `out`, or else
  // to any legal employee; otherwise it stays open and the cost function judges the trade. Returns false (caller undoes)
  // when x still cannot be placed.
  const demandsOfShift = Array.from({ length: S }, () => []);
  for (let d = 0; d < D; d++) demandsOfShift[model.demands[d].shift].push(d);
  let place = null;

  // ---- Simulated annealing ----
  const snapshot = () => fill.map((f) => f.slice());
  let cur = greedyCost, best = cur, bestSnap = snapshot();
  const T0 = 3000, T1 = 5;
  // The i-th (e, d) pair in demand order, then fill order: what allDemandsWithFill()[i] was, without building the list.
  const nthFilled = (i) => { for (let d = 0; d < D; d++) { if (i < fill[d].length) return [fill[d][i], d]; i -= fill[d].length; } return null; };
  let accepted = 0;
  for (let it = 0; it < iterations; it++) {
    const T = T0 * Math.pow(T1 / T0, it / iterations);
    const r = rand();
    const undo = [];
    const doRemove = (e, d) => { if (fixed.has(e * K + d)) throw LOCKED; remove(e, d); undo.push(['a', e, d]); };
    const doAdd = (e, d) => { add(e, d); undo.push(['r', e, d]); };
    let moved = false;
    place = (x, d, out, keep) => {
      const s = model.demands[d].shift;
      if (empShift[x][s] !== -1) return false;
      if (out >= 0) doRemove(out, d);
      else if (fill[d].length >= model.demands[d].count) return false;
      let d2 = -1;
      if (!canAdd(x, d)) {
        const blockers = empList[x].filter((o) => conflict[s][o]);
        const pool = blockers.length ? blockers : empList[x].filter((o) => !keep || !keep[o]);
        if (!pool.length || blockers.length > 1) return false;
        d2 = empShift[x][pool[randInt(rand, pool.length)]];
        doRemove(x, d2);
        if (!canAdd(x, d)) return false;
      }
      doAdd(x, d);
      if (d2 >= 0) {
        if (out >= 0 && canAdd(out, d2)) doAdd(out, d2);
        else { const c2 = legalByDemand[d2]; for (let k = 0, st = randInt(rand, c2.length); k < c2.length; k++) { const e3 = c2[(st + k) % c2.length]; if (e3 !== x && canAdd(e3, d2)) { doAdd(e3, d2); break; } } }
      }
      return true;
    };
    try {
    if (r < 0.3) {
      // fill an unfilled unit, possibly via ejection (move a blocker off its conflicting shift and refill that)
      const open = [];
      for (let d = 0; d < D; d++) if (fill[d].length < model.demands[d].count) open.push(d);
      if (open.length) {
        const d = open[randInt(rand, open.length)];
        const cands = legalByDemand[d];
        const e = cands.length ? cands[randInt(rand, cands.length)] : -1;
        if (e < 0) { /* nobody can legally fill this demand */ } else if (canAdd(e, d)) { doAdd(e, d); moved = true; } else if (empShift[e][model.demands[d].shift] === -1) {
          const s = model.demands[d].shift;
          const blockers = empList[e].filter((o) => conflict[s][o]);
          if (blockers.length === 1) {
            const d2 = empShift[e][blockers[0]];
            doRemove(e, d2);
            if (canAdd(e, d)) {
              doAdd(e, d); moved = true;
              const c2 = legalByDemand[d2];
              for (let k = 0, st = randInt(rand, c2.length); k < c2.length; k++) { const e3 = c2[(st + k) % c2.length]; if (canAdd(e3, d2)) { doAdd(e3, d2); break; } }
            }
          }
        }
      }
    } else if (r < 0.65) {
      // reassign: replace e on (d) with another legal employee
      if (filled) {
        const [e, d] = nthFilled(randInt(rand, filled));
        const cands = legalByDemand[d];
        const e2 = cands[randInt(rand, cands.length)];
        if (e2 !== e) { doRemove(e, d); if (canAdd(e2, d)) { doAdd(e2, d); moved = true; } }
      }
    } else if (r < 0.80) {
      // Directed moves, one per soft objective component. Random reassign/swap almost never hits the specific pair
      // that would lower a component: fairness is a max-min plateau, and employees who should take a shift are often
      // at their weekly-hours cap. Each move targets one violation and repairs it with a short ejection chain (place()).
      const k = rand();
      if (k < 0.45) {
        // fairness: move a weekend (or closing) assignment from an employee at that metric's maximum to one below it
        const useW = rand() < 0.5;
        const elig = useW ? model.eligibleWeekend : model.eligibleClosing, cnt = useW ? wk : cl, hist = useW ? model.histWeekend : model.histClosing, flag = useW ? isW : isC;
        // 'spread': FTE-normalized count; 'share': count above the FTE-proportional fair share (both: give from the top).
        let shareK = 0;
        if (model.fairness === 'share') { let F = 0, T = 0; for (const x of elig) { F += model.fte[x]; T += hist[x] + cnt[x]; } shareK = F ? T / F : 0; }
        const val = model.fairness === 'share' ? (x) => hist[x] + cnt[x] - model.fte[x] * shareK : (x) => model.coef[x] * (hist[x] + cnt[x]);
        const step = model.fairness === 'share' ? () => 1 : (x) => model.coef[x];
        let mx = -Infinity; for (const x of elig) if (val(x) > mx) mx = val(x);
        const top = elig.filter((x) => val(x) === mx && cnt[x] > 0);
        if (top.length) {
          const e1 = top[randInt(rand, top.length)];
          const mine = empList[e1].filter((s) => flag[s]);
          const d1 = empShift[e1][mine[randInt(rand, mine.length)]];
          const cands = legalByDemand[d1].filter((x) => x !== e1 && val(x) + step(x) <= mx);
          if (cands.length) moved = place(cands[randInt(rand, cands.length)], d1, e1, flag);
        }
      } else if (k < 0.75) {
        // missed preference: put the employee on a shift they prefer
        const miss = model.preferPairs.filter(([e, s]) => empShift[e][s] === -1);
        if (miss.length) {
          const [e, s] = miss[randInt(rand, miss.length)];
          const ds = demandsOfShift[s].filter((d) => legalSet.has(e * K + d));
          if (ds.length) { const d = ds[randInt(rand, ds.length)]; moved = place(e, d, fill[d].length ? fill[d][randInt(rand, fill[d].length)] : -1, null); }
        }
      } else {
        // avoid hit: take the employee off a shift they asked to avoid
        const hit = model.avoidPairs.filter(([e, s]) => empShift[e][s] !== -1);
        if (hit.length) {
          const [e, s] = hit[randInt(rand, hit.length)];
          const d = empShift[e][s];
          const cands = legalByDemand[d].filter((x) => x !== e && !avoid.has(x * K + s));
          if (cands.length) moved = place(cands[randInt(rand, cands.length)], d, e, null);
        }
      }
    } else if (r < 0.97) {
      // swap two assignments between two employees
      if (filled > 1) {
        const [e1, d1] = nthFilled(randInt(rand, filled)), [e2, d2] = nthFilled(randInt(rand, filled));
        if (e1 !== e2 && d1 !== d2 && legalSet.has(e1 * K + d2) && legalSet.has(e2 * K + d1)) {
          doRemove(e1, d1); doRemove(e2, d2);
          if (canAdd(e1, d2)) { doAdd(e1, d2); if (canAdd(e2, d1)) { doAdd(e2, d1); moved = true; } }
        }
      }
    } else {
      if (filled) { const [e, d] = nthFilled(randInt(rand, filled)); doRemove(e, d); moved = true; }
    }
    } catch (err) { if (err !== LOCKED) throw err; moved = false; }
    if (!moved) { for (let k = undo.length - 1; k >= 0; k--) { const [t, e, d] = undo[k]; t === 'a' ? add(e, d) : remove(e, d); } continue; }
    const c = cost();
    if (c <= cur || rand() < Math.exp((cur - c) / T)) {
      cur = c; accepted++;
      if (c < best) { best = c; bestSnap = snapshot(); }
    } else {
      for (let k = undo.length - 1; k >= 0; k--) { const [t, e, d] = undo[k]; t === 'a' ? add(e, d) : remove(e, d); }
    }
  }
  const assignments = [];
  bestSnap.forEach((emps, d) => { for (const e of emps) assignments.push({ e, s: model.demands[d].shift, role: model.demands[d].role }); });
  return {
    assignments, objective: best, status: 'HEURISTIC',
    stats: { greedyObjective: greedyCost, iterations, accepted },
  };
}
