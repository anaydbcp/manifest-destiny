import type { EntityWire, InputSample, Json } from './protocol';
import { NET_CONFIG } from './config';

/**
 * Anything that syncs over the network. The host's copy is the truth: its `getState()` goes out
 * in snapshots, and every client's copy gets `setState()` with what the host sent.
 */
export interface NetEntity<S extends Json = Json, I extends Json = Json> {
  /** Same on every machine. */
  readonly id: string;
  /** Which factory makes it on clients (see `EntityRegistry.define`). */
  readonly kind: string;
  /** Peer id of the player who controls it with inputs. Unset means the host controls it. */
  owner?: string;
  getState(): S;
  setState(state: S): void;
  /** Blend two states for smooth remote motion. Defaults to `lerpJson` (numbers blend, the rest snaps). */
  lerp?(a: S, b: S, t: number): S;
  /** Run one input step. Needed for owned entities: the host runs it for real, the owner's
   *  client runs it right away as a prediction. Must give the same result for the same input. */
  applyInput?(input: I, dt: number): void;
  /** Called when the entity is despawned or the session ends. */
  dispose?(): void;
}

export interface SpawnInit<S extends Json = Json> {
  id: string;
  kind: string;
  owner?: string;
  state: S;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EntityFactory<S extends Json = any> = (init: SpawnInit<S>) => NetEntity<S>;

/** Numbers blend, arrays and objects blend field by field, anything else takes `b`. */
export function lerpJson<T extends Json>(a: T, b: T, t: number): T {
  if (typeof a === 'number' && typeof b === 'number') return (a + (b - a) * t) as T;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.map((v, i) => lerpJson(v, b[i] as Json, t)) as T;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const out: { [k: string]: Json } = {};
    for (const k of Object.keys(b)) {
      const av = (a as { [k: string]: Json })[k];
      const bv = (b as { [k: string]: Json })[k] as Json;
      out[k] = av === undefined ? bv : lerpJson(av, bv, t);
    }
    return out as T;
  }
  return b;
}

/** Blend two angles in radians the short way round. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

interface Sample {
  t: number;
  s: Json;
}

interface Rec {
  entity: NetEntity;
  /** Made by `spawn` (clients create it from the snapshot) rather than `register`. */
  spawned: boolean;
  // host side
  lastSent?: string;
  lastSentAck?: number;
  queue: InputSample[];
  ack: number;
  // client side
  samples: Sample[];
}

/** What the registry needs from `Net`. */
export interface RegistryHost {
  readonly isHost: boolean;
  readonly isOnline: boolean;
  readonly selfId: string | null;
  sendInput(entityId: string, sample: InputSample): void;
}

/**
 * Networked entities. Use it through `net.entities`.
 *
 * - `define(kind, factory)` on every machine, so clients can build what the host spawns.
 * - `spawn(kind, init)` on the host for things that come and go (players, enemies, loot).
 * - `register(entity)` for things every machine creates itself with the same id (the ship).
 */
export class EntityRegistry {
  private recs = new Map<string, Rec>();
  private factories = new Map<string, EntityFactory>();
  private gone: string[] = [];
  /** States that arrived for registered ids before the local code registered them. */
  private early = new Map<string, { w: EntityWire; t: number }>();
  private nextId = 1;
  /** Client: pending (unacknowledged) inputs per owned entity, for replay after a correction. */
  private pending = new Map<string, InputSample[]>();
  private seq = 0;

  constructor(private net: RegistryHost) {}

  define<S extends Json>(kind: string, factory: EntityFactory<S>): void {
    this.factories.set(kind, factory as EntityFactory);
  }

  /** Host (or offline): create an entity with its kind's factory and sync it to everyone. */
  spawn<S extends Json>(kind: string, init: { id?: string; owner?: string; state: S }): NetEntity<S> {
    if (this.net.isOnline && !this.net.isHost) throw new Error('[net] only the host can spawn entities');
    const factory = this.factories.get(kind);
    if (!factory) throw new Error(`[net] no factory defined for kind "${kind}"`);
    const id = init.id ?? `${kind}#${this.nextId++}`;
    if (this.recs.has(id)) throw new Error(`[net] entity id "${id}" already exists`);
    const entity = factory({ id, kind, owner: init.owner, state: init.state });
    this.add(entity, true);
    return entity as NetEntity<S>;
  }

