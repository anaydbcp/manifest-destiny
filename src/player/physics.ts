import RAPIER from '@dimforge/rapier3d-compat';

export { RAPIER };

let ready: Promise<typeof RAPIER> | null = null;

/** Initialise the Rapier WASM module once. Await before creating any world. */
export function initPhysics(): Promise<typeof RAPIER> {
  if (!ready) ready = RAPIER.init().then(() => RAPIER);
  return ready;
}

/** Create a physics world (call after `initPhysics`). */
export function createWorld(gravity = 9.81): RAPIER.World {
  return new RAPIER.World({ x: 0, y: -gravity, z: 0 });
}

/** Add a static ground cuboid (half-extents) at y=0 top surface. */
export function addGround(world: RAPIER.World, halfSize = 200): RAPIER.Collider {
  return world.createCollider(RAPIER.ColliderDesc.cuboid(halfSize, 0.5, halfSize).setTranslation(0, -0.5, 0));
}

/** Add a static box collider matching an axis-aligned box centered at (x,y,z). */
export function addStaticBox(world: RAPIER.World, x: number, y: number, z: number, hx: number, hy: number, hz: number): RAPIER.Collider {
  return world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z));
}
