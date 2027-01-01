import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { net, type Json } from '../net';
import { enemies, spawnEnemy, type Enemy, type Vec3Like } from '../enemies';
import type { CombatSystem } from '../combat/CombatSystem';
import { registerSaveable } from '../save';
import { profileFor, registerAmbientDefs, type AmbientProfile, type WeatherProfile } from './profiles';
import type { HazardZone, WorldEventKind } from './events';
import './events';

const NET = 'ambient:ui';

export interface AmbientOptions {
  planet?: string;
  /** Living crew, for spawn placement and hazard damage. */
  crew?: () => Array<{ id: string; position: Vec3Like }>;
  /** Hazard and meteor damage go through combat when given. */
  combat?: CombatSystem;
  /** Time multiplier (test scenes). */
  speed?: number;
  /** Start time of day, 0..1. Default 0.3 (morning). */
  startTime?: number;
  /** World area half-size in metres for spawns. */
  area?: number;
  rng?: () => number;
  /** Seconds between world events (min, max). */
  eventEvery?: [number, number];
  /** Register with save/ as 'ambient'. Default true. */
  save?: boolean;
}

export interface AmbientState {
  [k: string]: Json;
  planet: string;
  t: number;
  day: number;
}

interface LiveEvent {
  kind: WorldEventKind;
  t: number;
  at: THREE.Vector3;
  ids: string[];
  meteorsLeft?: number;
  crate?: boolean;
  waypoints?: THREE.Vector3[];
  wp?: number;
}

/**
 * Host-authoritative planet ambience: a day and night cycle, weather with health-draining hazard
 * zones, a wildlife spawner (day herds, predators that hunt them, night-only creatures) and world
 * events (meteor showers that leave loot, migrations, contested supply drops, pirate patrols).
 * Every machine makes one, calls `update(dt)` (logic runs on the host) and pairs it with an
 * `AmbientFx` for visuals; the host keeps clients in step with `net.broadcast`.
 */
export class AmbientSystem {
  profile: AmbientProfile;
  crew: () => Array<{ id: string; position: Vec3Like }>;
  combat: CombatSystem | null;
  speed: number;
  /** 0..1, 0 = midnight. */
  t: number;
  day = 1;
  weather: WeatherProfile;
  zones: HazardZone[] = [];
  private weatherLeft = 30;
  private syncT = 0;
  private wasNight: boolean;
  private herds: string[] = [];
  private predators: string[] = [];
  private night: string[] = [];
  private events: LiveEvent[] = [];
  private eventT: number;
  private eventEvery: [number, number];
  private huntT = 0;
  private hazardT = 0;
  private area: number;
  private rng: () => number;
  private offs: Array<() => void> = [];

  constructor(opts: AmbientOptions = {}) {
    registerAmbientDefs();
    this.profile = profileFor(opts.planet ?? 'planet.thessa');
    this.crew = opts.crew ?? (() => []);
    this.combat = opts.combat ?? null;
    this.speed = opts.speed ?? 1;
    this.t = opts.startTime ?? 0.3;
    this.area = opts.area ?? 80;
    this.rng = opts.rng ?? Math.random;
    this.eventEvery = opts.eventEvery ?? [90, 180];
    this.eventT = this.between(this.eventEvery);
    this.weather = this.profile.weather[0]!;
    this.wasNight = this.isNight;
    this.offs.push(net.onEvent(NET, (p) => this.onNet(p as { k: string; d: Json })));
    if (opts.save ?? true) this.offs.push(registerSaveable('ambient', () => this.getState(), (s) => this.setState(s as AmbientState)));
  }

  get isHost(): boolean {
    return net.isAuthority;
  }

  get isNight(): boolean {
    return this.t < 0.22 || this.t > 0.78;
  }

