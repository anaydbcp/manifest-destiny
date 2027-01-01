/** Ground height under (x, z) for villages and villagers. Flat (0) until a scene sets it. */
export type GroundFn = (x: number, z: number) => number;

let ground: GroundFn = () => 0;

/** Set by NpcWorld from its `ground` option; `null` goes back to flat ground. */
export function setNpcGround(fn: GroundFn | null): void {
  ground = fn ?? (() => 0);
}

export function npcGround(x: number, z: number): number {
  const y = ground(x, z);
  return Number.isFinite(y) ? y : 0;
}
