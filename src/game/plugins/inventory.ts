import * as THREE from 'three';
import { Game, bus } from '../../core';
import { LootScreens } from '../../loot';
import { colonies, PIECES, type ColonyView, type PieceKind } from '../../building';
import type { GamePluginContext, GamePluginHandle } from '../plugins';

/** Build menu order (number keys 1-9). */
const KEYS: PieceKind[] = ['habitat', 'generator', 'wall', 'turret', 'refinery', 'greenhouse', 'workbench', 'shipyard', 'beacon'];
/** How close to the colony the build menu opens. */
const BUILD_RANGE = 45;
/** How far ahead of the player the build cursor sits. */
const AHEAD = 6;

const shortMat = (id: string) => id.replace(/^\w+\./, '');

/**
 * On the planet: I opens the inventory, J the gun workbench (B is already board / get out), and H
 * the colony build menu when you're near the colony. In the build menu: 1-9 pick a piece, X
 * rotates, Enter builds at the cursor in front of you, Delete removes the piece under it, 0 puts
 * your backpack materials into colony storage, H or Esc closes. Clients' builds, removals and
 * deposits go to the host, and everyone's view follows the host's colony broadcasts.
 */
export function install(ctx: GamePluginContext): GamePluginHandle {
  const { surface, planetId } = ctx;
  const loot = surface.loot;
  const input = Game.instance.input;
  const screens = new LootScreens(loot, (open) => (open ? input.unlock() : input.lock()));
  const toast = (text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info') => bus.emit('ui:toast', { text, kind });

  // Surface.ts shows the colony with its own ColonyView; the build menu reuses it.
  const view = (): ColonyView | null => (surface as unknown as { colonyView: ColonyView | null }).colonyView ?? null;
  const colony = () => colonies.byPlanet(planetId);

  let building = false;
  let pick: PieceKind = 'habitat';
  let rot = 0;
  const panel = document.createElement('div');
  panel.className = 'md-panel';
  Object.assign(panel.style, { position: 'fixed', left: '20px', top: '50%', transform: 'translateY(-50%)', width: '300px', font: '12px var(--md-font, system-ui)', color: 'var(--md-text, #e6f1ff)', whiteSpace: 'pre-wrap', pointerEvents: 'none', display: 'none', zIndex: '25' });
  (document.getElementById('ui') ?? document.body).appendChild(panel);

  /** The colony cell in front of the local player, in the view's grid. */
  const cursor = (): [number, number] | null => {
    const me = surface.me();
    const v = view();
    if (!me || !v) return null;
    const yaw = me.ctrl.state.yaw;
    const p = me.ctrl.position.clone().add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(AHEAD));
    return v.worldToCell(p.sub(v.root.position));
  };

  const setBuilding = (on: boolean) => {
    if (on) {
      const c = colony();
      const v = view();
      const me = surface.me();
      if (!c || !v) return toast('No colony here yet. Conquer the planet first.', 'warn');
      if (c.state.status !== 'active') return toast('The colony has fallen. Retake it first.', 'bad');
      if (!me || me.ctrl.position.distanceTo(v.root.position) > BUILD_RANGE) return toast('Walk to the colony to build.', 'warn');
    }
    building = on;
    panel.style.display = on ? 'block' : 'none';
    if (!on) view()?.showGhost(null, null);
  };

  const pieceAt = (cell: [number, number]) => {
    const c = colony();
    return c?.state.pieces.find((p) => p.kind !== 'core' && c.footprint(p.kind, p.cell, p.rot).some(([x, z]) => x === cell[0] && z === cell[1]));
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.code === 'KeyI') return screens.toggle('inventory');
    if (e.code === 'KeyJ') return screens.toggle('workbench');
    if (e.code === 'KeyH') return setBuilding(!building);
    if (!building) return;
    if (e.code === 'Escape') return setBuilding(false);
    const n = /^Digit([0-9])$/.exec(e.code);
    if (n) {
      const k = Number(n[1]);
      if (k >= 1 && k <= KEYS.length) pick = KEYS[k - 1]!;
      if (k === 0) deposit();
      return;
    }
    if (e.code === 'KeyX') rot = (rot + 1) % 4;
    const c = colony();
    const cell = cursor();
    if (!c || !cell) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      const why = c.canPlace(pick, cell, rot);
      if (why) return toast(`Can't build: ${why}`, 'bad');
      void colonies.request(c.id, pick, cell, rot).then((ok) => {
        if (ok) view()?.sync();
        else toast(`Couldn't build the ${PIECES[pick].name}.`, 'bad');
      });
    }
    if (e.code === 'Delete' || e.code === 'Backspace') {
      const p = pieceAt(cell);
      if (!p) return toast('Nothing to remove there.', 'info');
      void colonies.removeRequest(c.id, p.id).then((ok) => (ok ? view()?.sync() : toast(`Couldn't remove the ${PIECES[p.kind].name}.`, 'bad')));
    }
  };

  /** Move the local player's backpack materials into colony storage (through the host). */
  const deposit = () => {
    const c = colony();
    if (!c) return;
    void colonies.depositRequest(c.id).then((mats) => {
      const list = Object.entries(mats).filter(([, n]) => n > 0);
      if (!list.length) return toast('Your backpack has no materials.', 'info');
      toast(`Stored ${list.map(([k, v]) => `${v} ${shortMat(k)}`).join(', ')} in the colony.`, 'good');
    }).catch(() => toast('Storing materials failed.', 'bad'));
  };

  // The host answers deposit requests from loot/'s backpacks, then re-sends inventories.
  if (ctx.net.isAuthority) {
    colonies.takeMaterials = (playerId) => {
      const mats = loot.inv.takeMaterials(playerId);
      loot.syncAll();
      return mats;
    };
  }

  addEventListener('keydown', onKey);
  // Surface.ts doesn't redraw the colony when pieces change; keep the view current.
  // On clients the colony can arrive with the host's broadcast after landing; Surface only looks
  // for it at landing and on conquest, so ask it again (showColony is a no-op once shown).
  const sync = () => {
    (surface as unknown as { showColony?: () => void }).showColony?.();
    view()?.sync();
  };
  const offs = [
    bus.on('building:placed', sync),
    bus.on('building:removed', sync),
    bus.on('building:pieceDestroyed', sync),
    bus.on('building:colonyRetaken', sync),
    bus.on('building:synced', sync),
    bus.on('building:refused', ({ reason }) => building && toast(`Can't build: ${reason}`, 'bad')),
  ];

  return {
    frame() {
      if (!building) return;
      const c = colony();
      const v = view();
      const cell = cursor();
      if (!c || !v || c.state.status !== 'active') return setBuilding(false);
      v.showGhost(pick, cell, rot, !!cell && !c.canPlace(pick, cell, rot));
      const s = c.state;
      const store = Object.entries(s.storage).filter(([, n]) => n > 0).map(([k, n]) => `${shortMat(k)} ${n}`).join('  ') || 'empty';
      const cost = (k: PieceKind) => Object.entries(PIECES[k].cost).map(([m, n]) => `${n} ${shortMat(m)}`).join(', ');
      const why = cell ? c.canPlace(pick, cell, rot) : 'no cell';
      panel.textContent = [
        `BUILD · ${s.name}`,
        `stability ${Math.round(s.stability)} · power ${c.powerMade()}/${c.powerUsed()}`,
        `storage: ${store}`,
        '',
        ...KEYS.map((k, i) => `${k === pick ? '▶' : ' '} ${i + 1} ${PIECES[k].name} (${cost(k)})`),
        '',
        why ? `can't place here: ${why}` : 'Enter to build here',
        'X rotate · Delete remove · 0 store backpack materials · H close',
      ].join('\n');
    },
    dispose() {
      removeEventListener('keydown', onKey);
      offs.forEach((o) => o());
      if (ctx.net.isAuthority) colonies.takeMaterials = null;
      if (screens.isOpen) input.lock();
      screens.dispose();
      view()?.showGhost(null, null);
      panel.remove();
    },
  };
}
