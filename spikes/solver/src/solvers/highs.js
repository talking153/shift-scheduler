// Candidate C: MILP solved in-process by HiGHS compiled to WASM (npm "highs", spike-only dependency).
// Same model as CP-SAT (python/cpsat.py), written in CPLEX LP format.
let highsPromise = null;
const logLines = [];
// Node: import('highs'). Browser worker: setHighsFactory(<default export of highs.mjs>, extraModuleArgs).
let factory = null, factoryArgs = {};
export function setHighsFactory(f, extra = {}) { factory = f; factoryArgs = extra; }
export async function loadHighs() {
  const args = { ...factoryArgs, print: (l) => logLines.push(l), printErr: (l) => logLines.push(l) };
  if (!highsPromise) highsPromise = factory ? factory(args) : import('highs').then((m) => m.default(args));
  return highsPromise;
}

export function buildLp(model) {
  const W = model.weights;
  const xs = model.legal.map(([e, d]) => ({ e, d, s: model.demands[d].shift, name: `x_${e}_${d}` }));
  const byEmpShift = new Map(); // "e|s" -> [var names]
  for (const x of xs) { const k = `${x.e}|${x.s}`; if (!byEmpShift.has(k)) byEmpShift.set(k, []); byEmpShift.get(k).push(x.name); }
  const y = (e, s) => byEmpShift.get(`${e}|${s}`) || [];
  const sum = (terms) => terms.join(' + ');
  const obj = [];
  const rows = [];
  const generals = [];
  const bounds = [];
  // demand coverage with slack
  for (const d of model.demands) {
    const vars = xs.filter((x) => x.d === d.id).map((x) => x.name);
    rows.push(`dem_${d.id}: ${vars.length ? sum(vars) + ' + ' : ''}u_${d.id} = ${d.count}`);
    bounds.push(`0 <= u_${d.id} <= ${d.count}`);
    generals.push(`u_${d.id}`);
    obj.push(`${d.weight} u_${d.id}`);
  }
  for (let e = 0; e < model.nEmp; e++) {
    const myShifts = model.shifts.filter((s) => y(e, s.id).length);
    for (const s of myShifts) if (y(e, s.id).length > 1) rows.push(`one_${e}_${s.id}: ${sum(y(e, s.id))} <= 1`);
    for (const [a, b] of model.conflicts) if (y(e, a).length && y(e, b).length) rows.push(`cf_${e}_${a}_${b}: ${sum([...y(e, a), ...y(e, b)])} <= 1`);
    const total = myShifts.reduce((t, s) => t + s.dur, 0);
    if (total > model.maxWeekMin[e]) rows.push(`hrs_${e}: ${myShifts.flatMap((s) => y(e, s.id).map((v) => `${s.dur} ${v}`)).join(' + ')} <= ${model.maxWeekMin[e]}`);
    // weekly rest: at least one 36 h window with no assigned shift
    const ws = model.windows.map((w, i) => ({ i, sh: w.shifts.filter((s) => y(e, s).length) }));
    if (ws.every((w) => w.sh.length)) {
      for (const w of ws) for (const s of w.sh) rows.push(`rw_${e}_${w.i}_${s}: ${sum(y(e, s))} + r_${e}_${w.i} <= 1`);
      rows.push(`rest_${e}: ${ws.map((w) => `r_${e}_${w.i}`).join(' + ')} >= 1`);
    }
  }
  const binaries = [...xs.map((x) => x.name)];
  for (let e = 0; e < model.nEmp; e++) {
    const ws = model.windows.map((w, i) => ({ i, sh: w.shifts.filter((s) => y(e, s).length) }));
    if (ws.every((w) => w.sh.length)) for (const w of ws) binaries.push(`r_${e}_${w.i}`);
  }
  // fairness spreads
  const fair = (tag, elig, set, hist, weight) => {
    if (!elig.length) return;
    for (const e of elig) {
      const terms = set.flatMap((s) => y(e, s).map((v) => `${model.coef[e]} ${v}`));
      const c = model.coef[e] * hist[e];
      rows.push(`${tag}mx_${e}: mx${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} >= ${c}`);
      rows.push(`${tag}mn_${e}: mn${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} <= ${c}`);
    }
    // mx/mn keep the default lower bound 0 (all normalized counts are >= 0).
    obj.push(`${weight} mx${tag}`, `- ${weight} mn${tag}`);
  };
  fair('W', model.eligibleWeekend, model.weekend, model.histWeekend, W.fairWeekend);
  fair('C', model.eligibleClosing, model.closing, model.histClosing, W.fairClosing);
  for (const [e, s] of model.avoidPairs) for (const v of y(e, s)) obj.push(`${W.avoid} ${v}`);
  for (const [e, s] of model.preferPairs) for (const v of y(e, s)) obj.push(`- ${W.preferMissed} ${v}`);
  const constant = W.preferMissed * model.preferPairs.length;
  const objStr = obj.join(' + ').replace(/\+ -/g, '-');
  const lp = ['Minimize', ` obj: ${objStr}`, 'Subject To', ...rows.map((r) => ` ${r}`), 'Bounds', ...bounds.map((b) => ` ${b}`),
    'General', ` ${generals.join(' ')}`, 'Binary', ` ${binaries.join(' ')}`, 'End'].join('\n');
  return { lp, xs, constant, nVars: binaries.length + generals.length + 4, nRows: rows.length };
}

export async function solveHighs(model, { timeLimitSec = 5, seed = 1, nodeLimit = null } = {}) {
  const tLoad0 = performance.now();
  const highs = await loadHighs();
  const loadMs = performance.now() - tLoad0;
  const t0 = performance.now();
  const { lp, xs, constant, nVars, nRows } = buildLp(model);
  const buildMs = performance.now() - t0;
  const t1 = performance.now();
  // Persistent Model API (highs >= 1.16): unlike the legacy one-shot solve(), it keeps the incumbent when a
  // MIP limit (e.g. mip_max_nodes) stops the search, and exposes the dual bound directly.
  // nodeLimit = deterministic budget (B&B nodes); time_limit is then only a safety net. The WASM build is single-threaded.
  const ms = highs.constants?.modelStatus || {};
  const res = highs.withModel({ format: 'lp', data: lp }, (mod) => {
    const opts = { time_limit: timeLimitSec, random_seed: seed, output_flag: false };
    if (nodeLimit != null) opts.mip_max_nodes = nodeLimit;
    mod.options.set(opts);
    mod.run();
    const code = mod.getModelStatus();
    const sol = mod.getSolution();
    const assignments = [];
    for (const x of xs) if (sol.colValue[mod.getColByName(x.name)] > 0.5) assignments.push({ e: x.e, s: x.s, role: model.demands[x.d].role });
    return {
      assignments, code, status: (Object.keys(ms).find((k) => ms[k] === code) || String(code)).toUpperCase(),
      objective: mod.getObjectiveValue() + constant, bound: Number(mod.info.get('mip_dual_bound')) + constant, nodes: Number(mod.info.get('mip_node_count')),
    };
  });
  const solveMs = performance.now() - t1;
  return {
    assignments: res.assignments, objective: res.objective, bound: res.bound, status: res.status,
    stats: { loadMs, buildMs, solveMs, nVars, nRows, lpBytes: lp.length, nodeLimit, nodes: res.nodes, statusCode: res.code, wallLimitHit: /TIME/.test(res.status) },
  };
}
