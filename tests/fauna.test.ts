import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { Fauna, SPECIE_FAUNA, type DatiFauna, type TerrenoFauna } from "../src/core/fauna";
import datiJson from "../data/fauna/eta_regia.json";

const dati = datiJson as unknown as DatiFauna;
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const T: TerrenoFauna = { n: grid.size, cellCm: grid.cellCm, veg: grid.veg };

/** zona con più capi della specie */
function piena(F: Fauna, k: (typeof SPECIE_FAUNA)[number]): number {
  let m = 0; for (let z = 1; z < F.nz * F.nz; z++) if (F.inZona(z, k) > F.inZona(m, k)) m = z;
  return m;
}

describe("fauna selvatica", () => {
  it("all'inizio i numeri sulla mappa di 3 km stanno nelle densità vere", () => {
    const F = Fauna.iniziale(dati, T, 1);
    const atteso: Record<string, [number, number]> = { capriolo: [35, 140], cinghiale: [15, 70], cervo: [7, 35], lepre: [10, 60], volpe: [3, 15] };
    for (const k of SPECIE_FAUNA) {
      const n = F.totale(k);
      expect(n, k).toBeGreaterThanOrEqual(atteso[k][0]); expect(n, k).toBeLessThanOrEqual(atteso[k][1]);
    }
    expect(Fauna.iniziale(dati, T, 1).impronta()).toBe(F.impronta());
  });

  it("senza disturbo restano stabili per 10 anni, i lupi in media non cambiano le perdite delle greggi", () => {
    const F = Fauna.iniziale(dati, T, 2);
    const t0 = Object.fromEntries(SPECIE_FAUNA.map((k) => [k, F.totale(k)]));
    let fattore = 0;
    for (let m = 0; m < 120; m++) fattore += F.passoMese(m % 12, T).fattoreLupi;
    for (const k of SPECIE_FAUNA) {
      expect(F.totale(k), k).toBeGreaterThan(t0[k] * 0.5 - 4); // la volpe è una decina: oscilla
      expect(F.totale(k), k).toBeLessThan(t0[k] * 1.6 + 5);
    }
    expect(fattore / 120).toBeGreaterThan(0.6); expect(fattore / 120).toBeLessThan(1.6);
  });

  it("la caccia svuota una zona, che si ripopola dalle vicine e dai bordi", () => {
    const F = Fauna.iniziale(dati, T, 3);
    const z = piena(F, "capriolo");
    const prima = F.inZona(z, "capriolo");
    expect(prima).toBeGreaterThan(0);
    let carne = 0, pelli = 0;
    for (let m = 0; m < 6; m++) { const c = F.caccia(z, null, 40); carne += c.carneKg; pelli += c.pelli; F.passoMese((m + 9) % 12, T); }
    expect(carne).toBeGreaterThan(0); expect(pelli).toBeGreaterThan(0);
    expect(F.inZona(z, "capriolo")).toBeLessThan(prima);
    const dopoCaccia = F.inZona(z, "capriolo");
    for (let m = 0; m < 36; m++) F.passoMese((m + 3) % 12, T);
    expect(F.inZona(z, "capriolo")).toBeGreaterThan(dopoCaccia);
  });

  it("il villaggio allontana gli animali e i campi vicini al bosco vengono mangiati", () => {
    const F = Fauna.iniziale(dati, T, 4);
    const Z = F.nz * F.nz, disturbo = new Float32Array(Z), campiHa = new Float32Array(Z);
    const z = piena(F, "cinghiale");
    disturbo[z] = 1; campiHa[z] = 2;
    const prima = SPECIE_FAUNA.reduce((a, k) => a + F.inZona(z, k), 0);
    let danno = 0;
    for (let m = 0; m < 12; m++) danno += F.passoMese(m, T, { disturbo, campiHa }).dannoTotaleKg;
    const dopo = SPECIE_FAUNA.reduce((a, k) => a + F.inZona(z, k), 0);
    expect(dopo).toBeLessThan(prima * 0.5);
    expect(danno).toBeGreaterThan(0);
  });

  it("salvataggio: stessa impronta e stesso futuro", () => {
    const F = Fauna.iniziale(dati, T, 5);
    for (let m = 0; m < 7; m++) F.passoMese(m, T);
    F.caccia(10, "cinghiale", 20);
    const G = Fauna.deserializza(JSON.parse(JSON.stringify(F.serializza())), dati, T);
    expect(G.impronta()).toBe(F.impronta());
    for (let m = 7; m < 19; m++) { F.passoMese(m % 12, T); G.passoMese(m % 12, T); }
    expect(G.impronta()).toBe(F.impronta());
  });

  it("campione per il disegno: vicino, sul suo habitat, stabile, al massimo max", () => {
    const F = Fauna.iniziale(dati, T, 6);
    const c = T.n / 2, r = 300;
    const a = F.campione(c, c, r, 60, T), b = F.campione(c, c, r, 60, T);
    expect(a.n).toBeGreaterThan(0); expect(a.n).toBeLessThanOrEqual(60);
    expect(Array.from(b.x)).toEqual(Array.from(a.x));
    let sulPosto = 0;
    for (let i = 0; i < a.n; i++) {
      expect(Math.hypot(a.x[i] - c, a.y[i] - c)).toBeLessThanOrEqual(r);
      const k = SPECIE_FAUNA[a.specie[i]], v = T.veg[a.y[i] * T.n + a.x[i]];
      const h = dati.specie[k].habitat as Record<string, number>;
      if ((h[["", "prato", "macchia", "bosco", "canneto"][v]] ?? 0) >= 0.5) sulPosto++;
    }
    expect(sulPosto / a.n).toBeGreaterThan(0.8);
  });
});
