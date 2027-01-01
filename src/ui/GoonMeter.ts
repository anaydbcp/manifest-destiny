import { bus } from '../core/EventBus';
import { h, uiRoot } from './dom';
import { injectStyles } from './styles';
import { ProgressBar } from './widgets';
import { uiSound } from './sound';
import './events';

/**
 * The GOON ATTACK meter: big bar at top center, "N goons left", optional wave number.
 * Fill rises as goons spawn and drains as they die. `ui:goonCleared` flashes CLEARED and hides it.
 * Drive it with `ui:goonMeter { active, left, total, wave?, waves? }` (W4 goons card).
 */
export class GoonMeter {
  readonly el: HTMLDivElement;
  private bar = new ProgressBar();
  private sub = h('div.sub');
  private cleared = h('div.cleared', null, 'CLEARED');
  private active = false;
  private hideTimer = 0;
  private offs: Array<() => void> = [];

  constructor() {
    injectStyles();
    this.el = h('div.md-goon', null, h('div.title', null, 'GOON ATTACK'), this.bar.el, this.sub, this.cleared);
    this.offs.push(
      bus.on('ui:goonMeter', (m) => this.set(m.active, m.left, m.total, m.wave, m.waves)),
      bus.on('ui:goonCleared', () => this.flashCleared()),
    );
  }

  mount(parent: HTMLElement = uiRoot()): this {
    parent.appendChild(this.el);
    return this;
  }

  set(active: boolean, left: number, total: number, wave?: number, waves?: number): void {
    if (active && !this.active) {
      uiSound('alarm');
      clearTimeout(this.hideTimer);
    }
    this.active = active;
    this.el.classList.toggle('on', active);
    this.bar.set(left, Math.max(total, 1));
    const w = wave != null ? ` · WAVE ${wave}${waves ? ` / ${waves}` : ''}` : '';
    this.sub.textContent = `${left} goon${left === 1 ? '' : 's'} left${w}`;
  }

  flashCleared(): void {
    this.bar.set(0, 1);
    this.sub.textContent = 'All goons down';
    this.cleared.classList.remove('flash');
    void this.cleared.offsetWidth;
    this.cleared.classList.add('flash');
    uiSound('confirm');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.active = false;
      this.el.classList.remove('on');
    }, 1700);
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.el.remove();
  }
}
