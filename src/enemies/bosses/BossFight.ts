import * as THREE from 'three';
import type { GameEvents } from '../../core/EventBus';
import type { Enemy } from '../Enemy';
import type { EnemyManager } from '../EnemyManager';
import { getEnemyDef } from '../defs';
import { MAX_PLAYERS } from '../scaling';
import { rawKill } from './gate';
import type { BossHealthView } from './events';

/** Boss HP multiplier: 1x solo, +50% per extra player (3.5x at 6). */
export function bossHpScale(players: number): number {
  const n = Math.min(MAX_PLAYERS, Math.max(1, Math.round(players)));
  return 1 + 0.5 * (n - 1);
}

/** A player as the boss framework sees them (the director builds these from combat or a provider). */
export interface BossPlayer {
  id: string;
  position: { x: number; y: number; z: number };
  /** Downed or bled out. */
  down: boolean;
  /** Holding interact (the Titan's core pull). */
  interacting: boolean;
}

/** What a fight needs from the director. */
export interface FightHost {
  readonly mgr: EnemyManager;
  readonly playerCount: number;
  /** Broadcast a bus event to every machine. */
  emit<K extends keyof GameEvents>(name: K, payload: GameEvents[K]): void;
}

export type FightStatus = 'waiting' | 'active' | 'won' | 'cooldown';

/** Plain-JSON fight state synced to clients (HUD bar and cosmetic flags). */
export interface BossWire {
  [k: string]: unknown;
  id: string;
  kind: string;
  bossId: string;
  name: string;
  status: FightStatus;
  phase: number;
  phases: number;
  hp: number;
  maxHp: number;
  inv: boolean;
  note: string;
  parts: BossHealthView['parts'];
  /** Enemy ids drawn knocked down (twins, a kneeling Titan). */
  down: string[];
  /** Enemy ids drawn with a shield bubble. */
  shield: string[];
  /** 0..1 core-pull progress. */
  core: number;
  cx: number;
  cz: number;
  r: number;
}

/**
 * Base class for one boss encounter. The director owns the arena trigger, reset-on-wipe, net sync,
 * events and loot; a subclass spawns its parts and runs its mechanics in `tick`, on the host only,
 * after the enemy AI has moved for this step (so positions it sets are final for the step).
 */
export abstract class BossFight {
  abstract readonly kind: string;
  /** Stable id for objectives (`bosses:bossKilled.id`). */
  abstract readonly bossId: string;
  abstract readonly name: string;
  abstract readonly planet: string;
  abstract readonly lootTable: string;
  abstract readonly trophy: string;
  readonly phases: number = 1;

  phase = 1;
  status: FightStatus = 'waiting';
  /** Seconds since the fight began. */
  time = 0;
  note = '';
  invulnerable = false;
  coreProgress = 0;
  /** role -> enemy */
  readonly parts = new Map<string, Enemy>();
  /** Summoned adds, removed when the fight ends. */
  readonly adds = new Set<Enemy>();
  protected readonly downIds = new Set<string>();
  protected readonly shieldIds = new Set<string>();
  protected host!: FightHost;
  private pins = new Map<string, THREE.Vector3>();
  /** Set by a subclass when the boss is beaten; the director pays out. */
  wonAt: THREE.Vector3 | null = null;

  constructor(readonly id: string, readonly centre: THREE.Vector3, readonly radius = 24) {}

  // ------------------------------------------------------------------ lifecycle (director calls these)

  begin(host: FightHost): void {
    this.host = host;
    this.status = 'active';
    this.time = 0;
    this.phase = 1;
    this.note = '';
    this.invulnerable = false;
    this.coreProgress = 0;
    this.wonAt = null;
    this.parts.clear();
    this.adds.clear();
    this.downIds.clear();
    this.shieldIds.clear();
    this.pins.clear();
    this.spawn();
  }

  /** Host step while active. */
  step(dt: number, players: BossPlayer[]): void {
    this.time += dt;
    for (const [id, p] of this.pins) {
      const e = this.host.mgr.get(id);
      if (!e || e.isDead) { this.pins.delete(id); continue; }
      e.position.copy(p);
      e.velocity.set(0, 0, 0);
    }
    this.tick(dt, players);
  }

  /** Remove every part and add (reset or after a win). */
  teardown(): void {
    for (const e of [...this.parts.values(), ...this.adds]) if (!e.isDead) rawKill(e.health, 'boss-reset');
    this.parts.clear();
    this.adds.clear();
    this.downIds.clear();
    this.shieldIds.clear();
    this.pins.clear();
  }

