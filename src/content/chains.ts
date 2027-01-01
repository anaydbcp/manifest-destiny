import type { GoonWaveDef, ObjectiveChainDef } from '../data';
import type { Stage } from '../objectives/chains';

/**
 * Full conquest chains from the Game plan ("Chains for the three planets"): 5 stages of about
 * 6 to 8 minutes each. Target ids are what objectives/ waits for (puzzle ids, dungeon ids,
 * boss enemy ids, POI ids). Defend targets count seconds (objectives/ rules). `Campaign` maps
 * the zone, POI and puzzle ids to planet slots. The two finale chains start after the ending choice.
 */
export const CONTENT_CHAINS: ObjectiveChainDef[] = [
  {
    id: 'chain.thessa', planet: 'planet.thessa', name: 'The Green Claim', reward: 'loot.chain.thessa',
    stages: [
      { id: 'thessa.1', type: 'collect', title: 'Find the lost survey drone', targets: [{ id: 'item.drone-part', count: 3, label: 'Survey drone parts' }], reveal: 'The Authority lost a survey drone over the valley. Its last ping broke into three pieces.', checkpoint: true, goonChance: 0.1 },
      { id: 'thessa.2', type: 'puzzle', title: 'Open the split-symbol door', targets: [{ id: 'puzzle.thessa.splitdoor', count: 1, label: 'Veyari ruin door' }], reveal: 'The drone mapped a sealed Veyari ruin. Only one of you can read the door.', checkpoint: true },
      { id: 'thessa.3', type: 'dungeon', title: 'Clear the ruin', targets: [{ id: 'dungeon.any', count: 1, label: 'Ruin vault' }, { id: 'boss.thessa.ruinwarden', count: 1, label: 'Ruin Warden' }], reveal: 'The ruin shifts when you look away. Something guards the vault.', checkpoint: true, goonChance: 0.25 },
      { id: 'thessa.4', type: 'boss', title: 'Defeat the Beastlord', targets: [{ id: 'boss.thessa.beastlord', count: 1, label: 'The Veyari Beastlord' }], reveal: 'The herds have gathered. Their Beastlord rides out to meet you.', checkpoint: true },
      { id: 'thessa.5', type: 'defend', title: 'Defend the claim beacon', targets: [{ id: 'zone.thessa.beacon', count: 90, label: 'Claim beacon charge (s)' }], reveal: 'Plant the Authority beacon and hold it while it claims the planet.', checkpoint: true, goonChance: 0.5, defendEnemies: ['enemy.veyari.warden', 'enemy.veyari.rider', 'enemy.veyari.thornbeast'], defendEvery: 15 } as Stage,
    ],
  },
  {
    id: 'chain.obrun', planet: 'planet.obrun', name: 'Deep Survey', reward: 'loot.chain.obrun',
    stages: [
      { id: 'obrun.1', type: 'reach', title: 'Follow the survey ship signal', targets: [{ id: 'poi.obrun.wreck', count: 1, label: 'Crashed survey ship' }], reveal: 'An Authority survey ship went quiet under the crust. Its beacon still pulses from the caves.', checkpoint: true, goonChance: 0.15 },
      { id: 'obrun.2', type: 'puzzle', title: 'Open the deep shaft', targets: [{ id: 'puzzle.obrun.lightbeam', count: 1, label: 'Light-beam lock' }], reveal: 'The Kolm sealed the deep shaft with a lock of crystal and light.', checkpoint: true },
      { id: 'obrun.3', type: 'dungeon', title: 'Recover both halves of the Kolm key', targets: [{ id: 'dungeon.any', count: 2, label: 'Key halves from both tunnels' }], reveal: 'The key was split between two tunnels. Split the crew and go down both.', checkpoint: true, goonChance: 0.3 },
      { id: 'obrun.4', type: 'kill', title: 'Defeat the twin wardens', targets: [{ id: 'boss.obrun.twins', count: 1, label: 'Both wardens down within 10 s' }], reveal: 'Two wardens guard the heart of Obrun. Kill them within 10 seconds of each other or the other one rises again.', checkpoint: true },
      { id: 'obrun.5', type: 'defend', title: 'Hold the shaft', targets: [{ id: 'zone.obrun.beacon', count: 100, label: 'Claim beacon charge (s)' }], reveal: 'The claim beacon needs time to charge. The Kolm are coming up the shaft.', checkpoint: true, goonChance: 0.5, defendEnemies: ['enemy.kolm.miner', 'enemy.kolm.trapper', 'enemy.obrun.crawler'], defendEvery: 14 } as Stage,
    ],
  },
  {
    id: 'chain.kessrel', planet: 'planet.kessrel', name: 'The Foundry Crown', reward: 'loot.chain.kessrel',
    stages: [
      { id: 'kessrel.1', type: 'reach', title: 'Sneak into the Aurek factory', targets: [{ id: 'poi.kessrel.factory', count: 1, label: 'Factory core hall' }], reveal: 'Mech patrols sweep the foundry roads. Get inside without being seen.', checkpoint: true },
      { id: 'kessrel.2', type: 'puzzle', title: 'Reroute the factory power', targets: [{ id: 'puzzle.kessrel.power', count: 1, label: 'Power routing' }], reveal: 'Every switch changes the circuit. The wires are live.', checkpoint: true },
      { id: 'kessrel.3', type: 'kill', title: 'Defeat the guardian mechs', targets: [{ id: 'boss.kessrel.mech.hammer', count: 1, label: 'Hammer Mech' }, { id: 'boss.kessrel.mech.lance', count: 1, label: 'Lance Mech' }], reveal: 'Two guardian mechs wake as the power comes back.', checkpoint: true, goonChance: 0.2 },
      { id: 'kessrel.4', type: 'boss', title: 'Defeat the Aurek Titan', targets: [{ id: 'boss.kessrel.titan', count: 1, label: 'The Aurek Titan' }], reveal: 'The Titan has three phases. Break its shield pylons, then climb on and pull its core.', checkpoint: true },
      { id: 'kessrel.5', type: 'interact', title: 'Make the final choice', targets: [{ id: 'story.choice', count: 1, label: 'Hand Kessrel to the Authority, or turn its fleet away' }], reveal: 'The Authority fleet is in orbit, waiting for your signal.', checkpoint: true },
    ],
  },
  {
    id: 'chain.finale.authority', planet: 'planet.kessrel', name: 'Contract Fulfilled', reward: 'loot.chain.finale',
    stages: [
      { id: 'finale.authority.1', type: 'defend', title: 'Guard the strip-mining landers', targets: [{ id: 'zone.kessrel.landers', count: 90, label: 'Landers setting down (s)' }], reveal: 'The Authority is landing its strip-miners. The Aurek are not giving up.', checkpoint: true, goonChance: 0.4, defendEnemies: ['enemy.aurek.engineer', 'enemy.aurek.drone', 'enemy.aurek.mech'], defendEvery: 14 } as Stage,
      { id: 'finale.authority.2', type: 'kill', title: 'Break the Aurek resistance', targets: [{ id: 'enemy.aurek.mech', count: 6, label: 'Aurek mechs' }, { id: 'enemy.aurek.engineer', count: 12, label: 'Aurek engineers' }], reveal: 'The last Aurek hold the archive. Your contract says clear it.', checkpoint: true },
    ],
  },
  {
    id: 'chain.finale.defiance', planet: 'planet.kessrel', name: 'Turn the Fleet', reward: 'loot.chain.finale',
    stages: [
      { id: 'finale.defiance.1', type: 'defend', title: 'Hold Kessrel against the dropships', targets: [{ id: 'zone.kessrel.archive', count: 90, label: 'Defend the Aurek archive (s)' }], reveal: 'The Authority is sending troops to take Kessrel by force. The Aurek fight beside you.', checkpoint: true, goonChance: 0.3, defendEnemies: ['enemy.authority.trooper', 'enemy.authority.trooper', 'enemy.authority.enforcer'], defendEvery: 14 } as Stage,
      { id: 'finale.defiance.2', type: 'kill', title: 'Drive off the Authority', targets: [{ id: 'enemy.authority.enforcer', count: 3, label: 'Enforcer mechs' }, { id: 'enemy.authority.trooper', count: 16, label: 'Authority troopers' }], reveal: 'Break their landing force and the fleet will turn back.', checkpoint: true },
    ],
  },
];

