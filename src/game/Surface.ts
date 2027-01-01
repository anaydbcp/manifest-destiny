import * as THREE from 'three';
import { bus, type InputFrame } from '../core';
import { defs } from '../data';
import { net, type SpawnInit } from '../net';
import { Planet } from '../planets';
import { createWorld, ShoulderCamera, toPlayerInput, type RAPIER } from '../player';
import { CombatSystem, DEATH_RULES, NetPlayer, Shield, Weapon, type PlayerWire } from '../combat';
import { enemies, linkEnemiesToCombat, linkEnemiesToNet } from '../enemies';
import { bosses } from '../enemies/bosses';
import { GoonDirector, GoonFx } from '../goons';
import { NpcWorld, npcPlayerId } from '../npcs';
import { LootSystem } from '../loot';
import { colonies, ColonyView } from '../building';
import { PLANET_ENEMY_MIX, PLANET_GOON_WAVE } from '../content';
import type { NativePeople } from '../factions';

const PLAYER_KIND = 'game-player';
const COLORS = ['#4fd1ff', '#ff8a5a', '#8be08b', '#ffd34f', '#c88bff', '#ff6fa8'];
const PEOPLE: Record<string, NativePeople> = { veyari: 'veyari', kolm: 'kolm', aurek: 'aurek' } as Record<string, NativePeople>;

class SurfacePlayer extends NetPlayer {
  constructor(init: SpawnInit<PlayerWire>, world: RAPIER.World, parent: THREE.Object3D, name: string, color: string) {
    super(init, world, parent, name, color);
    (this as unknown as { kind: string }).kind = PLAYER_KIND;
  }
}

/**
 * Everything on a planet's surface for one landing: the real Planet (terrain, colliders, hazards,
 * beacons), networked players with the W2 controller and W3 combat, enemies from content/'s mix,
 * boss fights, goon attacks, native villages, loot drops and the colony. Made by MainGameScene on
 * every machine when the session enters the planet phase; the host runs the simulation.
 */
export class Surface {
  readonly world = createWorld();
  readonly planet: Planet;
  readonly combat: CombatSystem;
  readonly cam = new ShoulderCamera();
  readonly goons: GoonDirector;
  readonly goonFx: GoonFx;
  readonly npcs: NpcWorld;
  readonly loot = new LootSystem();
  private root = new THREE.Group();
  private colonyView: ColonyView | null = null;
  private dropMeshes = new Map<string, THREE.Object3D>();
  private rifle = new Weapon(defs.get('gun', 'gun.rifle.survey'));
  private sidearm = new Weapon(defs.get('gun', 'gun.pistol.sidearm'));
  private yaw = 0;
  private pitch = 0;
  private reviving: string | null = null;
  private holdingInteract = false;
  private hudT = 0;
  private offs: Array<() => void> = [];

  constructor(private scene: THREE.Scene, readonly planetId: string, seed: number) {
    this.planet = new Planet(planetId, seed, this.world, scene);
    scene.add(this.root);
    this.combat = new CombatSystem(this.world);
    const hub = this.planet.slots('hub')[0] ?? { x: 0, z: 0 };
    this.combat.respawnPoint = () => {
      const b = this.planet.nearestBeacon?.(new THREE.Vector3(hub.x, 0, hub.z));
      const p = b ? { x: b.x + 2, z: b.z + 2 } : { x: hub.x + 4, z: hub.z + 4 };
      return { x: p.x, y: this.planet.heightAt(p.x, p.z) + 1, z: p.z };
    };
    net.entities.define<PlayerWire>(PLAYER_KIND, (init) => {
      const owner = init.owner ?? '';
      const idx = Math.max(0, net.peerList.findIndex((p) => p.id === owner));
      const p = new SurfacePlayer(init, this.world, this.root, net.peers.get(owner)?.name ?? 'You', COLORS[idx % COLORS.length]!);
      this.combat.targets.add({
        id: p.id, name: p.name, team: 'crew', isPlayer: true, health: p.ctrl.health, colliders: [p.ctrl.collider.handle],
        position: () => p.ctrl.position,
        onRevive: () => p.ctrl.setDowned(false),
        onRespawn: (pt) => { p.ctrl.setDowned(false); p.ctrl.teleport(pt); },
      }, new Shield(50));
      return p;
    });

    // Enemies and bosses.
    enemies.clear();
    enemies.attach(scene);
    this.offs.push(linkEnemiesToNet(enemies, net), linkEnemiesToCombat(enemies, this.combat), bosses.linkNet(net), bosses.linkCombat(this.combat));

    // Goon attacks.
    this.goons = new GoonDirector({ waveDef: PLANET_GOON_WAVE[planetId] ?? 'goonwave.thessa', combat: this.combat, crew: () => this.crew() });
    this.offs.push(this.goons.linkUi());
    this.goonFx = new GoonFx(this.cam.camera);
    scene.add(this.goonFx.root);

    // Native villages on the planet's village slots.
    this.npcs = new NpcWorld(scene, { ground: (x, z) => this.planet.heightAt(x, z) });
    const people = PEOPLE[defs.get('planet', planetId).nativeFaction];
    if (people) this.planet.slots('village').forEach((v, i) => {
      this.npcs.addVillage({ id: `${planetId}.village.${i}`, people, name: `${defs.get('planet', planetId).name} village ${i + 1}`, origin: [v.x, v.z], seed: seed + i, authorityTrader: i === 0 });
    });

    // Loot drops.
    this.loot.crew = () => this.players().map((p) => p.owner ?? 'local');
    this.loot.positionOf = (id) => this.players().find((p) => (p.owner ?? 'local') === id)?.ctrl.position ?? null;
    this.offs.push(
      bus.on('loot:dropSpawned', (d) => {
        if (d.owner && d.owner !== this.loot.me) return;
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial({ color: d.rarity === 'legendary' ? '#ffb23f' : d.rarity === 'epic' ? '#c88bff' : d.rarity === 'rare' ? '#4fd1ff' : '#e6f1ff' }));
        m.position.set(...d.point);
        this.root.add(m);
        this.dropMeshes.set(d.id, m);
      }),
      bus.on('loot:dropTaken', ({ id }) => { this.dropMeshes.get(id)?.removeFromParent(); this.dropMeshes.delete(id); }),
      bus.on('loot:upgradeApplied', ({ playerId, stat, amount }) => {
        const me = this.me();
        if (me && stat === 'maxHp' && playerId === this.loot.me) me.ctrl.health.setMaxHp(me.ctrl.health.maxHp + amount, true);
      }),
    );

