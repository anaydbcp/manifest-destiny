import { bus } from '../core';
import { h, injectStyles, uiRoot } from '../ui';
import type { StoryDirector } from './StoryDirector';
import type { EndingChoice } from './beats';

/**
 * Story overlay from src/ui styles: radio subtitles (bottom left), lore cards, the ending vote
 * and the final screen. Everything is driven by story:* events.
 */
export class StoryUi {
  private radio = h('div', { style: 'position:absolute;left:20px;bottom:180px;width:420px;display:flex;flex-direction:column;gap:4px;pointer-events:none;font-size:13px;text-shadow:0 1px 2px #000' });
  private lore = h('div.md-panel', { style: 'position:absolute;right:20px;top:40%;width:300px;display:none;pointer-events:none' });
  private choice = h('div.md-panel', { style: 'position:absolute;left:50%;top:30%;transform:translateX(-50%);width:460px;display:none;pointer-events:auto;text-align:center' });
  private final = h('div', { style: 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(4,5,11,.88);pointer-events:auto' });
  private queue: Array<{ speaker: string; text: string }> = [];
  private lineT = 0;
  private loreT = 0;
  private offs: Array<() => void> = [];

  constructor(private story: StoryDirector) {
    injectStyles();
    this.offs.push(
      bus.on('story:radio', (l) => this.queue.push(l)),
      bus.on('story:briefing', ({ title }) => bus.emit('ui:toast', { text: title, kind: 'info', ms: 3500 })),
      bus.on('story:lore', (l) => {
        this.lore.replaceChildren(h('div', { style: 'font-weight:700;margin-bottom:4px' }, l.title), h('div', { style: 'font-size:12px;line-height:1.4' }, l.text));
        this.lore.style.display = 'block';
        this.loreT = 9;
      }),
      bus.on('story:choiceOpen', ({ title, options, seconds }) => this.showChoice(title, options, seconds)),
      bus.on('story:votes', ({ votes }) => {
        const n = Object.values(votes);
        const tally = this.choice.querySelector('[data-tally]');
        if (tally) tally.textContent = `Votes: ${n.filter((v) => v === 'authority').length} hand over · ${n.filter((v) => v === 'defiance').length} turn away`;
      }),
      bus.on('story:ending', () => { this.choice.style.display = 'none'; }),
      bus.on('story:finalScreen', ({ title, text }) => {
        this.final.replaceChildren(h('div', { style: 'max-width:560px;text-align:center;color:#e6f1ff' },
          h('div', { style: 'font-size:28px;font-weight:800;letter-spacing:.15em;margin-bottom:14px' }, title.toUpperCase()),
          h('div', { style: 'font-size:15px;line-height:1.6;opacity:.9' }, text),
          h('div', { style: 'margin-top:22px;font-size:12px;opacity:.6' }, 'MANIFEST DESTINY · thanks for playing')));
        this.final.style.display = 'flex';
      }),
    );
  }

  mount(): this {
    uiRoot().append(this.radio, this.lore, this.choice, this.final);
    return this;
  }

  private showChoice(title: string, options: Record<EndingChoice, { label: string; detail: string }>, seconds: number): void {
    const button = (c: EndingChoice) => {
      const b = h('button', { style: 'display:block;width:100%;margin:6px 0;padding:10px;font:600 14px system-ui;cursor:pointer' }, options[c].label);
      b.addEventListener('click', () => void this.story.vote(c).catch((e: Error) => bus.emit('ui:toast', { text: e.message, kind: 'warn' })));
      return h('div', null, b, h('div', { style: 'font-size:12px;opacity:.8' }, options[c].detail));
    };
    this.choice.replaceChildren(
      h('div', { style: 'font-weight:700;font-size:16px;margin-bottom:8px' }, title),
      button('authority'), button('defiance'),
      h('div', { 'data-tally': '', style: 'margin-top:8px;font-size:12px' }, `The crew votes. ${seconds} s after the first vote, the majority wins (the host breaks ties).`),
    );
    this.choice.style.display = 'block';
  }

  frame(dt: number): void {
    this.lineT -= dt;
    if (this.lineT <= 0 && this.queue.length) {
      const l = this.queue.shift()!;
      const row = h('div', null, h('b', { style: 'color:var(--md-accent, #4fd1ff)' }, `${l.speaker}: `), l.text);
      this.radio.append(row);
      while (this.radio.children.length > 3) this.radio.firstChild?.remove();
      setTimeout(() => row.remove(), 7000);
      this.lineT = 2.8;
    }
    if (this.loreT > 0 && (this.loreT -= dt) <= 0) this.lore.style.display = 'none';
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    for (const e of [this.radio, this.lore, this.choice, this.final]) e.remove();
  }
}