export const FINALE_CHAINS = { authority: 'chain.finale.authority', defiance: 'chain.finale.defiance' } as const;

/** Goon waves tuned per planet (bigger on later planets). goons/ adds poppers and the Goon Mother itself. */
export const CONTENT_GOON_WAVES: GoonWaveDef[] = [
  {
    id: 'goonwave.thessa', perPlayerScale: 0.5, maxPlayers: 6, lootTable: 'loot.goon.clear',
    waves: [
      { goons: [{ enemy: 'enemy.goon.skitter', count: 8 }] },
      { goons: [{ enemy: 'enemy.goon.skitter', count: 8 }, { enemy: 'enemy.goon.spitter', count: 3 }], delay: 4 },
      { goons: [{ enemy: 'enemy.goon.skitter', count: 8 }, { enemy: 'enemy.goon.brute', count: 1 }], delay: 5 },
    ],
  },
  {
    id: 'goonwave.obrun', perPlayerScale: 0.55, maxPlayers: 6, lootTable: 'loot.goon.clear',
    waves: [
      { goons: [{ enemy: 'enemy.goon.skitter', count: 12 }] },
      { goons: [{ enemy: 'enemy.goon.skitter', count: 8 }, { enemy: 'enemy.goon.spitter', count: 4 }], delay: 4 },
      { goons: [{ enemy: 'enemy.goon.brute', count: 2 }, { enemy: 'enemy.goon.skitter', count: 8 }], delay: 5 },
    ],
  },
  {
    id: 'goonwave.kessrel', perPlayerScale: 0.6, maxPlayers: 6, lootTable: 'loot.goon.clear',
    waves: [
      { goons: [{ enemy: 'enemy.goon.skitter', count: 12 }, { enemy: 'enemy.goon.spitter', count: 4 }] },
      { goons: [{ enemy: 'enemy.goon.brute', count: 2 }, { enemy: 'enemy.goon.spitter', count: 5 }], delay: 4 },
      { goons: [{ enemy: 'enemy.goon.skitter', count: 12 }, { enemy: 'enemy.goon.brute', count: 3 }], delay: 5 },
    ],
  },
];

