// OKR-3 oracle (story 1.8 diagnostic): `npm run bench:fairness-oracle`. Solves all 4 weeks of a sequence as ONE MILP
// with perfect knowledge of every week's availability (no real scheduler has that), with the same objective weights,
// and the fairness terms on the 4-week totals. Its weekend / closing spreads are the best any week-by-week method can
// hope for under these weights: a lower bound for the ledger. ORACLE_METRIC=avail (default) optimizes the FINAL OKR-3
// metric (availability-aware deviation, the project owner 2026-12-05); =share the superseded eligible-only share; =spread the PRD v1
// metric. ORACLE_SET picks the sequences (heldout-v3 gives the reference for the Excellent band). Output:
// results/fairness-oracle-<set>.json (avail) or -<set>-<metric>.json.
import fs from 'node:fs';
import { it } from 'vitest';
import { buildLp, loadHighs } from '../packages/engine/src/highs-entry';
import { buildModel, toInstance } from '../packages/engine/src/index';
import { EXPOSED_HELDOUT_SEQUENCES, HELDOUT_V2_SEQUENCES, HELDOUT_V3_SEQUENCES, TUNING_EXTRA_SEQUENCES, TUNING_SEQUENCES, sequenceWeeks } from './fairness-sequences';
import { shareDevMetric, spreadMetric } from './fairness-run';
const summarize = (out: any) => Object.fromEntries(Object.entries(out).map(([k, r]: [string, any]) => [k, { metric: r.metric, status: r.status, objective: Math.round(r.obj), bound: Math.round(r.bound),
  weekendDev: r.weekendDev, closingDev: r.closingDev, weekendShareDevEligOnly: r.weekendShareDev, closingShareDevEligOnly: r.closingShareDev, weekendSpread: r.weekendSpread, closingSpread: r.closingSpread }]));
