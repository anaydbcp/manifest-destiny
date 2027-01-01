import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { toonGradient } from './Renderer';

/** One entry in public/assets/manifest.json (written by the W1 asset-import card). */
export interface AssetEntry {
  /** Path relative to public/, e.g. "assets/characters/soldier.glb". */
  path: string;
  type?: 'model' | 'texture' | 'audio' | 'skybox' | string;
  pack?: string;
  license?: string;
  tags?: string[];
}

/** manifest.json may be `{ "assets": { id: entry } }`, `{ id: entry }`, or `[{ id, ...entry }]`. */
export type AssetManifest = Record<string, AssetEntry>;

function normalizeManifest(raw: unknown): AssetManifest {
  const out: AssetManifest = {};
  const src = raw && typeof raw === 'object' && 'assets' in raw ? (raw as { assets: unknown }).assets : raw;
  if (Array.isArray(src)) {
    for (const e of src as Array<AssetEntry & { id: string }>) if (e?.id && e.path) out[e.id] = e;
  } else if (src && typeof src === 'object') {
    for (const [id, e] of Object.entries(src as Record<string, AssetEntry | string>)) {
      if (typeof e === 'string') out[id] = { path: e };
      else if (e?.path) out[id] = e;
    }
  }
  return out;
}

/** Loads the asset manifest and caches GLTFs/textures by id. Missing assets fall back to placeholders. */
export class AssetLoader {
  manifest: AssetManifest = {};
  private gltf = new GLTFLoader();
  private tex = new THREE.TextureLoader();
  private gltfCache = new Map<string, Promise<GLTF>>();
  private texCache = new Map<string, Promise<THREE.Texture>>();
  readonly base = import.meta.env.BASE_URL;
  /**
   * Swap loaded models' PBR materials for banded toon ones, so GLB models shade like the
   * `toonMaterial()` geometry built in code. Set before the first load to turn off.
   */
  toonModels = true;

  async loadManifest(url = `${this.base}assets/manifest.json`): Promise<AssetManifest> {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      this.manifest = normalizeManifest(await res.json());
    } catch (err) {
      console.warn('[AssetLoader] no asset manifest yet; using placeholders', err);
      this.manifest = {};
    }
    return this.manifest;
  }

  has(id: string): boolean {
    return id in this.manifest;
  }

  /** Ids whose tags or pack match. */
  find(filter: { tag?: string; pack?: string; type?: string }): string[] {
    return Object.entries(this.manifest)
      .filter(([, e]) => (!filter.tag || e.tags?.includes(filter.tag)) && (!filter.pack || e.pack === filter.pack) && (!filter.type || e.type === filter.type))
      .map(([id]) => id);
  }

  url(idOrPath: string): string {
    const p = this.manifest[idOrPath]?.path ?? idOrPath;
    return /^(https?:|\/)/.test(p) ? p : `${this.base}${p}`;
  }

  loadGLTF(idOrPath: string): Promise<GLTF> {
    const url = this.url(idOrPath);
    let p = this.gltfCache.get(url);
    if (!p) {
      p = this.gltf.loadAsync(url).then((g) => {
        if (this.toonModels) toonify(g.scene);
        return g;
      });
      this.gltfCache.set(url, p);
    }
    return p;
  }

  /** Cloned scene graph (skinned meshes handled), or a magenta box placeholder if it fails. */
  async instance(idOrPath: string): Promise<THREE.Object3D> {
    try {
      const g = await this.loadGLTF(idOrPath);
      const obj = cloneSkinned(g.scene);
      obj.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      return obj;
    } catch (err) {
      console.warn(`[AssetLoader] failed to load "${idOrPath}", using placeholder`, err);
      return placeholder();
    }
  }

  loadTexture(idOrPath: string): Promise<THREE.Texture> {
    const url = this.url(idOrPath);
    let p = this.texCache.get(url);
    if (!p) {
      p = this.tex.loadAsync(url).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      });
      this.texCache.set(url, p);
    }
    return p;
  }
}

type PbrLike = THREE.Material & {
  color?: THREE.Color;
  map?: THREE.Texture | null;
  emissive?: THREE.Color;
  emissiveMap?: THREE.Texture | null;
  emissiveIntensity?: number;
  normalMap?: THREE.Texture | null;
  alphaMap?: THREE.Texture | null;
  aoMap?: THREE.Texture | null;
  metalness?: number;
};

/** One toon material per source material, so shared materials stay shared. */
export function toToonMaterial(src: THREE.Material): THREE.Material {
  if (!(src instanceof THREE.MeshStandardMaterial) && !(src as THREE.MeshPhongMaterial).isMeshPhongMaterial && !(src as THREE.MeshLambertMaterial).isMeshLambertMaterial) return src;
  const m = src as PbrLike;
  const color = m.color ? m.color.clone() : new THREE.Color('#ffffff');
  // Fully metallic PBR colours render much darker than their base colour; keep them a bit dim.
  if ((m.metalness ?? 0) > 0.5) color.multiplyScalar(0.85);
  const out = new THREE.MeshToonMaterial({
    name: src.name,
    color,
    map: m.map ?? null,
    emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0),
    emissiveMap: m.emissiveMap ?? null,
    emissiveIntensity: m.emissiveIntensity ?? 1,
    normalMap: m.normalMap ?? null,
    alphaMap: m.alphaMap ?? null,
    aoMap: m.aoMap ?? null,
    gradientMap: toonGradient,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
    side: src.side,
    vertexColors: src.vertexColors,
    depthWrite: src.depthWrite,
  });
  out.userData = { ...src.userData };
  return out;
}

/** Replace every mesh's PBR material under `root` with its toon twin. */
export function toonify(root: THREE.Object3D): void {
  const seen = new Map<THREE.Material, THREE.Material>();
  const swap = (mat: THREE.Material): THREE.Material => {
    let t = seen.get(mat);
    if (!t) {
      t = toToonMaterial(mat);
      seen.set(mat, t);
      if (t !== mat) mat.dispose();
    }
    return t;
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

export function placeholder(color: THREE.ColorRepresentation = '#ff00ff'): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color, wireframe: true }));
  m.name = 'placeholder';
  return m;
}

export const assets = new AssetLoader();
