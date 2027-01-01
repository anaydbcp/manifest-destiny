import * as THREE from 'three';

/** A camera-facing text label (canvas sprite), for naming things in the sandbox gallery. */
export function makeLabel(text: string, opts: { size?: number; color?: string; bg?: string } = {}): THREE.Sprite {
  const size = opts.size ?? 0.5;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = 'bold 40px ui-monospace, monospace';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w;
  c.height = 56;
  ctx.font = font;
  ctx.fillStyle = opts.bg ?? 'rgba(8,12,24,0.72)';
  ctx.fillRect(0, 0, w, 56);
  ctx.fillStyle = opts.color ?? '#e6f1ff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, toneMapped: false });
  const s = new THREE.Sprite(mat);
  s.scale.set((size * w) / 56, size, 1);
  s.name = `label:${text}`;
  s.userData.sandboxLabel = true;
  return s;
}

/** A 1 m striped height pole with ticks, so scale can be read off screenshots. */
export function makeHeightPole(height = 4): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < height * 2; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffffff' : '#ff3a3a' }));
    seg.position.y = 0.25 + i * 0.5;
    g.add(seg);
  }
  for (let m = 1; m <= height; m++) {
    const l = makeLabel(`${m} m`, { size: 0.25 });
    l.position.set(0.35, m, 0);
    g.add(l);
  }
  g.name = 'heightPole';
  return g;
}
