import { describe, it, expect } from "vitest";
import {
  avanza, capienze, capienzaEdificio, capiStazzo, celleImpronta, contestoPosto, faldaM, improntaCampata, costoRiparazione, impronta, materialiMancanti, nuovoCantiere, posaNelQuartiere,
  preventivo, puoPosare, usura, vicinanzeFuoco, type ContestoPosa, type EdificiDati, type Edificio,
} from "../src/core/edifici";
import { Rng } from "../src/core/rng";
import datiJson from "../data/edifici/eta_regia.json";

const D = datiJson as unknown as EdificiDati;
const S = 64;
const piano = (): ContestoPosa => ({
  size: S, height: new Int32Array(S * S).fill(3000), baseHeight: new Int32Array(S * S).fill(3000),
  opera: new Uint8Array(S * S), water: new Uint16Array(S * S), veg: new Uint8Array(S * S), edificio: new Int32Array(S * S),
});

describe("dati degli edifici", () => {
  it("ogni edificio serve a qualcosa nella simulazione e ha fasi coerenti", () => {
    for (const [k, d] of Object.entries(D.edifici)) {
      const f = d.funzione;
      expect(f.famiglie || f.ciboKg || f.legnaKg || f.trebbiaturaHaStagione || f.recintoM2 || f.capiBovini || f.fienoKg || f.posti || f.depositoMerci || f.acquaLitriGiorno || f.acquaLitri || f.discesaTevere || f.luceM || f.banchi, k).toBeTruthy();
      expect(d.fasi.length, k).toBeGreaterThan(0);
      // ogni materiale dell'edificio è usato da almeno una fase, e viceversa
      const usati = new Set(d.fasi.flatMap((x) => x.materiali));
      for (const m of Object.keys(d.materialiKg)) expect(usati.has(m as never), `${k}: ${m}`).toBe(true);
      for (const m of usati) expect(d.materialiKg[m], `${k}: ${m}`).toBeGreaterThan(0);
    }
    // regola dell'utente: almeno 3 fasi; le opere grandi ne hanno di più (una per pezzo)
    for (const [k, d] of Object.entries(D.edifici)) expect(d.fasi.length, k).toBeGreaterThanOrEqual(d.grande ? 5 : 3);
    for (const v of D.quartiere.varianti) expect(D.edifici[v].gruppo).toBe("casa");
  });
});

describe("impronta e posa", () => {
  it("la cella toccata è il centro, la rotazione scambia i lati", () => {
    const d = D.edifici.capanna_ovale; // 3 x 2
    expect(impronta(d, 10, 10, 0)).toEqual({ x0: 9, y0: 10, w: 3, h: 2 });
    expect(impronta(d, 10, 10, 1)).toEqual({ x0: 10, y0: 9, w: 2, h: 3 });
    expect(celleImpronta(impronta(d, 10, 10, 0), S)).toHaveLength(6);
  });

  it("rifiuta opere, acqua, fossati, altri edifici, aree, pendenza e bordo", () => {
    const p = impronta(D.edifici.capanna_ovale, 20, 20, 0);
    const i = 20 * S + 20;
    expect(puoPosare(D, "capanna_ovale", p, piano()).ok).toBe(true);
    const prova = (f: (c: ContestoPosa) => void, testo: string) => {
      const c = piano(); f(c);
      const r = puoPosare(D, "capanna_ovale", p, c);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.motivo).toContain(testo);
    };
    prova((c) => { (c.opera as Uint8Array)[i] = 2; }, "opera");
    prova((c) => { (c.water as Uint16Array)[i] = 100; }, "acqua");
    prova((c) => { (c.height as Int32Array)[i] -= 80; }, "scavato");
    prova((c) => { (c.edificio as Int32Array)[i] = 7; }, "altro edificio");
    prova((c) => { c.aree = [Int32Array.from([i])]; }, "campo");
    prova((c) => { (c.height as Int32Array)[i] += 400; }, "ripido");
    prova((c) => { (c.veg as Uint8Array)[i] = 3; c.taglioNelCantiere = false; }, "vegetazione");
    const prato = piano(); (prato.veg as Uint8Array)[i] = 1; prato.taglioNelCantiere = false;
    expect(puoPosare(D, "capanna_ovale", p, prato).ok).toBe(true); // il prato non si taglia
    expect(puoPosare(D, "capanna_ovale", impronta(D.edifici.capanna_ovale, 0, 0, 0), piano()).ok).toBe(false);
  });

  it("le fosse granarie vogliono il tufo", () => {
    const c = piano(); c.tufo = () => false;
    expect(puoPosare(D, "fosse_granarie", impronta(D.edifici.fosse_granarie, 20, 20, 0), c).ok).toBe(false);
    c.tufo = () => true;
    expect(puoPosare(D, "fosse_granarie", impronta(D.edifici.fosse_granarie, 20, 20, 0), c).ok).toBe(true);
  });
});

