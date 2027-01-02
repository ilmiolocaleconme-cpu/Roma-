import { describe, expect, it } from "vitest";
import dati from "../data/edifici/eta_regia.json";
import { impronta, type EdificiDati, type Rotazione } from "../src/core/edifici";
import { costoScala, portaDaOrto, scalaPer } from "../src/core/scale";
import { lunga, sullaScala } from "../src/sim/salita";

const D = (dati as unknown as EdificiDati).cantiere.sostegni!.scale, E = (dati as unknown as EdificiDati).edifici, S = 60;
const pendio = (cm: number, tufo = false) => ({ size: S, height: (i: number) => 3000 + (i % S) * cm, tufo: () => tufo });
const casa = (rot: Rotazione) => impronta(E.capanna_ovale, 30, 30, rot);
const alto = (cm: number) => 3000 + 32 * cm + 10;

describe("scale degli edifici sui pendii", () => {
  it("il piede tocca terra, la cima è il pavimento, la strada finisce dentro casa", () => {
    for (const cm of [15, 30, 45]) for (const rot of [0, 1, 2, 3] as Rotazione[]) {
      const c = pendio(cm), s = scalaPer(D, { im: casa(rot), rot, quota: alto(cm), sostegno: "pali", casa: true, id: 3 }, c)!;
      if (!s.n) continue;
      expect(Math.abs(3000 + s.piede[0] * cm - s.quotaPiede)).toBeLessThan(3);
      expect(s.quota).toBe(alto(cm)); expect(s.via[0][2]).toBe(s.quotaPiede);
      const [x, y, q] = s.via[s.via.length - 1], p = casa(rot); expect(q).toBe(s.quota);
      expect(x > p.x0 - 0.5 && x < p.x0 + p.w - 0.5 && y > p.y0 - 0.5 && y < p.y0 + p.h - 0.5).toBe(true);
    }
  });
  it("materiale: segue il sostegno, e per le travi a terra il suolo", () => {
    const o = { im: casa(0), rot: 0 as Rotazione, quota: 3000 + 32 * 5 + 60, casa: true, id: 3 };
    expect(scalaPer(D, { ...o, sostegno: "pali" }, pendio(5))!.tipo).toBe("legno");
    expect(scalaPer(D, { ...o, sostegno: "pietre" }, pendio(5, true))!.tipo).toBe("pietra");
    expect(scalaPer(D, { ...o, sostegno: "roccia" }, pendio(5, true))!.tipo).toBe("roccia");
    expect(scalaPer(D, { ...o, sostegno: "appoggio" }, pendio(5, true))!.tipo).toBe("pietra");
    expect(scalaPer(D, { ...o, sostegno: "appoggio" }, pendio(5))!.tipo).toBe("legno");
  });
  it("senza spazio attorno restano i pioli, che costano meno", () => {
    const o = { im: casa(0), rot: 0 as Rotazione, quota: 3000 + 32 * 20 + 100, casa: true, id: 3, sostegno: "pali" as const };
    const a = scalaPer(D, o, pendio(20))!, b = scalaPer(D, o, { ...pendio(20), libera: () => false })!;
    expect(a.tipo).toBe("legno"); expect(b.tipo).toBe("pioli"); expect(costoScala(D, b).giornate).toBeLessThan(costoScala(D, a).giornate);
  });
  it("la porta resta opposta all'orto anche se la scala viene più lunga", () => {
    const im = casa(1), orto: [number, number, number, number] = [im.x0 + im.w + 1, 26, 10, 10]; // orto a monte: porta a valle
    expect(scalaPer(D, { im, rot: 1, quota: alto(20), sostegno: "pali", casa: true, id: 3, lotto: orto }, pendio(20))!.verso).toBe(portaDaOrto(im, 1, orto));
  });
  it("chi sale parte da terra e arriva in casa senza salti", () => {
    const via = [0, 1, 0, 3, 3, 0, 4, 3, 1], L = lunga(via); let p = sullaScala(via, 0, 7);
    expect(p.y).toBe(1);
    for (let m = 0.1; m <= L; m += 0.1) { const q = sullaScala(via, m, 7); expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)).toBeLessThan(0.75); expect(q.y).toBeGreaterThanOrEqual(p.y - 1e-9); p = q; }
    expect(sullaScala(via, L, 7).y).toBeCloseTo(3, 5);
  });
});
