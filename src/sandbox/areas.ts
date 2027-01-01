import * as THREE from 'three';
import { addToonLighting, makeSkyPlaceholder, mulberry32, toonMaterial } from '../core';
import { defs } from '../data';
import { enemies } from '../enemies';
import { Planet } from '../planets';
import { generateDungeon, Dungeon } from '../dungeons';
import { Colony, ColonyView, PIECES, type PieceKind } from '../building';
import { NpcWorld, type NpcPlayer } from '../npcs';
import type { NativePeople } from '../factions';
import { buildShipModel, buildStarfield } from '../ship/model';
import { ACTORS, SpaceActor, type ActorType } from '../space/actors';
import { buildGunModel } from '../loot/GunModel';
import { PlayerRig, characterName, defaultRigConfig, addGround, type PlayerController, type PlayerState, type PlayerAnim, type RAPIER } from '../player';
import type { Catalog } from './catalog';
import { makeHeightPole, makeLabel } from './labels';

export type AreaId = 'gallery' | 'thessa' | 'obrun' | 'kessrel' | 'dungeon' | 'colony' | 'space' | 'bosses';

export const AREA_LIST: Array<{ id: AreaId; label: string }> = [
  { id: 'gallery', label: 'Gallery (every model, scale check)' },
  { id: 'thessa', label: 'Thessa (jungle)' },
  { id: 'obrun', label: 'Obrun (caves)' },
  { id: 'kessrel', label: 'Kessrel (volcanic)' },
  { id: 'dungeon', label: 'Dungeon' },
  { id: 'colony', label: 'Colony' },
  { id: 'space', label: 'Ship in space' },
  { id: 'bosses', label: 'Boss arena' },
];

