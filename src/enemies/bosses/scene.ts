import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene, type SceneFactory } from '../../core';
import { net, type SpawnInit } from '../../net';
import { setLobbyStartScene } from '../../net/lobby/LobbyScene';
import { defs } from '../../data';
import { addGround, addStaticBox, createWorld, initPhysics, type RAPIER } from '../../player/physics';
import { ShoulderCamera } from '../../player/ShoulderCamera';
import { toPlayerInput } from '../../player/types';
import { CombatSystem, DEATH_RULES, NetPlayer, Shield, Weapon, type PlayerWire } from '../../combat';
import { enemies } from '../index';
import { linkEnemiesToCombat, linkEnemiesToNet } from '../integrations';
import { bosses, createBossFight, type BossKind, type BossHealthView } from './index';

const PLAYER_KIND = 'bosses-arena-player';
const COLORS = ['#4fd1ff', '#ff8a5a', '#8be08b', '#ffd34f', '#c88bff', '#ff6fa8'];
const ARENA = new THREE.Vector3(0, 0, -32);
const RADIUS = 22;
const KINDS: Record<string, BossKind> = { Digit1: 'beastlord', Digit2: 'kolm-twins', Digit3: 'aurek-titan', Digit4: 'mech-warden' };

class ArenaPlayer extends NetPlayer {
  constructor(init: SpawnInit<PlayerWire>, world: RAPIER.World, parent: THREE.Object3D, name: string, color: string) {
    super(init, world, parent, name, color);
    (this as unknown as { kind: string }).kind = PLAYER_KIND;
  }
}

/**
 * `?scene=bosses`: boss test arena against real networked players. Offline for one player; for 2–6
 * open `?scene=lobby&start=bosses` in each browser, host, join, press Start.
 *
 * Host keys: 1 Veyari Beastlord · 2 Twin Kolm wardens · 3 Aurek Titan · 4 Mech Warden mini-boss · K clear.
 * Walk into the glowing ring to start the fight. Everyone: WASD, mouse, LMB fire, R reload,
 * hold E to revive a teammate or pull the kneeling Titan's core.
 *
 * Register it from src/enemies/scene.ts: `[..., new BossArenaScene(game)]` (main.ts only loads top-level scene files).
 */
