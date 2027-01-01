import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, type Game, type GameScene, type SceneFactory } from '../core';
import { addGround, addStaticBox, createWorld, initPhysics, type RAPIER } from '../player/physics';
import { PlayerController } from '../player/PlayerController';
import { PlayerRig } from '../player/PlayerRig';
import { ShoulderCamera } from '../player/ShoulderCamera';
import { toPlayerInput } from '../player/types';
import { ChaseCamera } from '../ship/ChaseCamera';
import { shipInputFromFrame } from '../ship/controls';
import { buildAsteroidField, buildShipModel, buildStarfield } from '../ship/model';
import { ShipSim } from '../ship/ShipSim';
import { toast } from '../ui/widgets';
import { arenaLayout, buildArena } from './arena';
import { Match } from './Match';
import { botShipInput, cannonHits, pvpShipDamage, pvpShipRespawn } from './shipDuel';
import type { PvpMode } from './types';
import { PvpHud, PvpLobby, ResultsScreen } from './ui';

const TEAM_COLOR: Record<string, string> = { red: '#ff5a4e', blue: '#4f9dff' };

interface Bot {
  id: string;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  goal: THREE.Vector3;
  cooldown: number;
}

/**
 * `?scene=pvp` — lobby, then a match against bots. `?mode=ships` (2 vs 2: you and a bot crew
 * the red ship against two bots on the blue ship), `arena-ffa` or `arena-teams` (you and 3 bots
 * on foot). LMB fires. The match runs to its results screen.
 */
