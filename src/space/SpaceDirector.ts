import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { net, type Json, type NetEntity } from '../net';
import type { StationSystem } from '../ship/stations/StationSystem';
import type { EncounterKind, ZoneKind } from '../starmap/types';
import { SpaceActor, type ActorNet, type ActorType } from './actors';
import type { SpaceEncounterKind, SpaceOutcome } from './events';
import './events';

export const SPACE_NET_ID = 'space';
const NET_EV = 'space:ev';

/** Tuning. Distances in metres, times in seconds. */
export const SPACE_RULES = {
  /** Fly this far from where an encounter started to escape it. */
  fleeDistance: 1200,
  /** Hostile encounters time out (crew counts as fled). */
  timeout: 240,
  tailFollow: 300,
  tailLeavesAfter: 60,
  stormLength: 40,
  dockRange: 60,
  dockSpeed: 8,
  dockHold: 6,
  /** Engineer power to engines that restores a derelict's docking clamp. */
  derelictPower: 1.5,
  /** Without that power (solo crews) boarding still works after this long docked. */
  derelictSolo: 20,
  podHullDps: 3,
};

interface Running {
  id: string;
  kind: SpaceEncounterKind;
  zone: ZoneKind | null;
  origin: THREE.Vector3;
  t: number;
  resolve: (o: SpaceOutcome) => void;
  /** Distress: real call or pirate trap. */
  trap?: boolean;
  sprung?: boolean;
  dockT?: number;
  storm?: Array<{ pos: THREE.Vector3; radius: number; vel: THREE.Vector3 }>;
}

export interface SpaceDirectorOptions {
  /** Load GLTF models (off in headless tests). */
  loadModels?: boolean;
  rng?: () => number;
}

/**
 * Host-run space encounters against the real crew ship. Enemy ships, missiles and goon pods join
 * `stations.targets`, so gunners, the navigator and damage control's countermeasures work on them,
 * and they hurt the ship only through `ShipSim.damage`. Every machine makes one and calls
 * `update(dt)` (AI runs on the host only) and `frame(dt)`; actors sync through `net.entities`.
 *
 * `run(kind)` resolves with the outcome, so `encounterHandler()` plugs straight into the star map's
 * `TravelHandlers.encounter`.
 */
export class SpaceDirector {
  readonly root = new THREE.Group();
  readonly actors = new Map<string, SpaceActor>();
  private run_: Running | null = null;
  private seq = 0;
  private encSeq = 0;
  private loadModels: boolean;
  private rng: () => number;
  private podsLatched = 0;
  private rival: ((d: SpaceDirector) => Promise<SpaceOutcome>) | null = null;
  private offs: Array<() => void> = [];

  constructor(readonly stations: StationSystem, opts: SpaceDirectorOptions = {}) {
    this.root.name = 'space-encounters';
    this.loadModels = opts.loadModels ?? true;
    this.rng = opts.rng ?? Math.random;
    const entity: NetEntity = {
      id: SPACE_NET_ID,
      kind: 'space',
      getState: () => ({ a: [...this.actors.values()].filter((x) => x.alive() || x.age < 3).map((x) => x.toNet()) }) as unknown as Json,
      setState: (s) => this.applyNet((s as unknown as { a: ActorNet[] }).a ?? []),
      lerp: (_a, b) => b,
    };
    if (net.entities.get(SPACE_NET_ID)) net.entities.despawn(SPACE_NET_ID);
    net.entities.register(entity);
    this.offs.push(
      () => net.entities.despawn(SPACE_NET_ID),
      net.onEvent(NET_EV, (p) => {
        const m = p as { k: string; d: Json };
        if (m.k === 'start') bus.emit('space:encounterStarted', m.d as never);
        if (m.k === 'end') bus.emit('space:encounterEnded', m.d as never);
        if (m.k === 'pods') bus.emit('space:podsLatched', m.d as never);
        if (m.k === 'toast') bus.emit('ui:toast', m.d as never);
      }),
      bus.on('ship:destroyed', ({ shipId }) => { if (shipId === this.ship.id) this.end('lost'); }),
    );
  }

