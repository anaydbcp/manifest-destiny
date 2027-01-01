import type { HealthComponent } from '../core/Health';
import type { Element } from '../data/types';

/** Anything that can be shot: players, dummies, enemies (enemies/ registers its own). */
export interface CombatTarget {
  id: string;
  /** Display name for the kill feed. */
  name: string;
  /** 'crew' for players; factions for enemies. Friendly fire applies between two 'crew' targets. */
  team: string;
  health: HealthComponent;
  isPlayer?: boolean;
  /** Rapier collider handles that belong to this target. */
  colliders: number[];
  /** Subset of `colliders` that are weak points (head, glowing sac...). */
  weakPoints?: number[];
  /** Element multipliers (>1 weak). */
  weaknesses?: Partial<Record<Element, number>>;
  weakPointMult?: number;
  /** World position for chain lightning and melee range checks. */
  position(): { x: number; y: number; z: number };
  /** Players: called on the host when revived / respawned. */
  onRevive?(): void;
  onRespawn?(point: { x: number; y: number; z: number }): void;
  /** Player backpack materials dropped in a salvage cache on bleed-out (loot/ fills this in). */
  backpackMaterials?(): Record<string, number>;
}

/** Shield that absorbs damage before health (void damage skips it). Regenerates after a delay. */
export class Shield {
  value: number;
  private sinceHit = 99;
  constructor(public max = 50, public regenDelay = 3, public regenRate = 20) {
    this.value = max;
  }
  absorb(amount: number): number {
    this.sinceHit = 0;
    const took = Math.min(this.value, amount);
    this.value -= took;
    return amount - took;
  }
  update(dt: number): void {
    this.sinceHit += dt;
    if (this.sinceHit > this.regenDelay) this.value = Math.min(this.max, this.value + this.regenRate * dt);
  }
}

export class TargetRegistry {
  private byId = new Map<string, CombatTarget>();
  private byCollider = new Map<number, CombatTarget>();
  readonly shields = new Map<string, Shield>();

  add(t: CombatTarget, shield?: Shield): void {
    this.remove(t.id);
    this.byId.set(t.id, t);
    for (const c of t.colliders) this.byCollider.set(c, t);
    if (shield) this.shields.set(t.id, shield);
  }
  remove(id: string): void {
    const t = this.byId.get(id);
    if (!t) return;
    for (const c of t.colliders) this.byCollider.delete(c);
    this.byId.delete(id);
    this.shields.delete(id);
  }
  /** Re-map colliders (e.g. a player's capsule is rebuilt on crouch). */
  setColliders(id: string, colliders: number[]): void {
    const t = this.byId.get(id);
    if (!t) return;
    for (const c of t.colliders) this.byCollider.delete(c);
    t.colliders = colliders;
    for (const c of colliders) this.byCollider.set(c, t);
  }
  get(id: string): CombatTarget | undefined {
    return this.byId.get(id);
  }
  byColliderHandle(h: number): CombatTarget | undefined {
    return this.byCollider.get(h);
  }
  all(): CombatTarget[] {
    return [...this.byId.values()];
  }
}
