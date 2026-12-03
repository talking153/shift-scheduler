// Independent validator. It deliberately does NOT import generate.js or the precomputed model:
// it rechecks every hard rule from the raw instance (shift times, employee data, rule values),
// so a bug in the shared precompute cannot hide a violation.
const DAY = 1440;
const ov = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;

export function validate(inst, assignments) {
  const R = inst.rules;
  const v = [];
  const byEmp = new Map();
  const filled = new Map();
  for (const a of assignments) {
    const e = inst.employees[a.e];
    const s = inst.shifts[a.s];
    if (!e || !s) { v.push({ code: 'BAD_REF', a }); continue; }
    if (!e.roles.includes(a.role)) v.push({ code: 'ROLE', e: a.e, s: a.s, role: a.role });
    for (const [u0, u1] of e.unavailable) if (ov(s.start, s.end, u0, u1)) v.push({ code: 'UNAVAILABLE', e: a.e, s: a.s });
    if (!byEmp.has(a.e)) byEmp.set(a.e, []);
    byEmp.get(a.e).push(s);
    const key = `${a.s}|${a.role}`;
    filled.set(key, (filled.get(key) || 0) + 1);
  }
  // Over-staffing beyond demand counts as a model violation too.
  for (const [key, n] of filled) {
    const [s, role] = key.split('|');
    const dem = inst.demands.find((d) => d.shift === +s && d.role === role);
    if (!dem || n > dem.count) v.push({ code: 'OVERFILL', s: +s, role, n });
  }
  for (const [eid, list] of byEmp) {
    const e = inst.employees[eid];
    const minor = e.age < 18;
    list.sort((a, b) => a.start - b.start);
    // pairwise: same shift twice, same day, overlap, rest
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.id === b.id) v.push({ code: 'DOUBLE_BOOKED', e: eid, s: a.id });
        else if (R.onePerDay && Math.floor(a.start / DAY) === Math.floor(b.start / DAY)) v.push({ code: 'SAME_DAY', e: eid, s: [a.id, b.id] });
        else if (ov(a.start, a.end, b.start, b.end)) v.push({ code: 'OVERLAP', e: eid, s: [a.id, b.id] });
        else if (b.start - a.end < R.minRestBetweenShiftsMin) v.push({ code: 'REST', e: eid, s: [a.id, b.id], gap: b.start - a.end });
      }
    }
    // per-day minutes
    const perDay = new Map();
    for (const s of list) { const d = Math.floor(s.start / DAY); perDay.set(d, (perDay.get(d) || 0) + (s.end - s.start)); }
    const dayMax = minor ? R.minorMaxDayMin : R.adultMaxDayMin;
    for (const [d, m] of perDay) {
      if (m > dayMax) v.push({ code: 'DAY_MAX', e: eid, day: d, m });
      if (minor && d === Math.floor(R.shabbatWindow.start / DAY) && m > R.minorDayBeforeRestMaxMin) v.push({ code: 'MINOR_DAY_BEFORE_REST', e: eid, m });
    }
    // weekly minutes
    const total = list.reduce((t, s) => t + (s.end - s.start), 0);
    if (total > e.maxWeekMin) v.push({ code: 'HOURS_CAP', e: eid, total, max: e.maxWeekMin });
    if (minor && total > R.minorMaxWeekMin) v.push({ code: 'MINOR_WEEK_MAX', e: eid, total });
    // weekly rest: largest gap, week edges included, must be >= weeklyRestMin
    let prev = 0, best = 0;
    for (const s of list) { best = Math.max(best, s.start - prev); prev = Math.max(prev, s.end); }
    best = Math.max(best, inst.horizon - prev);
    if (best < R.weeklyRestMin) v.push({ code: 'WEEKLY_REST', e: eid, longestGap: best });
    // business closed on the weekly rest day (no permit): nobody may work in the window
    if (inst.business && inst.business.operatesOnWeeklyRestDay === false) {
      for (const s of list) if (ov(s.start, s.end, R.shabbatWindow.start, R.shabbatWindow.end)) v.push({ code: 'REST_DAY_NO_PERMIT', e: eid, s: s.id });
    }
    // minors: night window, rest day
    if (minor) {
      const ns = e.age < 16 ? R.minorNightStartUnder16 : e.compulsoryEducation ? R.minorNightStartCompulsory : R.minorNightStart16to18;
      for (const s of list) {
        for (let d = -1; d <= 8; d++) if (ov(s.start, s.end, d * DAY + ns, (d + 1) * DAY + R.minorNightEnd)) { v.push({ code: 'MINOR_NIGHT', e: eid, s: s.id }); break; }
        if (ov(s.start, s.end, R.shabbatWindow.start, R.shabbatWindow.end)) v.push({ code: 'MINOR_WEEKLY_REST', e: eid, s: s.id });
      }
    }
  }
  return v;
}