export class BossArenaScene implements GameScene {
  readonly id = 'bosses';
  readonly scene = new THREE.Scene();
  readonly cam = new ShoulderCamera();
  readonly camera = this.cam.camera;
  private world!: RAPIER.World;
  private combat!: CombatSystem;
  private root = new THREE.Group();
  private yaw = 0;
  private pitch = 0;
  private rifle = new Weapon(defs.get('gun', 'gun.rifle.survey'));
  private sidearm = new Weapon(defs.get('gun', 'gun.pistol.sidearm'));
  private hud = document.createElement('div');
  private bar = document.createElement('div');
  private feed: string[] = [];
  private offs: Array<() => void> = [];
  private reviving: string | null = null;
  private holding = false;
  private ring: THREE.Mesh;
  private pillars = new THREE.Group();
  private pillarColliders: RAPIER.Collider[] = [];
  private boss: BossHealthView | null = null;
  private fx: Array<{ obj: THREE.Object3D; t: number }> = [];

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder('#1a1436', '#c07a52'));
    this.scene.fog = new THREE.Fog('#5d4a6a', 70, 280);
    addToonLighting(this.scene);
    this.scene.add(this.root, this.pillars);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(RADIUS - 0.4, RADIUS, 64), new THREE.MeshBasicMaterial({ color: '#ffcf5a', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(ARENA.x, 0.05, ARENA.z);
    this.scene.add(this.ring);
    if (new URLSearchParams(location.search).get('start') === this.id) setLobbyStartScene(this.id);
  }

  private me(): ArenaPlayer | undefined {
    return net.entities.get(`pl:${net.selfId ?? ''}`) as ArenaPlayer | undefined;
  }

  async enter(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    addGround(this.world);
    this.combat = new CombatSystem(this.world);
    this.combat.respawnPoint = () => ({ x: (Math.random() - 0.5) * 4, y: 0.2, z: 8 });

    net.entities.define<PlayerWire>(PLAYER_KIND, (init) => {
      const owner = init.owner ?? '';
      const idx = Math.max(0, net.peerList.findIndex((p) => p.id === owner));
      const p = new ArenaPlayer(init, this.world, this.root, net.peers.get(owner)?.name ?? 'You', COLORS[idx % COLORS.length]!);
      this.combat.targets.add({
        id: p.id, name: p.name, team: 'crew', isPlayer: true, health: p.ctrl.health, colliders: [p.ctrl.collider.handle],
        position: () => p.ctrl.position,
        onRevive: () => p.ctrl.setDowned(false),
        onRespawn: (pt) => { p.ctrl.setDowned(false); p.ctrl.teleport(pt); },
      }, new Shield(60));
      return p;
    });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), toonMaterial('#6b5a48'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    enemies.clear();
    bosses.clear();
    enemies.attach(this.scene);
    enemies.nav.obstacles = [this.pillars];
    enemies.nav.ground = [];
    this.offs.push(linkEnemiesToNet(enemies, net), linkEnemiesToCombat(enemies, this.combat), bosses.linkNet(net), bosses.linkCombat(this.combat));

    if (net.isAuthority) {
      const peers = net.isOnline ? net.peerList.map((p) => p.id) : [''];
      peers.forEach((id, i) => this.spawnFor(id, i));
      enemies.setPlayerCount(peers.length);
      this.setup('beastlord');
      this.offs.push(
        bus.on('net:peerJoined', ({ peer }) => {
          if (!net.isHost) return;
          this.spawnFor(peer.id, net.peerList.length - 1);
          enemies.setPlayerCount(net.peerList.length);
        }),
        bus.on('net:peerLeft', ({ id }) => {
          if (!net.isHost) return;
          net.entities.despawn(`pl:${id}`);
          this.combat.targets.remove(`pl:${id}`);
          enemies.setPlayerCount(Math.max(1, net.peerList.length));
        }),
      );
    }

    this.offs.push(
      bus.on('bosses:health', (h) => { this.boss = h; }),
      bus.on('bosses:fightEnded', ({ won }) => { this.boss = null; this.addFeed(won ? 'BOSS DEFEATED' : 'Boss fight reset'); this.layout('open'); }),
      bus.on('bosses:fightStarted', ({ name }) => this.addFeed(`${name} awakens!`)),
      bus.on('bosses:message', ({ text }) => this.addFeed(text)),
      bus.on('bosses:arenaChanged', ({ layout }) => this.layout(layout)),
      bus.on('bosses:loot', ({ table, trophy }) => this.addFeed(`Loot: ${table}${trophy ? ` + trophy ${trophy}` : ''}`)),
      bus.on('combat:hit', (h) => this.spark(new THREE.Vector3(...h.point), h.weak ? '#ff5a5a' : '#ffffff')),
      bus.on('combat:killFeed', (k) => this.addFeed(`${k.killer} ${k.downed ? 'downed' : 'killed'} ${k.victim}`)),
      bus.on('enemies:attack', (a) => { if (a.kind === 'ranged') this.tracer(a.from, a.to, a.hit ? '#ff6a3a' : '#ffd9a0'); }),
    );
    window.addEventListener('keydown', this.onKeyDown);
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    Object.assign(this.bar.style, { position: 'fixed', left: '50%', top: '18px', transform: 'translateX(-50%)', width: '520px', font: '13px monospace', color: '#fff', textShadow: '0 1px 2px #000', pointerEvents: 'none', textAlign: 'center' });
    const ui = document.getElementById('ui') ?? document.body;
    ui.appendChild(this.hud);
    ui.appendChild(this.bar);
  }

  exit(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
    window.removeEventListener('keydown', this.onKeyDown);
    this.hud.remove();
    this.bar.remove();
    bosses.clear();
    enemies.clear();
    enemies.root.removeFromParent();
    for (const e of net.entities.all()) if (e instanceof ArenaPlayer) net.entities.despawn(e.id);
    this.layout('open');
    this.combat.dispose();
  }

  private spawnFor(peerId: string, idx: number): void {
    net.entities.spawn(PLAYER_KIND, { id: `pl:${peerId}`, owner: peerId || undefined, state: { p: [idx * 2 - 5, 1, 8] } });
  }

  /** Host: replace the arena's fight. It starts when someone walks into the ring. */
  private setup(kind: BossKind): void {
    if (!net.isAuthority) return;
    bosses.clear();
    enemies.clear();
    bosses.add(createBossFight(kind, `arena:${kind}`, ARENA, kind === 'aurek-titan' ? RADIUS + 4 : RADIUS));
    this.addFeed(`Set up: ${kind}. Walk into the ring to start.`);
  }

  /** Arena changes between phases: pillars rise for the Titan's pylon phase and fall after. */
  private layout(name: string): void {
    for (const c of this.pillarColliders) this.world?.removeCollider(c, true);
    this.pillarColliders = [];
    this.pillars.clear();
    if (name !== 'titan-pylons' && name !== 'beastlord-enraged') return;
    const n = name === 'titan-pylons' ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [x, z] = [ARENA.x + Math.sin(a) * RADIUS * 0.35, ARENA.z + Math.cos(a) * RADIUS * 0.35];
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 4, 1.6), toonMaterial(name === 'titan-pylons' ? '#4a6f8f' : '#7a5a3a'));
      m.position.set(x, 2, z);
      m.castShadow = m.receiveShadow = true;
      this.pillars.add(m);
      if (this.world) this.pillarColliders.push(addStaticBox(this.world, x, 2, z, 0.8, 2, 0.8));
    }
    this.pillars.updateMatrixWorld(true);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const kind = KINDS[e.code];
    if (kind) this.setup(kind);
    if (e.code === 'KeyK' && net.isAuthority) { bosses.clear(); enemies.clear(); }
  };

  private addFeed(s: string): void {
    this.feed.unshift(s);
    this.feed.length = Math.min(this.feed.length, 7);
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
    const me = this.me();
    this.rifle.update(dt);
    this.sidearm.update(dt);
    if (me) {
      net.entities.submitInput(me.id, toPlayerInput(f, this.yaw, this.pitch) as never, dt);
      const w = me.ctrl.state.downed ? this.sidearm : this.rifle;
      if (f.pressed.reload) w.startReload();
      if ((w.def.fireRate >= 4 ? f.held.fire : f.pressed.fire) && !this.combat.isDead(me.id) && w.tryFire()) this.shoot(me, w, !!f.held.aim);
      let target: string | null = null;
      if (f.held.interact && !me.ctrl.state.downed) {
        for (const t of this.combat.targets.all()) {
          if (t.id !== me.id && t.isPlayer && this.combat.isDowned(t.id) && me.ctrl.position.distanceTo(t.position() as THREE.Vector3) < DEATH_RULES.reviveRange) target = t.id;
        }
      }
      if (target !== this.reviving) {
        this.reviving = target;
        this.combat.setReviving(me.id, target);
      }
      const hold = !!f.held.interact && !me.ctrl.state.downed;
      if (hold !== this.holding) {
        this.holding = hold;
        bosses.interact(me.id, hold);
      }
    }
    if (net.isAuthority && !net.isOnline) {
      for (const e of net.entities.all()) if (e instanceof ArenaPlayer && e.owner !== (net.selfId ?? undefined)) e.ctrl.step(dt);
    }
    enemies.update(dt);
    this.combat.update(dt);
    net.update(dt);
    this.world.step();
    for (const e of net.entities.all()) if (e instanceof ArenaPlayer) this.combat.targets.setColliders(e.id, [e.ctrl.collider.handle]);
  }

  private shoot(me: ArenaPlayer, w: Weapon, aiming: boolean): void {
    const origin = me.ctrl.eye;
    const aimAt = this.cam.aimPoint(me.ctrl, w.stats.range);
    const dir = aimAt.clone().sub(origin).normalize();
    const spread = THREE.MathUtils.degToRad(w.currentSpread(aiming));
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.normalize();
    void this.combat.fire({ shooter: me.id, weapon: w.def.name, mode: w.def.mode, origin: [origin.x, origin.y, origin.z], dirs: [[dir.x, dir.y, dir.z]], damage: w.stats.damage, range: w.stats.range, element: w.stats.element, projectileSpeed: w.stats.projectileSpeed ?? 60 });
    this.tracer(origin, origin.clone().addScaledVector(dir, Math.min(aimAt.distanceTo(origin), w.stats.range)), '#fff6c0');
  }

  private tracer(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, color: string): void {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z)]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }));
    this.scene.add(l);
    this.fx.push({ obj: l, t: 0.08 });
  }

  private spark(p: THREE.Vector3, color: string): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), new THREE.MeshBasicMaterial({ color }));
    m.position.copy(p);
    this.scene.add(m);
    this.fx.push({ obj: m, t: 0.15 });
  }

  frame(alpha: number, frameDt: number): void {
    net.frame();
    enemies.frame(alpha, frameDt);
    const me = this.me();
    for (const e of net.entities.all()) if (e instanceof ArenaPlayer) e.rig.sync(e.ctrl.state, e.ctrl.currentHeight(), frameDt);
    if (me) this.cam.update(me.ctrl, frameDt);
    this.fx = this.fx.filter((f) => {
      f.t -= frameDt;
      if (f.t <= 0) f.obj.removeFromParent();
      return f.t > 0;
    });
    const view = bosses.allViews()[0];
    this.ring.visible = !!view && view.status !== 'won';
    (this.ring.material as THREE.MeshBasicMaterial).color.set(view?.status === 'active' ? '#ff5a5a' : '#ffcf5a');

    const b = this.boss;
    const core = view && view.core > 0 ? `  core ${'█'.repeat(Math.round(view.core * 10)).padEnd(10, '░')}` : '';
    this.bar.textContent = b
      ? [
          `${b.name}  ·  phase ${b.phase}/${b.phases}${b.invulnerable ? '  · SHIELDED' : ''}`,
          `${'█'.repeat(Math.round((b.hp / b.maxHp) * 40)).padEnd(40, '░')}  ${Math.ceil(b.hp)} / ${b.maxHp}`,
          ...b.parts.map((p) => `${p.label}: ${p.downed ? 'DOWN' : `${Math.ceil(p.hp)} / ${p.maxHp}`}`),
          b.note + core,
        ].join('\n')
      : '';
    this.bar.style.whiteSpace = 'pre';
    const s = me?.ctrl.state;
    this.hud.textContent = [
      ...this.feed,
      '',
      `${net.isOnline ? (net.isHost ? 'HOST' : 'CLIENT') : 'OFFLINE'} · ${net.peerList.length || 1} player(s) · ${enemies.aliveCount} enemies`,
      me ? (this.combat.isDead(me.id) ? 'BLED OUT · respawning' : this.combat.isDowned(me.id) ? 'DOWNED · wait for revive' : '') : 'spectating',
      `HP ${s ? Math.ceil(s.hp) : '-'} / ${s?.maxHp ?? '-'}`,
      'LMB fire · R reload · hold E revive / pull core' + (net.isAuthority ? ' · host: 1 Beastlord 2 Twins 3 Titan 4 Mech, K clear' : ''),
    ].join('\n');
  }
}

/** Not auto-loaded (main.ts only globs top-level scene files); src/enemies/scene.ts can add `new BossArenaScene(game)`. */
const factory: SceneFactory = (game) => new BossArenaScene(game);
export default factory;
