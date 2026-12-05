import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The manifest lets scripts/bundle-check.mjs walk each route's import graph (AD-15).
  build: { manifest: true, sourcemap: false },
  worker: { format: 'es' },
  // The API runs on :3001 (apps/api); same-origin proxying keeps the httpOnly session cookie working.
  server: { proxy: { '/api': 'http://localhost:3001' } },
  preview: { proxy: { '/api': 'http://localhost:3001' } },
});
