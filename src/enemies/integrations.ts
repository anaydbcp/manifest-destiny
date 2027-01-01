import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { RAPIER } from '../player/physics';
import type { CombatSystem } from '../combat/CombatSystem';
import type { CombatTarget } from '../combat/targets';
import type { Element } from '../data/types';
import type { Net, NetEntity, Json } from '../net';
import type { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import type { EnemyManagerState, EnemyTarget } from './types';

/** Entity id the whole enemy roster syncs under in `net.entities`. */
export const ENEMIES_NET_ID = 'enemies';

/**
 * Sync the roster through the src/net entity registry: the host's `getState()` goes out with the
 * 20 Hz snapshots and clients apply it with `setState()` (the manager interpolates itself, so the
 * registry's blend is turned off). Also keeps `isHost` in step with `net.isAuthority`.
 * Call once per scene on every machine; returns an unlink function.
 */
export function linkEnemiesToNet(mgr: EnemyManager, net: Net): () => void {
  const entity: NetEntity = {
    id: ENEMIES_NET_ID,
    kind: 'enemies',
    getState: () => mgr.getState() as unknown as Json,
    setState: (s) => mgr.setState(s as unknown as EnemyManagerState),
    lerp: (_a, b) => b,
  };
  const refresh = () => mgr.setAuthority(net.isAuthority);
  refresh();
  if (net.entities.get(ENEMIES_NET_ID)) net.entities.despawn(ENEMIES_NET_ID);
  net.entities.register(entity);
  const offs = [bus.on('net:connected', refresh), bus.on('net:disconnected', refresh), bus.on('net:peers', refresh)];
  return () => {
    offs.forEach((f) => f());
    net.entities.despawn(ENEMIES_NET_ID);
  };
}

const tmpPos = new THREE.Vector3();

/**
 * Make enemies part of on-foot combat:
 * - each living enemy gets a kinematic capsule collider in the combat world and a `CombatTarget`
 *   (team = faction), so player guns, elements and weak-point multipliers hit it;
 * - enemy attacks land through `combat.applyHit`, so shields, downed, revive and the kill feed work;
 * - every player in `combat.targets` becomes an enemy target (downed players included, bled-out not).
 * Colliders follow the manager's `moved` event, so nothing else needs calling. Returns an unlink function.
 */
export function linkEnemiesToCombat(mgr: EnemyManager, combat: CombatSystem): () => void {
  const world = combat.world;
  const bodies = new Map<string, { body: RAPIER.RigidBody; collider: RAPIER.Collider; enemy: Enemy }>();
  const playerTargets = new Map<string, () => void>();

  const add = (e: Enemy) => {
    if (bodies.has(e.id) || e.isDead) return;
    const h = e.tuning.height;
    const r = Math.min(e.tuning.radius, h / 2);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(e.position.x, e.position.y, e.position.z));
    const collider = world.createCollider(RAPIER.ColliderDesc.capsule(Math.max(0.05, h / 2 - r), r).setTranslation(0, h / 2, 0), body);
    bodies.set(e.id, { body, collider, enemy: e });
    const target: CombatTarget = {
      id: e.id,
      name: e.def.name ?? e.def.id,
      team: String(e.def.faction),
      health: e.health,
      colliders: [collider.handle],
      weaknesses: weaknessRecord(e),
      weakPointMult: (e.def as { weakPointMult?: number }).weakPointMult,
      position: () => e.position,
    };
    combat.targets.add(target);
  };
  const remove = (e: Enemy) => {
    const b = bodies.get(e.id);
    if (!b) return;
    bodies.delete(e.id);
    combat.targets.remove(e.id);
    world.removeRigidBody(b.body);
  };

  for (const e of mgr.all()) add(e);
  const offs = [
    mgr.events.on('spawned', ({ enemy }) => add(enemy)),
    mgr.events.on('died', ({ enemy }) => remove(enemy)),
    mgr.events.on('removed', ({ enemy }) => remove(enemy)),
    mgr.events.on('moved', () => {
      for (const { body, enemy } of bodies.values()) body.setNextKinematicTranslation(enemy.position);
      syncPlayers();
    }),
  ];

  mgr.attackHandler = (enemy, target, damage, kind, point) => {
    const ct = combat.targets.get(target.id);
    if (!ct) return false;
    const weapon = kind === 'ranged' ? `${enemy.def.name ?? enemy.def.id} rifle` : (enemy.def.name ?? enemy.def.id);
    combat.applyHit(enemy.id, weapon, ct, damage, 'none', tmpPos.copy(point), false);
    return true;
  };

  function syncPlayers(): void {
    const seen = new Set<string>();
    for (const ct of combat.targets.all()) {
      if (!ct.isPlayer) continue;
      seen.add(ct.id);
      if (playerTargets.has(ct.id)) continue;
      const pos = new THREE.Vector3();
      const t: EnemyTarget = {
        id: ct.id,
        kind: 'player',
        get position() {
          const p = ct.position();
          return pos.set(p.x, p.y, p.z);
        },
        health: ct.health,
        isDowned: () => combat.isDowned(ct.id),
        radius: 0.4,
      };
      playerTargets.set(ct.id, mgr.registerTarget(t));
    }
    for (const [id, off] of playerTargets) if (!seen.has(id)) { off(); playerTargets.delete(id); }
  }
  syncPlayers();

  return () => {
    offs.forEach((f) => f());
    for (const b of [...bodies.values()]) remove(b.enemy);
    for (const off of playerTargets.values()) off();
    playerTargets.clear();
    mgr.attackHandler = null;
  };
}

function weaknessRecord(e: Enemy): Partial<Record<Element, number>> | undefined {
  const w = e.def.weaknesses;
  if (!w) return undefined;
  if (Array.isArray(w)) return Object.fromEntries(w.map((k) => [k, 1.5])) as Partial<Record<Element, number>>;
  return w as Partial<Record<Element, number>>;
}
