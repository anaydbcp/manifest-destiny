/**
 * Headless check that boss parts work through real on-foot combat (offline host, real Rapier world):
 * player shots raycast into part colliders, the weak spot's collider follows the beast, and 2 players
 * beat the Beastlord and the Kolm twins with combat.fire.
 *   npx vite build --ssr src/enemies/bosses/test/combat.ts --outDir node_modules/.cache/bosses-combat --emptyOutDir && node node_modules/.cache/bosses-combat/combat.js
 */
import * as THREE from 'three';
import { HealthComponent } from '../../../core/Health';
import { bus } from '../../../core/EventBus';
import { initPhysics, createWorld, addGround, RAPIER } from '../../../player/physics';
import { CombatSystem } from '../../../combat/CombatSystem';
import { EnemyManager } from '../../EnemyManager';
import { linkEnemiesToCombat } from '../../integrations';
import type { Enemy } from '../../Enemy';
import '../defs';
import { BossDirector } from '../BossDirector';
import type { BossFight } from '../BossFight';
import { BeastlordFight } from '../BeastlordFight';
import { KolmTwinsFight } from '../KolmTwinsFight';

async function fight(make: () => BossFight, pick: (f: BossFight, playerId: string) => Enemy | undefined, seconds: number) {
  const world = createWorld();
  addGround(world);
  const combat = new CombatSystem(world);
  const mgr = new EnemyManager({ loadModels: false, seed: 9 });
  const unlink = linkEnemiesToCombat(mgr, combat);
  const d = new BossDirector(mgr);
  const unlinkB = d.linkCombat(combat);
  const players = ['pl:a', 'pl:b'].map((id, i) => {
    const pos = new THREE.Vector3(i * 10 - 5, 0, 6);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, 0.9, pos.z));
    const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.4), body);
    const health = new HealthComponent(id, 100000);
    combat.targets.add({ id, name: id, team: 'crew', isPlayer: true, health, colliders: [collider.handle], position: () => pos });
    return { id, pos };
  });
  const f = d.add(make());
  const hits = new Map<string, number>();
  const off = bus.on('combat:hit', (h) => { if (h.damage > 0) hits.set(h.target, (hits.get(h.target) ?? 0) + 1); });
  const dt = 1 / 60;
  const aim = new THREE.Vector3();
  let wonAt = -1;
  for (let i = 0; i < seconds * 60 && wonAt < 0; i++) {
    if (i % 12 === 0 && f.status === 'active') {
      for (const p of players) {
        const e = pick(f, p.id);
        if (!e || e.isDead) continue;
        const origin = p.pos.clone().setY(1.6);
        aim.set(e.position.x, e.position.y + e.tuning.height * 0.5, e.position.z).sub(origin).normalize();
        await combat.fire({ shooter: p.id, weapon: 'Survey Rifle', mode: 'hitscan', origin: [origin.x, origin.y, origin.z], dirs: [[aim.x, aim.y, aim.z]], damage: 30, range: 90, element: 'none', projectileSpeed: 60 });
      }
    }
    mgr.update(dt);
    combat.update(dt);
    world.step();
    if (f.status === 'won') wonAt = i * dt;
  }
  off();
  unlinkB();
  unlink();
  combat.dispose();
  return { f, hits, wonAt };
}

async function main(): Promise<void> {
  await initPhysics();
  const out: Array<[string, boolean, string]> = [];

  let weakId = '';
  const beast = await fight(
    () => new BeastlordFight('beast', new THREE.Vector3(0, 0, -6), 24),
    (f, id) => {
      const body = f.parts.get('body');
      weakId = f.parts.get('weak')?.id ?? weakId;
      return body?.target?.id === id ? body : f.parts.get('weak');
    },
    240,
  );
  out.push(['beastlord: shots land on the raised weak spot collider', (beast.hits.get(weakId) ?? 0) > 5, `${beast.hits.get(weakId) ?? 0} weak-spot hits`]);
  out.push(['beastlord: 2 players beat it through combat', beast.wonAt > 0, `won at ${beast.wonAt.toFixed(1)} s`]);

  const twins = await fight(
    () => new KolmTwinsFight('twins', new THREE.Vector3(0, 0, -6), 24),
    (f) => {
      const a = f.parts.get('dur')!;
      const b = f.parts.get('ves')!;
      const bars = f.partBars();
      if (bars[0].downed) return b;
      if (bars[1].downed) return a;
      return a.health.hp / a.health.maxHp >= b.health.hp / b.health.maxHp ? a : b;
    },
    240,
  );
  out.push(['twins: 2 players beat them through combat', twins.wonAt > 0, `won at ${twins.wonAt.toFixed(1)} s`]);

  let failed = 0;
  for (const [name, ok, detail] of out) {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
  }
  console.log(`\n${out.length - failed}/${out.length} passed`);
  if (failed) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
}

void main();
