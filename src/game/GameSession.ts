import * as THREE from 'three';
import { bus } from '../core';
import { defs } from '../data';
import { net, type Json } from '../net';
import { registerSaveable } from '../save';
import { ShipEntity, CREW_SHIP_ID } from '../ship';
import { StationSystem } from '../ship/stations';
import { LandingSequence } from '../landing';
import { generateLayout, sampleHeight, type PlanetLayout } from '../planets';
import { ObjectiveRunner } from '../objectives';
import { Campaign, nextPlanet, type PlanetLike } from '../content';
import { StoryDirector, LorePickups } from '../story';
import type { BossDirector } from '../enemies/bosses';
import type { PuzzleManager } from '../puzzles';
import type {} from '../goons/events';

export type GamePhase = 'orbit' | 'planet' | 'ended';

export interface GameSessionState {
  phase: GamePhase;
  /** Planet the crew is at or heading to. */
  planet: string;
  seed: number;
}

export interface GameSessionOptions {
  /** Parent for the ship and lore pickups (the scene's THREE.Scene; a bare Object3D headless). */
  parent: THREE.Object3D;
  /** Optional systems the scene links to net/combat. */
  bosses?: BossDirector;
  puzzles?: PuzzleManager;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** The session moved to a new phase (every machine). Scenes build or tear down the planet here. */
    'game:phase': GameSessionState;
  }
}

/** Planet slots and heights from the same deterministic layout planets/ builds from. */
export function planetFromLayout(planetId: string, seed: number): PlanetLike & { layout: PlanetLayout } {
  const layout = generateLayout(defs.get('planet', planetId), seed);
  return {
    layout,
    def: { id: planetId },
    slots: (kind) => layout.slots.filter((s) => !kind || s.kind === kind),
    heightAt: (x, z) => sampleHeight(layout, x, z),
  };
}

/**
 * The whole game loop's logic, with no DOM or rendering, so it also runs headless. The crew ship
 * (six stations) waits in orbit over the target planet; a landing sequence puts the crew on the
 * surface, where the planet's conquest chain runs through objectives/ and content/'s Campaign, with
 * story beats and lore. Conquering a planet and taking off again heads for the next planet.
 * Host-authoritative: the host owns the phase and broadcasts it; every machine builds the same planet.
 */
export class GameSession {
  readonly ship: ShipEntity;
  readonly stations: StationSystem;
  readonly landing: LandingSequence;
  readonly story = new StoryDirector();
  state: GameSessionState = { phase: 'orbit', planet: 'planet.thessa', seed: 1 };
  planet: (PlanetLike & { layout: PlanetLayout }) | null = null;
  runner: ObjectiveRunner | null = null;
  campaign: Campaign | null = null;
  lore: LorePickups | null = null;
  /** Each player's on-foot position (host keeps everyone's; peer id or 'local'). */
  readonly positions = new Map<string, { x: number; y: number; z: number }>();
  /** This machine's on-foot position; the scene moves it. */
  readonly me = new THREE.Vector3(0, 0, 0);
  private offs: Array<() => void> = [];
  private posT = 0;
  private unlinkUi: (() => void) | null = null;

  constructor(private opts: GameSessionOptions) {
    this.ship = new ShipEntity(CREW_SHIP_ID, opts.parent);
    this.stations = new StationSystem(this.ship);
    this.landing = new LandingSequence(this.ship, this.stations, { pad: new THREE.Vector3(0, 0, 0) });
    this.offs.push(
      registerSaveable('game', () => this.state, (s) => { if (s) this.setPhase(s as GameSessionState); }),
      net.onEvent('game:phase', (p) => this.applyPhase(p as unknown as GameSessionState)),
      net.handle('game:pos', (a, from) => { this.positions.set(from || 'local', a as { x: number; y: number; z: number }); return null; }),
      net.handle('game:state', () => this.state as unknown as Json),
      bus.on('landing:result', (r) => {
        if (!net.isAuthority) return;
        if (r.kind === 'landing') this.setPhase({ ...this.state, phase: 'planet' });
        else if (r.outcome !== 'failedTakeoff') this.afterTakeoff();
      }),
      bus.on('story:finalScreen', () => { if (net.isAuthority) this.setPhase({ ...this.state, phase: 'ended' }); }),
      bus.on('net:peerLeft', ({ id }) => { this.stations.release(id); this.landing.recovery.drop(id); this.positions.delete(id); }),
    );
  }

