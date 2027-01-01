import type { StandingTier } from '../factions';
import type { NpcPeople, NpcRole } from './types';

/** What the crew has done, as far as dialogue cares. Kept by NpcWorld (synced with the quests). */
export interface CrewHistory {
  questsDone: number;
  burned: string[];
  nativesKilled: number;
  defended: number;
}

export interface DialogueOption {
  key: 'quest' | 'trade' | 'bye' | 'rumor';
  text: string;
}

export interface DialogueLine {
  text: string;
  options: DialogueOption[];
}

const GREET: Record<NpcPeople, Record<StandingTier, string[]>> = {
  veyari: {
    hostile: ['Leave our roots, burner.', 'The trees remember you. So do we.'],
    wary: ['Walk softly, sky-folk.', 'Your ship scared the grazers.'],
    neutral: ['Sky-folk. What do you want in the grove?', 'The roots hum today. Speak.'],
    friendly: ['Friend of the grove! Sit, eat.', 'The wardens speak well of you.'],
    allied: ['Rootkin! The grove is yours.', 'Sing with us tonight, rootkin.'],
  },
  kolm: {
    hostile: ['Back to the surface, thief.', 'Stone does not forgive.'],
    wary: ['Keep your hands off the ore.', 'Hm. Surface-walkers.'],
    neutral: ['The deep is listening. Speak plainly.', 'You smell of engine oil.'],
    friendly: ['Warm stone to you, friend.', 'The forges are lit for you.'],
    allied: ['Stone-sibling! Take what you need.', 'Our tunnels are your tunnels.'],
  },
  aurek: {
    hostile: ['Target acquired. Leave.', 'Foundry law: burners are slag.'],
    wary: ['State your purpose. Quickly.', 'Sensors say you are trouble.'],
    neutral: ['Foundry protocol allows you to speak.', 'You are in the heat zone. Be brief.'],
    friendly: ['Registered friend. Welcome to the foundry.', 'Your record is clean. Good.'],
    allied: ['Honoured alloy-kin. Proceed anywhere.', 'The Titan watches over you too.'],
  },
  authority: {
    hostile: ['Your licence is revoked, crew.', 'Authority has nothing for you.'],
    wary: ['Contracts first, then trade.', 'We are watching your record.'],
    neutral: ['Meridian Expansion Authority. Fuel and parts, standard rates.', 'Need fuel? We have fuel.'],
    friendly: ['Good to see a reliable crew.', 'Preferred rates for you today.'],
    allied: ['Priority crew! Best stock is yours.', 'The Authority thanks you for your service.'],
  },
};

const HISTORY: Array<{ when: (h: CrewHistory, people: NpcPeople) => boolean; text: string }> = [
  { when: (h) => h.burned.length > 0, text: 'We heard what happened to the burned village.' },
  { when: (h) => h.defended > 0, text: 'You stood with us against the goons. We remember.' },
  { when: (h) => h.questsDone >= 2, text: 'Word travels: you help people here.' },
  { when: (h) => h.nativesKilled >= 5, text: 'Too many of our people fell to your guns.' },
];

const RUMORS = [
  'Scrap pirates camp past the ridge. They take anything that shines.',
  'The goons come when the ground is noisy. Build quietly.',
  'Old vaults sleep under the hills. Opening one wakes the swarm.',
];

/** Build what an NPC says when a player talks to them. Deterministic per `seed`. */
export function greeting(people: NpcPeople, role: NpcRole, tier: StandingTier, history: CrewHistory, seed: number, canOfferQuest: boolean): DialogueLine {
  const pool = GREET[people][tier];
  let text = pool[seed % pool.length]!;
  const h = HISTORY.find((x) => x.when(history, people));
  if (h) text += ` ${h.text}`;
  const options: DialogueOption[] = [];
  if (tier === 'hostile') return { text, options: [{ key: 'bye', text: 'Leave' }] };
  if (canOfferQuest && (role === 'elder' || role === 'farmer' || role === 'guard')) options.push({ key: 'quest', text: 'Need any help?' });
  if (role === 'trader') options.push({ key: 'trade', text: 'Show me your goods' });
  options.push({ key: 'rumor', text: 'Heard anything?' }, { key: 'bye', text: 'Goodbye' });
  return { text, options };
}

export function rumor(seed: number): string {
  return RUMORS[seed % RUMORS.length]!;
}
