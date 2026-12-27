// BB-01, BB-05, BB-06, BB-09 (Bridge Builder): proposta, cantiere, passaggio del fiume e salvataggio dei ponti.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { partiDi, schedaPonte, Sponde, type Ponte } from "../src/core/ponti";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno, ID = "p";
/** passaggio diretto fra le rive (vedi ponti_sito.test.ts): est è la riva del villaggio */
const EST: [number, number] = [604, 712], OVEST: [number, number] = [587, 702];
const ZONA: [number, number][] = [[560, 690], [580, 690], [580, 720], [560, 720]]; // bosco e macchia sulla riva ovest
const nuovo = () => { const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; return w; };
/** tutto il villaggio con questa esperienza da carpentiere */
const esperti = (w: World, v: number, m = "carpentiere") => { for (const f of w.economia!.famiglie) f.esperienza[m] = v; };
const giorni = (w: World, n: number) => { for (let k = 0; k < n * DAY; k++) w.step(); };
const legna = (w: World, kg: number) => { w.economia!.granaio.legna = kg; };
const testi = (w: World) => w.registro.map((r) => r.testo).join("\n");
/** i viaggi li fa il mondo: qui il fabbisogno arriva subito sul piazzale */
const scarica = (w: World, p: Ponte) => { const m = w.ponti!.fabbisogno(p, w.economia!); if (p.pila) { p.pila.legnoDuro += m.legnoDuro; w.economia!.granaio.legna -= m.legnoDuro; p.pila.pietra += m.raccolta!; p.pila.raccolta = (p.pila.raccolta ?? 0) + m.raccolta!; } };
/** porta avanti il cantiere giorno per giorno, senza il resto del mondo (veloce): 20 giornate al giorno e legna a volontà */
function costruisci(w: World, finoA = Infinity, giorno = 120, legnaKg = 1e6) {
  const P = w.ponti!, e = w.economia!;
  for (let d = 0; d < 400 && P.posto.size; d++) {
    const p = P.lista[P.lista.length - 1]; if ((p.cantiere?.fase ?? 0) >= finoA) return;
    const q = e.posti.find((x) => x.id === P.posto.get(p.id))!; q.cantiere!.credito = 20; q.cantiere!.perGiorno = 20;
    legna(w, legnaKg); scarica(w, p); P.giorno(w.mondoPonti(), giorno);
  }
}
const posa = (w: World, altro = {}) => { w.enqueue({ tick: w.tick + 1, kind: "ponte", a: EST, b: OVEST, ...altro }); w.step(); };

describe("BB-01: proposta del ponte", () => {
  it("sceglie il ponte con meno pali che regge tutti i passaggi; stesso posto, stessa proposta", () => {
    const w = nuovo(), P = w.ponti!; esperti(w, 100);
    const r = P.prova(w.mondoPonti(), EST, OVEST);
    expect(r.ok).toBe(true);
    expect(r.esito!.ammesse).toHaveLength(4);
    const n = r.progetto!.campateCm.length;
    expect(P.prova(w.mondoPonti(), EST, OVEST, { campate: n - 1 }).esito!.ammesse.length).toBeLessThan(4);
    expect(P.prova(w.mondoPonti(), EST, OVEST)).toEqual(r);
    expect(r.progetto!.campateCm.reduce((a, b) => a + b, 0)).toBeCloseTo(r.lunghezzaCm, 6);
  });
  it("si parte dalla riva del villaggio, qualunque si tocchi per prima", () => {
    const w = nuovo(), r = w.ponti!.prova(w.mondoPonti(), OVEST, EST);
    expect([r.a, r.b]).toEqual([EST, OVEST]);
  });
  it("materiali in pari con le fasi, che vanno da ciò che regge a ciò che poggia", () => {
    const w = nuovo(), r = w.ponti!.prova(w.mondoPonti(), EST, OVEST), f = r.preventivo!.fasi, parti = partiDi(r.progetto!, w.ponti!.dati);
    expect(f).toHaveLength(parti.length);
    const tot = (m: "legnoDuro" | "travi") => f.reduce((a, x) => a + (x.materiali[m] ?? 0), 0);
    expect(tot("travi")).toBe(r.traviKg); expect(tot("travi")).toBeGreaterThan(0);
    expect(tot("legnoDuro") + tot("travi") * w.ponti!.dati.progetto.squadratura.legnaPerKg).toBe(r.legnoKg);
    const dove = (t: string, k: number) => parti.findIndex((p) => p.tipo === t && "k" in p && p.k === k);
    for (let k = 0; k < r.progetto!.campateCm.length; k++) {
      expect(dove("travi", k)).toBeLessThan(dove("piano", k));
      if (k < r.progetto!.campateCm.length - 1) { expect(dove("pali", k)).toBeLessThan(dove("travi", k)); expect(dove("piano", k)).toBeLessThan(dove("travi", k + 1)); }
    }
    expect(f.filter((x) => x.vietata).every((x) => x.nome.startsWith("pali"))).toBe(true);
  });
  it("rifiuta con un motivo: niente fiume, ponte vicino, rive non raggiungibili", () => {
    const w = nuovo(), M = w.mondoPonti(), P = w.ponti!;
    expect(P.prova(M, [700, 700], [720, 700]).motivo).toContain("non c'è acqua");
    expect(P.prova(M, [502, 798], [502, 760]).motivo).toContain("nessuna delle due rive"); // isola - riva ovest
    posa(w);
    expect(P.prova(M, EST, OVEST).motivo).toContain("già un ponte");
  });
});

