import { describe, expect, it } from "vitest";
import { AnimaliLavoro, type DatiAnimaliLavoro } from "../src/core/animali_lavoro";
import datiJson from "../data/animali_lavoro/eta_regia.json";
import economia from "../data/economia/eta_regia.json";

const dati = datiJson as unknown as DatiAnimaliLavoro;
const T = (economia as unknown as { lavoro: { trasporto: { oreLavoro: number; fattorePercorso: number; velocitaMh: number; caricoLegnaKg: number } } }).lavoro.trasporto;

describe("animali da lavoro", () => {
  it("non si assegnano più capi di quelli che ci sono, contando gli altri posti", () => {
    const A = new AnimaliLavoro(dati);
    expect(A.assegna(1, "bue", 4, 6)).toBe(4);
    expect(A.assegna(2, "bue", 4, 6)).toBe(2);
    expect(A.alLavoro("bue")).toBe(6);
    A.adegua({ bue: 3 }); // morti 3 buoi: si accorcia prima la squadra più grande
    expect(A.alLavoro("bue")).toBe(3);
    expect(A.assegnati.get(1)!.bue).toBe(1);
  });

  it("una coppia di buoi ara uno iugero al giorno: 3 volte la zappa (12 giornate/ha)", () => {
    const A = new AnimaliLavoro(dati);
    A.assegna(1, "bue", 4, 6);
    expect(A.araturaHaGiorno(1, 10)).toBeCloseTo(0.5);
    expect(A.personeAratura(1, 10)).toBe(2);
    expect(A.araturaHaGiorno(1, 1)).toBeCloseTo(0.25); // un solo bifolco: una coppia
    expect(A.araturaHaGiorno(1, 1) / 1).toBeGreaterThan((1 / 12) * 2.5); // per persona, molto più della zappa
  });

  it("a 1 km un bue a strascico e un asino portano molto più di una persona a spalla", () => {
    const A = new AnimaliLavoro(dati);
    A.assegna(1, "bue", 1, 6); A.assegna(2, "asino", 3, 4);
    const spalla = T.caricoLegnaKg * (T.oreLavoro * T.velocitaMh) / (2 * 1000 * T.fattorePercorso);
    const bue = A.trasportoGiorno(1, 1000, 1, T), asini = A.trasportoGiorno(2, 1000, 1, T);
    expect(bue.persone).toBe(1); expect(asini.persone).toBe(1);
    expect(bue.kg).toBeGreaterThan(spalla * 5);
    expect(asini.kg).toBeGreaterThan(spalla * 5);
  });

  it("i cavalli portano merce solo se la scelta lo permette", () => {
    const A = new AnimaliLavoro(dati);
    A.assegna(1, "cavallo", 2, 2);
    expect(A.trasportoGiorno(1, 500, 2, T).kg).toBe(0);
    A.cavalliDaSoma = true;
    expect(A.trasportoGiorno(1, 500, 2, T).kg).toBeGreaterThan(0);
  });

  it("salvataggio e cibo in più", () => {
    const A = new AnimaliLavoro(dati);
    A.assegna(3, "bue", 2, 6); A.assegna(5, "asino", 1, 4);
    const B = AnimaliLavoro.deserializza(dati, JSON.parse(JSON.stringify(A.serializza())));
    expect(B.impronta()).toBe(A.impronta());
    expect(A.ciboInPiuMeseKg({ bue: 11, asino: 6, cavallo: 9 })).toBeCloseTo((2 * 11 + 6) * 0.5 * 22);
  });
});
