import { bus } from '../core';
import { defs } from '../data';
import { net, type Json } from '../net';
import { registerSaveable } from '../save';
import { FINALE_CHAINS, nextPlanet } from '../content';
import type {} from '../goons/events';
import type {} from '../ship';
import { BRIEFINGS, CHOICE, ENDING_RADIO, FINAL_SCREENS, LORE, RADIO, type EndingChoice, type LoreEntry, type RadioLine } from './beats';

export interface StoryState {
  /** Planet the crew is working on (or heading to). */
  planet: string | null;
  conquered: string[];
  lore: string[];
  briefed: string[];
  /** True once the Titan is down and the choice is open. */
  choiceOpen: boolean;
  ending: EndingChoice | null;
  finished: boolean;
}

const FRESH: StoryState = { planet: 'planet.thessa', conquered: [], lore: [], briefed: [], choiceOpen: false, ending: null, finished: false };
/** Seconds the crew has to vote once the first vote is in. */
export const VOTE_WINDOW = 20;

declare module '../core/EventBus' {
  interface GameEvents {
    // ---- inputs (host side): other folders emit these --------------------------------------
    /** Any story key: 'landed', 'crash', 'goons', a stage id ('thessa.4'), 'titanDefeated'… */
    'story:trigger': { key: string };
    /** objectives/ emits when a stage is revealed. */
    'story:stageStarted': { chainId: string; stageId: string };
    /** objectives/ emits when a planet's chain is done (the finale chains count too). */
    'story:planetConquered': { planet: string; chainId: string };
    /** A player picked up a lore item in the world (planets/ and dungeons/ place them). */
    'story:loreFound': { id: string; by?: string };
    // ---- outputs -----------------------------------------------------------------------------
    'story:radio': { speaker: string; text: string };
    'story:briefing': { planet: string; title: string };
    'story:lore': LoreEntry;
    'story:choiceOpen': { title: string; options: typeof CHOICE.options; seconds: number };
    'story:votes': { votes: Record<string, EndingChoice> };
    /** The ending is picked. objectives/ starts `finaleChain`. */
    'story:ending': { choice: EndingChoice; finaleChain: string };
    'story:finalScreen': { choice: EndingChoice; title: string; text: string };
    'story:state': StoryState;
  }
}

/**
 * Story beats for the campaign. The host decides what happens and broadcasts radio lines, lore
 * and the ending; everyone shows them. Stays in the background: radio subtitles and short logs.
 */
export class StoryDirector {
  state: StoryState = structuredClone(FRESH);
  private votes = new Map<string, EndingChoice>();
  private voteT = -1;
  private offs: Array<() => void> = [];

  constructor() {
    this.offs.push(
      registerSaveable('story', () => this.state, (s) => this.load(s as StoryState | null)),
      net.onEvent('story:radio', (p) => bus.emit('story:radio', p as { speaker: string; text: string })),
      net.onEvent('story:briefing', (p) => bus.emit('story:briefing', p as { planet: string; title: string })),
      net.onEvent('story:lore', (p) => bus.emit('story:lore', p as unknown as LoreEntry)),
      net.onEvent('story:choiceOpen', (p) => bus.emit('story:choiceOpen', p as never)),
      net.onEvent('story:votes', (p) => bus.emit('story:votes', p as never)),
      net.onEvent('story:ending', (p) => bus.emit('story:ending', p as never)),
      net.onEvent('story:finalScreen', (p) => bus.emit('story:finalScreen', p as never)),
      net.onEvent('story:state', (p) => { this.state = p as unknown as StoryState; bus.emit('story:state', this.state); }),
      net.handle('story:vote', (a, from) => this.hostVote(from || 'local', (a as { choice: EndingChoice }).choice)),
      // Host-side inputs.
      bus.on('story:trigger', ({ key }) => this.onKey(key)),
      bus.on('story:stageStarted', ({ stageId }) => this.onStage(stageId)),
      bus.on('story:planetConquered', ({ planet, chainId }) => this.onConquered(planet, chainId)),
      bus.on('story:loreFound', ({ id }) => this.collectLore(id)),
      bus.on('goons:waveStarted', ({ wave }) => { if (wave === 1 && Math.random() < 0.35) this.onKey('goons'); }),
      bus.on('ship:destroyed', () => this.onKey('shipDestroyed')),
    );
  }

  private get host(): boolean { return net.isAuthority; }

  // ---- host API ------------------------------------------------------------------------------
  /** Play a planet's mission briefing (before landing). Once per planet unless `force`. */
  brief(planet: string, force = false): void {
    if (!this.host) return;
    const b = BRIEFINGS[planet];
    if (!b || (!force && this.state.briefed.includes(planet))) return;
    if (!this.state.briefed.includes(planet)) this.state.briefed.push(planet);
    this.state.planet = planet;
    net.broadcast('story:briefing', { planet, title: b.title });
    this.radio(b.lines);
    this.publish();
  }

