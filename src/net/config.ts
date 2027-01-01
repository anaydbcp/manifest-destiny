/** Network timings. Change with care: the room server's free-plan budget depends on them. */
export const NET_CONFIG = {
  /** Client -> host input messages per second. Each carries every step since the last one. */
  inputRate: 30,
  /** Host -> clients snapshot messages per second. */
  snapshotRate: 20,
  /** Clients draw remote entities this many ms in the past, so there are two snapshots to blend. */
  interpDelayMs: 100,
  /** Keep-alive ping interval (the room answers for free). */
  pingIntervalMs: 20_000,
  /** Inputs kept for replay after a correction; older ones are dropped. */
  maxPendingInputs: 240,
  /** RPCs that get no answer in this time reject. */
  rpcTimeoutMs: 10_000,
};

/**
 * Base URL of the room server (the W1 Worker).
 * 1. `?server=http://host:8787` in the page URL (saved for the tab).
 * 2. In `npm run dev` (Vite), `http://<same host>:8787`, where `wrangler dev` listens.
 * 3. `VITE_ROOM_SERVER` set at build time (the GitHub Pages build points at the deployed Worker).
 * 4. Otherwise the page's own origin (the Worker serves the built game itself).
 */
export function roomServerUrl(): string {
  const fromQuery = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('server') : null;
  if (fromQuery) {
    try {
      sessionStorage.setItem('md.net.server', fromQuery);
    } catch {
      /* storage blocked */
    }
    return fromQuery.replace(/\/$/, '');
  }
  try {
    const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('md.net.server') : null;
    if (saved) return saved.replace(/\/$/, '');
  } catch {
    /* storage blocked */
  }
  if (typeof location === 'undefined') return 'http://localhost:8787';
  if (import.meta.env?.DEV) return `${location.protocol}//${location.hostname}:8787`;
  const built = import.meta.env?.VITE_ROOM_SERVER as string | undefined;
  if (built) return built.replace(/\/$/, '');
  return location.origin;
}

/** ws:// or wss:// version of an http(s) base URL. */
export function toWsUrl(httpBase: string): string {
  return httpBase.replace(/^http/, 'ws');
}
