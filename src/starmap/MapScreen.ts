import { bus } from '../core/EventBus';
import { h, uiRoot } from '../ui/dom';
import { injectStyles } from '../ui/styles';
import { ZONES } from './sector';
import type { StarMap } from './StarMap';
import type { RouteMode, SectorNode } from './types';

const SVGNS = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

/**
 * Sector map screen: planets, stations, points and colonies, coloured routes by zone, and a side
 * panel with difficulty, conquest, fuel cost and colony warnings. Travel and fast-travel buttons
 * call `map.request(...)`, so clients can use it too. Toggle with `open()` / `close()` (M in the dev scene).
 */
export class MapScreen {
  readonly el: HTMLDivElement;
  private svgEl: SVGSVGElement;
  private side: HTMLDivElement;
  private status: HTMLDivElement;
  private selected: string | null = null;
  private mode: RouteMode = 'cheapest';
  private offs: Array<() => void> = [];

  constructor(private map: StarMap) {
    injectStyles();
    this.svgEl = svg('svg', { viewBox: '-4 -4 108 100', width: '100%', height: '100%' });
    this.side = h<'div'>('div');
    this.status = h<'div'>('div');
    Object.assign(this.side.style, { width: '260px', padding: '12px', overflowY: 'auto', font: '13px system-ui, sans-serif', color: '#e6f1ff' });
    Object.assign(this.status.style, { position: 'absolute', left: '16px', bottom: '12px', font: '13px monospace', color: '#9fd8ff' });
    const mapBox = h<'div'>('div', null, this.svgEl, this.status);
    Object.assign(mapBox.style, { flex: '1', position: 'relative', background: 'radial-gradient(#1b1733, #07060f)' });
    this.el = h<'div'>('div.md-panel', null, mapBox, this.side);
    Object.assign(this.el.style, { position: 'fixed', inset: '6% 6%', display: 'none', zIndex: '20', overflow: 'hidden', borderRadius: '10px', pointerEvents: 'auto' });
    this.el.style.flexDirection = 'row';
    uiRoot().appendChild(this.el);
    this.offs.push(
      bus.on('starmap:changed', () => this.render()),
      bus.on('starmap:phase', () => this.render()),
    );
    this.render();
  }

