// Terra, contributo, granaio, lavoro dovuto, malcontento, partenze, eredità (piano "Blocco 1", passi 1-6)
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import dati from "../data/economia/eta_regia.json";
import { expandBase, parseBase } from "../src/core/base";
import { gioca } from "../src/core/bilancio";
import { ALIMENTI, Economia, type EconomiaDati } from "../src/core/economy";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { Terra, type Contributo, type RegolaGranaio } from "../src/core/terra";
import { World } from "../src/core/world";

const D = dati as unknown as EconomiaDati, TD = ETA_REGIA.terra!, P = D.passiPerAnno;
function comunita(seme = 1, contributo: Contributo = "leggero", granaio: RegolaGranaio = "aperto") {
  const e = Economia.nuova(D, seme); e.terra = Terra.nuova(TD, e); e.terra.contributo = contributo; e.terra.granaio = granaio;
  return e;
}
const campiM2 = (e: Economia) => e.posti.filter((p) => p.tipo === "campo").reduce((t, p) => t + Math.round(p.ettari * 1e4), 0);
const famiglieM2 = (e: Economia) => e.famiglie.reduce((t, f) => t + e.terra!.terraDi(f.id), 0);
const comuneM2 = (e: Economia) => e.posti.reduce((t, p) => t + e.terra!.comuneM2(p), 0);
const grano = (e: Economia) => { const s = e.scorteTotali(); return s.farro + s.fave; };

describe("proprietà", () => {
  it("si parte con mezzo ettaro a ognuna delle 40 famiglie, il resto è comune", () => {
    const e = comunita();
    for (const f of e.famiglie) expect(e.terra!.terraDi(f.id)).toBe(5000);
    expect(comuneM2(e)).toBe(40 * 10000);
  });
  it("campi rimpiccioliti, allargati o chiusi: famiglie + comune = ettari dei campi, e le famiglie non perdono terra finché ce n'è di comune", () => {
    const e = comunita(), [a, b] = e.posti;
    const pari = () => expect(famiglieM2(e) + comuneM2(e)).toBe(campiM2(e));
    e.setEttari(a.id, 13.37); pari(); expect(famiglieM2(e)).toBe(200000);
    e.setEttari(b.id, 21.5); pari();
    e.chiudiPosto(a.id); pari(); expect(famiglieM2(e)).toBe(200000);
    e.setEttari(b.id, 7.001); pari(); expect(70010 - famiglieM2(e)).toBeLessThan(e.famiglie.length); // solo gli arrotondamenti al metro
  });
  it("il giocatore assegna altra terra solo a chi ne ha meno di mezzo ettaro", () => {
    const e = comunita(), p = e.creaPosto("campo", 10, 0, "farro"), f = e.famiglie[3];
    for (const q of e.terra!.quote.values()) q.delete(f.id);
    expect(e.terra!.assegna(e, [p])).toEqual({ famiglie: 1, m2: 5000 });
    expect(e.terra!.terraDi(f.id)).toBe(5000);
    expect(e.terra!.assegna(e, [p])).toEqual({ famiglie: 0, m2: 0 });
  });
});

describe("raccolto e contributo", () => {
  it("nessun chilo creato o perso nella divisione, e il contributo è la sua percentuale", () => {
    for (const [liv, c] of Object.entries(TD.contributi) as [Contributo, number][]) {
      const e = comunita(2, liv), t = e.terra!, p = e.posti.find((q) => q.coltura === "farro")!;
      t.segnaCampo(p.id, e.famiglie[0].id, 10); t.segnaCampo(p.id, e.famiglie[1].id, 30);
      const prima = grano(e), g0 = e.granaio.farro, casa = e.famiglie.map((f) => f.scorte.farro);
      t.mietuto(p, 40000); t.distribuisci(e, "farro", 32000); // una parte è stata tenuta come semente
      expect(grano(e)).toBe(prima + 32000);
      expect(Math.abs(e.granaio.farro - g0 - 32000 * c)).toBeLessThan(e.famiglie.length + 1);
      const avuto = (k: number) => e.famiglie[k].scorte.farro - casa[k];
      expect(avuto(5)).toBe(Math.floor(((32000 * 5000 * TD.resaFamiglia) / (Math.round(p.ettari * 1e4) * t.fattoreResa(p))) * (1 - c) + 1e-9)); // non ha lavorato: solo il suo campo
      expect(Math.abs((avuto(1) - avuto(5)) / (avuto(0) - avuto(5)) - 3)).toBeLessThan(0.01); // il triplo del lavoro, il triplo del grano comune
    }
  });
  it("in tre anni di gioco: il grano non cresce mai più del trebbiato, scorte sempre intere e mai sotto zero", () => {
    const conto = (conTerra: boolean) => {
      const e = comunita(3); if (!conTerra) e.terra = null;
      let racc = 0;
      for (let i = 0; i < P * 3; i++) {
        gioca(e, "prudente"); const prima = grano(e);
        const r = e.step(); racc += r.lavoro.trebbiatoKg;
        expect(grano(e)).toBeLessThanOrEqual(prima + r.lavoro.trebbiatoKg);
        for (const f of e.famiglie) for (const a of ALIMENTI) expect(Number.isInteger(f.scorte[a]) && f.scorte[a] >= 0).toBe(true);
        expect(Number.isInteger(e.granaio.farro) && e.granaio.farro >= 0 && e.granaio.fave >= 0).toBe(true);
      }
      return racc;
    };
    expect(conto(true)).toBeGreaterThan(0); expect(conto(false)).toBeGreaterThan(0);
  });
});