  /** Crew on foot (for objectives, lore and the campaign). */
  crew = (): Array<{ id: string; position: { x: number; y: number; z: number } }> =>
    [...this.positions].map(([id, position]) => ({ id, position }));

  /** Host: start a new world (or after loading, continue). Clients ask the host for the phase. */
  begin(): void {
    if (net.isAuthority) {
      this.landing.hover();
      this.setPhase(this.state);
    } else {
      void net.hostCall('game:state').then((s) => { if (s) this.applyPhase(s as unknown as GameSessionState); }).catch(() => undefined);
    }
  }

  /** Host: head for another planet (star map). The crew lands there with the landing sequence. */
  travelTo(planet: string, seed = this.state.seed + 1): void {
    if (!net.isAuthority || this.state.phase === 'planet') return;
    this.setPhase({ phase: 'orbit', planet, seed });
  }

  private afterTakeoff(): void {
    const next = this.story.state.planet ?? nextPlanet(this.state.planet) ?? this.state.planet;
    this.setPhase({ phase: 'orbit', planet: next, seed: this.state.seed + 1 });
  }

  /** Host: change phase for everyone. */
  setPhase(s: GameSessionState): void {
    if (!net.isAuthority) return;
    net.broadcast('game:phase', s as unknown as Json);
  }

  private applyPhase(s: GameSessionState): void {
    const changedPlanet = s.phase !== this.state.phase || s.planet !== this.state.planet || s.seed !== this.state.seed || (s.phase === 'planet' && !this.planet);
    this.state = { ...s };
    if (changedPlanet) {
      this.leavePlanet();
      if (s.phase === 'orbit' && net.isAuthority) this.story.brief(s.planet);
      if (s.phase === 'planet') this.enterPlanet();
    }
    bus.emit('game:phase', this.state);
  }

  private enterPlanet(): void {
    const planet = planetFromLayout(this.state.planet, this.state.seed);
    this.planet = planet;
    const runner = new ObjectiveRunner({ chain: Campaign.chainFor(planet.def.id), crew: this.crew });
    this.unlinkUi = runner.linkUi();
    this.runner = runner;
    this.campaign = new Campaign({ runner, planet, crew: this.crew, story: this.story, bosses: this.opts.bosses, puzzles: this.opts.puzzles });
    this.opts.parent.add(this.campaign.placeholders.root);
    this.lore = new LorePickups(this.story, planet, this.crew);
    this.opts.parent.add(this.lore.root);
    // Step off the ship next to the landing pad.
    const spawn = planet.slots('hub')[0] ?? { x: 0, z: 0 };
    this.me.set(spawn.x + 6 + Math.random() * 3, planet.heightAt(spawn.x + 6, spawn.z), spawn.z + 4);
    if (net.isAuthority) {
      bus.emit('goons:landed', { planet: planet.def.id });
      runner.start();
    }
  }

  private leavePlanet(): void {
    this.unlinkUi?.();
    this.unlinkUi = null;
    this.campaign?.dispose();
    this.lore?.dispose();
    this.runner?.dispose();
    this.campaign = null;
    this.lore = null;
    this.runner = null;
    this.planet = null;
  }

  /** Every fixed step on every machine. */
  update(dt: number, minigameInput?: Parameters<LandingSequence['update']>[1]): void {
    this.stations.update(dt);
    this.landing.update(dt, minigameInput);
    this.story.update(dt);
    if (this.state.phase === 'planet') {
      this.posT -= dt;
      if (this.posT <= 0) {
        this.posT = 0.2;
        const p = { x: Math.round(this.me.x * 100) / 100, y: Math.round(this.me.y * 100) / 100, z: Math.round(this.me.z * 100) / 100 };
        void net.hostCall('game:pos', p).catch(() => undefined);
      }
      this.runner?.update(dt);
      this.campaign?.update(dt);
      this.lore?.update(dt);
    }
    net.update(dt);
  }

  frame(dt: number): void {
    net.frame();
    this.campaign?.frame(dt);
    this.lore?.frame(dt);
  }

  dispose(): void {
    this.leavePlanet();
    this.offs.forEach((f) => f());
    this.landing.dispose();
    this.stations.dispose();
    this.story.dispose();
  }
}