  /** Track an entity that this machine created itself (same id on every machine). */
  register(entity: NetEntity): void {
    const prev = this.recs.get(entity.id);
    if (prev?.spawned) throw new Error(`[net] entity id "${entity.id}" already exists`);
    // A scene entered again (or another scene using the same id, like 'ship:crew') replaces the
    // old registered copy instead of throwing. Registered entities are local, so no 'gone' is sent.
    if (prev) {
      this.recs.delete(entity.id);
      this.pending.delete(entity.id);
    }
    const rec = this.add(entity, false);
    const early = this.early.get(entity.id);
    if (early) {
      this.early.delete(entity.id);
      rec.samples.push({ t: early.t, s: early.w.s });
      entity.setState(early.w.s);
    }
  }

  /** Host: remove and tell clients. Anyone: stop tracking a registered entity. */
  despawn(id: string): void {
    const rec = this.recs.get(id);
    if (!rec) return;
    this.recs.delete(id);
    this.pending.delete(id);
    if (this.net.isHost) this.gone.push(id);
    rec.entity.dispose?.();
  }

  get(id: string): NetEntity | undefined {
    return this.recs.get(id)?.entity;
  }

  all(): NetEntity[] {
    return [...this.recs.values()].map((r) => r.entity);
  }

  ownedBy(peerId: string): NetEntity[] {
    return this.all().filter((e) => e.owner === peerId);
  }

  /** Dispose and forget everything (session ended, or the scene is torn down). */
  clear(): void {
    for (const rec of this.recs.values()) rec.entity.dispose?.();
    this.recs.clear();
    this.pending.clear();
    this.early.clear();
    this.gone = [];
  }

  /** Whether this machine should run `applyInput` for the entity itself right now. */
  private isLocalControl(e: NetEntity): boolean {
    if (!this.net.isOnline) return true;
    if (this.net.isHost) return !e.owner || e.owner === this.net.selfId;
    return e.owner === this.net.selfId;
  }

  /**
   * Feed one input step for an entity this player controls. Call it from your fixed `update(dt)`.
   * Host: applies it. Client: applies it now as a prediction and sends it to the host.
   */
  submitInput(id: string, input: Json, dt: number): void {
    const rec = this.recs.get(id);
    if (!rec) return;
    const e = rec.entity;
    if (!this.isLocalControl(e)) return;
    e.applyInput?.(input, dt);
    if (this.net.isOnline && !this.net.isHost) {
      const sample: InputSample = { seq: ++this.seq, dt, input };
      let list = this.pending.get(id);
      if (!list) this.pending.set(id, (list = []));
      list.push(sample);
      if (list.length > NET_CONFIG.maxPendingInputs) list.shift();
      this.net.sendInput(id, sample);
    }
  }

  // ---- host side -------------------------------------------------------------------------

  /** Host: inputs from a client for entities it owns. */
  receiveInputs(from: string, byEntity: Record<string, InputSample[]>): void {
    for (const [id, samples] of Object.entries(byEntity)) {
      const rec = this.recs.get(id);
      if (!rec || rec.entity.owner !== from || !Array.isArray(samples)) continue;
      for (const s of samples) {
        if (typeof s?.seq !== 'number' || s.seq <= rec.ack) continue;
        rec.queue.push({ seq: s.seq, dt: Math.min(Math.max(Number(s.dt) || 0, 0), 0.1), input: s.input });
      }
      if (rec.queue.length > 60) rec.queue.splice(0, rec.queue.length - 60);
    }
  }

  /** Host: apply queued client inputs, one step per tick (more if a client has fallen behind). */
  hostStep(): void {
    for (const rec of this.recs.values()) {
      if (!rec.queue.length || !rec.entity.applyInput) {
        rec.queue.length = 0;
        continue;
      }
      const n = rec.queue.length > 3 ? rec.queue.length - 2 : 1;
      for (const s of rec.queue.splice(0, n)) {
        rec.entity.applyInput(s.input, s.dt);
        rec.ack = s.seq;
      }
    }
  }

