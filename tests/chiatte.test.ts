// Chiatte (utente 2026-12-25): un fiume largo si passa solo con un ponte o una chiatta; le carovane passano a gruppi.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { Carovana } from "../src/core/carovana";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { postoABordo } from "../src/core/traversata";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno, ID = "p", D = ETA_REGIA.chiatte!, F = ETA_REGIA.filiera!.commercio;
const EST: [number, number] = [604, 712], OVEST: [number, number] = [587, 702];
const ZONA: [number, number][] = [[560, 690], [580, 690], [580, 720], [560, 720]];
const B = (id: string) => D.barche.find((b) => b.id === id)!, FUNE = B("chiatta");
const inizio = () => { const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; return w; };
const sanno = (w: World, traghettatore: number, carpentiere = traghettatore) => { for (const f of w.economia!.famiglie) Object.assign(f.esperienza, { traghettatore, carpentiere }); };
/** gente che sa già fare la chiatta con la fune */
const nuovo = () => { const w = inizio(); sanno(w, 45); return w; };
const giorni = (w: World, n: number) => { for (let k = 0; k < n * DAY; k++) w.step(); };
const posa = (w: World) => { w.enqueue({ tick: w.tick + 1, kind: "chiatta", a: EST, b: OVEST }); w.step(); };
/** finisce il cantiere senza il resto del mondo */
function costruisci(w: World, giorno = 120) {
  const C = w.chiatte!, e = w.economia!;
  for (let d = 0; d < 200 && C.lista[0]?.cantiere; d++) {
    const q = e.posti.find((x) => x.id === C.lista[0].posto)!; q.cantiere!.credito = 8; q.cantiere!.perGiorno = 8; e.granaio.legna = 1e6; C.giorno(w.mondoPonti(), giorno);
  }
}
const pronta = () => { const w = nuovo(); posa(w); costruisci(w); return w; };
const di = (w: World) => w.economia!.posti.find((p) => p.tipo === "traghetto")!;

describe("chiatta del villaggio", () => {
  it("si propone solo su un fiume, costa molto meno di un ponte e parte dalla riva del villaggio", () => {
    const w = nuovo(), C = w.chiatte!, r = C.prova(w.mondoPonti(), OVEST, EST), p = w.ponti!.prova(w.mondoPonti(), EST, OVEST);
    expect(r).toMatchObject({ ok: true, a: EST, b: OVEST });
    expect(r.legnaKg).toBeLessThan(p.legnoKg / 5); expect(r.giorniStimati).toBeLessThan(p.giorniStimati / 2);
    expect(C.prova(w.mondoPonti(), [700, 700], [706, 700]).ok).toBe(false);
    expect(w.registro.length).toBe(0);
  });
  it("il cantiere consuma la legna detta, impara il carpentiere, e alla fine restano i traghettatori", () => {
    const w = nuovo(); posa(w); const C = w.chiatte!, r = C.preventivo("chiatta", true).materialiKg, e = w.economia!;
    let spesa = 0;
    for (let d = 0; d < 200 && C.lista[0].cantiere; d++) {
      const q = e.posti.find((x) => x.id === C.lista[0].posto)!; q.cantiere!.credito = 8; q.cantiere!.perGiorno = 8; e.granaio.legna = 1e6; C.giorno(w.mondoPonti(), 120); spesa += 1e6 - e.granaio.legna;
    }
    expect(spesa).toBe(r.legnoDuro! + r.travi! * 2);
    expect(di(w)).toMatchObject({ lavoratoriVoluti: FUNE.uomini, id: C.lista[0].posto });
    expect(e.posti.some((p) => p.tipo === "cantiere")).toBe(false);
  });
  it("apre la riva ovest: prima no, dopo sì, con più strada che dal ponte", () => {
    const campo = (w: World) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "nuovo", tipo: "bosco", ettari: 0, lavoratori: 5, zona: ZONA } } as never); w.step(); return w.economia!.posti.find((p) => p.tipo === "bosco"); };
    const senza = nuovo(); expect(senza.oltreFiume([700 * senza.size + 570])).toContain("ponte o una chiatta");
    const w = pronta(); expect(w.oltreFiume([700 * w.size + 570])).toBeNull();
    const c = w.camminoDalVillaggio([570, 700])!; expect(c.passi).toEqual([EST, OVEST]);
    expect(c.celle * 2).toBeGreaterThan(FUNE.attesaM);
    void campo;
  });
  it("con la piena o senza traghettatori chi lavora di là resta fermo, e poi riprende", () => {
    const w = pronta(), e = w.economia!, W = w as unknown as { isolato(p: unknown): boolean };
    const b = e.creaPosto("bosco", 1, 5, undefined, 0, { zona: ZONA, distanzaM: 900, extraPonteM: 700 });
    di(w).traghettatori = 0; expect(W.isolato(b)).toBe(true);
    di(w).traghettatori = 2; expect(W.isolato(b)).toBe(false);
    w.waterSim.riverLevel = D.livelloPienaCm; expect(W.isolato(b)).toBe(true);
    expect(w.chiatte!.info(e, w.waterSim.riverLevel)[0].ferma).toContain("piena");
    w.waterSim.riverLevel = 600;
    giorni(w, 8); // passa un passo di economia vero
    expect(di(w).traghettatori).toBe(FUNE.uomini);
    expect(e.assegnati.some((a) => a.posto === b.id)).toBe(true);
    di(w).lavoratoriVoluti = 0; giorni(w, 8);
    expect(e.assegnati.some((a) => a.posto === b.id)).toBe(false);
  });
  it("salvata in cantiere e finita, la partita continua identica; mandati via i traghettatori la chiatta si smonta", () => {
    for (const w of [(() => { const v = nuovo(); posa(v); giorni(v, 3); return v; })(), pronta()]) {
      const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), grid, ETA_REGIA, ID);
      expect(v.stateHash()).toBe(w.stateHash()); giorni(w, 9); giorni(v, 9); expect(v.stateHash()).toBe(w.stateHash());
    }
    const w = pronta(); w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: di(w).id } } as never); w.step();
    expect(w.chiatte!.lista).toHaveLength(0); expect(w.oltreFiume([700 * w.size + 570])).not.toBeNull();
  }, 60000);
  it("un ponte e una chiatta non si fanno uno sull'altra", () => {
    const w = pronta(); expect(w.ponti!.prova(w.mondoPonti(), EST, OVEST).ok).toBe(false);
  });
});

