import * as THREE from 'three';
import { assets, toonMaterial } from '../core';
import type { SpaceTarget } from '../ship/stations/types';

export type ActorType = 'fighter' | 'gunship' | 'interceptor' | 'carrier' | 'missile' | 'pod' | 'nest' | 'tail' | 'derelict' | 'trader' | 'wreck';

export interface ActorSpec {
  name: string;
  kind: SpaceTarget['kind'];
  hp: number;
  radius: number;
  speed: number;
  model: string | null;
  size: number;
  color: string;
  /** False: not a turret target (derelicts, traders, distress wrecks). */
  hostile: boolean;
}

export const ACTORS: Record<ActorType, ActorSpec> = {
  fighter: { name: 'Pirate fighter', kind: 'pirate', hp: 70, radius: 3, speed: 38, model: 'kenney-space-kit.craft_speedera', size: 6, color: '#d8643a', hostile: true },
  gunship: { name: 'Pirate gunship', kind: 'pirate', hp: 260, radius: 6, speed: 16, model: 'kenney-space-kit.craft_cargoa', size: 12, color: '#a0522d', hostile: true },
  interceptor: { name: 'Interceptor', kind: 'pirate', hp: 90, radius: 3, speed: 48, model: 'kenney-space-kit.craft_racer', size: 6, color: '#ff8a3a', hostile: true },
  carrier: { name: 'Pirate carrier', kind: 'pirate', hp: 650, radius: 14, speed: 8, model: 'kenney-space-kit.craft_miner', size: 28, color: '#7a4a2a', hostile: true },
  missile: { name: 'Missile', kind: 'missile', hp: 20, radius: 1.4, speed: 55, model: null, size: 2.4, color: '#ff5a5a', hostile: true },
  pod: { name: 'Goon pod', kind: 'goon', hp: 30, radius: 1.6, speed: 32, model: 'kenney-space-kit.meteor', size: 3, color: '#a040ff', hostile: true },
  nest: { name: 'Goon nest', kind: 'goon', hp: 520, radius: 12, speed: 0, model: 'kenney-space-kit.rock_crystalslargea', size: 26, color: '#7a2cff', hostile: true },
  tail: { name: 'Shadowing ship', kind: 'pirate', hp: 110, radius: 3, speed: 40, model: 'kenney-space-kit.craft_speederd', size: 6, color: '#8a8a9a', hostile: true },
  derelict: { name: 'Derelict station', kind: 'drone', hp: 1, radius: 20, speed: 0, model: 'kenney-space-kit.hangar_largea', size: 40, color: '#8d9aa8', hostile: false },
  trader: { name: 'Authority trader', kind: 'drone', hp: 1, radius: 8, speed: 10, model: 'kenney-space-kit.craft_cargob', size: 16, color: '#4fa3ff', hostile: false },
  wreck: { name: 'Distress beacon', kind: 'drone', hp: 1, radius: 4, speed: 0, model: 'kenney-space-kit.satellitedish', size: 8, color: '#ffd34f', hostile: false },
};

/** Plain-JSON snapshot of one actor. */
export interface ActorNet {
  [k: string]: number | string | number[] | boolean;
  id: string;
  t: ActorType;
  p: number[];
  hp: number;
  /** Latched to the hull (pods). */
  l: boolean;
}

/** One enemy ship, missile, pod or object in a space encounter. Host runs the AI; clients mirror. */
export class SpaceActor implements SpaceTarget {
  readonly spec: ActorSpec;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly object = new THREE.Group();
  hp: number;
  cooldown = 0;
  /** Seconds alive. */
  age = 0;
  latched = false;
  /** Host: seconds since it died (removed after 2). */
  deadFor = 0;
  parentId: string | null = null;
  private netPos = new THREE.Vector3();

  constructor(readonly id: string, readonly type: ActorType, parent: THREE.Object3D, loadModel = true) {
    this.spec = ACTORS[type];
    this.hp = this.spec.hp;
    const s = this.spec;
    const geo = type === 'missile' ? new THREE.ConeGeometry(0.6, 2.4, 6) : type === 'pod' ? new THREE.IcosahedronGeometry(s.size / 2, 0) : new THREE.OctahedronGeometry(s.size / 2);
    const mesh = new THREE.Mesh(geo, toonMaterial(s.color, { emissive: s.kind === 'goon' ? '#3a0a66' : type === 'missile' ? '#661111' : '#000000' }));
    this.object.add(mesh);
    parent.add(this.object);
    if (loadModel && s.model) void this.load(s.model, mesh);
  }

  get name(): string {
    return this.spec.name;
  }
  get kind(): SpaceTarget['kind'] {
    return this.spec.kind;
  }
  get radius(): number {
    return this.spec.radius;
  }
  position(): THREE.Vector3 {
    return this.pos;
  }
  alive(): boolean {
    return this.hp > 0;
  }
  damage(amount: number): void {
    if (!this.spec.hostile) return;
    this.hp = Math.max(0, this.hp - amount);
  }

  private async load(id: string, placeholder: THREE.Mesh): Promise<void> {
    try {
      const obj = await assets.instance(id);
      if (obj.name === 'placeholder') return;
      const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).length();
      obj.scale.setScalar(this.spec.size / Math.max(size, 0.01));
      if (this.spec.kind === 'goon') {
        obj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = (m.material as THREE.MeshStandardMaterial).clone();
          mat.color?.lerp(new THREE.Color('#9b3dff'), 0.7);
          if (mat.emissive) { mat.emissive.set('#d36bff'); mat.emissiveIntensity = 0.4; }
          m.material = mat;
        });
      }
      this.object.remove(placeholder);
      this.object.add(obj);
    } catch {
      // keep the placeholder
    }
  }

  toNet(): ActorNet {
    return { id: this.id, t: this.type, p: [r(this.pos.x), r(this.pos.y), r(this.pos.z)], hp: Math.round(this.hp), l: this.latched };
  }

  fromNet(s: ActorNet): void {
    this.netPos.set(s.p[0]!, s.p[1]!, s.p[2]!);
    if (this.age === 0) this.pos.copy(this.netPos);
    this.hp = s.hp;
    this.latched = s.l;
    this.age += 0.05;
  }

  /** Render. Clients ease toward the last snapshot. */
  frame(dt: number, isHost: boolean, lookAt?: THREE.Vector3): void {
    if (!isHost) this.pos.lerp(this.netPos, 1 - Math.exp(-10 * dt));
    this.object.position.copy(this.pos);
    this.object.visible = this.alive();
    if (this.vel.lengthSq() > 0.01) this.object.lookAt(this.pos.clone().add(this.vel));
    else if (lookAt && this.spec.hostile) this.object.lookAt(lookAt);
    if (this.type === 'missile') this.object.rotateX(Math.PI / 2);
    if (this.type === 'nest' || this.type === 'wreck') this.object.rotation.y += dt * 0.2;
  }

  dispose(): void {
    this.object.removeFromParent();
  }
}

const r = (v: number) => Math.round(v * 10) / 10;
