import { describe, expect, it } from 'vitest';
import { ruleSetIlV1 } from '../src/index';

describe('rule set il-v1 (scaffold smoke test)', () => {
  it('every rule cites at least one known source', () => {
    for (const r of ruleSetIlV1.rules) {
      expect(r.sources.length, r.id).toBeGreaterThan(0);
      for (const s of r.sources) expect(Object.keys(ruleSetIlV1.sources), `${r.id}:${s}`).toContain(s);
    }
  });
});