describe("mezzo ettaro che sfama la famiglia (DECISO utente 2026-12-22)", () => {
  it("le strisce di famiglia rendono di più e il raccolto in più va ai padroni", () => {
    const e = comunita(1), t = e.terra!, p = e.posti.find((q) => t.quote.get(q.id)?.size)!, F = t.dati.resaFamiglia, tot = p.ettari * 10000, sue = tot - t.comuneM2(p);
    expect(t.fattoreResa(p)).toBeCloseTo(1 + (F - 1) * sue / tot, 6);
    t.lavoro.clear(); t.diritti.farro.clear(); t.mietuto(p, 1000);
    const [fam, m2] = [...t.quote.get(p.id)!][0]; let somma = 0; for (const v of t.diritti.farro.values()) somma += v;
    expect(somma).toBeCloseTo(1000, 3); expect(t.diritti.farro.get(fam)!).toBeCloseTo(1000 * m2 * F / (sue * F + tot - sue), 3);
  });
});

describe("granaio comune", () => {
  const affamata = (regola: RegolaGranaio) => {
    const e = comunita(4, "leggero", regola), f = e.famiglie[0];
    for (const p of [...e.posti]) e.setLavoratori(p.id, 0);
    f.scorte.farro = f.scorte.fave = 0; e.granaio.farro = 50000;
    const prima = e.granaio.farro + e.granaio.fave; e.step();
    return { preso: prima - e.granaio.farro - e.granaio.fave, c: e.terra!.conto(f.id), chiesto: (e.kcalFamiglia(f) * 12) / 3350 };
  };
  it("chiuso non dà niente a nessuno, mezza razione dà metà, aperto tutto", () => {
    const perdite = affamata("chiuso").preso, mezza = affamata("mezza").preso - perdite, aperto = affamata("aperto").preso - perdite;
    expect(perdite).toBeLessThan(400); // solo topi e umidità
    expect(aperto).toBeGreaterThan(20); expect(Math.abs(mezza / aperto - 0.5)).toBeLessThan(0.06);
  });
  it("il granaio pieno ma chiuso scontenta più della fame da sola", () => {
    const c = affamata("chiuso").c; expect(c.cause.granaioChiuso).toBeGreaterThan(0); expect(c.cause.fame).toBeGreaterThan(0);
    expect(affamata("aperto").c.malcontento).toBeLessThan(c.malcontento);
  });
});

describe("lavoro per la comunità", () => {
  it("le giornate dovute sono gratis, quelle in più le paga il tesoro; senza grano il malcontento lo dice", () => {
    const e = comunita(5), t = e.terra!, f = e.famiglie[0], dovute = t.giornateDovute(f), prima = grano(e), casa = f.scorte.farro;
    t.segnaComune(f.id, dovute); expect(t.paga(e).size).toBe(0); expect(f.scorte.farro).toBe(casa);
    t.segnaComune(f.id, 100); expect(t.paga(e).size).toBe(0);
    expect(f.scorte.farro - casa).toBe(Math.floor((100 * 2700) / 3350)); expect(grano(e)).toBe(prima);
    e.granaio.farro = e.granaio.fave = 0; t.segnaComune(f.id, 50);
    expect(t.paga(e).get(f.id)).toBe(1);
  });
  it("le giornate in conto non superano mai quelle che gli adulti hanno", () => {
    const e = comunita(6); e.creaPosto("bosco", 0, 30);
    for (let i = 0; i < P; i++) { e.step(); for (const f of e.famiglie) expect(e.terra!.conto(f.id).giornate).toBeLessThanOrEqual(8 * 365 * 0.75); }
    const tot = e.famiglie.reduce((s, f) => s + e.terra!.conto(f.id).giornate, 0);
    expect(tot).toBeGreaterThan(1000); expect(tot).toBeLessThanOrEqual(30 * 365 * 0.75 + 1);
  });
});

