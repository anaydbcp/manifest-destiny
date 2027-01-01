/** Sound cues and the manifest ids behind them. Only the approved CC0 packs:
 *  Kenney Interface Sounds, Kenney UI Audio, Kenney Sci-fi Sounds, rubberduck's 60 CC0 Sci-Fi SFX. */
export type Bus = 'ui' | 'sfx' | 'ambience' | 'music';

const KI = 'kenney-interface-sounds.';
const KU = 'kenney-ui-audio.';
const KS = 'kenney-sci-fi-sounds.';
const RD = 'opengameart-60-cc0-sci-fi-sfx.';

const range = (prefix: string, names: string[]) => names.map((n) => prefix + n);
const nums = (stem: string, from: number, to: number, pad = 3) => Array.from({ length: to - from + 1 }, (_, i) => `${stem}${String(from + i).padStart(pad, '0')}`);

export interface CueDef {
  bus: Bus;
  ids: string[];
  volume?: number;
  /** Random pitch spread (0.05 = ±5%). */
  pitch?: number;
}

export const CUES = {
  // interface
  'ui.click': { bus: 'ui', ids: [...range(KI, nums('click_', 1, 5)), ...range(KU, ['click1', 'click2', 'click3'])], volume: 0.6 },
  'ui.hover': { bus: 'ui', ids: range(KU, ['rollover1', 'rollover2', 'rollover3', 'rollover4']), volume: 0.35 },
  'ui.confirm': { bus: 'ui', ids: range(KI, nums('confirmation_', 1, 4)), volume: 0.7 },
  'ui.error': { bus: 'ui', ids: range(KI, nums('error_', 1, 4)), volume: 0.7 },
  'ui.open': { bus: 'ui', ids: range(KI, [...nums('open_', 1, 4), ...nums('maximize_', 1, 4)]), volume: 0.6 },
  'ui.close': { bus: 'ui', ids: range(KI, [...nums('close_', 1, 4), ...nums('minimize_', 1, 4)]), volume: 0.6 },
  'ui.toggle': { bus: 'ui', ids: [...range(KI, nums('toggle_', 1, 4)), ...range(KU, ['switch1', 'switch2', 'switch3'])], volume: 0.6 },
  'ui.tick': { bus: 'ui', ids: range(KI, ['tick_001', 'tick_002', 'tick_004']), volume: 0.5 },
  'ui.alarm': { bus: 'ui', ids: range(KI, nums('glitch_', 1, 4)), volume: 0.8 },
  'ui.ping': { bus: 'ui', ids: range(KI, ['bong_001', ...nums('question_', 1, 4)]), volume: 0.7 },
  'ui.pickup': { bus: 'ui', ids: range(KI, [...nums('drop_', 1, 4), 'pluck_001', 'pluck_002']), volume: 0.7 },
  'ui.reveal': { bus: 'ui', ids: range(KI, nums('maximize_', 6, 9)), volume: 0.7 },
  'ui.scroll': { bus: 'ui', ids: range(KI, nums('scroll_', 1, 5)), volume: 0.5 },
  // combat and world
  'sfx.shot': { bus: 'sfx', ids: range(KS, nums('lasersmall_', 0, 4)), volume: 0.5, pitch: 0.06 },
  'sfx.shotHeavy': { bus: 'sfx', ids: range(KS, nums('laserlarge_', 0, 4)), volume: 0.6, pitch: 0.05 },
  'sfx.shotEnemy': { bus: 'sfx', ids: range(KS, nums('laserretro_', 0, 4)), volume: 0.5, pitch: 0.08 },
  'sfx.hit': { bus: 'sfx', ids: range(KS, nums('impactmetal_', 0, 4)), volume: 0.5, pitch: 0.08 },
  'sfx.explosion': { bus: 'sfx', ids: range(KS, nums('explosioncrunch_', 0, 4)), volume: 0.8, pitch: 0.06 },
  'sfx.bigExplosion': { bus: 'sfx', ids: range(KS, nums('lowfrequency_explosion_', 0, 1)), volume: 1 },
  'sfx.goon': { bus: 'sfx', ids: [...range(KS, nums('slime_', 0, 1)), ...range(RD, ['sfx_19a', 'sfx_19b', 'sfx_19c'])], volume: 0.7, pitch: 0.12 },
  'sfx.shield': { bus: 'sfx', ids: range(KS, nums('forcefield_', 0, 4)), volume: 0.6 },
  'sfx.doorOpen': { bus: 'sfx', ids: range(KS, nums('dooropen_', 0, 2)), volume: 0.7 },
  'sfx.doorClose': { bus: 'sfx', ids: range(KS, nums('doorclose_', 0, 2)), volume: 0.7 },
  'sfx.terminal': { bus: 'sfx', ids: [...range(KS, nums('computernoise_', 0, 3)), ...range(RD, ['sfx_04a', 'sfx_04b', 'sfx_04c'])], volume: 0.5 },
  'sfx.thruster': { bus: 'sfx', ids: range(KS, nums('thrusterfire_', 0, 4)), volume: 0.6 },
  'sfx.warp': { bus: 'sfx', ids: range(RD, ['sfx_14a', 'sfx_14b', 'sfx_14c', 'sfx_10a', 'sfx_10b']), volume: 0.8 },
  'sfx.powerUp': { bus: 'sfx', ids: range(RD, ['sfx_05a', 'sfx_05b', 'sfx_05c', 'sfx_07a', 'sfx_07b']), volume: 0.7 },
  'sfx.powerDown': { bus: 'sfx', ids: range(RD, ['sfx_11a', 'sfx_11b', 'sfx_11c']), volume: 0.7 },
  // loops
  'amb.engine': { bus: 'ambience', ids: range(KS, ['spaceengine_000', 'spaceenginelow_000']), volume: 0.35 },
  'amb.engineLarge': { bus: 'ambience', ids: range(KS, ['spaceenginelarge_000']), volume: 0.35 },
  'amb.computers': { bus: 'ambience', ids: range(KS, ['computernoise_000']), volume: 0.2 },
} satisfies Record<string, CueDef>;

export type Cue = keyof typeof CUES;
