import { bus } from './EventBus';

/** Every logical action the game reads. Bindings are remappable (see `rebind`). */
export type Action =
  | 'moveForward' | 'moveBack' | 'moveLeft' | 'moveRight'
  | 'jump' | 'sprint' | 'crouch' | 'dodge' | 'interact'
  | 'fire' | 'aim' | 'reload' | 'ping' | 'jetpack' | 'pause';

/** Binding codes: KeyboardEvent.code values, or 'Mouse0' (left), 'Mouse1' (middle), 'Mouse2' (right). */
export type Bindings = Record<Action, string[]>;

export const DEFAULT_BINDINGS: Bindings = {
  moveForward: ['KeyW', 'ArrowUp'],
  moveBack: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft'],
  crouch: ['KeyC'],
  dodge: ['KeyQ'],
  interact: ['KeyE'],
  fire: ['Mouse0'],
  aim: ['Mouse2'],
  reload: ['KeyR'],
  ping: ['Mouse1', 'KeyZ'],
  jetpack: ['KeyF'],
  pause: ['Escape', 'KeyP'],
};

const STORAGE_KEY = 'md.bindings.v2';

/** Modifier keys trigger browser shortcuts (Ctrl+W closes the tab), so they can never be bound. */
const FORBIDDEN = /^(Control|Alt|Meta|OS)/;
const isAllowed = (code: string) => !FORBIDDEN.test(code);

/** Snapshot of input for one simulation step; serializable so net/ can send it. */
export interface InputFrame {
  /** -1..1 strafe (x) and forward (y). */
  move: { x: number; y: number };
  /** Accumulated mouse delta since last consume, in pixels. */
  look: { x: number; y: number };
  held: Partial<Record<Action, boolean>>;
  pressed: Partial<Record<Action, boolean>>;
}

export class InputManager {
  bindings: Bindings;
  sensitivity = 1;
  private down = new Set<string>();
  private pressedCodes = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private locked = false;

  constructor(private target: HTMLElement) {
    this.bindings = this.loadBindings();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', this.onLockChange);
    window.addEventListener('blur', () => this.down.clear());
  }

  /** Request pointer lock (must be called from a user gesture). */
  lock(): void {
    if (!this.locked) void this.target.requestPointerLock?.();
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock();
  }

  get isLocked(): boolean {
    return this.locked;
  }

  isDown(action: Action): boolean {
    return this.bindings[action].some((c) => this.down.has(c));
  }

  /** True once per press until `consume()` is called. */
  wasPressed(action: Action): boolean {
    return this.bindings[action].some((c) => this.pressedCodes.has(c));
  }

  /** Build an input frame and reset per-step state (pressed edges, mouse delta). */
  consume(): InputFrame {
    const held: InputFrame['held'] = {};
    const pressed: InputFrame['pressed'] = {};
    for (const a of Object.keys(this.bindings) as Action[]) {
      if (this.isDown(a)) held[a] = true;
      if (this.wasPressed(a)) pressed[a] = true;
    }
    const frame: InputFrame = {
      move: {
        x: (this.isDown('moveRight') ? 1 : 0) - (this.isDown('moveLeft') ? 1 : 0),
        y: (this.isDown('moveForward') ? 1 : 0) - (this.isDown('moveBack') ? 1 : 0),
      },
      look: { x: this.lookX * this.sensitivity, y: this.lookY * this.sensitivity },
      held,
      pressed,
    };
    this.pressedCodes.clear();
    this.lookX = 0;
    this.lookY = 0;
    return frame;
  }

  rebind(action: Action, codes: string[]): void {
    this.bindings[action] = codes.filter(isAllowed);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
  }

  resetBindings(): void {
    this.bindings = structuredClone(DEFAULT_BINDINGS);
    localStorage.removeItem(STORAGE_KEY);
  }

  private loadBindings(): Bindings {
    const base = structuredClone(DEFAULT_BINDINGS);
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      localStorage.removeItem('md.bindings');
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Bindings>;
        for (const [a, codes] of Object.entries(saved) as [Action, string[]][]) {
          const ok = Array.isArray(codes) ? codes.filter(isAllowed) : [];
          if (a in base && ok.length) base[a] = ok;
        }
      }
    } catch {
      /* ignore bad storage */
    }
    return base;
  }

  private press(code: string): void {
    if (!this.down.has(code)) this.pressedCodes.add(code);
    this.down.add(code);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.press(e.code);
    if (this.locked && (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab')) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };
  private onMouseDown = (e: MouseEvent): void => {
    this.press(`Mouse${e.button}`);
  };
  private onMouseUp = (e: MouseEvent): void => {
    this.down.delete(`Mouse${e.button}`);
  };
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    this.lookX += e.movementX;
    this.lookY += e.movementY;
  };
  private onLockChange = (): void => {
    this.locked = document.pointerLockElement === this.target;
    bus.emit('input:pointerLock', { locked: this.locked });
  };
}
