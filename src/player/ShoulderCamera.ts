import * as THREE from 'three';
import type { PlayerController } from './PlayerController';
import { RAPIER } from './physics';

/** Over-the-shoulder third-person camera with shoulder swap, aim zoom and wall collision. */
export class ShoulderCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** +1 right shoulder, -1 left. */
  shoulder = 1;
  baseFov = 70;
  aimFov = 45;
  distance = 3.6;
  aimDistance = 1.8;
  sideOffset = 0.6;
  heightOffset = 0.25;
  private dist = 3.6;
  private side = 0.6;

  constructor(camera?: THREE.PerspectiveCamera) {
    this.camera = camera ?? new THREE.PerspectiveCamera(70, 1, 0.05, 3000);
  }

  swapShoulder(): void {
    this.shoulder *= -1;
  }

  update(player: PlayerController, frameDt: number): void {
    const s = player.state;
    const aiming = s.aiming;
    const k = 1 - Math.exp(-12 * frameDt);
    this.dist += ((aiming ? this.aimDistance : this.distance) - this.dist) * k;
    this.side += (this.sideOffset * this.shoulder - this.side) * k;
    const fov = aiming ? this.aimFov : this.baseFov;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * k;
      this.camera.updateProjectionMatrix();
    }

    const pivot = player.eye.add(new THREE.Vector3(0, this.heightOffset, 0));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(s.pitch, s.yaw, 0, 'YXZ'));
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const shoulderPt = pivot.clone().addScaledVector(right, this.side);
    // Pull in if a wall is between the shoulder and the camera.
    let d = this.dist;
    const hit = player.world.castRay(new RAPIER.Ray(shoulderPt, back), d, true, undefined, undefined, player.collider);
    if (hit) d = Math.max(0.3, hit.timeOfImpact - 0.2);
    this.camera.position.copy(shoulderPt).addScaledVector(back, d);
    this.camera.quaternion.copy(q);
  }

  /** Point the crosshair hits (for aim-assist-free aiming from camera center). */
  aimPoint(player: PlayerController, range = 300): THREE.Vector3 {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const hit = player.world.castRay(new RAPIER.Ray(this.camera.position, dir), range, true, undefined, undefined, player.collider);
    return this.camera.position.clone().addScaledVector(dir, hit ? hit.timeOfImpact : range);
  }
}