describe("cantiere", () => {
  it("bosco e pendenza aggiungono taglio e spianamento, con legna dal taglio", () => {
    const c = piano();
    const celle = celleImpronta(impronta(D.edifici.capanna_ovale, 20, 20, 0), S);
    const base = preventivo(D, "capanna_ovale", celle, c);
    expect(base.fasi.map((f) => f.nome)).toEqual(["pali", "pareti", "tetto"]);
    expect(preventivo(D, "capanna_grande", celle, c).fasi).toHaveLength(6);
    for (const i of celle) (c.veg as Uint8Array)[i] = 3;
    (c.height as Int32Array)[celle[0]] += 200;
    const p = preventivo(D, "capanna_ovale", celle, c);
    expect(p.fasi[0].nome).toBe("taglio");
    expect(p.fasi[1].nome).toBe("spianamento");
    expect(p.legnaDalTaglioKg).toBe(6 * 150);
    expect(p.giornateTotali).toBeGreaterThan(base.giornateTotali);
  });

  it("senza materiali si ferma, con metà materiali fa metà fase, poi finisce", () => {
    const p = preventivo(D, "capanna_ovale", celleImpronta(impronta(D.edifici.capanna_ovale, 20, 20, 0), S), piano());
    let r = avanza(p, nuovoCantiere(), 100);
    expect(r.giornateUsate).toBe(0);
    expect(r.attesaMateriali.sort()).toEqual(["legnoDuro", "pietra"]);
    const pali = p.fasi[0];
    r = avanza(p, r.stato, 100, { legnoDuro: pali.materiali.legnoDuro! / 2, pietra: pali.materiali.pietra! });
    expect(r.giornateUsate).toBeCloseTo(pali.giornate / 2);
    expect(r.stato.fase).toBe(0);
    // arriva tutto il resto: finisce in tante giornate quante ne mancano, non di più
    r = avanza(p, r.stato, 1000, materialiMancanti(p, r.stato));
    expect(r.finito).toBe(true);
    expect(r.giornateUsate).toBeCloseTo(p.giornateTotali - pali.giornate / 2);
    expect(materialiMancanti(p, r.stato)).toEqual({});
  });

  it("avanza è puro: lo stato in ingresso non cambia", () => {
    const p = preventivo(D, "legnaia", celleImpronta(impronta(D.edifici.legnaia, 20, 20, 0), S), piano());
    const s = nuovoCantiere();
    avanza(p, s, 5, { legnoDuro: 1000 });
    expect(s).toEqual(nuovoCantiere());
  });
});

