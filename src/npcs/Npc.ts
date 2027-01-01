import * as THREE from 'three';
import { assets, toonMaterial } from '../core';
import { lerpAngle, type NetEntity, type SpawnInit } from '../net';
import type { NpcActivity, NpcPeople, NpcRole } from './types';
import { npcGround } from './ground';

export interface NpcState {
  [k: string]: string | number;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  act: NpcActivity;
  /** 1 while walking, 2 while running. */
  mv: number;
  name: string;
  role: NpcRole;
  people: NpcPeople;
  village: string;
}

const MODELS: Record<NpcPeople, string[]> = {
  veyari: ['farmer', 'adventurer', 'beach'],
  kolm: ['worker', 'king', 'casual_2'],
  aurek: ['suit', 'swat', 'punk'],
  authority: ['spacesuit'],
};
const modelId = (n: string) => `quaternius-ultimate-modular-characters.characters.${n}`;
const TINT: Record<NpcPeople, string> = { veyari: '#c98a3a', kolm: '#7d6a58', aurek: '#8fa3b8', authority: '#4fd1ff' };

/** A villager. Host moves it (`target`), everyone draws it. Spawned kind `npc`. */
export class Npc implements NetEntity<NpcState> {
  readonly id: string;
  readonly kind = 'npc';
  readonly object = new THREE.Group();
  s: NpcState;
  /** Host: where it is walking. */
  target: { x: number; z: number } | null = null;
  run = false;
  /** Host: seconds until the routine picks a new point. */
  think = 0;
  private mixer: THREE.AnimationMixer | null = null;
  private clips = new Map<string, THREE.AnimationAction>();
  private current = '';
  private tag: THREE.Sprite;

  constructor(init: SpawnInit<NpcState>, parent: THREE.Object3D) {
    this.id = init.id;
    this.s = { ...init.state };
    const cap = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.9, 4, 10), toonMaterial(TINT[this.s.people]));
    cap.position.y = 0.8;
    cap.name = 'npc-capsule';
    this.object.add(cap);
    this.tag = nameTag(`${this.s.name}`, TINT[this.s.people]);
    this.object.add(this.tag);
    parent.add(this.object);
    void this.loadModel(cap);
    this.apply();
  }

  private async loadModel(cap: THREE.Mesh): Promise<void> {
    const pool = MODELS[this.s.people];
    let h = 0;
    for (const c of this.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const id = modelId(pool[h % pool.length]!);
    if (!assets.has(id)) return;
    try {
      const gltf = await assets.loadGLTF(id);
      const model = await assets.instance(id);
      const box = new THREE.Box3().setFromObject(model);
      const height = box.max.y - box.min.y || 1;
      model.scale.setScalar(1.75 / height);
      this.object.add(model);
      cap.visible = false;
      this.mixer = new THREE.AnimationMixer(model);
      for (const [key, names] of Object.entries({ idle: ['Idle'], walk: ['Walk'], run: ['Run'], dead: ['Death', 'Dead'], work: ['Interact', 'PickUp', 'Idle'] })) {
        const clip = gltf.animations.find((a) => names.some((n) => a.name.toLowerCase().includes(n.toLowerCase())));
        if (clip) this.clips.set(key, this.mixer.clipAction(clip));
      }
      const dead = this.clips.get('dead');
      if (dead) {
        dead.setLoop(THREE.LoopOnce, 1);
        dead.clampWhenFinished = true;
      }
    } catch {
      /* keep the capsule */
    }
  }

  get position(): { x: number; y: number; z: number } {
    return { x: this.s.x, y: npcGround(this.s.x, this.s.z), z: this.s.z };
  }
  get alive(): boolean {
    return this.s.hp > 0;
  }

  /** Host: walk toward `target`. */
  step(dt: number): void {
    if (!this.alive || !this.target) {
      this.s.mv = 0;
      return;
    }
    const dx = this.target.x - this.s.x;
    const dz = this.target.z - this.s.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.4) {
      this.s.mv = 0;
      return;
    }
    const speed = this.run ? 4.5 : 1.8;
    const k = Math.min(1, (speed * dt) / d);
    this.s.x = r2(this.s.x + dx * k);
    this.s.z = r2(this.s.z + dz * k);
    this.s.yaw = r2(Math.atan2(dx, dz));
    this.s.mv = this.run ? 2 : 1;
    this.apply();
  }

  getState(): NpcState {
    return { ...this.s };
  }
  setState(state: NpcState): void {
    this.s = { ...state };
    this.apply();
  }
  lerp(a: NpcState, b: NpcState, t: number): NpcState {
    return { ...b, x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: lerpAngle(a.yaw, b.yaw, t) };
  }

  frame(dt: number): void {
    this.apply();
    const want = !this.alive ? 'dead' : this.s.mv === 2 ? 'run' : this.s.mv === 1 ? 'walk' : this.s.act === 'farm' || this.s.act === 'trade' ? 'work' : 'idle';
    if (want !== this.current) {
      const next = this.clips.get(want) ?? this.clips.get('idle');
      const prev = this.clips.get(this.current);
      if (next && next !== prev) {
        next.reset().fadeIn(0.2).play();
        prev?.fadeOut(0.2);
      }
      this.current = want;
    }
    this.mixer?.update(dt);
    const cap = this.object.getObjectByName('npc-capsule');
    if (cap && cap.visible) cap.rotation.z = this.alive ? 0 : Math.PI / 2;
    this.tag.visible = this.alive;
  }

  private apply(): void {
    this.object.position.set(this.s.x, npcGround(this.s.x, this.s.z), this.s.z);
    this.object.rotation.y = this.s.yaw;
  }

  dispose(): void {
    this.object.removeFromParent();
  }
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function nameTag(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = 'rgba(5,6,10,0.6)';
    g.fillRect(0, 8, 256, 48);
    g.fillStyle = color;
    g.font = 'bold 26px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text.slice(0, 18), 128, 33);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.8, 0.45, 1);
  s.position.y = 2.2;
  return s;
}
