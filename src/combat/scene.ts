import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, HealthComponent, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { defs } from '../data';
import { addGround, addStaticBox, createWorld, initPhysics, RAPIER } from '../player/physics';
import { ShoulderCamera } from '../player/ShoulderCamera';
import { toPlayerInput } from '../player/types';
import { CombatSystem, DEATH_RULES } from './CombatSystem';
import { NetPlayer, PLAYER_KIND, type PlayerWire } from './PlayerEntity';
import { Shield } from './targets';
import { FAMILY_CROSSHAIR, Weapon } from './Weapon';
import type { NetEntity } from '../net';

const COLORS = ['#4fd1ff', '#ff8a5a', '#8be08b', '#ffd34f', '#c88bff', '#ff6fa8'];
const LOADOUT = ['gun.rifle.survey', 'gun.shotgun.breacher', 'gun.smg.swarmcutter', 'gun.launcher.mortar', 'gun.sniper.longwatch'];
const SIDEARM = 'gun.pistol.sidearm';

/** Shooting dummy with synced hp. */
class Dummy implements NetEntity<{ hp: number }> {
  readonly kind = 'combat-dummy';
  readonly health: HealthComponent;
  readonly mesh: THREE.Mesh;
  readonly head: THREE.Mesh;
  collider!: RAPIER.Collider;
  headCollider!: RAPIER.Collider;
  private respawnT = 0;
  constructor(readonly id: string, readonly pos: THREE.Vector3, world: RAPIER.World, parent: THREE.Object3D) {
    this.health = new HealthComponent(id, 200);
    this.mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.1, 4, 10), toonMaterial('#d9c27a'));
    this.mesh.position.copy(pos).add(new THREE.Vector3(0, 1, 0));
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), toonMaterial('#ff5a5a', { emissive: '#551111' }));
    this.head.position.copy(pos).add(new THREE.Vector3(0, 2.05, 0));
    parent.add(this.mesh, this.head);
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.45).setTranslation(pos.x, pos.y + 1, pos.z));
    this.headCollider = world.createCollider(RAPIER.ColliderDesc.ball(0.27).setTranslation(pos.x, pos.y + 2.05, pos.z));
  }
  getState() { return { hp: Math.round(this.health.hp * 10) / 10 }; }
  setState(s: { hp: number }) { if (s.hp !== this.health.hp) this.health.setState({ hp: s.hp, maxHp: 200, dead: s.hp <= 0 }); }
  hostUpdate(dt: number) {
    if (this.health.isDead) {
      this.respawnT += dt;
      if (this.respawnT > 3) { this.respawnT = 0; this.health.revive(200); }
    }
  }
  frame() {
    const dead = this.health.isDead;
    this.mesh.rotation.x = dead ? -Math.PI / 2 : 0;
    this.mesh.position.y = dead ? this.pos.y + 0.45 : this.pos.y + 1;
    this.head.visible = !dead;
    (this.mesh.material as THREE.MeshToonMaterial).color.set(this.health.hp < 60 ? '#e07a4a' : '#d9c27a');
  }
}

/**
 * `?scene=combat` (or Start in the lobby after `setLobbyStartScene('combat')`): networked players
 * with guns, shooting dummies (red head = weak point) and each other. LMB fire, RMB aim, R reload,
 * 1-5 guns, V melee, hold E on a downed teammate to revive, K to hurt yourself 40 (testing).
 */