describe("vita degli edifici", () => {
  const casa = (id: number, x: number, y: number): Edificio => ({ id, tipo: "capanna_ovale", x, y, rot: 0, cantiere: null, stato: 1, famiglia: id });

  it("usura, danno a metà, crollo con macerie, riparazione proporzionale", () => {
    const e = casa(1, 10, 10);
    expect(costoRiparazione(D, e).giornate).toBe(0);
    usura(D, e, 365 * 9);
    expect(capienze(D, [e]).famiglieRiparate).toBe(0); // danneggiata: il tetto non ripara dal freddo
    expect(costoRiparazione(D, e).giornate).toBeGreaterThan(0);
    const r = usura(D, e, 365 * 5);
    expect(r.crollato).toBe(true);
    expect(r.macerieKg.argilla).toBe(Math.round(2500 * D.manutenzione.recuperoMacerie));
    expect(capienze(D, [e]).postiFamiglia).toBe(0);
  });

  it("capienze sommate e perdite pesate; i cantieri non contano", () => {
    const g: Edificio = { id: 1, tipo: "granaio_pali", x: 0, y: 0, rot: 0, cantiere: null, stato: 1 };
    const f: Edificio = { id: 2, tipo: "fosse_granarie", x: 0, y: 0, rot: 0, cantiere: null, stato: 1 };
    const l: Edificio = { id: 3, tipo: "legnaia", x: 0, y: 0, rot: 0, cantiere: nuovoCantiere(), stato: 1 };
    const k = capienze(D, [g, f, l]);
    expect(k.ciboKg).toBe(32000);
    expect(k.moltiplicatorePerditeCibo).toBeCloseTo((12000 * 0.7 + 20000) / 32000);
    expect(k.legnaKg).toBe(0);
  });

  it("allevamento: capi nello stazzo dai m² per capo, fieno al coperto e buoi nelle stalle finite", () => {
    const st: Edificio = { id: 1, tipo: "stazzo", x: 0, y: 0, rot: 0, cantiere: null, stato: 1 };
    expect(capiStazzo(D, st, "pecora")).toBe(120); // 180 m² / 1,5
    expect(capiStazzo(D, st, "bue")).toBe(30);
    expect(capiStazzo(D, st, "drago")).toBe(0);
    expect(capiStazzo(D, { ...st, cantiere: nuovoCantiere() }, "pecora")).toBe(0);
    const fi: Edificio = { id: 2, tipo: "fienile", x: 0, y: 0, rot: 0, cantiere: null, stato: 1 };
    const sb: Edificio = { id: 3, tipo: "stalla_buoi", x: 0, y: 0, rot: 0, cantiere: null, stato: 1 };
    const k = capienze(D, [st, fi, sb]);
    expect(k.fienoKg).toBe(10000);
    expect(k.capiBovini).toBe(6);
    expect(k.ciboKg).toBe(0);
    expect(capienzaEdificio(D, st).capiStazzo).toMatchObject({ pecora: 120, maiale: 90, bue: 30 });
    expect(capienzaEdificio(D, fi)).toMatchObject({ fienoKg: 10000, ciboKg: 0, capiBovini: 0 });
    expect(capienzaEdificio(D, { ...fi, stato: 0.1 }).fienoKg).toBe(5000); // danneggiato: metà
    expect(capienzaEdificio(D, { id: 4, tipo: "granaio_pali", x: 0, y: 0, rot: 0, cantiere: nuovoCantiere(), stato: 1 }).ciboKg).toBe(0);
  });

  it("campate: l'impronta cresce sul lato lungo, ogni campata ha celle nuove e il suo cantiere, la capienza si somma", () => {
    for (const tipo of ["legnaia", "fienile", "stalla_buoi", "granaio_pali"]) {
      const d = D.edifici[tipo], c = d.campata!;
      expect(c, tipo).toBeTruthy();
      expect(c.fasi.length, tipo).toBeGreaterThanOrEqual(3);
      const usati = new Set(c.fasi.flatMap((f) => f.materiali));
      for (const m of Object.keys(c.materialiKg)) expect(usati.has(m as never), `${tipo}: ${m}`).toBe(true);
      for (const rot of [0, 1, 2, 3] as const) {
        const base = new Set(celleImpronta(impronta(d, 30, 30, rot), S));
        const tutto = celleImpronta(impronta(d, 30, 30, rot, 2), S);
        expect(tutto.length, `${tipo} rot ${rot}`).toBe(base.size + 2 * c.celle * d.impronta[1]);
        for (const i of base) expect(tutto.includes(i)).toBe(true); // cresce sul posto: la base non si sposta
        const k1 = celleImpronta(improntaCampata(d, 30, 30, rot, 1), S), k2 = celleImpronta(improntaCampata(d, 30, 30, rot, 2), S);
        expect(k1.length).toBe(c.celle * d.impronta[1]);
        expect(k1.some((i) => base.has(i) || k2.includes(i))).toBe(false);
        expect(new Set([...base, ...k1, ...k2]).size).toBe(tutto.length);
      }
    }
    const L = D.edifici.legnaia;
    const pv = preventivo(D, "legnaia", celleImpronta(improntaCampata(L, 30, 30, 0, 1), S), piano(), { campata: true });
    expect(pv.materialiKg).toEqual(L.campata!.materialiKg);
    expect(pv.fasi.map((f) => f.nome)).toEqual(L.campata!.fasi.map((f) => f.nome));
    expect(() => preventivo(D, "aia", [], piano(), { campata: true })).toThrow();
    const e: Edificio = { id: 1, tipo: "legnaia", x: 30, y: 30, rot: 0, cantiere: null, stato: 1, campate: 2 };
    expect(capienze(D, [e]).legnaKg).toBe(15000 + 2 * 10000);
    expect(capienzaEdificio(D, { ...e, tipo: "stalla_buoi", campate: 1 }).capiBovini).toBe(9);
  });

  it("segnala le capanne troppo vicine per il fuoco", () => {
    expect(vicinanzeFuoco(D, [casa(1, 10, 10), casa(2, 14, 10)])).toEqual([[1, 2]]); // 1 cella = 2 m di distanza
    expect(vicinanzeFuoco(D, [casa(1, 10, 10), casa(2, 16, 10)])).toEqual([]); // 3 celle = 6 m
  });
});

