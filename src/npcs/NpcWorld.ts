import * as THREE from 'three';
import { bus, toonMaterial } from '../core';
import { net, type Json, type NetEntity } from '../net';
import { reputation, type FactionId } from '../factions';
import { registerSaveable } from '../save';
import { Npc, type NpcState } from './Npc';
import { Village, hash } from './Village';
import { greeting, rumor, type CrewHistory, type DialogueOption } from './dialogue';
import { DialogueBox } from './DialogueBox';
import type { NpcPeople, QuestType, VillageDef } from './types';
import { npcGround, setNpcGround, type GroundFn } from './ground';

/** A player as npcs/ sees them. Ids: peer id, or 'local' offline (same as puzzles/). */
export interface NpcPlayer {
  id: string;
  x: number;
  y: number;
  z: number;
}
export function npcPlayerId(peerId: string | null | undefined): string {
  return peerId || 'local';
}

export interface QuestRt {
  [k: string]: Json;
  id: string;
  type: QuestType;
  village: string;
  giver: string;
  title: string;
  /** Escort / rescue: the NPC being escorted. */
  npc: string;
  /** Destination (escort, rescue) or object (repair, findItem). */
  x: number;
  z: number;
  progress: number;
  need: number;
  timer: number;
  carrier: string;
  freed: boolean;
}

interface WorldState {
  [k: string]: Json;
  hour: number;
  quests: QuestRt[];
  history: CrewHistory & { [k: string]: Json };
  credits: { [player: string]: number };
  burned: string[];
  seq: number;
}

const QUEST_ORDER: QuestType[] = ['escort', 'findItem', 'repair', 'rescue', 'defend'];
const TITLES: Record<QuestType, string> = {
  escort: 'Escort {n} to the outpost',
  rescue: 'Rescue the captive and bring them home',
  repair: 'Repair the water pump',
  findItem: 'Find the lost carving',
  defend: 'Defend the village for 60 s',
};
const PRICES: Record<string, number> = {
  'res.fuel': 20, 'res.hull-plate': 35, 'res.engine-part': 60, 'upg.stamina-module': 90, 'upg.jetpack-tank': 90, 'upg.shield-cell': 150, 'upg.health-core': 150,
  'mat.fiber': 10, 'mat.alloy': 12, 'mat.crystal': 40,
};
const NATIVE_STOCK: Record<string, string[]> = { veyari: ['mat.fiber', 'res.fuel'], kolm: ['mat.alloy', 'res.fuel'], aurek: ['mat.crystal', 'res.fuel'] };
const START_CREDITS = 300;
const TALK_RANGE = 2.6;
const OBJ_RANGE = 2.5;

/** Optional: loot/ can take over money. By default credits live in the world state. */
export interface NpcWallet {
  balance(playerId: string): number;
  spend(playerId: string, amount: number): boolean;
}

/**
 * Villages, villagers, help quests, dialogue and traders for one playing scene. Build it on every
 * machine; the host simulates. Feed players every step (`update`) and frame (`frame`), and call
 * `interact(me)` when the local player presses E. Number keys pick dialogue options.
 */
export class NpcWorld implements NetEntity<WorldState> {
  readonly id = 'npcs:world';
  readonly kind = 'npcs:world';
  readonly villages = new Map<string, Village>();
  players: NpcPlayer[] = [];
  wallet: NpcWallet | null = null;
  private s: WorldState = { hour: 9, quests: [], history: { questsDone: 0, burned: [], nativesKilled: 0, defended: 0 }, credits: {}, burned: [], seq: 0 };
  private markers = new Map<string, THREE.Object3D>();
  private box = new DialogueBox();
  private talkingTo: string | null = null;
  private offs: Array<() => void> = [];
  private localId = 'local';

