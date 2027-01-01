import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { HealthComponent } from '../core/Health';
import { toonMaterial } from '../core/Renderer';
import { RAPIER } from '../player/physics';
import { registerInteractable } from '../player/PlayerController';
import { CORRIDOR, ROOM_SIZE, mazeGrid } from './generate';
import type { DungeonDef, RoomDef, TrapDef } from './types';

export interface DungeonActor {
  id: string;
  health: HealthComponent;
  position(): THREE.Vector3;
  teleport(p: THREE.Vector3): void;
  /** Crouching players spot traps from further away. */
  crouching?(): boolean;
}

interface TrapRt { def: TrapDef; mesh: THREE.Object3D; spotted: boolean; disarmed: boolean; phase: number; disarmHold: number; cooldown: Map<string, number> }
interface RoomRt {
  def: RoomDef;
  entered: boolean;
  cleared: boolean;
  exitDoor?: { mesh: THREE.Mesh; collider: RAPIER.Collider };
  entryDoor?: { mesh: THREE.Mesh; collider: RAPIER.Collider };
  enemiesLeft: number;
  sentinels: Array<{ health: HealthComponent; mesh: THREE.Mesh; collider: RAPIER.Collider }>;
  maze: { group: THREE.Group; colliders: RAPIER.Collider[] } | null;
  plates: Array<{ mesh: THREE.Mesh; on: boolean; x: number; z: number }>;
  secretWall?: { mesh: THREE.Mesh; collider: RAPIER.Collider };
  light: THREE.PointLight;
}

const WALL_H = 6;

/**
 * A built, running dungeon. Host runs `update(dt)`. Combat rooms lock until their enemies die
 * (enemies/ reports with `enemyDied`; built-in sentinels stand in until then).
 */
export class Dungeon {
  readonly group = new THREE.Group();
  readonly rooms: RoomRt[] = [];
  readonly traps: TrapRt[] = [];
  actors: DungeonActor[] = [];
  /** Other things traps hurt (enemies lured into them). */
  enemyActors: DungeonActor[] = [];
  /** Spawn built-in sentinels when no enemy system answers `dungeons:spawnEnemies`. */
  useFallbackEnemies = true;
  checkpoint = new THREE.Vector3(0, 0.5, 4);
  timeLeft: number | null;
  vaultOpened = false;
  private colliders: RAPIER.Collider[] = [];
  private chest!: { mesh: THREE.Mesh; collider: RAPIER.Collider; z: number };
  private current = -1;
  private offs: Array<() => void> = [];
  private interactIds = new Map<string, () => void>();

  constructor(readonly def: DungeonDef, readonly world: RAPIER.World, readonly scene: THREE.Scene) {
    this.timeLeft = def.timeLimit ?? null;
    if (def.modifiers.includes('lowGravity')) world.gravity = { x: 0, y: -4, z: 0 };
    const dark = def.modifiers.includes('darkness');
    scene.add(new THREE.HemisphereLight('#8090b0', '#201818', dark ? 0.05 : 0.35));
    scene.background = new THREE.Color('#07060a');
    scene.fog = new THREE.Fog('#07060a', dark ? 6 : 20, dark ? 26 : 90);
    def.rooms.forEach((r, i) => this.buildRoom(r, i, dark));
    scene.add(this.group);
    this.offs.push(bus.on('player:interact', ({ targetId, playerId }) => {
      if (targetId && this.interactIds.has(targetId)) {
        this.lastInteractor = playerId;
        this.interactIds.get(targetId)!();
      }
    }));
    bus.emit('dungeons:entered', { dungeonId: def.id, modifiers: def.modifiers });
  }
  private lastInteractor = '';

