import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { defs } from '../data';
import type { GoonWaveDef } from '../data/types';
import { net, type Json } from '../net';
import { enemies, spawnEnemy, type Vec3Like } from '../enemies';
import type { CombatSystem } from '../combat/CombatSystem';
import { GOON, MOTHER_BROOD_CAP, MOTHER_SPAWN_EVERY, POPPER_DAMAGE, POPPER_RADIUS, BRUTE_KNOCKBACK, registerGoonDefs } from './defs';
import type { GoonPressureReason, GoonTrigger } from './events';
import './events';

/** Timings and weights. All times in seconds. `fast()` shrinks them for test scenes. */
export interface GoonRules {
  /** No attacks this long after landing. */
  landingGrace: number;
  /** No attacks this long after the last one ended. */
  cooldown: number;
  /** No attacks this long after a crew wipe. */
  afterWipe: number;
  /** Warning lead time before goons spawn. */
  warning: number;
  /** Pressure that starts an attack. */
  threshold: number;
  /** Pressure lost per second. */
  decay: number;
  /** Pressure per second while every player stands within `idleRadius` of where they were `idleAfter` s ago. */
  idlePerSecond: number;
  idleAfter: number;
  idleRadius: number;
  /** Chance per minute of a random attack once quiet-time rules allow one. */
  randomPerMinute: number;
  /** Pressure per source. */
  weights: Record<GoonPressureReason, number>;
  /** Spawn ring around the crew (metres). */
  spawnMin: number;
  spawnMax: number;
}

export const DEFAULT_GOON_RULES: GoonRules = {
  landingGrace: 180,
  cooldown: 240,
  afterWipe: 60,
  warning: 5,
  threshold: 100,
  decay: 0.4,
  idlePerSecond: 1.2,
  idleAfter: 25,
  idleRadius: 4,
  randomPerMinute: 0.08,
  weights: { loot: 14, build: 6, trap: 30, loud: 0.6, explosion: 8, idle: 1, random: 0, other: 10 },
  spawnMin: 16,
  spawnMax: 24,
};

/** Rules with every quiet time cut to a few seconds, for `?scene=goons`. */
export function fastGoonRules(): GoonRules {
  return { ...DEFAULT_GOON_RULES, landingGrace: 5, cooldown: 8, afterWipe: 5, idleAfter: 8, randomPerMinute: 3 };
}

export interface GoonCrewMember {
  id: string;
  position: Vec3Like;
}

export interface GoonDirectorOptions {
  /** Goon wave def id (from src/data/). Default 'goonwave.thessa'. */
  waveDef?: string;
  rules?: GoonRules;
  /** Living crew members. Used for spawn placement, idle pressure and player-count scaling. */
  crew?: () => GoonCrewMember[];
  /** When given, popper bursts damage players through combat. */
  combat?: CombatSystem;
  /** Random source (tests). */
  rng?: () => number;
}

type Phase = 'idle' | 'warning' | 'active';

interface AttackRun {
  trigger: GoonTrigger;
  big: boolean;
  wave: number;
  waves: number;
  alive: Set<string>;
  total: number;
  motherId: string | null;
  motherTimer: number;
  brood: Set<string>;
  between: number;
  anyDowned: boolean;
  centre: THREE.Vector3;
}

/** Plain JSON snapshot for save/ (pressure and timers; a live attack is not resumed). */
export interface GoonDirectorState {
  [k: string]: Json;
  pressure: number;
  sinceLanding: number;
  sinceAttack: number;
  sinceWipe: number;
}

const NEVER = 1e9;
const NET_UI = 'goons:ui';

/**
 * Host-run goon attack director. Pressure rises from `goons:pressure` events, loud combat,
 * standing still and random chance; crossing the threshold (or a `goons:force`) starts an attack:
 * a ~5 s warning, then waves from a `GoonWaveDef`, scaled for 1 to 6 players. It drives the HUD's
 * GOON ATTACK meter with `ui:goonMeter` / `ui:goonCleared`, relayed to every client through
 * `net.broadcast`, so call `linkUi()` on every machine and `update(dt)` everywhere (it no-ops on clients).
 */
