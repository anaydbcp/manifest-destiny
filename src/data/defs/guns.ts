import type { GunDef, GunPartDef } from '../types';

/** Model ids refer to Quaternius Sci-Fi Modular Guns entries in public/assets/manifest.json. */
export const GUNS: GunDef[] = [
  { id: 'gun.pistol.sidearm', name: 'Meridian Sidearm', family: 'pistol', mode: 'hitscan', fireRate: 4, damage: 14, spread: 1.2, magazine: 12, reload: 1.2, range: 60, element: 'none', recoil: 1.5, model: 'gun.pistol', crosshair: 'crosshair.dot' },
  { id: 'gun.rifle.survey', name: 'Survey Rifle', family: 'rifle', mode: 'hitscan', fireRate: 8, damage: 11, spread: 1.6, magazine: 30, reload: 1.8, range: 90, element: 'none', recoil: 1, model: 'gun.rifle', crosshair: 'crosshair.cross' },
  { id: 'gun.shotgun.breacher', name: 'Breacher', family: 'shotgun', mode: 'hitscan', fireRate: 1.2, damage: 9, pellets: 8, spread: 7, magazine: 6, reload: 2.4, range: 25, element: 'none', recoil: 5, model: 'gun.shotgun', crosshair: 'crosshair.circle' },
  { id: 'gun.smg.swarmcutter', name: 'Swarmcutter', family: 'smg', mode: 'hitscan', fireRate: 13, damage: 7, spread: 3, magazine: 40, reload: 1.5, range: 40, element: 'shock', recoil: 0.7, model: 'gun.smg', crosshair: 'crosshair.cross' },
  { id: 'gun.sniper.longwatch', name: 'Longwatch', family: 'sniper', mode: 'hitscan', fireRate: 0.9, damage: 80, spread: 0.1, magazine: 5, reload: 2.8, range: 250, element: 'none', recoil: 6, model: 'gun.sniper', crosshair: 'crosshair.scope' },
  { id: 'gun.launcher.mortar', name: 'Pocket Mortar', family: 'launcher', mode: 'projectile', fireRate: 0.8, damage: 60, spread: 0.5, magazine: 4, reload: 3, range: 80, projectileSpeed: 35, element: 'burn', recoil: 4, model: 'gun.launcher', crosshair: 'crosshair.circle' },
  { id: 'gun.legendary.veyari-thorn', name: "Veyari Thorn", family: 'rifle', mode: 'projectile', fireRate: 5, damage: 18, spread: 0.8, magazine: 24, reload: 1.6, range: 120, projectileSpeed: 90, element: 'burn', recoil: 1, model: 'gun.rifle', crosshair: 'crosshair.cross', special: 'splitOnHit' },
];

export const GUN_PARTS: GunPartDef[] = [
  { id: 'part.barrel.long', name: 'Long Barrel', slot: 'barrel', rarity: 'common', mods: { mul: { range: 1.25, spread: 0.85 } }, model: 'gunpart.barrel.long' },
  { id: 'part.barrel.short', name: 'Stub Barrel', slot: 'barrel', rarity: 'common', mods: { mul: { range: 0.8, fireRate: 1.1 } }, model: 'gunpart.barrel.short' },
  { id: 'part.stock.brace', name: 'Brace Stock', slot: 'stock', rarity: 'uncommon', mods: { mul: { recoil: 0.7 } }, model: 'gunpart.stock' },
  { id: 'part.scope.x2', name: '2x Scope', slot: 'scope', rarity: 'uncommon', mods: { mul: { spread: 0.7, range: 1.1 } }, model: 'gunpart.scope' },
  { id: 'part.mag.extended', name: 'Extended Mag', slot: 'magazine', rarity: 'rare', mods: { mul: { magazine: 1.5, reload: 1.15 } }, model: 'gunpart.mag' },
  { id: 'part.core.shock', name: 'Shock Core', slot: 'core', rarity: 'rare', element: 'shock', mods: { mul: { damage: 1.05 } }, model: 'gunpart.core', cost: { 'mat.goon-jelly': 3, 'mat.alloy': 2 } },
  { id: 'part.core.cryo', name: 'Cryo Core', slot: 'core', rarity: 'rare', element: 'cryo', mods: { mul: { damage: 1.05 } }, model: 'gunpart.core', cost: { 'mat.goon-jelly': 3, 'mat.alloy': 2 } },
  { id: 'part.core.void', name: 'Void Core', slot: 'core', rarity: 'epic', element: 'void', mods: { mul: { damage: 1.15 } }, model: 'gunpart.core', cost: { 'mat.goon-jelly': 8, 'mat.crystal': 2 } },
];
