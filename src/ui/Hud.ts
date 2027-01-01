import * as THREE from 'three';
import { safeColor } from './theme';
import { bus } from '../core/EventBus';
import { assets } from '../core/Assets';
import { h, uiRoot } from './dom';
import { injectStyles } from './styles';
import { ButtonPrompt, ProgressBar } from './widgets';
import './events';

const BUILTIN_CROSSHAIRS: Record<string, string> = {
  dot: '<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="2.2" fill="white" stroke="black" stroke-width=".8"/></svg>',
  cross: '<svg viewBox="0 0 28 28" stroke="white" stroke-width="2" stroke-linecap="round"><path d="M14 3v7M14 18v7M3 14h7M18 14h7"/><circle cx="14" cy="14" r="1" fill="white"/></svg>',
  circle: '<svg viewBox="0 0 28 28" fill="none" stroke="white" stroke-width="1.6"><circle cx="14" cy="14" r="10"/><circle cx="14" cy="14" r="1.2" fill="white"/></svg>',
  scope: '<svg viewBox="0 0 28 28" fill="none" stroke="white" stroke-width="1"><circle cx="14" cy="14" r="12"/><path d="M14 0v28M0 14h28"/></svg>',
};

interface PingView { el: HTMLElement; point: THREE.Vector3; until: number }

/** In-game HUD. Driven entirely by `ui:*` events; call `frame(camera)` each render frame for pings. */
export class Hud {
  readonly el: HTMLDivElement;
  private hp = new ProgressBar('#ff5a5a', 14);
  private shield = new ProgressBar('#4fd1ff', 8);
  private stamina = new ProgressBar('#ffd23f', 6);
  private fuel = new ProgressBar('#b388ff', 6);
  private vit = { hp: 100, maxHp: 100, shield: 0, maxShield: 50, stamina: 100, maxStamina: 100, fuel: 100, maxFuel: 100 };
  private mag = h('div.mag', null, '--');
  private res = h('div.res');
  private gun = h('div.gun');
  private cross = h('div.md-cross');
  private hit = h('div.md-hit');
  private team = h('div.md-team');
  private feed = h('div.md-feed');
  private pingLayer = h('div.md-pings');
  private pings = new Map<string, PingView>();
  readonly prompt = new ButtonPrompt();
  private offs: Array<() => void> = [];
  private hitTimer = 0;

  constructor() {
    injectStyles();
    const vitals = h('div.md-vitals.md-panel', null,
      h('div.md-label', null, 'Health'), this.hp.el,
      h('div.md-label', null, 'Shield'), this.shield.el,
      h('div.md-label', null, 'Stamina · Jetpack'), this.stamina.el, this.fuel.el);
    const ammo = h('div.md-ammo', null, this.gun, this.mag, this.res);
    this.el = h('div', { class: 'md-hud' }, this.pingLayer, vitals, ammo, this.cross, this.hit, this.team, this.feed, this.prompt.el);
    this.hit.innerHTML = '<svg viewBox="0 0 26 26" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 4l5 5M22 4l-5 5M4 22l5-5M22 22l-5-5"/></svg>';
    this.setCrosshair('cross');
    this.renderVitals();

    this.offs.push(
      bus.on('ui:vitals', (v) => {
        Object.assign(this.vit, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)));
        this.renderVitals();
      }),
      bus.on('ui:ammo', (a) => {
        this.mag.textContent = a.reloading ? '··' : String(a.mag);
        this.mag.style.color = a.mag <= Math.ceil(a.magSize * 0.2) ? 'var(--md-bad)' : '';
        this.res.textContent = a.reserve != null ? `/ ${a.reserve}` : `/ ${a.magSize}`;
        this.gun.textContent = a.gunName ?? '';
      }),
      bus.on('ui:crosshair', ({ style }) => this.setCrosshair(style)),
      bus.on('ui:hitMarker', ({ kill }) => {
        this.hit.classList.toggle('kill', !!kill);
        this.hit.style.opacity = '1';
        clearTimeout(this.hitTimer);
        this.hitTimer = window.setTimeout(() => (this.hit.style.opacity = '0'), kill ? 350 : 120);
      }),
      bus.on('ui:team', ({ members }) => this.renderTeam(members)),
      bus.on('ui:killFeed', (k) => this.addFeed(k)),
      bus.on('ui:ping', (p) => this.addPing(p.id, p.point, p.label, p.color, p.ttl)),
      bus.on('ui:prompt', (p) => (p ? this.prompt.show(p.key, p.text) : this.prompt.hide())),
    );
  }

  mount(parent: HTMLElement = uiRoot()): this {
    parent.appendChild(this.el);
    return this;
  }

  setCrosshair(style: string): void {
    const svg = BUILTIN_CROSSHAIRS[style];
    if (svg) this.cross.innerHTML = svg;
    else {
      this.cross.replaceChildren(h('img', { src: assets.url(style), alt: '' }));
    }
  }

  private renderVitals(): void {
    const v = this.vit;
    this.hp.set(v.hp, v.maxHp, `${Math.ceil(v.hp)} / ${v.maxHp}`);
    this.shield.set(v.shield, v.maxShield);
    this.stamina.set(v.stamina, v.maxStamina);
    this.fuel.set(v.fuel, v.maxFuel);
  }

  private renderTeam(members: Array<{ id: string; name: string; hp: number; maxHp: number; downed?: boolean; self?: boolean }>): void {
    this.team.replaceChildren(
      ...members.filter((m) => !m.self).slice(0, 6).map((m) => {
        const bar = new ProgressBar(undefined, 6);
        bar.set(m.hp, m.maxHp);
        const el = h('div.mate', null, h('span', null, m.downed ? `${m.name} · DOWN` : m.name), bar.el);
        if (m.downed) el.classList.add('downed');
        return el;
      }),
    );
  }

  private addFeed(k: { killer: string; victim: string; weapon?: string; friendly?: boolean; downed?: boolean }): void {
    const verb = k.downed ? 'downed' : 'killed';
    const line = h('div', null, `${k.killer} ${verb} ${k.victim}${k.weapon ? ` · ${k.weapon}` : ''}`);
    if (k.friendly) line.classList.add('ff');
    this.feed.prepend(line);
    while (this.feed.children.length > 6) this.feed.lastChild?.remove();
    setTimeout(() => line.remove(), 7000);
  }

  private addPing(id: string, p: [number, number, number], label = 'PING', color?: string, ttl = 8): void {
    this.pings.get(id)?.el.remove();
    const el = h('div.md-ping', null, label);
    el.style.setProperty('--c', safeColor(color));
    this.pingLayer.appendChild(el);
    this.pings.set(id, { el, point: new THREE.Vector3(...p), until: performance.now() + ttl * 1000 });
  }

  /** Project ping markers with the active camera. */
  frame(camera: THREE.Camera): void {
    const now = performance.now();
    const w = window.innerWidth, hgt = window.innerHeight;
    const v = new THREE.Vector3();
    for (const [id, p] of this.pings) {
      if (now > p.until) {
        p.el.remove();
        this.pings.delete(id);
        continue;
      }
      v.copy(p.point).project(camera);
      const behind = v.z > 1;
      const x = THREE.MathUtils.clamp((v.x * 0.5 + 0.5) * w, 16, w - 16);
      const y = THREE.MathUtils.clamp((-v.y * 0.5 + 0.5) * hgt, 24, hgt - 8);
      p.el.style.display = behind ? 'none' : 'block';
      p.el.style.left = `${x}px`;
      p.el.style.top = `${y}px`;
    }
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.el.remove();
  }
}
