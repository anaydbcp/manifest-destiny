import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { RAPIER } from '../player/physics';
import { net } from '../net';
import type { Json } from '../net';
import type { Element } from '../data/types';
import { TargetRegistry, type CombatTarget } from './targets';

export interface HitEvent {
  [k: string]: Json;
  shooter: string;
  target: string;
  damage: number;
  weak: boolean;
  kill: boolean;
  element: Element;
  point: [number, number, number];
  friendly: boolean;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Every machine: a host-confirmed hit (hit markers, damage numbers, kill feed). */
    'combat:hit': HitEvent;
    /** Kill feed line. `downed` for players going down, otherwise an enemy/target died. */
    'combat:killFeed': { killer: string; victim: string; weapon: string; friendly: boolean; downed: boolean };
    'combat:downed': { targetId: string; bleedout: number };
    'combat:revived': { targetId: string; by: string };
    'combat:reviveProgress': { targetId: string; by: string; progress: number };
    'combat:bledOut': { targetId: string; respawnIn: number };
    'combat:respawned': { targetId: string; point: [number, number, number] };
    /** Dropped where a player bled out; loot/ turns it into a pickup. */
    'combat:salvageCache': { ownerId: string; point: [number, number, number]; materials: Record<string, number> };
    /** Every crew member is down or dead: objectives/ resets the stage. */
    'combat:crewWiped': { at: number };
    /** A projectile was fired (clients draw it). */
    'combat:projectile': { id: string; shooter: string; from: [number, number, number]; vel: [number, number, number]; element: Element };
  }
}

export const DEATH_RULES = { bleedout: 30, reviveHold: 4, reviveRange: 2.2, respawnDelay: 10 };
const STATUS = { burnDps: 6, burnTime: 3, cryoSlow: 0.45, cryoTime: 2.5, shockChain: 2, shockRange: 6, shockMult: 0.5 };

export interface FireRequest {
  [k: string]: Json;
  shooter: string;
  weapon: string;
  mode: 'hitscan' | 'projectile';
  origin: [number, number, number];
  /** One direction per pellet (already spread on the client). */
  dirs: [number, number, number][];
  damage: number;
  range: number;
  element: Element;
  projectileSpeed: number;
}

interface Projectile { id: string; req: FireRequest; pos: THREE.Vector3; vel: THREE.Vector3; life: number; exclude: number[] }
interface DownState { t: number; reviver: string | null; hold: number }

/**
 * Host-authoritative combat. Every machine constructs one; only the authority resolves hits.
 * Clients call `fire()` / `melee()` / `setReviving()`; those go to the host with net.hostCall.
 */
export class CombatSystem {
  readonly targets = new TargetRegistry();
  /** Host setting, 0..1 (full damage by default). */
  friendlyFire = 1;
  /** Where bled-out players come back (ship or nearest beacon). */
  respawnPoint: (targetId: string) => { x: number; y: number; z: number } = () => ({ x: 0, y: 1, z: 0 });
  private down = new Map<string, DownState>();
  private dead = new Map<string, number>();
  private burns = new Map<string, { t: number; shooter: string }>();
  private slows = new Map<string, number>();
  private projectiles: Projectile[] = [];
  private seq = 0;
  private offs: Array<() => void> = [];
  private wiped = false;

  constructor(readonly world: RAPIER.World) {
    this.offs.push(
      net.handle('combat:fire', (args, from) => this.hostFire(args as FireRequest, from)),
      net.handle('combat:melee', (args) => this.hostMelee(args as { shooter: string; origin: [number, number, number]; dir: [number, number, number] })),
      net.handle('combat:revive', (args) => {
        const a = args as { reviver: string; target: string | null };
        this.hostSetReviving(a.reviver, a.target);
        return null;
      }),
    );
    // Relay host broadcasts onto the local bus on every machine.
    const relay = <K extends 'combat:hit' | 'combat:killFeed' | 'combat:downed' | 'combat:revived' | 'combat:reviveProgress' | 'combat:bledOut' | 'combat:respawned' | 'combat:salvageCache' | 'combat:crewWiped' | 'combat:projectile'>(name: K) =>
      this.offs.push(net.onEvent(name, (p) => bus.emit(name, p as never)));
    (['combat:hit', 'combat:killFeed', 'combat:downed', 'combat:revived', 'combat:reviveProgress', 'combat:bledOut', 'combat:respawned', 'combat:salvageCache', 'combat:crewWiped', 'combat:projectile'] as const).forEach(relay);
  }

