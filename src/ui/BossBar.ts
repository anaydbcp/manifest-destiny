import { bus } from '../core/EventBus';
import type { BossHealthView } from '../enemies/bosses/events';
import { h } from './dom';
import { injectStyles } from './styles';
import { ProgressBar } from './widgets';

/**
 * Boss health bar, top centre. Shows while a boss fight runs (`bosses:health`), with phase pips,
 * an extra bar per part (the Kolm twins), a hint line and short fight messages. Hides on
 * `bosses:fightEnded`.
 */
export class BossBar {
  readonly el: HTMLDivElement;
  private name = h('div.md-boss-name');
  private bar = new ProgressBar('#ff5a5a', 14);
  private parts = h('div.md-boss-parts');
  private note = h('div.md-boss-note');
  private msg = h('div.md-boss-msg');
  private fight: string | null = null;
  private msgTimer: ReturnType<typeof setTimeout> | null = null;
  private offs: Array<() => void> = [];

  constructor() {
    injectStyles();
    ensureStyles();
    this.el = h('div.md-boss.md-panel', null, this.name, this.bar.el, this.parts, this.note, this.msg);
    this.el.style.display = 'none';
    this.offs.push(
      bus.on('bosses:health', (v) => this.show(v)),
      bus.on('bosses:fightEnded', (e) => {
        if (this.fight && e.fightId !== this.fight) return;
        this.fight = null;
        this.el.style.display = 'none';
      }),
      bus.on('bosses:message', (m) => {
        if (this.fight && m.fightId !== this.fight) return;
        this.msg.textContent = m.text;
        this.msg.dataset.kind = m.kind;
        if (this.msgTimer) clearTimeout(this.msgTimer);
        this.msgTimer = setTimeout(() => (this.msg.textContent = ''), 4000);
      }),
    );
  }

  private show(v: BossHealthView): void {
    this.fight = v.fightId;
    this.el.style.display = '';
    const pips = v.phases > 1 ? `  ${'◆'.repeat(v.phase)}${'◇'.repeat(Math.max(0, v.phases - v.phase))}` : '';
    this.name.textContent = `${v.name}${pips}`;
    this.bar.set(v.hp, v.maxHp, v.invulnerable ? 'SHIELDED' : `${Math.ceil(v.hp)} / ${v.maxHp}`);
    this.el.classList.toggle('md-boss-shielded', v.invulnerable);
    this.note.textContent = v.note;
    this.parts.replaceChildren(
      ...v.parts.map((p) => {
        const b = new ProgressBar(p.downed ? '#666c7a' : '#ff9a5a', 8);
        b.set(p.hp, p.maxHp, p.downed ? `${p.label} · down` : p.label);
        return b.el;
      }),
    );
  }

  mount(parent: HTMLElement): this {
    parent.appendChild(this.el);
    return this;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    if (this.msgTimer) clearTimeout(this.msgTimer);
    this.el.remove();
  }
}

let styled = false;
function ensureStyles(): void {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
.md-boss { position:absolute; left:50%; top:86px; transform:translateX(-50%); width:min(520px, 70vw); display:flex; flex-direction:column; gap:4px; text-align:center; pointer-events:none; }
.md-boss-name { font-weight:700; letter-spacing:.08em; text-transform:uppercase; font-size:14px; }
.md-boss-parts { display:flex; gap:6px; }
.md-boss-parts .md-bar { flex:1; }
.md-boss-note { font-size:12px; opacity:.8; min-height:14px; }
.md-boss-msg { font-size:13px; min-height:16px; }
.md-boss-msg[data-kind=warn] { color:var(--md-warn); }
.md-boss-msg[data-kind=good] { color:#5ef08a; }
.md-boss-shielded .md-bar i { filter:saturate(.2) brightness(1.3); }
`;
  document.head.appendChild(s);
}
