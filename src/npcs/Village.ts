import * as THREE from 'three';
import { mulberry32, toonMaterial } from '../core';
import { FACTION_INFO } from '../factions';
import type { Npc, NpcState } from './Npc';
import type { NpcRole, VillageDef } from './types';
import { npcGround } from './ground';

const NAMES: Record<string, string[]> = {
  veyari: ['Tavi', 'Orrun', 'Seshi', 'Maro', 'Lio', 'Vennet', 'Ashka'],
  kolm: ['Brak', 'Dunna', 'Holm', 'Grett', 'Osk', 'Rimma', 'Tor'],
  aurek: ['AX-4', 'Corrin', 'Vael', 'Tess-9', 'Ordo', 'Lumen', 'K-11'],
};
const ROLES: NpcRole[] = ['elder', 'guard', 'guard', 'farmer', 'farmer', 'farmer', 'trader'];

type P = { x: number; z: number };

/**
 * A native village: huts, a field, a market stall and guard posts, laid out the same on every
 * machine from the def's seed. The host drives its villagers' routines with `routine()`.
 */
export class Village {
  readonly group = new THREE.Group();
  readonly center: P;
  readonly huts: P[] = [];
  readonly field: P & { r: number };
  readonly stall: P;
  readonly posts: P[] = [];
  /** Host: seconds of alarm left, and where the trouble is. */
  alarm = 0;
  alarmByGoons = false;
  threat: P | null = null;
  diedInAlarm = 0;
  fledInAlarm = 0;
  burned = false;
  private hutMeshes: THREE.Mesh[] = [];
  private rng: () => number;

  constructor(readonly def: VillageDef, parent: THREE.Object3D) {
    this.rng = mulberry32(def.seed);
    const [cx, cz] = def.origin;
    this.center = { x: cx, z: cz };
    // Sit on the terrain: the group at the centre's height, each piece at its own ground height.
    const gy = npcGround(cx, cz);
    const at = (x: number, z: number): number => npcGround(cx + x, cz + z) - gy;
    this.group.position.set(cx, gy, cz);
    const color = FACTION_INFO[def.people].color;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + this.rng() * 0.3;
      const x = Math.cos(a) * 12, z = Math.sin(a) * 12;
      const hut = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.2, 2.4, 10), toonMaterial('#8b7d6b'));
      const hy = at(x, z);
      hut.position.set(x, hy + 1.2, z);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.8, 10), toonMaterial(color));
      roof.position.set(x, hy + 3.3, z);
      hut.castShadow = roof.castShadow = true;
      this.group.add(hut, roof);
      this.hutMeshes.push(hut, roof);
      this.huts.push({ x: cx + x * 0.78, z: cz + z * 0.78 });
    }
    this.field = { x: cx + 22, z: cz, r: 6 };
    const soil = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), toonMaterial('#5a4030'));
    soil.rotation.x = -Math.PI / 2;
    soil.position.set(22, at(22, 0) + 0.15, 0);
    this.group.add(soil);
    for (let i = 0; i < 5; i++) {
      const row = new THREE.Mesh(new THREE.BoxGeometry(11, 0.4, 0.5), toonMaterial('#6a9a4a'));
      row.position.set(22, at(22, -4 + i * 2) + 0.2, -4 + i * 2);
      this.group.add(row);
    }
    this.stall = { x: cx, z: cz + 2 };
    const stall = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 1.5), toonMaterial('#6e5a3a'));
    stall.position.set(0, 0.5, 0);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.15, 2), toonMaterial(color));
    canopy.position.set(0, 2.4, 0);
    this.group.add(stall, canopy);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const x = Math.cos(a) * 20, z = Math.sin(a) * 20;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 3.5, 0.8), toonMaterial('#5a5070'));
      post.position.set(x, at(x, z) + 1.75, z);
      this.group.add(post);
      this.posts.push({ x: cx + x * 0.9, z: cz + z * 0.9 });
    }
    parent.add(this.group);
  }

  /** Villagers to spawn (host). Deterministic names and places. */
  roster(): NpcState[] {
    const names = NAMES[this.def.people]!;
    const out: NpcState[] = ROLES.map((role, i) => {
      const home = this.huts[i % this.huts.length]!;
      return { x: home.x, z: home.z, yaw: 0, hp: role === 'guard' ? 120 : 60, act: 'rest', mv: 0, name: names[i % names.length]!, role, people: this.def.people, village: this.def.id };
    });
    if (this.def.authorityTrader) out.push({ x: this.center.x - 6, z: this.center.z + 24, yaw: 0, hp: 80, act: 'trade', mv: 0, name: 'Authority Trader', role: 'trader', people: 'authority', village: this.def.id });
    return out;
  }

  /** Host: pick what a villager does right now. `hour` is 0..24. */
  routine(n: Npc, hour: number, dt: number, nearestPlayer: (p: P) => P | null): void {
    if (!n.alive) return;
    n.think -= dt;
    const day = hour >= 6 && hour < 19;
    const role = n.s.role;
    if (n.s.act === 'follow' || n.s.act === 'wait' || role === 'captive') return; // quests drive these
    if (this.burned) {
      n.s.act = 'flee';
      n.run = true;
      if (!n.target || n.think <= 0) {
        const a = this.rng() * Math.PI * 2;
        n.target = { x: this.center.x + Math.cos(a) * 60, z: this.center.z + Math.sin(a) * 60 };
        n.think = 30;
      }
      return;
    }
    if (this.alarm > 0 && n.s.people !== 'authority') {
      if (role === 'guard') {
        n.s.act = 'fight';
        n.run = true;
        n.target = this.threat ? { ...this.threat } : nearestPlayer(this.center) ?? this.center;
      } else {
        if (n.s.act !== 'flee') this.fledInAlarm++;
        n.s.act = 'flee';
        n.run = true;
        n.target = this.huts[hash(n.id) % this.huts.length]!;
      }
      return;
    }
    n.run = false;
    if (n.think > 0 && n.target) return;
    n.think = 5 + this.rng() * 6;
    const home = this.huts[hash(n.id) % this.huts.length]!;
    if (role === 'guard') {
      n.s.act = 'patrol';
      const i = (Math.floor(hour * 4) + hash(n.id)) % this.posts.length;
      n.target = this.posts[i]!;
    } else if (role === 'trader') {
      n.s.act = day ? 'trade' : 'rest';
      n.target = n.s.people === 'authority' ? { x: this.center.x - 6, z: this.center.z + 24 } : day ? this.stall : home;
    } else if (role === 'farmer') {
      n.s.act = day ? 'farm' : 'rest';
      n.target = day ? { x: this.field.x + (this.rng() - 0.5) * 10, z: this.field.z + (this.rng() - 0.5) * 10 } : home;
    } else {
      n.s.act = day ? 'wander' : 'rest';
      n.target = day ? { x: this.center.x + (this.rng() - 0.5) * 14, z: this.center.z + (this.rng() - 0.5) * 14 } : home;
    }
  }

  setBurned(on: boolean): void {
    if (this.burned === on) return;
    this.burned = on;
    for (const m of this.hutMeshes) (m.material as THREE.MeshToonMaterial).color.set(on ? '#2a2420' : m.geometry.type === 'ConeGeometry' ? FACTION_INFO[this.def.people].color : '#8b7d6b');
  }

  dist(p: P): number {
    return Math.hypot(p.x - this.center.x, p.z - this.center.z);
  }
}

export function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}
