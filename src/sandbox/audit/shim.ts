/**
 * Just enough browser for building sandbox areas in Node (no WebGL): document with a fake 2D canvas,
 * window events, location, fetch that reads public/ from disk, and createImageBitmap that only
 * reports size. Import this before any game code.
 */
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { join } from 'node:path';

const g = globalThis as unknown as Record<string, unknown>;
const PUBLIC = process.env.SANDBOX_PUBLIC ?? join(process.cwd(), 'public');

class FakeEl {
  style: Record<string, unknown> = { setProperty() {}, removeProperty() {} };
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  dataset: Record<string, string> = {};
  children: FakeEl[] = [];
  className = '';
  id = '';
  textContent = '';
  innerHTML = '';
  value = '';
  width = 1;
  height = 1;
  appendChild(c: FakeEl) { this.children.push(c); return c; }
  append(...c: FakeEl[]) { this.children.push(...c); }
  remove() {}
  removeChild() {}
  addEventListener() {}
  removeEventListener() {}
  setAttribute() {}
  querySelector() { return null; }
  getContext() {
    return {
      font: '', fillStyle: '', strokeStyle: '', textBaseline: '', textAlign: '', lineWidth: 1, globalAlpha: 1,
      measureText: (t: string) => ({ width: t.length * 22 }),
      fillRect() {}, fillText() {}, strokeText() {}, clearRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
      moveTo() {}, lineTo() {}, closePath() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, strokeRect() {},
      createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData() {}, drawImage() {},
    };
  }
}
const doc = {
  head: new FakeEl(), body: new FakeEl(), documentElement: new FakeEl(),
  querySelector: () => null, querySelectorAll: () => [],
  createElement: () => new FakeEl(),
  createElementNS: () => new FakeEl(),
  getElementById: () => null,
  addEventListener() {}, removeEventListener() {},
  exitPointerLock() {},
  pointerLockElement: null,
};
g.document = doc;
g.window = globalThis;
g.self = globalThis;
g.innerWidth = 1280;
g.innerHeight = 720;
g.devicePixelRatio = 1;
g.addEventListener = () => undefined;
g.removeEventListener = () => undefined;
g.requestAnimationFrame = () => 0;
g.location = new URL(`http://sandbox.test/${process.env.SANDBOX_QUERY ?? '?scene=sandbox'}`);
const mem = new Map<string, string>();
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 };

/** Every URL the game fetched that had no file on disk. */
export const missing: string[] = [];

const BaseRequest = globalThis.Request;
g.Request = class extends BaseRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(typeof input === 'string' && !/^[a-z]+:/.test(input) ? new URL(input, 'http://sandbox.test/').href : input, init);
  }
};

g.fetch = async (input: string | URL | { url: string }) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith('blob:')) {
    const b = resolveObjectURL(url);
    return new Response(b ? await b.arrayBuffer() : null, { status: b ? 200 : 404 });
  }
  const path = decodeURIComponent(url.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, ''));
  try {
    const buf = await readFile(join(PUBLIC, path));
    return new Response(buf as unknown as BodyInit, { status: 200 });
  } catch {
    missing.push(path);
    return new Response(null, { status: 404, statusText: 'Not Found' });
  }
};
g.ProgressEvent = class { type: string; lengthComputable: boolean; loaded: number; total: number; constructor(type: string, i: { lengthComputable?: boolean; loaded?: number; total?: number } = {}) { this.type = type; this.lengthComputable = !!i.lengthComputable; this.loaded = i.loaded ?? 0; this.total = i.total ?? 0; } };
g.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
g.createImageBitmap = async () => ({ width: 64, height: 64, close() {} });
