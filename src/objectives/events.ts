import type { Vec3Like } from '../enemies/events';

declare module '../core/EventBus' {
  interface GameEvents {
    // ---- inputs: other folders emit these on the host -----------------------------------------
    /** Generic credit toward any target of the current stage (count defaults to 1). */
    'objectives:credit': { targetId: string; count?: number };
    /** Item or part picked up (collect and retrieve stages). */
    'objectives:collected': { itemId: string; count?: number; by?: string };
    /** A player picked up something heavy for a retrieve stage: slow, can't shoot until `objectives:collected`. */
    'objectives:carryStart': { itemId: string; by: string };
    /** Relay, terminal or switch activated (restore / interact stages). */
    'objectives:interacted': { targetId: string };
    /** Crew reached a point of interest. */
    'objectives:reached': { poiId: string };
    'objectives:puzzleSolved': { id: string };
    'objectives:bossKilled': { id: string };
    /** npcs/ (W9): escort, rescue, repair and other help-NPC quests. */
    'objectives:npcQuestDone': { id: string };

    // ---- outputs: every machine (relayed by the host) -----------------------------------------
    'objectives:stageStarted': { chain: string; stageId: string; index: number; type: string; goonChance: number };
    'objectives:stageCompleted': { chain: string; stageId: string; index: number; checkpoint: boolean };
    /** Crew wiped: progress went back to the start of this stage. */
    'objectives:checkpointReset': { chain: string; stageId: string; index: number };
    /** Whole chain done: unlocks the colony site and story beats. */
    'objectives:planetConquered': { planet: string; chain: string; reward: string; at: Vec3Like };
    /** Host only: a retrieve carrier changed. combat/ and player/ slow the carrier and block shooting. */
    'objectives:carrier': { playerId: string | null; itemId: string | null; speedMult: number; canShoot: boolean };
  }
}

export {};
