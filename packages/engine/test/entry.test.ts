import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../src/', import.meta.url);

describe('engine entry points (AD-2, AD-15)', () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => f.split('\\').join('/')).filter((f) => f.endsWith('.ts'));
  it('only highs-entry.ts imports highs', () => {
    for (const f of files.filter((x) => x !== 'highs-entry.ts')) {
      expect(readFileSync(new URL(f, SRC), 'utf8'), f).not.toMatch(/from ['"]highs['"]|import\(['"]highs['"]\)/);
    }
  });
  it('engine code is pure: no Node built-ins, no clock, no Math.random', () => {
    for (const f of files) {
      const src = readFileSync(new URL(f, SRC), 'utf8');
      expect(src, f).not.toMatch(/from ['"]node:|require\(|Date\.now|new Date\(\)|Math\.random|performance\.now/);
    }
  });
});