describe("BB-06: il Tevere ferma chi lavora", () => {
  it("riva est, riva ovest e isola sono terre diverse, unite solo dai ponti", () => {
    const w = nuovo(), s = new Sponde(w.waterSim.river, w.size), ponte = { a: EST, b: OVEST };
    expect(new Set([s.di(EST), s.di(OVEST), s.di([507, 820])]).size).toBe(3);
    expect(s.cammino([935, 750], [570, 700], [])).toBeNull();
    const r = s.cammino([935, 750], [570, 700], [ponte])!;
    expect(r.uscita).toEqual(OVEST);
    expect(r.celle).toBeGreaterThanOrEqual(Math.hypot(935 - 570, 50));
    expect(s.cammino([935, 750], [507, 820], [ponte])).toBeNull();
  });
  it("oltre il fiume non si lavora senza ponte; a ponte finito sì, con la strada più lunga", () => {
    const w = nuovo(), crea = () => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 3, zona: ZONA } }); w.step(); };
    crea();
    expect(testi(w)).toContain("oltre il Tevere");
    const n = w.economia!.posti.length;
    posa(w); costruisci(w, 10); crea();
    expect(w.economia!.posti).toHaveLength(n + 1); // solo il cantiere: ponte non finito, la zona resta vietata
    costruisci(w); crea();
    const p = w.economia!.posti[w.economia!.posti.length - 1];
    expect(p.tipo).toBe("bosco");
    expect(p.extraPonteM).toBeGreaterThan(0);
    expect(w.oltreFiume([700 * w.size + 570])).toBeNull();
  });
});

