import * as THREE from 'three';
import { bus, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { enemies } from '../enemies';
import { EnemyNetArena } from '../enemies/netScene';
import type { CombatSystem } from '../combat/CombatSystem';
import { toast } from '../ui';
import { AmbientSystem } from './AmbientSystem';
import { AmbientFx } from './fx';
import type { WorldEventKind } from './events';

const EVENTS: Record<string, WorldEventKind> = { KeyM: 'meteorShower', KeyG: 'migration', KeyU: 'supplyDrop', KeyY: 'piratePatrol' };

/**
 * `?scene=ambient&planet=thessa` (or obrun, kessrel) — day and night, weather, wildlife and world
 * events on the networked arena. A full day takes 8 min; `&speed=10` runs it faster.
 * Multiplayer: `?scene=lobby&start=ambient` in each browser, host, join, Start.
 * Host keys: H next weather · M meteor shower · G migration · U supply drop · Y pirate patrol · J skip 3 hours
 */
class AmbientTestScene implements GameScene {
  readonly id = 'ambient';
  private arena: EnemyNetArena;
  private ambient!: AmbientSystem;
  private fx!: AmbientFx;
  private hud = document.createElement('div');
  private offs: Array<() => void> = [];

  constructor(game: Game) {
    this.arena = new EnemyNetArena(game);
    if (new URLSearchParams(location.search).get('start') === this.id) setLobbyStartScene(this.id);
  }

  get scene(): THREE.Scene {
    return this.arena.scene;
  }

  get camera(): THREE.PerspectiveCamera {
    return this.arena.camera;
  }

  private get combat(): CombatSystem {
    // The arena keeps its combat system private; this test scene only reads it.
    return (this.arena as unknown as { combat: CombatSystem }).combat;
  }

  async enter(): Promise<void> {
    await this.arena.enter();
    if (net.isAuthority) enemies.clear();
    const q = new URLSearchParams(location.search);
    this.ambient = new AmbientSystem({
      planet: `planet.${q.get('planet') ?? 'thessa'}`,
      speed: Number(q.get('speed') ?? 1),
      combat: this.combat,
      eventEvery: [60, 120],
      crew: () => this.combat.targets.all().filter((t) => t.isPlayer && !this.combat.isDead(t.id)).map((t) => ({ id: t.id, position: t.position() })),
    });
    this.fx = new AmbientFx(this.scene, this.camera, this.ambient);
    this.offs.push(bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms)));
    this.ambient.start();
    window.addEventListener('keydown', this.onKey);
    Object.assign(this.hud.style, { position: 'fixed', right: '12px', top: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre', textAlign: 'right' });
    (document.getElementById('ui') ?? document.body).appendChild(this.hud);
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.fx.dispose();
    this.ambient.dispose();
    this.hud.remove();
    this.arena.exit();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!net.isAuthority || e.ctrlKey || e.metaKey || e.altKey) return;
    const ev = EVENTS[e.code];
    if (ev) this.ambient.startEvent(ev);
    if (e.code === 'KeyH') {
      const list = this.ambient.profile.weather;
      const i = list.indexOf(this.ambient.weather);
      this.ambient.setWeather(list[(i + 1) % list.length]!);
    }
    if (e.code === 'KeyJ') this.ambient.t = (this.ambient.t + 0.125) % 1;
  };

  update(dt: number): void {
    this.arena.update(dt);
    this.ambient.update(dt);
  }

  frame(alpha: number, dt: number): void {
    this.arena.frame(alpha, dt);
    this.fx.frame(dt);
    const a = this.ambient;
    this.hud.textContent = [
      `${a.profile.planet.replace('planet.', '')} · day ${a.day} · ${a.clock()} ${a.isNight ? 'night' : 'day'}`,
      `weather: ${a.weather.label}${a.zones.length ? ` · ${a.zones.length} hazard zones` : ''}`,
      `events: ${a.activeEvents.join(', ') || 'none'}`,
      net.isAuthority ? 'H weather · M meteors · G migration · U supply drop · Y patrol · J +3 h' : '',
    ].join('\n');
  }
}

const factory: SceneFactory = (game) => new AmbientTestScene(game);
export default factory;
