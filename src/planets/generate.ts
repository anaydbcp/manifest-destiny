import type { PlanetDef } from '../data/types';
import { mulberry32 } from '../core/TestScene';
import { Noise2D } from './noise';
import type { HazardZone, PlanetLayout, PlanetSlot, SlotKind } from './types';

const HUB_RADIUS = 26;

/** Height at world (x, z) for a planet type; the hub is flattened to y=0. */
export function heightFn(def: PlanetDef, seed: number): (x: number, z: number) => number {
  const n = new Noise2D(seed);
  const n2 = new Noise2D(seed ^ 0x9e3779b9);
  return (x, z) => {
    let h: number;
    if (def.type === 'verdant') {
      h = n.fbm(x / 70, z / 70, 4) * 14 + n2.fbm(x / 18, z / 18, 2) * 1.5;
    } else if (def.type === 'cavern') {
      const r = 1 - Math.abs(n.fbm(x / 60, z / 60, 4));
      h = r * r * 18 - 6 + n2.noise(x / 9, z / 9) * 1.2;
    } else {
      const raw = n.fbm(x / 80, z / 80, 3) * 16;
      h = Math.round(raw / 3) * 3 + (raw - Math.round(raw / 3) * 3) * 0.25; // terraces
    }
    const d = Math.hypot(x, z);
    const k = Math.min(1, Math.max(0, (d - HUB_RADIUS) / 20));
    const edge = Math.max(0, (d - def.seedRules.radius * 0.92) / 10);
    return h * k * k * (3 - 2 * k) + edge * edge * 4;
  };
}

function slope(hf: (x: number, z: number) => number, x: number, z: number): number {
  const e = 2;
  return Math.hypot(hf(x + e, z) - hf(x - e, z), hf(x, z + e) - hf(x, z - e)) / (2 * e);
}

/** Seeded layout: heightmap plus slots for villages, POIs, dungeons, boss arena, resources, beacons. */
export function generateLayout(def: PlanetDef, seed: number, res = 128): PlanetLayout {
  const rules = def.seedRules;
  const size = rules.radius * 2;
  const hf = heightFn(def, seed);
  const heights = new Float32Array((res + 1) * (res + 1));
  for (let j = 0; j <= res; j++) {
    for (let i = 0; i <= res; i++) {
      const x = (i / res - 0.5) * size, z = (j / res - 0.5) * size;
      heights[j * (res + 1) + i] = hf(x, z);
    }
  }
  const rng = mulberry32(seed * 31 + 7);
  const slots: PlanetSlot[] = [{ id: 'hub', kind: 'hub', x: 0, y: 0, z: 0, radius: HUB_RADIUS }];
  const place = (kind: SlotKind, count: number, radius: number, minFromHub: number, maxSlope: number, tag?: (i: number) => string) => {
    let placed = 0;
    for (let tries = 0; placed < count && tries < 600; tries++) {
      const a = rng() * Math.PI * 2;
      const r = minFromHub + rng() * (rules.radius * 0.85 - minFromHub);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (slope(hf, x, z) > maxSlope) continue;
      if (slots.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + radius + 6)) continue;
      slots.push({ id: `${kind}:${placed}`, kind, x, y: hf(x, z), z, radius, tag: tag?.(placed) });
      placed++;
    }
  };
  place('bossArena', 1, 24, rules.radius * 0.55, 0.5);
  place('village', rules.villages, 18, 60, 0.35);
  const pois = rules.poiMin + Math.floor(rng() * (rules.poiMax - rules.poiMin + 1));
  const poiTags = ['wreck', 'ruin', 'relay', 'camp', 'shrine', 'crater'];
  place('poi', pois, 10, 45, 0.5, (i) => poiTags[(i + seed) % poiTags.length]!);
  const dungeons = rules.dungeonsMin + Math.floor(rng() * (rules.dungeonsMax - rules.dungeonsMin + 1));
  place('dungeon', dungeons, 8, 50, 0.6);
  place('puzzle', 1, 7, 40, 0.5);
  place('beacon', rules.beacons, 4, 35, 0.6);
  const mats = def.type === 'verdant' ? ['mat.fiber', 'mat.alloy'] : def.type === 'cavern' ? ['mat.crystal', 'mat.alloy'] : ['mat.alloy', 'mat.crystal'];
  place('resource', rules.resourceNodes, 2, 30, 0.9, (i) => mats[i % mats.length]!);

  const hazards: HazardZone[] = [];
  const hz = (kind: HazardZone['kind'], count: number, rMin: number, rMax: number, dps: number) => {
    for (let i = 0, tries = 0; i < count && tries < 300; tries++) {
      const a = rng() * Math.PI * 2, r = 50 + rng() * (rules.radius * 0.8 - 50);
      const x = Math.cos(a) * r, z = Math.sin(a) * r, radius = rMin + rng() * (rMax - rMin);
      if (slots.some((s) => s.kind !== 'resource' && Math.hypot(s.x - x, s.z - z) < s.radius + radius)) continue;
      hazards.push({ id: `${kind}:${i}`, kind, x, z, radius, dps });
      i++;
    }
  };
  for (const h of def.hazards) {
    if (h === 'toxicSwamp') hz(h, 6, 8, 18, 6);
    if (h === 'heatVent') hz(h, 10, 3, 5, 20);
    if (h === 'liveWire') hz(h, 6, 2.5, 3.5, 15);
    if (h === 'caveIn') hz(h, 5, 8, 12, 0);
    if (h === 'darkness') hz(h, 1, rules.radius, rules.radius, 0);
  }
  return { planetId: def.id, seed, size, res, heights, slots, hazards };
}

/** Bilinear height lookup from a layout (matches the terrain mesh and collider). */
export function sampleHeight(l: PlanetLayout, x: number, z: number): number {
  const fx = (x / l.size + 0.5) * l.res, fz = (z / l.size + 0.5) * l.res;
  const i = Math.max(0, Math.min(l.res - 1, Math.floor(fx))), j = Math.max(0, Math.min(l.res - 1, Math.floor(fz)));
  const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
  const w = l.res + 1;
  const a = l.heights[j * w + i]!, b = l.heights[j * w + i + 1]!, c = l.heights[(j + 1) * w + i]!, d = l.heights[(j + 1) * w + i + 1]!;
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}
