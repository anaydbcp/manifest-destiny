import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene } from '../core';
import { net, type SpawnInit } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { defs } from '../data';
import { addGround, addStaticBox, createWorld, initPhysics, type RAPIER } from '../player/physics';
import { ShoulderCamera } from '../player/ShoulderCamera';
import { toPlayerInput } from '../player/types';
import { CombatSystem, DEATH_RULES, NetPlayer, Shield, Weapon, type PlayerWire } from '../combat';
import { enemies } from './index';
import { linkEnemiesToCombat, linkEnemiesToNet } from './integrations';

/** Own entity kind so this scene never replaces the combat scene's player factory. */
const ARENA_PLAYER_KIND = 'enemies-arena-player';
const COLORS = ['#4fd1ff', '#ff8a5a', '#8be08b', '#ffd34f', '#c88bff', '#ff6fa8'];

class ArenaPlayer extends NetPlayer {
  constructor(init: SpawnInit<PlayerWire>, world: RAPIER.World, parent: THREE.Object3D, name: string, color: string) {
    super(init, world, parent, name, color);
    (this as unknown as { kind: string }).kind = ARENA_PLAYER_KIND;
  }
}

/**
 * `?scene=enemies-net` — every enemy family against real networked players (W2 net, W2 player,
 * W3 combat). Works offline for one player. For 2–6 players open `?scene=lobby&start=enemies-net`
 * in each browser, host in one, join with the code in the others, and press Start.
 *
 * Host keys: 1 Veyari squad · 2 pirates · 3 grazers · 4 stalker · 5 all · K clear
 * Everyone: WASD, mouse, LMB fire, R reload, hold E to revive a downed teammate.
 */
export class EnemyNetArena implements GameScene {
  readonly id = 'enemies-net';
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
  private feed: string[] = [];
  private fx: Array<{ obj: THREE.Object3D; t: number }> = [];
  private offs: Array<() => void> = [];
  private reviving: string | null = null;

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder('#12254a', '#d9a066'));
    this.scene.fog = new THREE.Fog('#7a6a82', 60, 260);
    addToonLighting(this.scene);
    this.scene.add(this.root);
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
    this.combat.respawnPoint = () => ({ x: (Math.random() - 0.5) * 4, y: 0.2, z: 6 });

    net.entities.define<PlayerWire>(ARENA_PLAYER_KIND, (init) => {
      const owner = init.owner ?? '';
      const idx = Math.max(0, net.peerList.findIndex((p) => p.id === owner));
      const p = new ArenaPlayer(init, this.world, this.root, net.peers.get(owner)?.name ?? 'You', COLORS[idx % COLORS.length]!);
      this.combat.targets.add({
        id: p.id, name: p.name, team: 'crew', isPlayer: true, health: p.ctrl.health, colliders: [p.ctrl.collider.handle],
        position: () => p.ctrl.position,
        onRevive: () => p.ctrl.setDowned(false),
        onRespawn: (pt) => { p.ctrl.setDowned(false); p.ctrl.teleport(pt); },
      }, new Shield(50));
      return p;
    });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), toonMaterial('#5b8a4f'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    const cover = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + (i % 3) * 0.3;
      const r = 14 + (i % 4) * 9;
      const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
      const m = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 1.2), toonMaterial(i % 2 ? '#8b7d6b' : '#6e6a80'));
      m.position.set(x, 1, z);
      m.rotation.y = a;
      m.castShadow = m.receiveShadow = true;
      cover.add(m);
      const box = addStaticBox(this.world, x, 1, z, 1.5, 1, 0.6);
      box.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a));
    }
    this.scene.add(cover);
    cover.updateMatrixWorld(true);

    enemies.clear();
    enemies.attach(this.scene);
    enemies.nav.obstacles = [cover];
    enemies.nav.ground = [];
    this.offs.push(linkEnemiesToNet(enemies, net), linkEnemiesToCombat(enemies, this.combat));

    if (net.isAuthority) {
      const peers = net.isOnline ? net.peerList.map((p) => p.id) : [''];
      peers.forEach((id, i) => this.spawnFor(id, i));
      enemies.setPlayerCount(peers.length);
      this.spawn('5');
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
      bus.on('combat:hit', (h) => this.spark(new THREE.Vector3(...h.point), h.weak ? '#ff5a5a' : '#ffffff')),
      bus.on('combat:killFeed', (k) => this.addFeed(`${k.killer} ${k.downed ? 'downed' : 'killed'} ${k.victim} · ${k.weapon}`)),
      bus.on('combat:revived', ({ targetId }) => this.addFeed(`${this.combat.targets.get(targetId)?.name ?? targetId} was revived`)),
      bus.on('combat:crewWiped', () => this.addFeed('CREW WIPED')),
      bus.on('enemies:attack', (a) => { if (a.kind === 'ranged') this.tracer(a.from, a.to, a.hit ? '#ff6a3a' : '#ffd9a0'); }),
    );
    window.addEventListener('keydown', this.onKeyDown);
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    (document.getElementById('ui') ?? document.body).appendChild(this.hud);
  }

  exit(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
    window.removeEventListener('keydown', this.onKeyDown);
    this.hud.remove();
    enemies.clear();
    enemies.root.removeFromParent();
    for (const e of net.entities.all()) if (e instanceof ArenaPlayer) net.entities.despawn(e.id);
    this.combat.dispose();
  }

  private spawnFor(peerId: string, idx: number): void {
    net.entities.spawn(ARENA_PLAYER_KIND, { id: `pl:${peerId}`, owner: peerId || undefined, state: { p: [idx * 2 - 3, 1, 6] } });
  }

  private spawn(key: string): void {
    if (!net.isAuthority) return;
    const at = (deg: number, r: number) => new THREE.Vector3(Math.sin((deg * Math.PI) / 180) * r, 0, Math.cos((deg * Math.PI) / 180) * r);
    if (key === '1' || key === '5') enemies.spawnGroup(['veyari_beast_rider', 'veyari_tamed_beast', 'veyari_tamed_beast'], at(140, 40), 3);
    if (key === '2' || key === '5') enemies.spawnGroup('pirate_gunner', at(200, 45), 3);
    if (key === '3' || key === '5') enemies.spawnGroup('wildlife_grazer', at(80, 20), 4, { patrolRadius: 10 });
    if (key === '4' || key === '5') enemies.spawnGroup('wildlife_stalker', at(280, 32), 1);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (/^Digit[1-5]$/.test(e.code)) this.spawn(e.code.slice(5));
    if (e.code === 'KeyK' && net.isAuthority) enemies.clear();
  };

  private addFeed(s: string): void {
    this.feed.unshift(s);
    this.feed.length = Math.min(this.feed.length, 6);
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
    const s = me?.ctrl.state;
    const state = me ? (this.combat.isDead(me.id) ? 'BLED OUT · respawning' : this.combat.isDowned(me.id) ? 'DOWNED · sidearm only, wait for revive' : '') : 'spectating';
    this.hud.textContent = [
      ...this.feed,
      '',
      `${net.isOnline ? (net.isHost ? 'HOST' : 'CLIENT') : 'OFFLINE'} · ${net.peerList.length || 1} player(s) · enemies scaled for ${enemies.playerCount} · ${enemies.aliveCount} alive`,
      state,
      `HP ${s ? Math.ceil(s.hp) : '-'} / ${s?.maxHp ?? '-'}  ${this.reviving ? 'REVIVING…' : ''}`,
      'LMB fire · R reload · hold E revive' + (net.isAuthority ? ' · host: 1-5 spawn, K clear' : ''),
    ].join('\n');
  }
}
