import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { addGround, createWorld, initPhysics, type RAPIER } from '../player/physics';
import { PlayerController } from '../player/PlayerController';
import { PlayerRig } from '../player/PlayerRig';
import { ShoulderCamera } from '../player/ShoulderCamera';
import { toPlayerInput } from '../player/types';
import { LootSystem } from './LootSystem';
import { LootScreens } from './ui/LootScreens';
import { buildGunModel } from './GunModel';

const RARITY: Record<string, string> = { common: '#c0c4cc', uncommon: '#5ef08a', rare: '#4fd1ff', epic: '#c88bff', legendary: '#ffb347' };

/**
 * `?scene=loot` — F kills the nearest goon/pirate dummy (drops loot), V opens a test vault, walk over drops
 * to pick them up, I inventory, B workbench (attach parts, craft a goon-jelly core), K save, L load.
 */
class LootTestScene implements GameScene {
  readonly id = 'loot';
  readonly scene = new THREE.Scene();
  readonly cam = new ShoulderCamera();
  readonly camera = this.cam.camera;
  private world!: RAPIER.World;
  private player!: PlayerController;
  private rig = new PlayerRig();
  private loot!: LootSystem;
  private screens!: LootScreens;
  private yaw = 0;
  private pitch = 0;
  private dummies: Array<{ mesh: THREE.Mesh; table: string; alive: boolean; t: number }> = [];
  private dropMeshes = new Map<string, THREE.Mesh>();
  private gun: THREE.Group | null = null;
  private offs: Array<() => void> = [];

  constructor(private game: Game) {}

  async enter(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    this.scene.add(makeSkyPlaceholder());
    addToonLighting(this.scene);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toonMaterial('#4d7a4a'));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    addGround(this.world);
    this.player = new PlayerController('local', this.world, { x: 0, y: 1.5, z: 6 });
    this.scene.add(this.rig.root);
    this.loot = new LootSystem();
    this.loot.positionOf = () => this.player.position;
    this.screens = new LootScreens(this.loot, (open) => (open ? this.game.input.unlock() : this.game.input.lock()));
    for (let i = 0; i < 8; i++) {
      const pirate = i % 4 === 3;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), toonMaterial(pirate ? '#ff8a5a' : '#b6ff3b'));
      m.position.set(Math.cos(i) * 10, 1, Math.sin(i) * 10 - 4);
      this.scene.add(m);
      this.dummies.push({ mesh: m, table: pirate ? 'loot.pirate' : 'loot.goon.clear', alive: true, t: 0 });
    }
    this.offs.push(
      bus.on('loot:dropSpawned', (d) => {
        if (d.owner && d.owner !== this.loot.me) return;
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), toonMaterial(RARITY[d.rarity]!, { emissive: d.rarity === 'legendary' ? '#aa6600' : '#111' }));
        m.position.set(...d.point);
        this.scene.add(m);
        this.dropMeshes.set(d.id, m);
      }),
      bus.on('loot:dropTaken', ({ id }) => { this.dropMeshes.get(id)?.removeFromParent(); this.dropMeshes.delete(id); }),
      bus.on('loot:upgradeApplied', ({ stat, amount }) => { if (stat === 'maxHp') this.player.health.setMaxHp(this.player.health.maxHp + amount, true); }),
      bus.on('loot:inventory', () => this.refreshGun()),
    );
    window.addEventListener('keydown', this.onKey);
    this.refreshGun();
  }

  exit(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey);
    this.screens.dispose();
    this.loot.dispose();
  }

  private refreshGun(): void {
    const g = this.loot.inv.gear(this.loot.me);
    const b = g.guns.find((x) => x.uid === g.equipped) ?? g.guns[0];
    this.gun?.removeFromParent();
    if (!b) return;
    this.gun = buildGunModel(b);
    this.gun.scale.setScalar(2.2);
    this.rig.root.add(this.gun);
    this.gun.position.set(0.45, 1.2, -0.3);
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyI') this.screens.toggle('inventory');
    if (e.code === 'KeyB') this.screens.toggle('workbench');
    if (this.screens.isOpen) return;
    const p = this.player.position;
    if (e.code === 'KeyF') {
      const d = this.dummies.filter((x) => x.alive).sort((a, b) => a.mesh.position.distanceTo(p) - b.mesh.position.distanceTo(p))[0];
      if (d && d.mesh.position.distanceTo(p) < 4) {
        d.alive = false;
        d.mesh.visible = false;
        bus.emit('enemies:enemyKilled', { enemyId: `dummy${Math.random()}`, defId: 'test', faction: 'goon', lootTable: d.table, position: { x: d.mesh.position.x, y: 0, z: d.mesh.position.z } });
      }
    }
    if (e.code === 'KeyV') bus.emit('dungeons:vaultOpened', { dungeonId: 'test', lootTable: 'loot.vault', rolls: 1, extra: ['res.fuel', 'res.engine-part'], point: [p.x, 0, p.z - 3] });
    if (e.code === 'KeyK') { localStorage.setItem('md.loot.test', JSON.stringify(this.loot.getState())); bus.emit('loot:message', { playerId: '', text: 'Saved' }); }
    if (e.code === 'KeyL') { const s = localStorage.getItem('md.loot.test'); if (s) { this.loot.setState(JSON.parse(s)); bus.emit('loot:message', { playerId: '', text: 'Loaded' }); } }
  };

  update(dt: number): void {
    const f = this.game.input.consume();
    if (!this.screens.isOpen) {
      this.yaw -= f.look.x * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
    }
    this.player.applyInput(toPlayerInput(this.screens.isOpen ? { ...f, move: { x: 0, y: 0 } } : f, this.yaw, this.pitch));
    this.player.step(dt);
    this.loot.autoPickup(this.player.position);
    for (const d of this.dummies) if (!d.alive && (d.t += dt) > 6) { d.alive = true; d.t = 0; d.mesh.visible = true; }
    this.world.step();
  }

  frame(_a: number, dt: number): void {
    this.rig.sync(this.player.state, this.player.currentHeight(), dt);
    this.cam.update(this.player, dt);
    const t = performance.now() / 1000;
    for (const m of this.dropMeshes.values()) { m.rotation.y += dt * 2; m.position.y = 0.5 + Math.sin(t * 3 + m.position.x) * 0.1; }
  }
}

const factory: SceneFactory = (game) => new LootTestScene(game);
export default factory;
