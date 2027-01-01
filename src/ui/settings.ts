import { bus } from '../core/EventBus';

export interface Settings {
  masterVolume: number;
  sfxVolume: number;
  uiVolume: number;
  ambienceVolume: number;
  /** The music bus exists, but no music is approved yet. */
  musicVolume: number;
  /** Colorblind-safe ping and team colors (Okabe-Ito palette). */
  colorblindSafe: boolean;
  subtitles: boolean;
  mouseSensitivity: number;
  invertY: boolean;
  damageNumbers: boolean;
  screenShake: boolean;
  /** Host only: 0..1 friendly-fire damage multiplier (default full). */
  friendlyFire: number;
  fov: number;
}

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.8, sfxVolume: 1, uiVolume: 0.7, ambienceVolume: 0.6, musicVolume: 0.6, colorblindSafe: true, subtitles: true, mouseSensitivity: 1, invertY: false,
  damageNumbers: true, screenShake: true, friendlyFire: 1, fov: 70,
};

const KEY = 'md.settings';

function load(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Persistent settings store. Read `settings.value`; change with `settings.set({...})`. */
export const settings = {
  value: load(),
  set(patch: Partial<Settings>): void {
    this.value = { ...this.value, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* private mode */
    }
    bus.emit('ui:settingsChanged', { settings: this.value });
  },
  reset(): void {
    this.set({ ...DEFAULT_SETTINGS });
  },
};
