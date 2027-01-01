import type { PlayerController } from '../player';
import type { EnemyTarget } from './types';

/** Wrap a W2 PlayerController as something enemies can fight: `enemies.registerTarget(playerTarget(pc))`. */
export function playerTarget(pc: PlayerController): EnemyTarget {
  return {
    id: pc.id,
    kind: 'player',
    get position() {
      return pc.position;
    },
    health: pc.health,
    isDowned: () => pc.state.downed,
    radius: 0.4,
  };
}
