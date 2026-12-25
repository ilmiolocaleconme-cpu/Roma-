import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { Economia } from "../src/core/economy";
import { ETA_REGIA } from "../src/core/era";
import { Filiera } from "../src/core/filiera";
import { controllaDati } from "../src/core/mestieri";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { meteAbitanti } from "../src/sim/mete";

const D = ETA_REGIA.filiera!, M = ETA_REGIA.mestieri!, DAY = ETA_REGIA.tickPerGiorno, BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);

function villaggio(seme = 1) {
  const e = Economia.nuova(ETA_REGIA.economia!, seme), f = e.filiera = Filiera.nuova(D, M, e);
  e.granaio.legna = 500_000; e.granaio.farro = 60_000;
  return { e, f };
}
const bottega = (e: Economia, mestiere: string, n: number) => { const p = e.creaPosto("bottega", 0, n, undefined, 5); p.mestiere = mestiere; return p; };
const passi = (e: Economia, n: number) => { for (let i = 0; i < n; i++) e.step(); };

describe("dati della filiera", () => {
  it("ogni merce citata esiste", () => {
    expect(controllaDati(M)).toEqual([]);
    const C = D.commercio, f = new Filiera(D, M);
    const citate = [...Object.keys(D.inizio.merci), ...Object.keys(D.inizio.attrezzi), ...Object.keys(D.obiettivi.perPersona), ...Object.keys(D.obiettivi.perAdulto), ...Object.keys(D.obiettivi.fissi),
      ...Object.keys(C.valore), ...C.vendi, ...f.voci().flatMap(([, u]) => u.beni)];
    for (const k of citate) expect(M.merci[k], k).toBeTruthy();
    for (const k of [...C.vendi, ...Object.keys(C.maxPerVisita)]) expect(C.valore[k], k).toBeGreaterThan(0);
  });
  it("ogni materia prima ha una fonte e ogni prodotto un uso (eccezioni dichiarate)", () => {
    const ricette = Object.values(M.mestieri).flatMap((m) => Object.values(m.ricette)), f = new Filiera(D, M);
    const fonti = new Set([...ricette.flatMap((r) => Object.keys(r.prodotti)), "latte", "carne", "lana", "pelliBovine", "pelliOvine", "legna", "legnoDuro", "farro", "uva", "olive", ...Object.keys(D.commercio.maxPerVisita)]);
    const usi = new Set([...ricette.flatMap((r) => Object.keys(r.ingressi)), ...f.voci().flatMap(([, u]) => u.beni), ...D.companatico.cibi.map((c) => c.merce), ...Object.keys(M.attrezzi.usatoDa), "farina", "pietra", ...Object.keys(D.durataGiornate), ...D.armi!.beni, ...D.commercio.vendi]);
    expect([...new Set(ricette.flatMap((r) => Object.keys(r.ingressi)))].filter((k) => !fonti.has(k)).sort()).toEqual(["lino"]);
    expect([...new Set(ricette.flatMap((r) => Object.keys(r.prodotti)))].filter((k) => !usi.has(k)).sort()).toEqual([]);
  });
});

