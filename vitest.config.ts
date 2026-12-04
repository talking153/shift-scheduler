import { defineConfig } from 'vitest/config';

// One test run for every workspace. Engine and shared tests are pure; api tests use supertest.
export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/api/test/**/*.test.ts', 'apps/web/test/**/*.test.ts', 'bench/**/*.test.ts'],
  },
});
