import type { InputManager } from '../core/Input';
import { bus } from '../core/EventBus';
import { uiRoot } from './dom';
import { injectStyles } from './styles';
import { Hud } from './Hud';
import { ObjectivePanel } from './ObjectivePanel';
import { GoonMeter } from './GoonMeter';
import { PauseMenu } from './PauseMenu';
import { toast } from './widgets';
import './events';

export * from './events';
export * from './settings';
export * from './styles';
export * from './widgets';
export * from './sound';
export { h, uiRoot } from './dom';
export { Hud, ObjectivePanel, GoonMeter, PauseMenu };

export interface GameUI {
  hud: Hud;
  objectives: ObjectivePanel;
  goonMeter: GoonMeter;
  menu: PauseMenu;
  dispose(): void;
}

/** Mount the whole in-game UI. `ui:toast` events show toasts. */
export function createUI(input: InputManager, isHost: () => boolean = () => true): GameUI {
  injectStyles();
  const root = uiRoot();
  const hud = new Hud().mount(root);
  const objectives = new ObjectivePanel().mount(root);
  const goonMeter = new GoonMeter().mount(root);
  const menu = new PauseMenu(input, isHost).mount(root);
  const offToast = bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms));
  return {
    hud, objectives, goonMeter, menu,
    dispose() {
      offToast();
      hud.dispose();
      objectives.dispose();
      goonMeter.dispose();
      menu.dispose();
    },
  };
}
