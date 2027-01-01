// Loads twoClients.mts through Vite's SSR runner (import.meta.env and TS work as in the game).
import { createServer } from 'vite';
const server = await createServer({ root: new URL('../../..', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try { await server.ssrLoadModule('/src/game/test/twoClients.mts'); } finally { await server.close(); }
