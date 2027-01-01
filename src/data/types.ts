/** Shared data definitions. Every def has a unique string `id`. See README.md for field docs. */

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export type Element = 'none' | 'shock' | 'cryo' | 'burn' | 'void';

export type ItemCategory = 'gun' | 'gunPart' | 'upgrade' | 'shipResource' | 'material' | 'goonJelly' | 'cosmetic';

/** Individual drops: each player sees their own. Shared drops go to the ship's hold. */
export type DropMode = 'individual' | 'shared';

export interface ItemDef {
  id: string;
  name: string;
  /** Manifest id or path of the icon. */
  icon: string;
  rarity: Rarity;
  category: ItemCategory;
  drop: DropMode;
  stackSize?: number;
  description?: string;
  /** For category 'gun': the GunDef id. For 'gunPart': the GunPartDef id. */
  ref?: string;
}

export type GunFamily = 'pistol' | 'rifle' | 'smg' | 'shotgun' | 'sniper' | 'launcher' | 'beam';
export type FireMode = 'hitscan' | 'projectile';

export interface GunDef {
  id: string;
  name: string;
  family: GunFamily;
  mode: FireMode;
  /** Shots per second. */
  fireRate: number;
  damage: number;
  /** Cone half-angle in degrees. */
  spread: number;
  magazine: number;
  /** Seconds. */
  reload: number;
  /** Meters. */
  range: number;
  element: Element;
  /** Pellets per shot (shotguns). */
  pellets?: number;
  /** Projectile speed m/s (mode 'projectile'). */
  projectileSpeed?: number;
  /** Degrees of kick per shot. */
  recoil?: number;
  /** Asset manifest id or path. */
  model: string;
  /** Kenney crosshair id or path. */
  crosshair?: string;
  /** Legendary special effect id, handled by combat/. */
  special?: string;
}

export type GunPartSlot = 'barrel' | 'stock' | 'scope' | 'magazine' | 'core';

/** Additive (`add`) and multiplicative (`mul`) modifiers on GunDef numeric stats. */
export type GunStatKey = 'fireRate' | 'damage' | 'spread' | 'magazine' | 'reload' | 'range' | 'recoil' | 'projectileSpeed';
export interface StatMods {
  add?: Partial<Record<GunStatKey, number>>;
  mul?: Partial<Record<GunStatKey, number>>;
}

export interface GunPartDef {
  id: string;
  name: string;
  slot: GunPartSlot;
  rarity: Rarity;
  mods: StatMods;
  /** Cores can set the element. */
  element?: Element;
  model: string;
  /** Crafting cost: item id -> count (goon jelly for strong cores). */
  cost?: Record<string, number>;
}

export type Faction = 'veyari' | 'kolm' | 'aurek' | 'pirate' | 'wildlife' | 'goon' | 'authority';

export interface EnemyDef {
  id: string;
  name: string;
  faction: Faction;
  model: string;
  hp: number;
  /** m/s */
  speed: number;
  damage: number;
  /** Damage multipliers by element; >1 is a weakness. */
  weaknesses?: Partial<Record<Element, number>>;
  /** Multiplier on hits to weak-point hitboxes. */
  weakPointMult?: number;
  lootTable: string;
  behavior: 'melee' | 'ranged' | 'swarm' | 'tank' | 'flyer' | 'boss';
}

export type PlanetType = 'verdant' | 'cavern' | 'foundry';
export type Hazard = 'toxicSwamp' | 'caveIn' | 'darkness' | 'heatVent' | 'liveWire';

export interface PlanetDef {
  id: string;
  name: string;
  type: PlanetType;
  /** Toon palette: ground, rock, foliage, accent, fog, sun (hex strings). */
  palette: { ground: string; rock: string; foliage: string; accent: string; fog: string; sun: string };
  skybox: string;
  /** m/s^2, Earth = 9.81 */
  gravity: number;
  hazards: Hazard[];
  nativeFaction: Faction;
  chain: string;
  /** Kit packs the generator may use (asset manifest pack names). */
  kits: string[];
  seedRules: {
    villages: number;
    poiMin: number;
    poiMax: number;
    dungeonsMin: number;
    dungeonsMax: number;
    resourceNodes: number;
    beacons: number;
    /** Region radius in meters. */
    radius: number;
  };
  difficulty: 1 | 2 | 3;
}

export interface LootEntry {
  /** Item id, or `table:<id>` to roll a nested table. */
  item: string;
  weight: number;
  min?: number;
  max?: number;
}

export interface LootTable {
  id: string;
  /** Number of rolls. */
  rolls: number;
  /** Chance of rolling nothing per roll (0..1). */
  emptyChance?: number;
  entries: LootEntry[];
  /** Items always dropped. */
  guaranteed?: LootEntry[];
}

export type StageType = 'kill' | 'collect' | 'interact' | 'escort' | 'defend' | 'dungeon' | 'puzzle' | 'boss' | 'reach' | 'npcQuest';

export interface StageDef {
  id: string;
  type: StageType;
  title: string;
  /** Target ids with required counts (enemy ids, item ids, POI ids...). */
  targets: Array<{ id: string; count: number; label?: string }>;
  /** Shown when the stage is revealed (stages appear one at a time). */
  reveal: string;
  /** Saving a checkpoint on completion. */
  checkpoint: boolean;
  /** Chance (0..1) this stage triggers a goon attack on start. */
  goonChance?: number;
}

export interface ObjectiveChainDef {
  id: string;
  planet: string;
  name: string;
  stages: StageDef[];
  reward: string;
}

export interface GoonWaveDef {
  id: string;
  /** Per wave: goon enemy ids and counts for a 1-player crew. */
  waves: Array<{ goons: Array<{ enemy: string; count: number }>; delay?: number }>;
  /** Extra fraction of goons per player beyond the first (e.g. 0.5 = +50% each). */
  perPlayerScale: number;
  maxPlayers: 6;
  lootTable: string;
}

/** Registry kinds. */
export interface DefKinds {
  item: ItemDef;
  gun: GunDef;
  gunPart: GunPartDef;
  enemy: EnemyDef;
  planet: PlanetDef;
  loot: LootTable;
  chain: ObjectiveChainDef;
  goonWave: GoonWaveDef;
}
export type DefKind = keyof DefKinds;
