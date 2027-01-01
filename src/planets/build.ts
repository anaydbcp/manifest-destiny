import * as THREE from 'three';
import { toonMaterial } from '../core/Renderer';
import { makeSkyPlaceholder as sky } from '../core/TestScene';
import { mulberry32 } from '../core/TestScene';
import { RAPIER } from '../player/physics';
import type { PlanetDef } from '../data/types';
import { sampleHeight } from './generate';
import type { PlanetLayout, PlanetSlot } from './types';


export interface BuiltPlanet {
  group: THREE.Group;
  terrain: THREE.Mesh;
  colliders: RAPIER.Collider[];
  /** Beacon id -> collider (for interact). */
  beaconColliders: Map<string, RAPIER.Collider>;
  sun: THREE.DirectionalLight;
}

/** Terrain, props, slot markers, hazard visuals, sky/fog/sun, and Rapier colliders for a layout. */
export function buildPlanet(l: PlanetLayout, def: PlanetDef, world: RAPIER.World, scene: THREE.Scene): BuiltPlanet {
  const group = new THREE.Group();
  const pal = def.palette;
  const rng = mulberry32(l.seed + 101);

  // Terrain (flat-shaded, vertex colors by height).
  const w = l.res + 1;
  const pos: number[] = [], col: number[] = [];
  const cLow = new THREE.Color(pal.ground), cHigh = new THREE.Color(pal.rock), cFol = new THREE.Color(pal.foliage);
  const vert = (i: number, j: number) => [(i / l.res - 0.5) * l.size, l.heights[j * w + i]!, (j / l.res - 0.5) * l.size] as const;
  const colorAt = (y: number, i: number, j: number) => {
    const t = THREE.MathUtils.clamp((y + 4) / 18, 0, 1);
    const c = cLow.clone().lerp(cHigh, t);
    if (def.type === 'verdant' && ((i * 7 + j * 13) % 5 === 0)) c.lerp(cFol, 0.4);
    return c;
  };
  for (let j = 0; j < l.res; j++) for (let i = 0; i < l.res; i++) {
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
    for (const tri of [[a, c, b], [b, c, d]]) {
      const yAvg = (tri[0]![1] + tri[1]![1] + tri[2]![1]) / 3;
      const cc = colorAt(yAvg, i, j);
      for (const v of tri) { pos.push(v[0], v[1], v[2]); col.push(cc.r, cc.g, cc.b); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const terrain = new THREE.Mesh(g, toonMaterial('#ffffff', { vertexColors: true }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  group.add(terrain);

  // Collider: trimesh matching the mesh triangulation.
  const verts = new Float32Array(w * w * 3);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) verts.set(vert(i, j), (j * w + i) * 3);
  const idx = new Uint32Array(l.res * l.res * 6);
  let k = 0;
  for (let j = 0; j < l.res; j++) for (let i = 0; i < l.res; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
    idx.set([a, c, b, b, c, d], k);
    k += 6;
  }
  const colliders = [world.createCollider(RAPIER.ColliderDesc.trimesh(verts, idx))];

  // Props (instanced), avoiding slots.
  const propGeo = def.type === 'verdant' ? new THREE.ConeGeometry(1.4, 5, 6) : def.type === 'cavern' ? new THREE.ConeGeometry(1.2, 7, 5) : new THREE.CylinderGeometry(0.8, 1.1, 6, 6);
  const propMat = toonMaterial(def.type === 'verdant' ? pal.foliage : def.type === 'cavern' ? pal.rock : '#6b6f7a');
  const count = def.type === 'verdant' ? 420 : 260;
  const props = new THREE.InstancedMesh(propGeo, propMat, count);
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), toonMaterial(pal.rock), 180);
  const m = new THREE.Matrix4();
  const free = (x: number, z: number) => !l.slots.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 3) && Math.hypot(x, z) < l.size * 0.46;
  let n = 0;
  for (let t = 0; n < count && t < count * 6; t++) {
    const x = (rng() - 0.5) * l.size, z = (rng() - 0.5) * l.size;
    if (!free(x, z)) continue;
    const s = 0.7 + rng() * 0.9, y = sampleHeight(l, x, z);
    m.compose(new THREE.Vector3(x, y + 2.5 * s, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)), new THREE.Vector3(s, s, s));
    props.setMatrixAt(n++, m);
    if (rng() < 0.35) colliders.push(world.createCollider(RAPIER.ColliderDesc.cylinder(2.5 * s, 0.6 * s).setTranslation(x, y + 2.5 * s, z)));
  }
  props.count = n;
  n = 0;
  for (let t = 0; n < 180 && t < 1000; t++) {
    const x = (rng() - 0.5) * l.size, z = (rng() - 0.5) * l.size;
    if (!free(x, z)) continue;
    const s = 0.5 + rng() * 2.2;
    m.compose(new THREE.Vector3(x, sampleHeight(l, x, z) + s * 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rng(), rng() * 6, rng())), new THREE.Vector3(s, s * 0.7, s));
    rocks.setMatrixAt(n++, m);
  }
  rocks.count = n;
  props.castShadow = rocks.castShadow = true;
  group.add(props, rocks);
  void swapInKitProps(def, l, group, rng);

  // Slot markers.
  const beaconColliders = new Map<string, RAPIER.Collider>();
  for (const s of l.slots) group.add(slotMarker(s, def, world, beaconColliders, colliders));

  // Hazards.
  for (const hz of l.hazards) {
    if (hz.kind === 'darkness' || hz.kind === 'caveIn') continue;
    const color = hz.kind === 'toxicSwamp' ? '#6bd14a' : hz.kind === 'heatVent' ? '#ff7a30' : '#9fe8ff';
    const disc = new THREE.Mesh(new THREE.CircleGeometry(hz.radius, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(hz.x, sampleHeight(l, hz.x, hz.z) + 0.15, hz.z);
    disc.userData.hazard = hz.kind;
    group.add(disc);
  }

  // Sky, fog, sun.
  const dark = def.hazards.includes('darkness');
  scene.background = new THREE.Color(pal.fog);
  scene.add(sky(dark ? '#05040a' : new THREE.Color(pal.fog).multiplyScalar(0.6).getStyle(), pal.fog));
  scene.fog = new THREE.Fog(pal.fog, dark ? 15 : 60, dark ? 90 : 320);
  const hemi = new THREE.HemisphereLight('#bcd7ff', pal.ground, dark ? 0.25 : 0.7);
  const sun = new THREE.DirectionalLight(pal.sun, dark ? 0.5 : 2.2);
  sun.position.set(60, 100, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera as THREE.OrthographicCamera;
  sc.left = -120; sc.right = 120; sc.top = 120; sc.bottom = -120; sc.far = 400;
  group.add(hemi, sun);
  scene.add(group);
  return { group, terrain, colliders, beaconColliders, sun };
}

function slotMarker(s: PlanetSlot, def: PlanetDef, world: RAPIER.World, beacons: Map<string, RAPIER.Collider>, colliders: RAPIER.Collider[]): THREE.Object3D {
  const o = new THREE.Group();
  o.position.set(s.x, s.y, s.z);
  o.name = s.id;
  const accent = def.palette.accent;
  if (s.kind === 'hub') {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 0.4, 24), toonMaterial('#8a93a6'));
    pad.position.y = 0.2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(12, 0.3, 6, 32), toonMaterial(accent, { emissive: accent }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.45;
    o.add(pad, ring);
    colliders.push(world.createCollider(RAPIER.ColliderDesc.cylinder(0.2, 12).setTranslation(s.x, s.y + 0.2, s.z)));
  } else if (s.kind === 'village') {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const hut = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 2.6, 7), toonMaterial('#b08a5a'));
      wall.position.y = 1.3;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(3, 2.2, 7), toonMaterial(accent));
      roof.position.y = 3.7;
      hut.add(wall, roof);
      hut.position.set(Math.cos(a) * 10, 0, Math.sin(a) * 10);
      o.add(hut);
      colliders.push(world.createCollider(RAPIER.ColliderDesc.cylinder(1.3, 2.3).setTranslation(s.x + Math.cos(a) * 10, s.y + 1.3, s.z + Math.sin(a) * 10)));
    }
  } else if (s.kind === 'dungeon') {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.9, 6, 12, Math.PI), toonMaterial('#4a4552'));
    arch.position.y = 0;
    const hole = new THREE.Mesh(new THREE.CircleGeometry(3, 12, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#050308' }));
    o.add(arch, hole);
  } else if (s.kind === 'bossArena') {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.BoxGeometry(1.6, 6 + (i % 3), 1.6), toonMaterial('#5c5466'));
      st.position.set(Math.cos(a) * s.radius, 3, Math.sin(a) * s.radius);
      o.add(st);
    }
  } else if (s.kind === 'beacon') {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.8, 7, 6), toonMaterial('#8a93a6'));
    tower.position.y = 3.5;
    const light = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), toonMaterial('#555b6e', { emissive: '#222' }));
    light.position.y = 7.6;
    light.name = 'beaconLight';
    o.add(tower, light);
    const c = world.createCollider(RAPIER.ColliderDesc.cylinder(3.5, 0.8).setTranslation(s.x, s.y + 3.5, s.z));
    beacons.set(s.id, c);
    colliders.push(c);
  } else if (s.kind === 'resource') {
    const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), toonMaterial(s.tag === 'mat.crystal' ? '#8be0ff' : s.tag === 'mat.fiber' ? '#c8e86a' : '#c0c4cc', { emissive: '#222' }));
    cr.position.y = 0.9;
    o.add(cr);
  } else if (s.kind === 'poi' || s.kind === 'puzzle') {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 1.2), toonMaterial(s.kind === 'puzzle' ? '#c88bff' : '#a0a6b5'));
    pylon.position.y = 2;
    o.add(pylon);
  }
  return o;
}

