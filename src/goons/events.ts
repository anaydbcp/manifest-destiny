import type { Vec3Like } from '../enemies/events';

/** Why goon pressure rose. Other folders emit `goons:pressure` with one of these. */
export type GoonPressureReason = 'loot' | 'build' | 'trap' | 'loud' | 'explosion' | 'idle' | 'random' | 'other';

/** What started an attack. `vault`, `crash`, `trap` and `debug` always start one (they skip the quiet-time rules). */
export type GoonTrigger = 'pressure' | 'random' | 'vault' | 'crash' | 'trap' | 'debug';

declare module '../core/EventBus' {
  interface GameEvents {
    // ---- inputs: other folders emit these (host side) ---------------------------------------
    /** Raise the hidden goon pressure. `amount` is in points; 100 starts an attack. */
    'goons:pressure': { amount: number; reason: GoonPressureReason; at?: Vec3Like };
    /** Always start an attack (vault opened, crash landing, always-trigger traps). `big` adds the Goon Mother. */
    'goons:force': { trigger: GoonTrigger; big?: boolean; at?: Vec3Like };
    /** Crew touched down on a planet: no attacks for the landing grace period. */
    'goons:landed': { planet?: string };
    /** A boss fight started or ended: no attacks while active. */
    'goons:bossFight': { active: boolean };

    // ---- outputs: every machine (relayed by the host through src/net/) ----------------------
    /** About 5 s before goons arrive: camera shake, spores, horn, minimap pulse. */
    'goons:warning': { at: Vec3Like; seconds: number; big: boolean; trigger: GoonTrigger };
    'goons:waveStarted': { wave: number; waves: number; total: number; big: boolean };
    'goons:waveCleared': { wave: number; waves: number };
    /** Attack over. `cleared` false means the crew wiped and the goons withdrew. */
    'goons:attackEnded': { cleared: boolean; cleanSweep: boolean; waves: number };
    /** A popper goon burst at `at`. The host's director already damaged nearby players. */
    'goons:popperBurst': { at: Vec3Like; radius: number; damage: number };
    /** Host only: loot (W8) drops `lootTable` at `at`. 'clear' = bonus crate, 'cleanSweep' = extra roll when nobody went down. */
    'goons:reward': { lootTable: string; at: Vec3Like; reason: 'clear' | 'cleanSweep' };
    /** Camera owners can shake the view (intensity 0..1). */
    'goons:cameraShake': { intensity: number; seconds: number };
  }
}

export {};

declare module '../core/EventBus' {
  interface GameEvents {
    /** Host only: a brute goon hit `targetId`; the player controller owner pushes them along `dir`. */
    'goons:knockback': { targetId: string; dir: Vec3Like; force: number };
  }
}
