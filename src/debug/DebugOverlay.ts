import { bus } from '../core/EventBus';
import { net, roomServerUrl } from '../net';

/** Host side of the ping: answers clients' `debug:ping` calls. Registered once at load. */
let answering = false;
export function answerPings(): void {
  if (answering) return;
  answering = true;
  net.handle('debug:ping', (args) => args ?? null);
}

/**
 * `?debug` overlay: FPS (averaged over half a second, with the slowest frame), frame time,
 * and net ping. Clients time a round trip to the host through the room; the host times a
 * request to the room server. Also shows room code, peers and draw calls when available.
 */
export class DebugOverlay {
  readonly el = document.createElement('div');
  private frames = 0;
  private worst = 0;
  private last = performance.now();
  private acc = 0;
  private fps = 0;
  private ping: number | null = null;
  private pingKind = '';
  private raf = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private offs: Array<() => void> = [];
  /** Optional: renderer.info for draw calls and triangles. */
  renderInfo: (() => { calls: number; triangles: number } | null) | null = null;

  constructor() {
    Object.assign(this.el.style, {
      position: 'fixed', right: '8px', bottom: '8px', zIndex: '9999', padding: '6px 8px', borderRadius: '6px',
      background: 'rgba(0,0,0,0.6)', color: '#b8ffb0', font: '12px/1.35 monospace', whiteSpace: 'pre', pointerEvents: 'none',
    });
    document.body.appendChild(this.el);
    const loop = () => {
      const now = performance.now();
      const dt = now - this.last;
      this.last = now;
      this.frames++;
      this.acc += dt;
      this.worst = Math.max(this.worst, dt);
      if (this.acc >= 500) {
        this.fps = (this.frames * 1000) / this.acc;
        this.render(this.acc / this.frames);
        this.frames = 0;
        this.acc = 0;
        this.worst = 0;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.pingTimer = setInterval(() => void this.measurePing(), 2000);
    this.offs.push(bus.on('net:peers', () => void this.measurePing()));
  }

  private async measurePing(): Promise<void> {
    if (!net.isOnline) {
      this.ping = null;
      this.pingKind = 'offline';
      return;
    }
    const t0 = performance.now();
    try {
      if (net.isHost) {
        // The host has no one to ping through the room, so time a request to the room server.
        await fetch(`${roomServerUrl()}/room/${net.code}/ws`, { method: 'GET', cache: 'no-store' });
        this.pingKind = 'server';
      } else {
        await net.hostCall('debug:ping', t0);
        this.pingKind = 'host';
      }
      this.ping = performance.now() - t0;
    } catch {
      this.ping = null;
      this.pingKind = 'no answer';
    }
  }

  private render(avgMs: number): void {
    const lines = [
      `FPS ${this.fps.toFixed(0)}  (${avgMs.toFixed(1)} ms avg, ${this.worst.toFixed(1)} ms worst)`,
      this.ping == null ? `ping ${this.pingKind || '…'}` : `ping ${this.ping.toFixed(0)} ms (${this.pingKind})`,
    ];
    if (net.isOnline) lines.push(`room ${net.code} · ${net.isHost ? 'host' : 'client'} · ${net.peerList.length} players`);
    const info = this.renderInfo?.();
    if (info) lines.push(`draw calls ${info.calls} · triangles ${(info.triangles / 1000).toFixed(0)}k`);
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    if (mem) lines.push(`heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB`);
    this.el.textContent = lines.join('\n');
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.offs.forEach((o) => o());
    this.el.remove();
  }
}

/** Is `?debug` in the page URL? */
export function debugRequested(): boolean {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
  } catch {
    return false;
  }
}
