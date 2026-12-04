import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The manifest lets scripts/bundle-check.mjs walk each route's import graph (AD-15).
  build: { manifest: true, sourcemap: false },
  worker: { format: 'es' },
});