describe("carovane sul Tevere", () => {
  it("all'inizio passano con la chiatta di Veio, poi con quella del villaggio", () => {
    expect(nuovo().passaggioCarovane()).toEqual({ tipo: "veio", id: 0 });
    const w = pronta(); di(w).traghettatori = 2; expect(w.passaggioCarovane()).toEqual({ tipo: "chiatta", id: 1, barca: "chiatta" });
    di(w).traghettatori = 0; expect(w.passaggioCarovane().tipo).toBe("veio");
  });
  it("passano a gruppi: chiatta carica, torna vuota, e intanto la carovana non va avanti", () => {
    for (const [v, n] of [[F.viaggio, 3], [F.metalli!.viaggio, 4]] as const) {
      const c = new Carovana(v, {}, D); expect(c.gruppi()).toBe(n);
      const viste: number[] = []; let q0 = NaN, prima = 2;
      for (let k = 0; k < v.andataTick; k++) {
        const t = c.traversata(), q = c.quota(); expect(q).toBeLessThanOrEqual(prima); prima = q;
        if (t) { if (Number.isNaN(q0)) q0 = q; expect(q).toBe(q0); if (viste.at(-1) !== t.corsa) viste.push(t.corsa); expect(t.t).toBeGreaterThanOrEqual(0); expect(t.t).toBeLessThan(1); }
        const ev = c.avanza(); if (ev === "imbarca") expect(viste).toEqual([0]); else expect(ev).toBe(k === v.andataTick - 1 ? "arrivata" : null); // il viaggio dura come prima
      }
      expect(viste).toEqual(Array.from({ length: 2 * n - 1 }, (_, i) => i));
      expect(Math.abs(q0 - v.quotaFiume)).toBeLessThan(0.01);
    }
  });
  it("con la chiatta del villaggio il fiume sta dov'è davvero: vicino a Roma, non al vecchio guado", () => {
    const w = pronta(); di(w).traghettatori = 2; const c = (w as unknown as { nuovaCarovana(v: typeof F.viaggio, m: object): Carovana }).nuovaCarovana(F.viaggio, {});
    const via = w.viaCarovane(c.passaggio)!.qua; let m = 0; for (let i = 1; i < via.length; i++) m += Math.hypot(via[i][0] - via[i - 1][0], via[i][1] - via[i - 1][1]) * 2;
    expect(c.passaggio.tipo).toBe("chiatta"); expect(c.quotaFiume).toBeCloseTo(m / F.viaggio.stradaVillaggioM, 3); expect(c.quotaFiume).toBeLessThan(0.1);
    while (!c.traversata()) c.avanza();
    expect(Math.abs(c.quota() - c.quotaFiume)).toBeLessThan(0.01);
    const d = Carovana.carica(F.viaggio, JSON.parse(JSON.stringify(c.salva())), () => true, D); expect(d.impronta()).toEqual(c.impronta()); expect(d.traversata()).toEqual(c.traversata());
  });
  it("sul ponte si passa senza fermarsi, con più merci e più in fretta", () => {
    const c = new Carovana(F.viaggio, {}, D, { tipo: "ponte", id: 1 });
    expect(c.durata()).toBeLessThan(F.viaggio.andataTick); expect(D.carovane.ponte.carico).toBeGreaterThan(FUNE.carovane.carico);
    while (c.fase === "andata") { expect(c.traversata()).toBeNull(); c.avanza(); }
  });
  it("la strada nella mappa arriva alla riva e riparte dall'altra fino al bordo", () => {
    const w = pronta(), v = w.viaCarovane({ tipo: "chiatta", id: 1 })!;
    expect(v.qua.at(-1)).toEqual(EST); expect(v.la[0]).toEqual(OVEST); expect(v.la.at(-1)![0]).toBe(0);
    expect(v.qua.length).toBeGreaterThan(2); expect(v.la.length).toBeGreaterThan(2); // strade trovate, non linee dritte
  });
});

