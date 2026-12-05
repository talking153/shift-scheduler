// `npm run bench:report`: regenerates the tables in bench/RESULTS.md from the committed JSON in bench/results/.
// Prose outside the <!-- gen:NAME --> ... <!-- /gen:NAME --> markers is kept as written.
import fs from 'node:fs';

const dir = new URL('./results/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
const f2 = (x) => Number(x).toFixed(2);
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

const gate = read('gate.json');
const gateTable = table(['Week', 'First (s)', 'Final (s)', 'Winner', 'Gap', 'OKR-7', 'Violations', 'Honesty'],
  gate.rows.map((r) => [r.week, (r.firstMs / 1000).toFixed(2), (r.finalMs / 1000).toFixed(1), r.winner, `${(r.rel * 100).toFixed(2)}%`, r.pass ? 'pass' : '**miss**', r.violations, `${Math.round(r.honesty * 100)}%`]));
const gateSummary = `OKR-7 ${gate.rows.filter((r) => r.pass).length}/${gate.rows.length}; first max ${(Math.max(...gate.rows.map((r) => r.firstMs)) / 1000).toFixed(2)} s; final max ${(Math.max(...gate.rows.map((r) => r.finalMs)) / 1000).toFixed(1)} s; violations ${gate.rows.reduce((t, r) => t + r.violations, 0)} (run ${gate.date}).`;

const band = (d, or) => (d > 2 ? '**FAIL**' : d <= or + 0.5 ? 'Excellent' : d <= 1.5 ? 'Good' : 'Passable');
const oracle = read('fairness-oracle-heldout-v3.json');
const v3 = read('fairness-heldout-v3.json');
const v3Table = table(['Seq', 'Weekend', 'Oracle', 'Band', 'Closing', 'Oracle', 'Band', 'Oracle status', 'Spread W/C (v1.4)', 'Elig-only W/C (v1.5)', 'Prefer / avoid', 'Unfilled (4 wk)', 'Mismatch'],
  v3.rows.map((r) => { const o = oracle[r.seed]; return [r.seed, f2(r.weekendDev), f2(o.weekendDev), band(r.weekendDev, o.weekendDev), f2(r.closingDev), f2(o.closingDev), band(r.closingDev, o.closingDev), o.status === 7 ? 'optimal' : 'time limit', `${f2(r.weekendSpread)} / ${f2(r.closingSpread)}`, `${f2(r.weekendShareDevEligOnly)} / ${f2(r.closingShareDevEligOnly)}`, `${Math.round(r.preferHonored * 100)}% / ${Math.round(r.avoidRespected * 100)}%`, r.unfilled, r.metricMismatch ? '**yes**' : 'no']; }));
const passable = v3.rows.filter((r) => r.weekendDev <= 2 && r.closingDev <= 2 && !r.violations).length;
const v3Summary = `Passable ${passable}/${v3.rows.length}; Good ${v3.rows.filter((r) => r.weekendDev <= 1.5 && r.closingDev <= 1.5).length}/${v3.rows.length}; violations ${v3.rows.reduce((t, r) => t + r.violations, 0)}; mismatches ${v3.rows.filter((r) => r.metricMismatch).length} (run ${v3.date}).`;

const tuning = [...read('fairness-tuning.json').rows, ...read('fairness-tuning-extra.json').rows];
const tuningTable = table(['Seq', 'Weekend', 'Closing', 'Pass'], tuning.map((r) => [r.seed, f2(r.weekendDev), f2(r.closingDev), r.weekendDev <= 2 && r.closingDev <= 2 ? 'yes' : '**no**']));

const gen = { 'gate-summary': gateSummary, gate: gateTable, 'v3-summary': v3Summary, v3: v3Table, tuning: tuningTable };
const file = new URL('./RESULTS.md', import.meta.url);
let md = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
for (const [name, body] of Object.entries(gen)) {
  const re = new RegExp(`(<!-- gen:${name} -->)[^]*?(<!-- /gen:${name} -->)`);
  if (!re.test(md)) throw new Error(`RESULTS.md has no gen:${name} markers`);
  md = md.replace(re, `$1\n${body}\n$2`);
}
fs.writeFileSync(file, md);
console.log('bench/RESULTS.md regenerated');
