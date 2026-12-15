import { describe, expect, it } from "vitest";
import { MotoGreggi, AZIONE, type DatiMoto } from "../src/sim/greggi_moto";
import type { SpecieGregge } from "../src/core/greggi";
import datiJson from "../data/greggi/eta_regia.json";

const specie = (datiJson as unknown as { specie: Record<SpecieGregge, DatiMoto> }).specie;
const N = 400;
function zona(x0: number, y0: number, l: number): Int32Array {
  const c: number[] = [];
  for (let y = y0; y < y0 + l; y++) for (let x = x0; x < x0 + l; x++) c.push(y * N + x);
  return Int32Array.from(c);
}

describe("movimento greggi (solo disegno)", () => {
  it("al pascolo i capi restano vicino alla zona, al recinto tornano al recinto", () => {
    const M = new MotoGreggi(N, 2, specie);
    const z = zona(200, 200, 40);
    const g = { id: 1, specie: "pecora" as SpecieGregge, capi: 120, celleZona: z, recinto: [50, 50] as [number, number], alPascolo: true };
    M.imposta([g]);
    for (let t = 0; t < 30000; t++) M.tick(); // ~50 minuti di gioco: arrivano dal recinto alla zona
    const r = specie.pecora.raggioM / 2 + 1;
    let s = M.stato();
    expect(s.n).toBe(120);
    for (let i = 0; i < s.n; i++) {
      expect(s.x[i]).toBeGreaterThan(200 - r); expect(s.x[i]).toBeLessThan(240 + r);
      expect(s.y[i]).toBeGreaterThan(200 - r); expect(s.y[i]).toBeLessThan(240 + r);
    }
    expect([...s.azione].some((a) => a === AZIONE.pascolo)).toBe(true);
    M.imposta([{ ...g, alPascolo: false }]);
    for (let t = 0; t < 30000; t++) M.tick();
    s = M.stato();
    for (let i = 0; i < s.n; i++) expect(Math.hypot(s.x[i] - 50, s.y[i] - 50)).toBeLessThan(4);
    expect([...s.azione].some((a) => a === AZIONE.pascolo)).toBe(false);
  });

  it("i capi seguono il conto del nucleo, con un tetto per gregge; greggi tolte spariscono", () => {
    const M = new MotoGreggi(N, 2, specie);
    const base = { celleZona: null, recinto: [100, 100] as [number, number], alPascolo: false };
    M.imposta([{ id: 1, specie: "bue", capi: 8, ...base }, { id: 2, specie: "capra", capi: 1000, ...base }]);
    expect(M.stato().n).toBe(8 + 300);
    M.imposta([{ id: 1, specie: "bue", capi: 5, ...base }]);
    const s = M.stato();
    expect(s.n).toBe(5);
    expect([...s.specie].every((v) => v === 3)).toBe(true);
  });

  it("la velocità non supera quella della specie", () => {
    const M = new MotoGreggi(N, 2, specie);
    M.imposta([{ id: 1, specie: "maiale", capi: 40, celleZona: zona(100, 100, 60), recinto: [100, 100], alPascolo: true }]);
    let p = M.stato();
    const passo = (specie.maiale.velocitaMs * 0.1) / 2 + 1e-4;
    for (let t = 0; t < 3000; t++) {
      M.tick(); const s = M.stato();
      for (let i = 0; i < s.n; i++) expect(Math.hypot(s.x[i] - p.x[i], s.y[i] - p.y[i])).toBeLessThanOrEqual(passo);
      p = s;
    }
  });
  it("al primo arrivo al pascolo i capi nascono nella zona, non al recinto lontano", () => {
    const M = new MotoGreggi(N, 2, specie);
    M.imposta([{ id: 1, specie: "pecora", capi: 50, celleZona: zona(300, 300, 30), recinto: [10, 10], alPascolo: true }]);
    const s = M.stato();
    for (let i = 0; i < s.n; i++) { expect(s.x[i]).toBeGreaterThan(298); expect(s.y[i]).toBeGreaterThan(298); }
  });
});
