import { bus } from '../../core/EventBus';
import { h, uiRoot, ProgressBar, TimingBar, injectStyles } from '../../ui';
import type { StationSystem, EngineerInput } from './StationSystem';
import { STATION_LABEL, type StationId } from './types';

/**
 * Station panel overlay built from src/ui widgets: seat name, ship stats, and per-station
 * controls (engineer power sliders, navigator radar, damage-control repair minigame).
 */
export class StationPanel {
  readonly el: HTMLDivElement;
  private title = h('div', { style: 'font-weight:700;letter-spacing:.15em;font-size:14px' });
  private hull = new ProgressBar('#ff5a5a', 10);
  private shields = new ProgressBar('#4fd1ff', 8);
  private fuel = new ProgressBar('#b388ff', 6);
  private heat = new ProgressBar('#ff8a3a', 6);
  private body = h('div', { style: 'margin-top:6px;font-size:12px;display:flex;flex-direction:column;gap:4px' });
  private callouts = h('div', { style: 'position:absolute;left:50%;top:90px;transform:translateX(-50%);font-size:14px;text-align:center;text-shadow:0 1px 2px #000' });
  private timing = new TimingBar(0.5, 0.18, 1.1);
  readonly power: EngineerInput = { engines: 1, guns: 1, shields: 1, vent: false };
  private offs: Array<() => void> = [];

  constructor(private sys: StationSystem) {
    injectStyles();
    this.el = h('div.md-panel', { style: 'position:absolute;left:20px;bottom:20px;width:300px;pointer-events:auto' },
      this.title, h('div.md-label', null, 'Hull'), this.hull.el, h('div.md-label', null, 'Shields'), this.shields.el,
      h('div.md-label', null, 'Fuel · Heat'), this.fuel.el, this.heat.el, this.body);
    this.offs.push(bus.on('stations:callout', ({ text, level }) => {
      const line = h('div', null, text);
      line.style.color = level === 'danger' ? 'var(--md-bad)' : level === 'warn' ? 'var(--md-warn)' : '';
      this.callouts.prepend(line);
      while (this.callouts.children.length > 3) this.callouts.lastChild?.remove();
      setTimeout(() => line.remove(), 4000);
    }));
  }

  mount(): this {
    uiRoot().append(this.el, this.callouts);
    return this;
  }

  /** Damage control: true if the timing press landed (patches the first breach). */
  pressTiming(): boolean {
    return this.timing.press();
  }

  frame(dt: number, seat: StationId | null, hopping: boolean): void {
    const s = this.sys.ship.sim.stats;
    this.title.textContent = hopping ? 'MOVING TO SEAT…' : seat ? STATION_LABEL[seat].toUpperCase() : 'NO SEAT · Tab to pick a station';
    this.hull.set(s.hull, s.maxHull, `${Math.round(s.hull)}`);
    this.shields.set(s.shields, s.maxShields);
    this.fuel.set(s.fuel, s.maxFuel);
    this.heat.set(s.heat, s.maxHeat);
    const lines: (string | HTMLElement)[] = [];
    if (seat === 'pilot') lines.push('W/S thrust · mouse pitch/yaw · A/D roll · Space/C lift · Shift boost · Q brake');
    if (seat === 'rearGunner' || seat === 'topGunner') lines.push(`Mouse aim · LMB fire · turret ${Math.round(s.parts.turret)}%`, `${seat === 'rearGunner' ? 'Covers the rear: pursuers and missiles' : 'Covers sides and front'}`);
    if (seat === 'engineer') {
      const p = this.sys.ship.sim.power;
      lines.push(`1/2/3 = more power to engines/guns/shields · V vent heat`, `engines ${p.engines.toFixed(2)} · guns ${p.guns.toFixed(2)} · shields ${p.shields.toFixed(2)}`, `fuel ${s.fuel.toFixed(1)} / ${s.maxFuel}`);
    }
    if (seat === 'navigator') {
      lines.push('Hold LMB on a contact to scan (marks weak points for gunners)');
      for (const c of this.sys.radar().slice(0, 5)) lines.push(`${c.kind === 'missile' ? '⚠ ' : ''}${c.name} · ${c.bearing} · ${Math.round(c.dist)} m${(this.sys.marks.get(c.id) ?? 0) > Date.now() ? ' · MARKED' : ''}`);
    }
    if (seat === 'damageControl') {
      this.timing.update(dt);
      lines.push(`Breaches: ${this.sys.breaches.size} · Space on green to patch · F countermeasures`);
      for (const b of [...this.sys.breaches.values()].slice(0, 3)) lines.push(`· ${b.part} breach, severity ${b.severity}`);
      lines.push(this.timing.el);
      lines.push(`engine ${Math.round(s.parts.engine)} · turret ${Math.round(s.parts.turret)} · comms ${Math.round(s.parts.comms)}`);
    }
    this.body.replaceChildren(...lines.map((l) => (typeof l === 'string' ? h('div', null, l) : l)));
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.el.remove();
    this.callouts.remove();
  }
}
