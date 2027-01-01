import * as THREE from 'three';
import type { Enemy } from './Enemy';
import type { NavWorld } from './nav';
import { isHostile, isTargetable } from './groups';
import type { EnemyState, EnemyTarget } from './types';

/** Everything the AI needs from the manager for one tick. */
export interface BrainCtx {
  nav: NavWorld;
  targets: EnemyTarget[];
  enemies: readonly Enemy[];
  tick: number;
  rng: () => number;
  setState(e: Enemy, s: EnemyState): void;
  alertGroup(e: Enemy, t: EnemyTarget): void;
  attack(e: Enemy, t: EnemyTarget, kind: 'melee' | 'ranged', hit: boolean, to: THREE.Vector3): void;
}

const SKITTISH_RANGE = 7;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const eye = new THREE.Vector3();
const chest = new THREE.Vector3();

function eyeOf(e: Enemy, out: THREE.Vector3): THREE.Vector3 {
  return out.set(e.position.x, e.position.y + e.tuning.height * 0.8, e.position.z);
}
function chestOf(t: EnemyTarget, out: THREE.Vector3): THREE.Vector3 {
  return out.set(t.position.x, t.position.y + 1.0, t.position.z);
}

function planarDist(a: THREE.Vector3, b: THREE.Vector3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Nearest targetable target within range and in sight. */
function spot(e: Enemy, ctx: BrainCtx, range: number): EnemyTarget | null {
  let best: EnemyTarget | null = null;
  let bestD = range;
  eyeOf(e, eye);
  for (const t of ctx.targets) {
    if (!isTargetable(t)) continue;
    const d = e.position.distanceTo(t.position);
    if (d >= bestD) continue;
    if (!ctx.nav.lineOfSight(eye, chestOf(t, chest))) continue;
    best = t;
    bestD = d;
  }
  return best;
}

function pickPatrolGoal(e: Enemy, ctx: BrainCtx): void {
  const leader = e.leaderId ? ctx.enemies.find((o) => o.id === e.leaderId && !o.isDead) : undefined;
  const centre = leader ? leader.position : e.home;
  const r = leader ? 3 + ctx.rng() * 2 : ctx.rng() * e.patrolRadius;
  const a = ctx.rng() * Math.PI * 2;
  e.patrolGoal.set(centre.x + Math.sin(a) * r, centre.y, centre.z + Math.cos(a) * r);
}

export function startFlee(e: Enemy, ctx: BrainCtx, from: THREE.Vector3): void {
  e.fleeFrom.copy(from);
  ctx.setState(e, 'flee');
}

/** Host-only AI tick for one enemy. */
export function think(e: Enemy, ctx: BrainCtx, dt: number): void {
  e.stateTime += dt;
  e.attackCooldown = Math.max(0, e.attackCooldown - dt);
  const perceive = (ctx.tick + e.phase) % 6 === 0;
  const t = e.tuning;
  const hostile = isHostile(e);
  let goal: THREE.Vector3 | null = null;
  let speed = 0;
  let face: THREE.Vector3 | null = null;

  // Target went away (killed off, bled out, left the room).
  if (e.target && (!isTargetable(e.target) || !ctx.targets.includes(e.target))) {
    e.target = null;
    e.hasSlot = false;
    if (e.state === 'chase' || e.state === 'attack' || e.state === 'alert') ctx.setState(e, 'patrol');
  }

  if (e.groupRetreat && e.state !== 'flee' && hostile) {
    e.groupRetreat = false;
    e.retreats++;
    startFlee(e, ctx, e.target ? e.target.position : e.position);
  }

  if (perceive && e.target) {
    e.hasLos = ctx.nav.lineOfSight(eyeOf(e, eye), chestOf(e.target, chest));
  }

  switch (e.state) {
    case 'idle':
    case 'patrol': {
      if (perceive) {
        if (hostile) {
          const seen = spot(e, ctx, t.sightRange);
          if (seen) {
            e.target = seen;
            e.hasLos = true;
            ctx.setState(e, 'alert');
            ctx.alertGroup(e, seen);
            break;
          }
        } else {
          const near = spot(e, ctx, SKITTISH_RANGE);
          if (near) {
            startFlee(e, ctx, near.position);
            break;
          }
        }
      }
      if (e.state === 'idle') {
        if (e.stateTime > 1.5 + (e.phase % 3)) {
          pickPatrolGoal(e, ctx);
          ctx.setState(e, 'patrol');
        }
      } else {
        goal = e.patrolGoal;
        speed = t.behavior === 'passive' ? e.def.speed * 0.25 : e.def.speed * 0.4;
        if (planarDist(e.position, e.patrolGoal) < 1 || e.stateTime > 12) ctx.setState(e, 'idle');
      }
      break;
    }
    case 'alert': {
      if (e.target) face = e.target.position;
      if (e.stateTime > 0.5) ctx.setState(e, e.target ? 'chase' : 'patrol');
      break;
    }
    case 'chase': {
      const tg = e.target;
      if (!tg) { ctx.setState(e, 'patrol'); break; }
      e.lostSightFor = e.hasLos ? 0 : e.lostSightFor + dt;
      const d = planarDist(e.position, tg.position);
      if (e.lostSightFor > 6 || d > t.sightRange * 2) {
        e.target = null;
        e.hasSlot = false;
        e.patrolGoal.copy(e.home);
        ctx.setState(e, 'patrol');
        break;
      }
      const reach = t.attackRange + (tg.radius ?? 0.5) + t.radius;
      if (t.behavior === 'ranged') {
        if (d <= t.attackRange && e.hasLos) { ctx.setState(e, 'attack'); break; }
      } else if (d <= reach) {
        ctx.setState(e, 'attack');
        break;
      }
      // Go to the squad slot when it's sensible, else straight at the target.
      goal = e.hasSlot && (t.behavior === 'ranged' || d < reach + 6) ? e.slot : tg.position;
      speed = e.def.speed;
      break;
    }
    case 'attack': {
      const tg = e.target;
      if (!tg) { ctx.setState(e, 'patrol'); break; }
      face = tg.position;
      const d = planarDist(e.position, tg.position);
      if (t.behavior === 'ranged') {
        if (d > t.attackRange * 1.15 || (!e.hasLos && e.stateTime > 0.5)) { ctx.setState(e, 'chase'); break; }
        // Keep moving between shots: back off if crowded, otherwise drift to the flank slot.
        if (d < t.attackRange * 0.3) {
          tmpA.subVectors(e.position, tg.position).setY(0).normalize().multiplyScalar(6).add(e.position);
          goal = tmpC.copy(tmpA);
          speed = e.def.speed * 0.8;
        } else if (e.hasSlot) {
          goal = e.slot;
          speed = e.def.speed * 0.45;
        }
        if (e.attackCooldown <= 0 && e.hasLos) {
          e.attackCooldown = t.attackCooldown * (0.85 + ctx.rng() * 0.3);
          const moving = 0.15; // placeholder for target velocity; combat/ weapons will replace this attack
          const p = t.accuracy * (1 - 0.5 * Math.min(1, d / t.attackRange)) * (1 - moving);
          const hit = ctx.rng() < p;
          chestOf(tg, tmpB);
          if (!hit) tmpB.add(tmpA.set(ctx.rng() - 0.5, ctx.rng() - 0.5, ctx.rng() - 0.5).multiplyScalar(2.5));
          ctx.attack(e, tg, 'ranged', hit, tmpB);
        }
      } else {
        const reach = t.attackRange + (tg.radius ?? 0.5) + t.radius;
        if (e.windup > 0) {
          e.windup -= dt;
          if (e.windup <= 0) {
            e.windup = 0;
            const hit = d <= reach + 0.6;
            ctx.attack(e, tg, 'melee', hit, chestOf(tg, tmpB));
            e.attackCooldown = t.attackCooldown;
          }
        } else if (d > reach + 0.8) {
          ctx.setState(e, 'chase');
          break;
        } else if (e.attackCooldown <= 0) {
          e.windup = 0.35;
        } else if (e.hasSlot && planarDist(e.position, e.slot) > 0.8) {
          goal = e.slot; // shuffle into the surround slot between swings
          speed = e.def.speed * 0.5;
        }
      }
      break;
    }
    case 'flee': {
      tmpA.subVectors(e.position, e.fleeFrom).setY(0);
      if (tmpA.lengthSq() < 1e-4) tmpA.set(ctx.rng() - 0.5, 0, ctx.rng() - 0.5);
      tmpA.normalize().multiplyScalar(8).add(e.position);
      goal = tmpC.copy(tmpA);
      speed = e.def.speed * (hostile ? 1.1 : 1.2);
      if (perceive && !hostile) {
        const near = spot(e, ctx, SKITTISH_RANGE * 1.6);
        if (near) e.fleeFrom.copy(near.position);
      }
      const done = hostile ? e.stateTime > 4 : e.stateTime > 4 && !spot(e, ctx, SKITTISH_RANGE * 1.6);
      if (done) {
        if (hostile && e.target && isTargetable(e.target)) ctx.setState(e, 'chase');
        else {
          e.home.copy(e.position);
          ctx.setState(e, 'idle');
        }
      }
      break;
    }
    case 'dead':
      e.velocity.set(0, 0, 0);
      return;
  }

  move(e, ctx, dt, goal, speed);
  const look = face ?? (e.velocity.lengthSq() > 0.05 ? tmpA.copy(e.position).add(e.velocity) : null);
  if (look) {
    const want = Math.atan2(look.x - e.position.x, look.z - e.position.z);
    let diff = want - e.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    e.yaw += diff * Math.min(1, dt * 10);
  }
}

function move(e: Enemy, ctx: BrainCtx, dt: number, goal: THREE.Vector3 | null, speed: number): void {
  const desired = tmpA.set(0, 0, 0);
  if (goal && speed > 0) {
    desired.subVectors(goal, e.position).setY(0);
    const dist = desired.length();
    if (dist > 0.25) {
      // Re-cast the avoidance fan on perception ticks; reuse the cached heading in between.
      if (e.steerAge >= 6 || e.steer.lengthSq() === 0) {
        ctx.nav.avoid(e.position, desired, 1.5 + speed * 0.5, e.tuning.height * 0.5, e.steer);
        e.steerAge = 0;
      }
      e.steerAge++;
      const arrive = Math.min(1, dist / 2);
      desired.copy(e.steer).multiplyScalar(speed * arrive);
    } else {
      desired.set(0, 0, 0);
    }
  }
  // Separation from nearby enemies so squads don't stack.
  const sep = tmpB.set(0, 0, 0);
  for (const o of ctx.enemies) {
    if (o === e || o.isDead) continue;
    const dx = e.position.x - o.position.x;
    const dz = e.position.z - o.position.z;
    const min = e.tuning.radius + o.tuning.radius + 0.3;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      sep.x += (dx / d) * (min - d);
      sep.z += (dz / d) * (min - d);
    }
  }
  desired.addScaledVector(sep, 4);
  e.velocity.lerp(desired, Math.min(1, dt * 8));
  e.position.addScaledVector(e.velocity, dt);
  e.position.y = ctx.nav.groundHeight(e.position.x, e.position.z, e.position.y);
}