  /**
   * `ground` gives the terrain height so villages and villagers stand on it (default flat y = 0).
   * Set it before `addVillage`.
   */
  constructor(private root: THREE.Object3D, opts: { ground?: GroundFn } = {}) {
    setNpcGround(opts.ground ?? null);
    net.entities.define<NpcState>('npc', (init) => new Npc(init, this.root));
    if (!net.entities.get(this.id)) net.entities.register(this);
    this.offs.push(
      reputation.attach(),
      registerSaveable('npcs', () => this.getState(), (st) => this.setState(st as WorldState)),
      net.handle('npcs:quest', (args, from) => this.hostOfferQuest(String((args as { npc?: string })?.npc ?? ''), npcPlayerId(from))),
      net.handle('npcs:act', (args, from) => this.hostQuestAct(String((args as { quest?: string })?.quest ?? ''), npcPlayerId(from))),
      net.handle('npcs:buy', (args, from) => this.hostBuy(args as { npc?: string; item?: string }, npcPlayerId(from))),
      net.onEvent('npcs:questEvent', (p) => {
        const e = p as unknown as { kind: 'done' | 'failed' | 'started'; q: QuestRt; people: NpcPeople; reason?: string };
        if (e.kind === 'done') bus.emit('npcs:questDone', { id: e.q.id, type: e.q.type, village: e.q.village, people: e.people });
        else if (e.kind === 'failed') bus.emit('npcs:questFailed', { id: e.q.id, type: e.q.type, village: e.q.village, reason: e.reason ?? '' });
        else bus.emit('npcs:questStarted', { id: e.q.id, type: e.q.type, village: e.q.village, title: e.q.title });
      }),
      bus.on('combat:hit', (h) => {
        if (!net.isAuthority) return;
        if (h.target.startsWith('npc:')) this.damageNpc(h.target, h.damage, h.shooter);
        for (const v of this.villages.values()) if (v.dist({ x: h.point[0], z: h.point[2] }) < 35) this.raiseAlarm(v, { x: h.point[0], z: h.point[2] }, 15, false);
      }),
      bus.on('goons:waveStarted', () => {
        if (!net.isAuthority) return;
        for (const v of this.villages.values()) {
          if (v.burned || !this.players.some((p) => v.dist(p) < 60)) continue;
          this.raiseAlarm(v, null, 45, true);
          const guards = this.villagers(v.def.id).filter((n) => n.s.role === 'guard' && n.alive).length;
          if (guards) bus.emit('npcs:alliesJoin', { village: v.def.id, people: v.def.people, count: guards, at: [v.center.x, npcGround(v.center.x, v.center.z), v.center.z] });
        }
      }),
      bus.on('goons:attackEnded', (e) => {
        if (!net.isAuthority) return;
        for (const v of this.villages.values()) {
          if (!v.alarmByGoons) continue;
          v.alarm = 0;
          v.alarmByGoons = false;
          if (e.cleared) {
            reputation.change(v.def.people, 6, 'defendedVillage');
            this.s.history.defended++;
          }
        }
      }),
      bus.on('enemies:enemyKilled', (e) => {
        if (net.isAuthority && ['veyari', 'kolm', 'aurek'].includes(e.faction)) this.s.history.nativesKilled++;
      }),
    );
    window.addEventListener('keydown', this.onKey);
  }

  // ---- setup ---------------------------------------------------------------------------

  addVillage(def: VillageDef): Village {
    const v = new Village(def, this.root);
    this.villages.set(def.id, v);
    v.setBurned(this.s.burned.includes(def.id));
    if (net.isAuthority) {
      v.roster().forEach((st, i) => {
        const id = `npc:${def.id}:${i}`;
        if (!net.entities.get(id)) net.entities.spawn<NpcState>('npc', { id, state: st });
      });
    }
    return v;
  }

