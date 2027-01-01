import { bus } from '../core';
import { net, type NetEntity } from '../net';
import { registerSaveable } from '../save';
import { FACTIONS, FACTION_INFO, NATIVE_PEOPLES, type FactionId, type RepReason, type StandingTier } from './types';

type StandingState = { [K in FactionId]: number };

export function tierOf(standing: number): StandingTier {
  if (standing <= -40) return 'hostile';
  if (standing < 0) return 'wary';
  if (standing < 30) return 'neutral';
  if (standing < 70) return 'friendly';
  return 'allied';
}

const TIER_ORDER: StandingTier[] = ['hostile', 'wary', 'neutral', 'friendly', 'allied'];

/** Ship upgrades Authority traders unlock at each tier (cumulative). */
export const AUTHORITY_UNLOCKS: Record<StandingTier, string[]> = {
  hostile: [],
  wary: [],
  neutral: ['res.fuel', 'res.hull-plate'],
  friendly: ['res.engine-part', 'upg.stamina-module', 'upg.jetpack-tank'],
  allied: ['upg.shield-cell', 'upg.health-core'],
};

/**
 * Crew-wide standing with every faction, -100..100. The host changes it; it syncs as a registered
 * net entity (`factions`) and saves under save id `factions`. Other folders call `reputation.change`
 * on the host, or just emit the events this listens to.
 */
export class Reputation implements NetEntity<StandingState> {
  readonly id = 'factions';
  readonly kind = 'factions';
  private s: StandingState = fresh();
  private wired = false;

  /** Register with net and save, and listen for gameplay events. Call once per scene that plays. */
  attach(): () => void {
    if (!net.entities.get(this.id)) net.entities.register(this);
    if (this.wired) return () => {};
    this.wired = true;
    const offs = [
      registerSaveable('factions', () => this.getState(), (st) => this.setState({ ...fresh(), ...(st as Partial<StandingState>) })),
      bus.on('enemies:enemyKilled', (e) => {
        const f = e.faction as FactionId;
        if ((NATIVE_PEOPLES as readonly string[]).includes(f)) this.change(f, -3, 'killedNative');
        else if (f === 'pirate') this.change('authority', 1, 'killedPirate');
        else if (f === 'goon') for (const p of NATIVE_PEOPLES) this.change(p, 0.5, 'killedGoon');
      }),
      bus.on('factions:contractDone', () => this.change('authority', 8, 'contract')),
    ];
    return () => {
      for (const off of offs) off();
      this.wired = false;
      net.entities.despawn(this.id);
    };
  }

  get(f: FactionId): number {
    return this.s[f];
  }
  tier(f: FactionId): StandingTier {
    return FACTION_INFO[f].alwaysHostile ? 'hostile' : tierOf(this.s[f]);
  }
  isHostile(f: FactionId): boolean {
    return this.tier(f) === 'hostile';
  }
  /** Colony raid chance multiplier for building/ (higher standing, fewer raids). */
  raidChanceMult(f: FactionId): number {
    return { hostile: 1.6, wary: 1.2, neutral: 1, friendly: 0.6, allied: 0.3 }[this.tier(f)];
  }
  /** Trader price multiplier (better standing, better trades). */
  priceMult(f: FactionId): number {
    return { hostile: 1.5, wary: 1.2, neutral: 1, friendly: 0.9, allied: 0.75 }[this.tier(f)];
  }
  /** Items Authority traders will sell right now. */
  authorityStock(): string[] {
    const t = TIER_ORDER.indexOf(this.tier('authority'));
    return TIER_ORDER.slice(0, t + 1).flatMap((k) => AUTHORITY_UNLOCKS[k]);
  }

  /** Host (or offline): change a standing. Clients' calls are ignored. */
  change(f: FactionId, delta: number, reason: RepReason): void {
    if (!net.isAuthority || FACTION_INFO[f].alwaysHostile || !delta) return;
    const before = this.s[f];
    const next = Math.max(-100, Math.min(100, Math.round((before + delta) * 10) / 10));
    if (next === before) return;
    this.s = { ...this.s, [f]: next };
    this.announce(f, before, next, reason);
  }

  getState(): StandingState {
    return { ...this.s };
  }
  setState(state: StandingState): void {
    const prev = this.s;
    this.s = { ...fresh(), ...state };
    for (const f of FACTIONS) if (prev[f] !== this.s[f]) this.announce(f, prev[f], this.s[f], 'trade', false);
  }
  lerp(_a: StandingState, b: StandingState): StandingState {
    return b;
  }

  private announce(f: FactionId, before: number, next: number, reason: RepReason, fromHost = true): void {
    bus.emit('factions:changed', { faction: f, standing: next, delta: next - before, reason: fromHost ? reason : 'trade', tier: tierOf(next) });
    if (tierOf(before) !== tierOf(next)) bus.emit('factions:tierChanged', { faction: f, from: tierOf(before), to: tierOf(next) });
  }
}

function fresh(): StandingState {
  const s = {} as StandingState;
  for (const f of FACTIONS) s[f] = FACTION_INFO[f].start;
  return s;
}

/** The crew's reputation (one per page). */
export const reputation = new Reputation();
