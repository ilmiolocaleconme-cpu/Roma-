import { describe, expect, it } from "vitest";
import { buildNavMesh, initNav, Popolo } from "../src/sim/nav";

describe("la famiglia sale in casa dalla scala", () => {
  it("di sera arriva al piede, sale fino in casa; di giorno prima scende e poi va al lavoro", async () => {
    await initNav();
    const S = 65, h = new Int32Array(S * S).fill(1000), r = buildNavMesh(S, 200, h, new Uint16Array(S * S), { gx0: 0, gy0: 0, cells: 64, step: 1 });
    expect(r.navMesh).toBeTruthy();
    const via = [10, 10, 0, 13, 12, 0, 15, 12, 0], P = new Popolo(r.navMesh!, S, 2, { x: 0, z: 0 });
    P.sincronizza([1, 2, 3, 4].map((id) => ({ id, tipo: 0, posto: 0, lavora: false, celle: null, casa: { x: 15, z: 0, via } })));
    P.momento("giorno"); for (let i = 0; i < 50; i++) P.step(0.1);
    expect([...P.istantanea().su].every((v) => v === 0)).toBe(true);
    P.momento("sera"); let prima = [NaN, NaN, NaN, NaN];
    for (let i = 0; i < 2400; i++) {
      P.step(0.1); const s = P.istantanea(), y = [...s.y].map((v, k) => (s.su[k] ? v : NaN));
      y.forEach((v, k) => { if (!Number.isNaN(v)) expect(v - (Number.isNaN(prima[k]) ? 10 : prima[k])).toBeLessThan(0.12); }); prima = y;
    }
    expect(prima.every((y) => Math.abs(y - 12) < 0.01)).toBe(true);
    P.momento("giorno"); P.step(0.1);
    expect([...P.istantanea().y].every((y) => y > 11)).toBe(true); // nessuno salta giù
    for (let i = 0; i < 300; i++) P.step(0.1);
    expect([...P.istantanea().su].every((v) => v === 0)).toBe(true);
    P.destroy();
  });
});
