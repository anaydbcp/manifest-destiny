import { bus } from '../../core/EventBus';
import { net as realNet, roomServerUrl, type Json } from '../../net';
import type { ColonyManager } from '../ColonyManager';
import type { Colony } from '../Colony';
import { RaidApi } from './api';
import { LOOT_SHARE, RAID_SECONDS, type RaidChallenge, type RaidReturn } from './types';

/** The parts of src/net a raid uses (so tests can pass a fake). */
export interface RaidNet {
  readonly isHost: boolean;
  readonly code: string | null;
  readonly selfId: string | null;
  hostKey(): string | null;
  handle(name: string, fn: (args: Json, from: string) => Json | void | Promise<Json | void>): () => void;
  hostCall<R extends Json = Json>(name: string, args?: Json): Promise<R>;
  broadcast(name: string, payload?: Json, opts?: { to?: string | string[] }): void;
  onEvent(name: string, fn: (payload: Json, from: string) => void): () => void;
  leave(): void;
  join(code: string, name: string): Promise<void>;
  host(name: string, opts?: { reopen?: boolean }): Promise<void>;
}

const RETURN_KEY = 'md.raid.return';
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface ActiveRaid {
  raid: RaidChallenge;
  colony: Colony;
  raiders: Set<string>;
  timeLeft: number;
  started: boolean;
  ending: boolean;
  hits: Map<string, { t: number; n: number }>;
}

/**
 * Colony raids between two hosts' worlds.
 *
 * - **Raider host:** `challenge(code, crew)` asks the other world. On accept, the whole crew
 *   leaves home, joins the defender's room and shows its ticket. When the raid ends, everyone
 *   goes home and the raider host collects the stolen materials (`raids:lootReturned`).
 * - **Defender host:** `watch()` polls for challenges (`raids:challenged`), `accept`/`decline`.
 *   The raid runs on a colony for 10 minutes. Raiders damage pieces through the
 *   `raids:hitPiece` call; a destroyed core means the colony falls. Only the defender's world
 *   records the result, and raiders never take gear, only a share of stored materials.
 */
export class RaidDirector {
  api: RaidApi;
  active: ActiveRaid | null = null;
  /** Raider side: our outgoing challenge. */
  outgoing: { raid: RaidChallenge; defCode: string } | null = null;
  playerName = 'Player';
  private seen = new Set<string>();
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private offs: Array<() => void> = [];

  constructor(private colonies: ColonyManager, private net: RaidNet = realNet as unknown as RaidNet, api?: RaidApi, private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = globalThis.localStorage ?? null) {
    this.api = api ?? new RaidApi(() => roomServerUrl());
  }

  /** Call once the game connection is up (host or client). */
  attach(): void {
    this.offs.push(
      this.net.handle('raids:claim', async (args, from) => this.onClaim(args, from)),
      this.net.handle('raids:hitPiece', (args, from) => this.onHit(args, from)),
      this.net.onEvent('raids:go', (p) => void this.onGo(p as unknown as { defCode: string; raidId: string; ticket: string; homeCode: string })),
      this.net.onEvent('raids:over', (p) => void this.onOver(p as unknown as { raidId: string; outcome: 'defended' | 'fallen' })),
      bus.on('building:colonyFallen', ({ colony }) => {
        if (this.active && this.active.colony.id === colony) void this.finish('fallen');
      }),
    );
  }

  // ---------------- raider side ----------------

  /** Raider host: challenge the world with join code `defCode`. Resolves when it's answered. */
  async challenge(defCode: string, crew: number): Promise<RaidChallenge> {
    const homeCode = this.net.code, hostKey = this.net.hostKey();
    if (!this.net.isHost || !homeCode || !hostKey) throw new Error('Only a host can start a raid');
    let raid = await this.api.challenge(defCode, { homeCode, hostKey, name: this.playerName, crew });
    this.outgoing = { raid, defCode };
    bus.emit('raids:challengeStatus', { raid });
    for (let i = 0; i < 80 && raid.status === 'pending'; i++) {
      await wait(1500);
      raid = await this.api.poll(defCode, raid.id, { homeCode, hostKey });
    }
    this.outgoing = { raid, defCode };
    bus.emit('raids:challengeStatus', { raid });
    if (raid.status === 'accepted' && raid.ticket) {
      // Tell the crew, then everyone (host last) moves to the defender's room.
      this.net.broadcast('raids:go', { defCode, raidId: raid.id, ticket: raid.ticket, homeCode } as Json);
    }
    return raid;
  }

