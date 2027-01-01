import type { GunDef, GunPartDef, GunStatKey } from '../data/types';

export type GunStats = Pick<GunDef, GunStatKey> & { pellets: number; element: GunDef['element'] };

const KEYS: GunStatKey[] = ['fireRate', 'damage', 'spread', 'magazine', 'reload', 'range', 'recoil', 'projectileSpeed'];

/** Final gun stats after attaching parts (W8 workbench uses the same function). */
export function computeStats(gun: GunDef, parts: GunPartDef[] = []): GunStats {
  const s: GunStats = {
    fireRate: gun.fireRate, damage: gun.damage, spread: gun.spread, magazine: gun.magazine, reload: gun.reload,
    range: gun.range, recoil: gun.recoil ?? 1, projectileSpeed: gun.projectileSpeed ?? 60,
    pellets: gun.pellets ?? 1, element: gun.element,
  };
  for (const p of parts) {
    for (const k of KEYS) {
      if (p.mods.add?.[k] != null) s[k] += p.mods.add[k]!;
      if (p.mods.mul?.[k] != null) s[k] *= p.mods.mul[k]!;
    }
    if (p.element && p.element !== 'none') s.element = p.element;
  }
  s.magazine = Math.max(1, Math.round(s.magazine));
  return s;
}

/** Client-side weapon state: cadence, ammo, reload and recoil. Hits are resolved on the host. */
export class Weapon {
  stats: GunStats;
  mag: number;
  reserve: number;
  private cooldown = 0;
  private reloadT = 0;
  /** Current recoil bloom in degrees (decays). */
  bloom = 0;

  constructor(readonly def: GunDef, readonly parts: GunPartDef[] = [], reserve = Infinity) {
    this.stats = computeStats(def, parts);
    this.mag = this.stats.magazine;
    this.reserve = reserve;
  }

  get reloading(): boolean {
    return this.reloadT > 0;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - dt * 8);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const need = this.stats.magazine - this.mag;
        const take = Math.min(need, this.reserve);
        this.mag += take;
        if (Number.isFinite(this.reserve)) this.reserve -= take;
      }
    }
  }

  /** True if a shot goes out now (consumes ammo). Auto-reloads on empty. */
  tryFire(): boolean {
    if (this.reloadT > 0 || this.cooldown > 0) return false;
    if (this.mag <= 0) {
      this.startReload();
      return false;
    }
    this.mag--;
    this.cooldown = 1 / this.stats.fireRate;
    this.bloom = Math.min(this.bloom + (this.stats.recoil ?? 1), 8);
    return true;
  }

  startReload(): void {
    if (this.reloadT > 0 || this.mag >= this.stats.magazine || this.reserve <= 0) return;
    this.reloadT = this.stats.reload;
  }

  /** Spread cone half-angle in degrees for the next shot. */
  currentSpread(aiming: boolean): number {
    return (this.stats.spread + this.bloom * 0.4) * (aiming ? 0.5 : 1);
  }
}

/** Kenney Crosshair Pack style per family (built-in fallbacks in ui/). */
export const FAMILY_CROSSHAIR: Record<GunDef['family'], string> = {
  pistol: 'dot', rifle: 'cross', smg: 'cross', shotgun: 'circle', sniper: 'scope', launcher: 'circle', beam: 'dot',
};