describe("catena", () => {
  it("lana → filato → tessuto → vesti, col lavoro che resta in casa", () => {
    const { e, f } = villaggio();
    f.uso.vesti = 0; f.aggiungi("lana", 200); passi(e, 10);
    expect(f.prodotto["lavoroDiCasa.filare"]).toBeGreaterThan(10);
    expect(f.prodotto["lavoroDiCasa.tessere"]).toBeGreaterThan(5);
    expect(f.copertura("vesti", e)).toBeGreaterThan(0);
  });
  it("legna → carbone → fabbro: gli attrezzi consumati tornano buoni, senza ferro la fucina è ferma e dice perché", () => {
    const { e, f } = villaggio();
    for (const p of Object.values(f.parco)) p.stato = 0.5;
    f.merci.ferro = 0; f.merci.carbone = 0; f.commercioAttivo = false;
    const p = bottega(e, "fabbro", 2); bottega(e, "carbonaio", 3); passi(e, 3);
    expect(f.prodotto["carbonaio.carbone"]).toBeGreaterThan(50);
    const prima = f.parco.zappa.stato;
    f.aggiungi("ferro", 60); passi(e, 6);
    expect(f.parco.zappa.stato).toBeGreaterThan(prima);
    f.merci.ferro = 0; f.parco.zappa.n = 0; passi(e, 1);
    expect(f.esiti.get(p.id)!.fermo).toContain("ferro");
  });
  it("pelli + corteccia → cuoio dopo mesi → calzari", () => {
    const { e, f } = villaggio();
    f.uso.calzari = 0; f.aggiungi("pelliOvine", 200); f.aggiungi("corteccia", 200);
    bottega(e, "conciatore", 3); passi(e, 3);
    expect(f.attese.some((a) => a.merce === "cuoio")).toBe(true);
    expect(f.prodotto["conciatore.calzari"] ?? 0).toBe(0);
    passi(e, 12);
    expect(f.prodotto["conciatore.calzari"]).toBeGreaterThan(5);
    expect(f.copertura("calzari", e)).toBeGreaterThan(0);
  });
  it("latte, carne, vino e olio si mangiano e risparmiano farro", () => {
    const a = villaggio(), b = villaggio();
    b.f.aggiungi("latte", 2000); b.f.aggiungi("carne", 1500); b.e.olioKg = 300; b.e.vinoL = 500;
    passi(a.e, 1); passi(b.e, 1);
    expect(b.f.quotaCompanatico).toBeGreaterThan(0.15); expect(b.f.quotaCompanatico).toBeLessThanOrEqual(0.3 + 1e-9);
    expect(b.e.scorteTotali().farro).toBeGreaterThan(a.e.scorteTotali().farro);
    expect(b.e.olioKg).toBeLessThan(300);
  });
  it("senza attrezzi si taglia meno legna", () => {
    const a = villaggio(), b = villaggio();
    for (const x of [a, b]) { x.f.commercioAttivo = false; x.e.creaPosto("bosco", 0, 10, undefined, 9); }
    b.f.parco = {};
    expect(b.e.step().lavoro.legnaKg).toBeLessThan(a.e.step().lavoro.legnaKg * 0.7);
  });
  it("i mercanti portano il ferro in cambio di merci; coi commerci fermi no", () => {
    for (const attivo of [true, false]) {
      const { e, f } = villaggio();
      f.merci.ferro = 0; f.merci.cesti = 400; f.commercioAttivo = attivo; bottega(e, "fabbro", 0); f.dopoLavoro(e, 12, 5, 0, 0);
      expect(f.mercantiAttesi).toBe(attivo); expect(f.merci.ferro ?? 0).toBe(0); // chiamati, non ancora arrivati
      const carico = f.caricoMercanti(); if (f.mercantiAttesi) f.scambia(e, carico);
      expect((f.merci.ferro ?? 0) > 0).toBe(attivo); expect(f.merci.cesti < 200).toBe(attivo);
    }
  });
  it("20 anni con tutte le botteghe: numeri sani, impronta uguale dopo salva e ricarica", () => {
    const { e, f } = villaggio(3);
    for (const [m, n] of [["raccoglitore", 4], ["fabbro", 2], ["vasaio", 2], ["conciatore", 3], ["carpentiere", 3], ["tintore", 2], ["carbonaio", 3]] as const) bottega(e, m, n);
    e.creaPosto("bosco", 0, 14, undefined, 1);
    for (let i = 0; i < 600; i++) { if (i % 30 === 0) f.aggiungi("lana", 110); if (i % 3 === 0) f.aggiungi("pelliOvine", 5); e.step(); }
    for (const v of [...Object.values(f.merci), ...Object.values(f.uso), ...Object.values(f.avviato)]) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); }
    const s = JSON.parse(JSON.stringify(e.toJSON())), c = Economia.fromJSON(ETA_REGIA.economia!, s); c.filiera = Filiera.fromJSON(D, M, s.filiera);
    expect(c.stateHash()).toBe(e.stateHash());
    passi(e, 30); passi(c, 30);
    expect(c.stateHash()).toBe(e.stateHash());
  });
});

