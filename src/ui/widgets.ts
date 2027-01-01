import { h, uiRoot } from './dom';
import { injectStyles } from './styles';
import { uiSound } from './sound';

/** Horizontal fill bar with optional centered text. */
export class ProgressBar {
  readonly el: HTMLDivElement;
  private fill: HTMLElement;
  private text: HTMLElement;
  constructor(color?: string, height?: number) {
    injectStyles();
    this.fill = h('i');
    this.text = h('b');
    this.el = h('div.md-bar', null, this.fill, this.text);
    if (color) this.fill.style.background = color;
    if (height) this.el.style.height = `${height}px`;
  }
  set(value: number, max = 1, label?: string): void {
    const p = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
    this.fill.style.width = `${(p * 100).toFixed(1)}%`;
    this.text.textContent = label ?? '';
  }
}

/**
 * Timing minigame bar: a needle sweeps back and forth; `press()` returns true when it's
 * inside the green zone. Used by landing, repairs and puzzles.
 */
export class TimingBar {
  readonly el: HTMLDivElement;
  private needle: HTMLElement;
  private zone: HTMLElement;
  private t = 0;
  constructor(public zoneStart = 0.4, public zoneWidth = 0.2, public speed = 0.9) {
    injectStyles();
    this.zone = h('div.zone');
    this.needle = h('div.needle');
    this.el = h('div.md-timing', null, this.zone, this.needle);
    this.layout();
  }
  /** 0..1 position of the needle. */
  get position(): number {
    const x = this.t % 2;
    return x < 1 ? x : 2 - x;
  }
  update(dt: number): void {
    this.t += dt * this.speed;
    this.needle.style.left = `calc(${(this.position * 100).toFixed(2)}% - 1px)`;
  }
  press(): boolean {
    const p = this.position;
    const ok = p >= this.zoneStart && p <= this.zoneStart + this.zoneWidth;
    uiSound(ok ? 'confirm' : 'error');
    return ok;
  }
  setZone(start: number, width: number): void {
    this.zoneStart = start;
    this.zoneWidth = width;
    this.layout();
  }
  private layout(): void {
    this.zone.style.left = `${this.zoneStart * 100}%`;
    this.zone.style.width = `${this.zoneWidth * 100}%`;
  }
}

/** "[E] Revive" style prompt. */
export class ButtonPrompt {
  readonly el: HTMLDivElement;
  private key: HTMLElement;
  private text: HTMLElement;
  constructor() {
    injectStyles();
    this.key = h('span.md-key');
    this.text = h('span');
    this.el = h('div.md-prompt', null, this.key, this.text);
    this.hide();
  }
  show(key: string, text: string): void {
    this.key.textContent = key;
    this.text.textContent = text;
    this.el.style.display = 'flex';
  }
  hide(): void {
    this.el.style.display = 'none';
  }
}

let toastBox: HTMLElement | null = null;
/** Short message in the middle of the screen. */
export function toast(text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info', ms = 2500): void {
  injectStyles();
  if (!toastBox || !toastBox.isConnected) {
    toastBox = h('div.md-toasts');
    uiRoot().appendChild(toastBox);
  }
  const t = h('div.md-toast', null, text);
  t.classList.add(kind);
  toastBox.appendChild(t);
  while (toastBox.children.length > 4) toastBox.firstChild?.remove();
  setTimeout(() => {
    t.style.opacity = '0';
    setTimeout(() => t.remove(), 400);
  }, ms);
}
