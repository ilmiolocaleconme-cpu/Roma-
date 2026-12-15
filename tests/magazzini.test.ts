// Totali dei magazzini: legna nelle legnaie, in catasta all'aperto e oltre la catasta.
import { describe, expect, it } from "vitest";
import { Economia, type EconomiaDati } from "../src/core/economy";
import datiEtaRegia from "../data/economia/eta_regia.json";

const D = datiEtaRegia as unknown as EconomiaDati;
const perdita = (legna: number, legnaia = 0) => {
  const e = Economia.nuova({ ...D, inizio: { ...D.inizio, campiSeminati: undefined } }, 40);
  e.capienzaEdifici = { ciboKg: 0, moltiplicatorePerditeCibo: 1, legnaKg: legnaia, moltiplicatorePerditeLegna: 0.4 };
  e.granaio.legna = legna;
  return e.step().perditeKg.legna;
};

describe("magazzini della legna", () => {
  it("oltre la catasta all'aperto la legna si rovina più in fretta; la legnaia la protegge", () => {
    const cap = D.magazzini.catastaApertaKg!;
    const dentro = perdita(cap), doppio = perdita(cap * 2);
    // il doppio di legna, ma la metà oltre la catasta si rovina 3 volte: circa 4 volte le perdite (più quelle delle case, uguali)
    expect(doppio).toBeGreaterThan(dentro * 3);
    expect(perdita(cap, cap)).toBeLessThan(dentro * 0.6);
  });
  it("il riassunto dice dove sta la legna", () => {
    const e = Economia.nuova(D, 41);
    e.capienzaEdifici = { ciboKg: 0, moltiplicatorePerditeCibo: 1, legnaKg: 15000, moltiplicatorePerditeLegna: 0.4 };
    e.granaio.legna = 200000;
    const L = e.legnaComune();
    expect(L).toMatchObject({ coperta: 15000, aperta: D.magazzini.catastaApertaKg, oltre: 200000 - 15000 - D.magazzini.catastaApertaKg! });
  });
});