    // Colony: conquering the planet founds one at the landing hub.
    colonies.setCrewPlanet(planetId);
    this.showColony();
    this.offs.push(
      // building/ founds the colony on objectives:planetConquered (host); show it once it exists.
      bus.on('objectives:planetConquered', () => setTimeout(() => this.showColony(), 0)),
    );

    if (net.isAuthority) {
      const peers = net.isOnline ? net.peerList.map((p) => p.id) : [''];
      peers.forEach((id, i) => this.spawnPlayer(id, i));
      enemies.setPlayerCount(peers.length);
      this.spawnEnemies(seed);
      bus.emit('goons:landed', { planet: planetId });
      this.offs.push(
        bus.on('net:peerJoined', ({ peer }) => { this.spawnPlayer(peer.id, net.peerList.length - 1); enemies.setPlayerCount(net.peerList.length); }),
        bus.on('net:peerLeft', ({ id }) => { net.entities.despawn(`pl:${id}`); this.combat.targets.remove(`pl:${id}`); enemies.setPlayerCount(Math.max(1, net.peerList.length)); }),
      );
    }
  }

  private showColony(): void {
    const c = colonies.byPlanet(this.planetId);
    if (!c || this.colonyView) return;
    this.colonyView = new ColonyView(c);
    const hub = this.planet.slots('hub')[0] ?? { x: 0, z: 0 };
    this.colonyView.root.position.set(hub.x + 18, this.planet.heightAt(hub.x + 18, hub.z), hub.z);
    this.scene.add(this.colonyView.root);
    this.colonyView.sync();
  }

  private spawnPlayer(peerId: string, idx: number): void {
    const hub = this.planet.slots('hub')[0] ?? { x: 0, z: 0 };
    const x = hub.x + 5 + idx * 2, z = hub.z + 6;
    // A partial wire state would leave the controller without a velocity, so spawn it empty and teleport.
    const p = net.entities.spawn(PLAYER_KIND, { id: `pl:${peerId}`, owner: peerId || undefined, state: {} }) as unknown as SurfacePlayer | undefined;
    (p ?? (net.entities.get(`pl:${peerId}`) as SurfacePlayer | undefined))?.ctrl.teleport({ x, y: this.planet.heightAt(x, z) + 1.2, z });
  }

  /** Host: content/'s enemy mix in groups around the planet's points of interest. */
  private spawnEnemies(seed: number): void {
    const mix = PLANET_ENEMY_MIX[this.planetId] ?? [];
    const total = mix.reduce((a, m) => a + m.weight, 0);
    let r = seed * 9301 + 49297;
    const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (const poi of this.planet.slots('poi')) {
      let pick = rand() * total;
      const m = mix.find((x) => (pick -= x.weight) <= 0) ?? mix[0];
      if (!m) break;
      try {
        enemies.spawnGroup(m.enemy, new THREE.Vector3(poi.x + 8, this.planet.heightAt(poi.x + 8, poi.z), poi.z), 3, { patrolRadius: 12 });
      } catch (err) {
        console.warn('[game] enemy group failed', m.enemy, err);
      }
    }
  }

  players(): SurfacePlayer[] {
    return net.entities.all().filter((e): e is SurfacePlayer => e instanceof SurfacePlayer);
  }
  me(): SurfacePlayer | undefined {
    return net.entities.get(`pl:${net.selfId ?? ''}`) as SurfacePlayer | undefined;
  }
  crew(): Array<{ id: string; position: { x: number; y: number; z: number } }> {
    return this.players().filter((p) => !this.combat.isDead(p.id)).map((p) => ({ id: p.owner ?? 'local', position: p.ctrl.position }));
  }

  /** Each fixed step with this machine's input. `active` is false while the player is in the ship. */
  update(dt: number, f: InputFrame, active: boolean): void {
    const me = this.me();
    this.rifle.update(dt);
    this.sidearm.update(dt);
    if (me && active) {
      this.yaw -= f.look.x * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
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
      if (target !== this.reviving) { this.reviving = target; this.combat.setReviving(me.id, target); }
      // Hold E at a boss (the Titan's core) / tap E to talk to a villager or use a quest object.
      const hold = !!f.held.interact && !me.ctrl.state.downed;
      if (hold !== this.holdingInteract) { this.holdingInteract = hold; bosses.interact(me.id, hold); }
      if (f.pressed.interact && !target && !me.ctrl.state.downed) {
        const p = me.ctrl.position;
        void this.npcs.interact({ id: npcPlayerId(net.selfId), x: p.x, y: p.y, z: p.z });
      }
      this.loot.autoPickup(me.ctrl.position);
    }
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.emitHud(); }
    if (net.isAuthority && !net.isOnline) for (const p of this.players()) if (p.owner !== (net.selfId ?? undefined)) p.ctrl.step(dt);
    const players = this.players().map((p) => ({ id: npcPlayerId(p.owner), x: p.ctrl.position.x, y: p.ctrl.position.y, z: p.ctrl.position.z }));
    this.npcs.update(dt, players);
    enemies.update(dt);
    this.goons.update(dt);
    this.combat.update(dt);
    if (net.isAuthority) { this.planet.update(dt); colonies.update(dt); }
    this.world.step();
    for (const p of this.players()) this.combat.targets.setColliders(p.id, [p.ctrl.collider.handle]);
  }

  /** The HUD's vitals, ammo and team panel (ui/ listens), ten times a second. */
  private emitHud(): void {
    const me = this.me();
    if (me) {
      const t = me.ctrl.tuning, st = me.ctrl.state, sh = this.combat.targets.shields.get(me.id);
      bus.emit('ui:vitals', { hp: me.ctrl.health.hp, maxHp: me.ctrl.health.maxHp, shield: sh?.value ?? 0, maxShield: sh?.max ?? 0, stamina: st.stamina, maxStamina: t.maxStamina, fuel: st.fuel, maxFuel: t.maxFuel });
      const w = st.downed ? this.sidearm : this.rifle;
      bus.emit('ui:ammo', { mag: w.mag, magSize: w.stats.magazine, reserve: Number.isFinite(w.reserve) ? w.reserve : undefined, gunName: w.def.name, reloading: w.reloading });
    }
    bus.emit('ui:team', { members: this.players().map((p) => ({ id: p.id, name: p.name, hp: p.ctrl.health.hp, maxHp: p.ctrl.health.maxHp, downed: this.combat.isDowned(p.id), self: p === me })) });
  }

  private shoot(me: SurfacePlayer, w: Weapon, aiming: boolean): void {
    const origin = me.ctrl.eye;
    const aimAt = this.cam.aimPoint(me.ctrl, w.stats.range);
    const dir = aimAt.clone().sub(origin).normalize();
    const spread = THREE.MathUtils.degToRad(w.currentSpread(aiming));
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.normalize();
    void this.combat.fire({ shooter: me.id, weapon: w.def.name, mode: w.def.mode, origin: [origin.x, origin.y, origin.z], dirs: [[dir.x, dir.y, dir.z]], damage: w.stats.damage, range: w.stats.range, element: w.stats.element, projectileSpeed: w.stats.projectileSpeed ?? 60 });
  }

  frame(alpha: number, dt: number): void {
    enemies.frame(alpha, dt);
    for (const p of this.players()) p.rig.sync(p.ctrl.state, p.ctrl.currentHeight(), dt);
    const me = this.me();
    if (me) this.cam.update(me.ctrl, dt);
    this.goonFx.frame(dt);
    const players = this.players().map((p) => ({ id: npcPlayerId(p.owner), x: p.ctrl.position.x, y: p.ctrl.position.y, z: p.ctrl.position.z }));
    this.npcs.frame(dt, npcPlayerId(net.selfId), players);
  }

  /** The local player's position (for objectives, lore and pickups). */
  myPosition(): THREE.Vector3 | null {
    return this.me()?.ctrl.position ?? null;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    const me = this.me();
    if (me && this.holdingInteract) bosses.interact(me.id, false);
    for (const p of this.players()) if (net.isAuthority) net.entities.despawn(p.id);
    bosses.clear();
    enemies.clear();
    enemies.root.removeFromParent();
    this.goonFx.root.removeFromParent();
    this.colonyView?.root.removeFromParent();
    this.root.removeFromParent();
    this.loot.dispose();
    this.combat.dispose();
    this.planet.dispose();
    this.world.free();
  }
}
