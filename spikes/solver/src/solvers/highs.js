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

/**
 * MIP start (warm start) from a feasible schedule: a complete column vector. x from the assignments, u = unfilled
 * count per demand, r = the first free 36 h window per employee, mx/mn = current fairness extremes. HiGHS checks the
 * vector itself ("checks rather than assumes feasibility") and uses it as the incumbent if it is feasible.
 */
function startVector(mod, model, lp, xs, assignments) {
  const n = mod.getNumCol ? mod.getNumCol() : null;
  const val = new Map();
  const cols = new Set(lp.match(/(?:x|u|r)_[\d_]+|m[xn][WC]/g));
  const on = new Set(assignments.map((a) => `${a.e}|${a.s}|${a.role}`));
  const filled = new Map();
  for (const x of xs) { const v = on.has(`${x.e}|${x.s}|${model.demands[x.d].role}`) ? 1 : 0; val.set(x.name, v); if (v) filled.set(x.d, (filled.get(x.d) || 0) + 1); }
  for (const d of model.demands) val.set(`u_${d.id}`, d.count - (filled.get(d.id) || 0));
  const works = new Set(assignments.map((a) => `${a.e}|${a.s}`));
  for (let e = 0; e < model.nEmp; e++) {
    let chosen = false;
    model.windows.forEach((w, i) => { const name = `r_${e}_${i}`; if (!cols.has(name)) return; const free = w.shifts.every((s) => !works.has(`${e}|${s}`)); val.set(name, free && !chosen ? 1 : 0); if (free && !chosen) chosen = true; });
  }
  const ext = (tag, elig, set, hist) => {
    if (!elig.length) return;
    const v = elig.map((e) => model.coef[e] * (hist[e] + set.filter((s) => works.has(`${e}|${s}`)).length));
    val.set(`mx${tag}`, Math.max(...v)); val.set(`mn${tag}`, Math.min(...v));
  };
  ext('W', model.eligibleWeekend, model.weekend, model.histWeekend);
  ext('C', model.eligibleClosing, model.closing, model.histClosing);
  const indices = [], values = [];
  for (const [name, v] of val) { if (!cols.has(name)) continue; const j = mod.getColByName(name); if (j != null && j >= 0) { indices.push(j); values.push(v); } }
  return { indices, values, n };
}

export async function solveHighs(model, { timeLimitSec = 5, seed = 1, nodeLimit = null, start = null } = {}) {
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
    let startStatus = null;
    if (start) { const sv = startVector(mod, model, lp, xs, start); mod.setSolution({ indices: sv.indices, values: sv.values }); startStatus = `${sv.indices.length} cols`; }
    mod.run();
    const code = mod.getModelStatus();
    const sol = mod.getSolution();
    const assignments = [];
    for (const x of xs) if (sol.colValue[mod.getColByName(x.name)] > 0.5) assignments.push({ e: x.e, s: x.s, role: model.demands[x.d].role });
    return {
      assignments, code, status: (Object.keys(ms).find((k) => ms[k] === code) || String(code)).toUpperCase(),
      objective: mod.getObjectiveValue() + constant, bound: Number(mod.info.get('mip_dual_bound')) + constant, nodes: Number(mod.info.get('mip_node_count')), startStatus,
    };
  });
  const solveMs = performance.now() - t1;
  return {
    assignments: res.assignments, objective: res.objective, bound: res.bound, status: res.status,
    stats: { loadMs, buildMs, solveMs, nVars, nRows, lpBytes: lp.length, nodeLimit, nodes: res.nodes, statusCode: res.code, wallLimitHit: /TIME/.test(res.status), warmStart: res.startStatus },
  };
}