describe("BB-05: cantiere", () => {
  it("il ponte non tocca né il terreno né l'acqua (non fa da diga) e consuma il legno previsto", () => {
    const w = nuovo(), h = w.height.slice(), a = w.water.slice(), o = w.opera.slice(), P = w.ponti!, e = w.economia!;
    const r = P.posa(w.mondoPonti(), EST, OVEST);
    const q = e.posti.find((x) => x.id === P.posto.get(1))!, inizio = 1e6; legna(w, inizio);
    for (let d = 0; d < 400 && P.posto.size; d++) { q.cantiere!.credito = 20; q.cantiere!.perGiorno = 20; scarica(w, P.lista[0]); P.giorno(w.mondoPonti(), 120); }
    expect(P.aperti()).toHaveLength(1);
    expect(inizio - e.granaio.legna).toBe(r.legnoKg);
    expect(w.height).toEqual(h); expect(w.water).toEqual(a); expect(w.opera).toEqual(o);
    expect(e.posti.some((x) => x.id === q.id)).toBe(false);
  });
  it("BB-T07: senza legna si ferma, non perde niente e non tocca la riserva delle famiglie", () => {
    const w = nuovo(), e = w.economia!, riserva = e.filiera!.dati.riservaLegnaKgFamiglia * e.famiglie.length;
    posa(w); costruisci(w, 4);
    w.ponti!.lista[0].pila = { legnoDuro: 0, travi: 0, pietra: 0 };
    const prima = structuredClone(w.ponti!.lista[0].cantiere);
    const q = e.posti.find((x) => x.id === w.ponti!.posto.get(1))!;
    for (let d = 0; d < 30; d++) { legna(w, riserva + 100); q.cantiere!.credito = 20; q.cantiere!.perGiorno = 20; w.ponti!.giorno(w.mondoPonti(), 130); expect(e.granaio.legna).toBe(riserva + 100); }
    expect(w.ponti!.lista[0].cantiere).toEqual(prima);
    expect(w.ponti!.info()[0].fermo[0]).toContain("legna");
    expect(q.cantiere!.restaGiornate).toBe(0); // la gente va a lavorare altrove
    costruisci(w);
    expect(w.ponti!.aperti()).toHaveLength(1);
  });
  it("col fiume alto i pali aspettano, e a primavera si riprende", () => {
    const w = nuovo(); posa(w); const K = w.ponti!.parti(w.ponti!.lista[0]).findIndex((x) => x.tipo === "pali"); costruisci(w, K);
    const f = w.ponti!.lista[0].cantiere!;
    expect(f.fase).toBe(K); // pali della prima fila
    costruisci(w, K + 1, 20); // gennaio
    expect(w.ponti!.lista[0].cantiere!.fase).toBe(K);
    expect(w.ponti!.info()[0].fermo[0]).toContain("fiume è alto");
    costruisci(w, K + 1, 100); // aprile
    expect(w.ponti!.lista[0].cantiere!.fase).toBe(K + 1);
  });
  it("chiudere il posto smonta il ponte non finito", () => {
    const w = nuovo(); posa(w); costruisci(w, 5);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: w.ponti!.posto.get(1)! } }); w.step();
    expect(w.ponti!.lista).toHaveLength(0);
  });
});