  /** Host: entities for the next snapshot (changed ones, or all when `full`). */
  buildSnapshot(full: boolean): { e: EntityWire[]; gone: string[] } {
    const out: EntityWire[] = [];
    for (const rec of this.recs.values()) {
      const s = rec.entity.getState();
      const json = JSON.stringify(s);
      const owned = !!rec.entity.owner;
      if (!full && json === rec.lastSent && (!owned || rec.ack === rec.lastSentAck)) continue;
      if (!full) {
        rec.lastSent = json;
        rec.lastSentAck = rec.ack;
      }
      const w: EntityWire = { id: rec.entity.id, kind: rec.spawned ? rec.entity.kind : '', s };
      if (rec.entity.owner) w.owner = rec.entity.owner;
      if (owned) w.ack = rec.ack;
      out.push(w);
    }
    const gone = full ? [] : this.gone;
    if (!full) this.gone = [];
    return { e: out, gone };
  }

  /** Host: a peer left, so entities it controlled now belong to nobody (the host). */
  releaseOwner(peerId: string): void {
    for (const rec of this.recs.values()) {
      if (rec.entity.owner === peerId) rec.queue.length = 0;
    }
  }

  // ---- client side -----------------------------------------------------------------------

  /** Client: apply a snapshot from the host. `t` is host time, already validated. */
  receiveSnapshot(t: number, list: EntityWire[], gone: string[] | undefined, snapInterval: number): void {
    for (const id of gone ?? []) this.despawn(id);
    for (const w of list) {
      if (!w || typeof w.id !== 'string') continue;
      let rec = this.recs.get(w.id);
      if (!rec) {
        const factory = w.kind ? this.factories.get(w.kind) : undefined;
        if (!factory) {
          // A registered entity the local code hasn't created yet, or an unknown kind.
          this.early.set(w.id, { w, t });
          continue;
        }
        const entity = factory({ id: w.id, kind: w.kind, owner: w.owner, state: w.s });
        rec = this.add(entity, true);
      }
      const e = rec.entity;
      if (w.owner !== e.owner) e.owner = w.owner;

      if (this.net.selfId && e.owner === this.net.selfId && e.applyInput) {
        // Our own predicted entity: take the host's state, then replay inputs it hasn't seen yet.
        const ack = typeof w.ack === 'number' ? w.ack : 0;
        const list2 = (this.pending.get(w.id) ?? []).filter((p) => p.seq > ack);
        this.pending.set(w.id, list2);
        e.setState(w.s);
        for (const p of list2) e.applyInput(p.input, p.dt);
        continue;
      }

      const last = rec.samples[rec.samples.length - 1];
      if (last && t - last.t > snapInterval * 2.5) {
        // The entity sat still (no deltas were sent). Hold the old state until just before this one.
        rec.samples.push({ t: t - snapInterval, s: last.s });
      }
      rec.samples.push({ t, s: w.s });
      if (rec.samples.length > 32) rec.samples.splice(0, rec.samples.length - 32);
    }
  }

  /** Client: draw remote entities at `renderTime` (host clock), blending between snapshots. */
  interpolate(renderTime: number): void {
    for (const rec of this.recs.values()) {
      const e = rec.entity;
      if (this.net.selfId && e.owner === this.net.selfId && e.applyInput) continue;
      const ss = rec.samples;
      if (!ss.length) continue;
      // Drop samples that are fully in the past (keep one before renderTime).
      while (ss.length > 2 && ss[1]!.t <= renderTime) ss.shift();
      const a = ss[0]!;
      const b = ss[1];
      if (!b || renderTime <= a.t) {
        e.setState(a.s);
        continue;
      }
      const k = Math.min(1, (renderTime - a.t) / Math.max(1e-3, b.t - a.t));
      e.setState((e.lerp ?? lerpJson)(a.s, b.s, k));
    }
  }

  private add(entity: NetEntity, spawned: boolean): Rec {
    const rec: Rec = { entity, spawned, queue: [], ack: 0, samples: [] };
    this.recs.set(entity.id, rec);
    return rec;
  }
}
