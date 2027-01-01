import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { defs } from '../data';
import type { ObjectiveChainDef } from '../data/types';
import { net, type Json } from '../net';
import { spawnEnemy, type Vec3Like } from '../enemies';
import { registerSaveable } from '../save';
import type { ObjectiveStageView } from '../ui/events';
import '../ui/events';
import { registerObjectiveChains, type Stage } from './chains';
import './events';

export interface ObjectiveZone {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface ObjectiveRunnerOptions {
  /** Chain def id. Default 'chain.thessa.m1'. */
  chain?: string;
  /** Living crew (for defend zones and the conquest reward spot). */
  crew?: () => Array<{ id: string; position: Vec3Like }>;
  /** Defend zones and boss spawn spots by target id. Missing zones default to the origin, 8 m. */
  zones?: Record<string, ObjectiveZone>;
  /** Register with save/ as 'objectives'. Default true. */
  save?: boolean;
}

/** Plain JSON progress for save/. */
export interface ObjectiveState {
  [k: string]: Json;
  chain: string;
  stage: number;
  checkpoint: number;
  progress: { [targetId: string]: number };
  done: boolean;
}

const NET_UI = 'objectives:ui';

/**
 * Host-authoritative objective chain runner. Stages reveal one at a time: the HUD's objective
 * panel (`ui:objectiveChain`, `ui:objectiveProgress`) only hears about the next stage once the
 * current one is complete. Progress comes from bus events (kills, pickups, puzzles, vaults, NPC
 * quests, defend zones); crew wipes reset to the last checkpoint; the last stage emits
 * `objectives:planetConquered`. Call `linkUi()` on every machine and `update(dt)` everywhere.
 */
export class ObjectiveRunner {
  chainId: string;
  crew: () => Array<{ id: string; position: Vec3Like }>;
  zones: Record<string, ObjectiveZone>;
  private stage = 0;
  private checkpoint = 0;
  private progress = new Map<string, number>();
  private done = false;
  private started = false;
  private defendWave = 0;
  private carrier: string | null = null;
  /** Puzzle ids already counted this stage (content/ also relays some as objectives:puzzleSolved). */
  private solved = new Set<string>();
  private offs: Array<() => void> = [];

  constructor(opts: ObjectiveRunnerOptions = {}) {
    registerObjectiveChains();
    this.chainId = opts.chain ?? 'chain.thessa.m1';
    this.crew = opts.crew ?? (() => []);
    this.zones = opts.zones ?? {};
    const c = (id: string, n = 1) => this.credit(id, n);
    this.offs.push(
      bus.on('objectives:credit', ({ targetId, count }) => c(targetId, count)),
      bus.on('objectives:collected', ({ itemId, count }) => { c(itemId, count); if (this.carrier) this.setCarrier(null, null); }),
      bus.on('objectives:carryStart', ({ itemId, by }) => { if (this.current?.carry && this.wants(itemId)) this.setCarrier(by, itemId); }),
      bus.on('objectives:interacted', ({ targetId }) => c(targetId)),
      bus.on('objectives:reached', ({ poiId }) => c(poiId)),
      bus.on('objectives:puzzleSolved', ({ id }) => this.puzzle(id)),
      // Co-op puzzles (W7) and help-NPC quests (W9) report with their own events.
      bus.on('puzzles:solved', ({ id, tag }) => this.puzzle(id, tag)),
      bus.on('npcs:questDone', ({ id, type }) => { c(id); c(`npcQuest.${type}`); c('npcQuest.any'); }),
      bus.on('objectives:bossKilled', ({ id }) => c(id)),
      bus.on('objectives:npcQuestDone', ({ id }) => c(id)),
      bus.on('enemies:enemyKilled', ({ defId }) => c(defId)),
      bus.on('dungeons:puzzleSolved', ({ roomId }) => this.puzzle(roomId)),
      bus.on('dungeons:vaultOpened', ({ dungeonId }) => { c(dungeonId); c('dungeon.any'); }),
      bus.on('combat:crewWiped', () => this.wipe()),
      bus.on('net:peerJoined', () => this.publish()),
      bus.on('save:loaded', ({ version }) => { if (version === 0) this.start(); }),
    );
    if (opts.save ?? true) this.offs.push(registerSaveable('objectives', () => this.getState(), (s) => this.setState(s as ObjectiveState)));
  }

  get isHost(): boolean {
    return net.isAuthority;
  }

  get chain(): ObjectiveChainDef {
    return defs.get('chain', this.chainId);
  }