export class GoonDirector {
  rules: GoonRules;
  waveDefId: string;
  crew: () => GoonCrewMember[];
  combat: CombatSystem | null;
  pressure = 0;
  private phase: Phase = 'idle';
  private warnLeft = 0;
  private pending: { trigger: GoonTrigger; big: boolean; centre: THREE.Vector3 } | null = null;
  private run: AttackRun | null = null;
  private sinceLanding = 0;
  private sinceAttack = NEVER;
  private sinceWipe = NEVER;
  private bossFight = false;
  private idleAnchor = new Map<string, { p: THREE.Vector3; t: number }>();
  private rng: () => number;
  private offs: Array<() => void> = [];

  constructor(opts: GoonDirectorOptions = {}) {
    registerGoonDefs();
    this.rules = opts.rules ?? DEFAULT_GOON_RULES;
    this.waveDefId = opts.waveDef ?? 'goonwave.thessa';
    this.crew = opts.crew ?? (() => []);
    this.combat = opts.combat ?? null;
    this.rng = opts.rng ?? Math.random;
    this.offs.push(
      bus.on('goons:pressure', ({ amount, reason }) => this.addPressure(reason, amount)),
      bus.on('goons:force', ({ trigger, big, at }) => this.force(trigger, !!big, at)),
      bus.on('goons:landed', () => { this.sinceLanding = 0; this.pressure = 0; }),
      bus.on('goons:bossFight', ({ active }) => { this.bossFight = active; }),
      bus.on('combat:crewWiped', () => this.onWipe()),
      bus.on('combat:downed', () => { if (this.run) this.run.anyDowned = true; }),
      bus.on('combat:hit', (h) => { if (this.isHost && this.crew().some((c) => c.id === h.shooter)) this.addPressure('loud', 1); }),
      bus.on('combat:projectile', () => this.addPressure('explosion', 1)),
      bus.on('enemies:enemyKilled', (k) => this.onKilled(k.enemyId, k.defId, k.position)),
      bus.on('enemies:despawned', ({ enemyId }) => this.forget(enemyId)),
      bus.on('enemies:attack', (a) => this.onGoonAttack(a.defId, a.targetId, a.hit, a.from, a.to)),
      // Other folders' goon triggers: crash landings, dungeon traps and vaults, colony building,
      // and objective stages with a goon chance.
      bus.on('landing:goonPressure', ({ amount, forceAttack, at }) => {
        if (forceAttack) this.force('crash', false, v3(at));
        else this.addPressure('other', amount / (this.rules.weights.other || 1));
      }),
      bus.on('dungeons:goonPressure', ({ amount }) => this.addPressure('trap', amount / (this.rules.weights.trap || 1))),
      bus.on('dungeons:goonAttack', ({ point }) => this.force('trap', false, v3(point))),
      bus.on('dungeons:vaultOpened', ({ point }) => this.force('vault', true, v3(point))),
      bus.on('building:goonPressure', ({ amount }) => this.addPressure('build', amount / (this.rules.weights.build || 1))),
      bus.on('objectives:stageStarted', ({ goonChance }) => {
        if (this.isHost && goonChance > 0 && this.rng() < goonChance) this.stageAttackPending = true;
      }),
    );
  }

  /** An objective stage rolled a goon attack; it starts as soon as the quiet time allows. */
  private stageAttackPending = false;

