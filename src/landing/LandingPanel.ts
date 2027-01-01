import { bus } from '../core';
import { h, injectStyles, uiRoot } from '../ui';
import { STATION_LABEL } from '../ship/stations';
import { SEQUENCE_LENGTH, type LandingSequence } from './LandingSequence';
import { NO_MINI_INPUT, type MiniInput, type MiniView } from './minigames';
import type { LandingOutcome, RecoveryView } from './types';

const OUTCOME_TEXT: Record<LandingOutcome, string> = {
  perfect: 'PERFECT', rough: 'ROUGH', crash: 'CRASH', failedTakeoff: 'FAILED TAKEOFF',
};
const LANE_KEYS = ['KeyJ', 'KeyK', 'KeyL'];
const DIGIT_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];

/**
 * Landing overlay built from src/ui styles: the local seat's minigame (center), the sequence
 * banner and result, and the crash recovery parts checklist (right side). It also reads the
 * minigame keys: Space, A/D, J/K/L and 1..4.
 */
export class LandingPanel {
  readonly el: HTMLDivElement;
  private banner = h('div', { style: 'font-weight:800;letter-spacing:.2em;font-size:18px;text-align:center' });
  private title = h('div', { style: 'font-weight:700;letter-spacing:.12em;font-size:14px;margin-top:6px' });
  private hint = h('div', { style: 'font-size:12px;opacity:.8;margin:4px 0 8px' });
  private stage = h('div', { style: 'position:relative;height:28px;background:rgba(255,255,255,.08);border-radius:4px;overflow:hidden' });
  private zone = h('div', { style: 'position:absolute;top:0;bottom:0;background:rgba(94,240,138,.45)' });
  private marker = h('div', { style: 'position:absolute;top:-2px;bottom:-2px;width:3px;background:#fff' });
  private lanes = h('div', { style: 'display:flex;gap:6px;justify-content:center' });
  private code = h('div', { style: 'font-size:32px;letter-spacing:.3em;text-align:center;margin:6px 0' });
  private entry = h('div', { style: 'font-size:22px;letter-spacing:.3em;text-align:center;opacity:.9' });
  private status = h('div', { style: 'font-size:12px;margin-top:6px;text-align:center' });
  private timer = h('div', { style: 'font-size:11px;opacity:.7;text-align:center;margin-top:2px' });
  private checklist: HTMLDivElement;
  private list = h('div', { style: 'display:flex;flex-direction:column;gap:2px;font-size:12px' });
  private held = new Set<string>();
  private pending: MiniInput = { ...NO_MINI_INPUT };
  private offs: Array<() => void> = [];
  private bannerT = 0;

  constructor(private seq: LandingSequence) {
    injectStyles();
    this.stage.append(this.zone, this.marker);
    this.el = h('div.md-panel', { style: 'position:absolute;left:50%;top:22%;transform:translateX(-50%);width:420px;pointer-events:none;display:none' },
      this.banner, this.title, this.hint, this.stage, this.lanes, this.code, this.entry, this.status, this.timer);
    this.checklist = h('div.md-panel', { style: 'position:absolute;right:20px;top:120px;width:220px;pointer-events:none;display:none' },
      h('div', { style: 'font-weight:700;letter-spacing:.12em;font-size:13px;margin-bottom:4px' }, 'SHIP PARTS'), this.list);
    for (let i = 0; i < 3; i++) this.lanes.append(h('div', { style: 'width:80px;height:40px;border-radius:6px;background:rgba(255,255,255,.08);display:flex;align-items:center;justify-content:center;font-weight:700' }, ['J', 'K', 'L'][i]!));
    this.offs.push(
      bus.on('landing:start', ({ kind }) => this.flash(kind === 'landing' ? 'LANDING SEQUENCE' : 'TAKEOFF SEQUENCE', 99)),
      bus.on('landing:result', (r) => {
        this.flash(OUTCOME_TEXT[r.outcome], 3);
        const kind = r.outcome === 'perfect' ? 'good' : r.outcome === 'rough' ? 'warn' : 'bad';
        const extra = r.outcome === 'crash' ? ' Find the scattered parts to repair the ship.' : r.outcome === 'failedTakeoff' ? ' Try again.' : '';
        bus.emit('ui:toast', { text: `${OUTCOME_TEXT[r.outcome]} · crew score ${Math.round(r.combined * 100)}%.${extra}`, kind, ms: 4000 });
      }),
      bus.on('landing:recovery', (v) => this.renderChecklist(v)),
      bus.on('landing:recoveryComplete', () => bus.emit('ui:toast', { text: 'Ship repaired. Ready for takeoff.', kind: 'good', ms: 4000 })),
    );
  }

