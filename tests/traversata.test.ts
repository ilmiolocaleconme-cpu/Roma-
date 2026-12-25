// Come si vede passare una carovana in chiatta, e la strada che evita i fiumi larghi.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { ETA_REGIA } from "../src/core/era";
import { Percorso, Territorio, type PaccoLargo, type PaccoTerritorio } from "../src/core/territorio";
import { avantiChiatta, CHIATTA_M, gruppoDi, inTraversata, mezzoChiatta, passaggiStrade, type Passo } from "../src/core/traversata";

const via = new Percorso("prova", [0, 0, 0, 100, 0, 200, 0, 400]); // il fiume sta fra 100 e 200 m
const P: Passo = { via, sDa: 100, sA: 200, verso: 1, da: { x: 0, z: 100 }, a: { x: 0, z: 200 }, fila: 25 };
const ASINI = Array.from({ length: 5 }, (_, i) => ({ dietro: 1 + i * 4.8, lato: 0 })), N = 3, CORSE = 2 * N - 1;
const posto = (k: number): [number, number] => [0.2 - (k >> 1) * 2.4, k % 2 ? 0.75 : -0.75];

describe("la carovana passa a gruppi", () => {
  it("nessuno sta sull'acqua se non è sopra la chiatta, e non più di due asini insieme", () => {
    const o = { x: 0, z: 0, dir: 0 };
    for (let x = 0; x < CORSE; x += 0.01) {
      const b = mezzoChiatta(P.da, P.a, avantiChiatta(x)); let sopra = 0;
      ASINI.forEach((a, i) => {
        const g = gruppoDi(i, 5, N), primo = ASINI.findIndex((_, k) => gruppoDi(k, 5, N) === g);
        inTraversata(P, x, g, a, posto(i - primo), o);
        if (o.z > 101 && o.z < 199) { sopra++; expect(Math.abs(o.z - b.z)).toBeLessThan(CHIATTA_M.lunga / 2); }
      });
      expect(sopra).toBeLessThanOrEqual(ETA_REGIA.chiatte!.corsa.asini);
    }
  });
  it("si muovono senza salti e alla fine la fila è tutta di là, nello stesso ordine", () => {
    ASINI.forEach((a, i) => {
      const g = gruppoDi(i, 5, N), o = { x: 0, z: 0, dir: 0 }; let z0 = NaN;
      for (let x = 0; x < CORSE; x += 0.005) { inTraversata(P, x, g, a, posto(i % 2), o); if (!Number.isNaN(z0)) expect(Math.abs(o.z - z0)).toBeLessThan(2.5); z0 = o.z; }
      expect(o.z).toBeCloseTo(200 + 25 - a.dietro, 1);
    });
  });
  it("la chiatta fa avanti e indietro", () => {
    expect([0, 0.99, 1, 1.99, 2, 2.99].map((x) => Math.round(avantiChiatta(x)))).toEqual([0, 1, 1, 0, 0, 1]);
  });
});

describe("fiumi larghi", () => {
  let T: Territorio;
  beforeAll(async () => {
    const leggi = (f: string) => JSON.parse(readFileSync(`public/territorio/${f}.json`, "utf8"));
    T = await (await Territorio.leggi(leggi("roma_veio") as PaccoTerritorio)).allarga(leggi("tirreno") as PaccoLargo);
  });
  it("le strade incontrano Tevere e Aniene: lì c'è una chiatta, sui fossi no", () => {
    const p = passaggiStrade(T, ETA_REGIA.chiatte!.larghezzaFiumeM);
    expect(p.map((q) => T.strade[q.via].nome)).toEqual(["Via di Veio", "Via del sale, verso Fidene"]);
    for (const q of p) for (const r of [q.a, q.b]) expect(T.acqua(r.x, r.z)!.d).toBeLessThan(3);
  });
  it("il punto del fiume nel nucleo è quello vero della strada", () => {
    const F = passaggiStrade(T, 20)[0], v = T.strade[0].lunghezza, m = T.strade.find((s) => s.nome.startsWith("Via delle miniere"))!.lunghezza, C = ETA_REGIA.filiera!.commercio;
    expect(C.viaggio.quotaFiume).toBeCloseTo((F.s0 + F.s1) / 2 / v, 1); expect(C.metalli!.viaggio.quotaFiume).toBeCloseTo((F.s0 + F.s1) / 2 / (v + m), 1);
  });
  it("dalla riva ovest si va a Veio senza toccare il Tevere", () => {
    const meta = T.strade[0].punto(passaggiStrade(T, 20)[0].s1 + 500), p = T.stradaLibera({ x: -1500, z: -700 }, meta, 20)!, r = new Percorso("", p), o = { x: 0, z: 0, dir: 0 };
    expect(r.lunghezza).toBeLessThan(12000);
    for (let s = 0; s < r.lunghezza; s += 10) { r.punto(s, o); const w = T.acqua(o.x, o.z); expect(!w || w.larg <= 20 || w.d > 0).toBe(true); }
  });
});
