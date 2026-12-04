// Locks (INV-9, AD-6, story 1.9). A rebuild never changes a locked assignment. A lock that breaks a rule is never
// silently kept or dropped: it is either an override (adult rule or availability: kept, and the manager acknowledges
// it at publish) or refused (a minors' rule, which can't be overridden, or a broken reference), and both are reported.
import type { Instance } from './instance';
import { validate, type Violation } from './validate';

export interface LockRef { e: number; s: number; role: string }
export interface LockReport {
  accepted: (LockRef & { d: number })[]; // placed and fixed (overrides included)
  overrides: { lock: LockRef; violations: Violation[] }[]; // accepted, but break an adult rule or availability
  refused: { lock: LockRef; violations: Violation[] }[]; // not placed
}

const STRUCTURAL = new Set(['BAD_REF', 'ROLE', 'OVERFILL', 'DOUBLE_BOOKED', 'SAME_DAY', 'OVERLAP']);
const minorsRule = (v: Violation) => typeof v.rule === 'string' && v.rule.startsWith('Y');

export function checkLocks(inst: Instance): LockReport {
  const report: LockReport = { accepted: [], overrides: [], refused: [] };
  for (const lock of inst.locks) {
    const d = inst.demands.find((x) => x.shift === lock.s && x.role === lock.role);
    if (!d || !inst.employees[lock.e]) { report.refused.push({ lock, violations: [{ code: 'BAD_REF', a: lock }] }); continue; }
    const before = validate(inst, report.accepted);
    const after = validate(inst, [...report.accepted, lock]);
    const key = (v: Violation) => JSON.stringify(v);
    const had = new Map<string, number>();
    for (const v of before) had.set(key(v), (had.get(key(v)) ?? 0) + 1);
    const added = after.filter((v) => { const n = had.get(key(v)) ?? 0; if (n > 0) { had.set(key(v), n - 1); return false; } return true; });
    if (added.some((v) => STRUCTURAL.has(v.code) || minorsRule(v))) { report.refused.push({ lock, violations: added }); continue; }
    report.accepted.push({ ...lock, d: d.id });
    if (added.length) report.overrides.push({ lock, violations: added });
  }
  return report;
}