  get isHost(): boolean {
    return net.isAuthority;
  }

  get ship() {
    return this.stations.ship.sim;
  }

  get active(): SpaceEncounterKind | null {
    return this.run_?.kind ?? null;
  }

  /** The PvP card (W11) fills this slot: run a crew-vs-crew fight and resolve with its outcome. */
  setRivalHandler(fn: ((d: SpaceDirector) => Promise<SpaceOutcome>) | null): void {
    this.rival = fn;
  }

  /** Map a star-map encounter roll onto a space encounter, with the zone's flavour. */
  pick(kind: EncounterKind, zone: ZoneKind | null): SpaceEncounterKind | null {
    const r = this.rng();
    switch (kind) {
      case 'none': return null;
      case 'pirates': return r < 0.25 ? 'tail' : r < 0.32 && this.rival ? 'rival' : 'ambush';
      case 'asteroids': return 'asteroidStorm';
      case 'derelict': return 'derelict';
      case 'distress': return zone === 'safe' && r < 0.4 ? 'trader' : 'distress';
      case 'goonSwarm': return 'goonNest';
    }
  }

  /** For `StarMap` travel handlers: `{ ...handlers, encounter: director.encounterHandler() }`. */
  encounterHandler(): (kind: EncounterKind, leg: { zone: ZoneKind }) => Promise<SpaceOutcome> {
    return async (kind, leg) => {
      const k = this.pick(kind, leg.zone);
      return k ? this.run(k, leg.zone) : 'avoided';
    };
  }

  /** Host: start an encounter; resolves when it ends. One at a time. */
  run(kind: SpaceEncounterKind, zone: ZoneKind | null = null): Promise<SpaceOutcome> {
    if (!this.isHost) return Promise.resolve('avoided');
    if (this.run_) this.end('avoided');
    return new Promise((resolve) => {
      const id = `enc${++this.encSeq}`;
      this.run_ = { id, kind, zone, origin: this.ship.pos.clone(), t: 0, resolve };
      this.send('start', { id, kind, zone, text: INTRO[kind] });
      this.setup(this.run_);
    });
  }

  private send(k: string, d: Json): void {
    if (this.isHost) net.broadcast(NET_EV, { k, d });
  }

  private toast(text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    this.send('toast', { text, kind });
  }

  /** Point `dist` metres from the ship: ahead (dir 1), behind (-1) or to the side (0), with scatter. */
  private around(dist: number, dir: -1 | 0 | 1 = 1, spread = 0.5): THREE.Vector3 {
    const f = this.ship.forward.clone();
    const side = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    const base = dir === 0 ? side : f.multiplyScalar(dir);
    const v = base.clone().add(new THREE.Vector3(this.rng() - 0.5, (this.rng() - 0.5) * 0.5, this.rng() - 0.5).multiplyScalar(spread * 2)).normalize();
    return this.ship.pos.clone().addScaledVector(v, dist);
  }

  spawn(type: ActorType, at: THREE.Vector3, parentId: string | null = null): SpaceActor {
    const a = new SpaceActor(`sp${++this.seq}`, type, this.root, this.loadModels);
    a.pos.copy(at);
    a.parentId = parentId;
    a.cooldown = 1 + this.rng() * 2;
    this.actors.set(a.id, a);
    if (a.spec.hostile) this.stations.targets.set(a.id, a);
    return a;
  }

  private setup(r: Running): void {
    switch (r.kind) {
      case 'ambush': {
        const n = 3 + Math.floor(this.rng() * 2);
        for (let i = 0; i < n; i++) this.spawn('fighter', this.around(260 + i * 20, 1));
        this.spawn('interceptor', this.around(320, -1));
        this.spawn('gunship', this.around(380, 0));
        if (r.zone === 'pirate') this.spawn('carrier', this.around(520, 1, 0.2));
        break;
      }
      case 'tail':
        this.spawn('tail', this.around(SPACE_RULES.tailFollow, -1, 0.1));
        break;
      case 'distress':
        r.trap = this.rng() < 0.5;
        this.spawn('wreck', this.around(240, 1, 0.2));
        break;
      case 'derelict':
        r.dockT = 0;
        this.spawn('derelict', this.around(260, 1, 0.2));
        break;
      case 'asteroidStorm': {
        r.storm = [];
        break;
      }
      case 'trader':
        this.spawn('trader', this.around(120, 0, 0.2));
        bus.emit('space:traderOffer', { encounterId: r.id, offers: [{ item: 'res.fuel', amount: 20, text: 'Top up 20 fuel' }, { item: 'hull', amount: 40, text: 'Patch 40 hull' }] });
        break;
      case 'goonNest':
        this.spawn('nest', this.around(420, 1, 0.3));
        break;
      case 'rival':
        if (this.rival) void this.rival(this).then((o) => this.end(o));
        else this.end('avoided');
        break;
    }
  }

