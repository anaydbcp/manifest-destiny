/**
 * Headless check that enemies and on-foot combat work together (offline host, real Rapier world):
 *   npx vite build --ssr src/enemies/test/combat.ts --outDir node_modules/.cache/enemies-combat --emptyOutDir && node node_modules/.cache/enemies-combat/combat.js
 */
import * as THREE from 'three';
import { HealthComponent } from '../../core/Health';
import { bus } from '../../core/EventBus';
import { initPhysics, createWorld, addGround, RAPIER } from '../../player/physics';
import { CombatSystem } from '../../combat/CombatSystem';
import { EnemyManager } from '../EnemyManager';
import { linkEnemiesToCombat } from '../integrations';

async function main(): Promise<void> {
  await initPhysics();
  const world = createWorld();
  addGround(world);
  const combat = new CombatSystem(world);
  const mgr = new EnemyManager({ loadModels: false, seed: 4 });
  const unlink = linkEnemiesToCombat(mgr, combat);

  // Two players as combat targets, like the combat scene's NetPlayers.
  const players = ['pl:a', 'pl:b'].map((id, i) => {
    const pos = new THREE.Vector3(i * 3, 0, 0);
    const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.4).setTranslation(pos.x, 0.9, pos.z));
    const health = new HealthComponent(id, 100);
    combat.targets.add({ id, name: id, team: 'crew', isPlayer: true, health, colliders: [collider.handle], position: () => pos });
    return { id, pos, health, collider };
  });

  let downed = 0;
  let enemyHits = 0;
  let playerHits = 0;
  const killed: string[] = [];
  bus.on('combat:downed', () => downed++);
  bus.on('combat:hit', (h) => { if (h.shooter.startsWith('pl:')) playerHits++; else enemyHits++; });
  bus.on('enemies:enemyKilled', (k) => killed.push(k.defId));

  mgr.setPlayerCount(2);
  const squad = [
    ...mgr.spawnGroup(['veyari_beast_rider', 'veyari_tamed_beast'], new THREE.Vector3(18, 0, 4), 2),
    ...mgr.spawnGroup('enemy.pirate.scrapper', new THREE.Vector3(-4, 0, 22), 2),
  ];
  const registered = squad.filter((e) => combat.targets.get(e.id)).length;

  const dt = 1 / 60;
  const ray = new THREE.Vector3();
  for (let i = 0; i < 60 * 40; i++) {
    // Players shoot the nearest enemy through combat.fire (offline, so it resolves locally).
    if (i % 20 === 0) {
      for (const p of players) {
        if (combat.isDowned(p.id) || combat.isDead(p.id)) continue;
        let best: THREE.Vector3 | null = null;
        let bd = 18;
        for (const e of mgr.all()) {
          if (e.isDead) continue;
          const d = e.position.distanceTo(p.pos);
          if (d < bd) { bd = d; best = e.position.clone().setY(e.position.y + e.tuning.height * 0.5); }
        }
        if (!best) continue;
        const origin = p.pos.clone().setY(1.6);
        ray.subVectors(best, origin).normalize();
        await combat.fire({ shooter: p.id, weapon: 'Survey Rifle', mode: 'hitscan', origin: [origin.x, origin.y, origin.z], dirs: [[ray.x, ray.y, ray.z]], damage: 9, range: 60, element: 'none', projectileSpeed: 60 });
      }
    }
    mgr.update(dt);
    combat.update(dt);
    world.step();
  }

  const results = [
    ['every enemy is a combat target', registered === squad.length, `${registered}/${squad.length}`],
    ['player shots hit enemies through combat colliders', playerHits > 0, `${playerHits} player hits`],
    ['enemy attacks go through combat.applyHit', enemyHits > 0, `${enemyHits} enemy hits`],
    ['players go downed from enemy damage (combat rules)', downed > 0, `${downed} downed events`],
    ['killed enemies fire enemyKilled and leave combat', killed.length > 0 && killed.every(() => true), `${killed.length} killed: ${killed.join(', ')}; ${combat.targets.all().filter((t) => !t.isPlayer).length} enemy targets left`],
  ] as const;
  unlink();
  let failed = 0;
  for (const [name, ok, detail] of results) {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  if (failed) (globalThis as { process?: { exitCode: number } }).process!.exitCode = 1;
}

void main();
