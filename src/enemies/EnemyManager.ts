import * as THREE from 'three';
import { bus, EventBus } from '../core/EventBus';
import { Enemy } from './Enemy';
import { EnemyGroup } from './groups';
import { NavWorld } from './nav';
import { think, startFlee, type BrainCtx } from './brain';
import { getEnemyDef, resolveTuning, weaknessMult } from './defs';
import { hpScale, countScale } from './scaling';
import type { EnemyManagerState, EnemyNetState, EnemyState, EnemyTarget, SpawnOptions } from './types';
import './events';

export interface EnemyManagerOptions {
  /** Load GLTF models (off in headless tests). Default true. */
  loadModels?: boolean;
  /** Emit bus events. Turn off for a mirror/preview manager. Default true. */
  emitEvents?: boolean;
  /** Seed for AI randomness. */
  seed?: number;
}

const DESPAWN_AFTER = 2.5;

/** Local hooks for integrations (combat colliders, net). Fire on host and clients, with or without bus events. */
export interface EnemyManagerEvents {
  spawned: { enemy: Enemy };
  died: { enemy: Enemy };
  removed: { enemy: Enemy };
  /** After each host `update` and each client `frame`, once positions are final. */
  moved: { dt: number };
}

/**
 * Optional override for how an enemy's attack lands. Return true if handled. Used by
 * `linkEnemiesToCombat` so hits go through combat (shields, downed, kill feed).
 */
export type EnemyAttackHandler = (enemy: Enemy, target: EnemyTarget, damage: number, kind: 'melee' | 'ranged', point: THREE.Vector3) => boolean;
const v = (p: THREE.Vector3) => ({ x: p.x, y: p.y, z: p.z });

/**
 * Owns every enemy in the current scene. The host runs the AI (`update`); clients only apply
 * snapshots from `getState()` via `setState()` and interpolate in `frame()`.
 *
 * A scene using enemies should: add `root` to its THREE.Scene (or call `attach`), fill `nav.obstacles`
 * / `nav.ground`, register its players with `registerTarget`, and call `update(dt)` and `frame(alpha, dt)`.
 */
export class EnemyManager {
  readonly root = new THREE.Group();
  readonly nav = new NavWorld();
  readonly events = new EventBus<EnemyManagerEvents>();
  attackHandler: EnemyAttackHandler | null = null;
  /** True on the host (runs AI). Set from src/net/ when the room role is known. */
  isHost = true;
  private _playerCount = 1;
  private list: Enemy[] = [];
  private byId = new Map<string, Enemy>();
  private groups = new Map<string, EnemyGroup>();
  private targets = new Map<string, EnemyTarget>();
  private nextId = 1;
  private tick = 0;
  private time = 0;
  private rngState: number;
  private loadModels: boolean;
  private emitEvents: boolean;
  private ctx: BrainCtx;

  constructor(opts: EnemyManagerOptions = {}) {
    this.root.name = 'enemies';
    this.loadModels = opts.loadModels ?? true;
    this.emitEvents = opts.emitEvents ?? true;
    this.rngState = (opts.seed ?? 1337) >>> 0;
    this.ctx = {
      nav: this.nav,
      targets: [],
      enemies: this.list,
      tick: 0,
      rng: () => this.rng(),
      setState: (e, s) => this.changeState(e, s),
      alertGroup: (e, t) => this.alertGroup(e, t),
      attack: (e, t, kind, hit, to) => this.resolveAttack(e, t, kind, hit, to),
    };
  }

  // ---------------------------------------------------------------- setup

  attach(scene: THREE.Object3D): void {
    scene.add(this.root);
  }

  setAuthority(isHost: boolean): void {
    this.isHost = isHost;
  }

  get playerCount(): number {
    return this._playerCount;
  }