  private hostiles(): SpaceActor[] {
    return [...this.actors.values()].filter((a) => a.spec.hostile && a.alive() && a.type !== 'missile' && a.type !== 'pod');
  }

  update(dt: number): void {
    if (!this.isHost) return;
    for (const a of this.actors.values()) if (a.alive()) { a.age += dt; this.think(a, dt); }
    const latched = [...this.actors.values()].filter((x) => x.type === 'pod' && x.latched && x.alive()).length;
    if (latched !== this.podsLatched) { this.podsLatched = latched; this.send('pods', { count: latched }); }
    this.reap();
    const r = this.run_;
    if (!r) return;
    r.t += dt;
    this.tickEncounter(r, dt);
  }

  private tickEncounter(r: Running, dt: number): void {
    const ship = this.ship;
    const far = ship.pos.distanceTo(r.origin) > SPACE_RULES.fleeDistance;
    switch (r.kind) {
      case 'ambush':
      case 'goonNest':
        if (!this.hostiles().length) return this.end('won');
        if (far || r.t > SPACE_RULES.timeout) return this.end('fled');
        break;
      case 'tail': {
        if (!this.hostiles().length) return this.end('won');
        if (r.t > SPACE_RULES.tailLeavesAfter) {
          bus.emit('space:tailEscaped', { zone: r.zone, at: Date.now() });
          this.toast('The shadowing ship broke off. It knows where your colony is.', 'warn');
          return this.end('avoided');
        }
        break;
      }
      case 'distress': {
        const wreck = [...this.actors.values()].find((a) => a.type === 'wreck');
        if (r.sprung) {
          if (!this.hostiles().length) return this.end('won');
          if (far || r.t > SPACE_RULES.timeout) return this.end('fled');
        } else if (wreck && ship.pos.distanceTo(wreck.pos) < SPACE_RULES.dockRange) {
          if (r.trap) {
            r.sprung = true;
            this.toast("It's a trap! Pirates decloaking!", 'bad');
            for (let i = 0; i < 3; i++) this.spawn('fighter', this.around(180, 0));
            this.spawn('gunship', this.around(260, -1));
          } else {
            ship.addFuel(25);
            ship.repairHull(20);
            bus.emit('loot:roll', { table: 'loot.vault', point: [wreck.pos.x, wreck.pos.y, wreck.pos.z], source: 'distress' });
            this.toast('Survivors rescued. They share fuel and salvage.', 'good');
            return this.end('won');
          }
        } else if (far || r.t > SPACE_RULES.timeout) return this.end('avoided');
        break;
      }
      case 'derelict': {
        const st = [...this.actors.values()].find((a) => a.type === 'derelict');
        const docked = !!st && ship.pos.distanceTo(st.pos) < SPACE_RULES.dockRange && ship.vel.length() < SPACE_RULES.dockSpeed;
        r.dockT = docked ? (r.dockT ?? 0) + dt : 0;
        const powered = ship.power.engines >= SPACE_RULES.derelictPower;
        if (docked && r.dockT >= SPACE_RULES.dockHold && (powered || r.dockT >= SPACE_RULES.derelictSolo)) {
          bus.emit('space:derelictBoarded', { encounterId: r.id, lootTable: 'loot.vault' });
          bus.emit('loot:roll', { table: 'loot.vault', point: [st!.pos.x, st!.pos.y, st!.pos.z], source: 'derelict' });
          ship.addFuel(15);
          this.toast('Docking clamp powered. Derelict looted.', 'good');
          return this.end('won');
        }
        if (docked && Math.abs(r.dockT - SPACE_RULES.dockHold) < dt) this.toast('Docked. Engineer: route power to engines to open the clamp.', 'info');
        if (far || r.t > SPACE_RULES.timeout) return this.end('avoided');
        break;
      }
      case 'asteroidStorm': {
        const storm = r.storm!;
        // Rocks stream past the ship's path; they're ship obstacles, so impacts use ship collisions.
        if (r.t < SPACE_RULES.stormLength && storm.length < 40 && this.rng() < dt * 4) {
          const from = this.around(160, 1, 0.6);
          const rock = { pos: from, radius: 2 + this.rng() * 5, vel: ship.pos.clone().sub(from).normalize().multiplyScalar(20 + this.rng() * 25) };
          storm.push(rock);
          ship.obstacles.push(rock);
        }
        for (const s of storm) s.pos.addScaledVector(s.vel, dt);
        for (let i = storm.length - 1; i >= 0; i--) {
          if (storm[i]!.pos.distanceTo(ship.pos) > 400) {
            const gone = storm.splice(i, 1)[0]!;
            const j = ship.obstacles.indexOf(gone);
            if (j >= 0) ship.obstacles.splice(j, 1);
          }
        }
        if (r.t >= SPACE_RULES.stormLength + 8) return this.end('won');
        break;
      }
      case 'trader': {
        if (r.t > 4 && r.t - dt <= 4) {
          ship.addFuel(20);
          ship.repairHull(40);
          this.toast('Authority trader: +20 fuel, hull patched.', 'good');
        }
        if (r.t > 15) return this.end('won');
        break;
      }
      case 'rival':
        break;
    }
  }

