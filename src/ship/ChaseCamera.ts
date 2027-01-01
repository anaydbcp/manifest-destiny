import * as THREE from 'three';
import type { ShipSim } from './ShipSim';

/** Chase camera behind and above the ship, with lag and speed-based FOV. */
export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  offset = new THREE.Vector3(0, 4.5, 16);
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private init = false;

  constructor(camera?: THREE.PerspectiveCamera) {
    this.camera = camera ?? new THREE.PerspectiveCamera(70, 1, 0.1, 5000);
  }

  update(ship: ShipSim, dt: number): void {
    const want = this.offset.clone().applyQuaternion(ship.quat).add(ship.pos);
    const lookAt = ship.forward.multiplyScalar(20).add(ship.pos);
    if (!this.init) {
      this.pos.copy(want);
      this.look.copy(lookAt);
      this.init = true;
    }
    const k = 1 - Math.exp(-6 * dt);
    this.pos.lerp(want, k);
    this.look.lerp(lookAt, 1 - Math.exp(-10 * dt));
    this.camera.position.copy(this.pos);
    this.camera.up.copy(new THREE.Vector3(0, 1, 0).applyQuaternion(ship.quat));
    this.camera.lookAt(this.look);
    const fov = 70 + Math.min(ship.vel.length(), 120) * 0.12;
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * k;
      this.camera.updateProjectionMatrix();
    }
  }
}