  /** Slow factor (1 = normal) from cryo, for movement code to multiply speed by. */
  slowFactor(id: string): number {
    return this.slows.has(id) ? 1 - STATUS.cryoSlow : 1;
  }
  isDowned(id: string): boolean {
    return this.down.has(id);
  }
  isDead(id: string): boolean {
    return this.dead.has(id);
  }

  // ---- client API ----------------------------------------------------------------------

  fire(req: FireRequest): Promise<Json> {
    return net.hostCall('combat:fire', req);
  }
  melee(shooter: string, origin: THREE.Vector3, dir: THREE.Vector3): Promise<Json> {
    return net.hostCall('combat:melee', { shooter, origin: [origin.x, origin.y, origin.z], dir: [dir.x, dir.y, dir.z] });
  }
  /** Hold interact near a downed teammate: call with their id while holding, null when released. */
  setReviving(reviver: string, target: string | null): void {
    void net.hostCall('combat:revive', { reviver, target }).catch(() => undefined);
  }

  // ---- host ----------------------------------------------------------------------------

  private send(name: string, payload: Json): void {
    if (net.isAuthority) net.broadcast(name, payload);
  }

  private exclude(shooterId: string): number[] {
    return this.targets.get(shooterId)?.colliders ?? [];
  }

  private castRay(origin: THREE.Vector3, dir: THREE.Vector3, range: number, exclude: number[]): { t: CombatTarget | null; point: THREE.Vector3; collider: number } | null {
    const hit = this.world.castRay(new RAPIER.Ray(origin, dir), range, true, undefined, undefined, undefined, undefined, (c) => !exclude.includes(c.handle));
    if (!hit) return null;
    const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
    return { t: this.targets.byColliderHandle(hit.collider.handle) ?? null, point, collider: hit.collider.handle };
  }

  private hostFire(req: FireRequest, _from: string): Json {
    const origin = new THREE.Vector3(...req.origin);
    const shooter = this.targets.get(req.shooter);
    if (shooter && (this.down.has(shooter.id) || this.dead.has(shooter.id))) {
      // Downed players can still use a sidearm; dead players can't shoot.
      if (this.dead.has(shooter.id)) return { hits: 0 };
    }
    const range = Math.min(req.range, 400);
    const dirs = req.dirs.slice(0, 16);
    if (req.mode === 'projectile') {
      for (const d of dirs) {
        const vel = new THREE.Vector3(...d).normalize().multiplyScalar(Math.min(req.projectileSpeed, 300));
        const id = `p${++this.seq}`;
        this.projectiles.push({ id, req, pos: origin.clone(), vel, life: range / vel.length(), exclude: this.exclude(req.shooter) });
        this.send('combat:projectile', { id, shooter: req.shooter, from: req.origin, vel: [vel.x, vel.y, vel.z], element: req.element });
      }
      return { hits: 0 };
    }
    let hits = 0;
    for (const d of dirs) {
      const dir = new THREE.Vector3(...d).normalize();
      const r = this.castRay(origin, dir, range, this.exclude(req.shooter));
      if (r?.t) {
        hits++;
        this.applyHit(req.shooter, req.weapon, r.t, req.damage, req.element, r.point, r.t.weakPoints?.includes(r.collider) ?? false);
      }
    }
    return { hits };
  }

  private hostMelee(a: { shooter: string; origin: [number, number, number]; dir: [number, number, number] }): Json {
    const o = new THREE.Vector3(...a.origin);
    const d = new THREE.Vector3(...a.dir).normalize();
    const r = this.castRay(o, d, 2.2, this.exclude(a.shooter));
    if (r?.t) {
      this.applyHit(a.shooter, 'Melee', r.t, 35, 'none', r.point, false);
      return { hit: r.t.id };
    }
    return { hit: null };
  }

