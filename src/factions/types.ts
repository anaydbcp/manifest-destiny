/** Factions that keep a standing with the crew. */
export type FactionId = 'authority' | 'veyari' | 'kolm' | 'aurek' | 'pirate' | 'goon';
export const FACTIONS: FactionId[] = ['authority', 'veyari', 'kolm', 'aurek', 'pirate', 'goon'];
export const NATIVE_PEOPLES = ['veyari', 'kolm', 'aurek'] as const;
export type NativePeople = (typeof NATIVE_PEOPLES)[number];

export type StandingTier = 'hostile' | 'wary' | 'neutral' | 'friendly' | 'allied';

export interface FactionInfo {
  id: FactionId;
  name: string;
  /** Always hostile no matter the standing (pirates, the Goon Swarm). */
  alwaysHostile: boolean;
  start: number;
  color: string;
}

export const FACTION_INFO: Record<FactionId, FactionInfo> = {
  authority: { id: 'authority', name: 'Meridian Expansion Authority', alwaysHostile: false, start: 10, color: '#4fd1ff' },
  veyari: { id: 'veyari', name: 'Veyari', alwaysHostile: false, start: 0, color: '#c98a3a' },
  kolm: { id: 'kolm', name: 'Kolm', alwaysHostile: false, start: 0, color: '#7d6a58' },
  aurek: { id: 'aurek', name: 'Aurek', alwaysHostile: false, start: -10, color: '#8fa3b8' },
  pirate: { id: 'pirate', name: 'Scrap Pirates', alwaysHostile: true, start: -100, color: '#ff5a5a' },
  goon: { id: 'goon', name: 'Goon Swarm', alwaysHostile: true, start: -100, color: '#8be08b' },
};

/** Why a standing changed (shown in toasts and useful for tuning). */
export type RepReason =
  | 'quest' | 'contract' | 'sparedFleeing' | 'killedNative' | 'burnedVillage' | 'colonyHealthy'
  | 'colonyNeglected' | 'defendedVillage' | 'killedPirate' | 'killedGoon' | 'trade' | 'debug';

declare module '../core/EventBus' {
  interface GameEvents {
    /** Every machine, whenever a standing changes. */
    'factions:changed': { faction: FactionId; standing: number; delta: number; reason: RepReason; tier: StandingTier };
    /** Crossed into a new tier (e.g. neutral → friendly). */
    'factions:tierChanged': { faction: FactionId; from: StandingTier; to: StandingTier };
    /** Host: an Authority contract was completed (objectives/ or story/ emit; raises Authority standing). */
    'factions:contractDone': { id: string };
  }
}
