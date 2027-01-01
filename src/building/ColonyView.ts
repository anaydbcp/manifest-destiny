import * as THREE from 'three';
import { toonMaterial } from '../core/Renderer';
import type { Colony } from './Colony';
import { GRID, PIECES, type Piece, type PieceKind } from './types';

/**
 * 3D view of a colony: a grid on the ground and one object per piece. Shows a toon box right
 * away and swaps in the Kenney Space Kit model for that piece once it loads. Call `sync()` after
 * changes (it's cheap: only new or removed pieces are touched).
 */
export class ColonyView {
  readonly root = new THREE.Group();
  private objs = new Map<string, THREE.Object3D>();
  private models = new Map<PieceKind, Promise<THREE.Object3D | null>>();
  readonly ground: THREE.Mesh;
  readonly ghost: THREE.Mesh;

  constructor(private colony: Colony) {
    const size = GRID.cells * GRID.cellSize;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), toonMaterial('#3e4a3a'));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    const grid = new THREE.GridHelper(size, GRID.cells, '#6a7a66', '#56644f');
    grid.position.y = 0.02;
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#6fd3a8', transparent: true, opacity: 0.35 }));
    this.ghost.visible = false;
    this.root.add(this.ground, grid, this.ghost);
  }

  /** World position of a cell's corner (x, z). */
  cellToWorld(cell: [number, number]): THREE.Vector3 {
    const half = (GRID.cells * GRID.cellSize) / 2;
    return new THREE.Vector3(-half + cell[0] * GRID.cellSize, 0, -half + cell[1] * GRID.cellSize);
  }

  worldToCell(p: THREE.Vector3): [number, number] {
    const half = (GRID.cells * GRID.cellSize) / 2;
    return [Math.floor((p.x + half) / GRID.cellSize), Math.floor((p.z + half) / GRID.cellSize)];
  }

  private footprintBox(kind: PieceKind, cell: [number, number], rot: number): { center: THREE.Vector3; w: number; d: number } {
    const [w, d] = PIECES[kind].size;
    const [sw, sd] = rot % 2 ? [d, w] : [w, d];
    const corner = this.cellToWorld(cell);
    return { center: corner.add(new THREE.Vector3((sw * GRID.cellSize) / 2, 0, (sd * GRID.cellSize) / 2)), w: sw * GRID.cellSize, d: sd * GRID.cellSize };
  }

  showGhost(kind: PieceKind | null, cell: [number, number] | null, rot = 0, ok = true): void {
    if (!kind || !cell) {
      this.ghost.visible = false;
      return;
    }
    const f = this.footprintBox(kind, cell, rot);
    this.ghost.visible = true;
    this.ghost.scale.set(f.w * 0.96, 1.2, f.d * 0.96);
    this.ghost.position.set(f.center.x, 0.6, f.center.z);
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(ok ? '#6fd3a8' : '#ff6b5e');
  }

  sync(): void {
    const live = new Set(this.colony.state.pieces.map((p) => p.id));
    for (const [id, o] of this.objs) if (!live.has(id)) (o.removeFromParent(), this.objs.delete(id));
    for (const p of this.colony.state.pieces) if (!this.objs.has(p.id)) this.objs.set(p.id, this.build(p));
    // Damage tint.
    for (const p of this.colony.state.pieces) {
      const o = this.objs.get(p.id);
      if (o) o.userData.hpFrac = p.hp / PIECES[p.kind].hp;
    }
  }

  private build(p: Piece): THREE.Object3D {
    const def = PIECES[p.kind];
    const f = this.footprintBox(p.kind, p.cell, p.rot);
    const h = p.kind === 'wall' ? 2.4 : p.kind === 'core' ? 3.5 : p.kind === 'beacon' ? 3 : 1.8;
    const g = new THREE.Group();
    g.position.copy(f.center);
    g.userData.pieceId = p.id;
    const box = new THREE.Mesh(new THREE.BoxGeometry(f.w * 0.85, h, f.d * 0.85), toonMaterial(def.color, p.kind === 'core' ? { emissive: '#0e5c80' } : {}));
    box.position.y = h / 2;
    box.castShadow = box.receiveShadow = true;
    box.userData.pieceId = p.id;
    g.add(box);
    this.root.add(g);
    void this.model(p.kind).then((m) => {
      if (!m || !g.parent) return;
      const inst = m.clone();
      const size = new THREE.Box3().setFromObject(inst).getSize(new THREE.Vector3());
      const k = Math.min((f.w * 0.9) / Math.max(0.01, size.x), (f.d * 0.9) / Math.max(0.01, size.z));
      inst.scale.multiplyScalar(k);
      inst.rotation.y = (p.rot * Math.PI) / 2;
      inst.traverse((o) => (o.userData.pieceId = p.id));
      g.add(inst);
      box.visible = false;
    });
    return g;
  }

  private model(kind: PieceKind): Promise<THREE.Object3D | null> {
    let m = this.models.get(kind);
    if (!m) {
      m = (async () => {
        if (typeof window === 'undefined') return null;
        try {
          const { assets } = await import('../core/Assets');
          await assets.loadGLTF(PIECES[kind].model);
          return await assets.instance(PIECES[kind].model);
        } catch {
          return null;
        }
      })();
      this.models.set(kind, m);
    }
    return m;
  }

  /** The piece id under a raycast hit, if any. */
  pieceAt(obj: THREE.Object3D | undefined): string | undefined {
    let o: THREE.Object3D | null | undefined = obj;
    while (o) {
      if (o.userData.pieceId) return o.userData.pieceId as string;
      o = o.parent;
    }
    return undefined;
  }
}
