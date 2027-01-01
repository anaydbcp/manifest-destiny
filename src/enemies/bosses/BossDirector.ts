import * as THREE from 'three';
import { bus, type GameEvents } from '../../core/EventBus';
import { net, type Net, type NetEntity, type Json } from '../../net';
import type { CombatSystem } from '../../combat/CombatSystem';
import { defs as data } from '../../data';
import type { EnemyManager } from '../EnemyManager';
import { BossFight, dist2, type BossPlayer, type BossWire, type FightHost } from './BossFight';
import type { BossHealthView } from './events';
import './events';
import type {} from '../../goons/events';
import type {} from '../../objectives/events';

/** Entity id the boss roster syncs under in `net.entities`. */
export const BOSSES_NET_ID = 'bosses';
/** Seconds the whole crew must stay down before the fight resets. */
const WIPE_AFTER = 2;
/** Seconds with every player far from the arena before the fight resets. */
const LEAVE_AFTER = 12;
/** Seconds after a reset before the arena can trigger again. */
const COOLDOWN = 5;
const FALLBACK_LOOT = 'loot.vault';

// Host broadcasts reach every machine's bus through one relay, however many directors exist.
let relayed = false;
function ensureRelay(): void {
  if (relayed) return;
  relayed = true;
  net.onEvent('bosses:event', (p) => {
    const { name, payload } = p as { name: keyof GameEvents; payload: unknown };
    bus.emit(name, payload as never);
  });
}

/**
 * Runs every boss fight in the scene on top of an EnemyManager. Host: arena triggers, the fight
 * mechanics, reset on wipe, loot and events. Everyone: HUD health events and cosmetic flags (knocked
 * down, shields) from the synced state. Hooks the manager's `moved` event, so scenes don't call it.
 *
 * ```ts
 * bosses.add(new AurekTitanFight('titan', arenaCentre, 26));
 * const offs = [bosses.linkNet(net), bosses.linkCombat(combat)];
 * ```
 */
export class BossDirector {
  readonly fights = new Map<string, BossFight>();
  /** Who is playing (host). `linkCombat` fills it from combat's player targets. */
  players: () => BossPlayer[] = () => [];
  private views = new Map<string, BossWire>();
  private lastHealth = new Map<string, string>();
  private interacting = new Set<string>();
  private combat: CombatSystem | null = null;
  private wipeFor = new Map<string, number>();
  private awayFor = new Map<string, number>();
  private cooldown = new Map<string, number>();
  private active = false;
  private count = 1;
  private tilted = new Set<string>();
  private bubbles = new Map<string, THREE.Mesh>();
  private readonly host: FightHost;

  constructor(readonly mgr: EnemyManager) {
    ensureRelay();
    const self = this;
    this.host = {
      mgr,
      get playerCount() {
        return self.count;
      },
      emit: (name, payload) => this.emit(name, payload),
    };
    mgr.events.on('moved', ({ dt }) => this.onMoved(dt));
  }

  // ------------------------------------------------------------------ setup

  add<F extends BossFight>(fight: F): F {
    this.remove(fight.id);
    this.fights.set(fight.id, fight);
    return fight;
  }

  /** Forget a fight (scene change). Its living parts are removed. */
  remove(id: string): void {
    const f = this.fights.get(id);
    if (!f) return;
    if (f.status === 'active') f.teardown();
    this.fights.delete(id);
    this.views.delete(id);
    this.lastHealth.delete(id);
    if (this.mgr.isHost) this.refreshActive();
  }

  clear(): void {
    for (const id of [...this.fights.keys()]) this.remove(id);
    this.views.clear();
    for (const m of this.bubbles.values()) m.removeFromParent();
    this.bubbles.clear();
    this.tilted.clear();
  }

  get isFightActive(): boolean {
    return this.active;
  }

