import { EventBus, bus } from '../core/EventBus';
import { audio } from './AudioManager';
import type { Cue } from './bank';

type Payload = Record<string, unknown> | null | undefined;
type Vec = [number, number, number];

/** Reads a position from a payload field that may be [x,y,z] or {x,y,z}. */
function at(p: Payload, ...keys: string[]): Vec | undefined {
  for (const k of keys) {
    const v = p?.[k];
    if (Array.isArray(v) && v.length >= 3 && v.every((n) => typeof n === 'number')) return [v[0], v[1], v[2]] as Vec;
    if (v && typeof v === 'object' && 'x' in v && 'z' in v) {
      const o = v as { x: number; y?: number; z: number };
      return [o.x, o.y ?? 0, o.z];
    }
  }
  return undefined;
}

/** Event → cue table. `where` names payload fields that hold a world position. */
const SIMPLE: Array<[event: string, cue: Cue | ((p: Payload) => Cue | null), where?: string[]]> = [
  // combat
  ['combat:projectile', (p) => (String(p?.shooter ?? '').startsWith('enemy') ? 'sfx.shotEnemy' : 'sfx.shot'), ['from']],
  ['combat:hit', 'sfx.hit', ['point']],
  ['combat:downed', 'ui.error'],
  ['combat:revived', 'sfx.shield'],
  ['combat:respawned', 'sfx.warp', ['point']],
  ['combat:crewWiped', 'sfx.bigExplosion'],
  ['combat:salvageCache', 'ui.pickup', ['point']],
  ['enemies:attack', 'sfx.shotEnemy', ['from']],
  ['enemies:enemyKilled', (p) => (p?.faction === 'goon' ? 'sfx.goon' : 'sfx.explosion'), ['position']],
  // goons
  ['goons:warning', 'ui.alarm'],
  ['goons:waveStarted', 'sfx.goon'],
  ['goons:waveCleared', 'ui.confirm'],
  ['goons:attackEnded', (p) => (p?.cleared ? 'ui.confirm' : null)],
  ['goons:popperBurst', 'sfx.explosion', ['at']],
  ['goons:landed', 'sfx.goon'],
  // ship and stations
  ['ship:impact', 'sfx.hit'],
  ['ship:partDamaged', 'sfx.hit'],
  ['ship:partRepaired', 'sfx.shield'],
  ['ship:repaired', 'sfx.powerUp'],
  ['ship:destroyed', 'sfx.bigExplosion'],
  ['stations:turretFire', 'sfx.shotHeavy'],
  ['stations:hop', 'ui.toggle'],
  ['stations:breach', 'ui.alarm'],
  ['stations:patched', 'ui.confirm'],
  ['stations:countermeasure', 'sfx.thruster'],
  ['stations:marked', 'ui.ping'],
  ['stations:callout', 'ui.tick'],
  // travel, landing, planets
  ['starmap:travelStarted', 'sfx.warp'],
  ['starmap:arrived', 'sfx.warp'],
  ['starmap:encounter', 'ui.alarm'],
  ['starmap:colonyWarning', 'ui.alarm'],
  ['starmap:colonyFounded', 'ui.confirm'],
  ['starmap:conquered', 'ui.confirm'],
  ['landing:start', 'sfx.thruster'],
  ['landing:result', 'sfx.thruster'],
  ['landing:recoveryComplete', 'ui.confirm'],
  ['planets:beaconActivated', 'sfx.powerUp'],
  ['planets:fastTravel', 'sfx.warp'],
  ['planets:caveIn', 'sfx.bigExplosion'],
  // objectives, loot, dungeons, puzzles, npcs
  ['objectives:stageStarted', 'ui.reveal'],
  ['objectives:stageCompleted', 'ui.confirm'],
  ['objectives:planetConquered', 'sfx.powerUp'],
  ['objectives:collected', 'ui.pickup'],
  ['objectives:interacted', 'sfx.terminal'],
  ['loot:dropSpawned', 'ui.tick'],
  ['loot:dropTaken', 'ui.pickup'],
  ['loot:upgradeApplied', 'sfx.powerUp'],
  ['dungeons:roomLocked', 'sfx.doorClose'],
  ['dungeons:roomCleared', 'sfx.doorOpen'],
  ['dungeons:vaultOpened', 'sfx.doorOpen'],
  ['dungeons:secretFound', 'ui.reveal'],
  ['dungeons:trapTriggered', 'sfx.explosion'],
  ['dungeons:trapDisarmed', 'ui.confirm'],
  ['dungeons:checkpoint', 'ui.confirm'],
  ['puzzles:solved', 'sfx.doorOpen'],
  ['puzzles:mistake', 'ui.error'],
  ['npcs:questStarted', 'ui.reveal'],
  ['npcs:questDone', 'ui.confirm'],
  ['npcs:questFailed', 'ui.error'],
  ['npcs:purchase', 'ui.pickup'],
  ['factions:tierChanged', 'ui.reveal'],
  // player, pvp, saves
  ['player:ping', 'ui.ping'],
  ['player:interact', 'ui.click'],
  ['player:dodge', 'sfx.thruster'],
  ['player:revived', 'sfx.shield'],
  ['pvp:kill', 'ui.tick'],
  ['pvp:ended', 'ui.confirm'],
  ['save:saved', 'ui.tick'],
  ['save:error', 'ui.error'],
  // HUD events
  ['ui:hitMarker', (p) => (p?.kill ? 'ui.confirm' : 'ui.tick')],
  ['ui:toast', (p) => (p?.kind === 'good' ? 'ui.confirm' : p?.kind === 'bad' ? 'ui.error' : p?.kind === 'warn' ? 'ui.alarm' : 'ui.tick')],
  ['ui:goonCleared', 'ui.confirm'],
  ['ui:pauseChanged', (p) => (p?.paused ? 'ui.open' : 'ui.close')],
];

/** Scenes that get the engine hum. */
const ENGINE_SCENES = /ship|station|space|starmap|pvp-ship/;

let installed = false;

/** Wire every game event to its sound. Safe to call more than once. */
export function installAudioHooks(): void {
  if (installed) return;
  installed = true;
  const loose = bus as unknown as EventBus<Record<string, Payload>>;
  for (const [event, cue, where] of SIMPLE) {
    loose.on(event, (p) => {
      const c = typeof cue === 'function' ? cue(p) : cue;
      if (c) audio.play(c, { at: where ? at(p, ...where) : undefined });
    });
  }
  bus.on('scene:changed', ({ to }) => {
    if (ENGINE_SCENES.test(to)) void audio.loop('engine', 'amb.engine');
    else audio.stopLoop('engine');
  });
  // Buttons anywhere in the UI overlay or the lobby click.
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('button, .md-btn')) audio.play('ui.click');
    }, true);
  }
}
