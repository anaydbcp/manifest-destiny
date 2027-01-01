import * as THREE from 'three';
import { toonMaterial } from '../core/Renderer';
import { defs } from '../data';
import type { GunBuild } from './Inventory';

const RARITY: Record<string, string> = { common: '#a0a6b5', uncommon: '#5ef08a', rare: '#4fd1ff', epic: '#c88bff', legendary: '#ffb347' };

/** Gun view model from parts (placeholder shapes until Sci-Fi Modular Guns parts are in the manifest). Faces -Z. */
export function buildGunModel(b: GunBuild): THREE.Group {
  const g = new THREE.Group();
  const gun = defs.get('gun', b.gun);
  const len = { pistol: 0.35, smg: 0.5, rifle: 0.75, shotgun: 0.7, sniper: 1, launcher: 0.8, beam: 0.6 }[gun.family];
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, len), toonMaterial('#555b6e'));
  g.add(body);
  const add = (slot: string, geo: THREE.BufferGeometry, pos: [number, number, number]) => {
    const id = b.parts[slot as keyof GunBuild['parts']];
    if (!id) return;
    const part = defs.get('gunPart', id);
    const m = new THREE.Mesh(geo, toonMaterial(RARITY[part.rarity]!, part.slot === 'core' ? { emissive: part.element === 'shock' ? '#aaaa00' : part.element === 'cryo' ? '#0088aa' : '#660099' } : {}));
    m.position.set(...pos);
    m.name = `part:${slot}`;
    g.add(m);
  };
  add('barrel', new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8).rotateX(Math.PI / 2), [0, 0.02, -len / 2 - 0.17]);
  add('stock', new THREE.BoxGeometry(0.08, 0.12, 0.25), [0, -0.02, len / 2 + 0.12]);
  add('scope', new THREE.CylinderGeometry(0.035, 0.035, 0.2, 8).rotateX(Math.PI / 2), [0, 0.11, -0.05]);
  add('magazine', new THREE.BoxGeometry(0.06, 0.18, 0.08), [0, -0.14, -0.05]);
  add('core', new THREE.SphereGeometry(0.05, 8, 6), [0.07, 0, 0.05]);
  return g;
}