  npcs(): Npc[] {
    return net.entities.all().filter((e): e is Npc => e instanceof Npc);
  }
  villagers(village: string): Npc[] {
    return this.npcs().filter((n) => n.s.village === village);
  }
  get hour(): number {
    return this.s.hour;
  }
  /** Host: set the time of day (W11 weather can drive this). */
  setHour(h: number): void {
    if (net.isAuthority) this.s.hour = ((h % 24) + 24) % 24;
  }
  get quests(): readonly QuestRt[] {
    return this.s.quests;
  }
  get history(): CrewHistory {
    return this.s.history;
  }
  credits(playerId: string): number {
    return this.wallet ? this.wallet.balance(playerId) : this.s.credits[playerId] ?? START_CREDITS;
  }

  // ---- host simulation -----------------------------------------------------------------

  update(dt: number, players: NpcPlayer[]): void {
    this.players = players;
    if (!net.isAuthority) return;
    this.s.hour = Math.round(((this.s.hour + dt / 30) % 24) * 1000) / 1000;
    const nearest = (p: { x: number; z: number }) => {
      let best: NpcPlayer | null = null;
      let d = Infinity;
      for (const pl of players) {
        const k = Math.hypot(pl.x - p.x, pl.z - p.z);
        if (k < d) (d = k), (best = pl);
      }
      return best ? { x: best.x, z: best.z } : null;
    };
    for (const v of this.villages.values()) {
      if (v.alarm > 0) {
        v.alarm = Math.max(0, v.alarm - dt);
        if (v.alarm === 0 && !v.alarmByGoons) {
          if (v.fledInAlarm > 0 && v.diedInAlarm === 0) reputation.change(v.def.people, 5, 'sparedFleeing');
          v.threat = null;
        }
        if (v.alarm === 0) v.alarmByGoons = false;
      }
      for (const n of this.villagers(v.def.id)) v.routine(n, this.s.hour, dt, nearest);
    }
    for (const q of [...this.s.quests]) this.questStep(q, dt, players);
    for (const n of this.npcs()) n.step(dt);
  }

  private raiseAlarm(v: Village, threat: { x: number; z: number } | null, seconds: number, goons: boolean): void {
    if (v.alarm <= 0) {
      v.diedInAlarm = 0;
      v.fledInAlarm = 0;
    }
    v.alarm = Math.max(v.alarm, seconds);
    v.alarmByGoons = v.alarmByGoons || goons;
    if (threat) v.threat = threat;
    for (const n of this.villagers(v.def.id)) n.think = 0;
  }

  /** Host: hurt a villager (combat/ hits on `npc:*` targets land here). */
  damageNpc(id: string, amount: number, _by: string): void {
    const n = net.entities.get(id);
    if (!(n instanceof Npc) || !n.alive || !net.isAuthority) return;
    n.s.hp = Math.max(0, Math.round(n.s.hp - amount));
    const v = this.villages.get(n.s.village);
    if (v) this.raiseAlarm(v, { x: n.s.x, z: n.s.z }, 15, false);
    if (n.alive) return;
    n.s.act = 'dead';
    n.target = null;
    if (v) v.diedInAlarm++;
    this.s.history.nativesKilled++;
    reputation.change(n.s.people as FactionId, n.s.people === 'authority' ? -15 : -3, 'killedNative');
    for (const q of this.s.quests) if (q.npc === id || q.giver === id) this.endQuest(q, false, `${n.s.name} died`);
  }

  /** Host: the crew burned a village. Villagers flee for good and standing drops hard. */
  burnVillage(id: string): void {
    const v = this.villages.get(id);
    if (!v || v.burned || !net.isAuthority) return;
    v.setBurned(true);
    this.s.burned.push(id);
    this.s.history.burned.push(id);
    reputation.change(v.def.people, -30, 'burnedVillage');
    bus.emit('npcs:villageBurned', { village: id, people: v.def.people });
    for (const q of this.s.quests) if (q.village === id) this.endQuest(q, false, 'village burned');
  }

  // ---- quests --------------------------------------------------------------------------

