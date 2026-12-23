import { describe, expect, it } from "vitest";
import { ALTEZZE, altezzaDi, inclinazione } from "../src/render/altezze";
import { appezzamento, LARGA_M, LUNGA_M } from "../src/render/particelle";

describe("altezze della vista", () => {
  it("ogni pulsante porta alla sua altezza, con la sua inclinazione", () => {
    for (const a of ["lontano", "medio", "vicino"] as const) {
      expect(altezzaDi(ALTEZZE[a].dist)).toBe(a);
      expect(inclinazione(ALTEZZE[a].dist)).toBeCloseTo(ALTEZZE[a].pitch, 6);
    }
  });
  it("allontanandosi l'inclinazione non fa salti e non scende mai", () => {
    let p = inclinazione(10);
    for (let d = 10; d < 3500; d *= 1.02) { const q = inclinazione(d); expect(q).toBeGreaterThanOrEqual(p - 1e-9); expect(q - p).toBeLessThan(0.02); p = q; }
  });
});

describe("appezzamenti dei campi", () => {
  it("distanza dal ciglio e tinta restano nei limiti, anche con coordinate negative", () => {
    for (let i = 0; i < 4000; i++) {
      const a = appezzamento((i * 37.7) % 3000 - 500, (i * 91.3) % 3000 - 500);
      expect(a.bordo).toBeGreaterThanOrEqual(-1e-9); expect(a.bordo).toBeLessThanOrEqual(Math.min(LARGA_M, LUNGA_M) / 2);
      expect(a.tinta).toBeGreaterThanOrEqual(0); expect(a.tinta).toBeLessThan(1);
    }
  });
});