  /** Player count changed mid-fight: rescale every part, keeping its HP fraction. */
  rescale(from: number, to: number): void {
    const k = bossHpScale(to) / bossHpScale(from);
    if (k === 1) return;
    for (const e of this.parts.values()) {
      if (e.isDead || e.health.maxHp <= 1) continue;
      const frac = e.health.hp / e.health.maxHp;
      e.health.setState({ hp: Math.max(1, Math.round(e.health.maxHp * k * frac)), maxHp: Math.round(e.health.maxHp * k), dead: false });
    }
  }

  // ------------------------------------------------------------------ subclass API

  protected abstract spawn(): void;
  protected abstract tick(dt: number, players: BossPlayer[]): void;
  /** The main bar. */
  abstract health(): { hp: number; maxHp: number };
  /** Extra bars (twins). */
  partBars(): BossHealthView['parts'] {
    return [];
  }

  /** Spawn a part with boss HP scaling (or a fixed `hp`). */
  protected spawnPart(role: string, defId: string, at: THREE.Vector3, hp?: number): Enemy {
    const def = getEnemyDef(defId);
    const e = this.host.mgr.spawn(defId, at, { noScaling: true });
    const max = hp ?? Math.round((def?.hp ?? 100) * bossHpScale(this.host.playerCount));
    e.health.setMaxHp(max, true);
    this.parts.set(role, e);
    return e;
  }

  protected spawnAdds(defId: string, at: THREE.Vector3, baseCount: number): Enemy[] {
    const list = this.host.mgr.spawnGroup(defId, at, baseCount, { groupId: `${this.id}:adds:${Math.floor(this.time)}` });
    for (const e of list) this.adds.add(e);
    return list;
  }

  protected part(role: string): Enemy | undefined {
    const e = this.parts.get(role);
    return e && !e.isDead ? e : undefined;
  }

  /** Hold an enemy in place (knocked down, a pylon, a weak spot you move yourself). */
  protected pin(e: Enemy, at: THREE.Vector3 = e.position): void {
    this.pins.set(e.id, at.clone());
  }

  protected unpin(e: Enemy): void {
    this.pins.delete(e.id);
  }

  /** Stop an enemy from attacking this step. */
  protected disarm(e: Enemy): void {
    e.attackCooldown = Math.max(e.attackCooldown, 1);
    e.windup = 0;
  }

  protected setDown(e: Enemy, down: boolean): void {
    if (down) this.downIds.add(e.id);
    else this.downIds.delete(e.id);
  }

  protected setShield(e: Enemy, on: boolean): void {
    if (on) this.shieldIds.add(e.id);
    else this.shieldIds.delete(e.id);
  }

  protected setPhase(phase: number, layout?: string): void {
    if (phase === this.phase) return;
    this.phase = phase;
    this.host.emit('bosses:phaseChanged', { fightId: this.id, bossId: this.bossId, phase, phases: this.phases });
    if (layout) this.host.emit('bosses:arenaChanged', { fightId: this.id, bossId: this.bossId, phase, layout });
  }

  protected say(text: string, kind: 'info' | 'warn' | 'good' = 'info'): void {
    this.host.emit('bosses:message', { fightId: this.id, text, kind });
  }

  protected win(at: THREE.Vector3): void {
    if (this.status !== 'active') return;
    this.status = 'won';
    this.wonAt = at.clone();
  }

  /** Living players, nearest first, from a point. */
  protected alive(players: BossPlayer[], from?: THREE.Vector3): BossPlayer[] {
    const list = players.filter((p) => !p.down);
    if (from) list.sort((a, b) => dist2(a.position, from) - dist2(b.position, from));
    return list;
  }

  wire(): BossWire {
    const h = this.health();
    return {
      id: this.id,
      kind: this.kind,
      bossId: this.bossId,
      name: this.name,
      status: this.status,
      phase: this.phase,
      phases: this.phases,
      hp: Math.ceil(h.hp),
      maxHp: Math.round(h.maxHp),
      inv: this.invulnerable,
      note: this.note,
      parts: this.partBars().map((p) => ({ ...p, hp: Math.ceil(p.hp), maxHp: Math.round(p.maxHp) })),
      down: [...this.downIds],
      shield: [...this.shieldIds],
      core: Math.round(this.coreProgress * 100) / 100,
      cx: this.centre.x,
      cz: this.centre.z,
      r: this.radius,
    };
  }
}

export function dist2(a: { x: number; z: number }, b: { x: number; z: number }): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}
