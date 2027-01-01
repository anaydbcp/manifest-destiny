import * as THREE from 'three';
import { bus, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { StationsScene } from '../ship/stations/scene';
import type { StationSystem } from '../ship/stations/StationSystem';
import { toast } from '../ui';
import { SpaceDirector } from './SpaceDirector';
import type { SpaceEncounterKind } from './events';

const KEYS: Record<string, SpaceEncounterKind> = {
  Digit1: 'ambush', Digit2: 'tail', Digit3: 'distress', Digit4: 'derelict',
  Digit5: 'asteroidStorm', Digit6: 'trader', Digit7: 'goonNest', Digit8: 'rival',
};

/**
 * `?scene=space` — space encounters on the real crew ship with its six stations (Tab to pick a seat,
 * as in `?scene=stations`). Multiplayer: `?scene=lobby&start=space`, then each player takes a seat.
 * Host keys: Shift+1 ambush · 2 tail · 3 distress · 4 derelict · 5 asteroid storm · 6 trader ·
 * 7 goon nest · 8 rival slot · Shift+0 stop
 */
class SpaceTestScene implements GameScene {
  readonly id = 'space';
  private inner: StationsScene;
  private director!: SpaceDirector;
  private hud = document.createElement('div');
  private log: string[] = [];
  private offs: Array<() => void> = [];

  constructor(game: Game) {
    this.inner = new StationsScene(game);
    // This scene brings its own enemies: drop the stations test drones and missiles.
    const raw = this.inner as unknown as { drones: Array<{ mesh: THREE.Object3D }>; missileT: number };
    for (const d of raw.drones) d.mesh.removeFromParent();
    raw.drones.length = 0;
    raw.missileT = Infinity;
    if (new URLSearchParams(location.search).get('start') === this.id) setLobbyStartScene(this.id);
  }

  get scene(): THREE.Scene {
    return this.inner.scene;
  }

  get camera(): THREE.PerspectiveCamera {
    return this.inner.camera;
  }

  private get stations(): StationSystem {
    // The stations scene keeps its system private; this test scene only hands it to the director.
    return (this.inner as unknown as { sys: StationSystem }).sys;
  }

  enter(): void {
    this.inner.enter();
    this.director = new SpaceDirector(this.stations);
    this.scene.add(this.director.root);
    this.offs.push(
      bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms)),
      bus.on('space:encounterStarted', ({ kind, text }) => { toast(text, 'warn', 3500); this.note(`start ${kind}`); }),
      bus.on('space:encounterEnded', ({ kind, outcome }) => this.note(`${kind}: ${outcome}`)),
      bus.on('space:podsLatched', ({ count }) => this.note(`pods on hull: ${count}`)),
      bus.on('space:tailEscaped', () => this.note('tail escaped: colony raid later')),
      bus.on('ship:destroyed', () => { this.note('ship destroyed'); setTimeout(() => { if (net.isAuthority) this.stations.ship.sim.restore(); }, 3000); }),
    );
    window.addEventListener('keydown', this.onKey);
    Object.assign(this.hud.style, { position: 'fixed', right: '12px', top: '12px', font: '12px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre', textAlign: 'right' });
    (document.getElementById('ui') ?? document.body).appendChild(this.hud);
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.director.dispose();
    this.hud.remove();
    this.inner.exit();
  }

  private note(s: string): void {
    this.log.unshift(s);
    this.log.length = Math.min(this.log.length, 6);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!e.shiftKey || !net.isAuthority) return;
    const kind = KEYS[e.code];
    if (kind) void this.director.run(kind, kind === 'ambush' ? 'pirate' : 'safe');
    if (e.code === 'Digit0') this.director.stop();
  };

  update(dt: number): void {
    this.inner.update(dt);
    this.director.update(dt);
  }

  frame(alpha: number, dt: number): void {
    this.inner.frame(alpha, dt);
    this.director.frame(dt);
    const s = this.stations.ship.sim.stats;
    this.hud.textContent = [
      `encounter: ${this.director.active ?? 'none'} · contacts ${[...this.director.actors.values()].filter((a) => a.alive() && a.spec.hostile).length}`,
      `hull ${Math.round(s.hull)} / ${s.maxHull} · shields ${Math.round(s.shields)} · fuel ${Math.round(s.fuel)}`,
      ...this.log,
      net.isAuthority ? 'Shift+1 ambush 2 tail 3 distress 4 derelict 5 storm 6 trader 7 goon nest 8 rival · Shift+0 stop' : '',
    ].join('\n');
  }
}

const factory: SceneFactory = (game) => new SpaceTestScene(game);
export default factory;