class CombatTestScene implements GameScene {
  readonly id = 'combat';
  readonly scene = new THREE.Scene();
  readonly cam = new ShoulderCamera();
  readonly camera = this.cam.camera;
  private world!: RAPIER.World;
  private combat!: CombatSystem;
  private root = new THREE.Group();
  private dummies: Dummy[] = [];
  private yaw = 0;
  private pitch = 0;
  private weapons: Weapon[] = LOADOUT.map((id) => new Weapon(defs.get('gun', id)));
  private sidearm = new Weapon(defs.get('gun', SIDEARM));
  private slot = 0;
  private hud = document.createElement('div');
  private feed: string[] = [];
  private fx: Array<{ obj: THREE.Object3D; t: number }> = [];
  private offs: Array<() => void> = [];
  private keys = new Set<string>();
  private reviving: string | null = null;
  private status = '';

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder());
    addToonLighting(this.scene);
    this.scene.add(this.root);
    net.entities.define<PlayerWire>(PLAYER_KIND, (init) => {
      const owner = init.owner ?? '';
      const idx = Math.max(0, net.peerList.findIndex((p) => p.id === owner));
      const p = new NetPlayer(init, this.world, this.root, net.peers.get(owner)?.name ?? 'You', COLORS[idx % COLORS.length]!);
      this.addPlayerTarget(p);
      return p;
    });
  }

  private me(): NetPlayer | undefined {
    return net.entities.get(`pl:${net.selfId ?? ''}`) as NetPlayer | undefined;
  }

  private addPlayerTarget(p: NetPlayer): void {
    this.combat.targets.add({
      id: p.id, name: p.name, team: 'crew', isPlayer: true, health: p.ctrl.health, colliders: [p.ctrl.collider.handle],
      position: () => p.ctrl.position,
      onRevive: () => p.ctrl.setDowned(false),
      onRespawn: (pt) => { p.ctrl.setDowned(false); p.ctrl.teleport(pt); },
      backpackMaterials: () => ({ 'mat.alloy': 3, 'mat.fiber': 2 }),
    }, new Shield(50));
  }

  async enter(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    this.combat = new CombatSystem(this.world);
    this.combat.respawnPoint = () => ({ x: (Math.random() - 0.5) * 4, y: 0.2, z: 8 });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toonMaterial('#4d7a4a'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    addGround(this.world);
    for (let i = 0; i < 8; i++) {
      const x = (i - 3.5) * 5, z = -6;
      const m = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 0.6), toonMaterial('#6e6a80'));
      m.position.set(x, 0.6, z + 3);
      this.scene.add(m);
      addStaticBox(this.world, x, 0.6, z + 3, 1, 0.6, 0.3);
      const d = new Dummy(`dummy:${i}`, new THREE.Vector3(x, 0, z - 8 - (i % 3) * 6), this.world, this.root);
      this.dummies.push(d);
      net.entities.register(d);
      this.combat.targets.add({ id: d.id, name: `Dummy ${i + 1}`, team: 'dummy', health: d.health, colliders: [d.collider.handle, d.headCollider.handle], weakPoints: [d.headCollider.handle], weakPointMult: 2.5, weaknesses: { burn: 1.2 }, position: () => d.pos });
    }

    if (net.isAuthority) {
      const peers = net.isOnline ? net.peerList.map((p) => p.id) : [''];
      for (const id of peers) this.spawnFor(id, peers.indexOf(id));
      this.offs.push(
        bus.on('net:peerJoined', ({ peer }) => net.isHost && this.spawnFor(peer.id, net.peerList.length - 1)),
        bus.on('net:peerLeft', ({ id }) => { if (net.isHost) { net.entities.despawn(`pl:${id}`); this.combat.targets.remove(`pl:${id}`); } }),
      );
    }

    this.offs.push(
      bus.on('combat:hit', (h) => {
        if (h.shooter === this.me()?.id) this.status = `${h.kill ? 'KILL' : 'hit'} ${h.damage}${h.weak ? ' WEAK' : ''}${h.friendly ? ' (friendly)' : ''}`;
        this.spark(new THREE.Vector3(...h.point), h.weak ? '#ff5a5a' : h.element === 'cryo' ? '#9fe8ff' : h.element === 'shock' ? '#fff36a' : h.element === 'burn' ? '#ff8a3a' : '#ffffff');
      }),
      bus.on('combat:killFeed', (k) => this.addFeed(`${k.killer} ${k.downed ? 'downed' : 'killed'} ${k.victim} · ${k.weapon}${k.friendly ? ' (FF)' : ''}`)),
      bus.on('combat:revived', ({ targetId }) => this.addFeed(`${this.nameOf(targetId)} was revived`)),
      bus.on('combat:bledOut', ({ targetId }) => this.addFeed(`${this.nameOf(targetId)} bled out · respawn in ${DEATH_RULES.respawnDelay}s`)),
      bus.on('combat:salvageCache', ({ point }) => this.spark(new THREE.Vector3(...point), '#ffd23f', 20, 0.6)),
      bus.on('combat:crewWiped', () => this.addFeed('CREW WIPED: stage resets')),
      bus.on('combat:projectile', (p) => this.drawProjectile(p.from, p.vel, p.element)),
    );
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    document.getElementById('ui')?.appendChild(this.hud);
    bus.emit('scene:changed', { from: null, to: 'combat' });
  }

  exit(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.hud.remove();
    this.combat.dispose();
    // Leave nothing behind, so the scene can be entered again.
    for (const e of net.entities.all()) if (e.kind === PLAYER_KIND) net.entities.despawn(e.id);
  }

  private spawnFor(peerId: string, idx: number): void {
    net.entities.spawn(PLAYER_KIND, { id: `pl:${peerId}`, owner: peerId || undefined, state: { p: [idx * 2 - 3, 1, 8] } });
  }

  private nameOf(id: string): string {
    return this.combat.targets.get(id)?.name ?? id;
  }

  private addFeed(s: string): void {
    this.feed.unshift(s);
    this.feed.length = Math.min(this.feed.length, 6);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    const n = Number(e.code.replace('Digit', ''));
    if (e.code.startsWith('Digit') && n >= 1 && n <= LOADOUT.length) this.slot = n - 1;
    const me = this.me();
    if (!me) return;
    if (e.code === 'KeyV') void this.combat.melee(me.id, me.ctrl.eye, me.ctrl.aimDir);
    if (e.code === 'KeyK' && net.isAuthority) {
      const t = this.combat.targets.get(me.id);
      if (t) this.combat.applyHit('self-test', 'Test', t, 40, 'none', me.ctrl.eye, false);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);

  private weapon(): Weapon {
    return this.me()?.ctrl.state.downed ? this.sidearm : this.weapons[this.slot]!;
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
    const me = this.me();
    for (const w of [...this.weapons, this.sidearm]) w.update(dt);
    if (me) {
      net.entities.submitInput(me.id, toPlayerInput(f, this.yaw, this.pitch) as never, dt);
      const w = this.weapon();
      if (f.pressed.reload) w.startReload();
      const wantFire = w.def.fireRate >= 4 ? f.held.fire : f.pressed.fire;
      if (wantFire && !this.combat.isDead(me.id) && w.tryFire()) this.shoot(me, w, !!f.held.aim);
      // Revive: hold interact near a downed teammate.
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
    if (net.isAuthority) {
      for (const d of this.dummies) d.hostUpdate(dt);
      // Player controllers for peers without inputs still need gravity.
      for (const e of net.entities.all()) if (e instanceof NetPlayer && e.owner !== (net.selfId ?? undefined) && !net.isOnline) e.ctrl.step(dt);
    }
    this.combat.update(dt);
    net.update(dt);
    this.world.step();
    for (const e of net.entities.all()) if (e instanceof NetPlayer) this.combat.targets.setColliders(e.id, [e.ctrl.collider.handle]);
  }

  private shoot(me: NetPlayer, w: Weapon, aiming: boolean): void {
    const origin = me.ctrl.eye;
    const aimAt = this.cam.aimPoint(me.ctrl, w.stats.range);
    const base = aimAt.clone().sub(origin).normalize();
    const spread = THREE.MathUtils.degToRad(w.currentSpread(aiming));
    const dirs: [number, number, number][] = [];
    for (let i = 0; i < w.stats.pellets; i++) {
      const d = jitter(base, spread);
      dirs.push([d.x, d.y, d.z]);
    }
    void this.combat.fire({ shooter: me.id, weapon: w.def.name, mode: w.def.mode, origin: [origin.x, origin.y, origin.z], dirs, damage: w.stats.damage, range: w.stats.range, element: w.stats.element, projectileSpeed: w.stats.projectileSpeed ?? 60 });
    if (w.def.mode === 'hitscan') this.tracer(origin, origin.clone().addScaledVector(base, Math.min(aimAt.distanceTo(origin), w.stats.range)));
  }

  private tracer(a: THREE.Vector3, b: THREE.Vector3): void {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#fff6c0', transparent: true, opacity: 0.8 }));
    this.scene.add(l);
    this.fx.push({ obj: l, t: 0.06 });
  }

  private spark(p: THREE.Vector3, color: string, _n = 1, ttl = 0.15): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), new THREE.MeshBasicMaterial({ color }));
    m.position.copy(p);
    this.scene.add(m);
    this.fx.push({ obj: m, t: ttl });
  }

  private drawProjectile(from: [number, number, number], vel: [number, number, number], element: string): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), new THREE.MeshBasicMaterial({ color: element === 'burn' ? '#ff8a3a' : '#9fe8ff' }));
    m.position.set(...from);
    (m.userData as { vel: THREE.Vector3 }).vel = new THREE.Vector3(...vel);
    this.scene.add(m);
    this.fx.push({ obj: m, t: 3 });
  }

  frame(_a: number, frameDt: number): void {
    net.frame();
    const me = this.me();
    for (const e of net.entities.all()) if (e instanceof NetPlayer) e.rig.sync(e.ctrl.state, e.ctrl.currentHeight(), frameDt);
    for (const d of this.dummies) d.frame();
    if (me) this.cam.update(me.ctrl, frameDt);
    this.fx = this.fx.filter((f) => {
      f.t -= frameDt;
      const v = (f.obj.userData as { vel?: THREE.Vector3 }).vel;
      if (v) { f.obj.position.addScaledVector(v, frameDt); v.y -= 2 * frameDt; }
      if (f.t <= 0) f.obj.removeFromParent();
      return f.t > 0;
    });
    const w = this.weapon();
    const s = me?.ctrl.state;
    const shield = me ? this.combat.targets.shields.get(me.id) : undefined;
    const state = me ? (this.combat.isDead(me.id) ? 'BLED OUT · respawning' : this.combat.isDowned(me.id) ? 'DOWNED · crawl, sidearm only, wait for revive' : '') : 'spectating';
    this.hud.textContent = [
      ...this.feed,
      '',
      `${state}`,
      `HP ${s ? Math.ceil(s.hp) : '-'} / ${s?.maxHp ?? '-'}  shield ${shield ? Math.round(shield.value) : '-'}  ${this.reviving ? 'REVIVING…' : ''}`,
      `${w.def.name} [${FAMILY_CROSSHAIR[w.def.family]}] ${w.reloading ? 'reloading…' : `${w.mag} / ${w.stats.magazine}`}  ${w.stats.element !== 'none' ? w.stats.element : ''}`,
      `${this.status}`,
      'LMB fire · RMB aim · R reload · 1-5 guns · V melee · hold E revive · K hurt self',
    ].join('\n');
  }
}

function jitter(dir: THREE.Vector3, halfAngle: number): THREE.Vector3 {
  if (halfAngle <= 0) return dir.clone();
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * Math.tan(halfAngle);
  const up = Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(dir, up).normalize();
  const v = new THREE.Vector3().crossVectors(u, dir).normalize();
  return dir.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
}

const factory: SceneFactory = (game) => new CombatTestScene(game);
export default factory;
