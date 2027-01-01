import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { mulberry32 } from '../core/TestScene';
import type { HealthComponent } from '../core/Health';
import type { PlanetDef } from '../data/types';
import { defs } from '../data';
import type { RAPIER } from '../player/physics';
import { generateLayout, sampleHeight } from './generate';
import { buildPlanet, type BuiltPlanet } from './build';
import type { PlanetLayout, PlanetSlot } from './types';

/** Something hazards can hurt and beacons can teleport (players). */
export interface PlanetActor {
  id: string;
  health: HealthComponent;
  position(): THREE.Vector3;
  teleport(p: THREE.Vector3): void;
}

export interface PlanetSave {
  planetId: string;
  seed: number;
  beacons: string[];
}

/**
 * A loaded planet: layout + visuals + colliders + hazards + beacons. Host runs `update` for hazards;
 * every machine builds the same planet from (planetId, seed).
 */
export class Planet {
  readonly def: PlanetDef;
  readonly layout: PlanetLayout;
  readonly built: BuiltPlanet;
  readonly activeBeacons = new Set<string>();
  actors: PlanetActor[] = [];
  private caveT = 0;
  private rng: () => number;
  private fallingRocks: Array<{ m: THREE.Mesh; vy: number; x: number; z: number; r: number }> = [];

  constructor(planetId: string, readonly seed: number, readonly world: RAPIER.World, readonly scene: THREE.Scene) {
    this.def = defs.get('planet', planetId);
    this.layout = generateLayout(this.def, seed);
    this.built = buildPlanet(this.layout, this.def, world, scene);
    this.rng = mulberry32(seed + 5);
    world.gravity = { x: 0, y: -this.def.gravity, z: 0 };
    bus.emit('planets:loaded', { planetId, seed, slots: this.layout.slots.length });
  }

  slots(kind?: PlanetSlot['kind']): PlanetSlot[] {
    return kind ? this.layout.slots.filter((s) => s.kind === kind) : this.layout.slots;
  }

  heightAt(x: number, z: number): number {
    return sampleHeight(this.layout, x, z);
  }

  /** Landing point on the hub pad. */
  spawnPoint(i = 0): THREE.Vector3 {
    const a = (i / 6) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * 4, 0.6, Math.sin(a) * 4);
  }

  /** Is this collider a beacon? Returns its slot id. */
  beaconFor(colliderHandle: number): string | null {
    for (const [id, c] of this.built.beaconColliders) if (c.handle === colliderHandle) return id;
    return null;
  }

  activateBeacon(id: string, by: string): void {
    if (this.activeBeacons.has(id)) return;
    this.activeBeacons.add(id);
    const light = this.built.group.getObjectByName(id)?.getObjectByName('beaconLight') as THREE.Mesh | undefined;
    if (light) (light.material as THREE.MeshToonMaterial).emissive.set(this.def.palette.accent);
    bus.emit('planets:beaconActivated', { beaconId: id, by });
  }

  /** Nearest active beacon to a point (respawn), or the hub. */
  nearestBeacon(p: THREE.Vector3): THREE.Vector3 {
    let best = this.spawnPoint();
    let bd = p.distanceTo(best);
    for (const id of this.activeBeacons) {
      const s = this.layout.slots.find((x) => x.id === id)!;
      const v = new THREE.Vector3(s.x + 2.5, s.y + 0.5, s.z);
      const d = p.distanceTo(v);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  /** Fast travel to an active beacon. */
  fastTravel(actor: PlanetActor, beaconId: string): boolean {
    if (!this.activeBeacons.has(beaconId)) return false;
    const s = this.layout.slots.find((x) => x.id === beaconId)!;
    const pt = new THREE.Vector3(s.x + 2.5, s.y + 0.6, s.z);
    actor.teleport(pt);
    bus.emit('planets:fastTravel', { targetId: actor.id, beaconId, point: [pt.x, pt.y, pt.z] });
    return true;
  }

  /** Host: hazards (swamp, vents, wires do damage over time; cave-ins drop rocks). */
  update(dt: number): void {
    for (const a of this.actors) {
      if (a.health.isDead) continue;
      const p = a.position();
      for (const h of this.layout.hazards) {
        if (h.dps <= 0) continue;
        if (Math.hypot(p.x - h.x, p.z - h.z) > h.radius || p.y > this.heightAt(h.x, h.z) + 3) continue;
        const pulse = h.kind === 'heatVent' ? (Math.sin(performance.now() / 600 + h.x) > 0.3 ? 1 : 0) : 1;
        const dmg = h.dps * dt * pulse;
        if (dmg <= 0) continue;
        a.health.takeDamage(dmg, `hazard:${h.kind}`);
        bus.emit('planets:hazard', { targetId: a.id, kind: h.kind, damage: dmg });
      }
    }
    if (this.def.hazards.includes('caveIn')) {
      this.caveT -= dt;
      if (this.caveT <= 0) {
        this.caveT = 8 + this.rng() * 10;
        const zones = this.layout.hazards.filter((h) => h.kind === 'caveIn');
        const near = zones.find((z) => this.actors.some((a) => Math.hypot(a.position().x - z.x, a.position().z - z.z) < z.radius + 10));
        if (near) this.caveIn(near.x, near.z, near.radius);
      }
    }
    this.fallingRocks = this.fallingRocks.filter((r) => {
      r.vy -= this.def.gravity * dt;
      r.m.position.y += r.vy * dt;
      const ground = this.heightAt(r.x, r.z);
      if (r.m.position.y > ground + 0.5) return true;
      for (const a of this.actors) if (a.position().distanceTo(r.m.position) < r.r + 1.2) a.health.takeDamage(30, 'hazard:caveIn');
      r.m.position.y = ground + 0.5;
      setTimeout(() => r.m.removeFromParent(), 4000);
      return false;
    });
  }

  caveIn(x: number, z: number, radius: number): void {
    bus.emit('planets:caveIn', { x, z, radius });
    for (let i = 0; i < 8; i++) {
      const r = 0.6 + this.rng();
      const rx = x + (this.rng() - 0.5) * radius * 2, rz = z + (this.rng() - 0.5) * radius * 2;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), new THREE.MeshToonMaterial({ color: this.def.palette.rock }));
      m.position.set(rx, this.heightAt(rx, rz) + 18 + this.rng() * 6, rz);
      this.scene.add(m);
      this.fallingRocks.push({ m, vy: 0, x: rx, z: rz, r });
    }
  }

  getState(): PlanetSave {
    return { planetId: this.def.id, seed: this.seed, beacons: [...this.activeBeacons] };
  }
  setState(s: PlanetSave): void {
    for (const b of s.beacons) this.activateBeacon(b, 'save');
  }

  dispose(): void {
    this.built.group.removeFromParent();
    for (const c of this.built.colliders) this.world.removeCollider(c, false);
  }
}
