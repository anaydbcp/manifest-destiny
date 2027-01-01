/**
 * Browser stand-ins for one headless client in a worker thread: localStorage, sessionStorage,
 * location (points src/net at the in-process room server), and fetch + WebSocket that talk to the
 * room server in the main thread over the worker's message port. Import this before game code.
 */
import { parentPort, workerData } from 'node:worker_threads';

const port = parentPort!;
const store = (): Storage => {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  } as Storage;
};
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = store();
g.sessionStorage = store();
g.location = new URL(`http://e2e.test/?server=${encodeURIComponent('http://room.test')}`);

type Pending = { resolve: (r: Response) => void; reject: (e: Error) => void };
const fetches = new Map<number, Pending>();
const sockets = new Map<number, FakeSocket>();
let seq = 0;

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  readonly sid = ++seq;
  constructor(readonly url: string) {
    sockets.set(this.sid, this);
    port.postMessage({ op: 'ws-open', sid: this.sid, url });
  }
  send(data: string): void {
    if (this.readyState === 1) port.postMessage({ op: 'ws-send', sid: this.sid, data });
  }
  close(): void {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    port.postMessage({ op: 'ws-close', sid: this.sid });
  }
}
g.WebSocket = FakeSocket;

g.fetch = (input: string | URL, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new Promise<Response>((resolve, reject) => {
    const id = ++seq;
    fetches.set(id, { resolve, reject });
    port.postMessage({ op: 'fetch', id, url: String(input), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ?? null });
  });

/** Messages from the main thread that are for the test script itself. */
export const control: Array<(m: Record<string, unknown>) => void> = [];

port.on('message', (m: Record<string, unknown>) => {
  switch (m.op) {
    case 'fetch-res': {
      const p = fetches.get(m.id as number);
      fetches.delete(m.id as number);
      p?.resolve(new Response((m.body as string | null) ?? null, { status: m.status as number, headers: m.headers as Record<string, string> }));
      return;
    }
    case 'ws-opened': { const s = sockets.get(m.sid as number); if (s) { s.readyState = 1; s.onopen?.({}); } return; }
    case 'ws-msg': sockets.get(m.sid as number)?.onmessage?.({ data: m.data as string }); return;
    case 'ws-closed': {
      const s = sockets.get(m.sid as number);
      if (s) { s.readyState = 3; sockets.delete(s.sid); s.onclose?.({ code: m.code as number, reason: String(m.reason ?? '') }); }
      return;
    }
    default: for (const f of control) f(m);
  }
});

export const role = (workerData as { role: 'host' | 'joiner' }).role;
export function post(m: Record<string, unknown>): void {
  port.postMessage(m);
}
