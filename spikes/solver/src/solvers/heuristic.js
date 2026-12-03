// Candidate B: pure-JS heuristic. Greedy construction by scarcity, then seeded simulated annealing
// over reassign / swap / fill / ejection moves. Deterministic for a given seed (iteration budget, not wall time).
import { mulberry32, randInt } from '../rng.js';

export function solveHeuristic(model, { seed = 1, iterations = 150000 } = {}) {
  const rand = mulberry32(seed);
  const t0 = performance.now();
  const n = model.nEmp, S = model.shifts.length, D = model.demands.length;
  const W = model.weights;
  const conflict = Array.from({ length: S }, () => new Uint8Array(S));
  for (const [a, b] of model.conflicts) { conflict[a][b] = 1; conflict[b][a] = 1; }
  for (let s = 0; s < S; s++) conflict[s][s] = 1;
  const legalByDemand = Array.from({ length: D }, () => []);
  const legalSet = new Set();
  for (const [e, d] of model.legal) { legalByDemand[d].push(e); legalSet.add(e * 1000 + d); }
  const isW = new Uint8Array(S), isC = new Uint8Array(S);
  for (const s of model.weekend) isW[s] = 1;
  for (const s of model.closing) isC[s] = 1;
  const prefer = new Set(model.preferPairs.map(([e, s]) => e * 1000 + s));
  const avoid = new Set(model.avoidPairs.map(([e, s]) => e * 1000 + s));

  // State
  const empShift = Array.from({ length: n }, () => new Int16Array(S).fill(-1)); // demand id or -1
  const empList = Array.from({ length: n }, () => []); // shift ids
  const minutes = new Int32Array(n), wk = new Int32Array(n), cl = new Int32Array(n);
  const fill = Array.from({ length: D }, () => []); // employees on demand
  let unfilledCost = model.demands.reduce((t, d) => t + d.count * d.weight, 0);
  let avoidHits = 0, preferHits = 0;

  const restOk = (e, add) => {
    const list = [...empList[e], add].map((s) => model.shifts[s]).sort((a, b) => a.start - b.start);
    let prev = 0, best = 0;
    for (const t of list) { if (t.start - prev > best) best = t.start - prev; if (t.end > prev) prev = t.end; }
    if (10080 - prev > best) best = 10080 - prev;
    return best >= 2160;
  };
  const canAdd = (e, d) => {
    const s = model.demands[d].shift;
    if (!legalSet.has(e * 1000 + d) || empShift[e][s] !== -1) return false;
    for (const o of empList[e]) if (conflict[s][o]) return false;
    if (minutes[e] + model.shifts[s].dur > model.maxWeekMin[e]) return false;
    return restOk(e, s);
  };
  const add = (e, d) => {
    const dm = model.demands[d], s = dm.shift;
    empShift[e][s] = d; empList[e].push(s); minutes[e] += model.shifts[s].dur;
    wk[e] += isW[s]; cl[e] += isC[s]; fill[d].push(e); unfilledCost -= dm.weight;
    if (avoid.has(e * 1000 + s)) avoidHits++;
    if (prefer.has(e * 1000 + s)) preferHits++;
  };
  const remove = (e, d) => {
    const dm = model.demands[d], s = dm.shift;
    empShift[e][s] = -1; empList[e].splice(empList[e].indexOf(s), 1); minutes[e] -= model.shifts[s].dur;
    wk[e] -= isW[s]; cl[e] -= isC[s]; fill[d].splice(fill[d].indexOf(e), 1); unfilledCost += dm.weight;
    if (avoid.has(e * 1000 + s)) avoidHits--;
    if (prefer.has(e * 1000 + s)) preferHits--;
  };
  const spread = (elig, cnt, hist) => {
    let mx = -Infinity, mn = Infinity;
    for (const e of elig) { const v = model.coef[e] * (hist[e] + cnt[e]); if (v > mx) mx = v; if (v < mn) mn = v; }
    return elig.length ? mx - mn : 0;
  };
  const cost = () => unfilledCost + W.fairWeekend * spread(model.eligibleWeekend, wk, model.histWeekend)
    + W.fairClosing * spread(model.eligibleClosing, cl, model.histClosing)
    + W.avoid * avoidHits + W.preferMissed * (model.preferPairs.length - preferHits);

  // ---- Greedy: scarcest demands first (leads first), cheapest feasible employee ----
  const order = [...Array(D).keys()].sort((a, b) => {
    const ra = legalByDemand[a].length / model.demands[a].count, rb = legalByDemand[b].length / model.demands[b].count;
    return (model.demands[b].weight - model.demands[a].weight) || ra - rb || a - b;
  });
  for (const d of order) {
    const s = model.demands[d].shift;
    for (let k = 0; k < model.demands[d].count; k++) {
      let best = -1, bestScore = Infinity;
      for (const e of legalByDemand[d]) {
        if (!canAdd(e, d)) continue;
        const score = minutes[e] / model.maxWeekMin[e] + (avoid.has(e * 1000 + s) ? 0.5 : 0) - (prefer.has(e * 1000 + s) ? 0.3 : 0)
          + (isW[s] ? 0.2 * model.coef[e] * (wk[e] + model.histWeekend[e]) / 100 : 0) + (isC[s] ? 0.2 * model.coef[e] * (cl[e] + model.histClosing[e]) / 100 : 0) + rand() * 1e-3;
        if (score < bestScore) { bestScore = score; best = e; }
      }
      if (best >= 0) add(best, d);
    }
  }
  const tGreedy = performance.now() - t0;
  const greedyCost = cost();

  // ---- Simulated annealing ----
  const snapshot = () => fill.map((f) => f.slice());
  let cur = greedyCost, best = cur, bestSnap = snapshot();
  const T0 = 3000, T1 = 5;
  const allDemandsWithFill = () => { const r = []; for (let d = 0; d < D; d++) for (const e of fill[d]) r.push([e, d]); return r; };
  let accepted = 0;
  for (let it = 0; it < iterations; it++) {
    const T = T0 * Math.pow(T1 / T0, it / iterations);
    const r = rand();
    const undo = [];
    const doRemove = (e, d) => { remove(e, d); undo.push(['a', e, d]); };
    const doAdd = (e, d) => { add(e, d); undo.push(['r', e, d]); };
    let moved = false;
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
      const all = allDemandsWithFill();
      if (all.length) {
        const [e, d] = all[randInt(rand, all.length)];
        const cands = legalByDemand[d];
        const e2 = cands[randInt(rand, cands.length)];
        if (e2 !== e) { doRemove(e, d); if (canAdd(e2, d)) { doAdd(e2, d); moved = true; } }
      }
    } else if (r < 0.97) {
      // swap two assignments between two employees
      const all = allDemandsWithFill();
      if (all.length > 1) {
        const [e1, d1] = all[randInt(rand, all.length)], [e2, d2] = all[randInt(rand, all.length)];
        if (e1 !== e2 && d1 !== d2 && legalSet.has(e1 * 1000 + d2) && legalSet.has(e2 * 1000 + d1)) {
          doRemove(e1, d1); doRemove(e2, d2);
          if (canAdd(e1, d2)) { doAdd(e1, d2); if (canAdd(e2, d1)) { doAdd(e2, d1); moved = true; } }
        }
      }
    } else {
      const all = allDemandsWithFill();
      if (all.length) { const [e, d] = all[randInt(rand, all.length)]; doRemove(e, d); moved = true; }
    }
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
    assignments, objective: best, bound: null, status: 'HEURISTIC',
    stats: { greedyObjective: greedyCost, greedyMs: tGreedy, iterations, accepted, solveMs: performance.now() - t0 },
  };
}