describe("quartiere", () => {
  const zona = (x0: number, y0: number, x1: number, y1: number) => {
    const a: number[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) a.push(y * S + x);
    return Int32Array.from(a);
  };

  it("le famiglie posano dentro la zona, distanziate, e lo stesso seme dà lo stesso villaggio", () => {
    const z = zona(10, 10, 40, 30);
    const a = posaNelQuartiere(D, z, 20, piano(), new Rng(7));
    const b = posaNelQuartiere(D, z, 20, piano(), new Rng(7));
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(8);
    const inZona = new Set(z);
    const occ = new Map<number, number>();
    a.forEach((p, k) => {
      for (const i of celleImpronta(impronta(D.edifici[p.tipo], p.x, p.y, p.rot), S)) {
        expect(inZona.has(i)).toBe(true);
        expect(occ.has(i)).toBe(false);
        occ.set(i, k);
      }
    });
    const edifici: Edificio[] = a.map((p, k) => ({ id: k + 1, ...p, cantiere: null, stato: 1 }));
    expect(vicinanzeFuoco(D, edifici)).toEqual([]);
  });

  it("non posa sopra opere o acqua dentro la zona", () => {
    const c = piano();
    for (let y = 10; y <= 30; y++) for (let x = 10; x <= 25; x++) (c.water as Uint16Array)[y * S + x] = 200;
    const a = posaNelQuartiere(D, zona(10, 10, 40, 30), 50, c, new Rng(1));
    for (const p of a) for (const i of celleImpronta(impronta(D.edifici[p.tipo], p.x, p.y, p.rot), S)) expect(c.water[i]).toBe(0);
  });
});

describe("tempi: asciugatura, stagione, esperienza", () => {
  const celle = celleImpronta(impronta(D.edifici.capanna_ovale, 20, 20, 0), S);
  const tutto = (p: ReturnType<typeof preventivo>) => materialiMancanti(p, nuovoCantiere());

  it("dopo le pareti l'argilla asciuga: giorni senza lavoro prima del tetto", () => {
    const p = preventivo(D, "capanna_ovale", celle, piano());
    const pareti = p.fasi.findIndex((f) => f.nome === "pareti");
    // primavera (giorno 110), 10 giornate al giorno: pali + pareti finiscono presto, poi 6 giorni fermi
    let r = avanza(p, nuovoCantiere(), 100, tutto(p), { giorno: 110, giorni: 10 });
    expect(r.stato.fase).toBe(pareti + 1);
    expect(r.fermo).toContain("asciugatura");
    expect(r.giornateUsate).toBeLessThan(100);
    // dopo l'attesa si finisce il tetto
    r = avanza(p, r.stato, 100, {}, { giorno: 120, giorni: 10 });
    expect(r.finito).toBe(true);
    // senza calendario niente attese (vecchio comportamento)
    expect(avanza(p, nuovoCantiere(), 1000, tutto(p)).finito).toBe(true);
  });

  it("col gelo le fasi d'argilla si fermano, le altre no", () => {
    const p = preventivo(D, "capanna_ovale", celle, piano());
    const r = avanza(p, nuovoCantiere(), 200, tutto(p), { giorno: 0, giorni: 20 }); // gennaio
    expect(p.fasi[r.stato.fase].nome).toBe("pareti"); // i pali sì, le pareti no
    expect(r.fermo).toContain("stagione");
  });

  it("le canne del canneto tagliato diventano paglia del cantiere", () => {
    const c = piano();
    for (const i of celle) (c.veg as Uint8Array)[i] = 4;
    const p = preventivo(D, "capanna_ovale", celle, c);
    expect(p.pagliaDalTaglioKg).toBe(6 * 80);
    const r = avanza(p, nuovoCantiere(), p.fasi[0].giornate);
    expect(r.stato.arrivati.paglia).toBe(480);
  });

  it("ogni capanna già costruita accorcia le prossime, fino al 30%", () => {
    const g = (n: number) => preventivo(D, "capanna_ovale", celle, piano(), { costruiti: n }).giornateTotali;
    expect(g(5)).toBeLessThan(g(0));
    expect(g(100)).toBeCloseTo(g(0) * 0.7, 0);
  });
});

