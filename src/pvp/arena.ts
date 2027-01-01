import * as THREE from 'three';
import { toonMaterial } from '../core/Renderer';

export interface ArenaBox {
  /** Centre and half extents. */
  x: number; y: number; z: number; hx: number; hy: number; hz: number;
}

export interface ArenaLayout {
  size: number;
  /** Cover and walls, for physics colliders and bot line of sight. */
  boxes: ArenaBox[];
  /** Six spawn points: red side first (0..2), then blue (3..5). */
  spawns: Array<[number, number, number]>;
}

const KITS = {
  dungeon: { pack: 'kenney-modular-dungeon-kit', floor: 'template-floor', cover: 'template-wall-half', wall: 'template-wall', floorColor: '#4a4550', coverColor: '#6e6a80' },
  station: { pack: 'kenney-space-station-kit', floor: 'floor-panel', cover: 'wall-pillar', wall: 'wall', floorColor: '#3c4656', coverColor: '#7f8ca3' },
} as const;

/** Mirrored arena: symmetric cover so neither side has the better start. */
export function arenaLayout(seed = 1, size = 44): ArenaLayout {
  let s = seed >>> 0;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const half = size / 2;
  const boxes: ArenaBox[] = [
    { x: 0, y: 2, z: -half, hx: half, hy: 2, hz: 0.5 },
    { x: 0, y: 2, z: half, hx: half, hy: 2, hz: 0.5 },
    { x: -half, y: 2, z: 0, hx: 0.5, hy: 2, hz: half },
    { x: half, y: 2, z: 0, hx: 0.5, hy: 2, hz: half },
    { x: 0, y: 1.5, z: 0, hx: 2.5, hy: 1.5, hz: 2.5 },
  ];
  for (let i = 0; i < 7; i++) {
    const x = (r() - 0.5) * (size - 10);
    const z = 4 + r() * (half - 10);
    const hx = 0.8 + r() * 1.8, hz = 0.8 + r() * 1.8, hy = r() < 0.5 ? 0.6 : 1.4;
    boxes.push({ x, y: hy, z, hx, hy, hz }, { x: -x, y: hy, z: -z, hx, hy, hz });
  }
  const spawns: Array<[number, number, number]> = [
    [-6, 0.05, half - 4], [0, 0.05, half - 4], [6, 0.05, half - 4],
    [6, 0.05, -half + 4], [0, 0.05, -half + 4], [-6, 0.05, -half + 4],
  ];
  return { size, boxes, spawns };
}

/**
 * Arena visuals: toon boxes right away, then floor tiles and cover from the Modular Dungeon Kit
 * or the Space Station Kit swapped in when they load. Colliders always use `layout.boxes`.
 */
export function buildArena(layout: ArenaLayout, kit: keyof typeof KITS = 'dungeon'): { root: THREE.Group; ready: Promise<void> } {
  const k = KITS[kit];
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(layout.size, layout.size), toonMaterial(k.floorColor));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  const prims: THREE.Mesh[] = [];
  for (const b of layout.boxes) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2), toonMaterial(k.coverColor));
    m.position.set(b.x, b.y, b.z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    prims.push(m);
  }
  const ready = (async () => {
    if (typeof window === 'undefined') return;
    try {
      const { assets } = await import('../core/Assets');
      const floorId = `${k.pack}.${k.floor}`;
      const coverId = `${k.pack}.${k.cover}`;
      await Promise.all([assets.loadGLTF(floorId), assets.loadGLTF(coverId)]);
      const tile = await assets.instance(floorId);
      const tsize = new THREE.Box3().setFromObject(tile).getSize(new THREE.Vector3());
      const step = Math.max(0.5, Math.max(tsize.x, tsize.z));
      const n = Math.ceil(layout.size / step);
      const tiles = new THREE.Group();
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const t = i === 0 && j === 0 ? tile : tile.clone();
          t.position.set(-layout.size / 2 + (i + 0.5) * step, 0.001, -layout.size / 2 + (j + 0.5) * step);
          tiles.add(t);
        }
      root.add(tiles);
      floor.visible = false;
      const cover = await assets.instance(coverId);
      const csize = new THREE.Box3().setFromObject(cover).getSize(new THREE.Vector3());
      // Walls (first 4 boxes) stay as primitives; cover gets the kit piece stretched to the box.
      layout.boxes.forEach((b, i) => {
        if (i < 4 || csize.x < 0.01) return;
        const c = cover.clone();
        c.scale.set((b.hx * 2) / csize.x, (b.hy * 2) / Math.max(0.01, csize.y), (b.hz * 2) / Math.max(0.01, csize.z));
        c.position.set(b.x, b.y - b.hy, b.z);
        root.add(c);
        prims[i].visible = false;
      });
    } catch {
      /* keep primitives */
    }
  })();
  return { root, ready };
}
