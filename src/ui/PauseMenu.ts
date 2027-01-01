import { bus } from '../core/EventBus';
import type { Action, InputManager } from '../core/Input';
import { h, uiRoot } from './dom';
import { injectStyles } from './styles';
import { settings, type Settings } from './settings';
import { uiSound } from './sound';
import './events';

const ACTION_LABELS: Record<Action, string> = {
  moveForward: 'Move forward', moveBack: 'Move back', moveLeft: 'Move left', moveRight: 'Move right',
  jump: 'Jump', sprint: 'Sprint', crouch: 'Crouch', dodge: 'Dodge', interact: 'Interact',
  fire: 'Fire', aim: 'Aim', reload: 'Reload', ping: 'Ping', jetpack: 'Jetpack', pause: 'Pause',
};

function codeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return ({ Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', Escape: 'Esc' } as Record<string, string>)[code] ?? code;
}

type Tab = 'audio' | 'controls' | 'gameplay';

/**
 * Pause menu and settings. Opens on the pause action or when pointer lock is lost during play.
 * `isHost()` decides whether the friendly-fire slider is editable.
 */
export class PauseMenu {
  readonly el: HTMLDivElement;
  private panel = h('div.md-panel');
  private open = false;
  private tab: Tab | null = null;
  private listening: Action | null = null;
  /** Set false while in menus/lobby so losing pointer lock doesn't open pause. */
  playing = true;
  /** Screens open that freed the pointer on purpose (`ui:modal`). */
  private modals = new Set<string>();
  private offs: Array<() => void> = [];

  constructor(private input: InputManager, private isHost: () => boolean = () => true) {
    injectStyles();
    this.el = h('div.md-menu', null, this.panel);
    this.applySettings(settings.value);
    this.offs.push(
      bus.on('input:pointerLock', ({ locked }) => {
        if (!locked && this.playing && !this.open && this.modals.size === 0) this.show();
      }),
      bus.on('ui:modal', ({ id, open }) => (open ? this.modals.add(id) : this.modals.delete(id))),
      bus.on('ui:settingsChanged', ({ settings: s }) => this.applySettings(s)),
    );
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('mousedown', this.onMouse, true);
  }

  mount(parent: HTMLElement = uiRoot()): this {
    parent.appendChild(this.el);
    return this;
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** Call from a fixed update with the consumed InputFrame's pressed.pause. */
  handlePausePressed(): void {
    if (this.open) this.resume();
    else this.show();
  }

  show(): void {
    if (this.open) return;
    this.open = true;
    this.tab = null;
    this.el.classList.add('open');
    this.input.unlock();
    uiSound('open');
    this.render();
    bus.emit('ui:pauseChanged', { paused: true });
  }

  resume(): void {
    if (!this.open) return;
    this.open = false;
    this.listening = null;
    this.el.classList.remove('open');
    uiSound('close');
    this.input.lock();
    bus.emit('ui:pauseChanged', { paused: false });
  }

  private applySettings(s: Settings): void {
    // invertY and fov are read by the player/camera code from `settings.value`.
    this.input.sensitivity = s.mouseSensitivity;
  }

  private render(): void {
    const btn = (label: string, fn: () => void, cls = '') => {
      const b = h('button', cls ? { class: cls } : null, label);
      b.addEventListener('click', () => {
        uiSound('click');
        fn();
      });
      return b;
    };
    if (!this.tab) {
      this.panel.replaceChildren(
        h('h2', null, 'PAUSED'),
        h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
          btn('Resume', () => this.resume(), 'primary'),
          btn('Settings', () => { this.tab = 'audio'; this.render(); }),
          btn('Leave game', () => bus.emit('ui:toast', { text: 'Leave game is wired up by the lobby card', kind: 'warn' }))),
      );
      return;
    }
    const s = settings.value;
    const slider = (label: string, key: keyof Settings, min: number, max: number, step: number, disabled = false) => {
      const inp = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(s[key]) }) as HTMLInputElement;
      inp.disabled = disabled;
      const val = h('span', { style: 'width:36px;text-align:right' }, Number(s[key]).toFixed(step < 1 ? 2 : 0));
      inp.addEventListener('input', () => {
        settings.set({ [key]: Number(inp.value) } as Partial<Settings>);
        val.textContent = Number(inp.value).toFixed(step < 1 ? 2 : 0);
      });
      return h('div.row', disabled ? { class: 'row host-only' } : null, h('span', null, label), h('span', { style: 'display:flex;gap:6px;align-items:center' }, inp, val));
    };
    const toggle = (label: string, key: keyof Settings) => {
      const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
      inp.checked = !!s[key];
      inp.addEventListener('change', () => {
        uiSound('toggle');
        settings.set({ [key]: inp.checked } as Partial<Settings>);
      });
      return h('div.row', null, h('span', null, label), inp);
    };
    const tabs = h('div.tabs', null,
      ...(['audio', 'controls', 'gameplay'] as Tab[]).map((t) => {
        const b = btn(t[0].toUpperCase() + t.slice(1), () => { this.tab = t; this.render(); });
        if (t === this.tab) b.classList.add('on');
        return b;
      }));
    let body: HTMLElement;
    if (this.tab === 'audio') {
      body = h('div', null, slider('Master volume', 'masterVolume', 0, 1, 0.05), slider('Effects volume', 'sfxVolume', 0, 1, 0.05), slider('Interface volume', 'uiVolume', 0, 1, 0.05), slider('Ambience volume', 'ambienceVolume', 0, 1, 0.05), slider('Music volume', 'musicVolume', 0, 1, 0.05), toggle('Subtitles', 'subtitles'));
    } else if (this.tab === 'controls') {
      const keys = h('div.keys', null, ...(Object.keys(ACTION_LABELS) as Action[]).map((a) => {
        const b = btn(this.listening === a ? 'Press a key…' : this.input.bindings[a].map(codeLabel).join(' / '), () => { this.listening = a; this.render(); });
        return h('div.row', null, h('span', null, ACTION_LABELS[a]), b);
      }));
      body = h('div', null, slider('Mouse sensitivity', 'mouseSensitivity', 0.1, 3, 0.05), toggle('Invert look (Y)', 'invertY'), keys,
        h('div.row', null, h('span'), btn('Reset keys', () => { this.input.resetBindings(); this.render(); })));
    } else {
      const host = this.isHost();
      body = h('div', null, toggle('Damage numbers', 'damageNumbers'), toggle('Colorblind-safe colors', 'colorblindSafe'), toggle('Screen shake', 'screenShake'), slider('Field of view', 'fov', 55, 100, 1),
        slider(host ? 'Friendly fire (host)' : 'Friendly fire (host only)', 'friendlyFire', 0, 1, 0.05, !host));
    }
    this.panel.replaceChildren(h('h2', null, 'SETTINGS'), tabs, body, h('div', { style: 'margin-top:14px;display:flex;gap:8px;justify-content:flex-end' }, btn('Back', () => { this.tab = null; this.listening = null; this.render(); }), btn('Resume', () => this.resume(), 'primary')));
  }

  private capture(code: string): boolean {
    if (!this.listening) return false;
    if (/^(Control|Alt|Meta|OS)/.test(code)) {
      bus.emit('ui:toast', { text: 'Ctrl, Alt and Meta can’t be bound (browser shortcuts)', kind: 'warn' });
      return true;
    }
    if (code !== 'Escape') this.input.rebind(this.listening, [code]);
    this.listening = null;
    uiSound('confirm');
    this.render();
    return true;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.open) return;
    if (this.capture(e.code)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  private onMouse = (e: MouseEvent): void => {
    if (!this.open || !this.listening) return;
    if ((e.target as HTMLElement)?.tagName === 'BUTTON' && e.button === 0) return; // the click that started listening
    this.capture(`Mouse${e.button}`);
    e.preventDefault();
  };

  dispose(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('mousedown', this.onMouse, true);
    this.el.remove();
  }
}
