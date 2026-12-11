import { defineConfig } from '@playwright/test';

// Headless e2e (text output only). Needs `npm run build -w @shift-scheduler/web` first (npm run test:e2e does it).
// The API uses the in-memory repository, so each run starts empty.
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  reporter: 'line',
  use: { baseURL: 'http://127.0.0.1:4173', headless: true },
  webServer: [
    { command: 'node --experimental-strip-types --import ./apps/api/src/register.mjs apps/api/src/server.ts', env: { SANDBOX_RATE_MAX: '100000' }, port: 3001, reuseExistingServer: true, timeout: 30_000 },
    { command: 'node node_modules/vite/bin/vite.js preview apps/web --port 4173 --strictPort --bypass-lock --host 127.0.0.1', port: 4173, reuseExistingServer: true, timeout: 30_000 },
  ],
});
