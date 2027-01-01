/** Player-count scaling, up to 6 players. */
export const MAX_PLAYERS = 6;

function clampPlayers(n: number): number {
  return Math.min(MAX_PLAYERS, Math.max(1, Math.round(n)));
}

/** HP multiplier: 1.0 solo, +35% per extra player (2.75x at 6). */
export function hpScale(players: number): number {
  return 1 + 0.35 * (clampPlayers(players) - 1);
}

/** Group size: +25% per extra player (2.25x at 6), at least 1. */
export function countScale(base: number, players: number): number {
  return Math.max(1, Math.round(base * (1 + 0.25 * (clampPlayers(players) - 1))));
}