/** A named camera spot for the teleport menu and for headless screenshots. */
export interface Spot {
  id: string;
  label: string;
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

export interface AreaEnv {
  scene: THREE.Scene;
  world: RAPIER.World;
  seed: number;
  catalog: Catalog;
}

export interface Area {
  id: AreaId;
  /** Planet id for the ambient profile (weather list, palette). */
  planet: string;
  /** False: space, fly camera only. */
  walkable: boolean;
  spawn: THREE.Vector3;
  spots: Spot[];
  sun: THREE.DirectionalLight | null;
  heightAt(x: number, z: number): number;
  bindPlayer?(p: PlayerController): void;
  update?(dt: number, player: THREE.Vector3): void;
  frame?(dt: number, player: THREE.Vector3): void;
  dispose(): void;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const spot = (id: string, label: string, pos: THREE.Vector3, look: THREE.Vector3): Spot => ({ id, label, pos, look });

function findSun(scene: THREE.Scene): THREE.DirectionalLight | null {
  let sun: THREE.DirectionalLight | null = null;
  scene.traverse((o) => {
    if (!sun && (o as THREE.DirectionalLight).isDirectionalLight) sun = o as THREE.DirectionalLight;
  });
  return sun;
}

export async function buildArea(id: AreaId, env: AreaEnv): Promise<Area> {
  switch (id) {
    case 'thessa':
    case 'obrun':
    case 'kessrel':
      return planetArea(id, env);
    case 'dungeon':
      return dungeonArea(env);
    case 'colony':
      return colonyArea(env);
    case 'space':
      return spaceArea(env);
    case 'bosses':
      return bossArea(env);
    case 'gallery':
    default:
      return galleryArea(env);
  }
}

// ---------------------------------------------------------------- planets

function planetArea(id: 'thessa' | 'obrun' | 'kessrel', env: AreaEnv): Area {
  const planetId = `planet.${id}`;
  const planet = new Planet(planetId, env.seed, env.world, env.scene);
  enemies.nav.ground = [planet.built.terrain];
  enemies.nav.obstacles = [];
  const people = (defs.tryGet('planet', planetId)?.nativeFaction ?? 'veyari') as NativePeople;
  const npcs = new NpcWorld(env.scene, { ground: (x, z) => planet.heightAt(x, z) });
  const villages = planet.slots('village');
  villages.forEach((v, i) => {
    try {
      npcs.addVillage({ id: `sandbox.${id}.${v.id}`, people, name: v.tag ?? `Village ${i + 1}`, origin: [v.x, v.z], seed: env.seed + i, authorityTrader: i === 0 });
    } catch (err) {
      console.warn('[sandbox] village failed', err);
    }
  });
  const hub = planet.spawnPoint();
  const up = (x: number, z: number, h: number) => V(x, planet.heightAt(x, z) + h, z);
  const spots: Spot[] = [
    spot('hub', 'Landing hub', up(hub.x + 10, hub.z + 14, 6), up(hub.x, hub.z, 1)),
    spot('overview', 'Overview from above', up(hub.x + 60, hub.z + 60, 70), up(hub.x, hub.z, 0)),
  ];
  const addSlot = (kind: Parameters<Planet['slots']>[0], label: string) => {
    const s = planet.slots(kind)[0];
    if (s) spots.push(spot(kind!, label, up(s.x + 14, s.z + 14, 8), up(s.x, s.z, 1)));
  };
  addSlot('village', 'Native village');
  addSlot('dungeon', 'Dungeon entrance');
  addSlot('bossArena', 'Boss arena site');
  addSlot('poi', 'Point of interest');
  addSlot('puzzle', 'Puzzle site');
  addSlot('beacon', 'Beacon');
  const players = (p: THREE.Vector3): NpcPlayer[] => [{ id: 'local', x: p.x, y: p.y, z: p.z }];
  return {
    id,
    planet: planetId,
    walkable: true,
    spawn: hub.clone().add(V(0, 0.5, 0)),
    spots,
    sun: planet.built.sun,
    heightAt: (x, z) => planet.heightAt(x, z),
    bindPlayer: (p) => {
      planet.actors = [{ id: 'local', health: p.health, position: () => p.position, teleport: (t) => p.teleport(t) }];
    },
    update: (dt, p) => {
      planet.update(dt);
      npcs.update(dt, players(p));
    },
    frame: (dt, p) => npcs.frame(dt, 'local', players(p)),
    dispose: () => {
      npcs.dispose();
      planet.dispose();
      enemies.nav.ground = [];
    },
  };
}

// ---------------------------------------------------------------- dungeon

function dungeonArea(env: AreaEnv): Area {
  const def = generateDungeon('dungeon:sandbox', env.seed, {});
  const d = new Dungeon(def, env.world, env.scene);
  enemies.nav.ground = [];
  enemies.nav.obstacles = [];
  const spots: Spot[] = [spot('entrance', 'Entrance', V(0, 2.2, 6), V(0, 1.2, -6))];
  for (const r of def.rooms) spots.push(spot(r.id, `${r.type} room`, V(r.x + r.size * 0.35, 3.2, r.z + r.size * 0.35), V(r.x, 0.8, r.z)));
  return {
    id: 'dungeon',
    planet: 'planet.obrun',
    walkable: true,
    spawn: V(0, 1.5, 4),
    spots,
    sun: findSun(env.scene),
    heightAt: () => 0,
    bindPlayer: (p) => {
      d.actors = [{ id: 'local', health: p.health, position: () => p.position, teleport: (t) => p.teleport(t), crouching: () => p.state.crouching }];
    },
    update: (dt) => d.update(dt),
    dispose: () => d.dispose(),
  };
}

// ---------------------------------------------------------------- colony

/** One of every piece on a tidy grid, with walls and turrets on the edge. */
export function sampleColony(id: string): Colony {
  const c = new Colony(id, 'planet.thessa', 'Sandbox Colony');
  c.deposit({ 'mat.alloy': 999, 'mat.fiber': 999, 'mat.crystal': 999 });
  const place = (k: PieceKind, x: number, z: number, rot = 0) => {
    if (c.canPlace(k, [x, z], rot) === null) c.place(k, [x, z], rot);
  };
  place('habitat', 3, 3);
  place('habitat', 3, 6);
  place('greenhouse', 10, 3);
  place('refinery', 10, 7);
  place('shipyard', 3, 10);
  place('generator', 6, 3);
  place('generator', 6, 5);
  place('workbench', 11, 10);
  place('beacon', 12, 12);
  for (let x = 1; x <= 14; x += 1) place('wall', x, 1);
  place('turret', 1, 2);
  place('turret', 14, 2);
  place('turret', 1, 13);
  place('turret', 14, 13);
  return c;
}

function colonyArea(env: AreaEnv): Area {
  env.scene.add(makeSkyPlaceholder('#1c3a66', '#c9a070'));
  env.scene.fog = new THREE.Fog('#8a8aa0', 80, 360);
  const sun = addToonLighting(env.scene);
  addGround(env.world);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), toonMaterial('#4d6a44'));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.02;
  outer.receiveShadow = true;
  env.scene.add(outer);
  const colony = sampleColony('colony.sandbox');
  const view = new ColonyView(colony);
  env.scene.add(view.root);
  view.sync();
  enemies.nav.ground = [];
  enemies.nav.obstacles = [];
  return {
    id: 'colony',
    planet: 'planet.thessa',
    walkable: true,
    spawn: V(0, 0.5, 30),
    spots: [
      spot('overview', 'Colony overview', V(0, 38, 42), V(0, 0, 0)),
      spot('street', 'Street level', V(-6, 1.7, 14), V(4, 2, -6)),
      spot('turrets', 'Wall and turrets', V(-20, 4, -28), V(-6, 1, -20)),
    ],
    sun,
    heightAt: () => 0,
    dispose: () => view.root.removeFromParent(),
  };
}