  /** Sync fight state to clients and take core-pull input from them. Returns an unlink function. */
  linkNet(n: Net = net): () => void {
    const entity: NetEntity = {
      id: BOSSES_NET_ID,
      kind: 'bosses',
      getState: () => ({ f: [...this.fights.values()].map((f) => f.wire()) }) as unknown as Json,
      setState: (s) => {
        if (this.mgr.isHost) return;
        const list = (s as unknown as { f: BossWire[] }).f ?? [];
        const seen = new Set<string>();
        for (const w of list) {
          seen.add(w.id);
          this.views.set(w.id, w);
        }
        for (const id of [...this.views.keys()]) if (!seen.has(id)) this.views.delete(id);
        this.active = list.some((w) => w.status === 'active');
      },
      lerp: (_a, b) => b,
    };
    if (n.entities.get(BOSSES_NET_ID)) n.entities.despawn(BOSSES_NET_ID);
    n.entities.register(entity);
    const offRpc = n.handle('bosses:interact', (args) => {
      const a = args as { playerId: string; holding: boolean };
      this.setInteracting(a.playerId, !!a.holding);
      return null;
    });
    return () => {
      offRpc();
      n.entities.despawn(BOSSES_NET_ID);
    };
  }

  /** Use combat's player targets as the crew, and keep part colliders on the positions fights set. */
  linkCombat(combat: CombatSystem): () => void {
    this.combat = combat;
    this.players = () =>
      combat.targets.all().filter((t) => t.isPlayer).map((t) => ({
        id: t.id,
        position: t.position(),
        down: combat.isDowned(t.id) || combat.isDead(t.id),
        interacting: this.interacting.has(t.id),
      }));
    return () => {
      if (this.combat === combat) this.combat = null;
      this.players = () => [];
    };
  }

  /** Any machine: tell the host a player is holding (or released) interact, for the Titan's core. */
  interact(playerId: string, holding: boolean): void {
    if (this.mgr.isHost) this.setInteracting(playerId, holding);
    else void net.hostCall('bosses:interact', { playerId, holding }).catch(() => undefined);
  }

  /** Host. */
  setInteracting(playerId: string, holding: boolean): void {
    if (holding) this.interacting.add(playerId);
    else this.interacting.delete(playerId);
  }

  /** Host: start a waiting fight now, without the arena trigger. */
  start(id: string): void {
    const f = this.fights.get(id);
    if (!f || !this.mgr.isHost || f.status === 'active') return;
    this.begin(f);
  }

  /** Host: reset a running fight to full health. */
  reset(id: string, reason: 'wiped' | 'left' = 'left'): void {
    const f = this.fights.get(id);
    if (!f || f.status !== 'active' || !this.mgr.isHost) return;
    f.teardown();
    f.status = 'cooldown';
    this.cooldown.set(id, COOLDOWN);
    this.emit('bosses:fightReset', { fightId: f.id, bossId: f.bossId, reason });
    this.emit('bosses:fightEnded', { fightId: f.id, bossId: f.bossId, won: false });
    this.refreshActive();
  }

  /** Fight state as last seen on this machine (host: live). */
  view(id: string): BossWire | undefined {
    return this.views.get(id);
  }

  allViews(): BossWire[] {
    return [...this.views.values()];
  }

  // ------------------------------------------------------------------ simulation

  private emit<K extends keyof GameEvents>(name: K, payload: GameEvents[K]): void {
    if (!net.isAuthority) return;
    net.broadcast('bosses:event', { name, payload } as unknown as Json);
  }

  private onMoved(dt: number): void {
    if (this.mgr.isHost) this.hostStep(dt);
    this.present();
  }

  private begin(f: BossFight): void {
    f.begin(this.host);
    this.wipeFor.set(f.id, 0);
    this.awayFor.set(f.id, 0);
    this.emit('bosses:fightStarted', { fightId: f.id, bossId: f.bossId, name: f.name, arena: { x: f.centre.x, y: f.centre.y, z: f.centre.z }, radius: f.radius });
    this.refreshActive();
  }

  private hostStep(dt: number): void {
    const players = this.players();
    const n = Math.max(1, Math.min(6, players.length));
    if (n !== this.count) {
      for (const f of this.fights.values()) if (f.status === 'active') f.rescale(this.count, n);
      this.count = n;
    }
    for (const f of this.fights.values()) {
      if (f.status === 'cooldown') {
        const left = (this.cooldown.get(f.id) ?? 0) - dt;
        this.cooldown.set(f.id, left);
        if (left <= 0) f.status = 'waiting';
      } else if (f.status === 'waiting') {
        const r2 = f.radius * f.radius;
        if (players.some((p) => !p.down && dist2(p.position, f.centre) <= r2)) this.begin(f);
      } else if (f.status === 'active') {
        f.step(dt, players);
        this.syncColliders(f);
        if (f.wonAt) { this.payOut(f); continue; }
        const allDown = players.length > 0 && players.every((p) => p.down);
        this.wipeFor.set(f.id, allDown ? (this.wipeFor.get(f.id) ?? 0) + dt : 0);
        const far = (f.radius * 2) ** 2;
        const away = players.length === 0 || players.every((p) => dist2(p.position, f.centre) > far);
        this.awayFor.set(f.id, away ? (this.awayFor.get(f.id) ?? 0) + dt : 0);
        if ((this.wipeFor.get(f.id) ?? 0) >= WIPE_AFTER) this.reset(f.id, 'wiped');
        else if ((this.awayFor.get(f.id) ?? 0) >= LEAVE_AFTER) this.reset(f.id, 'left');
      }
    }
    for (const f of this.fights.values()) this.views.set(f.id, f.wire());
  }

