import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves the game under /<repo>/; the Pages workflow sets VITE_BASE. Default: site root.
  base: process.env.VITE_BASE ?? '/',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
  },
});