const METRIC = (process.env.ORACLE_METRIC ?? 'avail') as 'avail' | 'share' | 'spread';
const KW = new Set(['Minimize', 'Subject', 'To', 'Bounds', 'General', 'Binary', 'End', 'obj']);
const SETS = { tuning: TUNING_SEQUENCES, 'tuning-extra': TUNING_EXTRA_SEQUENCES, heldout: HELDOUT_V2_SEQUENCES, 'heldout-v3': HELDOUT_V3_SEQUENCES, exposed: EXPOSED_HELDOUT_SEQUENCES };
const ORACLE_SET = (process.env.ORACLE_SET ?? 'tuning') as keyof typeof SETS;
const OUT = `./results/fairness-oracle-${ORACLE_SET}${METRIC === 'avail' ? '' : `-${METRIC}`}.json`;
it(`joint 4-week oracle (${ORACLE_SET} sequences)`, async () => {
  const out: any = {};
  for (const seed of (process.env.ORACLE_SEEDS ?? SETS[ORACLE_SET].join(',')).split(',').map(Number)) {
    const weeks = sequenceWeeks(seed);
    // Weekly pieces carry the spread rows (weight 0, dropped below); the joint fairness term is added on the 4-week totals.
    const models = weeks.map((w) => buildModel(toInstance({ ...w, history: [] }), { fairness: 'spread' }));
    const obj: string[] = [], rows: string[] = [], bounds: string[] = [], gens: string[] = [], bins: string[] = [];
    const xsAll: { w: number; e: number; s: number; name: string }[] = [];
    models.forEach((m, w) => {
      const mm = { ...m, weights: { ...m.weights, fairWeekend: 0, fairClosing: 0 } };
      const { lp, xs } = buildLp(mm as any);
      const ren = (t: string) => t.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (k) => (KW.has(k) ? k : `w${w}_${k}`));
      const sec = (a: string, b: string) => { const i = lp.indexOf(a), j = lp.indexOf(b, i + a.length); return lp.slice(i + a.length, j).trim(); };
      const o = sec('obj:', '\nSubject To').replace(/\s+0 mx\w+|\s*[-+]\s*0 m[xn]\w+/g, '');
      obj.push(ren(o));
      rows.push(...sec('Subject To', '\nBounds').split('\n').map((r) => ren(r.trim())).filter((r) => r && !/W\w*:|C\w*:/.test(r.split(':')[0]!.replace(/^w\d+_/, '').replace(/^[WC](mx|mn)_\d+$/, 'W:'))));
      bounds.push(...sec('Bounds', '\nGeneral').split('\n').map((r) => ren(r.trim())).filter(Boolean));
      gens.push(ren(sec('General', '\nBinary')));
      bins.push(ren(sec('Binary', '\nEnd')));
      for (const x of xs) xsAll.push({ w, e: x.e, s: x.s, name: `w${w}_${x.name}` });
    });
    const coef = models[0]!.coef;
    const fte = weeks[0]!.employees.map((e) => e.fte);
    for (const [tag, key, elig] of [['JW', 'weekend', 'eligibleWeekend'], ['JC', 'closing', 'eligibleClosing']] as const) {
      const E = new Set<number>(); models.forEach((m) => (m as any)[elig].forEach((e: number) => E.add(e)));
      const sets = models.map((m) => new Set((m as any)[key] as number[]));
      for (const e of E) {
        const terms = xsAll.filter((x) => x.e === e && sets[x.w]!.has(x.s)).map((x) => `${coef[e]} ${x.name}`);
        rows.push(`${tag}mx_${e}: mx${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} >= 0`, `${tag}mn_${e}: mn${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} <= 0`);
      }
      obj.push(`30 mx${tag} - 30 mn${tag}`);
    }
    if (METRIC === 'avail') {
      // FINAL OKR-3 metric: dev_i = sum_w c_iw - sum_w [i eligible in w] FTE_i / F_w x T_w, T_w = shifts of week-w eligible
      // employees (the oracle's own totals, so owed is linear in x). z >= |dev_i| for i eligible in any week, 3,000 per shift.
      obj.splice(obj.length - 2, 2);
      for (const [tag, key, elig] of [['AW', 'weekend', 'eligibleWeekend'], ['AC', 'closing', 'eligibleClosing']] as const) {
        const eligW = models.map((m) => new Set((m as any)[elig] as number[]));
        const E = new Set<number>(); eligW.forEach((s) => s.forEach((e) => E.add(e)));
        const sets = models.map((m) => new Set((m as any)[key] as number[]));
        const vars = xsAll.filter((x) => sets[x.w]!.has(x.s));
        const F = eligW.map((s) => [...s].reduce((t, e) => t + fte[e]!, 0));
        for (const i of E) {
          const lin = vars.map((x) => ({ c: (x.e === i ? 1 : 0) - (eligW[x.w]!.has(i) && eligW[x.w]!.has(x.e) ? fte[i]! / F[x.w]! : 0), v: x.name })).filter((t) => Math.abs(t.c) > 1e-12);
          const fmt = (sign: number) => lin.map(({ c, v }) => `${sign * c >= 0 ? '+' : '-'} ${Math.abs(c).toFixed(9)} ${v}`).join(' ');
          rows.push(`${tag}p_${i}: z${tag} ${fmt(-1)} >= 0`, `${tag}n_${i}: z${tag} ${fmt(1)} >= 0`);
        }
        obj.push(`3000 z${tag}`);
      }
    }
    if (METRIC === 'share') {
      // Replace the spread term by the OKR-3 option-A metric: z >= |count_i - FTE_i / F x total| over eligible i, 3,000 per shift.
      obj.splice(obj.length - 2, 2);
      for (const [tag, key, elig] of [['SW', 'weekend', 'eligibleWeekend'], ['SC', 'closing', 'eligibleClosing']] as const) {
        const E = new Set<number>(); models.forEach((m) => (m as any)[elig].forEach((e: number) => E.add(e)));
        const sets = models.map((m) => new Set((m as any)[key] as number[]));
        const vars = xsAll.filter((x) => E.has(x.e) && sets[x.w]!.has(x.s));
        const F = [...E].reduce((t, e) => t + fte[e]!, 0);
        for (const i of E) {
          const terms = vars.map((x) => { const c = (x.e === i ? 1 : 0) - fte[i]! / F; return `${c >= 0 ? '+' : '-'} ${Math.abs(c).toFixed(8)} ${x.name}`; }).join(' ');
          rows.push(`${tag}p_${i}: z${tag} ${terms.replace(/\+ /g, '#').replace(/- /g, '+ ').replace(/#/g, '- ')} >= 0`, `${tag}n_${i}: z${tag} ${terms} >= 0`);
        }
        obj.push(`3000 z${tag}`);
      }
    }
    // drop the weekly fairness rows (tagged Wmx_/Wmn_/Cmx_/Cmn_ after renaming)
    const keep = rows.filter((r) => !/^w\d+_[WC]m[xn]_\d+:/.test(r));
    const lp = ['Minimize', ' obj: ' + obj.join(' + ').replace(/\+ -/g, '-'), 'Subject To', ...keep.map((r) => ' ' + r), 'Bounds', ...bounds.map((b) => ' ' + b), 'General', ' ' + gens.join(' '), 'Binary', ' ' + bins.join(' '), 'End'].join('\n');
    const highs = await loadHighs();
    const res: any = highs.withModel({ format: 'lp', data: lp }, (mod: any) => {
      mod.options.set({ time_limit: Number(process.env.ORACLE_TIME ?? 600), output_flag: false, random_seed: 1 });
      mod.run();
      const sol = mod.getSolution();
      const on = xsAll.filter((x) => sol.colValue && sol.colValue[mod.getColByName(x.name)] > 0.5);
      const cnt = (key: 'weekend' | 'closing', elig: 'eligibleWeekend' | 'eligibleClosing') => {
        const E = new Set<number>(); models.forEach((m) => (m as any)[elig].forEach((e: number) => E.add(e)));
        const sets = models.map((m) => new Set((m as any)[key] as number[]));
        const c = fte.map(() => 0); for (const x of on) if (sets[x.w]!.has(x.s)) c[x.e]!++;
        // Availability-aware deviation (FINAL OKR-3), from the oracle's per-week counts.
        const owed = fte.map(() => 0), elw = models.map((m) => new Set((m as any)[elig] as number[]));
        models.forEach((_, w) => {
          const cw = fte.map(() => 0); for (const x of on) if (x.w === w && sets[w]!.has(x.s)) cw[x.e]!++;
          const F = [...elw[w]!].reduce((t, e) => t + fte[e]!, 0), T = [...elw[w]!].reduce((t, e) => t + cw[e]!, 0);
          for (const e of elw[w]!) owed[e] = owed[e]! + (fte[e]! * T) / F;
        });
        const dev = +Math.max(0, ...[...E].map((e) => Math.abs(c[e]! - owed[e]!))).toFixed(3);
        return { spread: spreadMetric(c, E, fte), shareDev: shareDevMetric(c, E, fte), dev };
      };
      const mW = cnt('weekend', 'eligibleWeekend'), mC = cnt('closing', 'eligibleClosing');
      return { metric: METRIC, weekendDev: mW.dev, closingDev: mC.dev, weekendSpread: mW.spread, closingSpread: mC.spread, weekendShareDev: mW.shareDev, closingShareDev: mC.shareDev, status: mod.getModelStatus(), obj: mod.getObjectiveValue(), bound: Number(mod.info.get('mip_dual_bound')), mxJW: sol.colValue?.[mod.getColByName('mxJW')], mnJW: sol.colValue?.[mod.getColByName('mnJW')], mxJC: sol.colValue?.[mod.getColByName('mxJC')], mnJC: sol.colValue?.[mod.getColByName('mnJC')], assigned: on.length };
    });
    out[seed] = res;
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(new URL(OUT, import.meta.url), JSON.stringify(summarize(out), null, 2) + '\n');
  }
}, 3600000);
