import { describe, it, expect } from "vitest";
import { Economia, type EconomiaDati } from "../src/core/economy";
import datiEtaRegia from "../data/economia/eta_regia.json";

const DATI_GIOCO = datiEtaRegia as unknown as EconomiaDati;
// qui si misura solo il consumo: niente campi seminati all'inizio
const DATI: EconomiaDati = { ...DATI_GIOCO, inizio: { ...DATI_GIOCO.inizio, campiSeminati: undefined } };
const copia = (d: EconomiaDati): EconomiaDati => JSON.parse(JSON.stringify(d));

describe("economia: consumo e scorte", () => {
  it("senza lavoro le scorte finiscono alla data prevista e poi arriva la fame", () => {
    const d = copia(DATI);
    for (const k of Object.keys(d.tassiAnnui) as (keyof EconomiaDati["tassiAnnui"])[]) d.tassiAnnui[k] = 0;
    d.fame = { morteExtraFragili: 0, morteExtraAdulti: 0, nasciteConFame: 1 };
    d.freddo = { morteExtraFragili: 0, morteExtraAdulti: 0 };
    const e = Economia.nuova(d, 1);
    const pop = e.popolazione();
    let primoFame = -1;
    for (let p = 0; p < 30; p++) { const r = e.step(); if (primoFame < 0 && r.copertura < 0.999) primoFame = p; }
    // 150 giorni di scorte, passi da 12-13 giorni: la fame comincia al passo 12 (il tredicesimo)
    const atteso = Math.floor(d.inizio.giorniDiCibo / (365 / d.passiPerAnno));
    expect(primoFame).toBeGreaterThanOrEqual(atteso - 1);
    expect(primoFame).toBeLessThanOrEqual(atteso);
    expect(e.popolazione()).toBe(pop); // tassi a zero: nessuno nasce o muore
    const s = e.scorteTotali();
    expect(s.farro + s.fave).toBe(0);
  });

  it("la fame uccide, prima i fragili; senza legna d'inverno muore qualcuno di freddo", () => {
    const e = Economia.nuova(DATI, 2);
    const pop0 = e.popolazione();
    let fame = 0, freddo = 0;
    for (let p = 0; p < 60; p++) { const r = e.step(); fame += r.mortiFame; freddo += r.mortiFreddo; }
    expect(fame).toBeGreaterThan(0);
    expect(freddo).toBeGreaterThan(0); // la legna iniziale basta 150 giorni: il primo inverno la comunità è al freddo
    expect(e.popolazione()).toBeLessThan(pop0);
  });

  it("con cibo e legna senza fine la popolazione cresce piano, senza esplodere", () => {
    const e = Economia.nuova(DATI, 3);
    const pop0 = e.popolazione();
    for (let p = 0; p < 30 * 20; p++) {
      e.granaio.farro = 1e9; e.granaio.fave = 1e9; e.granaio.legna = 1e9;
      e.step();
    }
    const crescitaAnnua = Math.pow(e.popolazione() / pop0, 1 / 20) - 1;
    console.log("popolazione", pop0, "->", e.popolazione(), "in 20 anni, crescita annua", (crescitaAnnua * 100).toFixed(2), "%");
    expect(crescitaAnnua).toBeGreaterThan(0);
    expect(crescitaAnnua).toBeLessThan(0.03); // [Ipotesi] società antica: crescita lenta
  });
});

describe("economia: determinismo e salvataggio", () => {
  it("stesso seme stesso risultato dopo 100 anni; seme diverso, risultato diverso; veloce", () => {
    const run = (seed: number) => {
      const e = Economia.nuova(DATI, seed);
      for (let p = 0; p < 30 * 100; p++) { if (p % 30 === 0) { e.granaio.farro += 30000; e.granaio.fave += 15000; e.granaio.legna += 60000; } e.step(); }
      return e;
    };
    const t0 = performance.now();
    const a = run(7), b = run(7), c = run(8);
    const ms = performance.now() - t0;
    console.log("3 partite da 100 anni in", ms.toFixed(0), "ms");
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.stateHash()).not.toBe(c.stateHash());
    expect(ms).toBeLessThan(3000);
  });

  it("salva e ricarica a metà: il seguito è identico", () => {
    const a = Economia.nuova(DATI, 9);
    for (let p = 0; p < 47; p++) a.step();
    const b = Economia.fromJSON(DATI, JSON.parse(JSON.stringify(a.toJSON())));
    expect(b.stateHash()).toBe(a.stateHash());
    for (let p = 0; p < 100; p++) { a.step(); b.step(); }
    expect(b.stateHash()).toBe(a.stateHash());
  });

  it("rifiuta un salvataggio con numeri non validi", () => {
    const a = Economia.nuova(DATI, 9).toJSON();
    a.famiglie[0].uomini = -3;
    expect(() => Economia.fromJSON(DATI, a)).toThrow();
  });
});
