import { describe, it, expect } from "vitest";
import {
  aggiungiAttrezzi, controllaDati, efficienza, efficienzaAttrezzi, lavora, mestieriAperti, pezziInteri, puoFarlo, ripara, usuraAttrezzi, vincoliPosto,
  type MestieriDati,
} from "../src/core/mestieri";
import datiJson from "../data/mestieri/eta_regia.json";

const D = datiJson as unknown as MestieriDati;
const base = { esperienza: 50, luogoOk: true };

describe("dati dei mestieri", () => {
  it("sono coerenti", () => { expect(controllaDati(D)).toEqual([]); });
  it("ci sono tutti i mestieri confermati dall'utente", () => {
    for (const m of ["lavoroDiCasa", "fabbro", "carbonaio", "vasaio", "conciatore", "carpentiere", "tintore"]) expect(D.mestieri[m], m).toBeTruthy();
  });
  it("il lavoro di casa lo fanno donne e anziani, non gli uomini", () => {
    expect(puoFarlo(D, "lavoroDiCasa", "donne")).toBe(true);
    expect(puoFarlo(D, "lavoroDiCasa", "uomini")).toBe(false);
  });
});

describe("lavora", () => {
  it("le giornate limitano il lavoro e le scorte non cambiano", () => {
    const scorte = { lana: 100 };
    const e = lavora(D, "lavoroDiCasa", "filare", { ...base, giornate: 12, scorte });
    const eff = efficienza(D, "lavoroDiCasa", 50);
    expect(e.limite).toBe("giornate");
    expect(e.prodotti.filato).toBeCloseTo(eff, 6);
    expect(e.consumati.lana).toBeCloseTo(1.2 * eff, 6);
    expect(scorte.lana).toBe(100);
  });
  it("la materia che manca ferma il lavoro e le giornate avanzano", () => {
    const e = lavora(D, "fabbro", "zappa", { ...base, giornate: 100, scorte: { ferro: 2.6, carbone: 1000 } });
    expect(e.limite).toBe("materia:ferro");
    expect(e.lotti).toBeCloseTo(2, 6);
    expect(e.giornateUsate).toBeLessThan(100);
  });
  it("senza capanna integra o fucina non si lavora", () => {
    const e = lavora(D, "fabbro", "zappa", { ...base, luogoOk: false, giornate: 10, scorte: { ferro: 10, carbone: 100 } });
    expect(e.lotti).toBe(0); expect(e.limite).toBe("luogo");
  });
  it("l'esperto rende più del novizio, in casa si rende meno che in bottega", () => {
    expect(efficienza(D, "fabbro", 100)).toBeGreaterThan(efficienza(D, "fabbro", 0));
    expect(efficienza(D, "lavoroDiCasa", 50)).toBeLessThan(efficienza(D, "vasaio", 50));
  });
  it("la concia ha mesi di attesa", () => {
    expect(lavora(D, "conciatore", "cuoioBovino", { ...base, giornate: 3, scorte: { pelliBovine: 30, corteccia: 30 } }).prontiTraGiorni).toBeGreaterThanOrEqual(90);
  });
  it("l'ordine del giocatore ferma il lavoro", () => {
    const e = lavora(D, "carpentiere", "giogo", { ...base, giornate: 100, scorte: { legnoDuro: 1000, corda: 10 }, lottiMax: 3 });
    expect(e.limite).toBe("ordine"); expect(e.lotti).toBe(3);
  });
  it("i pezzi si consegnano interi e il resto resta avviato", () => {
    const a = pezziInteri(D, { zappa: 1.6 });
    expect(a.consegnati.zappa).toBe(1);
    const b = pezziInteri(D, { zappa: 0.5 }, a.avviato);
    expect(b.consegnati.zappa).toBe(1); // 0,6 avviata + 0,5 = un altro pezzo intero
    expect(pezziInteri(D, { cuoio: 1.5 }).consegnati.cuoio).toBe(1.5);
  });
});

describe("attrezzi", () => {
  it("senza attrezzi si lavora a metà, consumati rendono meno, nuovi a pieno", () => {
    expect(efficienzaAttrezzi(D, "bosco", {}, 10)).toBeCloseTo(D.attrezzi.efficienzaSenza, 6);
    expect(efficienzaAttrezzi(D, "bosco", { ascia: { n: 10, stato: 1 } }, 10)).toBeCloseTo(1, 6);
    expect(efficienzaAttrezzi(D, "bosco", { ascia: { n: 10, stato: 0.5 } }, 10)).toBeLessThan(1);
    expect(efficienzaAttrezzi(D, "pascolo", {}, 10)).toBe(1);
  });
  it("si consumano col lavoro e il fabbro li ripara", () => {
    let p = usuraAttrezzi(D, { zappa: { n: 10, stato: 1 } }, { campo: 1000 });
    expect(p.zappa.stato).toBeCloseTo(1 - 0.003 * 100, 6);
    const r = ripara(D, p, { ...base, giornate: 100, scorte: { ferro: 100, carbone: 1000 } });
    expect(r.parco.zappa.stato).toBeCloseTo(1, 6);
    expect(r.limite).toBe("ordine");
    expect(r.consumati.carbone).toBeGreaterThan(0);
    p = aggiungiAttrezzi({ zappa: { n: 1, stato: 0 } }, "zappa", 1);
    expect(p.zappa).toEqual({ n: 2, stato: 0.5 });
  });
  it("gli attrezzi a pezzi si buttano", () => {
    const r = ripara(D, { zappa: { n: 4, stato: 0 } }, { ...base, giornate: 10, scorte: { ferro: 10, carbone: 100 } });
    expect(r.parco.zappa.n).toBe(0);
  });
});

describe("posto e sblocchi", () => {
  it("la conceria va a valle, vicino all'acqua e lontano dalle case", () => {
    const buono = { distanzaAcquaM: 10, distanzaCaseM: 100, aValleDelleCase: true };
    expect(vincoliPosto(D, "conciatore", buono).ok).toBe(true);
    expect(vincoliPosto(D, "conciatore", { ...buono, aValleDelleCase: false }).ok).toBe(false);
    expect(vincoliPosto(D, "conciatore", { ...buono, distanzaAcquaM: 500 }).ok).toBe(false);
    expect(vincoliPosto(D, "conciatore", { ...buono, distanzaCaseM: 10 }).motivo).toMatch(/vicino alle case/);
  });
  it("il vasaio al tornio si apre dopo i vasi fatti in casa", () => {
    expect(mestieriAperti(D, {})).not.toContain("vasaio");
    expect(mestieriAperti(D, { "lavoroDiCasa.vasiImpasto": 300 })).toContain("vasaio");
  });
});