  /** Rescales every living enemy's max HP (keeping its HP fraction). */
  setPlayerCount(n: number): void {
    const before = hpScale(this._playerCount);
    this._playerCount = Math.max(1, Math.min(6, Math.round(n)));
    const k = hpScale(this._playerCount) / before;
    if (k === 1) return;
    for (const e of this.list) {
      if (e.isDead || e.noScaling) continue;
      const frac = e.health.hp / e.health.maxHp;
      e.health.setMaxHp(Math.round(e.health.maxHp * k));
      e.health.setState({ hp: Math.max(1, Math.round(e.health.maxHp * frac)), maxHp: e.health.maxHp, dead: false });
    }
  }

  /** Players (and later natives, turrets) that enemies may fight. Returns an unregister function. */
  registerTarget(t: EnemyTarget): () => void {
    this.targets.set(t.id, t);
    return () => this.unregisterTarget(t.id);
  }

  unregisterTarget(id: string): void {
    this.targets.delete(id);
  }

  // ---------------------------------------------------------------- spawning

  spawn(defId: string, position: THREE.Vector3, opts: SpawnOptions = {}): Enemy {
    const def = getEnemyDef(defId);
    if (!def) throw new Error(`[enemies] unknown enemy def "${defId}"`);
    const tuning = resolveTuning(def);
    const maxHp = Math.round(opts.noScaling ? def.hp : def.hp * hpScale(this._playerCount));
    const id = opts.id ?? `e${this.nextId++}`;
    const pos = position.clone();
    pos.y = this.nav.groundHeight(pos.x, pos.z, pos.y);
    const e = new Enemy(id, def, tuning, maxHp, pos, this.nextId + Math.floor(this.rng() * 1000), this.loadModels);
    e.noScaling = !!opts.noScaling;
    if (opts.home) e.home.copy(opts.home);
    if (opts.patrolRadius !== undefined) e.patrolRadius = opts.patrolRadius;
    e.leaderId = opts.leaderId ?? null;
    if (opts.groupId) {
      let g = this.groups.get(opts.groupId);
      if (!g) { g = new EnemyGroup(opts.groupId); this.groups.set(g.id, g); }
      g.add(e);
    }
    this.list.push(e);
    this.byId.set(id, e);
    this.root.add(e.object);

    e.health.events.on('healthChanged', ({ delta, source }) => {
      if (delta < 0) this.onHurt(e, source);
    });
    e.health.events.on('died', ({ source }) => this.onDeath(e, source));

    if (opts.targetId) {
      const t = this.targets.get(opts.targetId);
      if (t) { e.target = t; this.changeState(e, 'alert'); }
    }
    this.events.emit('spawned', { enemy: e });
    if (this.emitEvents) bus.emit('enemies:spawned', { enemyId: id, defId, faction: String(def.faction), position: v(pos) });
    return e;
  }

  /**
   * Spawn a squad of `baseCount` (scaled by player count) in a ring around `centre`.
   * `composition` can mix defs, e.g. `['veyari_beast_rider', 'veyari_tamed_beast', 'veyari_tamed_beast']`:
   * the first entry is the leader and the rest follow it while calm.
   */
  spawnGroup(composition: string | readonly string[], centre: THREE.Vector3, baseCount: number, opts: Omit<SpawnOptions, 'id' | 'leaderId'> = {}): Enemy[] {
    const defs = typeof composition === 'string' ? [composition] : composition;
    const n = countScale(baseCount, this._playerCount);
    const groupId = opts.groupId ?? `g${this.nextId++}`;
    const out: Enemy[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = n === 1 ? 0 : 2 + n * 0.3;
      const p = new THREE.Vector3(centre.x + Math.sin(a) * r, centre.y, centre.z + Math.cos(a) * r);
      const defId = defs[i % defs.length];
      out.push(this.spawn(defId, p, { ...opts, groupId, home: opts.home ?? centre, leaderId: i > 0 && defs.length > 1 ? out[0].id : undefined }));
    }
    return out;
  }

  // ---------------------------------------------------------------- queries and damage

  get(id: string): Enemy | undefined {
    return this.byId.get(id);
  }

  all(): readonly Enemy[] {
    return this.list;
  }

  get aliveCount(): number {
    return this.list.filter((e) => !e.isDead).length;
  }

