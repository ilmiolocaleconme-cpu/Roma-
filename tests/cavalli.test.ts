import { describe, expect, it } from "vitest";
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
});
