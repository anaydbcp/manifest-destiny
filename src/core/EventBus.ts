/** Typed event bus. Extend `GameEvents` via declaration merging in other folders:
 *
 * declare module '../core/EventBus' { interface GameEvents { 'goons:waveStarted': { wave: number } } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface GameEvents {
  'core:ready': { time: number };
  'scene:changed': { from: string | null; to: string };
  'input:pointerLock': { locked: boolean };
  'health:changed': { entityId: string; hp: number; maxHp: number; delta: number; source?: string };
  'health:died': { entityId: string; source?: string };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<unknown>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<unknown>);
    return () => this.off(type, handler);
  }

  once<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      handler(p);
    });
    return off;
  }

  off<K extends keyof E>(type: K, handler: Handler<E[K]>): void {
    this.handlers.get(type)?.delete(handler as Handler<unknown>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const h of [...set]) {
      try {
        h(payload);
      } catch (err) {
        console.error(`[EventBus] handler for "${String(type)}" threw`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** Global game bus shared by every folder. */
export const bus = new EventBus<GameEvents>();