  private payOut(f: BossFight): void {
    const at = f.wonAt!;
    const point: [number, number, number] = [at.x, at.y + 1, at.z];
    f.teardown();
    const table = data.has('loot', f.lootTable) ? f.lootTable : FALLBACK_LOOT;
    bus.emit('loot:roll', { table, point, rolls: 1, source: `boss:${f.bossId}` });
    bus.emit('objectives:bossKilled', { id: f.bossId });
    this.emit('bosses:bossKilled', { id: f.bossId, fightId: f.id, name: f.name, planet: f.planet, position: { x: at.x, y: at.y, z: at.z } });
    this.emit('bosses:loot', { fightId: f.id, bossId: f.bossId, table, trophy: f.trophy, planet: f.planet, point });
    this.emit('bosses:fightEnded', { fightId: f.id, bossId: f.bossId, won: true });
    for (const p of this.players()) this.interacting.delete(p.id);
    this.refreshActive();
  }

  private refreshActive(): void {
    const now = [...this.fights.values()].some((f) => f.status === 'active');
    if (now === this.active) return;
    this.active = now;
    bus.emit('goons:bossFight', { active: now });
    this.emit('bosses:fightActive', { active: now });
  }

  /** Move part colliders to where the fight put them (weak spots, pinned parts). */
  private syncColliders(f: BossFight): void {
    const c = this.combat;
    if (!c) return;
    for (const e of f.parts.values()) {
      if (e.isDead) continue;
      const h = c.targets.get(e.id)?.colliders[0];
      if (h === undefined) continue;
      const body = c.world.getCollider(h)?.parent();
      body?.setNextKinematicTranslation(e.position);
    }
  }

  // ------------------------------------------------------------------ presentation (every machine)

  private present(): void {
    const down = new Set<string>();
    const shield = new Set<string>();
    for (const w of this.views.values()) {
      if (w.status !== 'active') continue;
      w.down.forEach((id) => down.add(id));
      w.shield.forEach((id) => shield.add(id));
      const hv: BossHealthView = { fightId: w.id, bossId: w.bossId, name: w.name, hp: w.hp, maxHp: w.maxHp, phase: w.phase, phases: w.phases, invulnerable: w.inv, note: w.note, parts: w.parts };
      const key = JSON.stringify(hv);
      if (this.lastHealth.get(w.id) !== key) {
        this.lastHealth.set(w.id, key);
        bus.emit('bosses:health', hv);
      }
    }
    for (const id of this.tilted) {
      if (down.has(id)) continue;
      const e = this.mgr.get(id);
      if (e) e.object.rotation.x = 0;
      this.tilted.delete(id);
    }
    for (const id of down) {
      const e = this.mgr.get(id);
      if (!e) continue;
      e.object.rotation.x = -0.9;
      this.tilted.add(id);
    }
    for (const [id, m] of this.bubbles) {
      if (shield.has(id) && this.mgr.get(id)) continue;
      m.removeFromParent();
      this.bubbles.delete(id);
    }
    for (const id of shield) {
      const e = this.mgr.get(id);
      if (!e || this.bubbles.has(id)) continue;
      const r = Math.max(e.tuning.radius * 1.6, e.tuning.height * 0.6);
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(r, 20, 14),
        new THREE.MeshBasicMaterial({ color: '#5fd0ff', transparent: true, opacity: 0.22, depthWrite: false }),
      );
      m.position.y = e.tuning.height * 0.5;
      m.userData.enemyId = e.id;
      e.object.add(m);
      this.bubbles.set(id, m);
    }
  }
}
