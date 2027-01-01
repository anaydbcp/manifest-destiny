import type { Vec3Like } from '../events';

/** One boss fight as the HUD sees it. Emitted on every machine whenever it changes. */
export interface BossHealthView {
  fightId: string;
  bossId: string;
  name: string;
  hp: number;
  maxHp: number;
  phase: number;
  phases: number;
  /** Damage to the main body is ignored right now (pylons up, twin down, core exposed...). */
  invulnerable: boolean;
  /** Short hint for the bar, e.g. "Destroy the pylons together". */
  note: string;
  /** Extra bars for multi-part bosses (the Kolm twins). */
  parts: Array<{ label: string; hp: number; maxHp: number; downed: boolean }>;
}

declare module '../../core/EventBus' {
  interface GameEvents {
    /** A boss arena was entered and the fight began. */
    'bosses:fightStarted': { fightId: string; bossId: string; name: string; arena: Vec3Like; radius: number };
    /** Boss health bar for the HUD (every machine). `null`-like end is `bosses:fightEnded`. */
    'bosses:health': BossHealthView;
    'bosses:phaseChanged': { fightId: string; bossId: string; phase: number; phases: number };
    /** The arena should change shape (raise cover, drop walls, hazards). `layout` names the new shape. */
    'bosses:arenaChanged': { fightId: string; bossId: string; phase: number; layout: string };
    /** Short line for the HUD or kill feed ("The warden rises again!"). */
    'bosses:message': { fightId: string; text: string; kind: 'info' | 'warn' | 'good' };
    /** Fight over, won or reset. The HUD hides the bar. */
    'bosses:fightEnded': { fightId: string; bossId: string; won: boolean };
    /** Won. objectives/ completes `boss` stages whose target id is `id`. */
    'bosses:bossKilled': { id: string; fightId: string; name: string; planet: string; position: Vec3Like };
    /** Loot for the win: loot/ already got a `loot:roll` for `table`; `trophy` is the planet trophy item id. */
    'bosses:loot': { fightId: string; bossId: string; table: string; trophy: string; planet: string; point: [number, number, number] };
    /** True while any boss fight runs. goons/ should hold back ambushes and GOON ATTACK waves. */
    'bosses:fightActive': { active: boolean };
    /** Crew wiped or left: the boss reset to full health. */
    'bosses:fightReset': { fightId: string; bossId: string; reason: 'wiped' | 'left' };
  }
}

export {};
