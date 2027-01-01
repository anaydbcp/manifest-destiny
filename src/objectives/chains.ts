import { defs } from '../data';
import type { ObjectiveChainDef, StageDef } from '../data/types';

/** Stage extras objectives/ understands beyond `StageDef` (content/ can set them too). */
export interface StageExtras {
  /** Retrieve stage: carried items slow the carrier, who can't shoot. */
  carry?: boolean;
  /** Defend stage: enemy def ids for the attack waves. */
  defendEnemies?: string[];
  /** Defend stage: seconds between waves. */
  defendEvery?: number;
  /** Boss stage: enemy def id to spawn (defaults to the target id). */
  bossEnemy?: string;
}
export type Stage = StageDef & StageExtras;

/**
 * Thessa's Milestone 1 chain with placeholder targets (W12 content/ replaces it with the full chain):
 * find the survey drone's 3 parts, open the Veyari gate (placeholder puzzle), hold the drone
 * while it uplinks, then the Rootmother.
 */
export const THESSA_M1: ObjectiveChainDef = {
  id: 'chain.thessa.m1',
  planet: 'planet.thessa',
  name: 'The Green Claim',
  reward: 'loot.chain.thessa',
  stages: [
    { id: 'thessa.m1.drone', type: 'collect', title: "Find the survey drone's parts", targets: [{ id: 'item.drone-part', count: 3, label: 'Drone parts' }], reveal: 'The Authority survey drone came down in pieces near the hub.', checkpoint: true, goonChance: 0.1 },
    { id: 'thessa.m1.gate', type: 'puzzle', title: 'Open the Veyari gate', targets: [{ id: 'puzzle.thessa.gate', count: 1, label: 'Stand on both plates' }], reveal: 'The drone logged a sealed gate. Two plates, worn smooth.', checkpoint: true },
    { id: 'thessa.m1.uplink', type: 'defend', title: 'Hold the drone uplink', targets: [{ id: 'zone.thessa.uplink', count: 45, label: 'Uplink charge (s)' }], reveal: 'Plug the drone in past the gate and keep the wardens off it.', checkpoint: true, goonChance: 0.25, defendEnemies: ['veyari_tamed_beast', 'veyari_tamed_beast', 'veyari_beast_rider'], defendEvery: 15 } as Stage,
    { id: 'thessa.m1.boss', type: 'boss', title: 'Fell the Rootmother', targets: [{ id: 'boss.thessa.rootmother', count: 1, label: 'The Rootmother' }], reveal: 'The uplink woke something under the roots.', checkpoint: true },
  ],
};

let done = false;
export function registerObjectiveChains(): void {
  if (done) return;
  done = true;
  if (!defs.has('chain', THESSA_M1.id)) defs.register('chain', THESSA_M1);
}
