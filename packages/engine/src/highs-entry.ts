// The only module that imports `highs` (AD-15). Imported by the solver worker and the Node fallback only.
// Exact leg of the race (ADR-001 option 3): the shared model as a MILP in CPLEX LP format, solved from scratch by
// single-threaded HiGHS WASM with a node budget. Ported from spikes/solver/src/solvers/highs.js (race mode only).
import highsLoader from 'highs';
import { fairParts, type Model } from './model';
import type { ExactResult } from './race';
import type { Assignment } from './validate';

type Highs = Awaited<ReturnType<typeof highsLoader>>;
let highsPromise: Promise<Highs> | null = null;

/** Loads the WASM once. In the browser pass locateFile (the bundled .wasm URL); in Node the package finds it. */
export function loadHighs(locateFile?: (file: string) => string): Promise<Highs> {
  if (!highsPromise) {
    const quiet = () => {};
    highsPromise = highsLoader({ print: quiet, printErr: quiet, ...(locateFile ? { locateFile } : {}) } as Parameters<typeof highsLoader>[0]);
  }
  return highsPromise;
}

export function buildLp(model: Model) {
  const W = model.weights;
  const pairs = new Set(model.legal.map(([e, d]) => `${e}|${d}`));
  // A lock outside the legal set (an acknowledged adult override) still gets a variable, fixed to 1 below.
  const extra = model.locks.filter((l) => !pairs.has(`${l.e}|${l.d}`)).map((l) => [l.e, l.d] as [number, number]);
  const xs = [...model.legal, ...extra].map(([e, d]) => ({ e, d, s: model.demands[d]!.shift, name: `x_${e}_${d}` }));
  const byEmpShift = new Map<string, string[]>();
  for (const x of xs) { const k = `${x.e}|${x.s}`; if (!byEmpShift.has(k)) byEmpShift.set(k, []); byEmpShift.get(k)!.push(x.name); }
  const y = (e: number, s: number) => byEmpShift.get(`${e}|${s}`) ?? [];
  const sum = (terms: string[]) => terms.join(' + ');
  const obj: string[] = [], rows: string[] = [], generals: string[] = [], bounds: string[] = [];
  for (const d of model.demands) {
    const vars = xs.filter((x) => x.d === d.id).map((x) => x.name);
    rows.push(`dem_${d.id}: ${vars.length ? sum(vars) + ' + ' : ''}u_${d.id} = ${d.count}`);
    bounds.push(`0 <= u_${d.id} <= ${d.count}`);
    generals.push(`u_${d.id}`);
    obj.push(`${d.weight} u_${d.id}`);
  }
  model.locks.forEach((l, i) => rows.push(`lock_${i}: x_${l.e}_${l.d} = 1`));
  const conflict = new Set(model.conflicts.map(([a, b]) => `${a}|${b}`));
  const binaries = xs.map((x) => x.name);
  for (let e = 0; e < model.nEmp; e++) {
    const myShifts = model.shifts.filter((s) => y(e, s.id).length);
    for (const s of myShifts) if (y(e, s.id).length > 1) rows.push(`one_${e}_${s.id}: ${sum(y(e, s.id))} <= 1`);
    for (const [a, b] of model.conflicts) if (y(e, a).length && y(e, b).length) rows.push(`cf_${e}_${a}_${b}: ${sum([...y(e, a), ...y(e, b)])} <= 1`);
    const total = myShifts.reduce((t, s) => t + s.dur, 0);
    if (total > model.maxWeekMin[e]!) rows.push(`hrs_${e}: ${myShifts.flatMap((s) => y(e, s.id).map((v) => `${s.dur} ${v}`)).join(' + ')} <= ${model.maxWeekMin[e]}`);
    // Per-day caps (A6/Y2, A4/Y3), only where two same-day shifts can both be worked (onePerDay off).
    for (let day = 0; day < 7; day++) {
      const today = myShifts.filter((s) => s.day === day);
      const pairOk = today.some((a, i) => today.slice(i + 1).some((b) => !conflict.has(`${Math.min(a.id, b.id)}|${Math.max(a.id, b.id)}`)));
      if (!pairOk) continue;
      const cap = day === model.restDay ? Math.min(model.dayMaxMin[e]!, model.eveMaxMin[e]!) : model.dayMaxMin[e]!;
      if (today.reduce((t, s) => t + s.dur, 0) > cap) rows.push(`day_${e}_${day}: ${today.flatMap((s) => y(e, s.id).map((v) => `${s.dur} ${v}`)).join(' + ')} <= ${cap}`);
    }
    // Weekly rest: at least one window with no assigned shift.
    const ws = model.windows.map((w, i) => ({ i, sh: w.shifts.filter((s) => y(e, s).length) }));
    if (ws.every((w) => w.sh.length)) {
      for (const w of ws) for (const s of w.sh) rows.push(`rw_${e}_${w.i}_${s}: ${sum(y(e, s))} + r_${e}_${w.i} <= 1`);
      rows.push(`rest_${e}: ${ws.map((w) => `r_${e}_${w.i}`).join(' + ')} >= 1`);
    }
  }
  for (let e = 0; e < model.nEmp; e++) {
    const ws = model.windows.map((w, i) => ({ i, sh: w.shifts.filter((s) => y(e, s).length) }));
    if (ws.every((w) => w.sh.length)) for (const w of ws) binaries.push(`r_${e}_${w.i}`);
  }
  const fair = (tag: string, elig: number[], set: number[], hist: number[], weight: number) => {
    if (!elig.length) return;
    for (const e of elig) {
      const terms = set.flatMap((s) => y(e, s).map((v) => `${model.coef[e]} ${v}`));
      const c = model.coef[e]! * hist[e]!;
      rows.push(`${tag}mx_${e}: mx${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} >= ${c}`);
      rows.push(`${tag}mn_${e}: mn${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} <= ${c}`);
    }
    obj.push(`${weight} mx${tag}`, `- ${weight} mn${tag}`);
  };
  // 'share' (OKR-3, availability-aware; same definition as fairnessValue in model.ts): for i in the fairness set,
  // dev_i = h_i + c_i - owed_i - [i eligible this week] fte_i / F x C, with C = this week's shifts of eligible employees.
  // z >= 100 |dev_i| (largest) and t_i >= 100 |dev_i| (total, weight shareSum).
  const share = (tag: string, elig: number[], set: number[], hist: number[], weight: number) => {
    const { set: fset, owed, mask } = fairParts(model, tag === 'W' ? 'W' : 'C');
    const F = elig.reduce((t, e) => t + model.fte[e]!, 0);
    const vars = elig.flatMap((e) => set.flatMap((s) => y(e, s).map((v) => ({ e, v }))));
    if (!fset.length) return;
    for (const i of fset) {
      const k = mask[i] ? model.fte[i]! / F : 0;
      const lin = vars.map(({ e, v }) => ({ c: 100 * ((e === i ? 1 : 0) - k), v })).filter((t) => Math.abs(t.c) > 1e-12);
      const fmt = (sign: number) => lin.map(({ c, v }) => `${sign * c >= 0 ? '+' : '-'} ${Math.abs(c).toFixed(9)} ${v}`).join(' ');
      const rhs = 100 * (hist[i]! - owed[i]!);
      rows.push(`${tag}sp_${i}: z${tag} ${fmt(-1)} >= ${rhs.toFixed(9)}`, `${tag}sn_${i}: z${tag} ${fmt(1)} >= ${(-rhs).toFixed(9)}`);
      if (model.shareSum > 0) rows.push(`${tag}tp_${i}: t${tag}_${i} ${fmt(-1)} >= ${rhs.toFixed(9)}`, `${tag}tn_${i}: t${tag}_${i} ${fmt(1)} >= ${(-rhs).toFixed(9)}`);
    }
    obj.push(`${weight} z${tag}`);
    if (model.shareSum > 0) for (const i of fset) obj.push(`${weight * model.shareSum} t${tag}_${i}`);
  };
  const fairTerm = model.fairness === 'share' ? share : fair;
  fairTerm('W', model.eligibleWeekend, model.weekend, model.histWeekend, W.fairWeekend);
  fairTerm('C', model.eligibleClosing, model.closing, model.histClosing, W.fairClosing);
  for (const [e, s] of model.avoidPairs) for (const v of y(e, s)) obj.push(`${W.avoid} ${v}`);
  for (const [e, s] of model.preferPairs) for (const v of y(e, s)) obj.push(`- ${W.preferMissed} ${v}`);
  const constant = W.preferMissed * model.preferPairs.length;
  const objStr = obj.join(' + ').replace(/\+ -/g, '-');
  const lp = ['Minimize', ` obj: ${objStr}`, 'Subject To', ...rows.map((r) => ` ${r}`), 'Bounds', ...bounds.map((b) => ` ${b}`),
    'General', ` ${generals.join(' ')}`, 'Binary', ` ${binaries.join(' ')}`, 'End'].join('\n');
  return { lp, xs, constant };
}

