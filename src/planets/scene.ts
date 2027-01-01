import * as THREE from 'three';
import { bus, type Game, type GameScene, type SceneFactory } from '../core';
import { createWorld, initPhysics, type RAPIER } from '../player/physics';
import { PlayerController } from '../player/PlayerController';
import { PlayerRig } from '../player/PlayerRig';
import { ShoulderCamera } from '../player/ShoulderCamera';
import { toPlayerInput } from '../player/types';
import { Planet } from './Planet';

/**
 * `?scene=planet&planet=thessa&seed=42` (also obrun, kessrel). Walk the generated planet from the
 * landing hub. E on a beacon activates it; 1-9 fast travels to active beacons. N = new seed.
 */
class PlanetTestScene implements GameScene {
  readonly id = 'planet';
  readonly scene = new THREE.Scene();
  readonly cam = new ShoulderCamera();
  readonly camera = this.cam.camera;
  private world!: RAPIER.World;
  private planet!: Planet;
  private player!: PlayerController;
  private rig = new PlayerRig();
  private yaw = 0;
  private pitch = 0;
  private hud = document.createElement('div');
  private msg = '';
  private offs: Array<() => void> = [];

  constructor(private game: Game) {}

  async enter(): Promise<void> {
    await initPhysics();
    const q = new URLSearchParams(location.search);
    const planetId = `planet.${q.get('planet') ?? 'thessa'}`;
    const seed = Number(q.get('seed') ?? 42);
    this.world = createWorld();
    this.planet = new Planet(planetId, seed, this.world, this.scene);
    this.player = new PlayerController('local', this.world, this.planet.spawnPoint());
    this.planet.actors = [{ id: 'local', health: this.player.health, position: () => this.player.position, teleport: (p) => this.player.teleport(p) }];
    this.scene.add(this.rig.root);
    this.offs.push(
      bus.on('player:interact', ({ targetId }) => {
        if (targetId?.startsWith('beacon:')) { this.planet.activateBeacon(targetId, 'local'); this.msg = `Beacon ${targetId} online`; }
      }),
      bus.on('planets:hazard', ({ kind }) => (this.msg = `Hazard: ${kind}`)),
      bus.on('planets:caveIn', () => (this.msg = 'CAVE-IN! Move!')),
      bus.on('player:downed', () => setTimeout(() => { this.player.setDowned(false); this.player.health.revive(100); this.player.teleport(this.planet.nearestBeacon(this.player.position)); this.msg = 'Respawned at the nearest beacon'; }, 2000)),
    );
    // Register beacons as interactables.
    const { registerInteractable } = await import('../player/PlayerController');
    for (const [id, c] of this.planet.built.beaconColliders) registerInteractable(c, id);
    window.addEventListener('keydown', this.onKey);
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    document.getElementById('ui')?.appendChild(this.hud);
  }

  exit(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey);
    this.hud.remove();
  }

  private onKey = (e: KeyboardEvent) => {
    const n = Number(e.code.replace('Digit', ''));
    if (e.code.startsWith('Digit') && n >= 1) {
      const id = [...this.planet.activeBeacons][n - 1];
      if (id && this.planet.fastTravel(this.planet.actors[0]!, id)) this.msg = `Fast travel to ${id}`;
    }
    if (e.code === 'KeyN') {
      const q = new URLSearchParams(location.search);
      q.set('scene', 'planet');
      q.set('seed', String(Math.floor(Math.random() * 1e6)));
      location.search = q.toString();
    }
  };

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
    this.player.applyInput(toPlayerInput(f, this.yaw, this.pitch));
    this.player.step(dt);
    this.planet.update(dt);
    this.world.step();
  }

  frame(_a: number, dt: number): void {
    const s = this.player.state;
    this.rig.sync(s, this.player.currentHeight(), dt);
    this.cam.update(this.player, dt);
    this.planet.built.sun.position.copy(this.player.position).add(new THREE.Vector3(60, 100, 40));
    this.planet.built.sun.target.position.copy(this.player.position);
    this.planet.built.sun.target.updateMatrixWorld();
    const p = this.player.position;
    const near = this.planet.slots().filter((x) => x.kind !== 'resource').map((x) => ({ x, d: Math.hypot(x.x - p.x, x.z - p.z) })).sort((a, b) => a.d - b.d)[0];
    this.hud.textContent = [
      this.msg,
      `${this.planet.def.name} · seed ${this.planet.seed} · gravity ${this.planet.def.gravity} · HP ${Math.ceil(s.hp)}`,
      `nearest: ${near ? `${near.x.kind} ${near.x.tag ?? ''} ${Math.round(near.d)} m` : '-'} · beacons online ${this.planet.activeBeacons.size}/${this.planet.slots('beacon').length}`,
      'E beacon · 1-9 fast travel · N new seed · ?planet=thessa|obrun|kessrel&seed=N',
    ].join('\n');
  }
}

const factory: SceneFactory = (game) => new PlanetTestScene(game);
export default factory;