describe("catene nuove (versione 66)", () => {
  it("uva e olive si pigiano in casa: vino dopo la fermentazione, olio subito, scorte intere", () => {
    const { e, f } = villaggio();
    f.aggiungi("uva", 2000); f.aggiungi("olive", 500); passi(e, 1);
    expect(e.olioKg).toBeGreaterThan(20); expect(e.vinoL).toBe(0); expect(f.attese.some((a) => a.merce === "vino")).toBe(true);
    passi(e, 5);
    expect(e.vinoL).toBeGreaterThan(0); expect(f.prodotto["lavoroDiCasa.vino"]).toBeGreaterThan(1200); expect(f.prodotto["lavoroDiCasa.vino"]).toBeLessThanOrEqual(1400); // un po' d'uva si mangia, il vino si beve
    expect(Number.isInteger(e.vinoL) && Number.isInteger(e.olioKg)).toBe(true);
  });
  it("minerale + carbone → ferro e rame; rame + stagno → bronzo → spada, senza mercanti", () => {
    const { e, f } = villaggio();
    f.commercioAttivo = false; f.merci.ferro = 0; f.aggiungi("mineraleFerro", 100); f.aggiungi("mineraleRame", 60); f.aggiungi("stagno", 1); f.aggiungi("carbone", 600);
    bottega(e, "fabbro", 2); passi(e, 15);
    for (const k of ["ferro", "rame", "bronzo", "spada", "lancia"]) expect(f.prodotto[`fabbro.${k}`], k).toBeGreaterThan(0);
  });
  it("legno e cuoio → scudo → scudo dipinto; ruote e corda → carro", () => {
    const { e, f } = villaggio();
    f.aggiungi("cuoio", 60); f.aggiungi("robbia", 20); f.aggiungi("ferro", 20);
    bottega(e, "carpentiere", 3); bottega(e, "tintore", 2); passi(e, 14);
    expect(f.merci.scudoDipinto).toBeGreaterThan(0); expect(f.prodotto["carpentiere.ruota"]).toBeGreaterThanOrEqual(2); expect(f.merci.carro).toBeGreaterThan(0);
  });
  it("fibre → corde → sandali: chi è scalzo li riceve", () => {
    const { e, f } = villaggio();
    e.mercato = undefined as never; f.uso.calzari = 0; f.merci.corda = 0; f.aggiungi("cuoio", 40); f.aggiungi("fibre", 20);
    bottega(e, "conciatore", 3); passi(e, 3);
    expect(f.prodotto["lavoroDiCasa.corda"]).toBeGreaterThan(0); expect(f.prodotto["conciatore.sandali"]).toBeGreaterThan(5); expect(f.copertura("calzari", e)).toBeGreaterThan(0);
  });
  it("la cava riempie la sua scorta anche senza cantieri e poi si ferma; i minatori senza fucina non partono", () => {
    const { e, f } = villaggio();
    const c = bottega(e, "cavatore", 6), m = bottega(e, "minatore", 4); passi(e, 12);
    expect(f.merci.pietra).toBeGreaterThan(5900); expect(f.merci.pietra).toBeLessThan(6500);
    expect(f.esiti.get(c.id)!.fermo).toContain("scorte piene"); expect(f.merci.mineraleFerro ?? 0).toBe(0); expect(f.esiti.get(m.id)!.fermo).toBeTruthy();
  });
  it("pastori armati: meno capi ai lupi; finita la paglia i tetti si fanno di canne", () => {
    const { e, f } = villaggio();
    expect(f.fattoreLupi(10)).toBe(1); f.aggiungi("lancia", 5);
    expect(f.fattoreLupi(10)).toBeCloseTo(1 - D.armi!.lupiMeno / 2); expect(f.fattoreLupi(4)).toBeCloseTo(1 - D.armi!.lupiMeno);
    e.pagliaKg = 50; f.merci.canne = f.obiettivo(e, "canne") + 200;
    expect(e.materialePronto("paglia")).toBeGreaterThanOrEqual(249); expect(e.prendiMateriale("paglia", 100)).toBe(100); expect(e.pagliaKg).toBe(0);
  });
});