  /** Give the crew a lore entry (once). */
  collectLore(id: string): void {
    if (!this.host || this.state.lore.includes(id)) return;
    const entry = LORE.find((l) => l.id === id);
    if (!entry) return;
    this.state.lore.push(id);
    net.broadcast('story:lore', entry as unknown as Json);
    this.publish();
  }

  /** Lore on a planet the crew hasn't found yet (planets/ can place these). */
  missingLore(planet: string): LoreEntry[] {
    return LORE.filter((l) => l.planet === planet && !this.state.lore.includes(l.id));
  }

  /** Open the ending choice (after the Aurek Titan). */
  openChoice(): void {
    if (!this.host || this.state.ending || this.state.choiceOpen) return;
    this.state.choiceOpen = true;
    this.votes.clear();
    this.voteT = -1;
    net.broadcast('story:choiceOpen', { title: CHOICE.title, options: CHOICE.options, seconds: VOTE_WINDOW } as unknown as Json);
    this.publish();
  }

  /** Anyone: vote for an ending. The host resolves when everyone voted or the window closes. */
  vote(choice: EndingChoice): Promise<Json> {
    return net.hostCall('story:vote', { choice });
  }

  /** Host: step the vote timer. */
  update(dt: number): void {
    if (!this.host || this.voteT < 0) return;
    this.voteT -= dt;
    if (this.voteT <= 0) this.resolveVote();
  }

  /** Host: the finale chain is done. Shows the final screen to everyone. */
  finish(): void {
    if (!this.host || !this.state.ending || this.state.finished) return;
    this.state.finished = true;
    const s = FINAL_SCREENS[this.state.ending];
    net.broadcast('story:finalScreen', { choice: this.state.ending, ...s });
    this.publish();
  }

  // ---- host internals ------------------------------------------------------------------------
  private onKey(key: string): void {
    if (!this.host) return;
    if (key === 'titanDefeated') { this.openChoice(); return; }
    if (key.startsWith('lore.')) { this.collectLore(key); return; }
    if (key.startsWith('brief:')) { this.brief(key.slice(6)); return; }
    const lines = RADIO[key];
    if (lines) this.radio(key === 'goons' ? [lines[Math.floor(Math.random() * lines.length)]!] : lines);
  }

  private onStage(stageId: string): void {
    if (stageId === 'kessrel.5') { this.openChoice(); return; }
    if (RADIO[stageId]) this.onKey(stageId);
  }

  private onConquered(planet: string, chainId: string): void {
    if (!this.host) return;
    if (chainId === FINALE_CHAINS.authority || chainId === FINALE_CHAINS.defiance) { this.finish(); return; }
    if (!this.state.conquered.includes(planet)) this.state.conquered.push(planet);
    const name = defs.get('planet', planet)?.name ?? planet;
    this.radio(RADIO.conquered!.map((l) => ({ ...l, text: l.text.replace('{planet}', name) })));
    this.state.planet = nextPlanet(planet);
    this.publish();
  }

  private hostVote(player: string, choice: EndingChoice): Json {
    if (!this.state.choiceOpen || this.state.ending) throw new Error('No choice to make right now');
    if (choice !== 'authority' && choice !== 'defiance') throw new Error('Unknown choice');
    this.votes.set(player, choice);
    if (this.voteT < 0) this.voteT = VOTE_WINDOW;
    net.broadcast('story:votes', { votes: Object.fromEntries(this.votes) });
    const crew = net.isOnline ? Math.max(1, net.peers.size) : 1;
    if (this.votes.size >= crew) this.resolveVote();
    return { ok: true };
  }

  private resolveVote(): void {
    this.voteT = -1;
    if (this.state.ending || !this.votes.size) return;
    let a = 0, d = 0;
    for (const v of this.votes.values()) (v === 'authority' ? a++ : d++);
    const hostVote = this.votes.get(net.isOnline ? net.selfId ?? 'local' : 'local');
    const choice: EndingChoice = a > d ? 'authority' : d > a ? 'defiance' : hostVote ?? 'defiance';
    this.state.ending = choice;
    this.state.choiceOpen = false;
    const finaleChain = FINALE_CHAINS[choice];
    net.broadcast('story:ending', { choice, finaleChain });
    this.radio(ENDING_RADIO[choice]);
    this.publish();
  }

  private radio(lines: RadioLine[]): void {
    for (const l of lines) net.broadcast('story:radio', { speaker: l.speaker, text: l.text });
  }

  private publish(): void {
    if (this.host) net.broadcast('story:state', this.state as unknown as Json);
  }

  private load(s: StoryState | null): void {
    this.state = s ? { ...structuredClone(FRESH), ...structuredClone(s) } : structuredClone(FRESH);
    this.votes.clear();
    this.voteT = -1;
    this.publish();
  }

  dispose(): void { this.offs.forEach((f) => f()); }
}
