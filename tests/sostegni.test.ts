import { describe, expect, it } from "vitest";
import dati from "../data/edifici/eta_regia.json";
import { celleImpronta, impronta, preventivo, type EdificiDati } from "../src/core/edifici";
import { pianoSostegno, scegliSostegno } from "../src/core/sostegni";

const D = dati as unknown as EdificiDati, K = D.cantiere.sostegni!, S = 40;
/** pendio che sale di `cm` per cella verso x */
const pendio = (cm: number, tufo = false) => ({ size: S, height: Int32Array.from({ length: S * S }, (_, i) => 2000 + (i % S) * cm), tufo: () => tufo });
const casa = impronta(D.edifici.capanna_ovale, 20, 20, 0); // 3×2 celle: dislivello = 2 celle

describe("sostegni sui pendii", () => {
  it("in piano bastano travi a terra e il terreno non si tocca", () => {
    const s = scegliSostegno(K, "casa", casa, pendio(0))!;
    expect(s.scelto).toBe("appoggio");
    const p = pianoSostegno(K, "appoggio", casa, pendio(0));
    expect(typeof p === "object" && p.terreno.length).toBe(0);
  });
  it("la scelta segue suolo, pendenza e tipo di edificio", () => {
    expect(scegliSostegno(K, "leggero", casa, pendio(40))!.scelto).toBe("pali");
    expect(scegliSostegno(K, "casa", casa, pendio(40))!.scelto).toBe("terrazzoLegno");
    expect(scegliSostegno(K, "casa", casa, pendio(25, true))!.scelto).toBe("pietre");
    expect(scegliSostegno(K, "casa", casa, pendio(60, true))!.scelto).toBe("terrazzoPietra");
    expect(scegliSostegno(K, "pesante", casa, pendio(60))!.voci.map((v) => v.tipo)).not.toContain("pali");
    expect(scegliSostegno(K, "casa", casa, pendio(60))!.voci.map((v) => v.tipo)).not.toContain("roccia");
    expect(scegliSostegno(K, "casa", casa, pendio(200, true))).toBeNull();
  });
  it("pali e pietre lasciano il pendio com'è, il terrazzo tocca l'impronta e al più una fila a monte", () => {
    const c = pendio(40), pali = pianoSostegno(K, "pali", casa, c), t = pianoSostegno(K, "terrazzoLegno", casa, c);
    if (typeof pali === "string" || typeof t === "string") throw new Error("non reggono");
    expect(pali.terreno).toEqual([]);
    expect(pali.quota).toBeGreaterThan(Math.max(...celleImpronta(casa, S).map((i) => c.height[i])));
    for (const [i] of t.terreno) { const x = i % S, y = Math.floor(i / S); expect(x >= casa.x0 - 1 && x <= casa.x0 + casa.w && y >= casa.y0 - 1 && y <= casa.y0 + casa.h).toBe(true); }
  });
  it("il taglio nel tufo scende soltanto e rende pietra", () => {
    const c = pendio(80, true), r = pianoSostegno(K, "roccia", casa, c); if (typeof r === "string") throw new Error(r);
    for (const [i, q] of r.terreno) expect(q).toBeLessThan(c.height[i]);
    expect(r.resaPietraKg).toBeGreaterThan(0);
  });
  it("senza legno si passa al sostegno che ne chiede meno", () => {
    const s = scegliSostegno(K, "casa", casa, pendio(40), { legnaKg: 0 })!;
    expect(s.scelto).toBe("terrazzoPietra"); expect(s.motivo).toContain("legno");
  });
  it("il preventivo mette il sostegno al posto dello spianamento, coi suoi materiali", () => {
    const c = pendio(40), p = pianoSostegno(K, "pali", casa, c); if (typeof p === "string") throw new Error(p);
    const v = preventivo(D, "capanna_ovale", celleImpronta(casa, S), c, { sostegno: p });
    expect(v.fasi[0].nome).toBe("pali di sostegno"); expect(v.fasi.some((f) => f.nome === "spianamento")).toBe(false);
    expect(v.materialiKg.legnoDuro).toBe(900 + p.fase.materiali.legnoDuro!);
  });
  it("la campata poggia alla quota della base", () => {
    const g = impronta(D.edifici.legnaia, 20, 20, 0), c = pendio(20), b = pianoSostegno(K, "pali", g, c); if (typeof b === "string") throw new Error(b);
    const n = pianoSostegno(K, "pali", { ...g, x0: g.x0 - 1, w: 1 }, c, b.quota); expect(typeof n === "object" && n.quota).toBe(b.quota);
  });
});