  get current(): Stage | null {
    return this.done ? null : ((this.chain.stages[this.stage] as Stage | undefined) ?? null);
  }

  get stageIndex(): number {
    return this.stage;
  }

  get isDone(): boolean {
    return this.done;
  }

  /** Relay host UI events to everyone. Call once per scene on every machine. */
  linkUi(): () => void {
    const off = net.onEvent(NET_UI, (p) => {
      const m = p as { k: string; d: Json };
      const d = m.d as never;
      switch (m.k) {
        case 'chain': bus.emit('ui:objectiveChain', d); break;
        case 'progress': bus.emit('ui:objectiveProgress', d); break;
        case 'started': bus.emit('objectives:stageStarted', d); break;
        case 'completed': bus.emit('objectives:stageCompleted', d); break;
        case 'reset': bus.emit('objectives:checkpointReset', d); break;
        case 'conquered': bus.emit('objectives:planetConquered', d); break;
        case 'toast': bus.emit('ui:toast', d); break;
      }
    });
    this.offs.push(off);
    return off;
  }

  private send(k: string, d: Json): void {
    if (this.isHost) net.broadcast(NET_UI, { k, d });
  }

  /** Host: (re)start the chain from stage 1. */
  start(chainId = this.chainId): void {
    if (!this.isHost) return;
    this.chainId = chainId;
    this.stage = 0;
    this.checkpoint = 0;
    this.done = false;
    this.started = true;
    this.enterStage();
  }

  private wants(targetId: string): boolean {
    return !!this.current?.targets.some((t) => t.id === targetId);
  }

  /** Host: add progress toward a target of the current stage. Ignored if the stage doesn't use it. */
  credit(targetId: string, count = 1): void {
    const s = this.current;
    if (!this.isHost || !this.started || !s || s.type === 'defend') return;
    const t = s.targets.find((x) => x.id === targetId);
    if (!t) return;
    const have = Math.min(t.count, (this.progress.get(t.id) ?? 0) + count);
    if (have === this.progress.get(t.id)) return;
    this.progress.set(t.id, have);
    this.send('progress', { taskId: t.id, have });
    this.checkDone();
  }

  /** A puzzle counts once per stage, whichever event reports it: by id, by tag, and for `puzzle.any`. */
  private puzzle(id: string, tag?: string): void {
    if (!this.isHost || this.solved.has(id)) return;
    this.solved.add(id);
    this.credit(id);
    if (tag) this.credit(`puzzle.tag.${tag}`);
    this.credit('puzzle.any');
  }

  private checkDone(): void {
    const s = this.current;
    if (!s || !s.targets.every((t) => (this.progress.get(t.id) ?? 0) >= t.count)) return;
    const index = this.stage;
    this.send('completed', { chain: this.chainId, stageId: s.id, index, checkpoint: s.checkpoint });
    this.send('toast', { text: `Objective complete: ${s.title}`, kind: 'good' });
    this.stage++;
    if (s.checkpoint) this.checkpoint = this.stage;
    if (this.stage >= this.chain.stages.length) this.conquer();
    else this.enterStage();
    bus.emit('save:request', { reason: 'stage' });
  }

  private enterStage(): void {
    const s = this.current;
    this.progress.clear();
    this.solved.clear();
    this.defendWave = 0;
    this.setCarrier(null, null);
    if (!s) return;
    for (const t of s.targets) this.progress.set(t.id, 0);
    this.publish();
    this.send('started', { chain: this.chainId, stageId: s.id, index: this.stage, type: s.type, goonChance: s.goonChance ?? 0 });
    if (s.type === 'boss' && this.isHost) {
      const t = s.targets[0]!;
      const z = this.zone(t.id);
      try {
        spawnEnemy(s.bossEnemy ?? t.id, new THREE.Vector3(z.x, z.y, z.z), { noScaling: false });
      } catch (err) {
        console.warn('[objectives] boss spawn failed', err);
      }
    }
  }

  private conquer(): void {
    const chain = this.chain;
    this.done = true;
    this.publish();
    const c = this.crewCentre();
    const at = { x: c.x, y: c.y, z: c.z };
    this.send('conquered', { planet: chain.planet, chain: chain.id, reward: chain.reward, at });
    this.send('toast', { text: `${defs.tryGet('planet', chain.planet)?.name ?? chain.planet} conquered!`, kind: 'good', ms: 5000 });
    bus.emit('loot:roll', { table: chain.reward, point: [at.x, at.y, at.z], source: 'conquest' });
  }

