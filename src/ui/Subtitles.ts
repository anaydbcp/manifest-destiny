import { EventBus, bus } from '../core/EventBus';
import { settings } from './settings';

/** Subtitle lines at the bottom of the screen. Shown for `ui:subtitle`, and for npcs/ dialogue
 *  (`npcs:subtitle`). Turn off with the Subtitles setting. */
export class Subtitles {
  readonly el = document.createElement('div');
  private offs: Array<() => void> = [];

  constructor() {
    this.el.className = 'md-subs';
    const loose = bus as unknown as EventBus<Record<string, { speaker?: string; text?: string; ms?: number } | undefined>>;
    this.offs.push(
      bus.on('ui:subtitle', (s) => this.show(s.speaker, s.text, s.ms)),
      loose.on('npcs:subtitle', (s) => s?.text && this.show(s.speaker, s.text, s.ms)),
    );
  }

  mount(root: HTMLElement): this {
    root.appendChild(this.el);
    return this;
  }

  show(speaker: string | undefined, text: string, ms = 2500 + text.length * 45): void {
    if (!settings.value.subtitles) return;
    const line = document.createElement('div');
    if (speaker) {
      const b = document.createElement('b');
      b.textContent = speaker;
      line.appendChild(b);
    }
    line.appendChild(document.createTextNode(text));
    this.el.appendChild(line);
    while (this.el.children.length > 3) this.el.firstChild?.remove();
    setTimeout(() => {
      line.style.opacity = '0';
      setTimeout(() => line.remove(), 400);
    }, ms);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.el.remove();
  }
}
