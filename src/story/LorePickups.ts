import * as THREE from 'three';
import { bus, toonMaterial } from '../core';
import { net } from '../net';
import type { Vec3Like } from '../enemies';
import type { PlanetSlot } from '../planets/types';
import type { StoryDirector } from './StoryDirector';

/** What LorePickups needs from a planets/ `Planet` (a real Planet fits). */
export interface LorePlanet {
  readonly def: { id: string };
  slots(kind?: PlanetSlot['kind']): PlanetSlot[];
  heightAt(x: number, z: number): number;
}

export const LORE_PICKUP_RADIUS = 2.5;
/** POI tags that suit each kind of lore, best first. */
const TAGS = ['ruin', 'shrine', 'wreck', 'relay', 'camp', 'crater'];

/**
 * Places the planet's unfound lore (carvings, logs, archive entries) on its POI slots, then
 * dungeon entrances. Walking into one gives it to the crew (host checks crew positions).
 * Add `root` to the scene; call `update(dt)` each step and `frame(dt)` each frame.
 */
export class LorePickups {
  readonly root = new THREE.Group();
  readonly spots = new Map<string, THREE.Vector3>();
  private meshes = new Map<string, THREE.Mesh>();
  private offs: Array<() => void> = [];
  private t = 0;

  constructor(private story: StoryDirector, planet: LorePlanet, private crew: () => Array<{ id: string; position: Vec3Like }>) {
    const slots = [
      ...planet.slots('poi').sort((a, b) => rank(a.tag) - rank(b.tag)),
      ...planet.slots('dungeon'),
    ];
    const missing = story.missingLore(planet.def.id);
    missing.forEach((entry, i) => {
      const s = slots[i % Math.max(1, slots.length)];
      const ring = Math.floor(i / Math.max(1, slots.length));
      const x = (s?.x ?? 15 * i) + 4 + ring * 3, z = (s?.z ?? 15) + 2;
      const pos = new THREE.Vector3(x, planet.heightAt(x, z) + 1, z);
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), toonMaterial('#ffd86a', { emissive: '#8a6a10' }));
      m.position.copy(pos);
      this.root.add(m);
      this.meshes.set(entry.id, m);
      this.spots.set(entry.id, pos);
    });
    this.offs.push(bus.on('story:lore', ({ id }) => this.remove(id)));
  }

  private remove(id: string): void {
    this.meshes.get(id)?.removeFromParent();
    this.meshes.delete(id);
    this.spots.delete(id);
  }

  update(dt: number): void {
    if (!net.isAuthority || !this.spots.size) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    const crew = this.crew();
    for (const [id, p] of this.spots) {
      if (crew.some((c) => Math.hypot(c.position.x - p.x, c.position.z - p.z) <= LORE_PICKUP_RADIUS)) {
        this.story.collectLore(id);
        this.remove(id);
      }
    }
  }

  frame(dt: number): void {
    for (const m of this.meshes.values()) { m.rotation.y += dt * 1.5; m.position.y += Math.sin(performance.now() / 400) * 0.003; }
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.root.removeFromParent();
  }
}

function rank(tag?: string): number {
  const i = tag ? TAGS.indexOf(tag) : -1;
  return i < 0 ? TAGS.length : i;
}
