import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { World } from "../src/core/world";
import { Greggi, type DatiGreggi, type TerrenoPascolo } from "../src/core/greggi";
import datiJson from "../data/greggi/eta_regia.json";

const dati = datiJson as unknown as DatiGreggi;
// mappa 100×100 celle tutta prato asciutto; un pascolo piccolo 10×10 celle (0,04 ha): d'estate l'erba non basta a un cavallo
const N = 100, t: TerrenoPascolo = { n: N, veg: new Uint8Array(N * N).fill(1), acquaMm: new Uint16Array(N * N) };
const piccolo: [number, number][] = [[10, 10], [20, 10], [20, 20], [10, 20]];

describe("allevamento dei cavalli (DECISO utente 2026-12-22)", () => {
  it("con un solo cavallo adulto non nasce nessun puledro", () => {
    const G = new Greggi(dati, 1), g = G.aggiungi("cavallo", 1, 0, [5, 5]);
    G.impostaZona(g.id, [[0, 0], [90, 0], [90, 90], [0, 90]]);
    for (let anno = 0; anno < 10; anno++) for (let m = 0; m < 12; m++) G.passoMese(m, t);
    expect(g.giovani).toBe(0);
  });
  it("d'estate, se l'erba non basta, cavalli e buoi hanno il fieno; le pecore no", () => {
    const G = new Greggi(dati, 2);
    const c = G.aggiungi("cavallo", 4, 0, [5, 5]), p = G.aggiungi("pecora", 4, 0, [5, 5]);
    G.impostaZona(c.id, piccolo); G.impostaZona(p.id, piccolo);
    const dati_: Record<number, number> = {};
    G.passoMese(6, t, () => 0, (g, kg) => { dati_[g.id] = kg; return kg; });
    expect(dati_[c.id]).toBeGreaterThan(0);
    expect(dati_[p.id]).toBeUndefined();
    expect(c.quotaCibo).toBe(1);
  });
  it("d'estate le greggi chiedono al pascolo meno che negli altri mesi, e bastano pochi ettari senza fieno", () => {
    const L = dati.estateLibera!, G = new Greggi(dati, 3), c = G.aggiungi("cavallo", 6, 0, [5, 5]);
    expect(G.fabbisognoKg(c, 6)).toBeCloseTo(G.fabbisognoKg(c, 3) * L.quotaPascolo);
    G.impostaZona(c.id, [[0, 0], [80, 0], [80, 80], [0, 80]]); // 2,56 ha
    for (const mese of L.mesi) {
      const e = G.passoMese(mese, t, () => 1, (_g, kg) => kg);
      expect(c.quotaCibo).toBe(1); expect(e.fienoUsatoKg).toBe(0);
    }
  });
  it("d'inverno il fieno va prima ai cavalli, e a gennaio resta anche quello di febbraio", () => {
    const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
    const w = new World(expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), ETA_REGIA, 1);
    const G = w.greggi!, c = G.greggi.find((g) => g.specie === "cavallo")!;
    const interno = w as unknown as { greggiMese: number; avanzaGreggi(): void };
    // pascolo piccolo per tutti: d'inverno serve fieno, e quello che c'è non basta
    for (const g of G.greggi) G.impostaZona(g.id, piccolo);
    interno.greggiMese = -1; w.economia!.fienoKg = 6000;
    interno.avanzaGreggi();
    expect(c.quotaCibo).toBeGreaterThan(0.95);
    expect(G.greggi.filter((g) => g !== c).some((g) => g.quotaCibo < 0.9)).toBe(true);
    interno.avanzaGreggi(); // febbraio: altrove il fieno è finito, per i cavalli è rimasto
    expect(c.quotaCibo).toBeGreaterThan(0.85);
  });
  it("i pascoli di partenza bastano: buoi, cavalli, capre, maiali e asini hanno l'erba dei mesi magri, le pecore la media dell'anno quasi intera", () => {
    const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
    const w = new World(expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), ETA_REGIA, 1);
    const G = w.greggi!, terreno = { n: w.size, veg: w.veg, acquaMm: w.water };
    const media = (mesi: number[]) => mesi.reduce((a, m) => a + dati.pascoloKgHaGiorno[m], 0) / mesi.length;
    for (const g of G.greggi) {
      const bisogno = (g.adulti + g.giovani * 0.5) * dati.specie[g.specie].pascoloKgGiorno;
      const quota = (G.ettariPascolo(g, terreno) * media(g.specie === "pecora" ? dati.pascoloKgHaGiorno.map((_, m) => m) : dati.mesiMagri!)) / bisogno;
      expect(quota, g.specie).toBeGreaterThan(g.specie === "pecora" ? 0.85 : 0.95);
    }
  });
});