/** Which goon wave def each planet uses (goons/ GoonDirector `waveDef` option). */
export const PLANET_GOON_WAVE: Record<string, string> = {
  'planet.thessa': 'goonwave.thessa', 'planet.obrun': 'goonwave.obrun', 'planet.kessrel': 'goonwave.kessrel',
};

/** Enemy mix per planet, for planets/ and enemies/ spawners (weights). */
export const PLANET_ENEMY_MIX: Record<string, Array<{ enemy: string; weight: number }>> = {
  'planet.thessa': [{ enemy: 'enemy.veyari.warden', weight: 4 }, { enemy: 'enemy.veyari.rider', weight: 2 }, { enemy: 'enemy.veyari.thornbeast', weight: 3 }, { enemy: 'enemy.pirate.scrapper', weight: 1 }],
  'planet.obrun': [{ enemy: 'enemy.kolm.miner', weight: 4 }, { enemy: 'enemy.kolm.trapper', weight: 3 }, { enemy: 'enemy.obrun.crawler', weight: 3 }, { enemy: 'enemy.pirate.scrapper', weight: 1 }],
  'planet.kessrel': [{ enemy: 'enemy.aurek.engineer', weight: 4 }, { enemy: 'enemy.aurek.drone', weight: 4 }, { enemy: 'enemy.aurek.mech', weight: 1 }, { enemy: 'enemy.pirate.scrapper', weight: 1 }],
};
