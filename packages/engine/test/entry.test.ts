import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('engine entry points (AD-15)', () => {
  it('the main entry does not import highs', () => {
    const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from ['"]highs['"]|import\(['"]highs['"]\)/);
  });
});
