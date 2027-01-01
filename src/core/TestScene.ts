import * as THREE from 'three';
import type { GameScene } from './SceneManager';
import type { InputManager } from './Input';
import { addToonLighting, toonMaterial } from './Renderer';

/** Gradient sky sphere used until real Kenney skyboxes are wired in. */
export function makeSkyPlaceholder(top = '#0b1a3a', bottom = '#c98a5a'): THREE.Mesh {
  const geo = new THREE.SphereGeometry(500, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float t = smoothstep(-0.2, 0.6, vP.y); gl_FragColor = vec4(mix(bottom, top, t), 1.0); }',
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'sky';
  m.frustumCulled = false;
  return m;
}

/** Boot test scene: ground plane, sky placeholder, a few toon props, free-fly camera. */
export class TestScene implements GameScene {
  readonly id = 'test';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private yaw = 0;
  private pitch = -0.2;
  private spinner: THREE.Mesh;

  constructor(private input: InputManager) {
    this.scene.add(makeSkyPlaceholder());
    this.scene.fog = new THREE.Fog('#6a5a78', 60, 300);
    addToonLighting(this.scene);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), toonMaterial('#4d7a4a'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.scene.add(ground);

    const rng = mulberry32(7);
    for (let i = 0; i < 40; i++) {
      const h = 1 + rng() * 4;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(h * 0.6, 0), toonMaterial(rng() > 0.5 ? '#8b7d6b' : '#6e6a80'));
      rock.position.set((rng() - 0.5) * 160, h * 0.3, (rng() - 0.5) * 160);
      rock.castShadow = rock.receiveShadow = true;
      this.scene.add(rock);
    }
    this.spinner = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 0), toonMaterial('#4fd1ff', { emissive: '#1a6f99' }));
    this.spinner.position.set(0, 3, -10);
    this.spinner.castShadow = true;
    this.scene.add(this.spinner);

    this.camera.position.set(0, 4, 8);
  }

  update(dt: number): void {
    const f = this.input.consume();
    this.yaw -= f.look.x * 0.0025;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0025, -1.4, 1.4);
    const speed = (f.held.sprint ? 20 : 8) * dt;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    this.camera.position.addScaledVector(fwd, f.move.y * speed).addScaledVector(right, f.move.x * speed);
    if (f.held.jump) this.camera.position.y += speed;
    if (f.held.crouch) this.camera.position.y = Math.max(1, this.camera.position.y - speed);
    this.spinner.rotation.y += dt;
    this.spinner.rotation.x += dt * 0.5;
  }

  frame(): void {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}

/** Small seeded RNG, exported for procedural code. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