// utente 2026-12-25: di chi sono i traghettatori, di che vivono, la capanna, i focolari di notte, a casa con la piena
describe("traghettatori", () => {
  const passo = (w: World) => { const n = w.economia!.passo; while (w.economia!.passo === n) w.step(); };
  it("una famiglia sola tiene la chiatta e la tiene anche dopo; il giocatore può darla a un'altra", () => {
    const w = pronta(), e = w.economia!; passo(w); const f = di(w).famiglia!, fam = e.famiglie.find((x) => x.id === f)!;
    expect(fam.uomini).toBeGreaterThanOrEqual(FUNE.uomini); expect(e.assegnati.filter((a) => a.posto === di(w).id)).toEqual([{ posto: di(w).id, famiglia: f, n: FUNE.uomini }]);
    passo(w); passo(w); expect(di(w).famiglia).toBe(f);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "famigliaChiatta", id: di(w).id } } as never); w.step();
    const g = di(w).famiglia!; expect(g).not.toBe(f); expect(e.assegnati.find((a) => a.posto === di(w).id)!.famiglia).toBe(g);
    fam.uomini = 1; e.famiglie.find((x) => x.id === g)!.uomini = 1; passo(w); // le manca un uomo: aiuta un'altra, la chiatta resta sua
    expect(di(w).famiglia).toBe(g); expect(di(w).traghettatori).toBe(FUNE.uomini);
    e.famiglie = e.famiglie.filter((x) => x.id !== g); passo(w); expect(di(w).famiglia).not.toBe(g); expect(di(w).famiglia).toBeDefined();
  });
  it("di notte ardono due focolari con la legna comune; senza legna sono spenti", () => {
    const w = pronta(), e = w.economia!; di(w).traghettatori = 2; const C = w.chiatte!, l = w.waterSim.riverLevel;
    e.granaio.legna = 1000; expect(C.bruciaNotti(7, e, l)).toBe(2 * D.fuochi.legnaKgNotte * 7); expect(e.granaio.legna).toBe(1000 - 2 * D.fuochi.legnaKgNotte * 7);
    expect(C.info(e, l)[0].accesi).toBe(true);
    const b = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), grid, ETA_REGIA, ID); expect(b.chiatte!.lista[0].accesi).toBe(true); expect(b.stateHash()).toBe(w.stateHash());
    e.granaio.legna = 5; C.bruciaNotti(7, e, l); expect(C.info(e, l)[0].accesi).toBe(false); expect(e.granaio.legna).toBe(5);
    e.granaio.legna = 1000; expect(C.bruciaNotti(7, e, D.livelloPienaCm)).toBe(0); // piena: non c'è nessuno
  });
  it("con la piena tornano a casa e fanno altro", () => {
    const w = pronta(), e = w.economia!; passo(w); expect(di(w).traghettatori).toBe(2);
    e.piena = () => true; passo(w); expect(di(w).traghettatori).toBe(0); expect(e.assegnati.some((a) => a.posto === di(w).id)).toBe(false); expect(di(w).famiglia).toBeDefined();
  });
  it("di notte la carovana aspetta sulla riva; chi è già in mezzo finisce", () => {
    const c = new Carovana(F.viaggio, {}, D); while (!c.traversata()) c.avanza(true);
    const f = c.fatto; for (let k = 0; k < 50; k++) expect(c.avanza(true)).toBeNull();
    expect(c.fatto).toBe(f); expect(c.aspetta).toBe(true);
    expect(c.avanza(false)).toBe("imbarca"); expect(c.aspetta).toBe(false); c.avanza(true); expect(c.fatto).toBe(f + 2);
  });
  it("il pedaggio passa dalla carovana alla famiglia: niente merce creata o persa", () => {
    const w = pronta(), e = w.economia!; passo(w); const p = di(w), f = e.famiglie.find((x) => x.id === p.famiglia)!;
    const W = w as unknown as { nuovaCarovana(v: typeof F.viaggio, m: object): Carovana; pagaPedaggio(c: Carovana): void }, c = W.nuovaCarovana(F.viaggio, {});
    expect(c.passaggio.tipo).toBe("chiatta"); Object.assign(c.carico, { farro: 210, formaggio: 10, ferro: 4 });
    const s0 = f.scorte.farro, b0 = e.mercato!.casa(f.id).beni.formaggio ?? 0;
    W.pagaPedaggio(c); expect(f.scorte.farro).toBe(s0); // all'andata non si paga
    c.fase = "ritorno"; W.pagaPedaggio(c);
    expect(f.scorte.farro - s0).toBe(10); expect(c.carico.farro).toBe(200); expect(e.mercato!.casa(f.id).beni.formaggio - b0).toBeCloseTo(0.5); expect(c.carico.formaggio).toBeCloseTo(9.5); expect(c.carico.ferro).toBe(4);
    expect(p.pedaggio).toBeGreaterThan(10);
  });
});