  private hostOfferQuest(npcId: string, playerId: string): Json {
    const giver = net.entities.get(npcId);
    if (!(giver instanceof Npc) || !giver.alive) return { ok: false, text: '' };
    const v = this.villages.get(giver.s.village);
    if (!v || v.burned || reputation.isHostile(v.def.people)) return { ok: false, text: 'We want nothing from you.' };
    const me = this.players.find((p) => p.id === playerId);
    if (!me || Math.hypot(me.x - giver.s.x, me.z - giver.s.z) > TALK_RANGE + 1) return { ok: false, text: '' };
    const active = this.s.quests.find((q) => q.village === v.def.id);
    if (active) return { ok: false, text: `Finish the first task: ${active.title}.` };
    const type = QUEST_ORDER[this.s.seq % QUEST_ORDER.length]!;
    this.s.seq++;
    const rng = (k: number) => ((hash(`${v.def.id}:${this.s.seq}:${k}`) % 1000) / 1000);
    const a = rng(1) * Math.PI * 2;
    const far = { x: v.center.x + Math.cos(a) * 45, z: v.center.z + Math.sin(a) * 45 };
    const q: QuestRt = { id: `quest:${v.def.id}:${this.s.seq}`, type, village: v.def.id, giver: npcId, title: TITLES[type], npc: '', x: far.x, z: far.z, progress: 0, need: 1, timer: 0, carrier: '', freed: false };
    if (type === 'escort') {
      const who = this.villagers(v.def.id).find((n) => n.alive && n.s.role === 'farmer') ?? giver;
      q.npc = who.id;
      who.s.act = 'wait';
      who.target = null;
      q.title = TITLES.escort.replace('{n}', who.s.name);
    } else if (type === 'rescue') {
      const id = `npc:${v.def.id}:captive${this.s.seq}`;
      net.entities.spawn<NpcState>('npc', { id, state: { x: far.x, z: far.z, yaw: 0, hp: 60, act: 'wait', mv: 0, name: 'Captive', role: 'captive', people: v.def.people, village: v.def.id } });
      q.npc = id;
    } else if (type === 'repair') {
      q.x = v.center.x + Math.cos(a) * 16;
      q.z = v.center.z + Math.sin(a) * 16;
      q.need = 6;
    } else if (type === 'defend') {
      q.timer = 60;
      q.x = v.center.x;
      q.z = v.center.z;
    } else {
      q.x = v.center.x + Math.cos(a) * 32;
      q.z = v.center.z + Math.sin(a) * 32;
    }
    this.s.quests.push(q);
    net.broadcast('npcs:questEvent', { kind: 'started', q, people: v.def.people } as unknown as Json);
    return { ok: true, text: `${q.title}. ${QUEST_HINT[type]}` };
  }

  private hostQuestAct(questId: string, playerId: string): Json {
    const q = this.s.quests.find((x) => x.id === questId);
    const me = this.players.find((p) => p.id === playerId);
    if (!q || !me) return { ok: false };
    const near = (x: number, z: number, r = OBJ_RANGE + 0.5) => Math.hypot(me.x - x, me.z - z) <= r;
    if (q.type === 'repair' && near(q.x, q.z)) {
      // Two players working together fix it twice as fast.
      const helpers = this.players.filter((p) => Math.hypot(p.x - q.x, p.z - q.z) <= OBJ_RANGE + 0.5).length;
      q.progress = Math.min(q.need, q.progress + (helpers >= 2 ? 2 : 1));
      if (q.progress >= q.need) this.endQuest(q, true);
      return { ok: true };
    }
    if (q.type === 'findItem' && !q.carrier && near(q.x, q.z)) {
      q.carrier = playerId;
      return { ok: true };
    }
    if (q.type === 'rescue' && !q.freed) {
      const c = net.entities.get(q.npc);
      if (c instanceof Npc && near(c.s.x, c.s.z)) {
        q.freed = true;
        const v = this.villages.get(q.village)!;
        q.x = v.center.x;
        q.z = v.center.z;
        c.s.act = 'wait';
        return { ok: true };
      }
    }
    return { ok: false };
  }

