import { describe, expect, it } from "vitest";
import { casaModello, fondi, FORME, ortoModello, triangoli, VARIANTI, type Modello } from "../src/render/poderi_geo";
import { ETA_REGIA } from "../src/core/era";

const PRODOTTI = Object.keys(ETA_REGIA.mercato!.orto.prodotti);
const mezzo = (m: Modello) => { let x = 0, z = 0; for (const q of Object.values(m)) for (let i = 0; i < q.p.length; i += 3) { x = Math.max(x, Math.abs(q.p[i])); z = Math.max(z, Math.abs(q.p[i + 2])); } return [x, z]; };
const sano = (m: Modello) => { for (const q of Object.values(m)) { const n = q.p.length / 3; expect(q.n.length).toBe(n * 3); expect(q.c.length).toBe(n * 3); expect(q.i.length % 3).toBe(0); expect([...q.p, ...q.n, ...q.c].every(Number.isFinite)).toBe(true); expect(q.i.every((i) => i >= 0 && i < n)).toBe(true); } };

describe("poderi: case e orti disegnati dal codice", () => {
  it("ogni tipo di capanna del villaggio ha i suoi aspetti, tutti diversi e sempre uguali a se stessi", () => {
    for (const t of ETA_REGIA.edifici!.quartiere.varianti) expect(FORME[t].length).toBeGreaterThan(1);
    const visti = new Set<string>();
    for (const [t, F] of Object.entries(FORME)) for (const f of F) for (let v = 0; v < VARIANTI; v++) {
      const m = casaModello(f, v, 0.5); sano(m); expect(casaModello(f, v, 0.5)).toEqual(m); visti.add(f + ":" + JSON.stringify([m.legno.p, Object.keys(m)]));
      const [w, h] = ETA_REGIA.edifici!.edifici[t].impronta, [x, z] = mezzo(m); // celle da 2 m: mezza impronta = w, h metri; portico fuori al massimo di 1,7 m
      expect(x).toBeLessThan(w + 0.4); expect(z).toBeLessThan(h + 1.7);
    }
    expect(visti.size).toBe(6 * VARIANTI);
  });
  it("i pesi restano nei limiti", () => {
    for (const F of Object.values(FORME)) for (const f of F) { expect(triangoli(casaModello(f, 0, 0.5))).toBeLessThan(6500); expect(triangoli(casaModello(f, 0, 0.2))).toBeLessThan(1600); }
    for (const p of PRODOTTI) for (let s = 0; s < 6; s++) { expect(triangoli(ortoModello(20, 20, p, s, 0.5, [0, 12]).mat)).toBeLessThan(18000); expect(triangoli(ortoModello(20, 20, p, s, 0.2, [0, 12]).mat)).toBeLessThan(5000); }
  });
  it("l'orto sta nel suo lotto, le aiuole nel recinto, e cambia col prodotto", () => {
    for (const p of PRODOTTI) for (let s = 0; s < 8; s++) for (const [w, d] of [[20, 20], [20, 30], [30, 20]]) for (const varco of [[0, 14], [-18, 2], [18, 9], [3, -18]] as [number, number][]) {
      const { mat, aiuole } = ortoModello(w, d, p, s, 0.2, varco); sano(mat); const [x, z] = mezzo(mat);
      expect(x).toBeLessThan(w / 2 + 0.05); expect(z).toBeLessThan(d / 2 + 0.05);
      for (const [ax, az, aw, ad] of aiuole) { expect(Math.abs(ax) + aw / 2).toBeLessThan(w / 2 - 0.4); expect(Math.abs(az) + ad / 2).toBeLessThan(d / 2 - 0.4); }
    }
    const v = PRODOTTI.map((p) => ortoModello(20, 20, p, 1, 0.5, [0, 12]));
    expect(new Set(v.map((o) => triangoli(o.mat))).size).toBe(PRODOTTI.length);
    expect(v[PRODOTTI.indexOf("frutta")].aiuole.length).toBeLessThan(v[PRODOTTI.indexOf("ortaggi")].aiuole.length);
    expect(ortoModello(20, 20, "", 1, 0.5, [0, 12]).aiuole).toHaveLength(0); // casa in cantiere o vuota: solo il recinto
  });
  it("segue il terreno e si fonde in un pezzo solo per la vista da lontano", () => {
    const piano = ortoModello(20, 20, "ortaggi", 2, 0.2, [0, 12]).mat, su = ortoModello(20, 20, "ortaggi", 2, 0.2, [0, 12], (x) => x * 0.1).mat;
    piano.graticcio.p.forEach((y, i) => { if (i % 3 === 1) expect(su.graticcio.p[i] - y).toBeCloseTo(piano.graticcio.p[i - 1] * 0.1, 6); });
    const uno = fondi(piano); expect(uno.i.length / 3).toBe(triangoli(piano)); expect(Math.max(...uno.i)).toBeLessThan(uno.p.length / 3);
  });
});
