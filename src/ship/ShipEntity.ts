import * as THREE from 'three';
import type { Json, NetEntity } from '../net';
import { ShipSim, type ShipInput, type ShipState } from './ShipSim';
import { buildShipModel } from './model';

/** The shared crew ship as a registered NetEntity (same id on every machine; the pilot owns input). */
export class ShipEntity implements NetEntity<Json, Json> {
  readonly kind = 'ship';
  owner?: string;
  readonly sim: ShipSim;
  readonly object = new THREE.Group();
  private model: THREE.Object3D;
  private flame: THREE.Mesh;

  constructor(readonly id: string, parent: THREE.Object3D) {
    this.sim = new ShipSim(id);
    const { root, flame } = buildShipModel();
    this.model = root;
    this.flame = flame;
    this.object.add(this.model);
    parent.add(this.object);
  }


  getState(): Json {
    return this.sim.getState() as unknown as Json;
  }
  setState(s: Json): void {
    this.sim.setState(s as unknown as ShipState);
  }
  lerp(a: Json, b: Json, t: number): Json {
    const A = a as unknown as ShipState, B = b as unknown as ShipState;
    const q = new THREE.Quaternion(...A.quat).slerp(new THREE.Quaternion(...B.quat), t);
    return { ...B, pos: A.pos.map((v, i) => v + (B.pos[i]! - v) * t), quat: [q.x, q.y, q.z, q.w] } as unknown as Json;
  }
  applyInput(input: Json, dt: number): void {
    this.sim.applyInput(input as unknown as ShipInput);
    this.sim.step(dt);
  }

  /** Render: copy sim transform, engine glow by thrust. */
  frame(thrust: number, boost: boolean): void {
    this.object.position.copy(this.sim.pos);
    this.object.quaternion.copy(this.sim.quat);
    const k = Math.max(0, thrust) * (boost ? 1.8 : 1);
    this.flame.scale.set(1, 1, 0.2 + k * 1.6);
    this.flame.visible = !this.sim.stats.destroyed && k > 0.02;
    this.object.visible = !this.sim.stats.destroyed;
  }

  dispose(): void {
    this.object.removeFromParent();
  }
}
