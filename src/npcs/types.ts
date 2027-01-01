import type { NativePeople } from '../factions';

export type NpcRole = 'farmer' | 'guard' | 'trader' | 'elder' | 'captive';
export type NpcActivity = 'farm' | 'patrol' | 'trade' | 'rest' | 'wander' | 'flee' | 'fight' | 'follow' | 'wait' | 'dead';
export type QuestType = 'escort' | 'rescue' | 'repair' | 'findItem' | 'defend';
/** Who an NPC belongs to. Authority traders are 'authority'. */
export type NpcPeople = NativePeople | 'authority';

export interface VillageDef {
  id: string;
  people: NativePeople;
  name: string;
  /** World x, z of the village centre. */
  origin: [number, number];
  seed: number;
  /** Adds a Meridian Authority trader at the edge of the village. */
  authorityTrader?: boolean;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Every machine: a help quest finished. objectives/ listens for `npcQuest` stages. */
    'npcs:questDone': { id: string; type: QuestType; village: string; people: NpcPeople };
    'npcs:questFailed': { id: string; type: QuestType; village: string; reason: string };
    'npcs:questStarted': { id: string; type: QuestType; village: string; title: string };
    /** Host: natives near a goon attack join the fight. enemies/ or goons/ can spawn allied fighters. */
    'npcs:alliesJoin': { village: string; people: NativePeople; count: number; at: [number, number, number] };
    /** Host: a village was burned by the crew. */
    'npcs:villageBurned': { village: string; people: NativePeople };
    /** Host: the defend quest wants attackers at a point. */
    'npcs:raidWave': { village: string; at: [number, number, number]; count: number };
    /** Host: a player bought something from a trader (loot/ gives the item). */
    'npcs:purchase': { playerId: string; itemId: string; price: number; trader: string };
    /** Local: subtitle line for the local player (the npcs dialogue box shows it too). */
    'npcs:subtitle': { speaker: string; text: string };
  }
}
