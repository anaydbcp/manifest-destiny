/** Story text for the first release (Game plan, "Story and setting"). Data only. */

export type Speaker = 'Authority Dispatch' | 'Ship AI' | 'Veyari elder' | 'Kolm voice' | 'Aurek archive' | 'Survey log';
export interface RadioLine { speaker: Speaker; text: string }
export interface LoreEntry { id: string; planet: string; title: string; text: string }
export type EndingChoice = 'authority' | 'defiance';

/** Mission briefings, played as radio lines before landing on each planet. */
export const BRIEFINGS: Record<string, { title: string; lines: RadioLine[] }> = {
  'planet.thessa': {
    title: 'Contract 1: Thessa',
    lines: [
      { speaker: 'Authority Dispatch', text: 'Crew, welcome to the Manifest Destiny Initiative. Your first claim is Thessa.' },
      { speaker: 'Authority Dispatch', text: 'Survey says the planet is open land. A few Veyari herders roam the valleys. They will move aside.' },
      { speaker: 'Authority Dispatch', text: 'Plant the claim beacon and the colony charter is yours. The Authority thanks you for your service.' },
    ],
  },
  'planet.obrun': {
    title: 'Contract 2: Obrun',
    lines: [
      { speaker: 'Authority Dispatch', text: 'Good work on Thessa. Obrun is next: a rock world with a lot of empty tunnel under it.' },
      { speaker: 'Authority Dispatch', text: 'We lost contact with a survey ship there. If you find it, the logs are Authority property. Do not read them.' },
      { speaker: 'Ship AI', text: 'Noting for the record: Dispatch said "empty" about Thessa too.' },
    ],
  },
  'planet.kessrel': {
    title: 'Contract 3: Kessrel',
    lines: [
      { speaker: 'Authority Dispatch', text: 'Final contract. Kessrel is a foundry world with some automated machinery still running.' },
      { speaker: 'Authority Dispatch', text: 'Shut the machines down and claim it. A fleet will be in orbit to support you.' },
      { speaker: 'Ship AI', text: 'That is a lot of fleet for some old machinery.' },
    ],
  },
};

/** Short radio lines keyed by what happened. `{planet}` is replaced with the planet name. */
export const RADIO: Record<string, RadioLine[]> = {
  landed: [{ speaker: 'Ship AI', text: 'Boots on the ground. Stay close to the ship until we know what is out there.' }],
  crash: [{ speaker: 'Ship AI', text: 'That was not a landing. Parts are scattered everywhere, and the noise will draw goons.' }],
  goons: [
    { speaker: 'Ship AI', text: 'Spore readings spiking. Something is coming up out of the ground.' },
    { speaker: 'Ship AI', text: 'Goon swarm. They do not care whose planet this is.' },
  ],
  shipDestroyed: [{ speaker: 'Authority Dispatch', text: 'Your ship has been towed. The repair cost has been added to your contract.' }],
  stage: [{ speaker: 'Ship AI', text: 'New objective on the panel.' }],
  'thessa.4': [{ speaker: 'Veyari elder', text: 'You ate our bread and read our stones. Now you come for the herds. So be it.' }],
  'obrun.1': [{ speaker: 'Survey log', text: 'Day 12. The Kolm let us camp at the shaft. They are curious and kind. Orders say to keep mapping.' }],
  'obrun.4': [{ speaker: 'Kolm voice', text: 'Two guard the heart. Kill one, the other wakes it. You will not get through quietly.' }],
  'kessrel.1': [{ speaker: 'Ship AI', text: 'Those patrols are not automated. Someone is piloting them.' }],
  'kessrel.4': [{ speaker: 'Aurek archive', text: 'The Titan holds the foundry core. Pull it, and Kessrel stops turning.' }],
  conquered: [{ speaker: 'Authority Dispatch', text: '{planet} is claimed. Colony charter granted. Well done, crew.' }],
};

/** Lore the crew recovers: Veyari carvings, Obrun survey logs, the Aurek archive. */
export const LORE: LoreEntry[] = [
  { id: 'lore.thessa.carving1', planet: 'planet.thessa', title: 'Veyari carving: the three fires', text: 'Three fires in a ring, each on its own world. A line of herders walks between them, keeping them lit.' },
  { id: 'lore.thessa.carving2', planet: 'planet.thessa', title: 'Veyari carving: the strangers', text: 'Ships with long shadows land in the valley. Under them, the fires are shown going out one by one.' },
  { id: 'lore.thessa.carving3', planet: 'planet.thessa', title: 'Veyari carving: the keepers', text: 'The herders, the diggers under the rock, and the makers of iron stand together holding the ring.' },
  { id: 'lore.obrun.log1', planet: 'planet.obrun', title: 'Survey log 3', text: 'Confirmed: Kolm population in the tens of thousands. Forwarded to Meridian command. Reply: "Proceed. Classify the planet as empty."' },
  { id: 'lore.obrun.log2', planet: 'planet.obrun', title: 'Survey log 9', text: 'Command has the Veyari and Aurek files too. They knew about every people before a single crew was hired.' },
  { id: 'lore.obrun.log3', planet: 'planet.obrun', title: 'Survey log 14, last entry', text: 'We tried to warn the contract crews. Command cut our engines over the shaft. If you are reading this, they sent you anyway.' },
  { id: 'lore.kessrel.archive1', planet: 'planet.kessrel', title: 'Aurek archive: the ring', text: 'The three peoples tend the cores of three worlds. Without them the cores drift, and the planets shake apart.' },
  { id: 'lore.kessrel.archive2', planet: 'planet.kessrel', title: 'Aurek archive: intercepted orders', text: 'Meridian fleet order: once all three claims are planted, strip the cores for fuel. The colonies are to be evacuated or written off.' },
];

export const CHOICE = {
  title: 'Kessrel is yours. What happens to it?',
  options: {
    authority: { label: 'Hand Kessrel to the Authority', detail: 'Keep the contract and the pay. The fleet lands its strip-miners.' },
    defiance: { label: 'Turn the Authority fleet away', detail: 'Break the contract and hold the planets for the colonies you built.' },
  } satisfies Record<EndingChoice, { label: string; detail: string }>,
};

export const ENDING_RADIO: Record<EndingChoice, RadioLine[]> = {
  authority: [
    { speaker: 'Authority Dispatch', text: 'Signal received. Strip-miners are on their way down. Keep the Aurek off them.' },
    { speaker: 'Aurek archive', text: 'You were warned. The ring will not hold.' },
  ],
  defiance: [
    { speaker: 'Authority Dispatch', text: 'Crew, that is a breach of contract. We are coming down to take the claim ourselves.' },
    { speaker: 'Veyari elder', text: 'The keepers will stand with you. Hold the ring.' },
  ],
};

export const FINAL_SCREENS: Record<EndingChoice, { title: string; text: string }> = {
  authority: {
    title: 'Contract fulfilled',
    text: 'The Authority paid in full. Within a year the cores of Thessa, Obrun and Kessrel were stripped for fuel, and the colonies were moved to the next frontier. Your ship flies on, well paid and a long way from the ring.',
  },
  defiance: {
    title: 'The ring holds',
    text: 'The Authority fleet turned back from Kessrel. The Veyari, the Kolm and the Aurek still tend the three cores, and your colonies trade with them across the ring. Your contract is void, and the planets are still there.',
  },
};
