// The spike's synthetic weeks (tuning seeds and the frozen held-out seeds 500+) as stored data (WeekInput), so the
// quality gate runs the real pipeline: toInstance -> buildModel -> race. A test checks the converted week builds
// exactly the spike's model, so the gate's numbers are comparable with the ADR-001 benchmark.
import { ruleSetIlV1, type WeekInput } from '@shift-scheduler/shared';
// @ts-ignore spike code is plain JS without types
import { generateInstance } from '../spikes/solver/src/generate.js';
// @ts-ignore
import { HELDOUT } from '../spikes/solver/src/heldout.js';

const DAY = 1440;
const LABELS: Record<string, [string, string]> = {
  morning: ['בוקר', 'Morning'], afternoon: ['אחרי בית הספר', 'After school'], evening: ['ערב', 'Evening'],
  closing: ['סגירה', 'Closing'], short: ['קצרה', 'Short'],
};

export interface SpikeWeek { id: string; set: 'tuning' | 'heldout'; spike: any; input: WeekInput }

/** The ADR-001 benchmark weeks: 20 standard + 3 tight tuning weeks, and the 10 frozen held-out weeks. */
export function benchmarkWeeks(): SpikeWeek[] {
  const specs = [
    ...Array.from({ length: 20 }, (_, i) => ({ seed: i + 1, variant: 'standard', set: 'tuning' as const })),
    ...[1, 2, 3].map((seed) => ({ seed, variant: 'tight', set: 'tuning' as const })),
    ...(HELDOUT as { seed: number; variant: string }[]).map((w) => ({ ...w, set: 'heldout' as const })),
  ];
  return specs.map((w) => {
    const spike = generateInstance({ seed: w.seed, variant: w.variant });
    return { id: spike.id, set: w.set, spike, input: toWeekInput(spike) };
  });
}

/** Spike instance -> stored WeekInput (one single-day template per spike shift, so shift order is preserved). */
export function toWeekInput(inst: any): WeekInput {
  const weekStart: string = inst.weekStart;
  const bornFor = (age: number) => { const d = new Date(`${weekStart}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 100); d.setUTCFullYear(d.getUTCFullYear() - age); return d.toISOString().slice(0, 10); };
  const DEMAND: Record<string, Record<string, number>> = {};
  for (const d of inst.demands) { const s = inst.shifts[d.shift]; if (d.role !== 'lead') (DEMAND[`${s.day}-${s.kind}`] ??= {})[d.role] = d.count; }
  const templates = inst.shifts.map((s: any) => ({
    id: `${s.day}-${s.kind}`, label: { he: LABELS[s.kind]![0], en: LABELS[s.kind]![1] }, days: [s.day],
    start: s.start - s.day * DAY, end: s.end - s.day * DAY, requiresLead: s.requiresLead,
    staffing: DEMAND[`${s.day}-${s.kind}`] ?? {}, closing: s.kind === 'closing',
  }));
  const key = (sid: number) => { const s = inst.shifts[sid]; return `${s.day}:${s.day}-${s.kind}`; };
  const legalCap = (age: number) => (age < 18 ? inst.rules.minorMaxWeekMin : inst.rules.adultMaxWeekMin);
  const employees = inst.employees.map((e: any) => ({
    id: `e${e.id}`, name: e.name, roles: e.roles, fte: e.fte, birthDate: bornFor(e.age), compulsoryEducation: e.compulsoryEducation,
    ...(e.maxWeekMin < legalCap(e.age) ? { maxWeekH: e.maxWeekMin / 60 } : {}), active: true,
  }));
  const availability = inst.employees.map((e: any) => ({
    employeeId: `e${e.id}`, weekStart,
    unavailable: e.unavailable.map(([a, b]: [number, number]) => { const day = Math.floor(a / DAY); return { day, start: a - day * DAY, end: b - day * DAY }; }),
    prefer: e.prefer.map(key), avoid: e.avoid.map(key),
  }));
  const loc = inst.business.location;
  return {
    business: {
      id: `spike-${inst.id}`, name: 'Spike café', tz: loc.tz, location: { name: loc.name, lat: loc.lat, lon: loc.lon },
      solar: { sunsetZenithDeg: inst.business.solar.sunsetZenithDeg, nightfallDepressionDeg: inst.business.solar.nightfallDepressionDeg },
      operatesOnWeeklyRestDay: inst.business.operatesOnWeeklyRestDay, ruleSetId: ruleSetIlV1.id,
      roles: inst.roles.map((id: string) => ({ id, label: { he: id, en: id } })), leadRole: 'lead',
      settings: { onePerDay: inst.rules.onePerDay, weekendFromFriMin: inst.rules.weekendFriFromMin },
    },
    ruleSet: ruleSetIlV1, employees, templates,
    week: { businessId: `spike-${inst.id}`, weekStart, status: 'draft', locks: [], assignments: [] },
    availability, history: [],
  };
}
