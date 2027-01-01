import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { enemies } from '../enemies';
import './events';

const PURPLE = new THREE.Color('#9b3dff');
const SPOT = new THREE.Color('#d36bff');

/**
 * Goon visuals and sound on every machine: purple recolor with glowing spots, spore particles and
 * a portal ring during the warning, a low horn (placeholder synth until W12 audio), a minimap ping,
 * camera shake and popper bursts. Add `root` to the scene, call `frame(dt)` after the camera moves.
 */
export class GoonFx {
  readonly root = new THREE.Group();
  private spores: THREE.Points | null = null;
  private sporeLeft = 0;
  private portal: THREE.Mesh | null = null;
  private shakeLeft = 0;
  private shakeTotal = 1;
  private shakeAmp = 0;
  private tintTimer = 0;
  private bursts: Array<{ m: THREE.Mesh; t: number }> = [];
  private audio: AudioContext | null = null;
  private offs: Array<() => void> = [];

  constructor(private camera: THREE.Camera | null = null) {
    this.root.name = 'goon-fx';
    this.offs.push(
      bus.on('goons:warning', (w) => this.warn(new THREE.Vector3(w.at.x, w.at.y, w.at.z), w.seconds, w.big)),
      bus.on('goons:cameraShake', ({ intensity, seconds }) => this.shake(intensity, seconds)),
      bus.on('goons:waveStarted', () => this.clearWarning()),
      bus.on('goons:popperBurst', (b) => this.burst(new THREE.Vector3(b.at.x, b.at.y, b.at.z), b.radius)),
      bus.on('goons:attackEnded', () => this.clearWarning()),
    );
  }

  shake(intensity: number, seconds: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, intensity);
    this.shakeLeft = Math.max(this.shakeLeft, seconds);
    this.shakeTotal = Math.max(this.shakeLeft, 0.01);
  }

  private warn(at: THREE.Vector3, seconds: number, big: boolean): void {
    this.clearWarning();
    // Spores drifting up around the crew.
    const n = big ? 700 : 400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 3 + Math.random() * 26;
      pos[i * 3] = at.x + Math.sin(a) * r;
      pos[i * 3 + 1] = at.y + Math.random() * 6;
      pos[i * 3 + 2] = at.z + Math.cos(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.spores = new THREE.Points(g, new THREE.PointsMaterial({ color: SPOT, size: 0.18, transparent: true, opacity: 0.85, depthWrite: false }));
    this.root.add(this.spores);
    this.sporeLeft = seconds + 6;
    // Portal ring the goons pour out of.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(big ? 20 : 18, 0.35, 8, 64), new THREE.MeshBasicMaterial({ color: PURPLE, transparent: true, opacity: 0.6 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(at.x, at.y + 0.2, at.z);
    this.portal = ring;
    this.root.add(ring);
    bus.emit('ui:ping', { id: 'goon-warning', point: [at.x, at.y + 1, at.z], label: big ? 'GOON MOTHER' : 'GOONS', color: '#b04dff', ttl: seconds + 2 });
    bus.emit('ui:toast', { text: big ? 'The ground splits. Something big is coming.' : 'Spores in the air. Goons incoming!', kind: 'warn' });
    this.horn(big);
    this.shake(big ? 0.8 : 0.5, seconds);
  }

  private clearWarning(): void {
    if (this.portal) { this.portal.removeFromParent(); this.portal.geometry.dispose(); this.portal = null; }
  }

  /** Placeholder low horn (slot for the W12 audio card). */
  private horn(big: boolean): void {
    try {
      this.audio ??= new AudioContext();
      const ctx = this.audio;
      const o = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'sawtooth';
      o2.type = 'sine';
      o.frequency.value = big ? 55 : 70;
      o2.frequency.value = big ? 82.5 : 105;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.4);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 2.6);
      o.connect(gain); o2.connect(gain); gain.connect(ctx.destination);
      o.start(); o2.start();
      o.stop(ctx.currentTime + 2.7); o2.stop(ctx.currentTime + 2.7);
    } catch {
      // Audio is optional (no user gesture yet, or no WebAudio).
    }
  }

  private burst(at: THREE.Vector3, radius: number): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: SPOT, transparent: true, opacity: 0.7 }));
    m.position.copy(at).add(new THREE.Vector3(0, 0.6, 0));
    m.userData.radius = radius;
    this.root.add(m);
    this.bursts.push({ m, t: 0 });
  }

  /** Purple recolor with emissive spots for every goon, once its model has loaded. */
  private tintGoons(): void {
    for (const e of enemies.all()) {
      if (String(e.def.faction) !== 'goon') continue;
      e.object.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.goonTinted) return;
        mesh.userData.goonTinted = true;
        const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((src) => {
          const m = src.clone() as THREE.MeshStandardMaterial & { color?: THREE.Color; emissive?: THREE.Color; emissiveIntensity?: number };
          if (m.color) m.color.lerp(PURPLE, 0.65);
          if (m.emissive) { m.emissive.copy(SPOT); m.emissiveIntensity = 0.35; }
          return m;
        });
        mesh.material = Array.isArray(mesh.material) ? mats : mats[0]!;
      });
    }
  }

  frame(dt: number): void {
    this.tintTimer -= dt;
    if (this.tintTimer <= 0) { this.tintTimer = 0.4; this.tintGoons(); }
    if (this.spores) {
      this.sporeLeft -= dt;
      const a = this.spores.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) + dt * (0.4 + (i % 7) * 0.08));
      a.needsUpdate = true;
      (this.spores.material as THREE.PointsMaterial).opacity = Math.min(0.85, this.sporeLeft / 3);
      if (this.sporeLeft <= 0) { this.spores.removeFromParent(); this.spores.geometry.dispose(); this.spores = null; }
    }
    if (this.portal) this.portal.rotation.z += dt * 0.8;
    this.bursts = this.bursts.filter((b) => {
      b.t += dt;
      const k = b.t / 0.35;
      b.m.scale.setScalar(Math.max(0.01, k * (b.m.userData.radius as number)));
      (b.m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
      if (k >= 1) { b.m.removeFromParent(); b.m.geometry.dispose(); return false; }
      return true;
    });
    if (this.camera && this.shakeLeft > 0) {
      this.shakeLeft -= dt;
      const s = this.shakeAmp * 0.12 * Math.max(0, this.shakeLeft / this.shakeTotal);
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      if (this.shakeLeft <= 0) this.shakeAmp = 0;
    }
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
    this.clearWarning();
    this.spores?.removeFromParent();
    this.root.removeFromParent();
    void this.audio?.close().catch(() => undefined);
  }
}