// ---------------------------------------------------------------- space

function spaceArea(env: AreaEnv): Area {
  env.scene.background = new THREE.Color('#02030a');
  env.scene.add(buildStarfield());
  const sun = addToonLighting(env.scene, '#ffffff');
  const ship = buildShipModel();
  env.scene.add(ship.root);
  const shipLabel = makeLabel('Crew ship', { size: 0.8 });
  shipLabel.position.set(0, 4, 0);
  env.scene.add(shipLabel);
  const actors: SpaceActor[] = [];
  const types = Object.keys(ACTORS) as ActorType[];
  types.forEach((t, i) => {
    const a = new SpaceActor(`sandbox.${t}`, t, env.scene);
    const ang = (i / types.length) * Math.PI * 2;
    a.object.position.set(Math.cos(ang) * 70, (i % 3) * 8 - 8, Math.sin(ang) * 70 - 20);
    actors.push(a);
    const l = makeLabel(ACTORS[t].name, { size: 1.4 });
    l.position.copy(a.object.position).add(V(0, ACTORS[t].size * 0.6 + 2, 0));
    env.scene.add(l);
  });
  return {
    id: 'space',
    planet: 'planet.thessa',
    walkable: false,
    spawn: V(0, 3, 14),
    spots: [
      spot('ship', 'Crew ship close-up', V(7, 3, 11), V(0, 0, 0)),
      spot('fleet', 'Every space actor', V(0, 60, 130), V(0, 0, -20)),
      spot('chase', 'Chase camera view', V(0, 4, 18), V(0, 1, -20)),
    ],
    sun,
    heightAt: () => -1e9,
    frame: (dt) => {
      ship.root.rotation.z = Math.sin(performance.now() / 1400) * 0.06;
      for (const a of actors) a.frame(dt, false, ship.root.position);
    },
    dispose: () => actors.forEach((a) => a.dispose()),
  };
}

// ---------------------------------------------------------------- bosses