describe("mestieri nelle fasi del ponte", () => {
  const cant = (w: World) => w.economia!.posti.find((x) => x.id === w.ponti!.posto.get(1))!;
  it("senza carpentieri si fa, ma con campate corte; con l'esperienza si allungano e si finisce prima", () => {
    const w = nuovo(), P = w.ponti!, D = P.dati.progetto, prova = (campate?: number) => P.prova(w.mondoPonti(), EST, OVEST, { campate });
    const inesperti = prova();
    expect(inesperti.ok).toBe(true);
    expect(Math.max(...inesperti.progetto!.campateCm)).toBeLessThanOrEqual(D.campateEsperienza.luceSenzaCm);
    expect(prova(1).progetto!.campateCm).toHaveLength(inesperti.campateMin); // non si scende sotto quello che si sa fare
    expect(schedaPonte(inesperti, P.dati).avvisi.join()).toContain("carpentieri più esperti");
    esperti(w, 100);
    const bravi = prova();
    expect(bravi.progetto!.campateCm.length).toBeLessThan(inesperti.progetto!.campateCm.length);
    expect(bravi.giorniStimati).toBeLessThan(inesperti.giorniStimati);
    expect(schedaPonte(bravi, P.dati).avvisi.join()).not.toContain("carpentieri");
  });
  it("ogni fase ha chi la guida: costruttore per rive e pali, carpentiere per travi e piano", () => {
    const w = nuovo(), e = w.economia!; posa(w); legna(w, 1e6);
    const visti = new Map<string, string>();
    for (let d = 0; d < 40; d++) { // il mestiere del giorno è quello della fase con cui comincia
      const f = w.ponti!.info()[0].fase.split(" ")[0]; giorni(w, 1); visti.set(f, e.mestiereDi(cant(w)));
    }
    expect(Object.fromEntries(visti)).toEqual({ tracciato: "costruttore", zattera: "carpentiere", spalla: "costruttore", pali: "costruttore", traversa: "carpentiere", travi: "carpentiere", piano: "carpentiere" });
    const v = e.famiglie.map((f) => f.esperienza);
    expect(Math.max(...v.map((x) => x.carpentiere ?? 0))).toBeGreaterThan(0);
    expect(Math.max(...v.map((x) => x.costruttore ?? 0))).toBeGreaterThan(0);
  });
  it("quando cambia il mestiere, le giornate in conto rendono secondo chi c'è; un cantiere fermo non insegna", () => {
    const w = nuovo(), e = w.economia!; posa(w); giorni(w, 8);
    const q = cant(w); e.guidaCantiere(q, "costruttore");
    expect(e.squadra(q.id).size).toBeGreaterThan(0);
    for (const f of e.famiglie) f.esperienza = { carpentiere: 0, costruttore: 100 };
    q.cantiere!.credito = 100; q.cantiere!.perGiorno = 10;
    e.guidaCantiere(q, "carpentiere");
    const L = e.dati.lavoro, k = L.efficienzaBase / L.efficienzaEsperto;
    expect(q.cantiere!.credito).toBeCloseTo(100 * k, 9); expect(q.cantiere!.perGiorno).toBeCloseTo(10 * k, 9);
    const prima = structuredClone(e.famiglie.map((f) => f.esperienza));
    legna(w, 0); w.ponti!.lista[0].pila = { legnoDuro: 0, travi: 0, pietra: 0 }; w.ponti!.lista[0].viaggi = []; q.cantiere!.credito = 20; w.ponti!.lista[0].cantiere!.fase = 1; w.ponti!.giorno(w.mondoPonti(), 130);
    expect(w.ponti!.info()[0].fermo[0]).toContain("legna");
    expect(e.famiglie.map((f) => f.esperienza)).toEqual(prima);
  });
  it("il carpentiere esperto vale anche da costruttore, non il contrario", () => {
    const e = nuovo().economia!, f = e.famiglie[0];
    f.esperienza = { carpentiere: 60 }; expect(e.esperienzaDi(f, "costruttore")).toBe(60);
    f.esperienza = { costruttore: 60 }; expect(e.esperienzaDi(f, "carpentiere")).toBe(0);
  });
  it("salvato mentre guida il carpentiere, continua identico; un salvataggio della versione 15 si carica", () => {
    const a = nuovo(); posa(a); legna(a, 1e6);
    for (let d = 0; d < 60 && cant(a).mestiere !== "carpentiere"; d++) giorni(a, 1);
    expect(cant(a).mestiere).toBe("carpentiere");
    const s = JSON.parse(JSON.stringify(saveWorld(a, ID))), b = loadWorld(s, grid, ETA_REGIA, ID);
    expect(b.stateHash()).toBe(a.stateHash());
    giorni(a, 10); giorni(b, 10);
    expect(b.stateHash()).toBe(a.stateHash());
    // versione 15: nessun mestiere scritto nel cantiere
    const c = nuovo(); c.ponti!.dati = { ...c.ponti!.dati, cantiere: undefined }; posa(c); legna(c, 1e6); giorni(c, 3); // cantiere di una volta
    expect(cant(c).mestiere).toBeUndefined();
    const v = JSON.parse(JSON.stringify(saveWorld(c, ID))); v.versione = 15; v.improntaStato = c.stateHash(true, true, true, true, true, false);
    const d = loadWorld(v, grid, ETA_REGIA, ID); giorni(d, 20);
    expect(d.ponti!.lista[0].cantiere!.fase).toBeGreaterThan(1);
  }, 120000);
});