/**
 * Standalone outdoor props per kit and the height (m) each kind is scaled to, so kit props match the
 * 1.8 m characters. Modular pieces (ground tiles, paths, cliffs, corridors, walls, monorails, the
 * cave templates) and characters are left out: scattered alone they float, sink or look wrong.
 */
const PROP_RULES: Array<{ match: RegExp; min: number; max: number }> = [
  { match: /\.tree/, min: 5, max: 9 },
  { match: /\.(rock(?!et)|stone)s?_?(large|tall)/, min: 2, max: 3.5 },
  { match: /\.(rock(?!et)|stone)/, min: 0.8, max: 2 },
  { match: /\.meteor/, min: 2, max: 3.5 },
  { match: /\.(stump|log)/, min: 0.5, max: 0.9 },
  { match: /\.(mushroom|flower|plant|grass)/, min: 0.4, max: 1.1 },
  { match: /\.cactus/, min: 2, max: 3.2 },
  { match: /\.statue/, min: 2.4, max: 3 },
  { match: /\.tent/, min: 2.2, max: 2.6 },
  { match: /\.campfire/, min: 0.5, max: 0.7 },
  { match: /\.(machine|turret)/, min: 2, max: 3 },
  { match: /\.satellitedish/, min: 3.5, max: 5 },
  { match: /\.(barrel|container)/, min: 1.2, max: 2.4 },
  { match: /\.rocket/, min: 7, max: 11 },
  { match: /\.rover/, min: 1.8, max: 2.2 },
  { match: /\.(hangar|structure)/, min: 5, max: 7 },
  { match: /\.chimney/, min: 3.5, max: 4.5 },
  { match: /\.bones/, min: 0.6, max: 1 },
];
const SKIP_PROP = /ground|path|river|cliff|crop|bridge|fence|platform|corridor|terrain|monorail|pipe|rail|stairs|wall|floor|template|room|gate|ladder|door|table|chair|bed|balcony|desk|display|computer|craft|astronaut|alien|supports|crater|canoe|lily|pot|hanging|weapon|skip|panel|detail|fall|flat|rocket_|planks/;