  /** "14:20" */
  clock(): string {
    const m = Math.floor(this.t * 24 * 60);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  private between([a, b]: [number, number]): number {
    return a + this.rng() * (b - a);
  }

  private send(k: string, d: Json): void {
    if (this.isHost) net.broadcast(NET, { k, d });
  }

  private onNet(m: { k: string; d: Json }): void {
    if (m.k === 'time') {
      const d = m.d as { t: number; day: number };
      if (!this.isHost) { this.t = d.t; this.day = d.day; }
      bus.emit('ambient:time', { t: d.t, day: d.day, night: d.t < 0.22 || d.t > 0.78 });
    } else if (m.k === 'weather') {
      const d = m.d as unknown as { kind: WeatherProfile['kind']; label: string; zones: HazardZone[] };
      if (!this.isHost) { this.weather = this.profile.weather.find((w) => w.kind === d.kind) ?? this.weather; this.zones = d.zones; }
      bus.emit('ambient:weather', d);
    } else if (m.k === 'event') bus.emit('ambient:worldEvent', m.d as never);
    else if (m.k === 'meteor') bus.emit('ambient:meteorImpact', m.d as never);
    else if (m.k === 'toast') bus.emit('ui:toast', m.d as never);
    else if (m.k === 'phase') bus.emit((m.d as { night: boolean }).night ? 'ambient:nightfall' : 'ambient:daybreak', { day: (m.d as { day: number }).day });
  }

  /** Host: start the planet's ambience now (weather and wildlife for the current time). */
  start(): void {
    if (!this.isHost) return;
    this.setWeather(this.weather);
    this.refreshWildlife();
  }

  update(dt: number): void {
    const sdt = dt * this.speed;
    this.t += sdt / this.profile.dayLength;
    if (this.t >= 1) { this.t -= 1; this.day++; }
    if (!this.isHost) return;
    if (this.isNight !== this.wasNight) {
      this.wasNight = this.isNight;
      this.send('phase', { night: this.isNight, day: this.day });
      this.send('toast', { text: this.isNight ? 'Night falls. Things are moving out there.' : 'Dawn breaks.', kind: 'info' });
      this.refreshWildlife();
    }
    this.syncT -= dt;
    if (this.syncT <= 0) { this.syncT = 1; this.send('time', { t: this.t, day: this.day }); }

    this.weatherLeft -= sdt;
    if (this.weatherLeft <= 0) this.rollWeather();
    this.hurtInZones(dt);
    this.tickHunt(dt);
    this.tickEvents(dt, sdt);
  }

  // ---------------------------------------------------------------- weather

  private rollWeather(): void {
    const list = this.profile.weather.filter((w) => w.kind !== this.weather.kind);
    const total = list.reduce((a, w) => a + w.weight, 0);
    let r = this.rng() * total;
    const next = list.find((w) => (r -= w.weight) < 0) ?? list[0] ?? this.weather;
    this.setWeather(next);
  }

  /** Host: change the weather now. */
  setWeather(w: WeatherProfile | WeatherProfile['kind']): void {
    if (!this.isHost) return;
    const next = typeof w === 'string' ? (this.profile.weather.find((x) => x.kind === w) ?? this.weather) : w;
    this.weather = next;
    this.weatherLeft = this.between(next.duration);
    const c = this.crewCentre();
    this.zones = [];
    if (next.hazard) {
      for (let i = 0; i < next.hazard.count; i++) {
        const a = this.rng() * Math.PI * 2;
        const d = 12 + this.rng() * 30;
        this.zones.push({ id: `hz${i}`, label: next.hazard.label, x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, radius: next.hazard.radius, dps: next.hazard.dps, color: next.hazard.color });
      }
    }
    this.send('weather', { kind: next.kind, label: next.label, zones: this.zones } as unknown as Json);
    if (next.kind !== 'clear') this.send('toast', { text: `${next.label}${next.hazard ? `: stay out of the ${next.hazard.label.toLowerCase()}` : ''}`, kind: 'warn' });
  }

  private hurtInZones(dt: number): void {
    if (!this.zones.length) return;
    this.hazardT += dt;
    if (this.hazardT < 0.5) return;
    const tick = this.hazardT;
    this.hazardT = 0;
    for (const m of this.crew()) {
      for (const z of this.zones) {
        if (Math.hypot(m.position.x - z.x, m.position.z - z.z) > z.radius) continue;
        this.hurt(m.id, z.dps * tick, z.label, m.position);
      }
    }
  }

  private hurt(id: string, amount: number, what: string, p: Vec3Like): void {
    const c = this.combat;
    const t = c?.targets.get(id);
    if (c && t && !c.isDead(id)) c.applyHit('ambient', what, t, amount, 'none', new THREE.Vector3(p.x, p.y + 1, p.z), false);
  }

  // ---------------------------------------------------------------- wildlife

  private crewCentre(): THREE.Vector3 {
    const crew = this.crew();
    const v = new THREE.Vector3();
    for (const m of crew) v.add(new THREE.Vector3(m.position.x, m.position.y, m.position.z));
    return crew.length ? v.divideScalar(crew.length) : v;
  }

  private spot(min = 25, max = this.area): THREE.Vector3 {
    const c = this.crewCentre();
    const a = this.rng() * Math.PI * 2;
    const d = min + this.rng() * (max - min);
    return new THREE.Vector3(c.x + Math.sin(a) * d, 0, c.z + Math.cos(a) * d);
  }

  private alive(ids: string[]): string[] {
    return ids.filter((id) => { const e = enemies.get(id); return !!e && !e.isDead; });
  }

  private spawnSafe(defId: string, at: THREE.Vector3, opts: Parameters<typeof spawnEnemy>[2] = {}): Enemy | null {
    try {
      return spawnEnemy(defId, at, opts);
    } catch (err) {
      console.warn('[ambient] spawn failed', defId, err);
      return null;
    }
  }

  /** Day: herds plus predators near them. Night: night-only creatures; day herds bed down. */
  private refreshWildlife(): void {
    const p = this.profile;
    this.herds = this.alive(this.herds);
    this.predators = this.alive(this.predators);
    this.night = this.alive(this.night);
    if (this.isNight) {
      for (const n of p.nightCreatures) for (let i = this.night.length; i < n.count; i++) {
        const e = this.spawnSafe(n.enemy, this.spot(30), { patrolRadius: 20 });
        if (e) this.night.push(e.id);
      }
    } else {
      // Night creatures fade at dawn.
      for (const id of this.night) enemies.damage(id, 1e6, 'daybreak');
      this.night = [];
      const home = this.spot(30);
      for (const h of p.dayHerds) if (this.herds.length < h.count) {
        const g = enemies.spawnGroup(h.enemy, home, h.count - this.herds.length, { patrolRadius: 12 });
        this.herds.push(...g.map((e) => e.id));
      }
      for (const pr of p.predators) for (let i = this.predators.length; i < pr.count; i++) {
        const e = this.spawnSafe(pr.enemy, home.clone().add(new THREE.Vector3(20, 0, 0)), { home: home.clone(), patrolRadius: 16 });
        if (e) this.predators.push(e.id);
      }
    }
  }

  /** Predators hunt other creatures: a predator next to a herd animal brings it down. */
  private tickHunt(dt: number): void {
    this.huntT += dt;
    if (this.huntT < 1) return;
    this.huntT = 0;
    for (const pid of [...this.predators, ...this.night]) {
      const pr = enemies.get(pid);
      if (!pr || pr.isDead) continue;
      for (const hid of this.herds) {
        const h = enemies.get(hid);
        if (!h || h.isDead) continue;
        const d = pr.position.distanceTo(h.position);
        if (d < 3) enemies.damage(hid, pr.def.damage * 2, pid);
        else if (d < 24) pr.home.copy(h.position);
      }
    }
  }

  // ---------------------------------------------------------------- world events

  /** Host: start a world event now. */
  startEvent(kind: WorldEventKind): void {
    if (!this.isHost) return;
    const at = this.spot(30, this.area * 0.8);
    const ev: LiveEvent = { kind, t: 0, at, ids: [] };
    const text: Record<WorldEventKind, string> = {
      meteorShower: 'Meteor shower! Impacts leave salvage.',
      migration: 'A herd is migrating across the valley.',
      supplyDrop: 'Supply drop inbound. Pirates and natives want it too.',
      piratePatrol: 'Pirate patrol spotted on the ridge.',
    };
    if (kind === 'meteorShower') ev.meteorsLeft = 8;
    if (kind === 'migration') {
      const from = at.clone();
      const to = this.crewCentre().multiplyScalar(2).sub(from);
      const g = enemies.spawnGroup('wildlife_grazer', from, 8, { home: to, patrolRadius: 6 });
      ev.ids = g.map((e) => e.id);
    }
    if (kind === 'supplyDrop') {
      ev.crate = true;
      for (let i = 0; i < 3; i++) { const e = this.spawnSafe(this.profile.patrol.enemy, at.clone().add(new THREE.Vector3(14, 0, i * 3)), { home: at.clone(), patrolRadius: 4 }); if (e) ev.ids.push(e.id); }
      for (let i = 0; i < 2; i++) { const e = this.spawnSafe(this.profile.natives, at.clone().add(new THREE.Vector3(-14, 0, i * 3)), { home: at.clone(), patrolRadius: 4 }); if (e) ev.ids.push(e.id); }
    }
    if (kind === 'piratePatrol') {
      ev.waypoints = [0, 1, 2, 3].map(() => this.spot(30, this.area));
      ev.wp = 0;
      const g = enemies.spawnGroup(this.profile.patrol.enemy, ev.waypoints[0]!, this.profile.patrol.count, { home: ev.waypoints[1], patrolRadius: 5 });
      ev.ids = g.map((e) => e.id);
    }
    this.events.push(ev);
    this.send('event', { kind, phase: 'start', at: v(at), text: text[kind] });
    this.send('toast', { text: text[kind], kind: 'warn' });
  }

  get activeEvents(): WorldEventKind[] {
    return this.events.map((e) => e.kind);
  }

  private endEvent(ev: LiveEvent): void {
    this.events.splice(this.events.indexOf(ev), 1);
    this.send('event', { kind: ev.kind, phase: 'end', at: v(ev.at), text: '' });
  }

  private tickEvents(dt: number, sdt: number): void {
    this.eventT -= sdt;
    if (this.eventT <= 0) {
      this.eventT = this.between(this.eventEvery);
      const kinds: WorldEventKind[] = ['meteorShower', 'migration', 'supplyDrop', 'piratePatrol'];
      const free = kinds.filter((k) => !this.events.some((e) => e.kind === k));
      if (free.length) this.startEvent(free[Math.floor(this.rng() * free.length)]!);
    }
    for (const ev of [...this.events]) {
      ev.t += dt;
      switch (ev.kind) {
        case 'meteorShower':
          if (ev.meteorsLeft! > 0 && ev.t > 1.5) {
            ev.t = 0;
            ev.meteorsLeft!--;
            this.meteor(this.spot(8, 45));
          }
          if (ev.meteorsLeft === 0 && ev.t > 3) this.endEvent(ev);
          break;
        case 'migration':
          ev.ids = this.alive(ev.ids);
          if (!ev.ids.length || ev.t > 90) this.endEvent(ev);
          break;
        case 'supplyDrop': {
          const live = this.alive(ev.ids).map((id) => enemies.get(id)!);
          ev.ids = live.map((e) => e.id);
          // Pirates and natives trade blows over the crate.
          if (Math.floor(ev.t) !== Math.floor(ev.t - dt)) {
            const pirates = live.filter((e) => String(e.def.faction) === 'pirate');
            const natives = live.filter((e) => String(e.def.faction) !== 'pirate');
            if (pirates.length && natives.length) {
              enemies.damage(natives[Math.floor(this.rng() * natives.length)]!.id, 9, 'pirates');
              enemies.damage(pirates[Math.floor(this.rng() * pirates.length)]!.id, 9, 'natives');
            }
          }
          const grabbed = this.crew().some((m) => Math.hypot(m.position.x - ev.at.x, m.position.z - ev.at.z) < 3);
          if (ev.crate && grabbed) {
            ev.crate = false;
            bus.emit('loot:roll', { table: 'loot.vault', point: [ev.at.x, ev.at.y, ev.at.z], source: 'supplyDrop' });
            this.send('toast', { text: 'Supply crate secured!', kind: 'good' });
            this.endEvent(ev);
          } else if (ev.t > 180) this.endEvent(ev);
          break;
        }
        case 'piratePatrol': {
          ev.ids = this.alive(ev.ids);
          const lead = ev.ids[0] ? enemies.get(ev.ids[0]) : undefined;
          const goal = ev.waypoints![((ev.wp ?? 0) + 1) % ev.waypoints!.length]!;
          if (lead && lead.position.distanceTo(goal) < 8) {
            ev.wp = ((ev.wp ?? 0) + 1) % ev.waypoints!.length;
            const next = ev.waypoints![(ev.wp + 1) % ev.waypoints!.length]!;
            for (const id of ev.ids) enemies.get(id)?.home.copy(next);
          }
          if (!ev.ids.length || ev.t > 240) this.endEvent(ev);
          break;
        }
      }
    }
  }

  private meteor(at: THREE.Vector3): void {
    const radius = 4;
    this.send('meteor', { at: v(at), radius });
    for (const m of this.crew()) if (Math.hypot(m.position.x - at.x, m.position.z - at.z) < radius) this.hurt(m.id, 25, 'Meteor', m.position);
    bus.emit('goons:pressure', { amount: 1, reason: 'explosion', at: v(at) });
    bus.emit('loot:roll', { table: 'loot.parts', point: [at.x, at.y, at.z], source: 'meteor' });
  }

  getState(): AmbientState {
    return { planet: this.profile.planet, t: this.t, day: this.day };
  }

  setState(s: AmbientState): void {
    this.profile = profileFor(s.planet);
    this.t = s.t;
    this.day = s.day;
    this.wasNight = this.isNight;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
  }
}

const v = (p: THREE.Vector3) => ({ x: p.x, y: p.y, z: p.z });