/** Solve the model with HiGHS. Deterministic under a node budget; timeLimitSec is only the hang guard. */
export async function solveExact(model: Model, { seed = 1, nodeLimit = 50, timeLimitSec = 300 }: { seed?: number; nodeLimit?: number; timeLimitSec?: number } = {}): Promise<ExactResult> {
  const highs = await loadHighs();
  const { lp, xs, constant } = buildLp(model);
  const ms = highs.constants.modelStatus as Record<string, number>;
  return highs.withModel({ format: 'lp', data: lp }, (mod: any) => {
    mod.options.set({ time_limit: timeLimitSec, random_seed: seed, output_flag: false, mip_max_nodes: nodeLimit });
    mod.run();
    const code = mod.getModelStatus();
    const status = (Object.keys(ms).find((k) => ms[k] === code) ?? String(code)).toUpperCase();
    // With no incumbent yet (e.g. the time limit hit first) getSolution throws; that is "no schedule", not an error.
    let sol: { colValue?: number[] } = {};
    try { sol = mod.getSolution(); } catch { if (!/TIME|INTERRUPT|LIMIT/.test(status)) throw new Error(`HiGHS returned no solution (${status})`); }
    const assignments: Assignment[] = [];
    if (sol.colValue) for (const x of xs) if (sol.colValue[mod.getColByName(x.name)]! > 0.5) assignments.push({ e: x.e, s: x.s, role: model.demands[x.d]!.role });
    return {
      assignments, status,
      objective: mod.getObjectiveValue() + constant,
      bound: Number(mod.info.get('mip_dual_bound')) + constant,
      nodes: Number(mod.info.get('mip_node_count')),
      timedOut: /TIME/.test(status),
    };
  }) as ExactResult;
}
