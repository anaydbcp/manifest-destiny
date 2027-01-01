/** Events the UI listens to. Other folders emit these to drive the HUD (they never import DOM code). */
export interface ObjectiveTaskView {
  id: string;
  label: string;
  have: number;
  need: number;
}
export interface ObjectiveStageView {
  id: string;
  title: string;
  reveal?: string;
  tasks: ObjectiveTaskView[];
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Local player's vitals. Any field may be omitted. */
    'ui:vitals': { hp?: number; maxHp?: number; shield?: number; maxShield?: number; stamina?: number; maxStamina?: number; fuel?: number; maxFuel?: number };
    'ui:ammo': { mag: number; magSize: number; reserve?: number; gunName?: string; reloading?: boolean };
    /** Crosshair image (manifest id or path) or a built-in style: 'dot' | 'cross' | 'circle' | 'scope'. */
    'ui:crosshair': { style: string };
    'ui:hitMarker': { kill?: boolean; weak?: boolean };
    /** Up to 6 teammates (including or excluding self; `self: true` entries are skipped). */
    'ui:team': { members: Array<{ id: string; name: string; hp: number; maxHp: number; downed?: boolean; self?: boolean }> };
    'ui:killFeed': { killer: string; victim: string; weapon?: string; friendly?: boolean; downed?: boolean };
    /** Screen-space ping marker for a world point; the HUD projects it with the active camera. */
    'ui:ping': { id: string; point: [number, number, number]; label?: string; color?: string; ttl?: number };
    'ui:objectiveChain': { planet: string; chainName: string; progress: number; current: ObjectiveStageView | null; done: Array<{ id: string; title: string }> };
    'ui:objectiveProgress': { taskId: string; have: number };
    'ui:goonMeter': { active: boolean; left: number; total: number; wave?: number; waves?: number };
    'ui:goonCleared': Record<string, never>;
    'ui:toast': { text: string; kind?: 'info' | 'good' | 'warn' | 'bad'; ms?: number };
    /** A subtitle line (speaker optional). */
    'ui:subtitle': { speaker?: string; text: string; ms?: number };
    'ui:prompt': { key: string; text: string } | null;
    'ui:pauseChanged': { paused: boolean };
    /** A screen that needs the mouse opened or closed (inventory, build menu...). Losing pointer lock while one is open doesn't pause. */
    'ui:modal': { id: string; open: boolean };
    'ui:settingsChanged': { settings: import('./settings').Settings };
  }
}

export {};
