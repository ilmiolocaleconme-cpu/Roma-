// Generatore pseudo-casuale intero (mulberry32): stesso seme, stessa sequenza ovunque.
export class Rng {
  constructor(public state: number) { this.state = state >>> 0; }
  nextU32(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  /** intero in [0, n) */
  int(n: number): number { return this.nextU32() % n; }
}
