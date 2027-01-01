import * as THREE from 'three';
import { bus } from '../../core/EventBus';
import { net, type Json } from '../../net';
import type { ShipEntity } from '../ShipEntity';
import { NO_INPUT, type ShipInput } from '../ShipSim';
import { HOP_TIME, STATIONS, type Seats, type SpaceTarget, type StationId } from './types';

export interface TurretInput { yaw: number; pitch: number; fire: boolean }
export interface EngineerInput { engines: number; guns: number; shields: number; vent: boolean }
export interface NavigatorInput { scan: string | null }
export interface DamageInput { patch: string | null; countermeasure: boolean }
export type StationInput = ShipInput | TurretInput | EngineerInput | NavigatorInput | DamageInput;

interface Breach { id: string; part: 'hull' | 'engine' | 'turret' | 'comms'; severity: number }

const TURRET = { rate: 7, damage: 14, range: 450, autoRate: 0.8, autoDamage: 8, coneTop: 0.2, coneRear: 0.35 };

/**
 * Six open ship stations with host-authoritative seat claims. Everyone constructs one; the host
 * steps the ship with the pilot's input and runs turrets, power, radar and repairs.
 */
export class StationSystem {
  seats: Seats = Object.fromEntries(STATIONS.map((s) => [s, null]));
  locked = false;
  readonly targets = new Map<string, SpaceTarget>();
  /** Navigator marks (targetId -> expiry ms). */
  readonly marks = new Map<string, number>();
  readonly breaches = new Map<string, Breach>();
  private hops = new Map<string, { to: StationId; t: number }>();
  private inputs = new Map<StationId, StationInput>();
  private turretCd: Record<string, number> = { rearGunner: 0, topGunner: 0 };
  private scan = { target: null as string | null, t: 0 };
  private cmCooldown = 0;
  private autoPatchT = 0;
  private calloutT = 0;
  private breachSeq = 0;
  private lastSent = 0;
  private offs: Array<() => void> = [];
  /** Radar range in meters (halved on autopilot). */
  radarRange = 400;

  constructor(readonly ship: ShipEntity) {
    this.offs.push(
      net.handle('stations:claim', (a, from) => this.hostClaim(from || 'local', (a as { station: StationId }).station)),
      net.handle('stations:input', (a, from) => {
        const { station, input } = a as { station: StationId; input: Json };
        if (this.seats[station] === (from || 'local')) this.inputs.set(station, input as unknown as StationInput);
        return null;
      }),
      net.onEvent('stations:seats', (p) => {
        const s = p as { seats: Seats; locked: boolean };
        this.seats = s.seats;
        this.locked = s.locked;
        bus.emit('stations:seats', s);
      }),
      ...(['stations:hop', 'stations:turretFire', 'stations:marked', 'stations:countermeasure', 'stations:callout', 'stations:breach', 'stations:patched'] as const).map((n) =>
        net.onEvent(n, (p) => {
          if (n === 'stations:marked') { const m = p as { targetId: string; until: number }; this.marks.set(m.targetId, m.until); }
          if (n === 'stations:breach') { const b = p as unknown as Breach; this.breaches.set(b.id, b); }
          if (n === 'stations:patched') this.breaches.delete((p as { id: string }).id);
          bus.emit(n, p as never);
        })),
      bus.on('ship:impact', ({ shipId, damage }) => {
        if (!net.isAuthority || shipId !== this.ship.id || damage < 25) return;
        const parts: Breach['part'][] = ['hull', 'hull', 'engine', 'turret', 'comms'];
        const b: Breach = { id: `b${++this.breachSeq}`, part: parts[this.breachSeq % parts.length]!, severity: Math.min(3, 1 + Math.floor(damage / 80)) };
        net.broadcast('stations:breach', b as unknown as Json);
      }),
    );
  }