describe("le travi sono un prodotto", () => {
  it("stessi numeri in bottega e in cantiere", () => {
    const w = nuovo(), Q = w.ponti!.dati.progetto.squadratura, r = w.economia!.filiera!.mestieri.mestieri.carpentiere.ricette.travi;
    expect(r.ingressi.legnoDuro / r.prodotti.travi).toBe(Q.legnaPerKg);
    expect((r.giornate / r.prodotti.travi) * 1000).toBeCloseTo(Q.giornatePerTonnellata, 9);
  });
  it("prima si usano quelle della bottega, le altre le squadra il cantiere; niente legna creata o persa", () => {
    const fai = (pronte: number) => {
      const w = nuovo(), e = w.economia!, P = w.ponti!, r = P.posa(w.mondoPonti(), EST, OVEST), q = e.posti.find((x) => x.id === P.posto.get(1))!;
      legna(w, 1e6); if (pronte) e.filiera!.merci.travi = pronte;
      let d = 0;
      for (; d < 400 && P.posto.size; d++) { q.cantiere!.credito = 20; q.cantiere!.perGiorno = 20; const p = P.lista[0], m = P.fabbisogno(p, e); p.pila!.legnoDuro += m.legnoDuro; p.pila!.travi += m.travi; p.pila!.pietra += m.raccolta!; p.pila!.raccolta = (p.pila!.raccolta ?? 0) + m.raccolta!; e.granaio.legna -= m.legnoDuro; if (m.travi) e.prendiMateriale("travi", m.travi); P.giorno(w.mondoPonti(), 120); }
      expect(P.aperti()).toHaveLength(1);
      return { giorni: d, legna: 1e6 - e.granaio.legna, avanzo: e.filiera!.merci.travi ?? 0, r };
    };
    const senza = fai(0), con = fai(50_000);
    expect(senza.legna).toBe(senza.r.legnoKg);
    expect(50_000 - con.avanzo).toBe(con.r.traviKg);
    expect(senza.legna - con.legna).toBe(con.r.traviKg * 2);
    expect(con.giorni).toBeLessThan(senza.giorni);
  });
  it("con un ponte in cantiere la bottega fa le travi che mancano; finito il ponte torna alla scorta solita", () => {
    const w = nuovo(), e = w.economia!, F = e.filiera!; w.step();
    const solita = F.obiettivo(e, "travi"); expect(solita).toBe(F.dati.obiettivi.fissi.travi);
    posa(w); legna(w, 1e6);
    const manca = w.ponti!.traviMancanti(); expect(manca).toBeGreaterThan(solita);
    expect(F.obiettivo(e, "travi")).toBe(solita + manca);
    expect(F.piano(e, "carpentiere").lavori.some((l) => l.id === "travi")).toBe(true);
    costruisci(w); expect(F.obiettivo(e, "travi")).toBe(solita);
  });
  it("un ponte già in cantiere prima delle travi si finisce col legno che chiedeva", () => {
    const a = nuovo(); posa(a);
    const s = JSON.parse(JSON.stringify(saveWorld(a, ID))); s.versione = 15; s.improntaStato = a.stateHash(true, true, true, true, true, false);
    for (const f of s.ponti.lista[0].prev.fasi) if (f.materiali.travi) f.materiali = { legnoDuro: f.materiali.travi };
    const b = loadWorld(s, grid, ETA_REGIA, ID);
    expect(b.ponti!.traviMancanti()).toBe(0); costruisci(b);
    expect(b.ponti!.aperti()).toHaveLength(1);
  });
});

describe("BB-09: salvataggio", () => {
  it("BB-T14: a metà cantiere si salva, si ricarica e continua identico", () => {
    const a = nuovo(); posa(a); legna(a, 60000); giorni(a, 12);
    expect(a.ponti!.lista[0].cantiere!.fase).toBeGreaterThan(0);
    const b = loadWorld(JSON.parse(JSON.stringify(saveWorld(a, ID))), grid, ETA_REGIA, ID);
    expect(b.stateHash()).toBe(a.stateHash());
    giorni(a, 8); giorni(b, 8);
    expect(b.stateHash()).toBe(a.stateHash());
    expect(b.ponti!.info()).toEqual(a.ponti!.info());
  }, 120000);
  it("ponte finito: si ricarica aperto; dati rotti rifiutati", () => {
    const a = nuovo(); posa(a); costruisci(a);
    const s = JSON.parse(JSON.stringify(saveWorld(a, ID))), b = loadWorld(s, grid, ETA_REGIA, ID);
    expect(b.ponti!.aperti()).toHaveLength(1);
    expect(b.oltreFiume([700 * b.size + 570])).toBeNull();
    s.ponti.lista[0].progetto.campateCm = [];
    expect(() => loadWorld(s, grid, ETA_REGIA, ID)).toThrow("progetto del ponte");
  });
  it("un salvataggio della versione 13 si carica senza ponti", () => {
    const a = nuovo(); a.step();
    const s = JSON.parse(JSON.stringify(saveWorld(a, ID)));
    expect(s.ponti).toBeUndefined();
    s.versione = 13; s.improntaStato = a.stateHash(true, true, true, true, true, false);
    const b = loadWorld(s, grid, ETA_REGIA, ID);
    expect(b.ponti!.lista).toHaveLength(0);
    expect(b.stateHash()).toBe(a.stateHash());
  });
});
