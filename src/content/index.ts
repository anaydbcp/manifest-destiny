import { defs, loadStarterDefs } from '../data';
import { CONTENT_CHAINS, CONTENT_GOON_WAVES, FINALE_CHAINS, PLANET_ENEMY_MIX, PLANET_GOON_WAVE } from './chains';
import { CONTENT_ENEMIES } from './enemies';
import { CONTENT_ITEMS } from './items';
import { CONTENT_LOOT } from './loot';

export { FINALE_CHAINS, CONTENT_CHAINS, CONTENT_GOON_WAVES, PLANET_ENEMY_MIX, PLANET_GOON_WAVE, CONTENT_ENEMIES, CONTENT_ITEMS, CONTENT_LOOT };

/** The conquest order of the first release. */
export const PLANET_ORDER = ['planet.thessa', 'planet.obrun', 'planet.kessrel'] as const;

let registered = false;
/**
 * Register the tuned content on top of data/'s starter defs (same ids override). Runs once on
 * import; safe to call again. Returns any dangling references `defs.validate()` finds.
 */
export function registerContent(): string[] {
  loadStarterDefs();
  if (!registered) {
    registered = true;
    defs.register('item', CONTENT_ITEMS);
    defs.register('enemy', CONTENT_ENEMIES);
    defs.register('loot', CONTENT_LOOT);
    defs.register('chain', CONTENT_CHAINS);
    defs.register('goonWave', CONTENT_GOON_WAVES);
  }
  const problems = defs.validate();
  if (problems.length) console.warn('[content] dangling references', problems);
  return problems;
}
registerContent();

export { Campaign, PLANET_CHAIN, STAGE_PUZZLES, STAGE_SPAWNS, STAGE_BOSSES, REACH_POI, type PlanetLike, type CampaignOptions } from './campaign';

/** Next planet in the campaign after `planet`, or null after Kessrel. */
export function nextPlanet(planet: string | null): string | null {
  if (!planet) return PLANET_ORDER[0];
  const i = PLANET_ORDER.indexOf(planet as (typeof PLANET_ORDER)[number]);
  return i >= 0 && i < PLANET_ORDER.length - 1 ? PLANET_ORDER[i + 1]! : null;
}
