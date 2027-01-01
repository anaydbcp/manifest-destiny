import * as THREE from 'three';
import type { ShipInput, ShipSim } from '../ship/ShipSim';

/**
 * PvP damage for ships. It never calls `ShipSim.damage()` at the killing blow, because that
 * destroys the ship the campaign way (tow, 30% hold loss, repair debt). PvP loses no gear.
 * Returns true when this hit takes the ship out.
 */
export function pvpShipDamage(ship: ShipSim, amount: number): boolean {
  const s = ship.stats;
  if (s.destroyed || amount <= 0) return false;
  const absorbed = Math.min(s.shields, amount);
  const hull = s.hull - (amount - absorbed);
  if (hull > 0) {
    ship.damage(amount);
    return false;
  }
  s.shields = 0;
  s.hull = 0;
  s.destroyed = true;
  ship.vel.set(0, 0, 0);
  ship.ang.set(0, 0, 0);
  return true;
}

/** Back in the fight at a spawn point, full hull and shields, nothing owed. */
export function pvpShipRespawn(ship: ShipSim, at: THREE.Vector3, lookAt: THREE.Vector3): void {
  const s = ship.stats;
  Object.assign(s, { destroyed: false, hull: s.maxHull, shields: s.maxShields, heat: 0, fuel: s.maxFuel });
  ship.pos.copy(at);
  ship.vel.set(0, 0, 0);
  ship.ang.set(0, 0, 0);
  const m = new THREE.Matrix4().lookAt(at, lookAt, new THREE.Vector3(0, 1, 0));
  ship.quat.setFromRotationMatrix(m);
}

/** Simple dogfight bot: turn toward the target, thrust, fire when it's in the cone. */
export function botShipInput(ship: ShipSim, target: THREE.Vector3, avoid: Array<{ pos: THREE.Vector3; radius: number }> = []): { input: ShipInput; fire: boolean } {
  const to = target.clone().sub(ship.pos);
  const dist = to.length();
  for (const o of avoid) {
    const d = ship.pos.distanceTo(o.pos);
    if (d < o.radius + 12) to.add(ship.pos.clone().sub(o.pos).setLength(40));
  }
  const local = to.clone().normalize().applyQuaternion(ship.quat.clone().invert());
  const facing = -local.z;
  // Target behind: turn hard (toward whichever side it's on) instead of drifting away.
  const behind = facing < 0.2;
  const yaw = behind ? (local.x > 0 ? -1 : 1) : THREE.MathUtils.clamp(-local.x * 2.5, -1, 1);
  const pitch = THREE.MathUtils.clamp(local.y * 2.5, -1, 1);
  const input: ShipInput = { thrust: behind ? 0.2 : dist > 35 ? 1 : 0.3, strafe: 0, lift: 0, pitch, yaw, roll: 0, boost: dist > 160 && facing > 0.9, brake: false };
  return { input, fire: facing > 0.96 && dist < 180 };
}

/** Hitscan cannon: does the shot from `ship` hit a sphere at `pos`? */
export function cannonHits(ship: ShipSim, pos: THREE.Vector3, radius = 5, range = 220): boolean {
  const ray = new THREE.Ray(ship.pos.clone(), ship.forward);
  const d = ray.distanceToPoint(pos);
  const along = pos.clone().sub(ship.pos).dot(ship.forward);
  return along > 0 && along < range && d < radius;
}
