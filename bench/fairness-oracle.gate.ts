// OKR-3 oracle (story 1.8 diagnostic): `npm run bench:fairness-oracle`. Solves all 4 weeks of a sequence as ONE MILP
// with perfect knowledge of every week's availability (no real scheduler has that), with the same objective weights,
// and the fairness terms on the 4-week totals. Its weekend / closing spreads are the best any week-by-week method can
// hope for under these weights: a lower bound for the ledger. ORACLE_METRIC=share (default) optimizes the OKR-3 option-A
// metric (deviation from fair share); =spread the old one. ORACLE_SET=heldout gives the reference for the Excellent band.
import fs from 'node:fs';
import { it } from 'vitest';
import { buildLp, loadHighs } from '../packages/engine/src/highs-entry';
import { buildModel, toInstance } from '../packages/engine/src/index';
import { HELDOUT_SEQUENCES, TUNING_SEQUENCES, sequenceWeeks } from './fairness-sequences';
import { shareDevMetric, spreadMetric } from './fairness-run';
const summarize = (out: any) => Object.fromEntries(Object.entries(out).map(([k, r]: [string, any]) => [k, { metric: r.metric, status: r.status, objective: Math.round(r.obj), bound: Math.round(r.bound),
  weekendShareDev: r.weekendShareDev, closingShareDev: r.closingShareDev, weekendSpread: r.weekendSpread, closingSpread: r.closingSpread }]));
const METRIC = (process.env.ORACLE_METRIC ?? 'share') as 'share' | 'spread';
const KW = new Set(['Minimize', 'Subject', 'To', 'Bounds', 'General', 'Binary', 'End', 'obj']);
const ORACLE_SET = (process.env.ORACLE_SET ?? 'tuning') as 'tuning' | 'heldout';
it(`joint 4-week oracle (${ORACLE_SET} sequences)`, async () => {
  const out: any = {};
  for (const seed of (process.env.ORACLE_SEEDS ?? (ORACLE_SET === 'tuning' ? TUNING_SEQUENCES : HELDOUT_SEQUENCES).join(',')).split(',').map(Number)) {
    const weeks = sequenceWeeks(seed);
    const models = weeks.map((w) => buildModel(toInstance({ ...w, history: [] })));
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
        return { spread: spreadMetric(c, E, fte), shareDev: shareDevMetric(c, E, fte) };
      };
      const mW = cnt('weekend', 'eligibleWeekend'), mC = cnt('closing', 'eligibleClosing');
      return { metric: METRIC, weekendSpread: mW.spread, closingSpread: mC.spread, weekendShareDev: mW.shareDev, closingShareDev: mC.shareDev, status: mod.getModelStatus(), obj: mod.getObjectiveValue(), bound: Number(mod.info.get('mip_dual_bound')), mxJW: sol.colValue?.[mod.getColByName('mxJW')], mnJW: sol.colValue?.[mod.getColByName('mnJW')], mxJC: sol.colValue?.[mod.getColByName('mxJC')], mnJC: sol.colValue?.[mod.getColByName('mnJC')], assigned: on.length };
    });
    out[seed] = res;
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(new URL(`./results/fairness-oracle-${ORACLE_SET}.json`, import.meta.url), JSON.stringify(summarize(out), null, 2) + '\n');
  }
}, 3600000);
