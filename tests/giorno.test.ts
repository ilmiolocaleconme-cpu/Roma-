import { describe, expect, it } from "vitest";
import { albaTramonto, fattoreLuce, luce, momento, oraDelGiorno, oraDelGiornoNotteVeloce, oreDiLuce, oreLavoro, type GiornoDati } from "../src/core/giorno";
import datiJson from "../data/case/eta_regia.json";

const D = (datiJson as unknown as { giorno: GiornoDati }).giorno;

describe("giorno e notte", () => {
  it("notte come a Roma: ~9 h d'estate, ~15 h d'inverno (decisione 2026-12-11)", () => {
    const giugno = 24 - oreDiLuce(171, D.latitudine), dicembre = 24 - oreDiLuce(354, D.latitudine);
    expect(giugno).toBeGreaterThan(8.6); expect(giugno).toBeLessThan(9.3);
    expect(dicembre).toBeGreaterThan(14.6); expect(dicembre).toBeLessThan(15.3);
    // su una giornata simbolica di 3 minuti: ~1:10 e ~2:00 di notte
    expect((giugno / 24) * 180).toBeGreaterThan(65); expect((dicembre / 24) * 180).toBeLessThan(115);
  });
  it("ora del giorno dentro il passo, momenti nell'ordine giusto", () => {
    expect(oraDelGiorno(0, 1800)).toBe(0); expect(oraDelGiorno(900, 1800)).toBe(12); expect(oraDelGiorno(1800, 1800)).toBe(0);
    const g = 171, { alba, tramonto } = albaTramonto(g, D), ordine: string[] = [];
    for (let h = 0; h < 24; h += 0.25) { const m = momento(h, g, D); if (ordine[ordine.length - 1] !== m) ordine.push(m); }
    expect(ordine).toEqual(["notte", "alba", "giorno", "rientro", "sera", "notte"]);
    expect(momento((alba + tramonto) / 2, g, D)).toBe("giorno");
    expect(momento(tramonto - 0.5, g, D)).toBe("rientro");
  });
  it("luce: 0 di notte, 1 a mezzogiorno, sale all'alba", () => {
    expect(luce(1, 0, D)).toBe(0); expect(luce(12, 0, D)).toBe(1);
    const { alba } = albaTramonto(0, D);
    expect(luce(alba, 0, D)).toBeCloseTo(0.5);
  });
  it("lavoro: d'inverno meno ore, media dell'anno = 1", () => {
    expect(oreLavoro(354, 12, D)).toBeLessThan(oreLavoro(171, 12, D));
    expect(fattoreLuce(354, 12, D)).toBeLessThan(1); expect(fattoreLuce(171, 12, D)).toBeGreaterThan(1);
    let s = 0; for (let p = 0; p < 52; p++) { const a = Math.floor((p * 365) / 52), b = Math.floor(((p + 1) * 365) / 52); s += fattoreLuce(a, b - a, D) * (b - a); }
    expect(s / 365).toBeCloseTo(1, 6);
  });
});

describe("notte più corta (utente 2026-12-22)", () => {
  const D = { latitudine: 41.89, rientroOreFisse: 1, crepuscoloOre: 0.75, notteVeloce: 3, lavoro: { pauseOre: 2, minOre: 6, maxOre: 11 } };
  it("alba e tramonto restano alle ore vere, la notte occupa meno tempo vero", () => {
    for (const g of [172, 355]) {
      const { alba, tramonto } = albaTramonto(g, D);
      const N = 3000;
      let notte = 0, prima = -1;
      for (let t = 0; t < N; t++) {
        const o = oraDelGiornoNotteVeloce(t, N, g, D), dopo = o < alba - 1e-9 ? o + 24 : o; // dopo mezzanotte
        expect(dopo).toBeGreaterThanOrEqual(prima); prima = dopo;
        if (o < alba || o >= tramonto) notte++;
      }
      const quota = notte / N, vera = (24 - (tramonto - alba)) / 24;
      expect(quota).toBeLessThan(vera * 0.6);
      expect(quota).toBeGreaterThan(0.1);
    }
    // la giornata comincia e finisce all'alba (utente 2026-12-23)
    const { alba } = albaTramonto(172, D);
    expect(oraDelGiornoNotteVeloce(0, 100, 172, D)).toBeCloseTo(alba);
    expect(oraDelGiornoNotteVeloce(99999, 100000, 172, D)).toBeCloseTo(alba, 2);
    expect(oraDelGiornoNotteVeloce(50, 100, 172, { ...D, notteVeloce: 1 })).toBeCloseTo(alba + 12);
  });
});