// utente 2026-12-25: cinque imbarcazioni, si parte dalla piroga e si cresce con l'esperienza di traghettatori e carpentieri; la nuova la ordina il giocatore
describe("barche", () => {
  const ordina = (w: World, barca: string) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "barcaNuova", id: di(w).id, barca } } as never); w.step(); };
  const famiglia = (w: World) => w.economia!.famiglie.find((f) => f.id === di(w).famiglia)!;
  const passo = (w: World) => { const n = w.economia!.passo; while (w.economia!.passo === n) w.step(); };
  const finisci = (w: World) => { const C = w.chiatte!, e = w.economia!; for (let d = 0; d < 300 && C.lista[0].nuova; d++) { const q = e.posti.find((x) => x.id === C.lista[0].nuova!.posto)!; q.cantiere!.credito = 8; q.cantiere!.perGiorno = 8; e.granaio.legna = 1e6; C.giorno(w.mondoPonti(), 120); } };
  it("ogni barca porta di più, costa più legno e vuole più esperienza di quella prima", () => {
    for (let k = 1; k < D.barche.length; k++) {
      const a = D.barche[k - 1], b = D.barche[k]; expect(b.corsa.asini).toBeGreaterThan(a.corsa.asini); expect(b.corsa.persone).toBeGreaterThanOrEqual(a.corsa.persone); expect(b.attesaM).toBeLessThan(a.attesaM);
      expect(b.serve.traghettatore).toBeGreaterThan(a.serve.traghettatore); expect(b.serve.carpentiere).toBeGreaterThan(a.serve.carpentiere); expect(b.carovane.tempo).toBeLessThanOrEqual(a.carovane.tempo);
    }
  });
  it("nel 753 si sa fare solo la piroga: passano le persone, non gli asini né le greggi", () => {
    const w = inizio(), C = w.chiatte!; expect(C.prova(w.mondoPonti(), EST, OVEST)).toMatchObject({ ok: true, barca: "piroga", traviKg: 0 });
    expect(C.prova(w.mondoPonti(), EST, OVEST, "zattera").motivo).toContain("manca esperienza");
    posa(w); costruisci(w); passo(w); expect(C.lista[0].tipo).toBe("piroga"); expect(di(w).traghettatori).toBe(1);
    const la = [700 * w.size + 570]; expect(w.oltreFiume(la)).toBeNull(); expect(w.oltreFiume(la, true)).toContain("zattera");
    expect(w.passaggioCarovane()).toEqual({ tipo: "veio", id: 0 });
  }, 60000);
  it("con l'esperienza si avvisa il giocatore, lui la ordina, e la vecchia traghetta finché la nuova non è pronta", () => {
    const w = inizio(), C = w.chiatte!, e = w.economia!; posa(w); costruisci(w); passo(w); ordina(w, "zattera"); expect(C.lista[0].nuova).toBeUndefined();
    famiglia(w).esperienza.traghettatore = 26; expect(C.prossima(e, C.lista[0])).toBeNull(); // mancano i carpentieri
    e.famiglie[0].esperienza.carpentiere = 26; expect(C.prossima(e, C.lista[0])!.id).toBe("barca"); giorni(w, 2);
    expect(w.registro.filter((r) => r.testo.startsWith("barca nuova possibile"))).toHaveLength(1);
    ordina(w, "barca"); expect(C.lista[0].nuova).toMatchObject({ tipo: "barca" }); expect(C.traviMancanti()).toBe(B("barca").fasi[0].materiali.travi);
    expect(C.ferma(C.lista[0], e, 600)).toBeNull(); expect(C.lista[0].tipo).toBe("piroga");
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), grid, ETA_REGIA, ID); expect(v.stateHash()).toBe(w.stateHash()); giorni(w, 8); giorni(v, 8); expect(v.stateHash()).toBe(w.stateHash());
    const posto = di(w).id, fam = di(w).famiglia; finisci(w); passo(w);
    expect(C.lista[0]).toMatchObject({ tipo: "barca", posto }); expect(di(w).famiglia).toBe(fam); expect(di(w).traghettatori).toBe(B("barca").uomini); expect(e.posti.some((p) => p.tipo === "cantiere")).toBe(false);
    const p = w.passaggioCarovane(); expect(p.barca).toBe("barca"); expect(new Carovana(F.viaggio, {}, D, p).gruppi()).toBe(3); expect(w.oltreFiume([700 * w.size + 570], true)).toBeNull();
    ordina(w, "zattera"); expect(C.lista[0].nuova).toBeUndefined(); // non si torna indietro
  }, 90000);
  it("chiuso il cantiere della barca nuova resta la vecchia; smontato il traghetto si chiude anche il cantiere", () => {
    const w = pronta(), C = w.chiatte!, e = w.economia!, chiudi = (id: number) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id } } as never); w.step(); }; passo(w); sanno(w, 70);
    ordina(w, "commerciale"); chiudi(C.lista[0].nuova!.posto); expect(C.lista[0]).toMatchObject({ tipo: "chiatta" }); expect(C.lista[0].nuova).toBeUndefined();
    ordina(w, "commerciale"); chiudi(di(w).id); expect(C.lista).toHaveLength(0); expect(e.posti.some((p) => p.tipo === "cantiere")).toBe(false);
  }, 60000);
  it("i traghetti dei salvataggi vecchi sono chiatte con la fune", () => {
    const w = pronta(), s = JSON.parse(JSON.stringify(saveWorld(w, ID))); delete s.chiatte.lista[0].tipo; s.versione = 21; delete s.hash; delete s.impronta;
    const C = w.chiatte!; C.carica(s.chiatte, w.size, w.economia!.posti); expect(C.lista[0].tipo).toBe("chiatta");
  });
  it("le riparazioni prendono travi pronte, mai di più di quelle che ci sono", () => {
    const w = pronta(), e = w.economia!, C = w.chiatte!; e.prendiMateriale("travi", 1e9); expect(C.ripara(7, e)).toBe(0);
    e.filiera!.aggiungi("travi", 10); expect(C.ripara(7, e)).toBeCloseTo(FUNE.riparaKg); expect(C.ripara(7, e)).toBeCloseTo(10 - FUNE.riparaKg); expect(e.materialePronto("travi")).toBeCloseTo(0);
  });
  it("a bordo ognuno ha il suo posto dentro la barca", () => {
    for (const b of D.barche) {
      const v = [...Array.from({ length: b.corsa.asini }, (_, k) => [postoABordo(k, b.corsa.asini, true, b.misura), 0.45] as const), ...Array.from({ length: Math.min(4, b.corsa.persone) }, (_, k) => [postoABordo(k, 0, false, b.misura), 0.25] as const)];
      for (const [[av, lato], r] of v) { expect(Math.abs(av)).toBeLessThan(b.misura.lunga / 2 - 0.5); expect(Math.abs(lato) + r).toBeLessThanOrEqual(b.misura.larga / 2 + 0.05); }
    }
  });
});
