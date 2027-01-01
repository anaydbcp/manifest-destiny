import * as THREE from 'three';
import { toonMaterial } from '../core/Renderer';

/** Low-poly placeholder ship (used until a Kenney Space Kit ship is in the manifest). Faces -Z. */
export function buildShipModel(): { root: THREE.Group; flame: THREE.Mesh } {
  const root = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.ConeGeometry(1.6, 8, 6), toonMaterial('#c9ced8'));
  hull.rotation.x = -Math.PI / 2;
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), toonMaterial('#4fd1ff', { emissive: '#0e4a66' }));
  cockpit.position.set(0, 0.8, -0.8);
  cockpit.scale.set(0.9, 0.6, 1.4);
  const wingGeo = new THREE.BoxGeometry(7, 0.25, 2.2);
  const wings = new THREE.Mesh(wingGeo, toonMaterial('#8a93a6'));
  wings.position.set(0, -0.2, 1.6);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.8, 1.6), toonMaterial('#e0a040'));
  fin.position.set(0, 1, 2.8);
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.5, 8), toonMaterial('#555b6e'));
  turret.position.set(0, 1.05, 0.6);
  const rear = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 0.5, 8), toonMaterial('#555b6e'));
  rear.rotation.x = Math.PI / 2;
  rear.position.set(0, 0, 4.1);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3, 8), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.85 }));
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, 0, 5.3);
  const flameRoot = new THREE.Group();
  flameRoot.add(flame);
  for (const m of [hull, cockpit, wings, fin, turret, rear]) m.castShadow = true;
  root.add(hull, cockpit, wings, fin, turret, rear, flameRoot);
  return { root, flame: flameRoot as unknown as THREE.Mesh };
}

/** Seeded asteroid field: returns meshes (instanced) and obstacle spheres. */
export function buildAsteroidField(seed: number, count: number, radius: number, rng: () => number): { mesh: THREE.InstancedMesh; spheres: Array<{ pos: THREE.Vector3; radius: number }> } {
  void seed;
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mesh = new THREE.InstancedMesh(geo, toonMaterial('#7d7466'), count);
  const spheres: Array<{ pos: THREE.Vector3; radius: number }> = [];
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const r = 2 + Math.pow(rng(), 3) * 16;
    const p = new THREE.Vector3((rng() - 0.5) * 2, (rng() - 0.5) * 0.6, (rng() - 0.5) * 2).multiplyScalar(radius);
    if (p.length() < 30) p.setLength(30 + rng() * 20);
    m.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 6, rng() * 6, rng() * 6)), new THREE.Vector3(r, r * (0.7 + rng() * 0.5), r));
    mesh.setMatrixAt(i, m);
    spheres.push({ pos: p, radius: r * 0.9 });
  }
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, spheres };
}

/** Starfield used until a Kenney space skybox is wired in. */
export function buildStarfield(count = 2500, radius = 1800): THREE.Points {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(radius);
    pos.set([v.x, v.y, v.z], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false }));
  p.frustumCulled = false;
  return p;
}