  // ---- building ------------------------------------------------------------------------
  private box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, collide = true): { mesh: THREE.Mesh; collider: RAPIER.Collider } {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMaterial(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
    if (collide) this.colliders.push(collider);
    return { mesh, collider };
  }

  private buildRoom(r: RoomDef, i: number, dark: boolean): void {
    const s = ROOM_SIZE, hz = s / 2, gap = 4;
    const stone = r.type === 'vault' ? '#5a4a2e' : '#4a4552';
    this.box(r.x, -0.5, r.z, s, 1, s, '#3a3640');
    // Side walls.
    this.box(r.x - hz, WALL_H / 2, r.z, 1, WALL_H, s, stone);
    if (r.secret) {
      this.box(r.x + hz, WALL_H / 2, r.z - 6, 1, WALL_H, s - 12, stone);
      this.box(r.x + hz, WALL_H / 2, r.z + 6.5, 1, WALL_H, s - 13, stone);
      const w = this.box(r.x + hz, WALL_H / 2, r.z + 0.25, 1.05, WALL_H, 4.5, '#5a5360');
      const id = `secret:${r.id}`;
      registerInteractable(w.collider, id);
      this.interactIds.set(id, () => this.revealSecret(i));
      this.rooms[i] = { ...(this.rooms[i] ?? {}), secretWall: w } as RoomRt;
      // Alcove behind it.
      this.box(r.x + hz + 4, -0.5, r.z, 8, 1, 8, '#3a3640');
      this.box(r.x + hz + 8, WALL_H / 2, r.z, 1, WALL_H, 8, stone);
      this.box(r.x + hz + 4, WALL_H / 2, r.z - 4, 8, WALL_H, 1, stone);
      this.box(r.x + hz + 4, WALL_H / 2, r.z + 4, 8, WALL_H, 1, stone);
    } else this.box(r.x + hz, WALL_H / 2, r.z, 1, WALL_H, s, stone);
    // Entry (+z) and exit (-z) walls with door gaps.
    for (const side of [1, -1]) {
      const zz = r.z + side * hz;
      this.box(r.x - (s / 2 + gap / 2) / 2 - gap / 4, WALL_H / 2, zz, s / 2 - gap / 2, WALL_H, 1, stone);
      this.box(r.x + (s / 2 + gap / 2) / 2 + gap / 4, WALL_H / 2, zz, s / 2 - gap / 2, WALL_H, 1, stone);
    }
    if (i === 0) this.box(r.x, WALL_H / 2, r.z + hz, gap, WALL_H, 1, stone); // back of entrance sealed
    // Corridor to next room.
    if (i < this.def.rooms.length - 1) {
      const cz = r.z - hz - CORRIDOR / 2;
      this.box(r.x, -0.5, cz, gap + 2, 1, CORRIDOR, '#34303a');
      this.box(r.x - gap / 2 - 0.5, WALL_H / 2, cz, 1, WALL_H, CORRIDOR, stone);
      this.box(r.x + gap / 2 + 0.5, WALL_H / 2, cz, 1, WALL_H, CORRIDOR, stone);
    }
    const locks = r.type === 'combat' || r.type === 'miniboss' || r.type === 'puzzle';
    const needsExitDoor = locks || this.def.rooms[i + 1]?.type === 'vault';
    const light = new THREE.PointLight(r.type === 'vault' ? '#ffd27a' : r.type === 'rest' ? '#8be08b' : '#ffb070', dark ? 14 : 40, 30, 1.5);
    light.position.set(r.x, WALL_H - 1, r.z);
    this.group.add(light);
    const rt: RoomRt = Object.assign(this.rooms[i] ?? {}, {
      def: r, entered: false, cleared: !locks, enemiesLeft: 0, sentinels: [], maze: null, plates: [], light,
    }) as RoomRt;
    if (needsExitDoor) {
      const door = this.box(r.x, WALL_H / 2, r.z - hz, gap, WALL_H, 0.8, '#8a6a3a');
      rt.exitDoor = door;
    }
    if (locks && i > 0) {
      const door = this.box(r.x, WALL_H / 2, r.z + hz, gap, WALL_H, 0.8, '#8a6a3a');
      door.mesh.visible = false;
      this.world.removeCollider(door.collider, false);
      rt.entryDoor = door;
    }
    for (const t of r.traps) this.buildTrap(t);
    if (r.type === 'puzzle') {
      for (let k = 0; k < 3; k++) {
        const x = r.x + (k - 1) * 5, z = r.z + (k % 2 ? 3 : -3);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.15, 16), toonMaterial('#555b6e', { emissive: '#111' }));
        m.position.set(x, 0.08, z);
        this.group.add(m);
        rt.plates.push({ mesh: m, on: false, x, z });
      }
    }
    if (r.type === 'rest') {
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.6, 6), toonMaterial('#ff8a3a', { emissive: '#aa4400' }));
      fire.position.set(r.x, 0.8, r.z);
      this.group.add(fire);
    }
    if (r.type === 'vault') {
      const chest = this.box(r.x, 0.6, r.z - 4, 2.4, 1.2, 1.5, '#d9a441');
      registerInteractable(chest.collider, 'vault:chest');
      this.interactIds.set('vault:chest', () => this.openVault());
      this.chest = { ...chest, z: r.z - 4 };
    }
    this.rooms[i] = rt;
  }

  private buildTrap(t: TrapDef): void {
    const g = new THREE.Group();
    const color = { spikes: '#c0c4cc', blades: '#d0d4dc', darts: '#8a6a3a', collapse: '#4a3a2a', flood: '#3a7aff', gas: '#8bff6a' }[t.kind];
    const plate = new THREE.Mesh(new THREE.BoxGeometry(t.w, 0.1, t.d), new THREE.MeshToonMaterial({ color: '#3a3640', transparent: true, opacity: 0.9 }));
    plate.position.y = 0.05;
    g.add(plate);
    if (t.kind === 'spikes') for (let k = 0; k < 6; k++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1, 4), toonMaterial(color)); sp.position.set((k - 2.5) * 0.6, -0.5, 0); sp.name = 'moving'; g.add(sp); }
    if (t.kind === 'blades') { const b = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.5), toonMaterial(color)); b.position.y = 1.2; b.name = 'spin'; g.add(b); }
    if (t.kind === 'gas' || t.kind === 'flood') { const c = new THREE.Mesh(new THREE.BoxGeometry(t.w, 2, t.d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 })); c.position.y = 1; c.name = 'cloud'; g.add(c); }
    g.position.set(t.x, 0, t.z);
    this.group.add(g);
    this.traps.push({ def: t, mesh: g, spotted: false, disarmed: false, phase: Math.random() * 3, disarmHold: 0, cooldown: new Map() });
  }

  // ---- runtime -------------------------------------------------------------------------
  roomIndexAt(p: THREE.Vector3): number {
    return this.def.rooms.findIndex((r) => Math.abs(p.z - r.z) < ROOM_SIZE / 2 - 0.5 && Math.abs(p.x - r.x) < ROOM_SIZE / 2);
  }

  /** enemies/: report one enemy of a combat room died. */
  enemyDied(roomId: string): void {
    const rt = this.rooms.find((r) => r.def.id === roomId);
    if (!rt || rt.cleared) return;
    rt.enemiesLeft = Math.max(0, rt.enemiesLeft - 1);
    if (rt.enemiesLeft === 0) this.clearRoom(rt);
  }

  /** puzzles/: the puzzle in this room was solved. */
  solvePuzzle(roomId: string): void {
    const rt = this.rooms.find((r) => r.def.id === roomId);
    if (!rt || rt.cleared) return;
    bus.emit('dungeons:puzzleSolved', { roomId });
    this.clearRoom(rt);
  }

  /** Damage the nearest built-in sentinel within range (test melee / until combat/ is wired). */
  hitSentinel(p: THREE.Vector3, range: number, dmg: number): boolean {
    for (const rt of this.rooms) for (const s of rt.sentinels) {
      if (!s.health.isDead && s.mesh.position.distanceTo(p) < range) { s.health.takeDamage(dmg, 'player'); return true; }
    }
    return false;
  }

  private clearRoom(rt: RoomRt): void {
    rt.cleared = true;
    for (const d of [rt.entryDoor, rt.exitDoor]) {
      if (!d) continue;
      d.mesh.visible = false;
      if (this.world.getCollider(d.collider.handle)) this.world.removeCollider(d.collider, false);
    }
    bus.emit('dungeons:roomCleared', { roomId: rt.def.id });
  }

  private enterRoom(i: number): void {
    const rt = this.rooms[i]!;
    const r = rt.def;
    bus.emit('dungeons:roomEntered', { dungeonId: this.def.id, roomId: r.id, type: r.type });
    if (r.type === 'maze') this.buildMaze(rt);
    if (rt.entered) return;
    rt.entered = true;
    if (r.type === 'checkpoint') {
      this.checkpoint.set(r.x, 0.5, r.z);
      bus.emit('dungeons:checkpoint', { dungeonId: this.def.id, roomId: r.id, point: [r.x, 0.5, r.z] });
    }
    if (r.type === 'combat' || r.type === 'miniboss') {
      if (rt.entryDoor) { rt.entryDoor.mesh.visible = true; rt.entryDoor.collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(2, WALL_H / 2, 0.4).setTranslation(r.x, WALL_H / 2, r.z + ROOM_SIZE / 2)); }
      bus.emit('dungeons:roomLocked', { roomId: r.id });
      const points: [number, number, number][] = Array.from({ length: r.enemies }, (_, k) => [r.x + Math.cos(k * 2.1) * 6, 0.5, r.z - 3 + Math.sin(k * 2.1) * 4]);
      rt.enemiesLeft = r.enemies;
      bus.emit('dungeons:spawnEnemies', { dungeonId: this.def.id, roomId: r.id, count: r.enemies, elite: r.elite, points });
      if (this.useFallbackEnemies) for (const p of points) this.spawnSentinel(rt, new THREE.Vector3(...p), r.type === 'miniboss' ? 400 : r.elite ? 120 : 60);
    }
    if (r.type === 'puzzle') {
      rt.entryDoor && ((rt.entryDoor.mesh.visible = false));
      bus.emit('dungeons:puzzleSlot', { dungeonId: this.def.id, roomId: r.id, anchor: [r.x, 0, r.z] });
    }
  }

  private spawnSentinel(rt: RoomRt, p: THREE.Vector3, hp: number): void {
    const health = new HealthComponent(`sentinel:${rt.def.id}:${rt.sentinels.length}`, hp);
    const mesh = new THREE.Mesh(hp > 200 ? new THREE.IcosahedronGeometry(1.8, 0) : new THREE.OctahedronGeometry(0.9), toonMaterial(hp > 200 ? '#c33b5a' : '#b6ff3b', { emissive: '#331111' }));
    mesh.position.copy(p).add(new THREE.Vector3(0, 1.2, 0));
    this.group.add(mesh);
    const collider = this.world.createCollider(RAPIER.ColliderDesc.ball(hp > 200 ? 1.8 : 0.9).setTranslation(mesh.position.x, mesh.position.y, mesh.position.z));
    health.events.on('died', () => {
      mesh.visible = false;
      if (this.world.getCollider(collider.handle)) this.world.removeCollider(collider, false);
      this.enemyDied(rt.def.id);
    });
    rt.sentinels.push({ health, mesh, collider });
  }

  private buildMaze(rt: RoomRt): void {
    if (rt.maze) {
      rt.maze.group.removeFromParent();
      for (const c of rt.maze.colliders) if (this.world.getCollider(c.handle)) this.world.removeCollider(c, false);
    }
    rt.def.mazeSeed = (rt.def.mazeSeed ?? 1) + 1; // shifts on re-entry
    const g = mazeGrid(rt.def.mazeSeed, 4);
    const N = g.length, cell = (ROOM_SIZE - 2) / N;
    const group = new THREE.Group();
    const colliders: RAPIER.Collider[] = [];
    for (let y = 1; y < N - 1; y++) for (let x = 0; x < N; x++) {
      if (!g[y]![x]) continue;
      const wx = rt.def.x + (x - (N - 1) / 2) * cell, wz = rt.def.z + (y - (N - 1) / 2) * cell;
      const m = new THREE.Mesh(new THREE.BoxGeometry(cell, 3, cell), toonMaterial('#5c5466'));
      m.position.set(wx, 1.5, wz);
      group.add(m);
      colliders.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(cell / 2, 1.5, cell / 2).setTranslation(wx, 1.5, wz)));
    }
    this.group.add(group);
    rt.maze = { group, colliders };
  }

  private revealSecret(i: number): void {
    const rt = this.rooms[i]!;
    if (!rt.secretWall || !rt.secretWall.mesh.visible) return;
    rt.secretWall.mesh.visible = false;
    if (this.world.getCollider(rt.secretWall.collider.handle)) this.world.removeCollider(rt.secretWall.collider, false);
    const cache = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1), toonMaterial('#d9a441', { emissive: '#553300' }));
    cache.position.set(rt.def.x + ROOM_SIZE / 2 + 4, 0.45, rt.def.z);
    this.group.add(cache);
    bus.emit('dungeons:secretFound', { roomId: rt.def.id, by: this.lastInteractor });
  }

  private openVault(): void {
    if (this.vaultOpened) return;
    const gate = this.rooms[this.rooms.length - 2]!;
    if (!gate.cleared) return;
    this.vaultOpened = true;
    (this.chest.mesh.material as THREE.MeshToonMaterial).emissive.set('#aa7700');
    const cursed = this.def.modifiers.includes('cursed');
    const p: [number, number, number] = [0, 1, this.chest.z];
    bus.emit('dungeons:vaultOpened', { dungeonId: this.def.id, lootTable: 'loot.vault', rolls: cursed ? 2 : 1, extra: ['res.fuel', 'res.engine-part'], point: p });
    bus.emit('dungeons:goonAttack', { reason: 'vault', point: p });
  }

  /** Host: call every fixed step. */
  update(dt: number): void {
    // Room tracking (first actor decides the "current" room for events).
    for (const a of this.actors) {
      const i = this.roomIndexAt(a.position());
      if (i >= 0 && i !== this.current && a === this.actors[0]) {
        this.current = i;
        this.enterRoom(i);
      }
    }
    // Rest rooms heal unless cursed.
    const cursed = this.def.modifiers.includes('cursed');
    for (const a of this.actors) {
      const i = this.roomIndexAt(a.position());
      if (i >= 0 && this.rooms[i]!.def.type === 'rest' && !cursed && !a.health.isDead) a.health.heal(12 * dt);
    }
    // Puzzle plates (fallback puzzle): light all three.
    for (const rt of this.rooms) {
      if (rt.def.type !== 'puzzle' || rt.cleared || !rt.entered) continue;
      for (const pl of rt.plates) {
        if (!pl.on && this.actors.some((a) => Math.hypot(a.position().x - pl.x, a.position().z - pl.z) < 1.2)) {
          pl.on = true;
          (pl.mesh.material as THREE.MeshToonMaterial).emissive.set('#5ef08a');
        }
      }
      if (rt.plates.length && rt.plates.every((p) => p.on)) this.solvePuzzle(rt.def.id);
    }
    // Traps.
    const t = performance.now() / 1000;
    for (const tr of this.traps) this.updateTrap(tr, t, dt);
    // Timer.
    if (this.timeLeft !== null && !this.vaultOpened) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = null;
        bus.emit('dungeons:timerExpired', { dungeonId: this.def.id });
      }
    }
    for (const rt of this.rooms) for (const s of rt.sentinels) if (!s.health.isDead) s.mesh.rotation.y += dt;
  }

  private updateTrap(tr: TrapRt, t: number, dt: number): void {
    const d = tr.def;
    const active = !tr.disarmed && Math.sin(t * 2 + tr.phase) > (d.kind === 'collapse' || d.kind === 'gas' || d.kind === 'flood' ? -2 : 0.2);
    // Visuals.
    for (const c of tr.mesh.children) {
      if (c.name === 'moving') c.position.y = active ? 0.4 : -0.5;
      if (c.name === 'spin') c.rotation.y += tr.disarmed ? 0 : dt * 6;
      if (c.name === 'cloud') ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = active && tr.spotted ? 0.25 : 0;
    }
    const plate = tr.mesh.children[0] as THREE.Mesh;
    (plate.material as THREE.MeshToonMaterial).color.set(tr.disarmed ? '#2f4a2e' : tr.spotted ? '#7a3030' : '#3a3640');
    const inside = (p: THREE.Vector3) => Math.abs(p.x - d.x) < d.w / 2 && Math.abs(p.z - d.z) < d.d / 2 && p.y < 2.5;
    for (const a of this.actors) {
      const p = a.position();
      const dist = Math.hypot(p.x - d.x, p.z - d.z);
      if (!tr.spotted && !tr.disarmed && dist < (a.crouching?.() ? 7 : 3.5)) {
        tr.spotted = true;
        bus.emit('dungeons:trapSpotted', { trapId: d.id, kind: d.kind, by: a.id });
      }
    }
    if (tr.disarmed) return;
    for (const a of [...this.actors, ...this.enemyActors]) {
      if (a.health.isDead || !inside(a.position())) continue;
      const cd = tr.cooldown.get(a.id) ?? 0;
      if (t < cd || !active) continue;
      tr.cooldown.set(a.id, t + (d.kind === 'gas' || d.kind === 'flood' ? 0.5 : 1.2));
      const dmg = d.kind === 'gas' || d.kind === 'flood' ? d.damage * 0.4 : d.damage;
      a.health.takeDamage(dmg, `trap:${d.kind}`);
      bus.emit('dungeons:trapTriggered', { trapId: d.id, kind: d.kind, targetId: a.id, damage: dmg });
      if (this.actors.includes(a)) {
        bus.emit('dungeons:goonPressure', { amount: 15, reason: `trap:${d.kind}` });
        if (d.alwaysGoons) bus.emit('dungeons:goonAttack', { reason: `trap:${d.kind}`, point: [d.x, 0, d.z] });
        if (d.kind === 'collapse') { tr.disarmed = true; tr.mesh.visible = false; }
      }
    }
  }

  /** Hold interact near a spotted trap: call each step with the actor and whether interact is held. */
  disarm(actor: DungeonActor, holding: boolean, dt: number): number {
    const p = actor.position();
    const tr = this.traps.find((x) => x.spotted && !x.disarmed && Math.hypot(p.x - x.def.x, p.z - x.def.z) < Math.max(x.def.w, x.def.d) / 2 + 1.5);
    if (!tr) return 0;
    tr.disarmHold = holding ? tr.disarmHold + dt : 0;
    if (tr.disarmHold >= 2) {
      tr.disarmed = true;
      bus.emit('dungeons:trapDisarmed', { trapId: tr.def.id, by: actor.id });
    }
    return Math.min(1, tr.disarmHold / 2);
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.group.removeFromParent();
  }
}