  mount(): this {
    uiRoot().append(this.el, this.checklist);
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    return this;
  }

  /** This step's minigame input (pressed keys are consumed). */
  takeInput(): MiniInput {
    const steer = (this.held.has('KeyD') ? 1 : 0) - (this.held.has('KeyA') ? 1 : 0);
    const i = { ...this.pending, steer };
    this.pending = { ...NO_MINI_INPUT };
    return i;
  }

  private onDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    this.held.add(e.code);
    if (e.repeat || !this.seq.local) return;
    if (e.code === 'Space') this.pending.action = true;
    const lane = LANE_KEYS.indexOf(e.code);
    if (lane >= 0) this.pending.lane = lane;
    const d = DIGIT_KEYS.indexOf(e.code);
    if (d >= 0) this.pending.digit = d;
  };
  private onUp = (e: KeyboardEvent) => { this.held.delete(e.code); };

  private flash(text: string, s: number): void {
    this.banner.textContent = text;
    this.bannerT = s;
  }

  frame(dt: number): void {
    this.bannerT -= dt;
    const l = this.seq.local;
    const showing = !!l || this.bannerT > 0;
    this.el.style.display = showing ? 'block' : 'none';
    if (!showing) return;
    if (!l) {
      for (const e of [this.title, this.hint, this.code, this.entry, this.status, this.timer]) e.textContent = '';
      this.stage.style.display = 'none';
      this.lanes.style.display = 'none';
      if (this.seq.active && this.bannerT > 0) this.hint.textContent = 'No seat: autopilot is running the crew stations.';
      return;
    }
    const v: MiniView = l.game.view();
    this.title.textContent = `${STATION_LABEL[l.station]} · ${v.title}`;
    this.hint.textContent = v.hint;
    this.stage.style.display = v.bar || v.band ? 'block' : 'none';
    if (v.bar) {
      this.zone.style.left = `${v.bar.zoneStart * 100}%`;
      this.zone.style.width = `${v.bar.zoneWidth * 100}%`;
      this.marker.style.left = `calc(${v.bar.pos * 100}% - 1px)`;
    } else if (v.band) {
      this.zone.style.left = `${(v.band.center - v.band.width / 2) * 100}%`;
      this.zone.style.width = `${v.band.width * 100}%`;
      this.marker.style.left = `calc(${v.band.needle * 100}% - 1px)`;
    }
    this.lanes.style.display = v.lanes ? 'flex' : 'none';
    if (v.lanes) v.lanes.forEach((on, i) => { (this.lanes.children[i] as HTMLElement).style.background = on ? 'rgba(255,90,90,.85)' : 'rgba(255,255,255,.08)'; });
    this.code.textContent = v.code ?? '';
    this.entry.textContent = v.entry ?? '';
    this.status.textContent = l.submitted ? 'Done. Waiting for the crew…' : v.status ?? '';
    this.timer.textContent = `${Math.max(0, Math.ceil(SEQUENCE_LENGTH - l.t))} s`;
  }

  private renderChecklist(v: RecoveryView): void {
    this.checklist.style.display = v.active && !v.done ? 'block' : 'none';
    this.list.replaceChildren(
      ...v.parts.map((p) => h('div', { style: p.state === 'installed' ? 'opacity:.55;text-decoration:line-through' : '' },
        `${p.state === 'installed' ? '✓' : p.state === 'carried' ? '↑' : p.state === 'camp' ? '⌂' : '○'} ${p.name}${p.state === 'camp' ? ' (native camp)' : p.state === 'carried' ? ' (carried)' : ''}`)),
      h('div', { style: 'margin-top:4px;opacity:.8' }, `${v.installed}/${v.total} installed`),
    );
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    this.el.remove();
    this.checklist.remove();
  }
}
