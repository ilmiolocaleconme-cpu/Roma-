import { describe, it, expect } from "vitest";
import { Economia, type EconomiaDati } from "../src/core/economy";
import { AnimaliLavoro, type DatiAnimaliLavoro } from "../src/core/animali_lavoro";
import datiEtaRegia from "../data/economia/eta_regia.json";
import datiAnimali from "../data/animali_lavoro/eta_regia.json";

const DA = datiAnimali as unknown as DatiAnimaliLavoro;
const statici = (): EconomiaDati => {
  const d: EconomiaDati = JSON.parse(JSON.stringify(datiEtaRegia));
  d.inizio.campiSeminati = undefined;
  for (const k of Object.keys(d.tassiAnnui) as (keyof EconomiaDati["tassiAnnui"])[]) d.tassiAnnui[k] = 0;
  d.fame = { morteExtraFragili: 0, morteExtraAdulti: 0, nasciteConFame: 1 };
  d.freddo = { morteExtraFragili: 0, morteExtraAdulti: 0 };
  return d;
};
/** porta l'economia al passo in cui un campo di farro comincia ad arare */
// fino al primo passo dentro la finestra dell'aratura del farro (dai dati)
const finoAllAratura = (e: Economia) => { for (let k = 0; k < 60; k++) { const g = e.giorniPasso(); if (g.giorno + g.giorni > e.dati.lavoro.colture.farro.aratura[0]) return; e.step(); } };

describe("animali da lavoro nell'economia", () => {
  it("una coppia di buoi col bifolco ara come più zappatori", () => {
    const ara = (buoi: number) => {
      const e = Economia.nuova(statici(), 3);
      const p = e.creaPosto("campo", 20, 4, "farro");
      p.pulitoHa = 20; // pulizia fatta: si misura la prima aratura
      if (buoi) { const A = new AnimaliLavoro(DA); A.assegna(p.id, "bue", buoi, 10); e.animali = A; }
      finoAllAratura(e);
      return e.step().lavoro.aratoHa;
    };
    const senza = ara(0), con = ara(4);
    expect(senza).toBeGreaterThan(0);
    // 2 coppie su 4 persone: un bifolco vale m zappatori, m = 0,25 ha/giorno × giornate di zappa per ettaro della prima aratura
    const C = (datiEtaRegia as unknown as EconomiaDati).lavoro.colture.farro, m = Math.max(1, 0.25 * C.lavoroAraturaHa * C.quoteAratura!.aratura!);
    expect(con / senza).toBeCloseTo((2 * m + 2) / 4, 2);
  });

  it("con i buoi servono meno persone per lo stesso campo", () => {
    const presi = (buoi: number) => {
      const e = Economia.nuova(statici(), 3);
      const p = e.creaPosto("campo", 3, 40, "farro");
      p.pulitoHa = 3;
      if (buoi) { const A = new AnimaliLavoro(DA); A.assegna(p.id, "bue", buoi, 10); e.animali = A; }
      for (let k = 0; k < 60 && !e.fasi.some((f) => f.posto === p.id && f.fase === "aratura"); k++) e.step();
      return e.assegnati.filter((a) => a.posto === p.id).reduce((s, a) => s + a.n, 0);
    };
    const senza = presi(0), con = presi(4);
    expect(con).toBeGreaterThan(0);
    expect(con).toBeLessThan(senza);
  });

  it("asini col basto portano più legna da un bosco lontano", () => {
    const legna = (asini: number) => {
      const e = Economia.nuova(statici(), 5);
      const p = e.creaPosto("bosco", 0, 10);
      p.distanzaM = 1500;
      if (asini) { const A = new AnimaliLavoro(DA); A.assegna(p.id, "asino", asini, 10); e.animali = A; }
      return e.step().lavoro.legnaKg;
    };
    const senza = legna(0), con = legna(6);
    // il taglio pesa più del cammino: gli asini tolgono i viaggi a spalla, non il taglio (2 persone su 10 li guidano)
    expect(con).toBeGreaterThan(senza * 1.1);
    expect(con).toBeLessThan(10 * datiEtaRegia.lavoro.bosco.legnaKgPerGiornoLavoro * 30);
  });

  it("senza animali assegnati il lavoro è quello di prima", () => {
    const run = (conModulo: boolean) => {
      const e = Economia.nuova(statici(), 9);
      e.creaPosto("bosco", 0, 10).distanzaM = 900;
      if (conModulo) e.animali = new AnimaliLavoro(DA);
      return [e.step().lavoro.legnaKg, e.step().lavoro.legnaKg, e.stateHash()];
    };
    expect(run(true)).toEqual(run(false));
  });
});
