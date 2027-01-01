import type { InputManager } from '../core/Input';
import { bus } from '../core/EventBus';
import { uiRoot } from './dom';
import { injectStyles } from './styles';
import { Hud } from './Hud';
import { ObjectivePanel } from './ObjectivePanel';
import { GoonMeter } from './GoonMeter';
import { BossBar } from './BossBar';
import { PauseMenu } from './PauseMenu';
import { toast } from './widgets';
import './events';
import { installTheme } from './theme';
import { Subtitles } from './Subtitles';
import { installAudioHooks } from '../audio';

// Theme and sounds apply to every screen, the lobby included, as soon as ui/ loads at boot.
installTheme();
installAudioHooks();

export * from './events';
export * from './settings';
export * from './styles';
export * from './widgets';
export * from './sound';
export { h, uiRoot } from './dom';
export { installTheme, safeColor, SAFE_COLORS } from './theme';
export { Subtitles };
export { Hud, ObjectivePanel, GoonMeter, PauseMenu, BossBar };

export interface GameUI {
  hud: Hud;
  objectives: ObjectivePanel;
  goonMeter: GoonMeter;
  bossBar: BossBar;
  menu: PauseMenu;
  subtitles: Subtitles;
  dispose(): void;
}

/** Mount the whole in-game UI. `ui:toast` events show toasts. */
export function createUI(input: InputManager, isHost: () => boolean = () => true): GameUI {
  injectStyles();
  const root = uiRoot();
  const hud = new Hud().mount(root);
  const objectives = new ObjectivePanel().mount(root);
  const goonMeter = new GoonMeter().mount(root);
  const bossBar = new BossBar().mount(root);
  const menu = new PauseMenu(input, isHost).mount(root);
  const subtitles = new Subtitles().mount(root);
  const offToast = bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms));
  return {
    hud, objectives, goonMeter, bossBar, menu, subtitles,
    dispose() {
      offToast();
      hud.dispose();
      objectives.dispose();
      goonMeter.dispose();
      bossBar.dispose();
      menu.dispose();
      subtitles.dispose();
    },
  };
}