  private questStep(q: QuestRt, dt: number, players: NpcPlayer[]): void {
    const v = this.villages.get(q.village);
    if (!v) return;
    if (q.type === 'escort' || (q.type === 'rescue' && q.freed)) {
      const n = net.entities.get(q.npc);
      if (!(n instanceof Npc) || !n.alive) return;
      // Follows the nearest player within 12 m; otherwise waits where it is.
      let lead: NpcPlayer | null = null;
      let d = 12;
      for (const p of players) {
        const k = Math.hypot(p.x - n.s.x, p.z - n.s.z);
        if (k < d) (d = k), (lead = p);
      }
      n.s.act = lead ? 'follow' : 'wait';
      n.run = d > 5;
      n.target = lead && d > 1.6 ? { x: lead.x, z: lead.z } : null;
      // Halfway there, raiders ambush the escort (the second player covers).
      if (q.progress === 0 && Math.hypot(n.s.x - q.x, n.s.z - q.z) < 25) {
        q.progress = 1;
        bus.emit('npcs:raidWave', { village: q.village, at: [n.s.x + 10, npcGround(n.s.x + 10, n.s.z + 10), n.s.z + 10], count: 3 });
      }
      if (Math.hypot(n.s.x - q.x, n.s.z - q.z) < 4) {
        this.endQuest(q, true);
        if (q.type === 'rescue') net.entities.despawn(n.id);
        else (n.s.act = 'rest'), (n.think = 0);
      }
    } else if (q.type === 'findItem' && q.carrier) {
      const c = players.find((p) => p.id === q.carrier);
      const giver = net.entities.get(q.giver);
      if (!c) q.carrier = '';
      else if (giver instanceof Npc && Math.hypot(c.x - giver.s.x, c.z - giver.s.z) < 3.5) this.endQuest(q, true);
    } else if (q.type === 'defend') {
      q.timer = Math.max(0, Math.round((q.timer - dt) * 1000) / 1000);
      const before = Math.ceil((q.timer + dt) / 15);
      if (Math.ceil(q.timer / 15) < before && q.timer > 0) bus.emit('npcs:raidWave', { village: q.village, at: [v.center.x + 30, npcGround(v.center.x + 30, v.center.z), v.center.z], count: 4 });
      if (q.timer === 0) {
        const giver = net.entities.get(q.giver);
        this.endQuest(q, giver instanceof Npc && giver.alive, 'the elder fell');
        if (giver instanceof Npc && giver.alive) this.s.history.defended++;
      }
    }
  }

  private endQuest(q: QuestRt, ok: boolean, reason = ''): void {
    this.s.quests = this.s.quests.filter((x) => x.id !== q.id);
    const v = this.villages.get(q.village);
    const people = v?.def.people ?? 'veyari';
    if (ok) {
      this.s.history.questsDone++;
      reputation.change(people, 10, 'quest');
    }
    net.broadcast('npcs:questEvent', { kind: ok ? 'done' : 'failed', q, people, reason } as unknown as Json);
  }

  // ---- trade ---------------------------------------------------------------------------

  /** What a trader sells, with prices for the crew's standing. */
  stock(n: Npc): Array<{ item: string; price: number }> {
    const people = n.s.people as FactionId;
    const items = n.s.people === 'authority' ? reputation.authorityStock() : NATIVE_STOCK[n.s.people] ?? [];
    return items.map((item) => ({ item, price: Math.round((PRICES[item] ?? 25) * reputation.priceMult(people)) }));
  }

