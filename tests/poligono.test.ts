import { describe, expect, it } from "vitest";
import { celleSiToccano, controllaPoligono, MAX_VERTICI, poligonoInCelle, semplifica, siIncrocia } from "../src/core/poligono";

describe("zone disegnate a mano", () => {
  it("un quadrato di lato 10 contiene esattamente 100 celle; due quadrati affiancati non si toccano", () => {
    const a = poligonoInCelle([[10, 10], [20, 10], [20, 20], [10, 20]], 100);
    const b = poligonoInCelle([[20, 10], [30, 10], [30, 20], [20, 20]], 100);
    expect(a.length).toBe(100);
    expect(b.length).toBe(100);
    expect(celleSiToccano(a, b)).toBe(false);
    expect(celleSiToccano(a, poligonoInCelle([[15, 15], [25, 15], [25, 25]], 100))).toBe(true);
  });

  it("forma a L: conta solo le celle dentro la linea", () => {
    const L: [number, number][] = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
    expect(poligonoInCelle(L, 100).length).toBe(300);
  });

  it("cerchio tracciato col dito: al massimo 32 vertici e area quasi uguale", () => {
    const pts: [number, number][] = [];
    for (let k = 0; k < 400; k++) { const t = (k / 400) * Math.PI * 2; pts.push([200 + 60 * Math.cos(t) + Math.sin(k * 7) * 0.4, 200 + 60 * Math.sin(t)]); }
    const p = semplifica(pts);
    expect(p.length).toBeLessThanOrEqual(MAX_VERTICI);
    expect(p.length).toBeGreaterThanOrEqual(8);
    expect(siIncrocia(p)).toBe(false);
    const n = poligonoInCelle(p, 500).length;
    expect(Math.abs(n - Math.PI * 60 * 60) / (Math.PI * 60 * 60)).toBeLessThan(0.04);
  });

  it("rifiuta forma a otto, troppo pochi vertici, troppo piccola o troppo grande", () => {
    const o = { minCelle: 25, maxLato: 750 };
    expect(controllaPoligono([[0, 0], [10, 10], [10, 0], [0, 10]], 100, o)).toMatchObject({ ok: false, motivo: "la linea della zona si incrocia" });
    expect(controllaPoligono([[0, 0], [10, 10]], 100, o).ok).toBe(false);
    expect(controllaPoligono([[0, 0], [3, 0], [3, 3], [0, 3]], 100, o)).toMatchObject({ ok: false, motivo: "zona troppo piccola" });
    expect(controllaPoligono([[0, 0], [900, 0], [900, 5], [0, 5]], 1000, o)).toMatchObject({ ok: false, motivo: "zona troppo grande" });
    const r = controllaPoligono([[10.4, 10], [30, 10.6], [30, 30], [10, 30]], 100, o);
    expect(r.ok && r.p[0]).toEqual([10, 10]);
  });
});