  private async onGo(p: { defCode: string; raidId: string; ticket: string; homeCode: string }): Promise<void> {
    const isHomeHost = this.net.isHost;
    const ret: RaidReturn = { raidId: p.raidId, defCode: p.defCode, homeCode: p.homeCode, isHomeHost };
    this.storage?.setItem(RETURN_KEY, JSON.stringify(ret));
    if (isHomeHost) await wait(800); // let the crew read raids:go before the home room closes
    this.net.leave();
    await this.retry(() => this.net.join(p.defCode, this.playerName), 5);
    await this.net.hostCall('raids:claim', { raidId: p.raidId, ticket: p.ticket });
  }

  private async onOver(p: { raidId: string; outcome: 'defended' | 'fallen' }): Promise<void> {
    const ret = this.readReturn();
    if (!ret || ret.raidId !== p.raidId) return;
    ret.outcome = p.outcome;
    this.storage?.setItem(RETURN_KEY, JSON.stringify(ret));
    this.net.leave();
    if (ret.isHomeHost) {
      await this.net.host(this.playerName, { reopen: true });
      await this.collectPending();
    } else {
      // The home host may take a moment to reopen the room.
      await this.retry(() => this.net.join(ret.homeCode, this.playerName), 12);
      this.storage?.removeItem(RETURN_KEY);
    }
  }

  /** Raider host, back home (also after a reload): take the loot from any finished raid. */
  async collectPending(): Promise<Record<string, number> | null> {
    const ret = this.readReturn();
    const homeCode = this.net.code, hostKey = this.net.hostKey();
    if (!ret || !ret.isHomeHost || !homeCode || !hostKey || homeCode !== ret.homeCode) return null;
    const r = await this.api.poll(ret.defCode, ret.raidId, { homeCode, hostKey });
    if (r.status !== 'defended' && r.status !== 'fallen') return null;
    if (!r.lootCollected) {
      const done = await this.api.collect(ret.defCode, ret.raidId, { homeCode, hostKey });
      bus.emit('raids:lootReturned', { raidId: r.id, items: done.loot ?? {} });
    }
    this.storage?.removeItem(RETURN_KEY);
    return r.loot ?? {};
  }

  private readReturn(): RaidReturn | null {
    try {
      return JSON.parse(this.storage?.getItem(RETURN_KEY) ?? 'null') as RaidReturn | null;
    } catch {
      return null;
    }
  }

  // ---------------- defender side ----------------

  /** Defender host: poll the room for challenges every few seconds. */
  watch(everyMs = 4000): void {
    if (this.watchTimer) return;
    const tick = async () => {
      const code = this.net.code, key = this.net.hostKey();
      if (!this.net.isHost || !code || !key) return;
      try {
        const { raids } = await this.api.list(code, key);
        for (const r of raids) if (r.status === 'pending' && !this.seen.has(r.id)) {
          this.seen.add(r.id);
          bus.emit('raids:challenged', { raid: r });
        }
      } catch (e) {
        bus.emit('raids:error', { message: (e as Error).message });
      }
    };
    void tick();
    this.watchTimer = setInterval(tick, everyMs);
  }

  /** Defender host accepts. The raid goes to `colonyId`, or the colony with the most in storage. */
  async accept(raidId: string, colonyId?: string): Promise<RaidChallenge> {
    const code = this.net.code!, key = this.net.hostKey()!;
    const colony = (colonyId && this.colonies.get(colonyId)) || this.richestColony();
    if (!colony) {
      await this.api.answer(code, key, raidId, false);
      throw new Error('No colony to defend, so the raid was declined');
    }
    const raid = await this.api.answer(code, key, raidId, true);
    this.active = { raid, colony, raiders: new Set(), timeLeft: RAID_SECONDS, started: false, ending: false, hits: new Map() };
    return raid;
  }

