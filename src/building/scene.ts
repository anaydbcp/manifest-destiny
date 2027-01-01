import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, type Game, type GameScene, type SceneFactory } from '../core';
import { toast } from '../ui/widgets';
import { ColonyView } from './ColonyView';
import { colonies } from './index';
import { PIECES, type PieceKind } from './types';

const KEYS: PieceKind[] = ['habitat', 'generator', 'wall', 'turret', 'refinery', 'greenhouse', 'workbench', 'shipyard', 'beacon'];

/**
 * `?scene=colony` — Thessa is conquered and its colony site is open. 1-9 pick a piece, click to
 * build, Q rotates, X removes what you click, T sends the crew away (turrets defend alone),
 * [ and ] change time speed, R starts a raid, G adds materials, and after a fall, Y finishes
 * the 10-minute retake chain.
 */
class ColonyScene implements GameScene {
  readonly id = 'colony';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1000);
  private view!: ColonyView;
  private pick: PieceKind = 'generator';
  private rot = 0;
  private removeMode = false;
  private speed = 1;
  private mouse = new THREE.Vector2(9, 9);
  private ray = new THREE.Raycaster();
  private hud = document.createElement('div');
  private offs: Array<() => void> = [];

  constructor(_game: Game) {}

  enter(): void {
    this.scene.add(makeSkyPlaceholder());
    addToonLighting(this.scene);
    this.camera.position.set(0, 48, 40);
    this.camera.lookAt(0, 0, 0);
    bus.emit('building:siteUnlocked', { planet: 'planet.thessa' });
    const colony = colonies.byPlanet('planet.thessa')!;
    this.view = new ColonyView(colony);
    this.scene.add(this.view.root);
    this.view.sync();
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', top: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre', zIndex: '20' });
    document.getElementById('ui')?.appendChild(this.hud);
    addEventListener('pointermove', this.onMove);
    addEventListener('pointerdown', this.onClick);
    addEventListener('keydown', this.onKey);
    const sync = () => this.view.sync();
    this.offs.push(
      bus.on('building:placed', sync),
      bus.on('building:removed', sync),
      bus.on('building:pieceDestroyed', sync),
      bus.on('building:colonyRetaken', sync),
      bus.on('building:refused', ({ reason }) => toast(`Can't build: ${reason}`, 'bad')),
      bus.on('building:raidWarning', ({ source, eta }) => toast(`Raid incoming: ${source} in ${Math.round(eta)} s`, 'warn', 3500)),
      bus.on('building:raidStarted', ({ raid }) => toast(`Raid! ${raid.source} attacking`, 'bad')),
      bus.on('building:raidEnded', ({ defended }) => toast(defended ? 'Raid defended' : 'Raid broke through', defended ? 'good' : 'bad')),
      bus.on('building:colonyFallen', () => {
        sync();
        toast('The colony has fallen. Thessa is under native control. Press Y to finish the retake chain.', 'bad', 6000);
      }),
    );
  }

  exit(): void {
    removeEventListener('pointermove', this.onMove);
    removeEventListener('pointerdown', this.onClick);
    removeEventListener('keydown', this.onKey);
    this.offs.forEach((o) => o());
    this.hud.remove();
  }

  private colony() {
    return colonies.byPlanet('planet.thessa')!;
  }

  private onMove = (e: PointerEvent) => {
    this.mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  };

  private hovered(): { cell: [number, number] | null; piece?: string } {
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this.view.root.children, true);
    const piece = hits.map((h) => this.view.pieceAt(h.object)).find(Boolean);
    const g = this.ray.intersectObject(this.view.ground)[0];
    return { cell: g ? this.view.worldToCell(g.point) : null, piece };
  }

  private onClick = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const h = this.hovered();
    if (this.removeMode) {
      if (h.piece) this.colony().remove(h.piece);
      return;
    }
    if (h.cell) void colonies.request(this.colony().id, this.pick, h.cell, this.rot);
  };

  private onKey = (e: KeyboardEvent) => {
    const n = Number(e.key);
    if (n >= 1 && n <= 9) {
      this.pick = KEYS[n - 1];
      this.removeMode = false;
    }
    const c = this.colony();
    if (e.code === 'KeyQ') this.rot = (this.rot + 1) % 4;
    if (e.code === 'KeyX') this.removeMode = !this.removeMode;
    if (e.code === 'KeyT') colonies.setCrewPlanet(c.state.crewHere ? null : 'planet.thessa');
    if (e.code === 'BracketRight') this.speed = Math.min(120, this.speed * 4);
    if (e.code === 'BracketLeft') this.speed = Math.max(1, this.speed / 4);
    if (e.code === 'KeyR') c.warnRaid(undefined, 10);
    if (e.code === 'KeyG') c.deposit({ 'mat.alloy': 30, 'mat.fiber': 20, 'mat.crystal': 10 });
    if (e.code === 'KeyY') c.retake();
  };

  update(dt: number): void {
    colonies.update(dt * this.speed);
  }

  frame(): void {
    const c = this.colony();
    const s = c.state;
    const h = this.hovered();
    this.view.showGhost(this.removeMode || s.status !== 'active' ? null : this.pick, h.cell, this.rot, !!h.cell && !c.canPlace(this.pick, h.cell, this.rot));
    const store = Object.entries(s.storage).filter(([, n]) => n > 0).map(([k, n]) => `${k.replace(/^\w+\./, '')} ${n}`).join('  ');
    const raid = s.raid ? (s.raid.eta > 0 ? `RAID (${s.raid.source}) in ${Math.ceil(s.raid.eta)} s` : `RAID (${s.raid.source}) ${Math.round((100 * s.raid.strength) / s.raid.maxStrength)}% left · core ${Math.round(c.core()?.hp ?? 0)}`) : `next raid in ${Math.ceil(s.nextRaidIn)} s`;
    this.hud.textContent = [
      `${s.name} · ${s.status.toUpperCase()} · stability ${Math.round(s.stability)} (target ${Math.round(c.stabilityTarget())}) · power ${c.powerMade()}/${c.powerUsed()} · crew ${s.crewHere ? 'here' : 'away'} · time x${this.speed}`,
      `storage: ${store}`,
      raid,
      `build: ${this.removeMode ? 'REMOVE (click a piece)' : `${PIECES[this.pick].name} (${Object.entries(PIECES[this.pick].cost).map(([k, n]) => `${n} ${k.replace(/^\w+\./, '')}`).join(', ')})`}`,
      KEYS.map((k, i) => `${i + 1} ${PIECES[k].name}`).join(' · '),
      'Q rotate · X remove · T crew away · [ ] time · R raid · G materials · Y retake (after a fall)',
    ].join('\n');
  }
}

const factory: SceneFactory = (game) => new ColonyScene(game);
export default factory;
