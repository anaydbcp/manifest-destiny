import * as THREE from 'three';
import { assets } from '../core/Assets';
import { toonMaterial } from '../core/Renderer';
import { defs } from '../data';
import type { GunFamily } from '../data/types';
import type { GunBuild } from './Inventory';

const RARITY: Record<string, string> = { common: '#a0a6b5', uncommon: '#5ef08a', rare: '#4fd1ff', epic: '#c88bff', legendary: '#ffb347' };

const LEN: Record<GunFamily, number> = { pistol: 0.35, smg: 0.5, rifle: 0.75, shotgun: 0.7, sniper: 1, launcher: 0.8, beam: 0.6 };

/** Sci-Fi Modular Guns models per family (manifest ids under quaternius-sci-fi-modular-guns.guns.). */
const MODELS: Record<GunFamily, string[]> = {
  pistol: ['pistol_1', 'pistol_2', 'pistol_3'],
  smg: ['smg_1', 'smg_2'],
  rifle: ['ar_1', 'ar_2', 'ar_3', 'ar_4', 'ar_6'],
  shotgun: ['ar_5'],
  sniper: ['sniper_1', 'sniper_2', 'sniper_3'],
  launcher: ['grenade_1', 'grenade_2', 'grenade_3'],
  beam: ['crossbow_1', 'crossbow_2'],
};

/** Manifest id of the full gun model for a gun def (stable per def id). */
export function gunModelId(gunId: string): string {
  const family = defs.get('gun', gunId).family;
  const pool = MODELS[family];
  let h = 0;
  for (const c of gunId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `quaternius-sci-fi-modular-guns.guns.${pool[h % pool.length]}`;
}

/**
 * Gun view model. Faces -Z, about the real length for its family. Starts as simple shapes built
 * from the parts and swaps in the Sci-Fi Modular Guns model when it loads; the element core keeps
 * glowing on top of it.
 */
export function buildGunModel(b: GunBuild): THREE.Group {
  const g = new THREE.Group();
  const gun = defs.get('gun', b.gun);
  const len = LEN[gun.family];
  const stand = new THREE.Group();
  stand.name = 'gun:placeholder';
  g.add(stand);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, len), toonMaterial('#555b6e'));
  stand.add(body);
  const add = (slot: string, geo: THREE.BufferGeometry, pos: [number, number, number], parent: THREE.Object3D = stand) => {
    const id = b.parts[slot as keyof GunBuild['parts']];
    if (!id) return;
    const part = defs.get('gunPart', id);
    const m = new THREE.Mesh(geo, toonMaterial(RARITY[part.rarity]!, part.slot === 'core' ? { emissive: part.element === 'shock' ? '#aaaa00' : part.element === 'cryo' ? '#0088aa' : '#660099' } : {}));
    m.position.set(...pos);
    m.name = `part:${slot}`;
    parent.add(m);
  };
  add('barrel', new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8).rotateX(Math.PI / 2), [0, 0.02, -len / 2 - 0.17]);
  add('stock', new THREE.BoxGeometry(0.08, 0.12, 0.25), [0, -0.02, len / 2 + 0.12]);
  add('scope', new THREE.CylinderGeometry(0.035, 0.035, 0.2, 8).rotateX(Math.PI / 2), [0, 0.11, -0.05]);
  add('magazine', new THREE.BoxGeometry(0.06, 0.18, 0.08), [0, -0.14, -0.05]);
  add('core', new THREE.SphereGeometry(0.05, 8, 6), [0.07, 0, 0.05], g);
  void swapInModel(g, stand, gunModelId(b.gun), len + 0.3);
  return g;
}

async function swapInModel(g: THREE.Group, stand: THREE.Object3D, id: string, length: number): Promise<void> {
  if (!assets.has(id)) return;
  const obj = await assets.instance(id);
  if (obj.name === 'placeholder') return;
  // The pack's guns lie along +X, muzzle at +X: turn them to face -Z and fit the family length.
  const holder = new THREE.Group();
  holder.name = 'gun:model';
  obj.rotation.y = Math.PI / 2;
  holder.add(obj);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const k = length / Math.max(size.z, 0.01);
  holder.scale.setScalar(k);
  const c = box.getCenter(new THREE.Vector3()).multiplyScalar(k);
  holder.position.set(-c.x, -c.y, -c.z);
  g.remove(stand);
  g.add(holder);
}