function bossArea(env: AreaEnv): Area {
  env.scene.add(makeSkyPlaceholder('#1a1436', '#c07a52'));
  env.scene.fog = new THREE.Fog('#5d4a6a', 70, 280);
  const sun = addToonLighting(env.scene);
  addGround(env.world);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), toonMaterial('#6b5a48'));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  env.scene.add(ground);
  const ring = new THREE.Mesh(new THREE.RingGeometry(27.6, 28, 64), new THREE.MeshBasicMaterial({ color: '#ffcf5a', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  env.scene.add(ring);
  const rng = mulberry32(env.seed);
  const pillars = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = 5 + rng() * 4;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, h, 7), toonMaterial('#7a6a5a'));
    p.position.set(Math.cos(a) * 32, h / 2, Math.sin(a) * 32);
    p.castShadow = p.receiveShadow = true;
    pillars.add(p);
  }
  env.scene.add(pillars);
  enemies.nav.obstacles = [pillars];
  enemies.nav.ground = [];
  const bosses = env.catalog.bosses;
  bosses.forEach((b, i) => {
    const x = (i - (bosses.length - 1) / 2) * 11;
    spawnStatue(b.id, V(x, 0, -6), b.name ?? b.id);
  });
  function spawnStatue(defId: string, at: THREE.Vector3, name: string): void {
    try {
      const e = enemies.spawn(defId, at, { patrolRadius: 0, noScaling: true });
      e.yaw = 0;
      const l = makeLabel(name, { size: 0.6 });
      l.position.copy(at).add(V(0, 0.4, 3));
      env.scene.add(l);
    } catch (err) {
      console.warn('[sandbox] boss spawn failed', defId, err);
    }
  }
  return {
    id: 'bosses',
    planet: 'planet.kessrel',
    walkable: true,
    spawn: V(0, 0.5, 20),
    spots: [
      spot('lineup', 'Every boss side by side', V(0, 8, 26), V(0, 4, -6)),
      spot('arena', 'Arena from above', V(0, 45, 45), V(0, 0, 0)),
    ],
    sun,
    heightAt: () => 0,
    dispose: () => undefined,
  };
}

// ---------------------------------------------------------------- gallery

export function fakeState(id: string, pos: [number, number, number], yaw: number, anim: PlayerAnim): PlayerState {
  return { id, pos, vel: [0, 0, 0], yaw, pitch: 0, stamina: 100, fuel: 100, grounded: true, crouching: false, aiming: false, dodgeT: 0, dodgeDir: [0, 0], climbT: 0, downed: false, anim, hp: 100, maxHp: 100 };
}

