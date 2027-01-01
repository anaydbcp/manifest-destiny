import * as THREE from 'three';
import { bus } from '../core/EventBus';

export type ShipPart = 'engine' | 'turret' | 'comms';
export const SHIP_PARTS: ShipPart[] = ['engine', 'turret', 'comms'];

export interface ShipInput {
  /** -1..1 forward/back thrust. */
  thrust: number;
  /** -1..1 lateral strafe and vertical lift. */
  strafe: number;
  lift: number;
  /** -1..1 rates. */
  pitch: number;
  yaw: number;
  roll: number;
  boost: boolean;
  /** Kill drift (strong damping). */
  brake: boolean;
}

export const NO_INPUT: ShipInput = { thrust: 0, strafe: 0, lift: 0, pitch: 0, yaw: 0, roll: 0, boost: false, brake: false };

export interface ShipStats {
  hull: number; maxHull: number;
  fuel: number; maxFuel: number;
  shields: number; maxShields: number;
  heat: number; maxHeat: number;
  parts: Record<ShipPart, number>;
  /** Credits owed for the last tow and repair. */
  repairDebt: number;
  destroyed: boolean;
}

export interface ShipState extends ShipStats {
  pos: [number, number, number];
  quat: [number, number, number, number];
  vel: [number, number, number];
  ang: [number, number, number];
}

export interface ShipTuning {
  thrust: number; boostMult: number; strafe: number; drag: number; brakeDrag: number;
  turnRate: [number, number, number]; angDamp: number;
  fuelPerSecThrust: number; fuelPerSecBoost: number; heatPerSecBoost: number; coolPerSec: number;
  shieldRegen: number; shieldDelay: number; radius: number; collisionDamage: number;
}

export const DEFAULT_SHIP: ShipTuning = {
  thrust: 20, boostMult: 1.8, strafe: 12, drag: 0.5, brakeDrag: 2.5,
  turnRate: [1.8, 1.4, 2.6], angDamp: 4,
  fuelPerSecThrust: 0.4, fuelPerSecBoost: 3, heatPerSecBoost: 22, coolPerSec: 12,
  shieldRegen: 6, shieldDelay: 4, radius: 4, collisionDamage: 1.2,
};

/** Something the ship can crash into (asteroids, debris, station hulls). */
export interface Obstacle {
  pos: THREE.Vector3;
  radius: number;
  /** Optional velocity (moving debris). */
  vel?: THREE.Vector3;
}

declare module '../core/EventBus' {
  interface GameEvents {
    'ship:stats': { shipId: string; stats: ShipStats };
    'ship:impact': { shipId: string; speed: number; damage: number; point: [number, number, number] };
    'ship:partDamaged': { shipId: string; part: ShipPart; hp: number };
    'ship:partRepaired': { shipId: string; part: ShipPart; hp: number };
    /** Crew ejects in escape pods; the ship is towed. `holdLossFraction` of the shared hold is lost (loot/ applies it). */
    'ship:destroyed': { shipId: string; towedTo: [number, number, number]; towedToName: string; holdLossFraction: number; repairCost: number };
    'ship:repaired': { shipId: string };
  }
}

/**
 * Host-authoritative ship flight and stats. Full 3D flight with drift, boost (costs fuel and heat),
 * shields that absorb impacts, part damage, and ship death with tow.
 */
export class ShipSim {
  readonly pos = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  readonly vel = new THREE.Vector3();
  readonly ang = new THREE.Vector3();
  readonly tuning: ShipTuning;
  stats: ShipStats;
  obstacles: Obstacle[] = [];
  /** Where a destroyed ship is towed (nearest colony or last planet). Set by starmap/planets. */
  towTarget: () => { pos: THREE.Vector3; name: string } = () => ({ pos: new THREE.Vector3(0, 0, 0), name: 'Last planet' });
  /** 0..1 power split from the engineer (W5). Multiplies thrust / shield regen. */
  power = { engines: 1, shields: 1, guns: 1 };
  private sinceHit = 99;
  private input: ShipInput = { ...NO_INPUT };
  private lastStatsKey = '';

