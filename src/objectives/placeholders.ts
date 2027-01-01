import * as THREE from 'three';
import { bus, toonMaterial } from '../core';
import { defs } from '../data';
import { net, type Json } from '../net';
import type { Vec3Like } from '../enemies';
import type { ObjectiveRunner } from './ObjectiveRunner';
import type { Stage } from './chains';
import './events';

export interface PlaceholderLayout {
  /** Pickup spots per collect target id. */
  pickups?: Record<string, Vec3Like[]>;
  /** Pressure plates per puzzle target id. All must be held at once; a lone player can hold one for `soloHold` s. */
  plates?: Record<string, Vec3Like[]>;
  /** Wall removed when the puzzle stage completes. */
  gate?: { x: number; z: number; width: number };
  soloHold?: number;
}

const NET = 'objectives:ph';

/**
 * Stand-in targets until planets/ and puzzles/ place real ones: glowing pickups for collect stages,
 * pressure plates for puzzle stages, a ring for defend zones. The host checks crew positions and
 * emits the same events real content will (`objectives:collected`, `objectives:puzzleSolved`).
 */
export class ObjectivePlaceholders {
  readonly root = new THREE.Group();
  private pickups: Array<{ target: string; mesh: THREE.Object3D; taken: boolean }> = [];
  private plates: Array<{ target: string; mesh: THREE.Mesh; held: boolean }> = [];
  private zoneRing: THREE.Mesh | null = null;
  private gate: THREE.Mesh | null = null;
  private solo = 0;
  private stage: Stage | null = null;
  private offs: Array<() => void> = [];

  constructor(private runner: ObjectiveRunner, private layout: PlaceholderLayout) {
    this.root.name = 'objective-placeholders';
    if (layout.gate) {
      const g = layout.gate;
      this.gate = new THREE.Mesh(new THREE.BoxGeometry(g.width, 4, 1), toonMaterial('#5d7a4a'));
      this.gate.position.set(g.x, 2, g.z);
      this.root.add(this.gate);
    }
    this.offs.push(
      bus.on('objectives:stageStarted', ({ chain, stageId }) => this.show(chain, stageId)),
      bus.on('objectives:stageCompleted', () => { if (this.stage?.type === 'puzzle') this.gate?.removeFromParent(); }),
      bus.on('objectives:planetConquered', () => this.clear()),
      net.onEvent(NET, (p) => {
        const i = (p as { taken: number }).taken;
        const pk = this.pickups[i];
        if (pk) { pk.taken = true; pk.mesh.removeFromParent(); }
      }),
    );
  }

  private clear(): void {
    for (const p of this.pickups) p.mesh.removeFromParent();
    for (const p of this.plates) p.mesh.removeFromParent();
    this.zoneRing?.removeFromParent();
    this.pickups = [];
    this.plates = [];
    this.zoneRing = null;
  }

  private show(chainId: string, stageId: string): void {
    this.clear();
    const chain = defs.tryGet('chain', chainId);
    const s = (chain?.stages.find((x) => x.id === stageId) as Stage | undefined) ?? null;
    this.stage = s;
    if (!s) return;
    if (chain && chain.stages.indexOf(s) > 1) this.gate?.removeFromParent();
    for (const t of s.targets) {
      if (s.type === 'collect') {
        const spots = this.layout.pickups?.[t.id] ?? ring(t.count, 16);
        const have = Math.floor(this.runner.getState().progress[t.id] ?? 0);
        spots.slice(have, t.count).forEach((p) => {
          const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshBasicMaterial({ color: '#7fe8ff' }));
          const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 8, 6), new THREE.MeshBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.35 }));
          beam.position.y = 4;
          const g = new THREE.Group();
          g.add(m, beam);
          g.position.set(p.x, p.y + 0.8, p.z);
          this.root.add(g);
          this.pickups.push({ target: t.id, mesh: g, taken: false });
        });
      } else if (s.type === 'puzzle') {
        for (const p of this.layout.plates?.[t.id] ?? ring(2, 6)) {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.15, 20), new THREE.MeshBasicMaterial({ color: '#c9a14a' }));
          m.position.set(p.x, p.y + 0.08, p.z);
          this.root.add(m);
          this.plates.push({ target: t.id, mesh: m, held: false });
        }
      } else if (s.type === 'defend') {
        const z = this.runner.zone(t.id);
        this.zoneRing = new THREE.Mesh(new THREE.TorusGeometry(z.radius, 0.2, 6, 48), new THREE.MeshBasicMaterial({ color: '#5ef08a', transparent: true, opacity: 0.7 }));
        this.zoneRing.rotation.x = Math.PI / 2;
        this.zoneRing.position.set(z.x, z.y + 0.15, z.z);
        this.root.add(this.zoneRing);
      }
    }
  }

  /** Host: check pickups and plates against crew positions. */
  update(dt: number): void {
    if (!this.runner.isHost) return;
    const crew = this.runner.crew();
    const near = (o: THREE.Object3D, r: number) => crew.some((c) => Math.hypot(c.position.x - o.position.x, c.position.z - o.position.z) <= r);
    this.pickups.forEach((p, i) => {
      if (p.taken || !near(p.mesh, 1.8)) return;
      p.taken = true;
      net.broadcast(NET, { taken: i } as Json);
      bus.emit('objectives:collected', { itemId: p.target });
    });
    if (this.plates.length) {
      for (const p of this.plates) {
        p.held = near(p.mesh, 1.2);
        (p.mesh.material as THREE.MeshBasicMaterial).color.set(p.held ? '#5ef08a' : '#c9a14a');
      }
      const all = this.plates.every((p) => p.held);
      const lone = crew.length <= 1 && this.plates.some((p) => p.held);
      this.solo = lone ? this.solo + dt : 0;
      if (all || this.solo >= (this.layout.soloHold ?? 8)) {
        const id = this.plates[0]!.target;
        this.plates.forEach((p) => p.mesh.removeFromParent());
        this.plates = [];
        bus.emit('objectives:puzzleSolved', { id });
      }
    }
  }

  frame(dt: number): void {
    for (const p of this.pickups) p.mesh.rotation.y += dt * 1.5;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
    this.root.removeFromParent();
  }
}

function ring(n: number, r: number): Vec3Like[] {
  return Array.from({ length: n }, (_, i) => ({ x: Math.sin((i / n) * Math.PI * 2) * r, y: 0, z: Math.cos((i / n) * Math.PI * 2) * r }));
}
