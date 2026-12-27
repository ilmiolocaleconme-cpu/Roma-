import { describe, expect, it } from "vitest";
import { edificioModello, RIFATTI } from "../src/render/edifici_geo";
import { usati } from "../src/render/istanze";
import dati from "../data/edifici/eta_regia.json";

const E = (dati as unknown as { edifici: Record<string, { impronta: [number, number]; campata?: { celle: number } }> }).edifici;
const punti = (t: string, d: number) => Object.values(edificioModello(t, d)!);

describe("edifici rifatti dal codice (v82)", () => {
  it("sono tutti edifici che esistono nei dati, e chi si allunga ha anche la campata", () => {
    for (const t of RIFATTI) { const b = t.replace("_campata", ""); expect(E[b], t).toBeTruthy(); if (t === b && E[b].campata) expect(RIFATTI, t).toContain(`${t}_campata`); }
    expect(edificioModello("inesistente", 1)).toBeNull();
  });
  it("numeri finiti, indici validi, dentro l'impronta (più la gronda) e meno triangoli da lontano", () => {
    for (const t of RIFATTI) {
      const b = t.replace("_campata", ""), lar = t === b ? E[b].impronta[0] : 2 + E[b].campata!.celle, pro = E[b].impronta[1]; let prima = Infinity;
      for (const d of [0.8, 0.5, 0.2]) {
        let tri = 0;
        for (const p of punti(t, d)) {
          const n = p.p.length / 3; tri += p.i.length / 3;
          expect(p.p.every(Number.isFinite) && p.c.every(Number.isFinite) && p.n.every(Number.isFinite), t).toBe(true);
          expect(p.i.every((i) => i >= 0 && i < n), t).toBe(true);
          for (let i = 0; i < p.p.length; i += 3) { expect(Math.abs(p.p[i]), `${t} x`).toBeLessThan(lar + 1.1); expect(-p.p[i + 2], `${t} dietro`).toBeLessThan(pro + 1.1);
            // solo la discesa al fiume esce dall'impronta, e solo davanti: gradoni e pontile arrivano all'acqua (a 8-10 m dal centro)
            expect(p.p[i + 2], `${t} davanti`).toBeLessThan(t === "discesa_fiume" ? 11 : pro + 1.1); }
        }
        expect(tri, t).toBeLessThan(prima); prima = tri;
      }
      expect(prima, `${t} da lontano`).toBeLessThan(600);
    }
  }, 60000);
  it("stesso tipo, stesso modello: niente caso", () => {
    expect(JSON.stringify(edificioModello("fucina", 0.5))).toBe(JSON.stringify(edificioModello("fucina", 0.5)));
  });
  it("la base e la sua campata hanno la stessa paglia", () => {
    const paglia = (t: string) => Object.keys(edificioModello(t, 0.5)!).filter((n) => n.startsWith("paglia")).sort().join();
    for (const t of RIFATTI) if (t.endsWith("_campata") && t !== "fienile_campata") expect(paglia(t).split(",")[0]).toBe(paglia(t.replace("_campata", "")).split(",")[0]);
  });
  it("alla scheda grafica vanno solo i dati usati", () => {
    const chiesti: number[][] = []; const a = { itemSize: 16, needsUpdate: false, clearUpdateRanges() { chiesti.length = 0; }, addUpdateRange(i: number, n: number) { chiesti.push([i, n]); } };
    usati(a as never, 3); expect(chiesti).toEqual([[0, 48]]); expect(a.needsUpdate).toBe(true);
    a.needsUpdate = false; usati(a as never, 0); expect(a.needsUpdate).toBe(false);
  });
});
