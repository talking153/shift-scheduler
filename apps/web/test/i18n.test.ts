import { FAIRNESS_CODES } from '@shift-scheduler/shared';
import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import { fairnessRelation } from '../src/fairnessCopy';
import en from '../src/i18n/en.json';
import he from '../src/i18n/he.json';

const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
const base = (k: string) => k.replace(/_(zero|one|two|few|many|other)$/, '');

describe('i18n', () => {
  it('he and en have the same keys (ignoring plural forms)', () => {
    expect(new Set(keys(he).map(base))).toEqual(new Set(keys(en).map(base)));
  });

  it('every fairness code has a string in both languages', () => {
    for (const code of FAIRNESS_CODES) {
      expect((he.board.fairness as Record<string, unknown>)[code]).toBeTypeOf('string');
      expect((en.board.fairness as Record<string, unknown>)[code]).toBeTypeOf('string');
    }
  });

  it('fairness copy is in whole shifts, with Hebrew plurals', async () => {
    const i = i18next.createInstance();
    await i.init({ lng: 'he', resources: { he: { translation: he }, en: { translation: en } }, interpolation: { escapeValue: false } });
    const metric = he.board.fairness.metric.weekend;
    expect(i.t('board.fairness.line', { name: 'רון', count: 1, metric })).toBe('רון: משמרת סופ״ש אחת');
    expect(i.t('board.fairness.line', { name: 'רון', count: 2, metric })).toBe('רון: 2 משמרות סופ״ש');
    expect(i.t('board.fairness.line', { name: 'רון', count: 3, metric })).toBe('רון: 3 משמרות סופ״ש');
    expect(i.t('board.fairness.above', { count: 1 })).toBe('משמרת אחת מעל החלק ההוגן');
    expect(i.t('board.fairness.below', { count: 2 })).toBe('2 משמרות מתחת לחלק ההוגן');
    await i.changeLanguage('en');
    expect(i.t('board.fairness.line', { name: 'Ron', count: 1, metric: 'weekend' })).toBe('Ron: 1 weekend shift');
    expect(i.t('board.fairness.above', { count: 3 })).toBe('3 above their fair share');
  });

  it('deviation wording: under half a shift is "about", otherwise rounded whole shifts', () => {
    expect(fairnessRelation(0.3)).toEqual({ kind: 'about' });
    expect(fairnessRelation(-0.49)).toEqual({ kind: 'about' });
    expect(fairnessRelation(0.5)).toEqual({ kind: 'above', count: 1 });
    expect(fairnessRelation(-1.4)).toEqual({ kind: 'below', count: 1 });
    expect(fairnessRelation(2.6)).toEqual({ kind: 'above', count: 3 });
  });
});
