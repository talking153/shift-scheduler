import { describe, expect, it } from 'vitest';
import raw from '../rules/il-v1.json' with { type: 'json' };
import { RuleSet, ruleSetIlV1 } from '../src/index';

const clone = () => JSON.parse(JSON.stringify(raw));
const issues = (x: unknown) => { const r = RuleSet.safeParse(x); return r.success ? [] : r.error.issues.map((i) => i.message); };

describe('rule set il-v1 (AD-6, INV-6)', () => {
  it('loads and validates', () => {
    expect(ruleSetIlV1.id).toBe('il-v1');
    expect(issues(raw)).toEqual([]);
  });

  it('every rule cites at least one known source', () => {
    for (const r of ruleSetIlV1.rules) {
      expect(r.sources.length, r.id).toBeGreaterThan(0);
      for (const s of r.sources) expect(Object.keys(ruleSetIlV1.sources), `${r.id}:${s}`).toContain(s);
    }
  });

  it('rejects a rule without sources', () => {
    const x = clone(); x.rules[0].sources = [];
    expect(issues(x).length).toBeGreaterThan(0);
    const y = clone(); delete y.rules[0].sources;
    expect(issues(y).length).toBeGreaterThan(0);
  });

  it('rejects a rule without confidence, or with an unknown one', () => {
    const x = clone(); delete x.rules[0].confidence;
    expect(issues(x).length).toBeGreaterThan(0);
    const y = clone(); y.rules[0].confidence = 'probably';
    expect(issues(y).length).toBeGreaterThan(0);
  });

  it('rejects a citation of an unknown source', () => {
    const x = clone(); x.rules[0].sources = ['NOPE'];
    expect(issues(x)).toContain(`${x.rules[0].id} cites unknown source NOPE`);
  });

  it('rejects disabling a minors rule (AD-6)', () => {
    const x = clone(); const i = x.rules.findIndex((r: any) => r.id === 'Y12'); x.rules[i].enabled = false;
    expect(issues(x)).toContain("Y12 protects minors and can't be disabled");
  });

  it('rejects duplicate rule ids and unknown keys', () => {
    const x = clone(); x.rules.push(JSON.parse(JSON.stringify(x.rules[0])));
    expect(issues(x)).toContain(`duplicate rule id ${x.rules[0].id}`);
    const y = clone(); y.rules[0].secret = 1;
    expect(issues(y).length).toBeGreaterThan(0);
  });

  it('keeps the agreed minors windows (Y4/Y12 20:00, Y5 22:00 disputed)', () => {
    const p = (id: string) => ruleSetIlV1.rules.find((r) => r.id === id)!;
    expect(p('Y12').params.nightFrom).toBe('20:00');
    expect(p('Y12').confidence).toBe('unverified');
    expect(p('Y5').params.nightFrom).toBe('22:00');
    expect(p('Y5').confidence).toBe('disputed');
  });
});
