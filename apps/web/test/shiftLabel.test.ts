// A shift is named with its day ("Sunday Morning"). When the shift's own name already says the day ("Saturday morning"),
// the day is not repeated.
import { describe, expect, it } from 'vitest';
import { demoCafe } from '@shift-scheduler/shared';
import { namesFor } from '../src/board/texts';
import { buildView } from '../src/board/view';

const input = demoCafe('2026-12-06');
const view = buildView(input, []);
const names = (lang: 'he' | 'en', templates = input.templates) => namesFor(view, input.business.roles, lang, templates);
const called = (en: string, he: string) => [{ id: 'x', label: { en, he } }];

describe('shift label with its day', () => {
  it('says the day once when the shift name contains it (Friday and Saturday shifts)', () => {
    expect(names('en').shift('6:sat-morning')).toBe('Saturday morning');
    expect(names('he').shift('6:sat-morning')).toBe('שבת בוקר');
    expect(names('en').shift('5:fri-short')).toBe('Friday short');
    expect(names('he').shift('5:fri-short')).toBe('שישי קצרה');
  });
  it('adds the day when the shift name does not contain it', () => {
    expect(names('en').shift('0:wd-morning')).toBe('Sunday Morning');
    expect(names('he').shift('0:wd-morning')).toBe('יום ראשון בוקר');
  });
  it('every demo shift names its day exactly once', () => {
    const day = { en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], he: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'] };
    for (const lang of ['en', 'he'] as const) for (const t of view.tickets) expect(names(lang).shift(t.key).split(day[lang][t.day]!), `${lang} ${t.key}`).toHaveLength(2);
  });
  it("handles a manager's own names: any position and case, a Hebrew prefix, the full day name", () => {
    expect(names('en', called('late SATURDAY', 'x')).shift('6:x')).toBe('late SATURDAY');
    expect(names('he', called('x', 'בוקר בשבת')).shift('6:x')).toBe('בוקר בשבת');
    expect(names('he', called('x', 'יום שישי ערב')).shift('5:x')).toBe('יום שישי ערב');
  });
  it('keeps the day when the name says another day, several days, or only looks similar', () => {
    expect(names('en', called('Friday evening', 'x')).shift('6:x')).toBe('Saturday Friday evening');
    expect(names('en', called('Friday/Saturday bar', 'x')).shift('6:x')).toBe('Saturday Friday/Saturday bar');
    expect(names('he', called('x', 'שבתון')).shift('6:x')).toBe('יום שבת שבתון');
  });
});
