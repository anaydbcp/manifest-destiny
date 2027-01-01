import { missing } from './shim';
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';
import { assets } from '../../core/Assets';
import { enemies } from '../../enemies';
import { initPhysics, createWorld } from '../../player';
import { AREA_LIST, buildArea, type AreaId } from '../areas';
import { buildCatalog } from '../catalog';

/**
 * Headless visual audit: builds every sandbox area in Node (real models, no GPU) and reports
 * what a screenshot pass would catch by eye: placeholder boxes where a model failed to load,
 * textures that never arrived, the height of every model next to its siblings (Kenney vs
 * Quaternius scale), material kinds per area (toon vs standard shading), things floating above
 * or buried under the ground, and coplanar ground planes (z-fighting).
 *   npx vite build --ssr src/sandbox/audit/entry.ts --outDir node_modules/.cache/sandbox-audit && node node_modules/.cache/sandbox-audit/entry.js
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Item { float?: boolean; name: string; kind: string; height: number; width: number; depth: number; minY: number; ground: number; x: number; z: number }
interface AreaReport {
  area: AreaId;
  meshes: number;
  triangles: number;
  placeholders: string[];
  materials: Record<string, number>;
  missingTextures: string[];
  items: Item[];
  floating: string[];
  buried: string[];
  zFight: string[];
  errors: string[];
}

function meshCount(scene: THREE.Object3D): number {
  let n = 0;
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
}

async function settle(scene: THREE.Object3D): Promise<void> {
  let last = -1;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const n = meshCount(scene);
    if (n === last && i > 4) return;
    last = n;
  }
}

function boxOf(o: THREE.Object3D): THREE.Box3 {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || (c as unknown as THREE.Sprite).isSprite || c.userData.sandboxLabel || !c.visible) return;
    m.geometry.computeBoundingBox();
    const gb = m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld);
    b.union(gb);
  });
  return b;
}

function visibleChain(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** The object's own name, else the nearest named ancestor's, else the first named descendant's. */
function nameOf(o: THREE.Object3D, fallback: string): string {
  if (o.name) return o.name;
  for (let p = o.parent; p; p = p.parent) if (p.name && p.type !== 'Scene') return `${p.name}/${fallback}`;
  let child = '';
  o.traverse((c) => { if (!child && c.name) child = c.name; });
  return child ? `${fallback}(${child})` : fallback;
}