class PvpScene implements GameScene {
  readonly id = 'pvp';
  readonly scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 4000);
  private match = new Match();
  private lobby!: PvpLobby;
  private hud!: PvpHud;
  private mode: PvpMode;
  private offs: Array<() => void> = [];
  // arena
  private world?: RAPIER.World;
  private player?: PlayerController;
  private rig = new PlayerRig(1.8, TEAM_COLOR.red);
  private cam = new ShoulderCamera();
  private bots: Bot[] = [];
  private spawns: Array<[number, number, number]> = [];
  private cover: THREE.Object3D[] = [];
  private yaw = 0;
  private pitch = 0;
  // ships
  private ships = new Map<string, { sim: ShipSim; model: THREE.Group; cooldown: number }>();
  private chase = new ChaseCamera();
  private rocks: Array<{ pos: THREE.Vector3; radius: number }> = [];

  constructor(private game: Game) {
    const m = new URLSearchParams(location.search).get('mode');
    this.mode = m === 'ships' || m === 'arena-teams' ? m : 'arena-ffa';
  }

  async enter(): Promise<void> {
    addToonLighting(this.scene);
    const names = ['You', 'Rook', 'Vex', 'Juno'];
    this.match.setMode(this.mode);
    this.match.setPlayers(names.map((n, i) => ({ id: i ? `bot${i}` : 'you', name: n, team: this.mode === 'ships' ? (i < 2 ? 'red' : 'blue') : undefined })));
    if (this.mode === 'ships') this.buildShips();
    else await this.buildArenaScene();
    this.hud = new PvpHud(this.match);
    this.lobby = new PvpLobby(this.match, () => true, () => {
      this.lobby.show(false);
      this.match.start({ seed: 7 });
    });
    this.offs.push(
      bus.on('pvp:kill', ({ killer, victim, friendly }) => toast(`${this.label(killer)} ${friendly ? 'team-killed' : 'took out'} ${this.label(victim)}`, friendly ? 'warn' : 'info', 1800)),
      bus.on('pvp:respawn', ({ id, spawn }) => this.respawn(id, spawn)),
      bus.on('pvp:goonDrop', ({ size }) => toast(`Goons dropping in (${size})`, 'warn')),
      bus.on('pvp:ended', ({ result }) => new ResultsScreen(result, () => {
        this.match.reset();
        this.lobby.show(true);
      })),
    );
  }

  exit(): void {
    this.offs.forEach((o) => o());
    this.hud.dispose();
    this.lobby.dispose();
  }

  private label(id: string): string {
    if (id.startsWith('ship:')) return `${id.slice(5)} ship`;
    return this.match.players.find((p) => p.id === id)?.name ?? id;
  }

  // ---------------- arena ----------------

  private async buildArenaScene(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    addGround(this.world);
    this.scene.add(makeSkyPlaceholder());
    const layout = arenaLayout(3);
    this.spawns = layout.spawns;
    const { root } = buildArena(layout, this.mode === 'arena-teams' ? 'station' : 'dungeon');
    this.scene.add(root);
    for (const b of layout.boxes) addStaticBox(this.world, b.x, b.y, b.z, b.hx, b.hy, b.hz);
    this.cover = root.children.filter((c) => (c as THREE.Mesh).isMesh);
    const s = this.spawns[0];
    this.player = new PlayerController('you', this.world, { x: s[0], y: s[1], z: s[2] });
    this.scene.add(this.rig.root);
    this.camera = this.cam.camera;
    this.match.players.slice(1).forEach((p, i) => {
      const color = this.mode === 'arena-teams' ? TEAM_COLOR[p.team] : ['#ffd23f', '#6fd3a8', '#b07cff'][i];
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.1, 4, 10), new THREE.MeshToonMaterial({ color }));
      const sp = this.spawns[i + 1];
      const pos = new THREE.Vector3(sp[0], 0.95, sp[2]);
      mesh.position.copy(pos);
      mesh.userData.botId = p.id;
      this.scene.add(mesh);
      this.bots.push({ id: p.id, mesh, pos, goal: pos.clone(), cooldown: 2 + i });
    });
  }

  private arenaUpdate(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.2, 1.2);
    const me = this.match.players[0];
    const live = this.match.phase === 'live';
    if (this.player && me.alive) {
      this.player.applyInput(toPlayerInput(f, this.yaw, this.pitch));
      this.player.step(dt);
      if (live && f.pressed.fire) this.playerShoot();
    }
    this.world?.step();
    const ray = new THREE.Raycaster();
    for (const b of this.bots) {
      const p = this.match.players.find((x) => x.id === b.id)!;
      b.mesh.visible = p.alive;
      if (!p.alive || this.match.phase === 'lobby') continue;
      if (b.pos.distanceTo(b.goal) < 1) b.goal.set((Math.random() - 0.5) * 36, 0.95, (Math.random() - 0.5) * 36);
      b.pos.add(b.goal.clone().sub(b.pos).setLength(Math.min(4 * dt, b.pos.distanceTo(b.goal))));
      b.mesh.position.copy(b.pos);
      if (!live) continue;
      b.cooldown -= dt;
      if (b.cooldown > 0) continue;
      b.cooldown = 1.6 + Math.random() * 2.2;
      // Shoot the nearest visible enemy; hits about a third of the time.
      const enemies = this.match.players.filter((o) => o.alive && o.id !== b.id && (this.match.config.mode === 'arena-ffa' || o.team !== p.team));
      let best: { id: string; pos: THREE.Vector3 } | null = null;
      for (const e of enemies) {
        const pos = e.id === 'you' ? this.player!.position.add(new THREE.Vector3(0, 1, 0)) : this.bots.find((x) => x.id === e.id)!.pos;
        if (!best || pos.distanceTo(b.pos) < best.pos.distanceTo(b.pos)) best = { id: e.id, pos };
      }
      if (!best) continue;
      const dir = best.pos.clone().sub(b.pos);
      ray.set(b.pos, dir.clone().normalize());
      ray.far = dir.length();
      if (ray.intersectObjects(this.cover, false).length) continue;
      if (Math.random() < 0.34) this.match.recordKill(b.id, best.id);
    }
  }

  private playerShoot(): void {
    (this.rig as { playShoot?: () => void }).playShoot?.();
    const ray = new THREE.Raycaster(this.cam.camera.getWorldPosition(new THREE.Vector3()), this.cam.camera.getWorldDirection(new THREE.Vector3()));
    ray.far = 80;
    const hits = ray.intersectObjects([...this.bots.filter((b) => b.mesh.visible).map((b) => b.mesh), ...this.cover], false);
    const id = hits[0]?.object.userData.botId as string | undefined;
    if (id) this.match.recordKill('you', id);
  }

  // ---------------- ships ----------------

  private buildShips(): void {
    this.scene.add(buildStarfield());
    this.scene.background = new THREE.Color('#05040c');
    const rng = (() => {
      let s = 11;
      return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    })();
    const field = buildAsteroidField(11, 40, 140, rng);
    this.scene.add(field.mesh);
    this.rocks = field.spheres;
    for (const team of ['red', 'blue']) {
      const sim = new ShipSim(`ship:${team}`);
      sim.obstacles = field.spheres;
      const { root } = buildShipModel();
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
        if (m && (o as THREE.Mesh).isMesh && m.color && o === root.children[0]) m.color.set(TEAM_COLOR[team]);
      });
      this.scene.add(root);
      this.ships.set(sim.id, { sim, model: root, cooldown: 0 });
      this.respawn(sim.id, team === 'red' ? 0 : 1);
    }
    this.camera = this.chase.camera;
  }

  private shipsUpdate(dt: number): void {
    const f = this.game.input.consume();
    const live = this.match.phase === 'live';
    const red = this.ships.get('ship:red')!;
    const blue = this.ships.get('ship:blue')!;
    for (const [me, foe] of [[red, blue], [blue, red]] as const) {
      if (me.sim.stats.destroyed) continue;
      let fire = false;
      if (me === red) {
        me.sim.applyInput(shipInputFromFrame(f));
        fire = !!f.held.fire;
      } else {
        const bot = botShipInput(me.sim, foe.sim.pos, this.rocks);
        me.sim.applyInput(bot.input);
        fire = bot.fire;
      }
      me.sim.step(dt);
      me.cooldown -= dt;
      if (live && fire && me.cooldown <= 0 && !foe.sim.stats.destroyed) {
        me.cooldown = 0.18;
        // Two gunners on each ship: the pilot's cannon plus the second crew member's turret.
        if (cannonHits(me.sim, foe.sim.pos, 6)) {
          if (pvpShipDamage(foe.sim, 22)) this.match.recordKill(me.sim.id, foe.sim.id);
        }
      }
    }
    for (const s of this.ships.values()) {
      s.model.visible = !s.sim.stats.destroyed;
      s.model.position.copy(s.sim.pos);
      s.model.quaternion.copy(s.sim.quat);
    }
  }

  private respawn(id: string, spawn: number): void {
    const ship = this.ships.get(id);
    if (ship) {
      const at = new THREE.Vector3(0, 0, spawn === 0 ? 170 : -170);
      pvpShipRespawn(ship.sim, at, new THREE.Vector3(0, 0, 0));
      return;
    }
    const sp = this.spawns[spawn % this.spawns.length];
    if (id === 'you') this.player?.teleport({ x: sp[0], y: sp[1], z: sp[2] });
    const bot = this.bots.find((b) => b.id === id);
    if (bot) bot.pos.set(sp[0], 0.95, sp[2]);
  }

  update(dt: number): void {
    this.match.update(dt);
    if (this.mode === 'ships') this.shipsUpdate(dt);
    else this.arenaUpdate(dt);
    if (this.match.phase === 'countdown') this.hud.render();
  }

  frame(_alpha: number, frameDt: number): void {
    if (this.mode === 'ships') {
      this.chase.update(this.ships.get('ship:red')!.sim, frameDt);
      return;
    }
    if (!this.player) return;
    const me = this.match.players[0];
    this.rig.root.visible = me.alive;
    this.rig.sync(this.player.state, this.player.currentHeight(), frameDt);
    this.cam.update(this.player, frameDt);
  }
}

const factory: SceneFactory = (game) => new PvpScene(game);
export default factory;
