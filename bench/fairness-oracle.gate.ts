// OKR-3 oracle (story 1.8 diagnostic): `npm run bench:fairness-oracle`. Solves all 4 weeks of a sequence as ONE MILP
// with perfect knowledge of every week's availability (no real scheduler has that), with the same objective weights,
// and the fairness terms on the 4-week totals. Its weekend / closing spreads are the best any week-by-week method can
// hope for under these weights: a lower bound for the ledger. Tuning sequences only (held-out stays for the gate).
import fs from 'node:fs';
import { it } from 'vitest';
import { buildLp, loadHighs } from '../packages/engine/src/highs-entry';
import { buildModel, toInstance } from '../packages/engine/src/index';
import { TUNING_SEQUENCES, sequenceWeeks } from './fairness-sequences';
const summarize = (out: any) => Object.fromEntries(Object.entries(out).map(([k, r]: [string, any]) => [k, { status: r.status, objective: r.obj, bound: r.bound,
  weekendSpread: +((r.mxJW - r.mnJW) / 100).toFixed(2), closingSpread: +((r.mxJC - r.mnJC) / 100).toFixed(2) }]));
const KW = new Set(['Minimize', 'Subject', 'To', 'Bounds', 'General', 'Binary', 'End', 'obj']);
it('joint 4-week oracle (tuning sequences)', async () => {
  const out: any = {};
  for (const seed of (process.env.ORACLE_SEEDS ?? TUNING_SEQUENCES.join(',')).split(',').map(Number)) {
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
    for (const [tag, key, elig] of [['JW', 'weekend', 'eligibleWeekend'], ['JC', 'closing', 'eligibleClosing']] as const) {
      const E = new Set<number>(); models.forEach((m) => (m as any)[elig].forEach((e: number) => E.add(e)));
      const sets = models.map((m) => new Set((m as any)[key] as number[]));
      for (const e of E) {
        const terms = xsAll.filter((x) => x.e === e && sets[x.w]!.has(x.s)).map((x) => `${coef[e]} ${x.name}`);
        rows.push(`${tag}mx_${e}: mx${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} >= 0`, `${tag}mn_${e}: mn${tag}${terms.length ? ' - ' + terms.join(' - ') : ''} <= 0`);
      }
      obj.push(`30 mx${tag} - 30 mn${tag}`);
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
      return { status: mod.getModelStatus(), obj: mod.getObjectiveValue(), bound: Number(mod.info.get('mip_dual_bound')), mxJW: sol.colValue?.[mod.getColByName('mxJW')], mnJW: sol.colValue?.[mod.getColByName('mnJW')], mxJC: sol.colValue?.[mod.getColByName('mxJC')], mnJC: sol.colValue?.[mod.getColByName('mnJC')], assigned: on.length };
    });
    out[seed] = res;
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(new URL('./results/fairness-oracle-latest.json', import.meta.url), JSON.stringify(summarize(out), null, 2) + '\n');
  }
}, 3600000);
