import { defineConfig } from '@playwright/test';

// Headless e2e (text output only), two projects: `prod` runs on the production build (npm run test:e2e builds first);
// `dev` is a small smoke suite on the Vite DEV server, because React StrictMode's double effects only run there.
// Own ports and never a reused server, so a running `npm run dev` (3001 / 5173) is neither used nor disturbed.
// The API uses the in-memory repository, so each run starts empty.
const API = 'http://localhost:3101';
const vite = 'node node_modules/vite/bin/vite.js';
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  // Every test has its own sandbox (cookie), so tests are independent.
  fullyParallel: true,
  workers: process.env.CI ? 1 : 4,
  reporter: 'line',
  use: { headless: true },
  projects: [
    { name: 'prod', testIgnore: /dev-smoke/, use: { baseURL: 'http://127.0.0.1:4183' } },
    { name: 'dev', testMatch: /dev-smoke/, use: { baseURL: 'http://127.0.0.1:5183' } },
  ],
  webServer: [
    { command: 'node --experimental-strip-types --import ./apps/api/src/register.mjs apps/api/src/server.ts', env: { SANDBOX_RATE_MAX: '100000', PORT: '3101', MONGODB_URI: '' }, port: 3101, reuseExistingServer: false, timeout: 30_000 },
    { command: `${vite} preview apps/web --port 4183 --strictPort --bypass-lock --host 127.0.0.1`, env: { API_ORIGIN: API }, port: 4183, reuseExistingServer: false, timeout: 30_000 },
    { command: `${vite} apps/web --port 5183 --strictPort --bypass-lock --host 127.0.0.1`, env: { API_ORIGIN: API, VITE_CACHE_DIR: 'node_modules/.vite-e2e' }, port: 5183, reuseExistingServer: false, timeout: 60_000 },
  ],
});