  /** Host: apply damage with weak points, elements, shields and friendly fire. Public for enemies/goons. */
  applyHit(shooterId: string, weapon: string, target: CombatTarget, base: number, element: Element, point: THREE.Vector3, weak: boolean, chain = true): void {
    if (this.dead.has(target.id)) return;
    const shooter = this.targets.get(shooterId);
    const friendly = !!shooter && shooter.id !== target.id && shooter.team === 'crew' && target.team === 'crew';
    let dmg = base;
    if (weak) dmg *= target.weakPointMult ?? 2;
    if (element !== 'none') dmg *= target.weaknesses?.[element] ?? 1;
    if (friendly) dmg *= this.friendlyFire;
    if (dmg <= 0) return;
    const shield = this.targets.shields.get(target.id);
    if (shield && element !== 'void') dmg = shield.absorb(dmg);
    const wasDown = this.down.has(target.id);
    const dealt = dmg > 0 ? target.health.takeDamage(dmg, shooterId) : 0;
    const kill = target.health.isDead;
    const ev: HitEvent = { shooter: shooterId, target: target.id, damage: Math.round(dealt * 10) / 10, weak, kill, element, point: [point.x, point.y, point.z], friendly };
    this.send('combat:hit', ev);

    if (element === 'burn') this.burns.set(target.id, { t: STATUS.burnTime, shooter: shooterId });
    if (element === 'cryo') this.slows.set(target.id, STATUS.cryoTime);
    if (element === 'shock' && chain) {
      const p = target.position();
      const near = this.targets.all()
        .filter((t) => t.id !== target.id && t.id !== shooterId && t.team === target.team && !t.health.isDead)
        .map((t) => ({ t, d: Math.hypot(t.position().x - p.x, t.position().y - p.y, t.position().z - p.z) }))
        .filter((x) => x.d <= STATUS.shockRange)
        .sort((a, b) => a.d - b.d)
        .slice(0, STATUS.shockChain);
      for (const n of near) {
        const np = n.t.position();
        this.applyHit(shooterId, weapon, n.t, base * STATUS.shockMult, 'shock', new THREE.Vector3(np.x, np.y + 1, np.z), false, false);
      }
    }
    if (kill) {
      if (target.isPlayer) {
        if (!wasDown) this.goDown(target, shooter?.name ?? shooterId, weapon, friendly);
      } else {
        this.send('combat:killFeed', { killer: shooter?.name ?? shooterId, victim: target.name, weapon, friendly, downed: false });
      }
    }
  }

  private goDown(target: CombatTarget, killer: string, weapon: string, friendly: boolean): void {
    this.down.set(target.id, { t: DEATH_RULES.bleedout, reviver: null, hold: 0 });
    this.send('combat:downed', { targetId: target.id, bleedout: DEATH_RULES.bleedout });
    this.send('combat:killFeed', { killer, victim: target.name, weapon, friendly, downed: true });
    this.checkWipe();
  }

  private hostSetReviving(reviver: string, target: string | null): void {
    for (const [id, d] of this.down) {
      if (d.reviver === reviver && id !== target) {
        d.reviver = null;
        d.hold = 0;
      }
    }
    if (!target) return;
    const d = this.down.get(target);
    const r = this.targets.get(reviver);
    const t = this.targets.get(target);
    if (!d || !r || !t || this.down.has(reviver) || this.dead.has(reviver)) return;
    if (dist(r.position(), t.position()) > DEATH_RULES.reviveRange) return;
    if (d.reviver && d.reviver !== reviver) return;
    d.reviver = reviver;
  }

