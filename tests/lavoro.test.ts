import { describe, it, expect } from "vitest";
import { Economia, giorniInFinestra, type EconomiaDati } from "../src/core/economy";
import { gioca } from "../src/core/bilancio";
import datiEtaRegia from "../data/economia/eta_regia.json";

const DATI_GIOCO = datiEtaRegia as unknown as EconomiaDati;
// per misurare un posto alla volta: niente campi seminati all'inizio (quelli si provano in "partenza")
const DATI: EconomiaDati = { ...DATI_GIOCO, inizio: { ...DATI_GIOCO.inizio, campiSeminati: undefined } };
/** dati senza nascite/morti, per misurare solo il lavoro */
const statici = (): EconomiaDati => {
  const d: EconomiaDati = JSON.parse(JSON.stringify(DATI));
  for (const k of Object.keys(d.tassiAnnui) as (keyof EconomiaDati["tassiAnnui"])[]) d.tassiAnnui[k] = 0;
  d.fame = { morteExtraFragili: 0, morteExtraAdulti: 0, nasciteConFame: 1 };
  d.freddo = { morteExtraFragili: 0, morteExtraAdulti: 0 };
  return d;
};
/** porta l'economia al primo passo che contiene il giorno `g` */
const vaiAlGiorno = (e: Economia, g: number) => {
  for (let k = 0; k < 400; k++) { const { giorno, giorni } = e.giorniPasso(); if (giorniInFinestra(giorno, giorni, [g, g]) > 0) return; e.step(); }
  throw new Error("giorno non trovato");
};

