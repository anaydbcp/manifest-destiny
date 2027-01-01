import * as THREE from 'three';
import { bus, mulberry32 } from '../core';
import { net, type Json } from '../net';
import type { ShipSim } from '../ship';
import type { RecoveryPartView, RecoveryView } from './types';

const PART_NAMES = ['Thruster coil', 'Fuel line', 'Nav core', 'Hull plate', 'Landing strut', 'Power cell'];
export const PICKUP_RANGE = 4;
export const INSTALL_RANGE = 9;
export const CAMP_RANGE = 10;

export interface RecoveryState {
  active: boolean;
  done: boolean;
  camp: [number, number, number] | null;
  parts: RecoveryPartView[];
}

/**
 * Crash recovery mission (host-authoritative). Ship parts scatter over a wide area and the
 * natives carry some to their camp. Walk to a part, pick it up (one at a time), carry it back to
 * the ship and install it. The ship can't take off until every part is installed.
 */
export class RecoveryMission {
  state: RecoveryState = { active: false, done: false, camp: null, parts: [] };
  private offs: Array<() => void> = [];

  constructor(private sim: ShipSim) {
    this.offs.push(
      net.handle('recovery:pickup', (a, from) => this.hostPickup(from || 'local', a as { partId: string; pos: [number, number, number] })),
      net.handle('recovery:install', (a, from) => this.hostInstall(from || 'local', a as { pos: [number, number, number] })),
      net.onEvent('recovery:state', (p) => {
        this.state = p as unknown as RecoveryState;
        bus.emit('landing:recovery', this.view());
      }),
      net.onEvent('recovery:complete', (p) => bus.emit('landing:recoveryComplete', p as { at: number })),
    );
  }

  get active(): boolean { return this.state.active && !this.state.done; }

  view(): RecoveryView {
    const parts = this.state.parts;
    return {
      active: this.state.active, done: this.state.done, parts: structuredClone(parts), camp: this.state.camp,
      installed: parts.filter((p) => p.state === 'installed').length, total: parts.length,
    };
  }

  /** The part a player is holding, if any. */
  carriedBy(player: string): RecoveryPartView | null {
    return this.state.parts.find((p) => p.state === 'carried' && p.carrier === player) ?? null;
  }

  /** Host: start after a crash at `center` (the wreck). */
  start(center: THREE.Vector3, seed: number, count = 6, atCamp = 2): void {
    if (!net.isAuthority) return;
    const rng = mulberry32(seed);
    const campA = rng() * Math.PI * 2;
    const camp = center.clone().add(new THREE.Vector3(Math.cos(campA) * 130, 0, Math.sin(campA) * 130));
    const parts: RecoveryPartView[] = [];
    for (let i = 0; i < count; i++) {
      const toCamp = i < atCamp;
      let pos: THREE.Vector3;
      if (toCamp) pos = camp.clone().add(new THREE.Vector3((rng() - 0.5) * 8, 0, (rng() - 0.5) * 8));
      else {
        const a = rng() * Math.PI * 2, r = 35 + rng() * 110;
        pos = center.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      parts.push({ id: `part${i}`, name: PART_NAMES[i % PART_NAMES.length]!, state: toCamp ? 'camp' : 'ground', carrier: null, pos: round(pos) });
    }
    this.state = { active: true, done: false, camp: round(camp), parts };
    this.publish();
  }

  /** Host: a player went down or left; their part drops where they stand. */
  drop(player: string, at?: [number, number, number]): void {
    if (!net.isAuthority) return;
    const p = this.carriedBy(player);
    if (!p) return;
    p.state = 'ground';
    p.carrier = null;
    if (at) p.pos = at;
    this.publish();
  }

  /** Client: try to pick up the nearest part within range. */
  pickup(partId: string, pos: THREE.Vector3): Promise<Json> {
    return net.hostCall('recovery:pickup', { partId, pos: round(pos) });
  }
  install(pos: THREE.Vector3): Promise<Json> {
    return net.hostCall('recovery:install', { pos: round(pos) });
  }

  /** Nearest part a player at `pos` could pick up. */
  nearest(pos: THREE.Vector3): RecoveryPartView | null {
    let best: RecoveryPartView | null = null, bestD = PICKUP_RANGE;
    for (const p of this.state.parts) {
      if (p.state !== 'ground' && p.state !== 'camp') continue;
      const d = pos.distanceTo(new THREE.Vector3(...p.pos));
      if (d <= bestD) { best = p; bestD = d; }
    }
    return best;
  }

  private hostPickup(player: string, a: { partId: string; pos: [number, number, number] }): Json {
    if (!this.active) throw new Error('No recovery mission');
    if (this.carriedBy(player)) throw new Error('You are already carrying a part');
    const p = this.state.parts.find((x) => x.id === a.partId);
    if (!p || (p.state !== 'ground' && p.state !== 'camp')) throw new Error('That part is gone');
    if (new THREE.Vector3(...a.pos).distanceTo(new THREE.Vector3(...p.pos)) > PICKUP_RANGE + 1.5) throw new Error('Too far away');
    if (p.state === 'camp') bus.emit('landing:campVisit', { player, partId: p.id });
    p.state = 'carried';
    p.carrier = player;
    this.publish();
    return { ok: true, name: p.name };
  }

  private hostInstall(player: string, a: { pos: [number, number, number] }): Json {
    const p = this.carriedBy(player);
    if (!p) throw new Error('You are not carrying a part');
    if (new THREE.Vector3(...a.pos).distanceTo(this.sim.pos) > INSTALL_RANGE + 2) throw new Error('Bring it to the ship');
    p.state = 'installed';
    p.carrier = null;
    p.pos = round(this.sim.pos);
    const total = this.state.parts.length;
    this.sim.repairHull(this.sim.stats.maxHull * 0.5 / total);
    for (const part of ['engine', 'turret', 'comms'] as const) this.sim.repairPart(part, 60 / total);
    if (this.state.parts.every((x) => x.state === 'installed')) {
      this.state.done = true;
      net.broadcast('recovery:complete', { at: Date.now() });
    }
    this.publish();
    return { ok: true, name: p.name };
  }

  private publish(): void {
    net.broadcast('recovery:state', this.state as unknown as Json);
  }

  getState(): RecoveryState { return structuredClone(this.state); }
  setState(s: RecoveryState): void {
    this.state = structuredClone(s);
    if (net.isAuthority) this.publish();
  }

  dispose(): void { this.offs.forEach((f) => f()); }
}

function round(v: THREE.Vector3): [number, number, number] {
  return [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];
}