  /** Map a raycast hit object back to its enemy. */
  findByObject(obj: THREE.Object3D | null): Enemy | undefined {
    for (let o = obj; o; o = o.parent) {
      const id = o.userData.enemyId as string | undefined;
      if (id) return this.byId.get(id);
    }
    return undefined;
  }

  /** Objects combat should raycast against (alive enemies only). */
  hitboxes(): THREE.Object3D[] {
    return this.list.filter((e) => !e.isDead).map((e) => e.hitbox);
  }

  /**
   * Host-side damage entry point for combat. `element` uses the def's weakness multiplier.
   * `source` should be the attacker's target id (e.g. a player id) so the enemy turns on them.
   */
  damage(enemyId: string, amount: number, source?: string, element?: string): number {
    const e = this.byId.get(enemyId);
    if (!e || e.isDead || !this.isHost) return 0;
    const weak = weaknessMult(e.def, element);
    e.lastDamageSource = source;
    return e.health.takeDamage(amount * weak, source);
  }

  /** Remove every enemy (scene change). */
  clear(): void {
    for (const e of this.list) {
      this.events.emit('removed', { enemy: e });
      e.dispose();
    }
    this.list.length = 0;
    this.byId.clear();
    this.groups.clear();
  }

  // ---------------------------------------------------------------- simulation

  update(dt: number): void {
    this.time += dt;
    if (!this.isHost) return;
    this.tick++;
    this.ctx.tick = this.tick;
    this.ctx.targets = [...this.targets.values()];
    if (this.tick % 15 === 0) for (const g of this.groups.values()) g.plan(this.ctx.targets);
    for (const e of this.list) {
      if (e.isDead) { e.deadFor += dt; continue; }
      think(e, this.ctx, dt);
    }
    this.reap();
    this.events.emit('moved', { dt });
  }

  frame(_alpha: number, dt: number): void {
    if (!this.isHost) {
      const k = 1 - Math.exp(-dt * 12);
      for (const e of this.list) {
        if (!e.hasNet) continue;
        const before = e.position.clone();
        e.position.lerp(e.netPos, k);
        let d = e.netYaw - e.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        e.yaw += d * k;
        if (dt > 0) e.velocity.subVectors(e.position, before).divideScalar(dt);
        if (e.isDead) e.deadFor += dt;
      }
    }
    for (const e of this.list) {
      e.object.rotation.y = e.yaw;
      e.frame(dt);
    }
    if (!this.isHost) this.events.emit('moved', { dt });
  }

