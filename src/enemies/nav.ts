import * as THREE from 'three';

const DOWN = new THREE.Vector3(0, -1, 0);
const tmpDir = new THREE.Vector3();
const tmpFrom = new THREE.Vector3();
const tmpTo = new THREE.Vector3();

/**
 * Lightweight navigation: steering plus raycasts. No navmesh yet (planets are procedural and the
 * W6 card builds them); scenes hand in the meshes enemies should walk on and steer around.
 */
export class NavWorld {
  /** Meshes that block movement and sight (rocks, walls, crates). */
  obstacles: THREE.Object3D[] = [];
  /** Meshes to stand on. Empty means flat ground at y = 0. */
  ground: THREE.Object3D[] = [];
  private ray = new THREE.Raycaster();

  groundHeight(x: number, z: number, fallback = 0): number {
    if (this.ground.length === 0) return fallback;
    this.ray.set(tmpFrom.set(x, 200, z), DOWN);
    this.ray.far = 400;
    const hit = this.ray.intersectObjects(this.ground, true)[0];
    return hit ? hit.point.y : fallback;
  }

  /** Distance to the first obstacle along dir (normalised) within maxDist, or null if clear. */
  castObstacle(from: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number | null {
    if (this.obstacles.length === 0) return null;
    this.ray.set(from, dir);
    this.ray.far = maxDist;
    const hit = this.ray.intersectObjects(this.obstacles, true)[0];
    return hit ? hit.distance : null;
  }

  lineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    tmpDir.subVectors(to, from);
    const d = tmpDir.length();
    if (d < 1e-3) return true;
    tmpDir.divideScalar(d);
    return this.castObstacle(from, tmpDir, d - 0.3) === null;
  }

  /**
   * Turn a desired planar direction into one that steers around obstacles. Casts a fan of rays at
   * chest height and returns the clear direction closest to the desired one (unit vector, y = 0).
   */
  avoid(pos: THREE.Vector3, desired: THREE.Vector3, lookahead: number, chest: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(desired).setY(0);
    if (out.lengthSq() < 1e-6 || this.obstacles.length === 0) return out.normalize();
    out.normalize();
    tmpFrom.set(pos.x, pos.y + chest, pos.z);
    if (this.castObstacle(tmpFrom, out, lookahead) === null) return out;
    const base = Math.atan2(out.x, out.z);
    for (const off of [0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.6, -2.6]) {
      const a = base + off;
      tmpTo.set(Math.sin(a), 0, Math.cos(a));
      if (this.castObstacle(tmpFrom, tmpTo, lookahead) === null) return out.copy(tmpTo);
    }
    return out.set(-out.x, 0, -out.z);
  }
}
