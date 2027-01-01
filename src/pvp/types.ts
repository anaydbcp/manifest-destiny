/** PvP match types and events. */

export type PvpMode = 'ships' | 'arena-ffa' | 'arena-teams';
export type Loadout = 'own' | 'equal';

export interface MatchConfig {
  mode: PvpMode;
  /** Round length in seconds. */
  roundSeconds: number;
  /** Kills (arena) or ship kills (ships) that end the round early. */
  scoreLimit: number;
  /** Players bring their own gear, or everyone gets the same loadout. Arena only. */
  loadout: Loadout;
  /** Random goon attacks can drop in mid-match (arena). */
  goonDrops: boolean;
  respawnSeconds: number;
  /** Arena kit. */
  arena: 'dungeon' | 'station';
}

export const DEFAULT_CONFIG: Record<PvpMode, MatchConfig> = {
  ships: { mode: 'ships', roundSeconds: 300, scoreLimit: 5, loadout: 'own', goonDrops: false, respawnSeconds: 8, arena: 'station' },
  'arena-ffa': { mode: 'arena-ffa', roundSeconds: 240, scoreLimit: 10, loadout: 'equal', goonDrops: true, respawnSeconds: 4, arena: 'dungeon' },
  'arena-teams': { mode: 'arena-teams', roundSeconds: 300, scoreLimit: 15, loadout: 'equal', goonDrops: true, respawnSeconds: 5, arena: 'station' },
};

/** Room limit is 6: ships are two crews of up to 3. */
export const MAX_PLAYERS = 6;
export const MAX_CREW = 3;

export interface MatchPlayer {
  id: string;
  name: string;
  /** 'red' | 'blue' in team modes; the player's own id in free-for-all. */
  team: string;
  /** Ships mode: which ship the player crews. */
  ship?: string;
  kills: number;
  deaths: number;
  /** Friendly kills (no score, counted for the results). */
  teamKills: number;
  alive: boolean;
  respawnIn: number;
}

export interface MatchResult {
  mode: PvpMode;
  winner: string | null;
  /** Team or player id to score, highest first. */
  standings: Array<{ id: string; name: string; score: number }>;
  players: MatchPlayer[];
  reason: 'scoreLimit' | 'time' | 'host';
  seconds: number;
}

export type MatchPhase = 'lobby' | 'countdown' | 'live' | 'results';

export interface MatchState {
  v: 1;
  phase: MatchPhase;
  config: MatchConfig;
  players: MatchPlayer[];
  /** Score per team (or per player in free-for-all). */
  score: Record<string, number>;
  timeLeft: number;
  countdown: number;
  result: MatchResult | null;
}

declare module '../core/EventBus' {
  interface GameEvents {
    'pvp:phase': { phase: MatchPhase };
    'pvp:kill': { killer: string; victim: string; friendly: boolean };
    'pvp:score': { score: Record<string, number> };
    /** A player (or ship, in ships mode) is out; respawn in `seconds`. */
    'pvp:down': { id: string; seconds: number };
    /** Respawn this player or ship now at `spawn` (index into the map's spawn points). */
    'pvp:respawn': { id: string; spawn: number };
    'pvp:tick': { timeLeft: number };
    /** Ask src/goons/ to drop a goon attack into the arena. */
    'pvp:goonDrop': { size: 'small' | 'large' };
    'pvp:ended': { result: MatchResult };
  }
}
