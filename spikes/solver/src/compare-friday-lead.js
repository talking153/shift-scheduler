// One-off check (the project owner, 2026-12-04): does Friday short shift requiresLead=false change the results?
// Runs the race hybrid on the 33 weeks with the old models (results/instances/hybrid, built before the change)
// and with freshly built models, and compares objective, unfilled positions and unfilled leads.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateInstance, buildModel } from './generate.js';
import { evaluate } from './evaluate.js';
import { HELDOUT } from './heldout.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const weeks = [
  ...Array.from({ length: 20 }, (_, i) => ({ seed: i + 1, variant: 'standard', set: 'tuning' })),
  ...[1, 2, 3].map((seed) => ({ seed, variant: 'tight', set: 'tuning' })),
  ...HELDOUT.map((w) => ({ ...w, set: 'heldout' })),
];
const run = (mf) => {
  const of = path.join(os.tmpdir(), `cmp-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  const p = spawnSync(process.execPath, [path.join(ROOT, 'src/run-one.js'), 'hybrid-race', mf, of, '--time', '300', '--nodes', '50', '--iters', '1000000'], { encoding: 'utf8' });
  if (p.status !== 0) throw new Error(p.stderr);
  const r = JSON.parse(fs.readFileSync(of, 'utf8')); fs.rmSync(of, { force: true }); return r;
};
const rows = [];
for (const w of weeks) {
  const id = `${w.variant}-s${w.seed}`;
  const oldMf = path.join(ROOT, 'results', 'instances', 'hybrid', `${id}.model.json`);
  const oldModel = JSON.parse(fs.readFileSync(oldMf, 'utf8'));
  const inst = generateInstance(w);
  const model = buildModel(inst);
  const newMf = path.join(os.tmpdir(), `cmp-new-${id}.model.json`);
  fs.writeFileSync(newMf, JSON.stringify(model));
  const o = run(oldMf), n = run(newMf);
  const eo = evaluate(oldModel, o.assignments), en = evaluate(model, n.assignments);
  const row = { id, set: w.set, oldObj: o.objective, newObj: n.objective, oldUnfilled: eo.unfilled, newUnfilled: en.unfilled,
    oldUnfilledLead: eo.unfilledLead, newUnfilledLead: en.unfilledLead, oldSoft: eo.objective - eo.components.unfilledLead - eo.components.unfilledOther, newSoft: en.objective - en.components.unfilledLead - en.components.unfilledOther, oldDemands: oldModel.demands?.length, newDemands: model.demands?.length };
  rows.push(row); console.log(JSON.stringify(row));
}
fs.writeFileSync(path.join(ROOT, 'results', 'friday-lead-compare.json'), JSON.stringify(rows, null, 1));