  /** The local player's id in seat maps. */
  get me(): string {
    return net.isOnline ? net.selfId ?? 'local' : 'local';
  }
  mySeat(): StationId | null {
    return (STATIONS.find((s) => this.seats[s] === this.me) as StationId | undefined) ?? null;
  }
  isHopping(player = this.me): boolean {
    return this.hops.has(player);
  }

  // ---- client API ----------------------------------------------------------------------
  claim(station: StationId): Promise<Json> {
    return net.hostCall('stations:claim', { station });
  }
  /** Send this seat's input (throttled to 20 Hz; the host keeps the latest). */
  send(station: StationId, input: StationInput, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastSent < 50) return;
    this.lastSent = now;
    void net.hostCall('stations:input', { station, input: input as unknown as Json }).catch(() => undefined);
  }

  /** Landing/takeoff: freeze seats. Emits stations:seats with locked. */
  lockSeats(): void {
    if (!net.isAuthority) return;
    this.locked = true;
    this.broadcastSeats();
  }
  unlockSeats(): void {
    if (!net.isAuthority) return;
    this.locked = false;
    this.broadcastSeats();
  }
  /** Host: free seats of a player who left. */
  release(player: string): void {
    let changed = false;
    for (const s of STATIONS) if (this.seats[s] === player) { this.seats[s] = null; changed = true; }
    this.hops.delete(player);
    if (changed) this.broadcastSeats();
  }

  // ---- host ----------------------------------------------------------------------------
  private broadcastSeats(): void {
    net.broadcast('stations:seats', { seats: this.seats as Json, locked: this.locked });
  }

  private hostClaim(player: string, station: StationId): Json {
    if (!STATIONS.includes(station)) throw new Error('unknown station');
    if (this.locked) throw new Error('Seats are locked during landing and takeoff');
    if (this.seats[station] && this.seats[station] !== player) throw new Error('Seat taken');
    if (this.seats[station] === player) return { ok: true };
    for (const s of STATIONS) if (this.seats[s] === player) this.seats[s] = null;
    this.hops.set(player, { to: station, t: HOP_TIME });
    net.broadcast('stations:hop', { player, to: station, done: false });
    this.broadcastSeats();
    return { ok: true, hop: HOP_TIME };
  }

  update(dt: number): void {
    if (!net.isAuthority) return;
    for (const [p, h] of this.hops) {
      h.t -= dt;
      if (h.t > 0) continue;
      this.hops.delete(p);
      if (this.seats[h.to] && this.seats[h.to] !== p) continue; // someone got there first
      this.seats[h.to] = p;
      net.broadcast('stations:hop', { player: p, to: h.to, done: true });
      this.broadcastSeats();
    }
    const sim = this.ship.sim;

    // Pilot (autopilot: hold position with brake).
    const pilot = this.seats.pilot ? (this.inputs.get('pilot') as ShipInput | undefined) : undefined;
    sim.applyInput(pilot ?? { ...NO_INPUT, brake: true });
    sim.step(dt);

    // Engineer: power split sums to 3.
    const eng = this.seats.engineer ? (this.inputs.get('engineer') as EngineerInput | undefined) : undefined;
    const p = eng ? normPower(eng) : { engines: 1, guns: 1, shields: 1 };
    sim.power = p;
    if (eng?.vent && sim.stats.heat > 0) {
      sim.stats.heat = 0;
      sim.stats.shields *= 0.8;
      this.inputs.set('engineer', { ...eng, vent: false });
      this.callout('Heat vented (shields took a hit)', 'info');
    }

    // Turrets.
    for (const st of ['rearGunner', 'topGunner'] as const) this.turret(st, dt, p.guns);

    // Navigator: scan to mark, radar callouts, path hints.
    const nav = this.seats.navigator ? (this.inputs.get('navigator') as NavigatorInput | undefined) : undefined;
    this.radarRange = this.seats.navigator ? 400 : 200;
    if (nav?.scan && nav.scan === this.scan.target) {
      this.scan.t += dt;
      if (this.scan.t >= 1.5) {
        const until = Date.now() + 10000;
        net.broadcast('stations:marked', { targetId: nav.scan, by: this.seats.navigator!, until });
        this.scan = { target: null, t: 0 };
        this.inputs.set('navigator', { scan: null });
      }
    } else this.scan = { target: nav?.scan ?? null, t: 0 };
    this.calloutT -= dt;
    if (this.calloutT <= 0) {
      this.calloutT = 2.5;
      const threats = this.radar();
      if (threats.length) this.callout(`${threats.length} contact${threats.length > 1 ? 's' : ''}: ${threats.slice(0, 2).map((t) => `${t.name} ${t.bearing} ${Math.round(t.dist)}m`).join(', ')}`, threats.some((t) => t.kind === 'missile') ? 'danger' : 'warn');
      const ahead = this.obstacleAhead();
      if (ahead && this.seats.navigator) this.callout(`Asteroid ahead ${Math.round(ahead)}m, steer ${ahead < 80 ? 'NOW' : 'soon'}`, ahead < 80 ? 'danger' : 'warn');
    }

    // Damage control.
    const dc = this.seats.damageControl ? (this.inputs.get('damageControl') as DamageInput | undefined) : undefined;
    for (const b of this.breaches.values()) sim.damage(b.part === 'hull' ? 1.5 * b.severity * dt : 0);
    if (dc?.patch && this.breaches.has(dc.patch)) this.patch(dc.patch, this.seats.damageControl!);
    if (dc?.patch) this.inputs.set('damageControl', { ...dc, patch: null });
    this.cmCooldown = Math.max(0, this.cmCooldown - dt);
    if (dc?.countermeasure && this.cmCooldown <= 0) {
      this.cmCooldown = 8;
      net.broadcast('stations:countermeasure', { at: Date.now() });
      for (const t of this.targets.values()) if (t.kind === 'missile' && t.alive()) t.damage(9999, false);
      this.inputs.set('damageControl', { ...dc, countermeasure: false });
    }
    if (!this.seats.damageControl && this.breaches.size) {
      this.autoPatchT += dt;
      if (this.autoPatchT > 12) { this.autoPatchT = 0; this.patch(this.breaches.keys().next().value!, 'autopilot'); }
    }
  }

  private patch(id: string, by: string): void {
    const b = this.breaches.get(id);
    if (!b) return;
    if (b.part === 'hull') this.ship.sim.repairHull(40);
    else this.ship.sim.repairPart(b.part, 30);
    net.broadcast('stations:patched', { id, by });
  }

  private callout(text: string, level: 'info' | 'warn' | 'danger'): void {
    net.broadcast('stations:callout', { text, level });
  }

  /** Contacts within radar range, nearest first, with a clock bearing. */
  radar(): Array<{ id: string; name: string; kind: SpaceTarget['kind']; dist: number; bearing: string }> {
    const sim = this.ship.sim;
    const inv = sim.quat.clone().invert();
    const out: Array<{ id: string; name: string; kind: SpaceTarget['kind']; dist: number; bearing: string }> = [];
    for (const t of this.targets.values()) {
      if (!t.alive()) continue;
      const rel = new THREE.Vector3().copy(t.position() as THREE.Vector3).sub(sim.pos);
      const dist = rel.length();
      if (dist > this.radarRange) continue;
      const l = rel.applyQuaternion(inv);
      const clock = ((Math.round((Math.atan2(l.x, -l.z) / (Math.PI * 2)) * 12) + 12) % 12) || 12;
      out.push({ id: t.id, name: t.name, kind: t.kind, dist, bearing: `${clock} o'clock${l.y > dist * 0.4 ? ' high' : l.y < -dist * 0.4 ? ' low' : ''}` });
    }
    return out.sort((a, b) => a.dist - b.dist);
  }

  private obstacleAhead(): number | null {
    const sim = this.ship.sim;
    const f = sim.forward;
    let best: number | null = null;
    for (const o of sim.obstacles) {
      const rel = o.pos.clone().sub(sim.pos);
      const along = rel.dot(f);
      if (along < 0 || along > 150) continue;
      const lateral = rel.clone().addScaledVector(f, -along).length();
      if (lateral < o.radius + sim.tuning.radius + 2 && (best === null || along < best)) best = along;
    }
    return best;
  }

  private turret(st: 'rearGunner' | 'topGunner', dt: number, gunPower: number): void {
    this.turretCd[st] = Math.max(0, this.turretCd[st]! - dt);
    if (this.turretCd[st]! > 0 || this.ship.sim.stats.destroyed) return;
    const sim = this.ship.sim;
    const eff = (0.4 + 0.6 * sim.stats.parts.turret / 100) * (0.6 + 0.4 * gunPower);
    const manned = !!this.seats[st];
    const input = manned ? (this.inputs.get(st) as TurretInput | undefined) : undefined;
    const mount = new THREE.Vector3(0, st === 'topGunner' ? 1.4 : 0.2, st === 'topGunner' ? 0.6 : 4.4).applyQuaternion(sim.quat).add(sim.pos);
    let dir: THREE.Vector3 | null = null;
    if (manned) {
      if (!input?.fire) return;
      const base = st === 'rearGunner' ? Math.PI : 0;
      dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(input.pitch, base + input.yaw, 0, 'YXZ')).applyQuaternion(sim.quat);
      if (st === 'rearGunner' && dir.dot(sim.forward) > TURRET.coneRear) return;
      if (st === 'topGunner' && dir.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(sim.quat)) < -TURRET.coneTop) return;
    } else {
      // Autopilot: slow shots at the nearest target in this turret's arc.
      const cand = [...this.targets.values()].filter((t) => t.alive()).map((t) => ({ t, d: new THREE.Vector3().copy(t.position() as THREE.Vector3).sub(mount) }))
        .filter(({ d }) => d.length() < TURRET.range * 0.6 && (st === 'rearGunner' ? d.clone().normalize().dot(sim.forward) < TURRET.coneRear : d.clone().normalize().dot(new THREE.Vector3(0, 1, 0).applyQuaternion(sim.quat)) > -TURRET.coneTop))
        .sort((a, b) => a.d.length() - b.d.length())[0];
      if (!cand) return;
      dir = cand.d.normalize().add(new THREE.Vector3().randomDirection().multiplyScalar(0.04)).normalize();
    }
    this.turretCd[st] = manned ? 1 / TURRET.rate : 1 / TURRET.autoRate;
    const hit = this.raycastTargets(mount, dir, TURRET.range);
    if (hit) {
      const weak = (this.marks.get(hit.id) ?? 0) > Date.now();
      hit.damage((manned ? TURRET.damage : TURRET.autoDamage) * eff * (weak ? 1.5 : 1), weak);
    }
    net.broadcast('stations:turretFire', { station: st, from: [mount.x, mount.y, mount.z], dir: [dir.x, dir.y, dir.z], hit: hit?.id ?? null, auto: !manned });
  }

  private raycastTargets(o: THREE.Vector3, d: THREE.Vector3, range: number): SpaceTarget | null {
    let best: SpaceTarget | null = null;
    let bestT = range;
    for (const t of this.targets.values()) {
      if (!t.alive()) continue;
      const c = new THREE.Vector3().copy(t.position() as THREE.Vector3).sub(o);
      const along = c.dot(d);
      if (along < 0 || along > bestT) continue;
      const perp2 = c.lengthSq() - along * along;
      if (perp2 <= t.radius * t.radius) { best = t; bestT = along; }
    }
    return best;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
  }
}

function normPower(e: EngineerInput): { engines: number; guns: number; shields: number } {
  const a = Math.max(0, e.engines), b = Math.max(0, e.guns), c = Math.max(0, e.shields);
  const sum = a + b + c || 1;
  return { engines: (a / sum) * 3, guns: (b / sum) * 3, shields: (c / sum) * 3 };
}