  get isOpen(): boolean {
    return this.el.style.display !== 'none';
  }
  open(): void {
    this.el.style.display = 'flex';
    this.render();
  }
  close(): void {
    this.el.style.display = 'none';
  }
  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  private render(): void {
    const m = this.map;
    const trip = m.trip && m.phase !== 'done' && m.phase !== 'failed' ? m.trip : null;
    const preview = this.selected ? m.plan(this.selected, this.mode) : null;
    const onPath = (a: string, b: string, t: typeof trip) => !!t?.legs.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));
    this.svgEl.replaceChildren();
    for (const r of m.routes) {
      const a = m.node(r.a), b = m.node(r.b);
      const hot = onPath(r.a, r.b, trip) || onPath(r.a, r.b, preview);
      this.svgEl.append(svg('line', { x1: a.pos[0], y1: a.pos[1], x2: b.pos[0], y2: b.pos[1], stroke: ZONES[r.zone].color, 'stroke-width': hot ? 1.2 : 0.5, 'stroke-dasharray': r.zone === 'nebula' ? '1.5 1' : r.zone === 'pirate' ? '0.6 0.8' : '', opacity: hot ? 1 : 0.55 }));
    }
    for (const n of m.nodes.values()) {
      const g = svg('g', { transform: `translate(${n.pos[0]} ${n.pos[1]})`, cursor: 'pointer' });
      const colony = m.colonyAt(n.id);
      const r = n.kind === 'planet' ? 3.4 : n.kind === 'station' ? 2.4 : 1.6;
      const fill = m.conquered.has(n.id) ? '#6fd3a8' : n.kind === 'planet' ? '#f0b35a' : n.kind === 'station' ? '#4fd1ff' : '#8a86a8';
      g.append(svg('circle', { r, fill, stroke: this.selected === n.id ? '#fff' : '#000', 'stroke-width': this.selected === n.id ? 0.6 : 0.3 }));
      if (m.hasBeacon(n.id)) g.append(svg('circle', { r: r + 1.2, fill: 'none', stroke: '#4fd1ff', 'stroke-width': 0.25, 'stroke-dasharray': '0.6 0.6' }));
      if (n.id === m.at) g.append(svg('path', { d: `M0 ${-r - 2.6} l-1.2 -1.8 h2.4 z`, fill: '#ffd23f' }));
      if (colony?.warnings.length) g.append(svg('text', { x: r, y: -r, 'font-size': 3, fill: '#ff6b5e' }));
      const label = svg('text', { y: r + 3.4, 'text-anchor': 'middle', 'font-size': 2.6, fill: '#e6f1ff' });
      label.textContent = n.name + (colony?.warnings.length ? ' !' : '');
      g.append(label);
      g.addEventListener('click', () => {
        this.selected = n.id === m.at ? null : n.id;
        this.render();
      });
      this.svgEl.append(g);
    }
    this.status.textContent = trip ? `${m.phase.toUpperCase()} · leg ${m.leg + 1}/${trip.legs.length} · ${m.node(trip.from).name} → ${m.node(trip.to).name}` : `At ${m.node(m.at).name} · fuel ${m.handlers.fuel().toFixed(0)}`;
    this.renderSide(this.selected ? m.node(this.selected) : m.node(m.at), preview);
  }

  private renderSide(n: SectorNode, preview: ReturnType<StarMap['plan']>): void {
    const m = this.map;
    const colony = m.colonyAt(n.id);
    const busy = m.phase !== 'idle' && m.phase !== 'done' && m.phase !== 'failed';
    const rows: Array<HTMLElement | null> = [
      h('h3', null, n.name),
      h('div', null, n.blurb),
      n.difficulty ? h('div', null, `Difficulty: ${'☠'.repeat(n.difficulty)}`) : null,
      n.kind === 'planet' ? h('div', null, m.conquered.has(n.id) ? 'Conquered' : 'Not conquered') : null,
      colony ? h('div', null, `Colony: ${colony.name}${colony.beacon ? ' (beacon)' : ''}`) : null,
      ...(colony?.warnings ?? []).map((w) => h('div', null, `${w.kind === 'raid' ? 'Raid' : 'Request'}: ${w.text}`)),
    ];
    if (n.id !== m.at && preview) {
      const modeBtn = h<'button'>('button', null, `Route: ${this.mode === 'cheapest' ? 'cheapest fuel' : 'safest'}`);
      modeBtn.onclick = () => {
        this.mode = this.mode === 'cheapest' ? 'safest' : 'cheapest';
        this.render();
      };
      rows.push(
        h('div', null, `Fuel: ${preview.fuel} (you have ${m.handlers.fuel().toFixed(0)})`),
        h('div', null, `Route: ${preview.legs.map((l) => ZONES[l.zone].name).join(' → ')}`),
        modeBtn,
      );
      const go = h<'button'>('button', null, 'Travel');
      go.disabled = busy || m.handlers.fuel() < preview.fuel;
      go.onclick = () => void m.request(n.id, this.mode);
      rows.push(go);
      const fast = m.planBeacon(n.id);
      if (fast) {
        const ft = h<'button'>('button', null, `Beacon fast travel (${fast.fuel} fuel)`);
        ft.disabled = busy || m.handlers.fuel() < fast.fuel;
        ft.onclick = () => void m.request(n.id, 'beacon');
        rows.push(ft);
      }
    }
    for (const r of rows) if (r) Object.assign(r.style, { margin: '6px 0', display: 'block' });
    this.side.replaceChildren(...rows.filter((r): r is HTMLElement => !!r));
  }

  dispose(): void {
    this.offs.forEach((o) => o());
    this.el.remove();
  }
}
