import * as THREE from 'three';
import { toonMaterial } from '../core';

/** Small helpers for the primitive puzzle props (they use toon materials, no extra assets). */

export function pad(radius: number, color: THREE.ColorRepresentation): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.12, 24), toonMaterial(color));
  m.position.y = 0.06;
  m.receiveShadow = true;
  return m;
}

export function box(w: number, h: number, d: number, color: THREE.ColorRepresentation): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMaterial(color));
  m.castShadow = m.receiveShadow = true;
  return m;
}

export function setColor(m: THREE.Mesh, color: THREE.ColorRepresentation, glow = false): void {
  const mat = m.material as THREE.MeshToonMaterial;
  mat.color.set(color);
  mat.emissive.set(glow ? color : '#000000');
  mat.emissiveIntensity = glow ? 0.6 : 0;
}

/** A text/glyph billboard backed by a canvas. Call `set(text)` to redraw. */
export class Label {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private last = '';

  constructor(text = '', size = 1.2, private color = '#e6f1ff', private bg = 'rgba(10,14,24,0.75)') {
    this.canvas.width = 256;
    this.canvas.height = 128;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthWrite: false, transparent: true }));
    this.sprite.scale.set(size * 2, size, 1);
    this.set(text);
  }

  set(text: string): void {
    if (text === this.last) return;
    this.last = text;
    const c = this.canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, 256, 128);
    if (text) {
      c.fillStyle = this.bg;
      c.fillRect(0, 0, 256, 128);
      c.fillStyle = this.color;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const fs = text.length > 10 ? 30 : text.length > 5 ? 48 : 72;
      c.font = `bold ${fs}px sans-serif`;
      c.fillText(text, 128, 66, 240);
    }
    this.tex.needsUpdate = true;
  }
}

export const SYMBOLS = ['▲', '●', '■', '◆', '★', '✚'];
export const COLORS = ['#ff5a5a', '#4fd1ff', '#8be08b', '#ffd34f', '#c88bff', '#ff9a3c'];