/** Flat showroom: every character, enemy, goon, boss, gun, colony piece and ship in rows, next to a 1 m height pole. */
function galleryArea(env: AreaEnv): Area {
  const { scene, catalog } = env;
  scene.add(makeSkyPlaceholder('#24345a', '#b59a80'));
  scene.fog = new THREE.Fog('#8a8aa0', 120, 420);
  const sun = addToonLighting(scene);
  addGround(env.world, 300);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), toonMaterial('#5d6670'));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(600, 600, '#7d8692', '#6a737e');
  grid.position.y = 0.01;
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.35;
  scene.add(grid);
  enemies.nav.ground = [];
  enemies.nav.obstacles = [];

  const spots: Spot[] = [];
  const rows: Array<{ id: string; title: string; z: number; items: number; gap: number; height: number }> = [];
  const row = (id: string, title: string, z: number, items: number, gap: number, height: number) => {
    rows.push({ id, title, z, items, gap, height });
    const width = Math.max(1, items - 1) * gap;
    const title3d = makeLabel(title, { size: 1.2, color: '#ffd34f' });
    title3d.position.set(-width / 2 - gap - 3, height + 1.5, z);
    scene.add(title3d);
    const pole = makeHeightPole(Math.max(3, Math.ceil(height)));
    pole.position.set(-width / 2 - gap, 0, z);
    scene.add(pole);
    const dist = Math.max(8, height * 2.2 + width * 0.35);
    spots.push(spot(id, title, V(0, height * 0.7 + 1.5, z + dist), V(0, height * 0.45, z)));
    return (i: number) => (i - (items - 1) / 2) * gap;
  };

  // Characters, as the player rig shows them.
  const rigs: Array<{ rig: PlayerRig; state: PlayerState }> = [];
  const anims: PlayerAnim[] = ['idle', 'walk', 'run', 'aim', 'crouch'];
  const cx = row('characters', 'Player characters', 0, catalog.characters.length, 2.4, 2.2);
  catalog.characters.forEach((c, i) => {
    const rig = new PlayerRig();
    scene.add(rig.root);
    void rig.load(defaultRigConfig(c));
    rigs.push({ rig, state: fakeState(`gallery.${i}`, [cx(i), 0.9, 0], 0, anims[i % anims.length]!) });
    const l = makeLabel(characterName(c), { size: 0.3 });
    l.position.set(cx(i), 2.3, 0);
    scene.add(l);
  });

  const enemyRow = (id: string, title: string, z: number, list: Catalog['enemies'], gap: number, height: number) => {
    const x = row(id, title, z, list.length, gap, height);
    list.forEach((d, i) => {
      try {
        const e = enemies.spawn(d.id, V(x(i), 0, z), { patrolRadius: 0, noScaling: true });
        e.yaw = 0;
      } catch (err) {
        console.warn('[sandbox] spawn failed', d.id, err);
      }
      const l = makeLabel(d.name ?? d.id, { size: 0.3 });
      l.position.set(x(i), -0.0 + 0.35, z + 1.6);
      scene.add(l);
    });
  };
  enemyRow('enemies', 'Enemies and wildlife', -14, catalog.enemies, 4, 3);
  enemyRow('goons', 'Goons', -28, catalog.goons, 4, 4);
  enemyRow('bosses', 'Bosses', -46, catalog.bosses, 10, 8);

  // Guns on waist-high stands.
  const gx = row('guns', 'Guns', 14, catalog.guns.length, 1.6, 1.6);
  catalog.guns.forEach((g, i) => {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 0.5), toonMaterial('#3a4150'));
    stand.position.set(gx(i), 0.55, 14);
    stand.castShadow = stand.receiveShadow = true;
    scene.add(stand);
    const m = buildGunModel({ uid: `gallery.${g.id}`, gun: g.id, parts: {} });
    m.position.set(gx(i), 1.25, 14);
    m.rotation.y = Math.PI / 2;
    m.name = `gun:${g.id}`;
    m.userData.sandboxFloat = true;
    scene.add(m);
    const l = makeLabel(g.name, { size: 0.22 });
    l.position.set(gx(i), 1.7, 14);
    scene.add(l);
  });

  // Colony pieces, built through the colony view so they match the colony area.
  const colony = new Colony('colony.gallery', 'planet.thessa', 'Gallery');
  colony.deposit({ 'mat.alloy': 999, 'mat.fiber': 999, 'mat.crystal': 999 });
  const kinds = catalog.pieces.map((p) => p.id).filter((k) => k !== 'core');
  let cell = 0;
  for (const k of kinds) {
    const w = PIECES[k].size[0];
    if (colony.canPlace(k, [cell, 0], 0) === null) colony.place(k, [cell, 0], 0);
    cell += w + 1;
  }
  const view = new ColonyView(colony);
  view.root.position.set(24, 0, 46);
  view.ground.visible = false;
  view.root.children.forEach((c) => { if ((c as THREE.GridHelper).isLine) c.visible = false; });
  scene.add(view.root);
  view.sync();
  row('buildings', 'Colony buildings', 24, 1, 1, 6);
  spots[spots.length - 1] = spot('buildings', 'Colony buildings', V(0, 14, 52), V(0, 2, 24));

  // Ships.
  const sx = row('ships', 'Ships', 80, catalog.ships.length + 1, 30, 14);
  const ship = buildShipModel();
  ship.root.position.set(sx(0), 4, 80);
  ship.root.name = 'ship:crew';
  ship.root.userData.sandboxFloat = true;
  scene.add(ship.root);
  const ships: SpaceActor[] = [];
  catalog.ships.forEach((s, i) => {
    const a = new SpaceActor(`gallery.${s.id}`, s.id, scene);
    a.object.position.set(sx(i + 1), ACTORS[s.id].size / 2 + 1, 80);
    a.object.name = `ship:${s.id}`;
    a.object.userData.sandboxFloat = true;
    ships.push(a);
  });
  [{ name: 'Crew ship' }, ...catalog.ships].forEach((s, i) => {
    const l = makeLabel(s.name, { size: 1 });
    l.position.set(sx(i), 1, 80 + 14);
    scene.add(l);
  });

  spots.unshift(spot('overview', 'Whole gallery', V(0, 60, 110), V(0, 0, 10)));
  return {
    id: 'gallery',
    planet: 'planet.thessa',
    walkable: true,
    spawn: V(0, 0.5, 8),
    spots,
    sun,
    heightAt: () => 0,
    frame: (dt) => {
      for (const r of rigs) r.rig.sync(r.state, 1.8, dt);
    },
    dispose: () => {
      rigs.forEach((r) => r.rig.dispose());
      ships.forEach((a) => a.dispose());
    },
  };
}