describe("botteghe dei mestieri (ondata 3)", () => {
  it("ci sono gli edifici richiamati dai mestieri, con posti di lavoro", () => {
    for (const t of ["fucina", "fornace", "conceria", "bottega_carpentiere", "tintoria"]) {
      expect(D.edifici[t]?.gruppo, t).toBe("lavoro");
      expect(D.edifici[t].funzione.posti, t).toBeGreaterThan(0);
    }
  });
  it("acqua, case e valle attorno al posto", () => {
    const c = piano(); const water = c.water as Uint16Array, height = c.height as Int32Array;
    // fiume sulla colonna 50, case in alto a sinistra a quota 30 m, il posto a quota 28 m
    for (let y = 0; y < S; y++) water[y * S + 50] = 2000;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) height[y * S + x] = x < 20 ? 3000 : 2800;
    const casa: Edificio = { id: 1, tipo: "capanna_ovale", x: 10, y: 10, rot: 0, cantiere: null, stato: 1 };
    const p = impronta(D.edifici.conceria, 40, 10, 0); // x 38..43
    const v = contestoPosto(D, p, c, [casa]);
    expect(v.distanzaAcquaM).toBe((50 - 43) * 2);
    expect(v.distanzaCaseM).toBe((38 - 12) * 2);
    expect(v.aValleDelleCase).toBe(true);
    // stesso posto ma alla quota delle case: non è a valle
    height.fill(3000);
    expect(contestoPosto(D, p, c, [casa]).aValleDelleCase).toBe(false);
    // senza acqua vicina né case
    const lontano = contestoPosto(D, p, piano(), []);
    expect(lontano.distanzaAcquaM).toBe(Infinity);
    expect(lontano.distanzaCaseM).toBe(Infinity);
    expect(lontano.aValleDelleCase).toBe(true);
  });
});

describe("acqua: pozzo e cisterna", () => {
  it("falda dal pelo dell'acqua più vicina; il pozzo non si posa se è troppo profonda", () => {
    const c = piano(); const water = c.water as Uint16Array, height = c.height as Int32Array;
    for (let y = 0; y < S; y++) { water[y * S + 4] = 1000; height[y * S + 4] = 1000; } // fiume a quota 10 m (pelo 11 m)
    const p = impronta(D.edifici.pozzo, 40, 32, 0); // centro a ~36 celle = 72 m dal fiume, terreno a 30 m
    const f = faldaM(D, p, c);
    expect(f).toBeGreaterThan(17); expect(f).toBeLessThan(19); // 30 − 11 − 0,72
    expect(puoPosare(D, "pozzo", p, c).ok).toBe(true);
    height.fill(4000); for (let y = 0; y < S; y++) height[y * S + 4] = 1000;
    const no = puoPosare(D, "pozzo", p, c);
    expect(no.ok).toBe(false);
    expect(faldaM(D, p, piano())).toBe(Infinity);
    expect(puoPosare(D, "pozzo", p, piano()).ok).toBe(false);
  });
  it("fasi senza materiali (scavo) si possono fare", () => {
    const prev = preventivo(D, "pozzo", celleImpronta(impronta(D.edifici.pozzo, 20, 20, 0), S), piano());
    expect(prev.fasi[0].materiali).toEqual({});
    expect(prev.materialiKg.pietra).toBe(D.edifici.pozzo.materialiKg.pietra);
    // lo scavo avanza senza materiali portati, poi la camicia aspetta le pietre
    const r = avanza(prev, nuovoCantiere(), prev.fasi[0].giornate + 1);
    expect(r.stato.fase).toBe(1);
  });
});
