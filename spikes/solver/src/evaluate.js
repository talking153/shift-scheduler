// Shared objective + OKR-3 fairness metrics. Every solver's output is scored HERE, so the numbers
// are comparable regardless of what each solver reports about itself.
export function evaluate(model, assignments) {
  const W = model.weights;
  const n = model.nEmp;
  const filled = new Map();
  const works = new Set(); // "e|s"
  const wk = new Array(n).fill(0), cl = new Array(n).fill(0), minutes = new Array(n).fill(0), shiftsPer = new Array(n).fill(0);
  const isW = new Set(model.weekend), isC = new Set(model.closing);
  for (const a of assignments) {
    const key = `${a.s}|${a.role}`;
    filled.set(key, (filled.get(key) || 0) + 1);
    works.add(`${a.e}|${a.s}`);
    if (isW.has(a.s)) wk[a.e]++;
    if (isC.has(a.s)) cl[a.e]++;
    minutes[a.e] += model.shifts[a.s].dur;
    shiftsPer[a.e]++;
  }
  let unfilled = 0, unfilledLead = 0, cost = 0, costUnfilled = 0, costUnfilledLead = 0;
  const unfilledList = [];
  for (const d of model.demands) {
    const miss = Math.max(0, d.count - (filled.get(`${d.shift}|${d.role}`) || 0));
    if (miss) { unfilledList.push({ demand: d.id, shift: d.shift, role: d.role, missing: miss }); unfilled += miss; if (d.role === 'lead') unfilledLead += miss; }
    cost += miss * d.weight;
    if (d.role === 'lead') costUnfilledLead += miss * d.weight; else costUnfilled += miss * d.weight;
  }
  const spread = (elig, counts, hist) => {
    if (!elig.length) return { spread: 0, raw: 0 };
    const vals = elig.map((e) => model.coef[e] * (hist[e] + counts[e]));
    return { spread: Math.max(...vals) - Math.min(...vals) };
  };
  const fw = spread(model.eligibleWeekend, wk, model.histWeekend);
  const fc = spread(model.eligibleClosing, cl, model.histClosing);
  cost += W.fairWeekend * fw.spread + W.fairClosing * fc.spread;
  const avoidHit = model.avoidPairs.filter(([e, s]) => works.has(`${e}|${s}`)).length;
  const preferHit = model.preferPairs.filter(([e, s]) => works.has(`${e}|${s}`)).length;
  cost += W.avoid * avoidHit + W.preferMissed * (model.preferPairs.length - preferHit);
  // Objective breakdown (points). The components sum exactly to the objective.
  const components = {
    unfilledLead: costUnfilledLead, unfilledOther: costUnfilled,
    fairWeekend: W.fairWeekend * fw.spread, fairClosing: W.fairClosing * fc.spread,
    avoid: W.avoid * avoidHit, preferMissed: W.preferMissed * (model.preferPairs.length - preferHit),
  };
  return {
    objective: cost, components, avoidHit, preferMissedCount: model.preferPairs.length - preferHit,
    unfilled, unfilledLead, unfilledList,
    // OKR-3: spreads expressed in FTE-normalized shifts (coef is x100)
    weekendSpread: fw.spread / 100, closingSpread: fc.spread / 100,
    preferHonored: model.preferPairs.length ? preferHit / model.preferPairs.length : 1,
    avoidRespected: model.avoidPairs.length ? 1 - avoidHit / model.avoidPairs.length : 1,
    weekendCounts: wk, closingCounts: cl, minutes, shiftsPer,
    assigned: assignments.length,
  };
}
