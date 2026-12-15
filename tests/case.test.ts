import { describe, expect, it } from "vitest";
import {
  assegnaCase, capanneLibere, capanneServono, daRiparare, fattoreRiposo, incendiFocolari, legnaFocolare, pesoFreddo, distanzaCasaM, dividi, famigliaImmigrata, fattoreNascite, immigrati, personeDi, puoDividersi,
  tiraDivisione, type Capanna, type CaseDati, type FamigliaCasa,
} from "../src/core/case";
import { Rng } from "../src/core/rng";
import datiJson from "../data/case/eta_regia.json";
import edificiJson from "../data/edifici/eta_regia.json";

const D = datiJson as unknown as CaseDati;
const fam = (id: number, u = 1, d = 1, a = 0, b = 2): FamigliaCasa =>
  ({ id, uomini: u, donne: d, anziani: a, bambini: b, scorte: { farro: 1000, fave: 500, legna: 301 }, esperienza: { contadino: 50 } });
const cap = (id: number, x: number, y: number, famiglia?: number, personeMax = 8): Capanna => ({ id, x, y, personeMax, famiglia });

describe("chi abita dove", () => {
  it("chi ha una capanna la tiene; i senza casa prendono le libere in ordine; una capanna per famiglia", () => {
    const a = assegnaCase([fam(1), fam(2), fam(3)], [cap(10, 0, 0, 2), cap(11, 5, 0), cap(12, 9, 0)]);
    expect([...a.entries()].sort()).toEqual([[1, 11], [2, 10], [3, 12]]);
  });
  it("troppe famiglie: le ultime restano senza casa; troppe capanne: le altre restano libere", () => {
    const a = assegnaCase([fam(1), fam(2), fam(3)], [cap(10, 0, 0), cap(11, 5, 0)]);
    expect(a.get(3)).toBeUndefined();
    const caps = [cap(10, 0, 0), cap(11, 5, 0), cap(12, 9, 0)];
    const b = assegnaCase([fam(1)], caps);
    expect(capanneLibere(caps, b).map((c) => c.id)).toEqual([11, 12]);
  });
  it("capanna demolita: la famiglia va nella libera più vicina alla vecchia", () => {
    const vecchie = new Map([[1, { x: 100, y: 100 }]]);
    const a = assegnaCase([fam(1)], [cap(11, 0, 0), cap(12, 98, 103)], vecchie);
    expect(a.get(1)).toBe(12);
  });
  it("famiglia estinta: la sua capanna torna libera; due che dicono la stessa capanna non la condividono", () => {
    const a = assegnaCase([fam(2)], [cap(10, 0, 0, 1)]);
    expect(a.get(2)).toBe(10);
    const b = assegnaCase([fam(1), fam(2)], [{ ...cap(10, 0, 0, 1) }, { ...cap(11, 0, 0, 1) }]);
    expect(new Set(b.values()).size).toBe(2);
  });
  it("stesso ingresso, stesso risultato (ordine delle liste indifferente)", () => {
    const f = [fam(3), fam(1), fam(2)], c = [cap(12, 9, 0), cap(10, 0, 0), cap(11, 5, 0)];
    expect([...assegnaCase(f, c)]).toEqual([...assegnaCase([...f].reverse(), [...c].reverse())]);
  });
});

describe("tetto e crescita", () => {
  it("nascite: piene con posto, ridotte a casa piena, ancora meno senza casa", () => {
    expect(fattoreNascite(5, 8, D)).toBe(1);
    expect(fattoreNascite(8, 8, D)).toBe(D.nascite.casaPiena);
    expect(fattoreNascite(3, null, D)).toBe(D.nascite.senzaCasa);
    expect(D.nascite.senzaCasa).toBeLessThan(D.nascite.casaPiena);
  });
  it("si divide solo chi sta stretto e ha due coppie", () => {
    expect(puoDividersi(fam(1, 2, 2, 1, 3), 8, D)).toBe(true);
    expect(puoDividersi(fam(1, 2, 2, 0, 1), 8, D)).toBe(false); // non è stretta
    expect(puoDividersi(fam(1, 1, 3, 1, 4), 8, D)).toBe(false); // un solo uomo
  });
  it("la divisione non crea né perde persone o kg", () => {
    const f = fam(1, 2, 2, 1, 3), prima = personeDi(f), kg = { ...f.scorte };
    const n = dividi(f, 99, D);
    expect(personeDi(f) + personeDi(n)).toBe(prima);
    for (const r of Object.keys(kg)) expect(f.scorte[r] + n.scorte[r]).toBe(kg[r]);
    expect(n).toMatchObject({ id: 99, uomini: 1, donne: 1, bambini: 0 });
    expect(n.esperienza.contadino).toBeCloseTo(50 * D.divisione.esperienzaPortata);
  });
  it("divisioni e immigrati: deterministici e nei limiti", () => {
    const r1 = new Rng(7), r2 = new Rng(7);
    const s1 = Array.from({ length: 50 }, () => tiraDivisione(1 / 30, D, r1)), s2 = Array.from({ length: 50 }, () => tiraDivisione(1 / 30, D, r2));
    expect(s1).toEqual(s2);
    const r = new Rng(3);
    let arrivati = 0;
    for (let k = 0; k < 300; k++) arrivati += immigrati(5, 1, 1 / 30, D, r); // 10 anni
    expect(arrivati).toBeGreaterThan(10); expect(arrivati).toBeLessThanOrEqual(D.immigrazione.famiglieAnnoMax * 10 * 1.5);
    expect(immigrati(0, 1, 1, D, r)).toBe(0); // niente capanne libere
    expect(immigrati(5, 0.5, 1, D, r)).toBe(0); // fame
    expect(immigrati(1, 1, 10, D, r)).toBe(1); // mai più delle capanne libere
    const f = famigliaImmigrata(5, D, r, ["farro", "fave", "legna"]);
    expect(f.scorte).toEqual({ farro: 0, fave: 0, legna: 0 });
    expect(f.uomini + f.donne).toBeGreaterThanOrEqual(2);
  });
  it("una famiglia di partenza sta in ogni variante di capanna del quartiere", () => {
    // inizio: al massimo 2+2+1+4 = 9 persone; capanne ovale 8, rettangolare 9: una famiglia grande nasce stretta
    const E = edificiJson as unknown as { edifici: Record<string, { funzione: { personeMax?: number } }> };
    expect(E.edifici.capanna_ovale.funzione.personeMax).toBe(8);
    expect(E.edifici.capanna_rettangolare.funzione.personeMax).toBe(9);
  });
});

