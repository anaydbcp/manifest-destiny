import type * as THREE from 'three';
import { bus } from '../core';
import { net, type Json } from '../net';
import type { Interactable, Puzzle } from './Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleReward, PuzzleType } from './types';
import { SplitDoor } from './kinds/SplitDoor';
import { MapTower } from './kinds/MapTower';
import { PressurePlates } from './kinds/PressurePlates';
import { LightBeam } from './kinds/LightBeam';
import { PowerRouting } from './kinds/PowerRouting';
import { MemorySequence } from './kinds/MemorySequence';
import { BalanceBridge } from './kinds/BalanceBridge';
import { RelayRun } from './kinds/RelayRun';

/** Build a puzzle by type (no scene or network side effects). */
export function createPuzzle(type: PuzzleType, opts: PuzzleOptions): Puzzle {
  switch (type) {
    case 'splitDoor': return new SplitDoor(opts);
    case 'mapTower': return new MapTower(opts);
    case 'pressurePlates': return new PressurePlates(opts);
    case 'lightBeam': return new LightBeam(opts);
    case 'powerRouting': return new PowerRouting(opts);
    case 'memorySequence': return new MemorySequence(opts);
    case 'balanceBridge': return new BalanceBridge(opts);
    case 'relayRun': return new RelayRun(opts);
  }
}

/** The puzzle player id for a peer: the peer id, or 'local' offline. Feed players with these ids. */
export function puzzlePlayerId(peerId: string | null | undefined): string {
  return peerId || 'local';
}

/** Every mounted puzzle on this machine, for the host's interact RPC. */
const live = new Map<string, { puzzle: Puzzle; mgr: PuzzleManager }>();
let wired = false;
function wireNet(): void {
  if (wired) return;
  wired = true;
  net.handle('puzzles:interact', (args, from) => {
    const a = args as { id?: unknown; key?: unknown } | null;
    const entry = typeof a?.id === 'string' ? live.get(a.id) : undefined;
    if (!entry || typeof a?.key !== 'string') return { ok: false };
    const players = entry.mgr.players;
    const who = players.find((p) => p.id === puzzlePlayerId(from));
    if (!who || !entry.puzzle.inReach(who, a.key)) return { ok: false };
    return { ok: entry.puzzle.hostInteract(who.id, a.key, players) };
  });
  net.onEvent('puzzles:solved', (payload) => {
    const p = payload as unknown as { id: string; type: PuzzleType; solo: boolean; reward: PuzzleReward; tag?: string };
    bus.emit('puzzles:solved', p);
  });
}

/**
 * Mounts puzzles into a scene and runs them. Dungeon rooms, planet slots and the test scene each
 * own one. Call `update(dt, players)` every fixed step and `frame(localId, players, dt)` every
 * frame; call `interact(localPlayer)` when the local player presses E.
 */
export class PuzzleManager {
  readonly puzzles = new Map<string, Puzzle>();
  /** Latest player list given to `update` (the host checks interact reach against it). */
  players: PuzzlePlayer[] = [];

  constructor(private root: THREE.Object3D) {
    wireNet();
  }

  /** Create, place and sync a puzzle. Same call with the same options on every machine. */
  add(type: PuzzleType, opts: PuzzleOptions): Puzzle {
    const p = createPuzzle(type, opts);
    this.root.add(p.group);
    this.puzzles.set(p.id, p);
    live.set(p.id, { puzzle: p, mgr: this });
    if (!net.entities.get(p.id)) net.entities.register(p);
    p.onSolved = (pz) => {
      if (!net.isAuthority) return;
      const payload = { id: pz.id, type: pz.type, solo: pz.soloSolve, reward: pz.reward, ...(opts.tag ? { tag: opts.tag } : {}) };
      net.broadcast('puzzles:solved', payload as unknown as Json);
    };
    p.emitSpawn = (point, count) => net.isAuthority && bus.emit('puzzles:spawnEnemies', { id: p.id, point, count });
    p.onMistake = () => net.isAuthority && bus.emit('puzzles:mistake', { id: p.id, type: p.type });
    return p;
  }

  remove(id: string): void {
    const p = this.puzzles.get(id);
    if (!p) return;
    this.puzzles.delete(id);
    live.delete(id);
    net.entities.despawn(id);
    p.dispose();
  }

  update(dt: number, players: PuzzlePlayer[]): void {
    this.players = players;
    if (!net.isAuthority) return;
    for (const p of this.puzzles.values()) p.hostUpdate(dt, players);
  }

  frame(localId: string, players: PuzzlePlayer[], dt: number): void {
    for (const p of this.puzzles.values()) p.render(localId, players, dt);
  }

  /** What the local player could press E on right now. */
  nearest(player: PuzzlePlayer): { puzzle: Puzzle; target: Interactable } | null {
    for (const p of this.puzzles.values()) {
      const t = p.nearest(player);
      if (t) return { puzzle: p, target: t };
    }
    return null;
  }

  /** Local player pressed E: ask the host to apply it. Resolves true if something happened. */
  async interact(player: PuzzlePlayer): Promise<boolean> {
    const n = this.nearest(player);
    if (!n) return false;
    try {
      const r = await net.hostCall<{ ok: boolean }>('puzzles:interact', { id: n.puzzle.id, key: n.target.key });
      return !!r?.ok;
    } catch {
      return false;
    }
  }

  /** Solid boxes (closed doors, maze walls) for hosts with physics. */
  blockers(): THREE.Box3[] {
    return [...this.puzzles.values()].flatMap((p) => p.blockers());
  }

  dispose(): void {
    for (const id of [...this.puzzles.keys()]) this.remove(id);
  }
}
