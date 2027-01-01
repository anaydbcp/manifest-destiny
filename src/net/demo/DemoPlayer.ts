import * as THREE from 'three';
import { toonMaterial } from '../../core';
import { lerpAngle, type NetEntity, type SpawnInit } from '../entities';

/** State of a demo capsule. Kept tiny: this is what goes over the wire 20 times a second. */
export interface DemoPlayerState {
  [key: string]: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vy: number;
}

export interface DemoPlayerInput {
  [key: string]: number | boolean;
  /** Strafe (-1..1) and forward (-1..1). */
  mx: number;
  my: number;
  yaw: number;
  jump: boolean;
  sprint: boolean;
}

const COLORS = ['#4fd1ff', '#ff8a5a', '#8be08b', '#ffd34f', '#c88bff', '#ff6fa8'];

/** A capsule with a name tag, used by the net test scene to check movement sync. It is not the
 *  real player (that is src/player/); it only shows how a system plugs into `net.entities`. */
export class DemoPlayer implements NetEntity<DemoPlayerState, DemoPlayerInput> {
  readonly id: string;
  readonly kind = 'net-demo-player';
  owner?: string;
  readonly object = new THREE.Group();
  private s: DemoPlayerState;

  constructor(init: SpawnInit<DemoPlayerState>, parent: THREE.Object3D, label: string, colorIndex: number) {
    this.id = init.id;
    this.owner = init.owner;
    this.s = { ...init.state };
    const color = COLORS[colorIndex % COLORS.length]!;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.0, 4, 12), toonMaterial(color));
    body.position.y = 0.95;
    body.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.2), toonMaterial('#10131c'));
    visor.position.set(0, 1.45, -0.38);
    this.object.add(body, visor, makeNameTag(label));
    parent.add(this.object);
    this.apply();
  }

  getState(): DemoPlayerState {
    return {
      x: round(this.s.x),
      y: round(this.s.y),
      z: round(this.s.z),
      yaw: round(this.s.yaw),
      vy: round(this.s.vy),
    };
  }

  setState(state: DemoPlayerState): void {
    this.s = { ...state };
    this.apply();
  }

  lerp(a: DemoPlayerState, b: DemoPlayerState, t: number): DemoPlayerState {
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      yaw: lerpAngle(a.yaw, b.yaw, t),
      vy: b.vy,
    };
  }

  applyInput(input: DemoPlayerInput, dt: number): void {
    const s = this.s;
    s.yaw = Number(input.yaw) || 0;
    const mx = clamp(Number(input.mx) || 0, -1, 1);
    const my = clamp(Number(input.my) || 0, -1, 1);
    const speed = input.sprint ? 10 : 6;
    const len = Math.hypot(mx, my) || 1;
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    s.x += ((fx * my - fz * mx) / len) * speed * dt * Math.min(1, Math.hypot(mx, my));
    s.z += ((fz * my + fx * mx) / len) * speed * dt * Math.min(1, Math.hypot(mx, my));
    const grounded = s.y <= 0.0001;
    if (grounded && input.jump) s.vy = 6;
    s.vy -= 18 * dt;
    s.y += s.vy * dt;
    if (s.y < 0) {
      s.y = 0;
      s.vy = 0;
    }
    s.x = clamp(s.x, -95, 95);
    s.z = clamp(s.z, -95, 95);
    this.apply();
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get yaw(): number {
    return this.s.yaw;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        if (o instanceof THREE.Mesh) o.geometry.dispose(); // sprites share one geometry
        const m = o.material as THREE.Material & { map?: THREE.Texture | null };
        m.map?.dispose();
        m.dispose();
      }
    });
  }

  private apply(): void {
    this.object.position.set(this.s.x, this.s.y, this.s.z);
    this.object.rotation.y = this.s.yaw;
  }
}

function makeNameTag(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(5, 6, 10, 0.6)';
    ctx.fillRect(0, 8, 256, 48);
    ctx.fillStyle = '#e6f1ff';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 16), 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(2, 0.5, 1);
  sprite.position.y = 2.3;
  sprite.renderOrder = 10;
  return sprite;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