  decline(raidId: string): Promise<RaidChallenge> {
    return this.api.answer(this.net.code!, this.net.hostKey()!, raidId, false);
  }

  private richestColony(): Colony | undefined {
    const list = [...this.colonies.colonies.values()].filter((c) => c.state.status === 'active');
    const total = (c: Colony) => Object.values(c.state.storage).reduce((a, n) => a + n, 0);
    return list.sort((a, b) => total(b) - total(a))[0];
  }

  private async onClaim(args: Json, from: string): Promise<Json> {
    const a = (args ?? {}) as { raidId?: string; ticket?: string };
    const act = this.active;
    if (!act || act.raid.id !== a.raidId || !a.ticket) return { ok: false };
    try {
      await this.api.claim(this.net.code!, this.net.hostKey()!, act.raid.id, a.ticket);
    } catch {
      return { ok: false };
    }
    act.raiders.add(from);
    bus.emit('raids:raiderJoined', { raidId: act.raid.id, peer: from });
    if (!act.started) {
      act.started = true;
      bus.emit('building:raidWarning', { colony: act.colony.id, planet: act.colony.state.planet, source: 'crew', eta: 0 });
      bus.emit('raids:started', { raidId: act.raid.id, colony: act.colony.id, endsIn: act.timeLeft });
    }
    return { ok: true, colony: act.colony.id, planet: act.colony.state.planet };
  }

  /** A raider's shot hit a colony piece. Rate-limited, and only raiders in this raid count. */
  private onHit(args: Json, from: string): Json {
    const act = this.active;
    const a = (args ?? {}) as { pieceId?: string; amount?: number };
    if (!act || !act.started || act.ending || !act.raiders.has(from) || !a.pieceId || typeof a.amount !== 'number') return { ok: false };
    const now = Date.now();
    const h = act.hits.get(from) ?? { t: now, n: 0 };
    if (now - h.t > 1000) Object.assign(h, { t: now, n: 0 });
    if (++h.n > 12) return { ok: false };
    act.hits.set(from, h);
    act.colony.damagePiece(a.pieceId, Math.min(60, Math.max(0, a.amount)));
    return { ok: true };
  }

  /** Defender host, every fixed step. */
  update(dt: number): void {
    const act = this.active;
    if (!act || !act.started || act.ending) return;
    act.timeLeft -= dt;
    if (act.timeLeft <= 0) void this.finish('defended');
  }

  /** End the raid, write the result to this (the defender's) world, and send the raiders home. */
  async finish(outcome: 'defended' | 'fallen'): Promise<Record<string, number>> {
    const act = this.active;
    if (!act || act.ending) return {};
    act.ending = true;
    const share = LOOT_SHARE[outcome];
    const want: Record<string, number> = {};
    for (const [k, n] of Object.entries(act.colony.state.storage)) if (/^(mat|res)\./.test(k) && n > 0) want[k] = Math.floor(n * share);
    const loot = act.colony.withdraw(want);
    try {
      await this.api.result(this.net.code!, this.net.hostKey()!, act.raid.id, outcome, loot);
    } catch (e) {
      bus.emit('raids:error', { message: (e as Error).message });
    }
    if (act.raiders.size) this.net.broadcast('raids:over', { raidId: act.raid.id, outcome } as Json, { to: [...act.raiders] });
    bus.emit('raids:ended', { raidId: act.raid.id, outcome, loot });
    this.active = null;
    return loot;
  }

  private async retry(fn: () => Promise<void>, times: number): Promise<void> {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (i >= times - 1) {
          bus.emit('raids:error', { message: (e as Error).message });
          throw e;
        }
        await wait(2500);
      }
    }
  }

  dispose(): void {
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.offs.forEach((o) => o());
  }
}
