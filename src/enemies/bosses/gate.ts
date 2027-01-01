import type { HealthComponent } from '../../core/Health';

/**
 * Decides what a hit on a boss part really does. `amount` is after combat's multipliers;
 * `apply(n)` deals `n` to this part for real and returns what it dealt. Return the damage dealt.
 */
export type DamageGate = (amount: number, source: string | undefined, apply: (n: number) => number) => number;

const originals = new WeakMap<HealthComponent, HealthComponent['takeDamage']>();

/**
 * Route every hit on `health` (combat's `applyHit`, `enemies.damage`, burn ticks) through `gate`.
 * Host only matters: clients mirror HP from snapshots.
 */
export function gateHealth(health: HealthComponent, gate: DamageGate): void {
  const orig = originals.get(health) ?? health.takeDamage.bind(health);
  originals.set(health, orig);
  health.takeDamage = (amount: number, source?: string) => {
    if (!(amount > 0)) return 0;
    return gate(amount, source, (n) => orig(n, source));
  };
}

/** Deal damage that skips the gate (finishing blows, forwarding weak-spot hits to the body). */
export function rawDamage(health: HealthComponent, amount: number, source?: string): number {
  const orig = originals.get(health);
  return orig ? orig(amount, source) : health.takeDamage(amount, source);
}

/** Kill a part outright, skipping its gate. */
export function rawKill(health: HealthComponent, source?: string): void {
  if (!health.isDead) rawDamage(health, health.hp + 1, source);
}

/** Cap a hit so the part is left on 1 HP, and report whether it would have been lethal. */
export function capLethal(health: HealthComponent, amount: number): { amount: number; lethal: boolean } {
  if (amount >= health.hp) return { amount: Math.max(0, health.hp - 1), lethal: true };
  return { amount, lethal: false };
}
