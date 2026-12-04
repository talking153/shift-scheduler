import { defineConfig } from 'vitest/config';
// The quality gate runs alone (one fork, no parallel files) so its wall times are not shared with other work.
export default defineConfig({ test: { include: ['bench/**/*.gate.ts'], testTimeout: 1_800_000, fileParallelism: false, pool: 'forks' } });
