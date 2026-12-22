import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The e2e run points at its own API and cache (playwright.config.ts), apart from a running `npm run dev`.
const api = process.env.API_ORIGIN || 'http://localhost:3001';

export default defineConfig({
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
  plugins: [react(), tailwindcss()],
  // The manifest lets scripts/bundle-check.mjs walk each route's import graph (AD-15).
  build: { manifest: true, sourcemap: false },
  worker: { format: 'es' },
  // The API runs on :3001 (apps/api); same-origin proxying keeps the httpOnly session cookie working.
  server: { proxy: { '/api': api } },
  preview: { proxy: { '/api': api } },
});