  /** Host + clients: call every fixed step. */
  update(dt: number): void {
    for (const s of this.targets.shields.values()) s.update(dt);
    for (const [id, t] of this.slows) t - dt <= 0 ? this.slows.delete(id) : this.slows.set(id, t - dt);
    if (!net.isAuthority) return;

    for (const [id, b] of this.burns) {
      b.t -= dt;
      const t = this.targets.get(id);
      if (!t || b.t <= 0 || t.health.isDead) {
        this.burns.delete(id);
        continue;
      }
      const killedBefore = t.health.isDead;
      t.health.takeDamage(STATUS.burnDps * dt, b.shooter);
      if (!killedBefore && t.health.isDead) {
        const p = t.position();
        this.applyHit(b.shooter, 'Burn', t, 0.0001, 'none', new THREE.Vector3(p.x, p.y, p.z), false);
        if (t.isPlayer && !this.down.has(id)) this.goDown(t, this.targets.get(b.shooter)?.name ?? b.shooter, 'Burn', false);
        else if (!t.isPlayer) this.send('combat:killFeed', { killer: this.targets.get(b.shooter)?.name ?? b.shooter, victim: t.name, weapon: 'Burn', friendly: false, downed: false });
      }
    }

    // Projectiles: step with a short raycast each tick.
    this.projectiles = this.projectiles.filter((p) => {
      p.life -= dt;
      const stepLen = p.vel.length() * dt;
      const dir = p.vel.clone().normalize();
      const r = this.castRay(p.pos, dir, stepLen, p.exclude);
      if (r) {
        if (r.t) this.applyHit(p.req.shooter, p.req.weapon, r.t, p.req.damage, p.req.element, r.point, r.t.weakPoints?.includes(r.collider) ?? false);
        return false;
      }
      p.pos.addScaledVector(dir, stepLen);
      p.vel.y -= 2 * dt; // slight drop
      return p.life > 0;
    });

    // Downed: revive hold, bleed out.
    for (const [id, d] of this.down) {
      const t = this.targets.get(id);
      if (!t) {
        this.down.delete(id);
        continue;
      }
      if (d.reviver) {
        const r = this.targets.get(d.reviver);
        if (!r || dist(r.position(), t.position()) > DEATH_RULES.reviveRange || this.down.has(d.reviver)) {
          d.reviver = null;
          d.hold = 0;
        } else {
          d.hold += dt;
          this.send('combat:reviveProgress', { targetId: id, by: d.reviver, progress: Math.min(1, d.hold / DEATH_RULES.reviveHold) });
          if (d.hold >= DEATH_RULES.reviveHold) {
            this.down.delete(id);
            t.onRevive?.();
            if (t.health.isDead) t.health.revive(t.health.maxHp * 0.35);
            this.send('combat:revived', { targetId: id, by: d.reviver });
            continue;
          }
        }
      } else {
        d.t -= dt;
      }
      if (d.t <= 0) {
        this.down.delete(id);
        this.dead.set(id, DEATH_RULES.respawnDelay);
        const p = t.position();
        this.send('combat:bledOut', { targetId: id, respawnIn: DEATH_RULES.respawnDelay });
        this.send('combat:salvageCache', { ownerId: id, point: [p.x, p.y, p.z], materials: t.backpackMaterials?.() ?? {} });
        this.checkWipe();
      }
    }
    for (const [id, left] of this.dead) {
      const n = left - dt;
      if (n > 0) {
        this.dead.set(id, n);
        continue;
      }
      this.dead.delete(id);
      const t = this.targets.get(id);
      if (!t) continue;
      const pt = this.respawnPoint(id);
      t.health.revive(t.health.maxHp);
      t.onRespawn?.(pt);
      this.send('combat:respawned', { targetId: id, point: [pt.x, pt.y, pt.z] });
    }
    if (this.wiped && this.crew().some((t) => !this.down.has(t.id) && !this.dead.has(t.id))) this.wiped = false;
  }

  private crew(): CombatTarget[] {
    return this.targets.all().filter((t) => t.isPlayer);
  }

  private checkWipe(): void {
    const crew = this.crew();
    if (!this.wiped && crew.length && crew.every((t) => this.down.has(t.id) || this.dead.has(t.id))) {
      this.wiped = true;
      this.send('combat:crewWiped', { at: Date.now() });
    }
  }

  dispose(): void {
    this.offs.forEach((f) => f());
  }
}

function dist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