  private reap(): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.isDead && e.deadFor > DESPAWN_AFTER) this.removeAt(i);
    }
  }

  private removeAt(i: number): void {
    const e = this.list[i];
    this.list.splice(i, 1);
    this.byId.delete(e.id);
    if (e.groupId) {
      const g = this.groups.get(e.groupId);
      g?.remove(e);
      if (g && g.members.size === 0) this.groups.delete(g.id);
    }
    this.events.emit('removed', { enemy: e });
    e.dispose();
    if (this.emitEvents) bus.emit('enemies:despawned', { enemyId: e.id, defId: e.def.id });
  }

  private changeState(e: Enemy, s: EnemyState): void {
    const from = e.setState(s);
    if (from !== s && this.emitEvents) {
      bus.emit('enemies:stateChanged', { enemyId: e.id, defId: e.def.id, from, to: s, targetId: e.target?.id ?? null });
    }
  }

  private alertGroup(e: Enemy, t: EnemyTarget): void {
    const g = e.groupId ? this.groups.get(e.groupId) : undefined;
    g?.alert(t, e, (m, tt) => {
      m.target = tt;
      this.changeState(m, 'alert');
    });
    // Tamed creatures defend their handler even outside a group.
    for (const o of this.list) {
      if (o.leaderId === e.id && !o.isDead && (o.state === 'idle' || o.state === 'patrol')) {
        o.target = t;
        this.changeState(o, 'alert');
      }
    }
  }

  private onHurt(e: Enemy, source?: string): void {
    if (!this.isHost || e.isDead) return;
    const attacker = (source && this.targets.get(source)) || this.nearestTarget(e);
    const frac = e.health.hp / e.health.maxHp;
    if (e.tuning.behavior === 'passive') {
      startFlee(e, this.ctx, attacker ? attacker.position : e.position);
      return;
    }
    if (frac < e.tuning.fleeAtHpFrac && e.retreats === 0) {
      e.retreats++;
      if (attacker) e.target = attacker;
      startFlee(e, this.ctx, attacker ? attacker.position : e.position);
      return;
    }
    if (attacker && (e.state === 'idle' || e.state === 'patrol' || !e.target)) {
      e.target = attacker;
      this.changeState(e, 'alert');
      this.alertGroup(e, attacker);
    }
  }

  private onDeath(e: Enemy, source?: string): void {
    e.target = null;
    e.velocity.set(0, 0, 0);
    this.changeState(e, 'dead');
    this.events.emit('died', { enemy: e });
    if (this.isHost && this.emitEvents) {
      bus.emit('enemies:enemyKilled', {
        enemyId: e.id,
        defId: e.def.id,
        faction: String(e.def.faction),
        lootTable: e.def.lootTable,
        position: v(e.position),
        source,
      });
    }
  }

  private nearestTarget(e: Enemy): EnemyTarget | undefined {
    let best: EnemyTarget | undefined;
    let bd = Infinity;
    for (const t of this.targets.values()) {
      const d = t.position.distanceTo(e.position);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  private resolveAttack(e: Enemy, t: EnemyTarget, kind: 'melee' | 'ranged', hit: boolean, to: THREE.Vector3): void {
    e.pulseAttack();
    const dmg = hit ? e.def.damage : 0;
    const handled = hit && this.attackHandler ? this.attackHandler(e, t, dmg, kind, to) : false;
    if (hit && !handled && !t.health.isDead) t.health.takeDamage(dmg, e.id);
    if (this.emitEvents) {
      const from = kind === 'ranged'
        ? { x: e.position.x + Math.sin(e.yaw) * 0.5, y: e.position.y + e.tuning.height * 0.6, z: e.position.z + Math.cos(e.yaw) * 0.5 }
        : v(e.position);
      bus.emit('enemies:attack', { enemyId: e.id, defId: e.def.id, targetId: t.id, kind, hit, damage: dmg, from, to: v(to) });
    }
  }

  private rng(): number {
    let a = (this.rngState = (this.rngState + 0x6d2b79f5) >>> 0);
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  }

  // ---------------------------------------------------------------- net sync

  getState(): EnemyManagerState {
    const enemies: EnemyNetState[] = this.list.map((e) => ({
      id: e.id,
      defId: e.def.id,
      groupId: e.groupId,
      p: [round(e.position.x), round(e.position.y), round(e.position.z), round(e.yaw)],
      state: e.state,
      hp: Math.round(e.health.hp * 10) / 10,
      maxHp: e.health.maxHp,
      targetId: e.target?.id ?? null,
    }));
    return { t: round(this.time), playerCount: this._playerCount, enemies };
  }

  /** Client side: mirror the host's snapshot. On the host this is a no-op unless `force`. */
  setState(s: EnemyManagerState, force = false): void {
    if (this.isHost && !force) return;
    this._playerCount = s.playerCount;
    const seen = new Set<string>();
    for (const n of s.enemies) {
      seen.add(n.id);
      let e = this.byId.get(n.id);
      if (!e) {
        if (!getEnemyDef(n.defId)) continue;
        const pos = new THREE.Vector3(n.p[0], n.p[1], n.p[2]);
        e = this.spawn(n.defId, pos, { id: n.id, noScaling: true, groupId: n.groupId ?? undefined });
        e.yaw = n.p[3];
      }
      e.netPos.set(n.p[0], n.p[1], n.p[2]);
      e.netYaw = n.p[3];
      e.hasNet = true;
      e.target = n.targetId ? this.targets.get(n.targetId) ?? null : null;
      if (e.state !== n.state) this.changeState(e, n.state);
      e.health.setState({ hp: n.hp, maxHp: n.maxHp, dead: n.state === 'dead' });
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (!seen.has(this.list[i].id)) this.removeAt(i);
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