  get isHost(): boolean {
    return net.isAuthority;
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  get def(): GoonWaveDef {
    return defs.get('goonWave', this.waveDefId);
  }

  /** Seconds before quiet-time rules allow a pressure or random attack (0 = allowed now). */
  quietLeft(): number {
    if (this.bossFight) return Infinity;
    const r = this.rules;
    return Math.max(0, r.landingGrace - this.sinceLanding, r.cooldown - this.sinceAttack, r.afterWipe - this.sinceWipe);
  }

  /** Relay host UI events to everyone. Call once per scene on every machine. */
  linkUi(): () => void {
    const off = net.onEvent(NET_UI, (p) => {
      const m = p as { k: string; d: Json };
      switch (m.k) {
        case 'meter': bus.emit('ui:goonMeter', m.d as unknown as { active: boolean; left: number; total: number; wave?: number; waves?: number }); break;
        case 'cleared': bus.emit('ui:goonCleared', {}); break;
        case 'warning': bus.emit('goons:warning', m.d as unknown as { at: Vec3Like; seconds: number; big: boolean; trigger: GoonTrigger }); break;
        case 'waveStarted': bus.emit('goons:waveStarted', m.d as unknown as { wave: number; waves: number; total: number; big: boolean }); break;
        case 'waveCleared': bus.emit('goons:waveCleared', m.d as unknown as { wave: number; waves: number }); break;
        case 'ended': bus.emit('goons:attackEnded', m.d as unknown as { cleared: boolean; cleanSweep: boolean; waves: number }); break;
        case 'burst': bus.emit('goons:popperBurst', m.d as unknown as { at: Vec3Like; radius: number; damage: number }); break;
        case 'toast': bus.emit('ui:toast', m.d as unknown as { text: string; kind?: 'info' | 'good' | 'warn' | 'bad' }); break;
      }
    });
    this.offs.push(off);
    return off;
  }

  private send(k: string, d: Json = null): void {
    if (this.isHost) net.broadcast(NET_UI, { k, d });
  }

  addPressure(reason: GoonPressureReason, amount = 1): void {
    if (!this.isHost || this.phase !== 'idle') return;
    this.pressure += amount * (this.rules.weights[reason] ?? 1);
  }

  /** Start an attack now, skipping the quiet-time rules (vault, crash, always-trigger traps). */
  force(trigger: GoonTrigger, big = false, at?: Vec3Like): boolean {
    if (!this.isHost || this.phase !== 'idle') return false;
    this.begin(trigger, big, at);
    return true;
  }

  update(dt: number): void {
    if (!this.isHost) return;
    this.sinceLanding += dt;
    this.sinceAttack += dt;
    this.sinceWipe += dt;
    enemies.setPlayerCount(Math.max(1, this.crew().length));
    if (this.phase === 'idle') this.tickIdle(dt);
    else if (this.phase === 'warning') {
      this.warnLeft -= dt;
      if (this.warnLeft <= 0 && this.pending) this.startRun();
    } else this.tickRun(dt);
  }

  private tickIdle(dt: number): void {
    const r = this.rules;
    this.pressure = Math.max(0, this.pressure - r.decay * dt);
    // Standing in one spot too long.
    const crew = this.crew();
    if (crew.length) {
      let allIdle = true;
      for (const c of crew) {
        const a = this.idleAnchor.get(c.id);
        const p = new THREE.Vector3(c.position.x, c.position.y, c.position.z);
        if (!a || a.p.distanceTo(p) > r.idleRadius) { this.idleAnchor.set(c.id, { p, t: 0 }); allIdle = false; }
        else if ((a.t += dt) < r.idleAfter) allIdle = false;
      }
      if (allIdle) this.pressure += r.idlePerSecond * dt * r.weights.idle;
    }
    if (this.quietLeft() > 0) return;
    if (this.stageAttackPending) {
      this.stageAttackPending = false;
      this.begin('random', false);
    } else if (this.pressure >= r.threshold) this.begin('pressure', false);
    else if (this.rng() < (r.randomPerMinute / 60) * dt) this.begin('random', false);
  }

  /** Centre of the crew, or the origin. */
  private crewCentre(): THREE.Vector3 {
    const crew = this.crew();
    const c = new THREE.Vector3();
    for (const m of crew) c.add(new THREE.Vector3(m.position.x, m.position.y, m.position.z));
    return crew.length ? c.divideScalar(crew.length) : c;
  }

  private begin(trigger: GoonTrigger, big: boolean, at?: Vec3Like): void {
    const centre = at ? new THREE.Vector3(at.x, at.y, at.z) : this.crewCentre();
    this.phase = 'warning';
    this.warnLeft = this.rules.warning;
    this.pending = { trigger, big, centre };
    this.pressure = 0;
    const d = { at: { x: centre.x, y: centre.y, z: centre.z }, seconds: this.rules.warning, big, trigger };
    this.send('warning', d);
  }

  private startRun(): void {
    const p = this.pending!;
    this.pending = null;
    const def = this.def;
    // Pressure and random attacks are short; forced and big attacks run every wave.
    const waves = p.big || ['vault', 'crash', 'trap', 'debug'].includes(p.trigger) ? def.waves.length : Math.min(2, def.waves.length);
    this.run = {
      trigger: p.trigger, big: p.big, wave: 0, waves, alive: new Set(), total: 0,
      motherId: null, motherTimer: 0, brood: new Set(), between: 0, anyDowned: false, centre: p.centre,
    };
    this.phase = 'active';
    this.spawnWave();
  }

  /** Goon count for this many players: base × (1 + perPlayerScale × (players − 1)). */
  scaledCount(base: number, players = Math.max(1, this.crew().length)): number {
    const n = Math.min(6, Math.max(1, players));
    return Math.max(1, Math.round(base * (1 + this.def.perPlayerScale * (n - 1))));
  }

  private spawnWave(): void {
    const run = this.run!;
    const w = this.def.waves[run.wave]!;
    const list: string[] = [];
    for (const g of w.goons) for (let i = 0; i < this.scaledCount(g.count); i++) list.push(g.enemy);
    if (run.wave >= 1) for (let i = 0; i < this.scaledCount(2); i++) list.push(GOON.popper);
    const last = run.wave === run.waves - 1;
    if (run.big && last) list.push(GOON.mother);
    const centre = this.crewCentre().lengthSq() > 0 ? this.crewCentre() : run.centre;
    const crew = this.crew();
    for (let i = 0; i < list.length; i++) {
      const defId = list[i]!;
      const e = spawnEnemy(defId, this.ringPoint(centre, i, list.length), {
        groupId: `goons-${run.wave}`,
        noScaling: defId === GOON.mother,
        targetId: crew.length ? crew[i % crew.length]!.id : undefined,
      });
      run.alive.add(e.id);
      if (defId === GOON.mother) run.motherId = e.id;
    }
    run.total = run.alive.size;
    this.send('waveStarted', { wave: run.wave + 1, waves: run.waves, total: run.total, big: run.big });
    this.meter();
  }

  private ringPoint(c: THREE.Vector3, i: number, n: number): THREE.Vector3 {
    const r = this.rules;
    const a = (i / Math.max(1, n)) * Math.PI * 2 + this.rng() * 0.6;
    const d = r.spawnMin + this.rng() * (r.spawnMax - r.spawnMin);
    return new THREE.Vector3(c.x + Math.sin(a) * d, c.y, c.z + Math.cos(a) * d);
  }

  private tickRun(dt: number): void {
    const run = this.run!;
    if (run.between > 0) {
      run.between -= dt;
      if (run.between <= 0) this.spawnWave();
      return;
    }
    if (run.motherId) {
      run.motherTimer += dt;
      for (const id of run.brood) if (!run.alive.has(id)) run.brood.delete(id);
      if (run.motherTimer >= MOTHER_SPAWN_EVERY && run.brood.size < MOTHER_BROOD_CAP) {
        run.motherTimer = 0;
        const m = enemies.get(run.motherId);
        if (m) {
          const crew = this.crew();
          for (let i = 0; i < 2; i++) {
            const e = spawnEnemy(GOON.goonling, m.position.clone().add(new THREE.Vector3(this.rng() * 4 - 2, 0, this.rng() * 4 - 2)), {
              groupId: `goons-${run.wave}`, targetId: crew.length ? crew[Math.floor(this.rng() * crew.length)]!.id : undefined,
            });
            run.alive.add(e.id);
            run.brood.add(e.id);
            run.total++;
          }
          this.meter();
        }
      }
    }
  }

  private meter(): void {
    const run = this.run;
    if (!run) { this.send('meter', { active: false, left: 0, total: 0 }); return; }
    this.send('meter', { active: true, left: run.alive.size, total: run.total, wave: run.wave + 1, waves: run.waves });
  }

  private onKilled(id: string, defId: string, at: Vec3Like): void {
    const run = this.run;
    if (!this.isHost || !run || !run.alive.has(id)) return;
    run.alive.delete(id);
    if (defId === GOON.popper) this.burst(at);
    if (id === run.motherId) {
      // The Mother's death ends the wave early: her brood and the rest of the wave burst.
      run.motherId = null;
      const rest = [...run.alive];
      run.alive.clear();
      for (const other of rest) enemies.damage(other, 1e6, 'goon-mother-death');
      this.send('toast', { text: 'The Goon Mother is dead!', kind: 'good' });
    }
    this.meter();
    if (run.alive.size === 0) this.waveDone();
  }

  private forget(id: string): void {
    const run = this.run;
    if (!this.isHost || !run || !run.alive.has(id)) return;
    run.alive.delete(id);
    this.meter();
    if (run.alive.size === 0) this.waveDone();
  }

  private waveDone(): void {
    const run = this.run!;
    this.send('waveCleared', { wave: run.wave + 1, waves: run.waves });
    if (run.wave + 1 < run.waves) {
      run.wave++;
      run.between = this.def.waves[run.wave]?.delay ?? 3;
      this.send('meter', { active: true, left: 0, total: 1, wave: run.wave + 1, waves: run.waves });
      return;
    }
    this.finish(true);
  }

  private finish(cleared: boolean): void {
    const run = this.run!;
    const cleanSweep = cleared && !run.anyDowned;
    const at = this.crewCentre();
    const pos = { x: at.x, y: at.y, z: at.z };
    if (cleared) {
      bus.emit('goons:reward', { lootTable: this.def.lootTable, at: pos, reason: 'clear' });
      if (cleanSweep) bus.emit('goons:reward', { lootTable: this.def.lootTable, at: pos, reason: 'cleanSweep' });
      this.send('cleared');
      this.send('toast', { text: cleanSweep ? 'Clean sweep! Bonus crate and extra loot.' : 'Goons cleared. Bonus crate dropped.', kind: 'good' });
    } else {
      const rest = [...run.alive];
      run.alive.clear();
      for (const id of rest) enemies.damage(id, 1e6, 'goon-withdraw');
      this.send('meter', { active: false, left: 0, total: 0 });
      this.send('toast', { text: 'The goons withdraw.', kind: 'bad' });
    }
    this.send('ended', { cleared, cleanSweep, waves: run.waves });
    this.run = null;
    this.phase = 'idle';
    this.sinceAttack = 0;
    this.idleAnchor.clear();
  }

  private onWipe(): void {
    this.sinceWipe = 0;
    if (!this.isHost) return;
    if (this.phase === 'warning') { this.phase = 'idle'; this.pending = null; this.send('meter', { active: false, left: 0, total: 0 }); }
    else if (this.run) this.finish(false);
  }

  private burst(at: Vec3Like): void {
    this.send('burst', { at: { x: at.x, y: at.y, z: at.z }, radius: POPPER_RADIUS, damage: POPPER_DAMAGE });
    const combat = this.combat;
    if (!combat) return;
    const p = new THREE.Vector3(at.x, at.y, at.z);
    for (const t of combat.targets.all()) {
      if (!t.isPlayer || combat.isDead(t.id)) continue;
      const tp = t.position();
      const d = p.distanceTo(new THREE.Vector3(tp.x, tp.y, tp.z));
      if (d <= POPPER_RADIUS) combat.applyHit('popper-goon', 'Popper burst', t, POPPER_DAMAGE * (1 - d / (POPPER_RADIUS * 1.5)), 'none', new THREE.Vector3(tp.x, tp.y + 1, tp.z), false);
    }
  }

  private onGoonAttack(defId: string, targetId: string, hit: boolean, from: Vec3Like, to: Vec3Like): void {
    if (!this.isHost || !hit || defId !== GOON.brute) return;
    const dir = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    bus.emit('goons:knockback', { targetId, dir: { x: dir.x, y: 0, z: dir.z }, force: BRUTE_KNOCKBACK });
  }

  getState(): GoonDirectorState {
    return { pressure: this.pressure, sinceLanding: Math.min(this.sinceLanding, NEVER), sinceAttack: Math.min(this.sinceAttack, NEVER), sinceWipe: Math.min(this.sinceWipe, NEVER) };
  }

  setState(s: GoonDirectorState): void {
    this.pressure = s.pressure;
    this.sinceLanding = s.sinceLanding;
    this.sinceAttack = s.sinceAttack;
    this.sinceWipe = s.sinceWipe;
  }

  /** Stop an attack in progress without rewards (scene exit). */
  reset(): void {
    this.run = null;
    this.pending = null;
    this.phase = 'idle';
    this.pressure = 0;
    this.stageAttackPending = false;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
  }
}

function v3(p: [number, number, number] | undefined): Vec3Like | undefined {
  return p ? { x: p[0], y: p[1], z: p[2] } : undefined;
}
