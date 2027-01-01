import * as THREE from 'three';
import { addToonLighting, bus, mulberry32, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { ShipEntity } from './ShipEntity';
import { ChaseCamera } from './ChaseCamera';
import { buildAsteroidField, buildStarfield } from './model';
import { NO_INPUT, type ShipInput } from './ShipSim';

export const CREW_SHIP_ID = 'ship:crew';

/** Map the core InputFrame to ship controls (W/S thrust, A/D roll, mouse pitch/yaw, Space/C lift, Shift boost, Q brake). */
export function shipInputFromFrame(f: ReturnType<Game['input']['consume']>, mouseScale = 0.02): ShipInput {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    thrust: f.move.y,
    strafe: 0,
    lift: (f.held.jump ? 1 : 0) - (f.held.crouch ? 1 : 0),
    pitch: clamp(-f.look.y * mouseScale),
    yaw: clamp(-f.look.x * mouseScale),
    roll: -f.move.x,
    boost: !!f.held.sprint,
    brake: !!f.held.dodge,
  };
}

/**
 * `?scene=ship` (or from the lobby): the crew rides one ship through an asteroid field.
 * The pilot (host until W5 stations) flies; everyone sees the chase camera.
 */
class ShipTestScene implements GameScene {
  readonly id = 'ship';
  readonly scene = new THREE.Scene();
  readonly chase = new ChaseCamera();
  readonly camera = this.chase.camera;
  private ship!: ShipEntity;
  private hud = document.createElement('div');
  private lastInput: ShipInput = { ...NO_INPUT };
  private offs: Array<() => void> = [];
  private towTimer = 0;
  private flashes: Array<{ m: THREE.Mesh; t: number }> = [];

  constructor(private game: Game) {
    this.scene.background = new THREE.Color('#04050b');
    this.scene.add(buildStarfield());
    addToonLighting(this.scene, '#ffe6c0');
    const rng = mulberry32(1234);
    const field = buildAsteroidField(1234, 260, 700, rng);
    this.scene.add(field.mesh);
    this.ship = new ShipEntity(CREW_SHIP_ID, this.scene);
    this.ship.sim.obstacles = field.spheres;
    this.ship.sim.towTarget = () => ({ pos: new THREE.Vector3(0, 0, 0), name: 'Thessa orbit' });
  }

  enter(): void {
    this.ship.owner = net.isOnline ? (net.hostId ?? undefined) : undefined;
    net.entities.register(this.ship);
    this.offs.push(
      bus.on('ship:impact', ({ damage, point }) => this.flash(new THREE.Vector3(...point), damage)),
      bus.on('ship:destroyed', ({ towedToName, repairCost }) => {
        this.towTimer = 4;
        this.hudMsg = `SHIP DESTROYED · crew ejected · towed to ${towedToName} · lost 30% of the hold · owe ${repairCost}`;
      }),
    );
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    document.getElementById('ui')?.appendChild(this.hud);
  }

  private hudMsg = '';

  exit(): void {
    this.offs.forEach((f) => f());
    this.hud.remove();
  }

  private isPilot(): boolean {
    return !net.isOnline || this.ship.owner === net.selfId;
  }

  private flash(p: THREE.Vector3, dmg: number): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1 + dmg * 0.05, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.8 }));
    m.position.copy(p);
    this.scene.add(m);
    this.flashes.push({ m, t: 0.4 });
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    if (this.isPilot()) {
      this.lastInput = shipInputFromFrame(f);
      net.entities.submitInput(this.ship.id, this.lastInput as never, dt);
    }
    if (net.isAuthority && this.ship.sim.stats.destroyed) {
      this.towTimer -= dt;
      if (this.towTimer <= 0) {
        this.ship.sim.restore();
        this.hudMsg = 'Ship repaired at the tow point (debt still owed)';
      }
    }
    net.update(dt);
  }

  frame(_a: number, dt: number): void {
    net.frame();
    this.ship.frame(this.lastInput.thrust, this.lastInput.boost);
    this.chase.update(this.ship.sim, dt);
    this.flashes = this.flashes.filter((x) => {
      x.t -= dt;
      (x.m.material as THREE.MeshBasicMaterial).opacity = x.t * 2;
      if (x.t <= 0) x.m.removeFromParent();
      return x.t > 0;
    });
    const s = this.ship.sim.stats;
    this.hud.textContent = [
      this.hudMsg,
      `HULL ${Math.round(s.hull)}/${s.maxHull}  SHIELDS ${Math.round(s.shields)}/${s.maxShields}  FUEL ${s.fuel.toFixed(1)}  HEAT ${Math.round(s.heat)}  SPEED ${this.ship.sim.vel.length().toFixed(0)}`,
      `parts: engine ${Math.round(s.parts.engine)} · turret ${Math.round(s.parts.turret)} · comms ${Math.round(s.parts.comms)}  debt ${s.repairDebt}`,
      this.isPilot() ? 'PILOT · W/S thrust · A/D roll · mouse pitch/yaw · Space/C lift · Shift boost · Q brake · K self-destruct test' : 'Riding (pilot flies)',
    ].join('\n');
  }
}

const factory: SceneFactory = (game) => {
  const s = new ShipTestScene(game);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyK' && game.scenes.current === s && net.isAuthority) (s as unknown as { ship: ShipEntity }).ship.sim.damage(9999);
  });
  return s;
};
export default factory;