  private wipe(): void {
    if (!this.isHost || !this.started || this.done) return;
    this.stage = this.checkpoint;
    this.enterStage();
    const s = this.current;
    if (s) this.send('reset', { chain: this.chainId, stageId: s.id, index: this.stage });
    this.send('toast', { text: 'Crew wiped. Back to the last checkpoint.', kind: 'bad' });
  }

  private setCarrier(playerId: string | null, itemId: string | null): void {
    if (this.carrier === playerId) return;
    this.carrier = playerId;
    if (this.isHost) bus.emit('objectives:carrier', { playerId, itemId, speedMult: playerId ? 0.5 : 1, canShoot: !playerId });
  }

  zone(id: string): ObjectiveZone {
    return this.zones[id] ?? { x: 0, y: 0, z: 0, radius: 8 };
  }

  private crewCentre(): THREE.Vector3 {
    const crew = this.crew();
    const v = new THREE.Vector3();
    for (const m of crew) v.add(new THREE.Vector3(m.position.x, m.position.y, m.position.z));
    return crew.length ? v.divideScalar(crew.length) : v;
  }

  /** The panel's view: only the current stage, finished stages by title. */
  view(): { planet: string; chainName: string; progress: number; current: ObjectiveStageView | null; done: Array<{ id: string; title: string }> } {
    const chain = this.chain;
    const s = this.current;
    const n = chain.stages.length;
    let frac = 0;
    if (s) {
      const need = s.targets.reduce((a, t) => a + t.count, 0);
      const have = s.targets.reduce((a, t) => a + Math.min(t.count, this.progress.get(t.id) ?? 0), 0);
      frac = need ? have / need : 0;
    }
    return {
      planet: defs.tryGet('planet', chain.planet)?.name ?? chain.planet,
      chainName: chain.name,
      progress: this.done ? 1 : (this.stage + frac) / n,
      current: s ? { id: s.id, title: s.title, reveal: s.reveal, tasks: s.targets.map((t) => ({ id: t.id, label: t.label ?? t.id, have: Math.floor(this.progress.get(t.id) ?? 0), need: t.count })) } : null,
      done: chain.stages.slice(0, this.done ? n : this.stage).map((x) => ({ id: x.id, title: x.title })),
    };
  }

  /** Host: send the full panel state (stage changes, late joiners, loads). */
  publish(): void {
    if (!this.started) return;
    this.send('chain', this.view() as unknown as Json);
  }

  update(dt: number): void {
    const s = this.current;
    if (!this.isHost || !this.started || !s || s.type !== 'defend') return;
    // Defend: the timer charges while anyone stands in the zone; waves arrive every defendEvery s.
    const t = s.targets[0]!;
    const z = this.zone(t.id);
    const inZone = this.crew().some((m) => Math.hypot(m.position.x - z.x, m.position.z - z.z) <= z.radius);
    const before = this.progress.get(t.id) ?? 0;
    const now = Math.min(t.count, before + (inZone ? dt : 0));
    this.progress.set(t.id, now);
    if (Math.floor(now) !== Math.floor(before)) this.send('progress', { taskId: t.id, have: Math.floor(now) });
    const every = s.defendEvery ?? 15;
    const wave = Math.floor(now / every);
    if (now < t.count && wave >= this.defendWave) {
      this.defendWave = wave + 1;
      const list = s.defendEnemies ?? ['pirate_gunner'];
      const crew = this.crew();
      list.forEach((id, i) => {
        const a = (i / list.length) * Math.PI * 2 + wave;
        try {
          spawnEnemy(id, new THREE.Vector3(z.x + Math.sin(a) * (z.radius + 14), z.y, z.z + Math.cos(a) * (z.radius + 14)), { targetId: crew[i % Math.max(1, crew.length)]?.id });
        } catch (err) {
          console.warn('[objectives] defend spawn failed', err);
        }
      });
    }
    if (now >= t.count) this.checkDone();
  }

  getState(): ObjectiveState {
    return { chain: this.chainId, stage: this.stage, checkpoint: this.checkpoint, progress: Object.fromEntries(this.progress), done: this.done };
  }

  setState(s: ObjectiveState): void {
    if (!s || typeof s.stage !== 'number') return;
    this.chainId = s.chain;
    this.stage = s.stage;
    this.checkpoint = s.checkpoint;
    this.done = s.done;
    this.started = true;
    this.progress = new Map(Object.entries(s.progress ?? {}));
    this.defendWave = 0;
    this.publish();
    const cur = this.current;
    if (cur) this.send('started', { chain: this.chainId, stageId: cur.id, index: this.stage, type: cur.type, goonChance: 0 });
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
  }
}
