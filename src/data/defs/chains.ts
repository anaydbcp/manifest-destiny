import type { GoonWaveDef, ObjectiveChainDef } from '../types';

/** Starter Thessa chain (W12 content/ expands all three). Obrun/Kessrel are stubs. */
export const CHAINS: ObjectiveChainDef[] = [
  {
    id: 'chain.thessa', planet: 'planet.thessa', name: 'The Green Claim', reward: 'loot.chain.thessa',
    stages: [
      { id: 'thessa.1', type: 'reach', title: 'Secure the landing hub', targets: [{ id: 'poi.hub', count: 1, label: 'Landing hub' }], reveal: 'The Authority wants a foothold. Clear the hub.', checkpoint: true },
      { id: 'thessa.2', type: 'kill', title: 'Drive off the wardens', targets: [{ id: 'enemy.veyari.warden', count: 8, label: 'Veyari Wardens' }], reveal: 'Veyari wardens are watching the ridge.', checkpoint: false, goonChance: 0.2 },
      { id: 'thessa.3', type: 'collect', title: 'Recover the carvings', targets: [{ id: 'item.carving', count: 3, label: 'Veyari carvings' }], reveal: 'Old carvings point to the root caves.', checkpoint: true },
      { id: 'thessa.4', type: 'dungeon', title: 'Clear the root caves', targets: [{ id: 'dungeon.rootcaves', count: 1, label: 'Root caves vault' }], reveal: 'Something is growing under the forest.', checkpoint: true },
      { id: 'thessa.5', type: 'boss', title: 'Fell the Rootmother', targets: [{ id: 'boss.thessa.rootmother', count: 1, label: 'The Rootmother' }], reveal: 'The Rootmother wakes.', checkpoint: true },
    ],
  },
  { id: 'chain.obrun', planet: 'planet.obrun', name: 'Deep Survey', reward: 'loot.chain.obrun', stages: [
    { id: 'obrun.1', type: 'reach', title: 'Find the crashed survey ship', targets: [{ id: 'poi.wreck', count: 1 }], reveal: 'An Authority ship went quiet here.', checkpoint: true },
  ] },
  { id: 'chain.kessrel', planet: 'planet.kessrel', name: 'The Foundry Crown', reward: 'loot.chain.kessrel', stages: [
    { id: 'kessrel.1', type: 'reach', title: 'Breach the foundry gate', targets: [{ id: 'poi.gate', count: 1 }], reveal: 'The Aurek foundry still burns.', checkpoint: true },
  ] },
];

export const GOON_WAVES: GoonWaveDef[] = [
  {
    id: 'goonwave.thessa', perPlayerScale: 0.5, maxPlayers: 6, lootTable: 'loot.goon.clear',
    waves: [
      { goons: [{ enemy: 'enemy.goon.skitter', count: 8 }] },
      { goons: [{ enemy: 'enemy.goon.skitter', count: 10 }, { enemy: 'enemy.goon.spitter', count: 3 }], delay: 4 },
      { goons: [{ enemy: 'enemy.goon.skitter', count: 8 }, { enemy: 'enemy.goon.brute', count: 1 }], delay: 5 },
    ],
  },
];
