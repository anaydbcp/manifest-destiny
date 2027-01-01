// Builds src/net for Node so sync.test.mjs can drive real rooms on `wrangler dev`.
// Usage (repo root): npx vite build --config src/net/test/vite.config.mjs && node src/net/test/sync.test.mjs
const here = new URL('.', import.meta.url).pathname;
export default {
  logLevel: 'warn',
  build: {
    lib: { entry: `${here}entry.ts`, formats: ['es'], fileName: () => 'net.mjs' },
    outDir: `${here}../../../node_modules/.cache/net-test`,
    emptyOutDir: true,
    minify: false,
    target: 'node22',
    sourcemap: false,
  },
};
