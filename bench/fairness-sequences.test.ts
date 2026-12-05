// The OKR-3 sequences are real 4-week sequences: same staff, consecutive Sundays, weekly availability changes.
import { WeekInput } from '@shift-scheduler/shared';
import { describe, expect, it } from 'vitest';
import { EXPOSED_HELDOUT_SEQUENCES, HELDOUT_SEQUENCES, HELDOUT_V3_SEQUENCES, TUNING_EXTRA_SEQUENCES, TUNING_SEQUENCES, sequenceWeeks } from './fairness-sequences';

describe('OKR-3 4-week sequences', () => {
  it('tuning and held-out staff seeds are disjoint', () => {
    const all = [...TUNING_SEQUENCES, ...TUNING_EXTRA_SEQUENCES, ...HELDOUT_SEQUENCES, ...HELDOUT_V3_SEQUENCES, ...EXPOSED_HELDOUT_SEQUENCES];
    expect(new Set(all).size).toBe(all.length);
  });
  for (const seed of [...TUNING_SEQUENCES, ...TUNING_EXTRA_SEQUENCES, ...HELDOUT_SEQUENCES, ...HELDOUT_V3_SEQUENCES, ...EXPOSED_HELDOUT_SEQUENCES]) {
    it(`sequence ${seed}: fixed staff, consecutive weeks, valid inputs, availability varies`, () => {
      const weeks = sequenceWeeks(seed);
      expect(weeks).toHaveLength(4);
      const staff = (w: (typeof weeks)[number]) => JSON.stringify(w.employees);
      for (const w of weeks) { expect(staff(w)).toBe(staff(weeks[0]!)); WeekInput.parse(w); }
      for (let i = 1; i < 4; i++) expect(Date.parse(weeks[i]!.week.weekStart) - Date.parse(weeks[i - 1]!.week.weekStart)).toBe(7 * 864e5);
      expect(new Set(weeks.map((w) => JSON.stringify(w.availability.map((a) => a.unavailable)))).size).toBe(4);
      expect(JSON.stringify(sequenceWeeks(seed))).toBe(JSON.stringify(weeks)); // deterministic
    });
  }
});
