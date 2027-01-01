import { assets } from '../core';
import { defs } from '../data';
import { listEnemyDefs, STARTER_ENEMY_DEFS, type EnemyDefLike } from '../enemies';
import { BOSS_PART_DEFS } from '../enemies/bosses';
import { registerGoonDefs, isGoonDef } from '../goons/defs';
import { ACTORS, type ActorType } from '../space/actors';
import { PIECES, type PieceKind } from '../building';
import { playerCharacters } from '../player';

/** Everything the sandbox can spawn, read from the other folders' registries. */
export interface Catalog {
  enemies: EnemyDefLike[];
  goons: EnemyDefLike[];
  bosses: EnemyDefLike[];
  guns: Array<{ id: string; name: string }>;
  ships: Array<{ id: ActorType; name: string }>;
  pieces: Array<{ id: PieceKind; name: string }>;
  characters: string[];
  /** Manifest model ids that ship animation clips (characters, monsters, mechs, animation libraries). */
  animated: string[];
}

const isBossDef = (d: EnemyDefLike) => d.behavior === 'boss' || d.id.startsWith('boss') || /mech_warden/.test(d.id);
const isPart = (d: EnemyDefLike) => typeof d.model === 'string' && d.model.startsWith('boss.part');

export function buildCatalog(): Catalog {
  registerGoonDefs();
  const byId = new Map<string, EnemyDefLike>();
  for (const d of [...(defs.all('enemy') as unknown as EnemyDefLike[]), ...STARTER_ENEMY_DEFS, ...listEnemyDefs(), ...BOSS_PART_DEFS]) {
    if (!byId.has(d.id)) byId.set(d.id, d);
  }
  const all = [...byId.values()].filter((d) => !isPart(d));
  const goons = all.filter((d) => isGoonDef(d.id) || d.faction === 'goon');
  const bosses = all.filter((d) => !goons.includes(d) && isBossDef(d));
  const enemies = all.filter((d) => !goons.includes(d) && !bosses.includes(d));
  const animatedPacks = ['quaternius-ultimate-modular-characters', 'quaternius-ultimate-monsters', 'quaternius-animated-mech', 'quaternius-universal-animation-library', 'quaternius-universal-animation-library-2'];
  const animated = animatedPacks.flatMap((pack) => assets.find({ pack, type: 'model' }).filter((id) => id.startsWith(`${pack}.`))).sort();
  return {
    enemies,
    goons,
    bosses,
    guns: defs.all('gun').map((g) => ({ id: g.id, name: g.name })),
    ships: (Object.keys(ACTORS) as ActorType[]).map((id) => ({ id, name: ACTORS[id].name })),
    pieces: (Object.keys(PIECES) as PieceKind[]).map((id) => ({ id, name: PIECES[id].name })),
    characters: playerCharacters(),
    animated,
  };
}