  private think(a: SpaceActor, dt: number): void {
    const ship = this.ship;
    const to = ship.pos.clone().sub(a.pos);
    const d = to.length();
    const dir = to.clone().divideScalar(Math.max(d, 0.001));
    a.cooldown -= dt;
    const steer = (goal: THREE.Vector3, speed: number, k = 1.5) => {
      a.vel.lerp(goal.sub(a.pos).normalize().multiplyScalar(speed), 1 - Math.exp(-k * dt));
      a.pos.addScaledVector(a.vel, dt);
    };
    const orbit = (range: number) => {
      const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      const phase = a.age * 0.4 + a.id.length;
      return ship.pos.clone().addScaledVector(dir, -range).addScaledVector(side, Math.sin(phase) * range * 0.5);
    };
    const shoot = (dmg: number, acc: number, every: number) => {
      if (a.cooldown > 0 || d > 220) return;
      a.cooldown = every;
      if (this.rng() < acc) ship.damage(dmg);
    };
    switch (a.type) {
      case 'fighter': steer(orbit(60), a.spec.speed); shoot(6, 0.55, 1.2); break;
      case 'gunship': steer(orbit(120), a.spec.speed, 0.8); shoot(14, 0.5, 2); break;
      case 'interceptor':
        steer(orbit(90), a.spec.speed);
        if (a.cooldown <= 0 && d < 400) { a.cooldown = 8; const m = this.spawn('missile', a.pos.clone()); m.vel.copy(dir).multiplyScalar(20); }
        break;
      case 'carrier':
        steer(orbit(260), a.spec.speed, 0.4);
        if (a.cooldown <= 0) {
          a.cooldown = 15;
          const brood = [...this.actors.values()].filter((x) => x.parentId === a.id && x.alive()).length;
          for (let i = 0; i < Math.min(2, 6 - brood); i++) this.spawn('fighter', a.pos.clone().add(new THREE.Vector3(0, -4, i * 6)), a.id);
        }
        break;
      case 'missile':
        steer(ship.pos.clone(), a.spec.speed, 2);
        if (d < 5) { ship.damage(45, 'engine'); a.hp = 0; bus.emit('stations:callout', { text: 'Missile hit!', level: 'danger' }); }
        if (a.age > 20) a.hp = 0;
        break;
      case 'pod':
        if (a.latched) {
          a.pos.copy(ship.pos).add(new THREE.Vector3(Math.sin(a.age * 3) * 3, 2, Math.cos(a.age * 3) * 3));
          ship.damage(SPACE_RULES.podHullDps * dt);
        } else {
          steer(ship.pos.clone(), a.spec.speed, 2);
          if (d < 6) { a.latched = true; a.vel.set(0, 0, 0); this.toast('Goon pod on the hull! Gunners, shoot it off.', 'warn'); }
        }
        break;
      case 'nest':
        if (a.cooldown <= 0 && d < 700) {
          a.cooldown = 6;
          for (let i = 0; i < 2; i++) this.spawn('pod', a.pos.clone().add(new THREE.Vector3(this.rng() * 10 - 5, 6, this.rng() * 10 - 5)), a.id);
        }
        break;
      case 'tail':
        steer(ship.pos.clone().addScaledVector(ship.forward, -SPACE_RULES.tailFollow), Math.max(a.spec.speed, ship.vel.length() + 5), 1);
        break;
      case 'trader':
        steer(ship.pos.clone().add(new THREE.Vector3(40, 0, 0)), Math.max(8, ship.vel.length()), 0.8);
        break;
      default:
        break;
    }
  }

