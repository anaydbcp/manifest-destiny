import { mulberry32 } from '../core/TestScene';

/** Seeded 2D value noise with fBm. Fast enough for a few hundred thousand samples. */
export class Noise2D {
  private perm: Uint8Array;
  private vals: Float32Array;
  constructor(seed: number) {
    const rng = mulberry32(seed);
    this.perm = new Uint8Array(512);
    this.vals = new Float32Array(256);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [p[i], p[j]] = [p[j]!, p[i]!];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]!;
    for (let i = 0; i < 256; i++) this.vals[i] = rng() * 2 - 1;
  }
  private v(x: number, y: number): number {
    return this.vals[this.perm[(this.perm[x & 255]! + y) & 511]!]!;
  }
  /** -1..1 */
  noise(x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
    const a = this.v(xi, yi), b = this.v(xi + 1, yi), c = this.v(xi, yi + 1), d = this.v(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }
  fbm(x: number, y: number, octaves = 4): number {
    let s = 0, amp = 0.5, f = 1;
    for (let i = 0; i < octaves; i++) {
      s += amp * this.noise(x * f, y * f);
      f *= 2;
      amp *= 0.5;
    }
    return s;
  }
}