  constructor(readonly id: string, tuning: Partial<ShipTuning> = {}) {
    this.tuning = { ...DEFAULT_SHIP, ...tuning };
    this.stats = {
      hull: 500, maxHull: 500, fuel: 100, maxFuel: 100, shields: 150, maxShields: 150, heat: 0, maxHeat: 100,
      parts: { engine: 100, turret: 100, comms: 100 }, repairDebt: 0, destroyed: false,
    };
  }

  applyInput(i: ShipInput): void {
    this.input = i;
  }

  get forward(): THREE.Vector3 {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat);
  }

  step(dt: number): void {
    const t = this.tuning, s = this.stats, i = this.input;
    if (s.destroyed) return;
    const engineEff = 0.35 + 0.65 * (s.parts.engine / 100);
    const overheated = s.heat >= s.maxHeat;
    const boosting = i.boost && s.fuel > 0 && !overheated && i.thrust > 0;
    const noFuel = s.fuel <= 0;

    // Rotation (local axes), damped.
    const target = new THREE.Vector3(i.pitch * t.turnRate[0], i.yaw * t.turnRate[1], i.roll * t.turnRate[2]).multiplyScalar(engineEff);
    this.ang.lerp(target, 1 - Math.exp(-t.angDamp * dt));
    const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.ang.x * dt, this.ang.y * dt, this.ang.z * dt, 'YXZ'));
    this.quat.multiply(dq).normalize();

    // Thrust in local space.
    const thrustMag = (noFuel ? 0.15 : 1) * engineEff * (0.6 + 0.4 * this.power.engines);
    const local = new THREE.Vector3(i.strafe * t.strafe, i.lift * t.strafe, -i.thrust * t.thrust * (boosting ? t.boostMult : 1)).multiplyScalar(thrustMag);
    this.vel.addScaledVector(local.applyQuaternion(this.quat), dt);
    this.vel.multiplyScalar(Math.exp(-(i.brake ? t.brakeDrag : t.drag) * dt));
    this.pos.addScaledVector(this.vel, dt);

    // Fuel, heat, shields.
    const thrusting = Math.abs(i.thrust) + Math.abs(i.strafe) + Math.abs(i.lift) > 0.05;
    s.fuel = Math.max(0, s.fuel - ((thrusting ? t.fuelPerSecThrust : 0) + (boosting ? t.fuelPerSecBoost : 0)) * dt);
    s.heat = THREE.MathUtils.clamp(s.heat + (boosting ? t.heatPerSecBoost : -t.coolPerSec) * dt, 0, s.maxHeat);
    this.sinceHit += dt;
    if (this.sinceHit > t.shieldDelay) s.shields = Math.min(s.maxShields, s.shields + t.shieldRegen * this.power.shields * dt);

    this.collide();
    this.emitStats();
  }

  private collide(): void {
    const r = this.tuning.radius;
    for (const o of this.obstacles) {
      const d = this.pos.distanceTo(o.pos);
      const min = r + o.radius;
      if (d >= min || d === 0) continue;
      const n = this.pos.clone().sub(o.pos).divideScalar(d);
      this.pos.copy(o.pos).addScaledVector(n, min + 0.01);
      const rel = this.vel.clone().sub(o.vel ?? new THREE.Vector3());
      const vn = rel.dot(n);
      if (vn >= 0) continue;
      const speed = -vn;
      this.vel.addScaledVector(n, -vn * 1.5); // bounce (restitution 0.5)
      if (speed < 3) continue;
      const damage = Math.round(speed * speed * 0.05 * this.tuning.collisionDamage);
      const p = this.pos.clone().addScaledVector(n, -r);
      bus.emit('ship:impact', { shipId: this.id, speed, damage, point: [p.x, p.y, p.z] });
      this.damage(damage, speed > 18 ? pickPart(speed) : undefined);
    }
  }

  /** Host: damage hits shields first, then hull; optional part damage. */
  damage(amount: number, part?: ShipPart): void {
    const s = this.stats;
    if (s.destroyed || amount <= 0) return;
    this.sinceHit = 0;
    const absorbed = Math.min(s.shields, amount);
    s.shields -= absorbed;
    s.hull = Math.max(0, s.hull - (amount - absorbed));
    if (part) this.damagePart(part, amount * 0.5);
    if (s.hull <= 0) this.destroy();
    this.emitStats();
  }

  damagePart(part: ShipPart, amount: number): void {
    const s = this.stats;
    s.parts[part] = Math.max(0, s.parts[part] - amount);
    bus.emit('ship:partDamaged', { shipId: this.id, part, hp: s.parts[part] });
    this.emitStats();
  }

  repairPart(part: ShipPart, amount: number): void {
    const s = this.stats;
    s.parts[part] = Math.min(100, s.parts[part] + amount);
    bus.emit('ship:partRepaired', { shipId: this.id, part, hp: s.parts[part] });
    this.emitStats();
  }

  repairHull(amount: number): void {
    this.stats.hull = Math.min(this.stats.maxHull, this.stats.hull + amount);
    this.emitStats();
  }

  addFuel(amount: number): void {
    this.stats.fuel = Math.min(this.stats.maxFuel, this.stats.fuel + amount);
    this.emitStats();
  }

  /** Ship death: eject crew, tow, lose part of the hold, owe a repair cost. */
  destroy(): void {
    const s = this.stats;
    if (s.destroyed) return;
    s.destroyed = true;
    const tow = this.towTarget();
    const repairCost = 250 + Math.round(s.maxHull * 0.5);
    s.repairDebt += repairCost;
    bus.emit('ship:destroyed', { shipId: this.id, towedTo: [tow.pos.x, tow.pos.y, tow.pos.z], towedToName: tow.name, holdLossFraction: 0.3, repairCost });
    this.pos.copy(tow.pos);
    this.vel.set(0, 0, 0);
    this.ang.set(0, 0, 0);
  }

  /** After the tow: back in service with partial hull (the debt stays until paid). */
  restore(): void {
    const s = this.stats;
    s.destroyed = false;
    s.hull = s.maxHull * 0.5;
    s.shields = s.maxShields;
    s.fuel = Math.max(s.fuel, s.maxFuel * 0.25);
    s.heat = 0;
    for (const p of SHIP_PARTS) s.parts[p] = Math.max(s.parts[p], 50);
    bus.emit('ship:repaired', { shipId: this.id });
    this.emitStats();
  }

  payDebt(amount: number): number {
    const paid = Math.min(amount, this.stats.repairDebt);
    this.stats.repairDebt -= paid;
    this.emitStats();
    return paid;
  }

  private emitStats(): void {
    const s = this.stats;
    const key = `${Math.round(s.hull)}|${Math.round(s.fuel)}|${Math.round(s.shields)}|${Math.round(s.heat)}|${SHIP_PARTS.map((p) => Math.round(s.parts[p])).join(',')}|${s.destroyed}|${s.repairDebt}`;
    if (key === this.lastStatsKey) return;
    this.lastStatsKey = key;
    bus.emit('ship:stats', { shipId: this.id, stats: structuredClone(s) });
  }

  getState(): ShipState {
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      ...structuredClone(this.stats),
      pos: [r(this.pos.x), r(this.pos.y), r(this.pos.z)],
      quat: [r(this.quat.x), r(this.quat.y), r(this.quat.z), r(this.quat.w)],
      vel: [r(this.vel.x), r(this.vel.y), r(this.vel.z)],
      ang: [r(this.ang.x), r(this.ang.y), r(this.ang.z)],
    };
  }

  setState(st: ShipState): void {
    this.pos.set(...st.pos);
    this.quat.set(...st.quat).normalize();
    this.vel.set(...st.vel);
    this.ang.set(...st.ang);
    const { pos: _p, quat: _q, vel: _v, ang: _a, ...stats } = st;
    this.stats = structuredClone(stats);
    this.emitStats();
  }
}

function pickPart(speed: number): ShipPart {
  return SHIP_PARTS[Math.floor(speed * 7) % SHIP_PARTS.length]!;
}
