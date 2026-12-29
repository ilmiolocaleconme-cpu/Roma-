import { describe, expect, it } from "vitest";
import { normaleSuperficie, quotaSuperficie, type GrigliaQuote } from "../src/core/superficie";

/** griglia piccola con quote irregolari ma sempre uguali */
const S = 12, g: GrigliaQuote = { size: S, cellCm: 200, height: Int32Array.from({ length: S * S }, (_, i) => 1000 + ((i * 7919) % 353) - (i % S) * 11) };
const H = (i: number, j: number) => g.height[j * S + i] / 100;

describe("superficie del terreno", () => {
  it("nei centri delle celle è la quota della griglia", () => {
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) expect(quotaSuperficie(g, i, j)).toBe(H(i, j));
  });
  it("in mezzo a una cella sta sulla diagonale da (1,0) a (0,1), non sulla media dei quattro angoli", () => {
    const q: GrigliaQuote = { size: 2, cellCm: 200, height: [0, 100, 100, 400] };
    expect(quotaSuperficie(q, 0.5, 0.5)).toBeCloseTo(1, 9); // la bilineare darebbe 1,5
    expect(quotaSuperficie(q, 0.25, 0.25)).toBeCloseTo(0.5, 9);
    expect(quotaSuperficie(q, 0.75, 0.75)).toBeCloseTo(2.5, 9);
  });
  it("è continua: attraversando lati e diagonali non fa salti", () => {
    const e = 1e-7;
    for (let k = 0; k < 4000; k++) {
      const x = ((k * 0.6180339) % 1) * (S - 1), y = ((k * 0.7548776) % 1) * (S - 1), i = Math.round(x), d = Math.floor(x) + 1 - (y - Math.floor(y));
      expect(Math.abs(quotaSuperficie(g, i - e, y) - quotaSuperficie(g, i + e, y))).toBeLessThan(1e-5);
      expect(Math.abs(quotaSuperficie(g, d - e, y) - quotaSuperficie(g, d + e, y))).toBeLessThan(1e-5);
    }
  });
  it("fuori dalla griglia resta la quota del bordo, mai un valore non numerico", () => {
    expect(quotaSuperficie(g, -5, -5)).toBe(H(0, 0));
    expect(quotaSuperficie(g, S + 3, S + 3)).toBe(H(S - 1, S - 1));
    expect(quotaSuperficie(g, S - 0.5, 4)).toBe(H(S - 1, 4));
    for (const [x, y] of [[S - 1, 2.5], [2.5, S - 1], [-0.1, 3.3], [S - 1, S - 1]]) {
      expect(Number.isFinite(quotaSuperficie(g, x, y))).toBe(true);
      expect(normaleSuperficie(g, x, y).every(Number.isFinite)).toBe(true);
    }
  });
  it("la normale è lunga 1, punta in alto e segue la pendenza", () => {
    const sale: GrigliaQuote = { size: 4, cellCm: 200, height: Int32Array.from({ length: 16 }, (_, i) => (i % 4) * 100) }; // sale verso est: 1 m ogni 2 m
    const [x, y, z] = normaleSuperficie(sale, 1.3, 1.9), l = Math.sqrt(1.25);
    expect(x).toBeCloseTo(-0.5 / l, 9); expect(y).toBeCloseTo(1 / l, 9); expect(z).toBeCloseTo(0, 9);
    const nord: GrigliaQuote = { size: 4, cellCm: 200, height: Int32Array.from({ length: 16 }, (_, i) => Math.floor(i / 4) * 100) }; // sale verso nord: la normale guarda a sud (+z)
    expect(normaleSuperficie(nord, 1.3, 1.9)[2]).toBeCloseTo(0.5 / l, 9);
    for (let k = 0; k < 500; k++) { const n = normaleSuperficie(g, ((k * 0.61803) % 1) * (S - 1), ((k * 0.75487) % 1) * (S - 1)); expect(Math.hypot(...n)).toBeCloseTo(1, 9); expect(n[1]).toBeGreaterThan(0); }
  });
});