describe("posti di lavoro", () => {
  it("finestre del calendario, anche a cavallo di capodanno", () => {
    expect(giorniInFinestra(270, 12, [274, 334])).toBe(8);
    expect(giorniInFinestra(360, 10, [305, 31])).toBe(10);
    expect(giorniInFinestra(40, 10, [305, 31])).toBe(0);
  });

  it("metà delle persone = metà del lavoro nello stesso tempo (bosco)", () => {
    const legna = (n: number) => {
      const e = Economia.nuova(statici(), 7);
      e.creaPosto("bosco", 0, n);
      return e.step().lavoro.legnaKg;
    };
    const a = legna(10), b = legna(5);
    expect(a).toBeGreaterThan(0);
    expect(Math.abs(a - 2 * b)).toBeLessThanOrEqual(2); // kg interi: arrotondamento
  });

  it("seminare con meno persone richiede più passi, e la semente esce dal granaio", () => {
    const passiPerSeminare = (n: number) => {
      const e = Economia.nuova(statici(), 8);
      e.granaio.farro += 100_000; // semente abbondante
      vaiAlGiorno(e, 274);
      const p = e.creaPosto("campo", 10, n, "farro");
      p.pulitoHa = p.aratoHa = p.arato2Ha = p.erpicatoHa = 10; // terra già pronta: qui si misura solo la semina
      const g0 = e.granaio.farro;
      let passi = 0;
      while (p.seminatoHa < p.ettari - 1e-9 && passi < 20) { e.step(); passi++; }
      return { passi, semente: g0 - e.granaio.farro };
    };
    const tanti = passiPerSeminare(20), pochi = passiPerSeminare(5);
    expect(pochi.passi).toBeGreaterThan(tanti.passi);
    expect(pochi.passi).toBeGreaterThanOrEqual(3 * (tanti.passi - 1)); // 4 volte meno persone: circa 4 volte il tempo (passi interi)
  });

  it("la mietitura non finita entro la sua finestra va persa", () => {
    const prova = (n: number) => {
      const e = Economia.nuova(statici(), 9);
      const p = e.creaPosto("campo", 40, n, "farro");
      p.aratoHa = p.seminatoHa = p.sarchiatoHa = 40; // campo già seminato e sarchiato
      let perso = 0, raccolto = 0, dopo = -1;
      for (let k = 0; k < 30; k++) {
        const r = e.step().lavoro; perso += r.persoHa; raccolto += r.raccoltoKg;
        if (r.persoHa > 0 && dopo < 0) dopo = p.seminatoHa; // subito dopo la fine della mietitura
      }
      return { perso, raccolto, dopo };
    };
    const pochi = prova(4), tanti = prova(200);
    expect(pochi.perso).toBeGreaterThan(30);
    expect(tanti.perso).toBeLessThan(1e-6);
    expect(tanti.raccolto).toBe(40 * DATI.lavoro.colture.farro.resaKgHa);
    expect(pochi.dopo).toBe(0); // il campo torna vuoto per la semina d'autunno
  });

  it("si scelgono prima le famiglie fissate, poi le più esperte", () => {
    const e = Economia.nuova(statici(), 10);
    const [f1, f2, f3] = e.famiglie;
    f2.esperienza.boscaiolo = 80;
    const p = e.creaPosto("bosco", 0, 1);
    e.step();
    expect(f2.esperienza.boscaiolo).toBeGreaterThan(80 - 0.0001);
    expect(f1.esperienza.boscaiolo ?? 0).toBe(0);
    e.fissaFamiglia(p.id, f3.id);
    e.step();
    expect(f3.esperienza.boscaiolo).toBeGreaterThan(0);
    expect(f2.esperienza.boscaiolo).toBeLessThan(80 + 2 * DATI.lavoro.esperienzaGuadagnoPerPasso);
  });

  it("chi è esperto rende di più", () => {
    const resa = (esp: number) => {
      const e = Economia.nuova(statici(), 11);
      for (const f of e.famiglie) f.esperienza.boscaiolo = esp;
      e.creaPosto("bosco", 0, 6);
      return e.step().lavoro.legnaKg;
    };
    const base = resa(0), esperto = resa(100);
    expect(esperto / base).toBeCloseTo(DATI.lavoro.efficienzaEsperto / DATI.lavoro.efficienzaBase, 1);
  });

  it("deterministico e salvataggio a metà identico, con i posti", () => {
    const giro = (salvaA: number | null) => {
      let e = Economia.nuova(DATI, 12);
      e.creaPosto("campo", 15, 30, "farro", 1);
      e.creaPosto("campo", 8, 20, "fave", 1);
      const b = e.creaPosto("bosco", 0, 10);
      e.fissaFamiglia(b.id, e.famiglie[3].id);
      for (let k = 0; k < 300; k++) {
        if (k === salvaA) e = Economia.fromJSON(DATI, JSON.parse(JSON.stringify(e.toJSON())));
        e.step();
      }
      return e.stateHash();
    };
    const h = giro(null);
    expect(giro(null)).toBe(h);
    expect(giro(137)).toBe(h);
  });

  it("i salvataggi del passo 1 (senza posti) si caricano ancora", () => {
    const e = Economia.nuova(DATI, 13);
    const s = e.toJSON() as unknown as Record<string, unknown>;
    delete s.posti; delete s.nextPosto;
    const c = Economia.fromJSON(DATI, s as never);
    expect(c.posti.length).toBe(0);
    expect(c.stateHash()).toBe(e.stateHash());
  });
});

describe("l'esperienza non si perde", () => {
  it("chi fa altro tiene quello che sa (DECISO utente 2026-12-25)", () => {
    const D = datiEtaRegia as unknown as EconomiaDati, e = Economia.nuova(D, 5);
    for (const f of e.famiglie) f.esperienza = { carpentiere: 12, boscaiolo: 40 };
    for (let k = 0; k < D.passiPerAnno * 2; k++) e.step();
    expect(e.famiglie.length).toBeGreaterThan(0);
    for (const f of e.famiglie) expect(f.esperienza).toMatchObject({ carpentiere: 12, boscaiolo: 40 });
  });
});

