import * as THREE from 'three';
import { bus } from '../core/EventBus';
import type { AmbientSystem } from './AmbientSystem';
import type { HazardZone } from './events';
import type { Particles } from './profiles';
import './events';

interface LightBase { light: THREE.Light; intensity: number; color: THREE.Color }

/**
 * Visuals for `AmbientSystem` on every machine: sun and sky follow the time of day, fog thickens
 * with weather, rain / dust / ember particles follow the camera, hazard zones glow on the ground,
 * meteors streak down and leave craters, and a beacon marks the supply drop.
 */
export class AmbientFx {
  readonly root = new THREE.Group();
  private lights: LightBase[] = [];
  private bg: THREE.Color | null = null;
  private fogBase: { near: number; far: number; color: THREE.Color } | null = null;
  private particles: THREE.Points | null = null;
  private kind: Particles = null;
  private zoneMeshes: THREE.Mesh[] = [];
  private meteors: Array<{ m: THREE.Mesh; to: THREE.Vector3; t: number }> = [];
  private craters: Array<{ m: THREE.Mesh; t: number }> = [];
  private beacon: THREE.Mesh | null = null;
  private fogMul = 1;
  private offs: Array<() => void> = [];

  constructor(private scene: THREE.Scene, private camera: THREE.Camera, private ambient: AmbientSystem) {
    this.root.name = 'ambient-fx';
    scene.add(this.root);
    this.capture();
    this.offs.push(
      bus.on('ambient:weather', ({ kind, zones }) => {
        const w = ambient.profile.weather.find((x) => x.kind === kind);
        this.fogMul = w?.fog ?? 1;
        this.setParticles(w?.particles ?? null);
        this.setZones(zones);
      }),
      bus.on('ambient:meteorImpact', ({ at, radius }) => this.meteor(new THREE.Vector3(at.x, at.y, at.z), radius)),
      bus.on('ambient:worldEvent', ({ kind, phase, at }) => {
        if (kind !== 'supplyDrop') return;
        this.beacon?.removeFromParent();
        this.beacon = null;
        if (phase === 'start') {
          this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 30, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd34f', transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
          this.beacon.position.set(at.x, 15, at.z);
          const crate = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 1.6), new THREE.MeshBasicMaterial({ color: '#c9a14a' }));
          crate.position.y = -14.4;
          this.beacon.add(crate);
          this.root.add(this.beacon);
        }
      }),
    );
  }

  /** Remember the scene's lights, background and fog as the noon look. Call again if the scene rebuilds its lights. */
  capture(): void {
    this.lights = [];
    this.scene.traverse((o) => {
      const l = o as THREE.Light;
      if ((l as THREE.DirectionalLight).isDirectionalLight || (l as THREE.HemisphereLight).isHemisphereLight || (l as THREE.AmbientLight).isAmbientLight) {
        this.lights.push({ light: l, intensity: l.intensity, color: l.color.clone() });
      }
    });
    this.bg = this.scene.background instanceof THREE.Color ? this.scene.background.clone() : null;
    const f = this.scene.fog;
    this.fogBase = f instanceof THREE.Fog ? { near: f.near, far: f.far, color: f.color.clone() } : null;
  }

  private setParticles(kind: Particles): void {
    if (kind === this.kind) return;
    this.kind = kind;
    this.particles?.removeFromParent();
    this.particles?.geometry.dispose();
    this.particles = null;
    if (!kind) return;
    const n = kind === 'rain' ? 2500 : 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 60; pos[i * 3 + 1] = Math.random() * 30; pos[i * 3 + 2] = (Math.random() - 0.5) * 60; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const color = kind === 'rain' ? '#a8c8ff' : kind === 'dust' ? '#b89a72' : '#ff8a3a';
    this.particles = new THREE.Points(g, new THREE.PointsMaterial({ color, size: kind === 'rain' ? 0.08 : 0.18, transparent: true, opacity: 0.7, depthWrite: false }));
    this.particles.frustumCulled = false;
    this.root.add(this.particles);
  }

  private setZones(zones: HazardZone[]): void {
    for (const m of this.zoneMeshes) { m.removeFromParent(); m.geometry.dispose(); }
    this.zoneMeshes = zones.map((z) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(z.radius, 32), new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: 0.35, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(z.x, 0.08, z.z);
      this.root.add(m);
      return m;
    });
  }

  private meteor(at: THREE.Vector3, radius: number): void {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 0), new THREE.MeshBasicMaterial({ color: '#ffb35a' }));
    m.position.copy(at).add(new THREE.Vector3(30, 80, -20));
    this.root.add(m);
    this.meteors.push({ m, to: at.clone(), t: 0 });
    void radius;
  }

  frame(dt: number): void {
    // Time of day: 0 midnight, 0.5 noon. Sun height from a cosine.
    const t = this.ambient.t;
    const sun = Math.max(0, Math.cos((t - 0.5) * Math.PI * 2));
    const k = 0.12 + 0.88 * sun;
    const night = new THREE.Color(this.ambient.profile.night);
    const dusk = new THREE.Color('#ff9a5a');
    const duskAmt = Math.max(0, 1 - Math.abs(sun - 0.25) * 6) * 0.5;
    for (const b of this.lights) {
      b.light.intensity = b.intensity * k;
      b.light.color.copy(b.color).lerp(night, (1 - sun) * 0.6).lerp(dusk, duskAmt);
    }
    const sky = (base: THREE.Color) => base.clone().multiplyScalar(0.15 + 0.85 * sun).lerp(night, (1 - sun) * 0.5);
    if (this.bg && this.scene.background instanceof THREE.Color) this.scene.background.copy(sky(this.bg));
    if (this.fogBase && this.scene.fog instanceof THREE.Fog) {
      const f = this.scene.fog;
      f.color.copy(sky(this.fogBase.color));
      const target = this.fogBase.far * this.fogMul;
      f.far += (target - f.far) * Math.min(1, dt * 0.8);
      f.near = Math.min(this.fogBase.near, f.far * 0.3);
    }
    // Particles follow the camera.
    if (this.particles) {
      const a = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const fall = this.kind === 'rain' ? 22 : this.kind === 'dust' ? 1.5 : -2;
      const drift = this.kind === 'dust' ? 6 : 0;
      for (let i = 0; i < a.count; i++) {
        let y = a.getY(i) - fall * dt;
        let x = a.getX(i) + drift * dt;
        if (y < 0) y += 30;
        if (y > 30) y -= 30;
        if (x > 30) x -= 60;
        a.setXYZ(i, x, y, a.getZ(i));
      }
      a.needsUpdate = true;
      this.particles.position.set(this.camera.position.x, this.camera.position.y - 12, this.camera.position.z);
    }
    for (const z of this.zoneMeshes) (z.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.12 * Math.sin(performance.now() / 300);
    this.meteors = this.meteors.filter((x) => {
      x.t += dt / 0.9;
      x.m.position.lerpVectors(x.to.clone().add(new THREE.Vector3(30, 80, -20)), x.to, Math.min(1, x.t));
      if (x.t < 1) return true;
      x.m.removeFromParent();
      const c = new THREE.Mesh(new THREE.CircleGeometry(3, 16), new THREE.MeshBasicMaterial({ color: '#ff7a2a', transparent: true, opacity: 0.9 }));
      c.rotation.x = -Math.PI / 2;
      c.position.set(x.to.x, 0.1, x.to.z);
      this.root.add(c);
      this.craters.push({ m: c, t: 0 });
      return false;
    });
    this.craters = this.craters.filter((c) => {
      c.t += dt;
      (c.m.material as THREE.MeshBasicMaterial).color.lerp(new THREE.Color('#3a3026'), dt * 0.5);
      if (c.t > 60) { c.m.removeFromParent(); return false; }
      return true;
    });
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
    for (const b of this.lights) { b.light.intensity = b.intensity; b.light.color.copy(b.color); }
    this.root.removeFromParent();
  }
}