  private reap(): void {
    for (const [id, a] of this.actors) {
      if (a.alive()) continue;
      this.stations.targets.delete(id);
      a.deadFor += 1 / 60;
      if (a.deadFor > 2) { a.dispose(); this.actors.delete(id); }
    }
  }

  private end(outcome: SpaceOutcome): void {
    const r = this.run_;
    if (!r) return;
    this.run_ = null;
    if (r.storm) for (const s of r.storm) { const j = this.ship.obstacles.indexOf(s); if (j >= 0) this.ship.obstacles.splice(j, 1); }
    for (const a of this.actors.values()) { a.hp = 0; this.stations.targets.delete(a.id); }
    this.send('end', { id: r.id, kind: r.kind, outcome });
    if (outcome === 'won') this.toast(`${LABEL[r.kind]}: done`, 'good');
    if (outcome === 'fled') this.toast('You got away.', 'info');
    r.resolve(outcome);
  }

  /** Stop any encounter (scene exit). */
  stop(): void {
    this.end('avoided');
  }

  private applyNet(list: ActorNet[]): void {
    if (this.isHost) return;
    const seen = new Set<string>();
    for (const s of list) {
      seen.add(s.id);
      let a = this.actors.get(s.id);
      if (!a) {
        a = new SpaceActor(s.id, s.t, this.root, this.loadModels);
        this.actors.set(s.id, a);
        if (a.spec.hostile) this.stations.targets.set(a.id, a);
      }
      a.fromNet(s);
    }
    for (const [id, a] of this.actors) if (!seen.has(id)) { a.dispose(); this.actors.delete(id); this.stations.targets.delete(id); }
  }

  frame(dt: number): void {
    for (const a of this.actors.values()) a.frame(dt, this.isHost, this.ship.pos);
  }

  dispose(): void {
    this.stop();
    for (const a of this.actors.values()) a.dispose();
    this.actors.clear();
    this.offs.forEach((f) => f());
    this.offs = [];
    this.root.removeFromParent();
  }
}

const LABEL: Record<SpaceEncounterKind, string> = {
  ambush: 'Pirate ambush', tail: 'Tail', distress: 'Distress call', derelict: 'Derelict station',
  asteroidStorm: 'Asteroid storm', trader: 'Authority trader', goonNest: 'Goon nest', rival: 'Rival crew',
};
const INTRO: Record<SpaceEncounterKind, string> = {
  ambush: 'Pirates! Fighters ahead, gunship on the flank.',
  tail: 'Something is shadowing us from behind.',
  distress: 'Distress beacon ahead. Could be survivors. Could be bait.',
  derelict: 'A derelict station. Dock slowly to board it.',
  asteroidStorm: 'Asteroid storm incoming. Pilot, weave!',
  trader: 'An Authority trader hails us.',
  goonNest: 'A goon nest is launching pods at us!',
  rival: 'A rival crew is closing in.',
};