describe("malcontento e partenze", () => {
  const media = (e: Economia) => e.famiglie.reduce((t, f) => t + e.terra!.conto(f.id).malcontento, 0) / Math.max(1, e.famiglie.length);
  it("a parità di partita, più contributo porta più malcontento", () => {
    const m = (["nessuno", "leggero", "medio", "pesante"] as Contributo[]).map((c) => {
      const e = comunita(7, c); let t = 0; for (let i = 0; i < 2 * P; i++) { gioca(e, "prudente"); e.step(); t += media(e); } return t;
    });
    for (let i = 1; i < 4; i++) expect(m[i]).toBeGreaterThan(m[i - 1]);
  });
  it("una famiglia scontenta per più stagioni se ne va con le sue scorte, e il suo campo torna comune", () => {
    const e = comunita(8, "pesante", "chiuso"); let via = 0, passi = 0;
    for (const f of e.famiglie) { f.scorte.farro = Math.round(f.scorte.farro * 0.2); f.scorte.fave = 0; }
    for (; passi < 4 * P && !via; passi++) {
      const prima = e.famiglie.length, m2 = campiM2(e), r = e.step(); via = r.partenze!.length;
      if (via) { expect(e.famiglie.length).toBeLessThan(prima); expect(famiglieM2(e) + comuneM2(e)).toBe(m2); expect(r.partenze![0].persone).toBeGreaterThan(0); }
    }
    expect(via).toBeGreaterThan(0); expect(passi).toBeGreaterThan(TD.partenze.passi); // mai subito
  });
});

describe("eredità", () => {
  it("quando una coppia lascia la casa, terra e scorte si dividono e il totale resta uguale", () => {
    const e = comunita(9), f = e.famiglie[0], m2 = famiglieM2(e), kg = grano(e);
    e.terra!.eredita(f.id, 999, 2, 7);
    expect(e.terra!.terraDi(999)).toBe(Math.floor((5000 * 2) / 7)); expect(e.terra!.terraDi(f.id) + e.terra!.terraDi(999)).toBe(5000);
    expect(famiglieM2(e) + e.terra!.terraDi(999)).toBe(m2); expect(grano(e)).toBe(kg);
  });
});

describe("nel mondo", () => {
  const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
  const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
  const giorni = (w: World, g: number) => { for (let i = 0; i < g * ETA_REGIA.tickPerGiorno; i++) w.step(); };
  it("nel mondo ogni famiglia ha il mezzo ettaro, il campo si semina tutto e in due anni nessuno muore di fame", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!; let fame = 0;
    while (e.passo < 104) { const k = e.passo; while (e.passo === k) w.step(); fame += w.ultimoEsito!.mortiFame; }
    expect(fame).toBe(0); for (const f of e.famiglie) expect(e.terra!.terraDi(f.id)).toBeGreaterThanOrEqual(4999);
  }, 120_000);
  it("comandi, salvataggio a metà e ripresa identica; un salvataggio vecchio si apre e riceve i campi", () => {
    const w = new World(grid, ETA_REGIA, 5), campo = w.economia!.posti.find((p) => p.tipo === "campo")!;
    expect(famiglieM2(w.economia!)).toBeGreaterThan(0);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "contributo", livello: "medio" } });
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "granaio", regola: "mezza" } });
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "assegnaTerra", id: campo.id } });
    giorni(w, 100);
    expect([w.economia!.terra!.contributo, w.economia!.terra!.granaio]).toEqual(["medio", "mezza"]);
    const s = JSON.parse(JSON.stringify(saveWorld(w, "t"))), b = loadWorld(s, grid, ETA_REGIA, "t");
    expect(b.stateHash()).toBe(w.stateHash());
    giorni(w, 40); giorni(b, 40);
    expect(b.stateHash()).toBe(w.stateHash());
    const v = JSON.parse(JSON.stringify(saveWorld(w, "t"))); v.versione = 10; delete v.economia.terra; delete v.economia.mercato; v.improntaStato = w.stateHash(true, true, true, false, false, false);
    const o = loadWorld(v, grid, ETA_REGIA, "t");
    expect(famiglieM2(o.economia!)).toBeGreaterThan(0); expect(famiglieM2(o.economia!) + comuneM2(o.economia!)).toBe(campiM2(o.economia!));
  }, 60000);
});
