import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Greggi, type DatiGreggi, type TerrenoPascolo } from "../src/core/greggi";
import { campiIniziali } from "../src/core/campi_iniziali";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { poligonoInCelle } from "../src/core/poligono";
import { World } from "../src/core/world";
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
  it("con il prato diviso in pezzi, la zona unica va nel pezzo che basta e non in quello più vicino", () => {
    const n = 400, veg = new Uint8Array(n * n).fill(3), z = new Uint8Array(n * n), acqua = new Uint16Array(n * n);
    const prato = (x0: number, x1: number, y1: number) => { for (let y = 0; y < y1; y++) for (let x = x0; x < x1; x++) veg[y * n + x] = 1; };
    prato(0, 80, 80); prato(200, 360, 160); // 2,56 ha vicino, 10,24 ha lontano
    const cerca = (unita: boolean) => campiIniziali(n, 200, z, veg, acqua, { gx: 0, gy: 0 }, [{ coltura: "x", ettari: 4.5, unita }]);
    expect(cerca(false).length).toBe(2);
    const una = cerca(true);
    expect(una.length).toBe(1); expect(una[0].ettariLiberi).toBeGreaterThanOrEqual(4.5);
  });
  it("d'inverno il fieno va prima ai cavalli, e a gennaio resta anche quello di febbraio", () => {
    const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
    const w = new World(expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), ETA_REGIA, 1);
    const G = w.greggi!, c = G.greggi.find((g) => g.specie === "cavallo")!, b = G.greggi.find((g) => g.specie === "bue")!;
    const interno = w as unknown as { greggiMese: number; avanzaGreggi(): void };
    interno.greggiMese = -1; w.economia!.fienoKg = 3000; // il prossimo mese è gennaio; il fieno non basta per tutti
    interno.avanzaGreggi();
    expect(c.quotaCibo).toBeCloseTo(1); expect(b.quotaCibo).toBeLessThan(1);
    interno.avanzaGreggi(); // febbraio
    expect(c.quotaCibo).toBeGreaterThan(0.85);
  });
  it("ogni gregge parte con almeno l'85% del pascolo che le serve, e i pascoli non si sovrappongono", () => {
    const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
    const w = new World(expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), ETA_REGIA, 1);
    const G = w.greggi!, T: TerrenoPascolo = { n: w.size, veg: w.veg, acquaMm: w.water };
    const erbaMedia = G.dati.pascoloKgHaGiorno.reduce((a, b) => a + b, 0) / 12, prese = new Set<number>();
    for (const g of G.greggi) {
      const servono = ((g.adulti + g.giovani * 0.5) * G.dati.specie[g.specie].pascoloKgGiorno) / erbaMedia;
      expect(G.ettariPascolo(g, T) / servono, g.specie).toBeGreaterThan(0.85);
      for (const c of poligonoInCelle(g.zona!, w.size)) { if (prese.has(c)) throw new Error(`pascoli sovrapposti: ${g.specie}`); prese.add(c); }
    }
  });
});
