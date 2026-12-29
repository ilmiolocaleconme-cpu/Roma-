import { describe, it, expect } from "vitest";
import { celleDi, toccaRettangolo } from "../src/core/celleMucchio";

describe("mucchi: dipendenza dalle celle del terreno", () => {
  const N = 50, cella = 2, meta = 50; // griglia 50x50 celle da 2 m, centro in (0,0)
  it("un punto fra i nodi della griglia dipende dalle quattro celle d'angolo; un nodo esatto da una sola", () => {
    expect(celleDi([[1, 1]], N, cella, meta).length).toBe(4);
    expect(celleDi([[0, 0]], N, cella, meta).length).toBe(1);
  });
  it("una modifica fuori dalle celle del mucchio non lo tocca; una dentro sì", () => {
    const punti: [number, number][] = [[0, 0], [0.5, 0.5], [-0.5, 0.2]];
    const c = celleDi(punti, N, cella, meta);
    // cella lontana: rettangolo vuoto per il mucchio
    expect(toccaRettangolo(c, N, { x0: 40, y0: 40, x1: 41, y1: 41 })).toBe(false);
    // cella vicina al centro
    expect(toccaRettangolo(c, N, { x0: 24, y0: 24, x1: 25, y1: 25 })).toBe(true);
  });
  it("i punti ai bordi del mucchio contano le loro celle: una modifica appena fuori dal bordo lo tocca se è in una cella d'angolo", () => {
    const bordo = celleDi([[1.2, 0]], N, cella, meta);
    expect(toccaRettangolo(bordo, N, { x0: 25, y0: 25, x1: 25, y1: 25 })).toBe(true);
  });
  it("le celle sono ordinate e senza ripetizioni", () => {
    const c = celleDi([[0, 0], [0, 0]], N, cella, meta);
    expect(Array.from(c)).toEqual([...new Set(c)].sort((a, b) => a - b));
  });
});
