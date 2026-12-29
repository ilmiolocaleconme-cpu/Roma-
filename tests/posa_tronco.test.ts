import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { posaTronco } from "../src/core/posaTronco";
import { quotaSuperficie } from "../src/core/superficie";

// terreno vero del gioco (palatino_base, 2 m di cella, con il micro-rilievo): la stessa quota che disegna il renderer
const bin = readFileSync("data/terrain/palatino_base.bin");
const grid = expandBase(parseBase(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)), 200);
const cellM = grid.cellCm / 100, half = (grid.size * cellM) / 2;
const G = { size: grid.size, cellCm: grid.cellCm, height: grid.height };
const quota = (x: number, z: number) => quotaSuperficie(G, (x + half) / cellM, (half - z) / cellM);
const asciutto = (x: number, z: number) => grid.water[Math.floor((half - z) / cellM) * grid.size + Math.floor((x + half) / cellM)] === 0;
const pendenza = (x: number, z: number) => Math.hypot(quota(x + 1, z) - quota(x - 1, z), quota(x, z + 1) - quota(x, z - 1)) / 2;

/** generatore deterministico */
function prng(seme: number) {
  let s = seme >>> 0;
  return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
}

const TOL = 1e-6;

describe("posa del tronco", () => {
  it("su terreno piano il tronco sta orizzontale alla quota del terreno, senza vuoto", () => {
    const p = posaTronco(() => 1.5, [0, 0], [3.2, 0], 0.09, { cerca: false, affondo: 0 });
    expect(p.p[1]).toBeCloseTo(1.59, 6);
    expect(p.q[1]).toBeCloseTo(1.59, 6);
    expect(p.vuotoMax).toBeLessThan(TOL);
  });

  it("su una pendenza lineare il tronco è inclinato come il terreno, senza vuoto", () => {
    const p = posaTronco((x) => 0.3 * x, [-1.6, 0], [1.6, 0], 0.09, { cerca: false, affondo: 0 });
    expect((p.q[1] - p.p[1]) / 3.2).toBeCloseTo(0.3, 3);
    expect(p.vuotoMax).toBeLessThan(TOL);
  });

  it("il tronco non sprofonda più dell'affondo consentito", () => {
    // gobba stretta: il tronco deve poggiarci sopra, quindi qualche punto è sotto la retta
    const p = posaTronco((x, z) => 0.2 * Math.exp(-((x * x + z * z) / 0.1)), [-1.6, 0], [1.6, 0], 0.09, { cerca: false, affondo: 0.04 });
    expect(p.affondoMax).toBeLessThanOrEqual(0.04 + TOL);
  });

  it("tronco da 3,2 m sul terreno del gioco, pendenza 5-30%: vuoto entro 5 cm nel 90% dei casi", () => {
    const N = 300, r = prng(42), cerchi = { lato: 0, lungo: 0.4, imbardata: 0.2 }; // il cantiere del ponte: niente spostamenti laterali, le file restano dove sono
    let ok = 0, okSenza = 0, due = 0, vuotoMaxCm = -Infinity, affondoMaxCm = 0, n = 0;
    while (n < N) {
      const x = (r() - 0.5) * half * 1.6, z = (r() - 0.5) * half * 1.6;
      if (!asciutto(x, z)) continue;
      const pe = pendenza(x, z); if (pe < 0.05 || pe > 0.3) continue;
      n++;
      const ang = r() * Math.PI * 2, dx = Math.cos(ang) * 1.6, dz = Math.sin(ang) * 1.6;
      const A: [number, number] = [x - dx, z - dz], B: [number, number] = [x + dx, z + dz];
      const p = posaTronco(quota, A, B, 0.09, cerchi);
      const q = posaTronco(quota, A, B, 0.09, { cerca: false });
      if (p.vuotoMax <= 0.05 && p.affondoMax <= 0.04 + TOL) ok++;
      if (q.vuotoMax <= 0.05 && q.affondoMax <= 0.04 + TOL) okSenza++;
      if (p.contattiSx >= 1 && p.contattiDx >= 1) due++;
      vuotoMaxCm = Math.max(vuotoMaxCm, p.vuotoMax * 100); affondoMaxCm = Math.max(affondoMaxCm, p.affondoMax * 100);
    }
    console.log(`TRONCO 3,2 m, terreno di gioco, ${N} casi, pendenza 5-30%: con spostamenti ${ok}/${N}, senza ${okSenza}/${N}, due contatti ai lati ${due}/${N}, vuoto massimo ${vuotoMaxCm.toFixed(1)} cm, affondo massimo ${affondoMaxCm.toFixed(1)} cm`);
    expect(ok / N).toBeGreaterThanOrEqual(0.9);
    expect(due / N).toBeGreaterThanOrEqual(0.95);
  });
});
