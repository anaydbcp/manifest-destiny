/** Client side of colony raids between hosts (W12). Worker side: worker/src/raids.ts. */

export type RaidStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'live' | 'defended' | 'fallen';

export interface RaidChallenge {
  id: string;
  fromCode: string;
  fromName: string;
  crew: number;
  status: RaidStatus;
  createdAt: number;
  answeredAt?: number;
  ticket?: string;
  loot?: Record<string, number>;
  lootCollected?: boolean;
  finishedAt?: number;
}

/** What a raider keeps in local storage so the loot gets home even after a reload. */
export interface RaidReturn {
  raidId: string;
  defCode: string;
  homeCode: string;
  isHomeHost: boolean;
  outcome?: 'defended' | 'fallen';
}

/** Raid length once the first raider lands. */
export const RAID_SECONDS = 10 * 60;
/** Share of the colony's stored materials the raiders carry off. */
export const LOOT_SHARE = { fallen: 0.3, defended: 0.1 } as const;

declare module '../../core/EventBus' {
  interface GameEvents {
    /** Defender host: another crew wants to raid. Show a prompt and call accept/decline. */
    'raids:challenged': { raid: RaidChallenge };
    /** Raider host: the state of our challenge changed. */
    'raids:challengeStatus': { raid: RaidChallenge };
    'raids:started': { raidId: string; colony: string; endsIn: number };
    'raids:raiderJoined': { raidId: string; peer: string };
    'raids:ended': { raidId: string; outcome: 'defended' | 'fallen'; loot: Record<string, number> };
    /** Raider host, back home: stolen materials to put in the crew's hold (src/loot/ listens). */
    'raids:lootReturned': { raidId: string; items: Record<string, number> };
    'raids:error': { message: string };
  }
}