/** Target height range for a kit prop id, or null when it shouldn't be scattered on its own. */
export function kitPropRule(id: string): { min: number; max: number } | null {
  const name = id.toLowerCase();
  if (SKIP_PROP.test(name.slice(name.indexOf('.') + 1))) return null;
  return PROP_RULES.find((r) => r.match.test(name)) ?? null;
}

/** Replace some procedural props with real kit models if the asset manifest has the planet's packs. */
async function swapInKitProps(def: PlanetDef, l: PlanetLayout, group: THREE.Group, rng: () => number): Promise<void> {
  if (typeof window === 'undefined') return;
  const { assets } = await import('../core/Assets');
  const ids = [...new Set(def.kits.flatMap((k) => assets.find({ pack: k }).concat(assets.find({ tag: k }))))].filter((id) => kitPropRule(id)).sort();
  if (!ids.length) return;
  for (let i = 0; i < 40; i++) {
    const id = ids[Math.floor(rng() * ids.length)]!;
    const x = (rng() - 0.5) * l.size * 0.8, z = (rng() - 0.5) * l.size * 0.8;
    if (l.slots.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 3)) continue;
    const obj = await assets.instance(id);
    if (obj.name === 'placeholder') return;
    obj.rotation.y = rng() * 6;
    // Scale to a real-world height for its kind (trees 5-9 m, rocks 1-3.5 m...) so props match 1.8 m characters.
    const rule = kitPropRule(id)!;
    const height = rule.min + (rule.max - rule.min) * rng();
    obj.updateMatrixWorld(true);
    const raw = new THREE.Box3().setFromObject(obj);
    const k = height / Math.max(raw.max.y - raw.min.y, 0.01);
    // Long, flat pieces stretch into slabs when scaled by height; leave them out.
    if (Math.max(raw.max.x - raw.min.x, raw.max.z - raw.min.z) * k > Math.max(6, height * 3)) continue;
    obj.scale.multiplyScalar(k);
    obj.name = id;
    if (!settleOnGround(obj, l, x, z)) continue;
    group.add(obj);
  }
}

/**
 * Put a prop's base on the terrain under its footprint: its lowest point at the lowest ground
 * sample, so no corner floats. Returns false when the slope under it is too steep to look right
 * (it would be buried deep on the uphill side), and the caller skips it.
 */
function settleOnGround(obj: THREE.Object3D, l: PlanetLayout, x: number, z: number): boolean {
  obj.position.set(0, 0, 0);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return false;
  const size = box.getSize(new THREE.Vector3());
  const hs: number[] = [];
  for (const [u, v] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]] as const) {
    const px = x + box.min.x + size.x * u, pz = z + box.min.z + size.z * v;
    hs.push(sampleHeight(l, px, pz));
  }
  const lo = Math.min(...hs), hi = Math.max(...hs);
  if (hi - lo > THREE.MathUtils.clamp(size.y * 0.35, 0.2, 3)) return false;
  obj.position.set(x, lo - box.min.y - 0.05, z);
  return true;
}