describe("filiera nel mondo", () => {
  it("la fucina finita apre la bottega; comandi, macellazione, demolizione e salvataggio v10", () => {
    const w = new World(grid, ETA_REGIA, 5), e = w.economia!, E = w.edifici!, cmd = (op: any) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op }); w.step(); w.step(); };
    let ed = null;
    for (let y = 500; y < 1000 && !ed; y += 20) for (let x = 700; x < 1100 && !ed; x += 20) if (E.prova(w.mondoEdifici(), "fucina", x, y, 0).ok) ed = E.posaFinita(w.mondoEdifici(), "fucina", x, y, 0);
    expect(ed).not.toBeNull();
    while (e.passo < 1) w.step();
    const p = e.posti.find((q) => q.edificio === ed!.id)!;
    expect(p.mestiere).toBe("fabbro"); expect(p.lavoratoriVoluti).toBe(2);
    cmd({ op: "lavoratori", id: p.id, n: 50 }); expect(p.lavoratoriVoluti).toBe(2);
    cmd({ op: "ricetta", id: p.id, ricetta: "ascia" }); expect(p.ricetta).toBe("ascia");
    cmd({ op: "ricetta", id: p.id, ricetta: "constructor" }); expect(p.ricetta).toBe("ascia");
    cmd({ op: "chiudi", id: p.id }); expect(e.posti).toContain(p);
    const g = w.greggi!.greggi.find((q) => q.specie === "bue")!, n = g.adulti;
    cmd({ op: "macella", gregge: g.id, n: 1 });
    expect(g.adulti).toBe(n - 1); expect(e.filiera!.merci.carne).toBeGreaterThan(100); expect(e.filiera!.merci.pelliBovine).toBe(30);
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    expect(s.versione).toBe(16);
    const w2 = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    for (let t = 0; t < DAY * 26; t++) { w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(w.stateHash());
    E.demolisci(w.mondoEdifici(), ed!.id); const k = e.passo; while (e.passo === k) w.step();
    expect(e.posti.some((q) => q.edificio === ed!.id)).toBe(false);
  }, 120_000);
  it("un salvataggio della versione 9 (senza filiera) si carica e riceve gli attrezzi di partenza", () => {
    const w = new World(grid, ETA_REGIA, 6);
    w.economia!.posti = w.economia!.posti.filter((p) => p.tipo !== "bottega");
    for (let t = 0; t < 50; t++) w.step();
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    s.versione = 9; delete s.economia.filiera; delete s.economia.terra; delete s.economia.mercato; s.improntaStato = w.stateHash(true, true, false, false, false);
    const l = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    expect(l.economia!.filiera!.parco.zappa.n).toBeGreaterThan(50);
  });
  it("cavatori e canneto hanno un posto sulla mappa, i minatori sono via", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!;
    for (const m of ["cavatore", "cannaiolo", "minatore"]) { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "mestiere", mestiere: m, lavoratori: 3 } }); w.step(); }
    bottega(e, "fabbro", 1); while (e.passo < 2) w.step();
    const mete = meteAbitanti(w), di = (m: string) => mete.filter((x) => x.posto === e.posti.find((p) => p.mestiere === m)!.id);
    for (const m of ["cavatore", "cannaiolo"]) { expect(di(m).length, m).toBeGreaterThan(0); expect(di(m)[0].celle!.length, m).toBeGreaterThan(5); }
    expect(di("minatore").length).toBe(0); expect(e.filiera!.merci.mineraleFerro).toBeGreaterThan(0);
  }, 120_000);
  it("ogni bottega ha almeno un posto valido sulla mappa e la conceria non va in mezzo alle case", () => {
    const w = new World(grid, ETA_REGIA, 1), m = w.mondoEdifici(), E = w.edifici!;
    for (const t of ["fucina", "bottega_carpentiere", "fornace", "conceria", "tintoria"]) {
      let ok = false;
      for (let y = 300; y < 1200 && !ok; y += 10) for (let x = 300; x < 1200 && !ok; x += 10) ok = E.prova(m, t, x, y, 0).ok;
      expect(ok, t).toBe(true);
    }
    const c = E.lista[0], r = m.vincoloBottega!("conceria", { x0: c.x + 6, y0: c.y, w: 6, h: 4 });
    expect(r).toBeTruthy();
  }, 120_000);
});
