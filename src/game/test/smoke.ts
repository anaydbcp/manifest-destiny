/**
 * Headless smoke run of the real main game scene (no browser, no GPU): solo host, orbit, land on
 * Thessa through the session, play a few seconds on the surface with every plugin, take off,
 * exit. Fails on any thrown error or console.error, and checks the HUD, objectives and colony
 * events arrive. Uses the sandbox audit's browser shim.
 *
 *   npx vite build --ssr src/game/test/smoke.ts --outDir node_modules/.cache/game-smoke --emptyOutDir
 *   node node_modules/.cache/game-smoke/smoke.js
 */
import '../../sandbox/audit/shim';
import { assets } from '../../core/Assets';
import { bus } from '../../core/EventBus';
import { InputManager } from '../../core/Input';
import { Game } from '../../core/Game';
import type { GameScene } from '../../core/SceneManager';
import factory from '../scene';

// The audit shim's elements only cover what areas need; the game's DOM UI calls more. Unknown
// element methods become no-ops here (values stay undefined), so UI code runs without a DOM.
{
  const d = document as unknown as { createElement: (t: string) => object; createElementNS: (ns: string, t: string) => object; body: object; head: object };
  const wrap = (el: object): object => new Proxy(el, {
    get(t, k, r) {
      if (k in t) return Reflect.get(t, k, r);
      if (typeof k !== 'string' || ['then', 'toJSON', 'parentElement', 'parentNode', 'nextSibling', 'offsetParent', 'ownerDocument'].includes(k)) return undefined;
      if (/^(offset|client|scroll)(Width|Height|Top|Left)$/.test(k)) return 0;
      if (k === 'getBoundingClientRect') return () => ({ x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 });
      if (k === 'querySelectorAll' || k === 'getElementsByTagName') return () => [];
      return () => undefined;
    },
  });
  // Real parent/child links for append/remove/firstChild, so DOM loops like "trim to 3 rows" end.
  type Node = { children: Node[]; __parent?: Node | null };
  const proto = Object.getPrototypeOf(d.createElement('div')) as Record<string, unknown>;
  const link = (parent: Node, c: Node) => {
    if (!c || typeof c !== 'object') return;
    const old = c.__parent;
    if (old?.children) { const i = old.children.indexOf(c); if (i >= 0) old.children.splice(i, 1); }
    c.__parent = parent;
  };
  proto.appendChild = function (this: Node, c: Node) { link(this, c); this.children.push(c); return c; };
  proto.append = function (this: Node, ...cs: Node[]) { for (const c of cs) { link(this, c); this.children.push(c); } };
  proto.remove = function (this: Node) { const p = this.__parent; if (p?.children) { const i = p.children.indexOf(this); if (i >= 0) p.children.splice(i, 1); } this.__parent = null; };
  proto.replaceChildren = function (this: Node, ...cs: Node[]) { this.children.length = 0; for (const c of cs) { link(this, c); this.children.push(c); } };
  Object.defineProperty(proto, 'firstChild', { get(this: Node) { return this.children[0] ?? null; } });
  Object.defineProperty(proto, 'lastChild', { get(this: Node) { return this.children[this.children.length - 1] ?? null; } });
  const ce = d.createElement.bind(d), cen = d.createElementNS.bind(d);
  d.createElement = (t) => wrap(ce(t));
  d.createElementNS = (ns, t) => wrap(cen(ns, t));
  d.body = wrap(d.body);
  d.head = wrap(d.head);
}

const errors: string[] = [];
const origError = console.error.bind(console);
console.error = (...a: unknown[]) => { errors.push(a.map(String).join(' ').slice(0, 300)); origError(...a); };
const seen = new Map<string, number>();
for (const ev of ['ui:vitals', 'ui:ammo', 'ui:team', 'ui:objectiveChain', 'game:phase', 'objectives:stageStarted', 'ambient:time'] as const) {
  bus.on(ev as never, () => seen.set(ev, (seen.get(ev) ?? 0) + 1));
}

const checks: Array<[string, boolean, string?]> = [];
const check = (name: string, ok: boolean, info = '') => { checks.push([name, ok, info]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };

await assets.loadManifest('/assets/manifest.json');
const el = document.createElement('div') as unknown as HTMLElement;
const game = { input: new InputManager(el) } as unknown as Game;
(Game as unknown as { instance: Game }).instance = game; // plugins read Game.instance.input
const made = factory(game);
const scene = (Array.isArray(made) ? made[0] : made) as GameScene & { session: { state: { phase: string; planet: string }; setPhase(s: unknown): void }; surface: unknown };
const step = async (n: number) => {
  for (let i = 0; i < n; i++) {
    scene.update?.(1 / 60);
    if (i % 2 === 0) scene.frame?.(1, 1 / 30);
    if (i % 30 === 0) await new Promise((r) => setTimeout(r, 0));
  }
};

try {
  await scene.enter?.();
  await step(60);
  check('orbit after enter', scene.session.state.phase === 'orbit', scene.session.state.planet);
  scene.session.setPhase({ phase: 'planet', planet: 'planet.thessa', seed: 7 });
  await new Promise((r) => setTimeout(r, 50));
  await step(600);
  check('on Thessa with a surface', scene.session.state.phase === 'planet' && !!scene.surface);
  check('HUD vitals, ammo and team emitted', (seen.get('ui:vitals') ?? 0) > 10 && (seen.get('ui:ammo') ?? 0) > 10 && (seen.get('ui:team') ?? 0) > 10, `${seen.get('ui:vitals') ?? 0} vitals`);
  check('objective chain on the panel', (seen.get('ui:objectiveChain') ?? 0) > 0 && (seen.get('objectives:stageStarted') ?? 0) > 0);
  for (const [i, planet] of ['planet.obrun', 'planet.kessrel'].entries()) {
    scene.session.setPhase({ phase: 'orbit', planet, seed: 8 + i });
    await new Promise((r) => setTimeout(r, 50));
    await step(60);
    check(`orbit over ${planet}, surface gone`, scene.session.state.phase === 'orbit' && !scene.surface);
    scene.session.setPhase({ phase: 'planet', planet, seed: 8 + i });
    await new Promise((r) => setTimeout(r, 50));
    await step(300);
    check(`on ${planet} with a surface`, scene.session.state.phase === 'planet' && !!scene.surface);
  }
  scene.session.setPhase({ phase: 'orbit', planet: 'planet.thessa', seed: 11 });
  await new Promise((r) => setTimeout(r, 50));
  await step(60);
  check('back in orbit, surface gone', scene.session.state.phase === 'orbit' && !scene.surface);
  scene.exit?.();
} catch (err) {
  errors.push(`thrown: ${(err as Error)?.stack ?? String(err)}`);
}
check('no errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const failed = checks.filter((c) => !c[1]).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