describe("partenza", () => {
  it("si parte con i campi già seminati e chi gioca prudente, con un'aia accanto ai campi, non muore di fame nei primi 5 anni", () => {
    const e = Economia.nuova(DATI_GIOCO, 1);
    expect(e.posti.filter((p) => p.tipo === "campo" && p.seminatoHa === p.ettari && p.ettari > 0).length).toBe(2);
    // senza aia (15% del grano perso) lo stesso gioco fa 14 morti di fame in 5 anni con questo seme: vedi il test dell'aia
    e.aie.push({ id: 1, covoni: { farro: 0, fave: 0 }, grano: { farro: 0, fave: 0 }, pagliaKg: 0 });
    let fame = 0;
    for (let k = 0; k < 150; k++) {
      gioca(e, "prudente");
      for (const p of e.posti) if (p.tipo === "campo") e.aiaDelPosto.set(p.id, { aia: 1, m: 0 });
      fame += e.step().mortiFame;
    }
    expect(fame).toBe(0);
  });
});

describe("magazzini", () => {
  it("le scorte si rovinano: più in casa che nel granaio, più d'estate", () => {
    const e = Economia.nuova(statici(), 20);
    const r = e.step();
    expect(r.perditeKg.farro).toBeGreaterThan(0);
    const M = DATI.magazzini;
    expect(M.perditaAnnua.casa.farro).toBeGreaterThan(M.perditaAnnua.granaio.farro);
    expect(M.moltiplicatoreMese[6]).toBeGreaterThan(M.moltiplicatoreMese[0]);
  });
  it("oltre la capienza del granaio il raccolto va perso e viene contato", () => {
    const e = Economia.nuova(statici(), 21);
    e.granaio.farro += DATI.magazzini.capienzaGranaioKg * 2;
    const r = e.step();
    expect(r.fuoriCapienzaKg).toBeGreaterThan(DATI.magazzini.capienzaGranaioKg * 0.5);
    expect(e.granaio.farro + e.granaio.fave).toBeLessThanOrEqual(DATI.magazzini.capienzaGranaioKg);
  });
});

describe("ciclo del campo", () => {
  it("si semina solo la terra arata; senza sarchiatura la resa cala; il grano arriva al granaio solo trebbiato", () => {
    const giro = (sarchia: boolean) => {
      const e = Economia.nuova(statici(), 30);
      e.granaio.farro += 100_000;
      const p = e.creaPosto("campo", 10, 40, "farro");
      let arato = 0, seminato = 0, maxSem = 0, trebbiato = 0, raccolto = 0;
      for (let k = 0; k < 1.5 * DATI.passiPerAnno; k++) {
        if (!sarchia) e.setLavoratori(p.id, p.seminatoHa > 0 && p.raccoltoHa === 0 && (e.giorniPasso().giorno < 150 || e.giorniPasso().giorno > 350) ? 0 : 40);
        const r = e.step().lavoro;
        if (k < DATI.passiPerAnno) { arato += r.aratoHa; seminato += r.seminatoHa; } raccolto += r.raccoltoKg; trebbiato += r.trebbiatoKg;
        maxSem = Math.max(maxSem, p.seminatoHa);
        expect(p.seminatoHa).toBeLessThanOrEqual(p.aratoHa + 1e-9);
      }
      return { arato, seminato, raccolto, trebbiato };
    };
    const si = giro(true), no = giro(false);
    expect(si.arato).toBeCloseTo(10, 5);
    expect(si.seminato).toBeCloseTo(10, 5);
    expect(si.raccolto).toBe(10 * DATI.lavoro.colture.farro.resaKgHa);
    // senza aia si batte sul campo e se ne perde una parte
    expect(si.trebbiato).toBe(si.raccolto - Math.round(si.raccolto * DATI.lavoro.aia!.perditaSenzaAia));
    expect(no.raccolto).toBeLessThan(si.raccolto * (1 - DATI.lavoro.malusSenzaSarchiatura) + 50);
  });
});
