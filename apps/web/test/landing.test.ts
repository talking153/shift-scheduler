// The landing's preview and its three examples are the solver's real output for the demo café, not a drawing of it. This test
// runs the solver and compares; after a deliberate change: npx vitest run apps/web/test/landing.test.ts -u
import { explain, fairnessReport, runRace, type RaceEvent } from '@shift-scheduler/engine';
import { loadHighs, solveExact } from '@shift-scheduler/engine/highs';
import { demoCafe } from '@shift-scheduler/shared';
import { expect, it } from 'vitest';
import { buildView, fromEngine, toEngine } from '../src/board/view';

it('the landing shows what the solver really produces for the demo café', async () => {
  const input = demoCafe('2026-12-06');
  const blank = buildView(input, []);
  await loadHighs();
  let last!: RaceEvent;
  await runRace(blank.inst, blank.model, (m, o) => solveExact(m, o), (e) => { last = e; });
  const placed = fromEngine(blank.inst, last.assignments);
  const v = buildView(input, placed);
  expect(v.found).toEqual([]);
  const name = (id: string) => input.employees.find((e) => e.id === id)!.name;
  const who = (e: number) => v.inst.employees[e]!.name;

  const ex = explain(v.inst, v.model, toEngine(v.inst, placed));
  const why = ex.assignments.find((a) => a.reasons.some((r) => r.code === 'PREFERRED') && a.alternatives.some((x) => 'swapDelta' in x))!;
  const swap = why.alternatives.filter((x): x is { e: number; swapDelta: number } => 'swapDelta' in x).sort((a, b) => a.swapDelta - b.swapDelta)[0]!;
  const closings = fairnessReport(v.inst, v.model, toEngine(v.inst, placed)).filter((l) => l.metric === 'closing').sort((a, b) => b.deviation - a.deviation || a.e - b.e);
  const rules = input.ruleSet.rules;
  expect(rules.every((r) => r.sources.length > 0 && r.sources.every((s) => input.ruleSet.sources[s]))).toBe(true);
  const shown = ['A1', 'A2', 'A6'].map((id) => { const { lawRef: _, ...r } = rules.find((x) => x.id === id)!; return r; }); // section references stay out of the UI

  const data = {
    people: input.employees.length, seats: v.coverage, roles: input.business.roles, leadRole: input.business.leadRole,
    labels: Object.fromEntries(input.templates.map((x) => [x.id, x.label])),
    days: [0, 1, 2, 3, 4, 5, 6].map((d) => v.tickets.filter((x) => x.day === d).sort((a, b) => a.start - b.start).map((x) => ({
      template: x.key.split(':')[1], kind: x.kind, start: x.start, end: x.end, people: x.slots.flatMap((s) => s.chips.map((c) => [s.role, name(c.employeeId)])),
    }))),
    rulesCount: rules.length, ruleSet: { rules: shown, sources: Object.fromEntries(shown.flatMap((r) => r.sources).map((s) => [s, input.ruleSet.sources[s]])) },
    weeks: closings[0]!.weeks,
    closings: [closings[0]!, closings[1]!, closings[Math.floor(closings.length / 2)]!, closings.at(-1)!].map((l) => ({ name: who(l.e), worked: l.worked, deviation: l.deviation })),
    why: { name: who(why.e), day: v.inst.shifts[why.s]!.day, template: v.inst.shifts[why.s]!.templateId, role: why.role, reasons: why.reasons.map((r) => r.code), swap: who(swap.e) },
  };
  await expect(`${JSON.stringify(data, null, 1)}\n`).toMatchFileSnapshot('../src/routes/landingPreview.json');
}, 90_000);