  private hostBuy(args: { npc?: string; item?: string } | null, playerId: string): Json {
    const n = net.entities.get(String(args?.npc ?? ''));
    if (!(n instanceof Npc) || n.s.role !== 'trader' || !n.alive || reputation.isHostile(n.s.people as FactionId)) return { ok: false, text: 'No trade.' };
    const offer = this.stock(n).find((s) => s.item === args?.item);
    if (!offer) return { ok: false, text: 'Not for sale.' };
    if (this.wallet) {
      if (!this.wallet.spend(playerId, offer.price)) return { ok: false, text: 'Not enough credits.' };
    } else {
      const have = this.s.credits[playerId] ?? START_CREDITS;
      if (have < offer.price) return { ok: false, text: 'Not enough credits.' };
      this.s.credits = { ...this.s.credits, [playerId]: have - offer.price };
    }
    bus.emit('npcs:purchase', { playerId, itemId: offer.item, price: offer.price, trader: n.id });
    if (n.s.people !== 'authority') reputation.change(n.s.people as FactionId, 1, 'trade');
    return { ok: true, text: `Bought ${offer.item} for ${offer.price}.` };
  }

  // ---- local: rendering, prompts, dialogue ---------------------------------------------

  frame(dt: number, localId: string, players: NpcPlayer[]): void {
    this.localId = localId;
    this.players = players;
    for (const n of this.npcs()) n.frame(dt);
    for (const v of this.villages.values()) v.setBurned(this.s.burned.includes(v.def.id));
    this.renderMarkers();
    if (this.talkingTo) {
      const n = net.entities.get(this.talkingTo);
      const me = players.find((p) => p.id === localId);
      if (!(n instanceof Npc) || !n.alive || !me || Math.hypot(me.x - n.s.x, me.z - n.s.z) > TALK_RANGE + 2) this.closeTalk();
    }
  }

  /** What the local player could press E on, as a prompt label. */
  promptFor(me: NpcPlayer): string | null {
    const obj = this.questObjectNear(me);
    if (obj) return obj.label;
    const n = this.npcNear(me);
    return n ? `Talk to ${n.s.name}` : null;
  }

  async interact(me: NpcPlayer): Promise<void> {
    const obj = this.questObjectNear(me);
    if (obj) {
      await net.hostCall('npcs:act', { quest: obj.quest }).catch(() => null);
      return;
    }
    const n = this.npcNear(me);
    if (!n) return;
    this.talkingTo = n.id;
    this.showGreeting(n);
  }

  private showGreeting(n: Npc): void {
    const v = this.villages.get(n.s.village);
    const canQuest = !!v && !this.s.quests.some((q) => q.village === v.def.id) && n.s.people !== 'authority';
    const line = greeting(n.s.people, n.s.role, reputation.tier(n.s.people as FactionId), this.s.history, hash(n.id) + Math.floor(this.s.hour), canQuest);
    this.say(n, line.text, line.options.map((o) => ({ label: o.text, run: () => this.choose(n, o) })));
  }

  private async choose(n: Npc, o: DialogueOption): Promise<void> {
    if (o.key === 'bye') return this.closeTalk();
    if (o.key === 'rumor') return this.say(n, rumor(hash(n.id) + this.s.seq), [{ label: 'Back', run: () => this.showGreeting(n) }]);
    if (o.key === 'quest') {
      const r = (await net.hostCall('npcs:quest', { npc: n.id }).catch(() => ({ ok: false, text: 'Later.' }))) as { ok: boolean; text: string };
      return this.say(n, r.text || 'Later.', [{ label: 'On it', run: () => this.closeTalk() }]);
    }
    const stock = this.stock(n);
    this.say(
      n,
      `Credits: ${this.credits(this.localId)}. What do you need?`,
      [
        ...stock.slice(0, 7).map((s) => ({
          label: `${s.item} (${s.price})`,
          run: async () => {
            const r = (await net.hostCall('npcs:buy', { npc: n.id, item: s.item }).catch(() => ({ ok: false, text: 'Trade failed.' }))) as { ok: boolean; text: string };
            bus.emit('ui:toast', { text: r.text, kind: r.ok ? 'good' : 'warn' });
            void this.choose(n, o);
          },
        })),
        { label: 'Back', run: () => this.showGreeting(n) },
      ],
    );
  }

  private say(n: Npc, text: string, options: Array<{ label: string; run: () => void | Promise<void> }>): void {
    bus.emit('npcs:subtitle', { speaker: n.s.name, text });
    this.box.show(n.s.name, text, options);
  }

