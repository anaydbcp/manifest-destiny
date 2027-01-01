import { bus } from '../core/EventBus';
import { net, type Json } from '../net';
import { DEFAULT_CONFIG, MAX_CREW, MAX_PLAYERS, type MatchConfig, type MatchPhase, type MatchPlayer, type MatchResult, type MatchState, type PvpMode } from './types';

export const TEAMS = ['red', 'blue'] as const;

/**
 * Host-run PvP match: teams, score, round timer, respawns and the results. Gear is never lost
 * in PvP: the match only counts kills, it never touches inventories or the ship's hold.
 * Whatever runs the fighting (combat/, ship/) reports kills with `recordKill`; the match tells
 * it when to respawn with `pvp:respawn`.
 */
export class Match {
  phase: MatchPhase = 'lobby';
  config: MatchConfig = { ...DEFAULT_CONFIG['arena-ffa'] };
  players: MatchPlayer[] = [];
  score: Record<string, number> = {};
  timeLeft = 0;
  countdown = 0;
  result: MatchResult | null = null;
  private elapsed = 0;
  private goonTimer = 0;
  private rng: () => number = Math.random;
  private offs: Array<() => void> = [];

  /** Host: pick the mode in the lobby. */
  setMode(mode: PvpMode, overrides: Partial<MatchConfig> = {}): void {
    this.config = { ...DEFAULT_CONFIG[mode], ...overrides, mode };
    this.assignTeams();
    this.sync();
  }

  /** Host: set who plays. Extra players past the room limit are dropped. */
  setPlayers(list: Array<{ id: string; name: string; team?: string }>): void {
    this.players = list.slice(0, MAX_PLAYERS).map((p) => ({ id: p.id, name: p.name, team: p.team ?? '', kills: 0, deaths: 0, teamKills: 0, alive: true, respawnIn: 0 }));
    this.assignTeams();
    this.sync();
  }

  /** Split into red and blue (ships: at most 3 per crew, one ship each). Keeps a valid team someone picked. */
  private assignTeams(): void {
    const ffa = this.config.mode === 'arena-ffa';
    const counts: Record<string, number> = { red: 0, blue: 0 };
    for (const p of this.players) {
      if (ffa) {
        p.team = p.id;
        continue;
      }
      const cap = this.config.mode === 'ships' ? MAX_CREW : MAX_PLAYERS;
      const keep = (p.team === 'red' || p.team === 'blue') && counts[p.team] < cap ? p.team : null;
      p.team = keep ?? (counts.red <= counts.blue ? 'red' : 'blue');
      counts[p.team]++;
    }
    for (const p of this.players) p.ship = this.config.mode === 'ships' ? `ship:${p.team}` : undefined;
  }

  /** Teams (or players in free-for-all) that score. */
  sides(): string[] {
    return this.config.mode === 'arena-ffa' ? this.players.map((p) => p.id) : [...TEAMS];
  }

  /** Host: start with a short countdown. */
  start(opts: { countdown?: number; seed?: number } = {}): void {
    this.assignTeams();
    this.score = Object.fromEntries(this.sides().map((s) => [s, 0]));
    for (const p of this.players) Object.assign(p, { kills: 0, deaths: 0, teamKills: 0, alive: true, respawnIn: 0 });
    this.timeLeft = this.config.roundSeconds;
    this.countdown = opts.countdown ?? 3;
    this.elapsed = 0;
    this.goonTimer = 45;
    this.result = null;
    if (opts.seed != null) this.rng = seeded(opts.seed);
    this.setPhase(this.countdown > 0 ? 'countdown' : 'live');
    bus.emit('pvp:score', { score: { ...this.score } });
  }

  /**
   * Host: someone (or a ship, in ships mode) killed someone. In ships mode pass ship ids
   * (`ship:red`) and every crew member on the victim ship goes down.
   */
  recordKill(killerId: string, victimId: string): void {
    if (this.phase !== 'live') return;
    const ships = this.config.mode === 'ships';
    const victims = ships ? this.players.filter((p) => p.ship === victimId) : this.players.filter((p) => p.id === victimId);
    const killers = ships ? this.players.filter((p) => p.ship === killerId) : this.players.filter((p) => p.id === killerId);
    if (!victims.length || victims.every((v) => !v.alive)) return;
    const vTeam = victims[0].team;
    const kTeam = killers[0]?.team ?? null;
    const friendly = kTeam != null && kTeam === vTeam && killerId !== victimId && this.config.mode !== 'arena-ffa';
    for (const v of victims) {
      v.alive = false;
      v.deaths++;
      v.respawnIn = this.config.respawnSeconds;
    }
    if (killers.length && killerId !== victimId) {
      if (friendly) killers.forEach((k) => k.teamKills++);
      else {
        killers.forEach((k) => k.kills++);
        this.score[kTeam!] = (this.score[kTeam!] ?? 0) + 1;
      }
    }
    bus.emit('pvp:kill', { killer: killerId, victim: victimId, friendly });
    bus.emit('pvp:down', { id: victimId, seconds: this.config.respawnSeconds });
    bus.emit('pvp:score', { score: { ...this.score } });
    if (kTeam && !friendly && (this.score[kTeam] ?? 0) >= this.config.scoreLimit) this.end('scoreLimit');
    else this.sync();
  }

