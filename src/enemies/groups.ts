import * as THREE from 'three';
import type { Enemy } from './Enemy';
import type { EnemyTarget } from './types';

const tmp = new THREE.Vector3();

export function isTargetable(t: EnemyTarget): boolean {
  return !t.health.isDead || !!t.isDowned?.();
}

export function isHostile(e: Enemy): boolean {
  return e.tuning.behavior !== 'passive';
}

/**
 * A squad that shares alerts and splits up its work: melee members take evenly spaced slots around
 * their target (surround), ranged members spread out at firing range on alternating sides (flank),
 * everyone prefers a downed player (focus downed), and the squad pulls back once when it's lost most
 * of its members (retreat when hurt).
 */
export class EnemyGroup {
  readonly members = new Set<Enemy>();
  peakSize = 0;
  retreated = false;

  constructor(readonly id: string) {}

  add(e: Enemy): void {
    this.members.add(e);
    e.groupId = this.id;
    this.peakSize = Math.max(this.peakSize, this.members.size);
  }

  remove(e: Enemy): void {
    this.members.delete(e);
  }

  get alive(): Enemy[] {
    return [...this.members].filter((m) => !m.isDead);
  }

  /** Called by a member that spotted a target: the rest of the squad wakes up too. */
  alert(target: EnemyTarget, from: Enemy, setAlert: (e: Enemy, t: EnemyTarget) => void): void {
    for (const m of this.members) {
      if (m === from || m.isDead || !isHostile(m)) continue;
      if (m.state === 'idle' || m.state === 'patrol') setAlert(m, target);
    }
  }

  /** Pick targets and tactical slots. Runs a few times a second on the host. */
  plan(targets: EnemyTarget[]): void {
    const alive = this.alive.filter(isHostile);
    if (alive.length === 0) return;

    // Retreat once when the squad is mostly gone.
    if (!this.retreated && this.peakSize >= 3 && alive.length / this.peakSize <= 0.4) {
      this.retreated = true;
      for (const m of alive) m.groupRetreat = true;
    }

    // Shared knowledge: a target any engaged member knows about is known to all.
    const engaged = alive.filter((m) => m.target && (m.state === 'chase' || m.state === 'attack'));
    if (engaged.length === 0) return;
    const known = new Set<EnemyTarget>();
    for (const m of engaged) if (m.target && isTargetable(m.target)) known.add(m.target);
    for (const t of targets) {
      if (!isTargetable(t)) continue;
      for (const m of engaged) {
        if (m.position.distanceTo(t.position) < m.tuning.sightRange) { known.add(t); break; }
      }
    }
    if (known.size === 0) return;

    // Target choice: nearest, spread load, and strongly prefer downed players.
    const load = new Map<EnemyTarget, number>();
    for (const m of engaged) {
      let best: EnemyTarget | null = null;
      let bestScore = Infinity;
      for (const t of known) {
        const downed = t.isDowned?.() ?? false;
        const score = m.position.distanceTo(t.position) + 3 * (load.get(t) ?? 0) - (downed ? 15 : 0);
        if (score < bestScore) { bestScore = score; best = t; }
      }
      if (best) {
        m.target = best;
        load.set(best, (load.get(best) ?? 0) + 1);
      }
    }

    // Slots per target.
    const byTarget = new Map<EnemyTarget, Enemy[]>();
    for (const m of engaged) {
      if (!m.target) continue;
      const list = byTarget.get(m.target) ?? [];
      list.push(m);
      byTarget.set(m.target, list);
    }
    for (const [t, list] of byTarget) {
      const melee = list.filter((m) => m.tuning.behavior !== 'ranged');
      const ranged = list.filter((m) => m.tuning.behavior === 'ranged');
      assignRing(t, melee);
      assignArc(t, ranged);
    }
  }
}

function angleTo(t: EnemyTarget, m: Enemy): number {
  tmp.subVectors(m.position, t.position);
  return Math.atan2(tmp.x, tmp.z);
}

/** Melee surround: evenly spaced around the target, keeping each member near its current side. */
function assignRing(t: EnemyTarget, list: Enemy[]): void {
  if (list.length === 0) return;
  const sorted = list.map((m) => ({ m, a: angleTo(t, m) })).sort((x, y) => x.a - y.a);
  const step = (Math.PI * 2) / sorted.length;
  const base = sorted[0].a;
  sorted.forEach(({ m }, i) => {
    const a = base + i * step;
    const r = m.tuning.attackRange * 0.75 + (t.radius ?? 0.5) + m.tuning.radius;
    m.slot.set(t.position.x + Math.sin(a) * r, t.position.y, t.position.z + Math.cos(a) * r);
    m.hasSlot = true;
  });
}

/** Ranged flank: spread on an arc at ~70% of range, alternating sides of the squad's approach. */
function assignArc(t: EnemyTarget, list: Enemy[]): void {
  if (list.length === 0) return;
  let sx = 0;
  let sz = 0;
  for (const m of list) { sx += m.position.x - t.position.x; sz += m.position.z - t.position.z; }
  const centre = Math.atan2(sx, sz);
  const sorted = list.map((m) => ({ m, a: angleTo(t, m) })).sort((x, y) => x.a - y.a);
  sorted.forEach(({ m }, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const a = centre + side * (0.35 + Math.floor(i / 2) * 0.45) * (list.length > 1 ? 1 : 0);
    const r = m.tuning.attackRange * 0.7;
    m.slot.set(t.position.x + Math.sin(a) * r, t.position.y, t.position.z + Math.cos(a) * r);
    m.hasSlot = true;
  });
}
