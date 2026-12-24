// BB-02 (Bridge Builder): quanto regge un ponte di legno. Modello di gioco, non calcolo per ponti veri.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase, SOIL } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { analizzaSito, type ContestoSito, type Suolo } from "../src/core/ponti_sito";
import { calcolaPonte, CLASSI, luceMassimaCm, type Classe, type ProgettoPonte, type Prova, type Verifica } from "../src/core/ponti_solver";

const D = ETA_REGIA.ponti!.calcolo;

/** n campate uguali, largo 4 m, quattro travi da 28 cm, file di tre pali da 30 cm con le croci */
function ponte(luceCm: number, n = 4, suolo: Suolo = "sabbia", altro: Partial<ProgettoPonte> = {}): ProgettoPonte {
  return { larghezzaCm: 400, campateCm: Array(n).fill(luceCm), travi: { numero: 4, diametroCm: 28 }, traversaCm: 30, pianoCm: 10, controventi: true,
    file: Array.from({ length: n - 1 }, () => ({ pali: 3, diametroCm: 30, altezzaCm: 550, infissoCm: 300, suolo })), ...altro };
}
const trova = (v: Verifica[], p: Prova) => v.find((x) => x.prova === p)!;

describe("BB-02: portata del ponte", () => {
  it("trave: stesso risultato del conto a mano", () => {
    // campata 5 m, una trave ogni metro. Tavole 1×0,10 m e trave da 28 cm a 800 kg/m³; colonna 400 kg/m²
    const trave = (Math.PI * 0.28 ** 2) / 4, q = ((0.1 + trave) * 800 + 400) * 9.81 / 1000; // kN/m
    const M = (q * 5 * 5) / 8, W = (Math.PI * 0.28 ** 3) / 32, resiste = 24000 * W; // kNm
    const v = trova(calcolaPonte(ponte(500), D).classi.colonna.verifiche, "flessioneTrave");
    expect(v.carico).toBeCloseTo(M, 9);
    expect(v.portata).toBeCloseTo(resiste, 9);
    expect(v.U).toBeCloseTo((M * 1.5) / resiste, 9);
    // carro: 1600 kg nel mezzo, metà sulla trave più carica → P·L/4
    const c = trova(calcolaPonte(ponte(500), D).classi.carro.verifiche, "flessioneTrave");
    expect(c.carico).toBeCloseTo((((0.1 + trave) * 800 * 9.81) / 1000 * 25) / 8 + (800 * 9.81 / 1000) * 5 / 4, 9);
  });

  it("palo: portanza uguale al conto a mano, col suolo giusto", () => {
    const v = trova(calcolaPonte(ponte(500), D).classi.aPiedi.verifiche, "portanzaPalo");
    expect(v.portata).toBeCloseTo(Math.PI * 0.3 * 3 * 40 + ((Math.PI * 0.09) / 4) * 3000, 6);
    expect(v.sicurezza).toBe(2);
  });

  it("la luce decide: 5-6 m stabile, 7 con limiti, 8 a rischio, 9 cede sotto una colonna fitta", () => {
    const v = [500, 600, 700, 800, 900].map((l) => calcolaPonte(ponte(l), D).classi.colonna.verdetto);
    expect(v).toEqual(["stabile", "stabile", "conLimiti", "aRischio", "nonRegge"]);
  });

  it("più luce, più carico o legno più consumato non migliorano mai nessuna verifica", () => {
    const U = (p: ProgettoPonte, c: Classe = "colonna") => calcolaPonte(p, D).classi[c].verifiche.map((v) => v.U);
    const nonScende = (a: number[], b: number[]) => a.forEach((u, i) => expect(b[i]).toBeGreaterThanOrEqual(u));
    for (let l = 300; l < 1200; l += 100) nonScende(U(ponte(l)), U(ponte(l + 100)));
    nonScende(U(ponte(600), "aPiedi"), U(ponte(600), "bestiame"));
    nonScende(U(ponte(600), "bestiame"), U(ponte(600), "colonna"));
    for (let k = 100; k > 0; k -= 20) nonScende(U(ponte(600, 4, "sabbia", { condizione: k })), U(ponte(600, 4, "sabbia", { condizione: k - 20 })));
  });

  it("BB-T03: fondazione incompatibile rifiutata col motivo", () => {
    const tufo = calcolaPonte(ponte(500, 4, "tufo"), D);
    expect(tufo.ammesse).toEqual([]);
    expect(tufo.classi.aPiedi.peggiore.prova).toBe("portanzaPalo");
    expect(tufo.classi.aPiedi.causa).toContain("appoggio di pietra");
    expect([tufo.portataMezzoKg, tufo.portataFollaKgM2]).toEqual([0, 0]);
    // nel fango il ponte che sulla sabbia è stabile non regge, e la colpa è del letto del fiume
    const fango = calcolaPonte(ponte(500, 4, "fango"), D);
    expect(fango.classi.colonna.verdetto).toBe("nonRegge");
    expect(fango.classi.colonna.causa).toContain("letto del fiume");
  });

  it("BB-T04: campata non sicura segnalata, con la luce che andrebbe bene", () => {
    const lungo = ponte(900), r = calcolaPonte(lungo, D).classi.colonna;
    expect(r.causa).toMatch(/^campata 1: le travi si piegano troppo/);
    const l = luceMassimaCm(lungo, D, "colonna");
    expect(l).toBe(700);
    expect(calcolaPonte(ponte(l), D).ammesse).toContain("colonna");
    expect(calcolaPonte(ponte(l + 50), D).ammesse).not.toContain("colonna");
  });

  it("BB-T09: il ponte consumato perde classi, prima le più pesanti", () => {
    const p = (condizione: number) => calcolaPonte(ponte(700, 4, "sabbia", { condizione }), D).ammesse;
    expect(p(100)).toEqual(CLASSI);
    expect(p(40)).not.toContain("colonna");
    expect(p(40)).toContain("aPiedi");
    for (let k = 100; k > 0; k -= 10) for (const c of p(k - 10)) expect(p(k)).toContain(c);
  });

  it("portata dichiarata: a quel peso U è 1, appena sopra non più", () => {
    const p = ponte(700), r = calcolaPonte(p, D), C = D.carichi.carro;
    const con = (kg: number) => calcolaPonte(p, { ...D, carichi: { ...D.carichi, carro: { ...C, kgInMezzo: kg, kgRuota: (C.kgRuota! / C.kgInMezzo!) * kg } } }).classi.carro.peggiore.U;
    expect(con(r.portataMezzoKg)).toBeLessThanOrEqual(1);
    expect(con(r.portataMezzoKg + 2)).toBeGreaterThan(1);
    const folla = (kgM2: number) => calcolaPonte(p, { ...D, carichi: { ...D.carichi, colonna: { nome: "", kgM2 } } }).classi.colonna.peggiore.U;
    expect(folla(r.portataFollaKgM2)).toBeLessThanOrEqual(1);
    expect(folla(r.portataFollaKgM2 + 2)).toBeGreaterThan(1);
  });

  it("conta la campata peggiore, non la media; le croci aiutano i pali", () => {
    const p = ponte(500); p.campateCm = [500, 500, 900, 500];
    const r = calcolaPonte(p, D).classi.colonna;
    expect(r.peggiore.dove).toEqual({ campata: 2 });
    expect(r.causa).toContain("campata 3");
    const senza = calcolaPonte(ponte(500, 4, "sabbia", { controventi: false }), D).classi.colonna.verifiche, con = calcolaPonte(ponte(500), D).classi.colonna.verifiche;
    for (const q of ["stabilitaLaterale", "compressionePalo"] as const) expect(trova(senza, q).U).toBeGreaterThan(trova(con, q).U);
  });

  it("la deformazione limita ma non rompe mai", () => {
    const v = calcolaPonte(ponte(1500), D).classi.colonna.verifiche.filter((x) => x.prova === "deformazione");
    expect(v.every((x) => x.U > 1 && !x.cede)).toBe(true);
  });

  it("stesso progetto = stesso esito, progetto non toccato, progetti sbagliati rifiutati", () => {
    const p = ponte(600), copia = structuredClone(p);
    expect(calcolaPonte(p, D)).toEqual(calcolaPonte(p, D));
    expect(p).toEqual(copia);
    expect(() => calcolaPonte({ ...p, campateCm: [] }, D)).toThrow("campate");
    expect(() => calcolaPonte({ ...p, file: [] }, D)).toThrow("file di pali");
    expect(() => calcolaPonte({ ...p, larghezzaCm: NaN }, D)).toThrow("Misure");
    expect(() => calcolaPonte({ ...p, condizione: 101 }, D)).toThrow("Condizione");
    // una sola campata: niente pali
    expect(calcolaPonte({ ...ponte(500, 1) }, D).ammesse).toEqual(CLASSI);
  });
});