  update(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) this.setPhase('live');
      return;
    }
    if (this.phase !== 'live') return;
    this.elapsed += dt;
    const before = Math.ceil(this.timeLeft);
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (Math.ceil(this.timeLeft) !== before) bus.emit('pvp:tick', { timeLeft: Math.ceil(this.timeLeft) });
    // Respawns. In ships mode the whole crew comes back with the ship.
    const respawned = new Set<string>();
    this.players.forEach((p, i) => {
      if (p.alive) return;
      p.respawnIn -= dt;
      if (p.respawnIn > 0) return;
      p.alive = true;
      const id = this.config.mode === 'ships' ? p.ship! : p.id;
      if (respawned.has(id)) return;
      respawned.add(id);
      bus.emit('pvp:respawn', { id, spawn: this.config.mode === 'ships' ? TEAMS.indexOf(p.team as 'red') : i });
    });
    // Goon drop-ins in the arena.
    if (this.config.goonDrops && this.config.mode !== 'ships') {
      this.goonTimer -= dt;
      if (this.goonTimer <= 0) {
        this.goonTimer = 40 + this.rng() * 50;
        if (this.rng() < 0.6) bus.emit('pvp:goonDrop', { size: this.rng() < 0.2 ? 'large' : 'small' });
      }
    }
    if (this.timeLeft <= 0) this.end('time');
  }

  /** Host: end now (time, score limit, or the host stopping it). */
  end(reason: MatchResult['reason']): MatchResult {
    const standings = this.sides()
      .map((id) => ({ id, name: this.config.mode === 'arena-ffa' ? (this.players.find((p) => p.id === id)?.name ?? id) : id === 'red' ? 'Red crew' : 'Blue crew', score: this.score[id] ?? 0 }))
      .sort((a, b) => b.score - a.score);
    const tie = standings.length > 1 && standings[0].score === standings[1].score;
    this.result = { mode: this.config.mode, winner: tie ? null : (standings[0]?.id ?? null), standings, players: this.players.map((p) => ({ ...p })), reason, seconds: Math.round(this.elapsed) };
    this.setPhase('results');
    bus.emit('pvp:ended', { result: this.result });
    return this.result;
  }

  /** Back to the lobby with the same players and mode. */
  reset(): void {
    this.result = null;
    this.setPhase('lobby');
  }

  // ---- net ----

  attachNet(): () => void {
    const offs = [
      net.onEvent('pvp:state', (s) => {
        if (!net.isAuthority) this.setState(s);
      }),
      net.handle('pvp:pickTeam', (args, from) => {
        const team = (args as { team?: string } | null)?.team;
        const p = this.players.find((x) => x.id === from);
        if (p && this.phase === 'lobby' && (team === 'red' || team === 'blue')) {
          p.team = team;
          this.assignTeams();
          this.sync();
        }
        return { ok: true };
      }),
    ];
    this.offs.push(...offs);
    return () => offs.forEach((o) => o());
  }

  private setPhase(p: MatchPhase): void {
    this.phase = p;
    bus.emit('pvp:phase', { phase: p });
    this.sync();
  }

  private sync(): void {
    if (!net.isAuthority || !net.peerList?.length) return;
    try {
      net.broadcast('pvp:state', this.getState() as unknown as Json);
    } catch {
      /* offline */
    }
  }

  getState(): MatchState {
    return { v: 1, phase: this.phase, config: { ...this.config }, players: this.players.map((p) => ({ ...p })), score: { ...this.score }, timeLeft: this.timeLeft, countdown: this.countdown, result: this.result };
  }

  setState(s: unknown): void {
    const v = s as MatchState | null;
    if (!v || v.v !== 1) return;
    const phaseChanged = v.phase !== this.phase;
    Object.assign(this, { phase: v.phase, config: v.config, players: v.players, score: v.score, timeLeft: v.timeLeft, countdown: v.countdown, result: v.result });
    if (phaseChanged) bus.emit('pvp:phase', { phase: v.phase });
    bus.emit('pvp:score', { score: { ...v.score } });
    if (v.phase === 'results' && v.result && phaseChanged) bus.emit('pvp:ended', { result: v.result });
  }

  dispose(): void {
    this.offs.forEach((o) => o());
  }
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