  private closeTalk(): void {
    this.talkingTo = null;
    this.box.hide();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.talkingTo) return;
    const m = /^Digit([1-9])$/.exec(e.code);
    if (m) this.box.pick(Number(m[1]) - 1);
  };

  private npcNear(me: NpcPlayer): Npc | null {
    let best: Npc | null = null;
    let d = TALK_RANGE;
    for (const n of this.npcs()) {
      if (!n.alive || n.s.role === 'captive') continue;
      const k = Math.hypot(me.x - n.s.x, me.z - n.s.z);
      if (k < d) (d = k), (best = n);
    }
    return best;
  }

  private questObjectNear(me: NpcPlayer): { quest: string; label: string } | null {
    for (const q of this.s.quests) {
      if (q.type === 'repair' && Math.hypot(me.x - q.x, me.z - q.z) < OBJ_RANGE) return { quest: q.id, label: `Repair the pump (${q.progress}/${q.need})` };
      if (q.type === 'findItem' && !q.carrier && Math.hypot(me.x - q.x, me.z - q.z) < OBJ_RANGE) return { quest: q.id, label: 'Pick up the carving' };
      if (q.type === 'rescue' && !q.freed) {
        const c = net.entities.get(q.npc);
        if (c instanceof Npc && Math.hypot(me.x - c.s.x, me.z - c.s.z) < OBJ_RANGE) return { quest: q.id, label: 'Free the captive' };
      }
    }
    return null;
  }

  private renderMarkers(): void {
    const live = new Set<string>();
    for (const q of this.s.quests) {
      const show = q.type === 'repair' || (q.type === 'findItem' && !q.carrier) || q.type === 'escort' || (q.type === 'rescue' && q.freed);
      if (!show) continue;
      live.add(q.id);
      let m = this.markers.get(q.id);
      if (!m) {
        m = q.type === 'repair' ? new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 1.2), toonMaterial('#8fa3b8')) : q.type === 'findItem' ? new THREE.Mesh(new THREE.OctahedronGeometry(0.4), toonMaterial('#ffd34f', { emissive: '#aa7700' })) : new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.15, 6, 24), toonMaterial('#8be08b', { emissive: '#2a6a2a' }));
        if (q.type === 'escort' || q.type === 'rescue') m.rotation.x = -Math.PI / 2;
        this.root.add(m);
        this.markers.set(q.id, m);
      }
      m.position.set(q.x, npcGround(q.x, q.z) + (q.type === 'findItem' ? 0.8 : q.type === 'repair' ? 0.8 : 0.1), q.z);
      if (q.type === 'findItem') m.rotation.y += 0.03;
    }
    for (const [id, m] of this.markers) if (!live.has(id)) (m.removeFromParent(), this.markers.delete(id));
  }

  // ---- net + save ----------------------------------------------------------------------

  getState(): WorldState {
    return JSON.parse(JSON.stringify(this.s)) as WorldState;
  }
  setState(state: WorldState): void {
    this.s = { ...this.s, ...state };
  }
  lerp(_a: WorldState, b: WorldState): WorldState {
    return b;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    window.removeEventListener('keydown', this.onKey);
    this.box.hide();
    for (const m of this.markers.values()) m.removeFromParent();
    this.markers.clear();
    for (const n of this.npcs()) net.entities.despawn(n.id);
    net.entities.despawn(this.id);
    for (const v of this.villages.values()) v.group.removeFromParent();
    this.villages.clear();
    setNpcGround(null);
  }
}

const QUEST_HINT: Record<QuestType, string> = {
  escort: 'Stay close so they follow you, and watch for raiders on the way.',
  rescue: 'Raiders took one of ours. Free them and walk them home.',
  repair: 'The pump is broken. Two of you working it goes faster.',
  findItem: 'It was lost out past the huts. Bring it back to me.',
  defend: 'Raiders are coming. Keep me alive for one minute.',
};