describe("capanne che servono", () => {
  it("senza casa + coppie pronte − capanne libere, mai sotto zero", () => {
    const f = [fam(1, 2, 2, 1, 3), fam(2), fam(3)], c = [cap(10, 0, 0, 1), cap(11, 5, 0, 2)];
    const a = assegnaCase(f, c);
    expect(capanneServono(f, c, a, D)).toEqual({ senzaCasa: 1, coppiePronte: 1, libere: 0, totale: 2 });
    const c2 = [...c, cap(12, 9, 0), cap(13, 9, 9), cap(14, 0, 9)], a2 = assegnaCase(f, c2);
    expect(capanneServono(f, c2, a2, D)).toMatchObject({ senzaCasa: 0, libere: 2, totale: 0 });
  });
});

describe("cammino da casa", () => {
  it("dal centro della capanna al baricentro della zona, × fattore di percorso", () => {
    expect(distanzaCasaM({ x: 0, y: 0 }, [[30, 40], [30, 40], [30, 40]], 2, 1.3)).toBe(130);
    expect(distanzaCasaM({ x: 0, y: 0 }, undefined, 2, 1.3)).toBeNull();
  });
});

describe("focolare e freddo", () => {
  it("senza casa: più legna e freddo anche con la legna; casa buona: solo la legna che manca", () => {
    expect(legnaFocolare("buono", true, D)).toBe(1);
    expect(legnaFocolare("nessuno", true, D)).toBeGreaterThan(legnaFocolare("danneggiato", true, D));
    expect(legnaFocolare("nessuno", false, D)).toBe(1); // d'estate il focolare serve solo a cucinare
    expect(pesoFreddo("buono", true, 1, D)).toBe(0);
    expect(pesoFreddo("buono", true, 0.4, D)).toBeCloseTo(0.6);
    expect(pesoFreddo("nessuno", true, 1, D)).toBe(D.focolare!.freddoSenzaCasa);
    expect(pesoFreddo("nessuno", false, 0, D)).toBe(0);
    expect(fattoreRiposo("nessuno", D)).toBeLessThan(1); expect(fattoreRiposo("danneggiato", D)).toBe(1);
  });
  it("riparazione sotto la soglia, non per le crollate", () => {
    expect(daRiparare(0.5, D)).toBe(true); expect(daRiparare(0.9, D)).toBe(false); expect(daRiparare(0, D)).toBe(false);
  });
});

describe("incendi dai focolari", () => {
  const fila = (n: number, passo: number) => Array.from({ length: n }, (_, k) => ({ id: k + 1, x: k * passo, y: 0, rischioAnno: 0.02, distanzaFuocoM: 6 }));
  it("deterministico, più incendi d'inverno, nessuno senza rischio", () => {
    const conta = (mese: number) => { const r = new Rng(9); let n = 0; for (let k = 0; k < 3000; k++) n += incendiFocolari(fila(40, 5), mese, 1 / 30, 2, D, r).length; return n; };
    expect(conta(0)).toBe(conta(0));
    expect(conta(0)).toBeGreaterThan(conta(4));
    expect(incendiFocolari(fila(5, 5).map((c) => ({ ...c, rischioAnno: 0 })), 0, 1, 2, D, new Rng(1))).toEqual([]);
  });
  it("il fuoco passa solo alle capanne vicine (sotto i 6 m), a catena", () => {
    const vicine = fila(10, 2).map((c) => ({ ...c, rischioAnno: c.id === 1 ? 1e9 : 0 })); // 4 m tra capanne
    const lontane = fila(10, 4).map((c) => ({ ...c, rischioAnno: c.id === 1 ? 1e9 : 0 })); // 8 m
    let catena = 0;
    for (let s = 1; s <= 200; s++) catena += incendiFocolari(vicine, 0, 1, 2, D, new Rng(s)).length;
    expect(catena / 200).toBeGreaterThan(1.3);
    for (let s = 1; s <= 50; s++) expect(incendiFocolari(lontane, 0, 1, 2, D, new Rng(s))).toEqual([1]);
  });
});