async function auditArea(id: AreaId): Promise<AreaReport> {
  const scene = new THREE.Scene();
  const world = createWorld();
  enemies.clear();
  enemies.attach(scene);
  const rep: AreaReport = { area: id, meshes: 0, triangles: 0, placeholders: [], materials: {}, missingTextures: [], items: [], floating: [], buried: [], zFight: [], errors: [] };
  const errs: string[] = [];
  const origWarn = console.warn;
  console.warn = (...a: unknown[]) => { errs.push(a.map(String).join(' ').slice(0, 200)); };
  let area;
  try {
    area = await buildArea(id, { scene, world, seed: 42, catalog: buildCatalog() });
    await settle(scene);
    area.frame?.(0.016, area.spawn);
    enemies.frame(1, 0.016);
  } catch (err) {
    rep.errors.push(String((err as Error).stack ?? err).slice(0, 400));
    console.warn = origWarn;
    return rep;
  }
  console.warn = origWarn;
  rep.errors.push(...[...new Set(errs)].slice(0, 20));

  const planes: Array<{ y: number; name: string; size: number; box: THREE.Box3 }> = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !visibleChain(m)) return;
    rep.meshes++;
    const g = m.geometry;
    rep.triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
    if (m.name === 'placeholder') {
      let p: THREE.Object3D | null = m;
      let label = 'placeholder';
      while (p) { if (p.name && p.name !== 'placeholder') { label = p.name; break; } p = p.parent; }
      rep.placeholders.push(label);
    }
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      rep.materials[mat.type] = (rep.materials[mat.type] ?? 0) + 1;
      const map = (mat as THREE.MeshStandardMaterial).map;
      if (map && !map.image) rep.missingTextures.push(`${m.name || m.parent?.name || '?'} (${mat.name || mat.type})`);
    }
    if (g instanceof THREE.PlaneGeometry && Math.abs(m.rotation.x + Math.PI / 2) < 1e-3) {
      const wp = new THREE.Vector3();
      m.getWorldPosition(wp);
      planes.push({ y: wp.y, name: nameOf(m, 'plane'), size: g.parameters.width, box: boxOf(m).expandByScalar(0.01) });
    }
  });
  for (let i = 0; i < planes.length; i++) for (let j = i + 1; j < planes.length; j++) {
    if (Math.abs(planes[i]!.y - planes[j]!.y) < 0.005 && planes[i]!.box.intersectsBox(planes[j]!.box)) rep.zFight.push(`${planes[i]!.name} (${planes[i]!.size} m) and ${planes[j]!.name} (${planes[j]!.size} m) at y=${planes[i]!.y.toFixed(3)}`);
  }

  // Items: enemies, rigs and other top-level props (and children of big groups).
  const seen = new Set<THREE.Object3D>();
  for (const e of enemies.all()) {
    const b = boxOf(e.object);
    if (b.isEmpty()) continue;
    seen.add(e.object);
    const c = b.getCenter(new THREE.Vector3());
    rep.items.push({ name: e.def.id, kind: 'enemy', height: b.max.y - b.min.y, width: b.max.x - b.min.x, depth: b.max.z - b.min.z, minY: b.min.y, ground: area.heightAt(c.x, c.z), x: c.x, z: c.z });
  }
  const consider = (o: THREE.Object3D, depth: number) => {
    if (seen.has(o) || o === enemies.root || (o as THREE.Light).isLight || (o as unknown as THREE.Sprite).isSprite || o.name === 'sky') return;
    const b = boxOf(o);
    if (b.isEmpty()) return;
    const size = b.getSize(new THREE.Vector3());
    if (Math.max(size.x, size.z) > 60 && depth < 3) {
      for (const c of o.children) consider(c, depth + 1);
      return;
    }
    const c = b.getCenter(new THREE.Vector3());
    rep.items.push({ float: !!o.userData.sandboxFloat, name: nameOf(o, o.type), kind: 'prop', height: size.y, width: size.x, depth: size.z, minY: b.min.y, ground: area.heightAt(c.x, c.z), x: c.x, z: c.z });
  };
  for (const o of scene.children) consider(o, 0);
  for (const it of rep.items) {
    if (it.ground < -1e8) continue;
    const gap = it.minY - it.ground;
    const tag = `${it.name} at (${it.x.toFixed(0)}, ${it.z.toFixed(0)}) gap ${gap.toFixed(2)} m`;
    if (gap > 0.6 && !it.float) rep.floating.push(tag);
    if (it.minY + it.height < it.ground - 0.05) rep.buried.push(tag);
  }
  area.dispose();
  enemies.clear();
  world.free();
  return rep;
}

async function main(): Promise<void> {
  await assets.loadManifest('/assets/manifest.json');
  await initPhysics();
  const only = process.argv[2]?.split(',') as AreaId[] | undefined;
  const reports: AreaReport[] = [];
  for (const a of AREA_LIST) {
    if (only && !only.includes(a.id)) continue;
    const t = Date.now();
    const r = await auditArea(a.id);
    reports.push(r);
    console.log(`\n=== ${a.id} (${((Date.now() - t) / 1000).toFixed(1)} s) · ${r.meshes} meshes · ${(r.triangles / 1000).toFixed(0)}k tris`);
    console.log(`materials: ${Object.entries(r.materials).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    if (r.errors.length) console.log(`errors/warnings (${r.errors.length}):\n  ${r.errors.join('\n  ')}`);
    if (r.placeholders.length) console.log(`placeholder boxes (${r.placeholders.length}): ${[...new Set(r.placeholders)].join(', ')}`);
    if (r.missingTextures.length) console.log(`missing textures (${r.missingTextures.length}): ${[...new Set(r.missingTextures)].slice(0, 15).join(', ')}`);
    if (r.zFight.length) console.log(`z-fighting planes: ${r.zFight.join('; ')}`);
    if (r.floating.length) console.log(`floating (${r.floating.length}): ${r.floating.slice(0, 12).join('; ')}`);
    if (r.buried.length) console.log(`buried (${r.buried.length}): ${r.buried.slice(0, 12).join('; ')}`);
    const enemyItems = r.items.filter((i) => i.kind === 'enemy');
    const props = r.items.filter((i) => i.kind === 'prop' && i.height < 80);
    if (process.env.SANDBOX_PROPS) console.log(`props (${props.length}): ${props.slice(0, 80).map((i) => `${i.name} ${i.height.toFixed(2)}x${Math.max(i.width, i.depth).toFixed(1)}`).join(', ')}`);
    if (enemyItems.length) console.log(`enemy heights: ${enemyItems.map((i) => `${i.name} ${i.height.toFixed(2)}`).join(', ')}`);
  }
  console.log(`\nmissing files: ${[...new Set(missing)].slice(0, 30).join(', ') || 'none'}`);
  writeFileSync(process.env.SANDBOX_AUDIT_OUT ?? 'sandbox-audit.json', JSON.stringify(reports, null, 1));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
