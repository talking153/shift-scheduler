// Independent validator (AD-4). It deliberately does NOT import the model: it rechecks every hard rule from the
// raw instance (shift times, employee data, rule values), so a bug in the shared precompute can't hide a violation.
// Only the instance types and pure time helpers are shared.
import type { ViolationCode } from '@shift-scheduler/shared';
import { nightRuleFor, type Instance, type Shift } from './instance';
import { DAY, overlaps as ov } from './time';

export interface Assignment { e: number; s: number; role: string }
export interface Violation { code: ViolationCode; rule?: string; [k: string]: unknown }

export function validate(inst: Instance, assignments: readonly Assignment[]): Violation[] {
  const R = inst.rules;
  const W = R.shabbatWindow;
  const v: Violation[] = [];
  const byEmp = new Map<number, Shift[]>();
  const filled = new Map<string, number>();
  for (const a of assignments) {
    const e = inst.employees[a.e];
    const s = inst.shifts[a.s];
    if (!e || !s) { v.push({ code: 'BAD_REF', a }); continue; }
    if (!e.roles.includes(a.role)) v.push({ code: 'ROLE', e: a.e, s: a.s, role: a.role });
    for (const [u0, u1] of e.unavailable) if (ov(s.start, s.end, u0, u1)) v.push({ code: 'UNAVAILABLE', e: a.e, s: a.s });
    if (!byEmp.has(a.e)) byEmp.set(a.e, []);
    byEmp.get(a.e)!.push(s);
    const key = `${a.s}|${a.role}`;
    filled.set(key, (filled.get(key) ?? 0) + 1);
  }
  for (const [key, n] of filled) {
    const [s = '', role = ''] = key.split('|');
    const dem = inst.demands.find((d) => d.shift === Number(s) && d.role === role);
    if (!dem || n > dem.count) v.push({ code: 'OVERFILL', s: Number(s), role, n });
  }
  const restDay = Math.floor(W.start / DAY);
  for (const [eid, list] of byEmp) {
    const e = inst.employees[eid]!;
    const minor = e.age < 18;
    list.sort((a, b) => a.start - b.start);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!, b = list[j]!;
        if (a.id === b.id) v.push({ code: 'DOUBLE_BOOKED', e: eid, s: a.id });
        else if (R.onePerDay && Math.floor(a.start / DAY) === Math.floor(b.start / DAY)) v.push({ code: 'SAME_DAY', e: eid, s: [a.id, b.id] });
        else if (ov(a.start, a.end, b.start, b.end)) v.push({ code: 'OVERLAP', e: eid, s: [a.id, b.id] });
        else if (b.start - a.end < R.minRestBetweenShiftsMin) v.push({ code: 'REST', rule: minor ? 'Y10' : 'A1', e: eid, s: [a.id, b.id], gap: b.start - a.end });
      }
    }
    const perDay = new Map<number, number>();
    for (const s of list) { const d = Math.floor(s.start / DAY); perDay.set(d, (perDay.get(d) ?? 0) + (s.end - s.start)); }
    for (const [d, m] of perDay) {
      if (minor) {
        if (m > R.minorMaxDayMin) v.push({ code: 'MINOR_DAY_MAX', rule: 'Y2', e: eid, day: d, m });
        if (d === restDay && m > R.minorDayBeforeRestMaxMin) v.push({ code: 'MINOR_DAY_BEFORE_REST', rule: 'Y3', e: eid, m });
      } else {
        if (m > R.adultMaxDayMin) v.push({ code: 'DAY_MAX', rule: 'A6', e: eid, day: d, m });
        if (d === restDay && m > R.adultEveOfRestMaxMin) v.push({ code: 'EVE_OF_REST_MAX', rule: 'A4', e: eid, m });
      }
    }
    const total = list.reduce((t, s) => t + (s.end - s.start), 0);
    if (total > e.maxWeekMin) v.push({ code: 'HOURS_CAP', rule: e.maxWeekRule, e: eid, total, max: e.maxWeekMin });
    if (minor && total > R.minorMaxWeekMin) v.push({ code: 'MINOR_WEEK_MAX', rule: 'Y2', e: eid, total });
    // Weekly rest: the longest gap, week edges included.
    let prev = 0, best = 0;
    for (const s of list) { best = Math.max(best, s.start - prev); prev = Math.max(prev, s.end); }
    best = Math.max(best, inst.horizon - prev);
    if (best < R.weeklyRestMin) v.push({ code: 'WEEKLY_REST', rule: minor ? 'Y7' : 'A2', e: eid, longestGap: best });
    if (!inst.business.operatesOnWeeklyRestDay) {
      for (const s of list) if (ov(s.start, s.end, W.start, W.end)) v.push({ code: 'REST_DAY_NO_PERMIT', rule: 'A2P', e: eid, s: s.id });
    }
    if (minor) {
      const n = nightRuleFor(R, e);
      for (const s of list) {
        for (let d = -1; d <= 8; d++) if (ov(s.start, s.end, d * DAY + n.from, (d + 1) * DAY + n.to)) { v.push({ code: 'MINOR_NIGHT', rule: n.rule, e: eid, s: s.id }); break; }
        if (ov(s.start, s.end, W.start, W.end)) v.push({ code: 'MINOR_WEEKLY_REST', rule: 'Y7', e: eid, s: s.id });
      }
    }
  }
  return v;
}