describe("BB-02 sul luogo letto da BB-03", () => {
  it("passaggio diretto sul Tevere (39 m): otto campate reggono tutti i passaggi", () => {
    const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
    const g = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), S = ETA_REGIA.ponti!.sito;
    const c: ContestoSito = { size: g.size, cellCm: g.cellCm, height: g.height, baseHeight: g.height, water: g.water, soil: g.soil,
      river: Uint8Array.from(g.water, (w) => (w >= 1500 ? 1 : 0)), livelliCm: ETA_REGIA.acqua.livelloTevereCm };
    const r = analizzaSito(c, S, [604, 712], [587, 702]), n = 8, luce = r.lunghezzaCm / n;
    const file = Array.from({ length: n - 1 }, (_, k) => {
      const d = (k + 1) * luce, q = r.profilo.reduce((a, b) => (Math.abs(b.distCm - d) < Math.abs(a.distCm - d) ? b : a));
      return { pali: 3, diametroCm: 30, altezzaCm: r.pianoMinCm - q.quotaCm, infissoCm: S.pali[q.suolo]!, suolo: q.suolo };
    });
    const e = calcolaPonte({ ...ponte(luce, n), file }, D);
    expect(e.ammesse).toEqual(CLASSI);
    expect(CLASSI.every((k) => e.classi[k].verdetto === "stabile")).toBe(true);
    expect(SOIL).toContain(file[0].suolo);
  });
});
