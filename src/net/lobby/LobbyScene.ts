import * as THREE from 'three';
import { bus, type Game, type GameScene, addToonLighting, makeSkyPlaceholder, toonMaterial } from '../../core';
import { net, NetError, Net } from '../index';
import { LOBBY_CSS } from './style';

/** Scene the host's Start button sends everyone to. Later cards (ui/, ship/) can change it. */
let startScene = 'net-test';
export function setLobbyStartScene(id: string): void {
  startScene = id;
}

export interface LobbyParams {
  /** Shown at the top, e.g. why the last game ended. */
  message?: string;
}

/**
 * The multiplayer lobby: host a game, join by code, see who's in, and (host) press Start.
 * Open it with `game.scenes.switchTo('lobby')` or `?scene=lobby`.
 * When the session ends for any reason, everyone is sent back here with a message.
 */
export class LobbyScene implements GameScene {
  readonly id = 'lobby';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  private root: HTMLDivElement | null = null;
  private planet: THREE.Mesh;
  private offs: Array<() => void> = [];
  private message = '';
  private busy = false;

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder('#050814', '#1b1f3a'));
    addToonLighting(this.scene);
    this.planet = new THREE.Mesh(new THREE.IcosahedronGeometry(6, 2), toonMaterial('#c98a5a'));
    this.planet.position.set(8, -2, -20);
    this.scene.add(this.planet);
    this.camera.position.set(0, 0, 10);
  }

  enter(params?: unknown): void {
    const p = (params ?? {}) as LobbyParams;
    this.message = p.message ?? '';
    this.game.input.unlock();
    this.mount();
    this.offs.push(
      bus.on('net:peers', () => this.render()),
      bus.on('net:connected', () => this.render()),
      bus.on('input:pointerLock', ({ locked }) => locked && this.game.input.unlock()),
    );
    this.render();
  }

  exit(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.root?.remove();
    this.root = null;
  }

  update(dt: number): void {
    this.planet.rotation.y += dt * 0.05;
    net.update(dt);
  }

  frame(): void {
    net.frame();
  }

  private mount(): void {
    if (!document.getElementById('md-lobby-style')) {
      const style = document.createElement('style');
      style.id = 'md-lobby-style';
      style.textContent = LOBBY_CSS;
      document.head.appendChild(style);
    }
    const root = document.createElement('div');
    root.className = 'md-lobby';
    (document.getElementById('ui') ?? document.body).appendChild(root);
    this.root = root;
  }

  private render(): void {
    const root = this.root;
    if (!root) return;
    root.replaceChildren();
    const panel = el('div', 'md-lobby-panel');
    root.appendChild(panel);
    panel.appendChild(el('h2', '', 'Multiplayer'));
    if (this.message) panel.appendChild(el('div', 'md-lobby-msg', this.message));

    if (net.state === 'connected') this.renderRoom(panel);
    else this.renderMenu(panel);
  }

  private renderMenu(panel: HTMLElement): void {
    const nameRow = el('label', 'md-lobby-row');
    nameRow.appendChild(el('span', '', 'Your name'));
    const name = document.createElement('input');
    name.maxLength = 24;
    name.placeholder = 'Player';
    name.value = Net.savedName();
    nameRow.appendChild(name);
    panel.appendChild(nameRow);

    const hostRow = el('div', 'md-lobby-row');
    const hostBtn = button('Host a new game', () => this.run(() => net.host(name.value)));
    hostRow.appendChild(hostBtn);
    const saved = net.savedHostRoom();
    if (saved) {
      hostRow.appendChild(button(`Reopen ${saved.code}`, () => this.run(() => net.host(name.value, { reopen: true })), 'secondary'));
    }
    panel.appendChild(hostRow);

    const joinRow = el('div', 'md-lobby-row');
    const code = document.createElement('input');
    code.placeholder = 'Join code';
    code.maxLength = 6;
    code.className = 'md-lobby-code-input';
    code.addEventListener('input', () => (code.value = code.value.toUpperCase().replace(/[^A-Z]/g, '')));
    const join = () => this.run(() => net.join(code.value, name.value));
    code.addEventListener('keydown', (e) => e.key === 'Enter' && join());
    joinRow.appendChild(code);
    joinRow.appendChild(button('Join', join));
    panel.appendChild(joinRow);

    if (this.busy) panel.appendChild(el('div', 'md-lobby-hint', 'Connecting…'));
  }

  private renderRoom(panel: HTMLElement): void {
    const codeRow = el('div', 'md-lobby-code');
    codeRow.appendChild(el('span', 'md-lobby-hint', 'Join code'));
    const code = el('strong', '', net.code ?? '');
    codeRow.appendChild(code);
    codeRow.appendChild(
      button(
        'Copy',
        () => {
          void navigator.clipboard?.writeText(net.code ?? '');
        },
        'secondary',
      ),
    );
    panel.appendChild(codeRow);

    const list = el('ul', 'md-lobby-players');
    for (const p of net.peerList) {
      const li = el('li', '', p.name);
      if (p.isHost) li.appendChild(el('span', 'md-badge', 'host'));
      if (p.id === net.selfId) li.appendChild(el('span', 'md-badge you', 'you'));
      if (net.isHost && p.id !== net.selfId) li.appendChild(button('Kick', () => net.kick(p.id), 'small'));
      list.appendChild(li);
    }
    panel.appendChild(el('div', 'md-lobby-hint', `Players ${net.peers.size} / 6`));
    panel.appendChild(list);

    const row = el('div', 'md-lobby-row');
    if (net.isHost) {
      row.appendChild(button('Start', () => net.startGame(startScene)));
    } else {
      row.appendChild(el('span', 'md-lobby-hint', 'Waiting for the host to start…'));
    }
    row.appendChild(button('Leave', () => net.leave(), 'secondary'));
    panel.appendChild(row);
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.message = '';
    this.render();
    try {
      await fn();
    } catch (err) {
      this.message = err instanceof NetError ? err.message : `Something went wrong: ${String(err)}`;
    } finally {
      this.busy = false;
      this.render();
    }
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, onClick: () => void, kind: 'primary' | 'secondary' | 'small' = 'primary'): HTMLButtonElement {
  const b = el('button', `md-btn ${kind}`, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Global wiring, installed once: Start sends everyone to the start scene, and the end of a
 * session (host left, kicked, connection lost, or you left) sends everyone back to the lobby.
 */
export function installLobbyFlow(game: Game): void {
  bus.on('net:start', ({ scene }) => {
    game.scenes.switchTo(scene).catch((err) => {
      console.error(err);
      void game.scenes.switchTo('lobby', { message: `Couldn't open scene "${scene}".` } satisfies LobbyParams);
    });
  });
  bus.on('net:disconnected', ({ reason, message }) => {
    const params: LobbyParams = { message: reason === 'left' ? '' : message };
    void game.scenes.switchTo('lobby', params);
  });
}
