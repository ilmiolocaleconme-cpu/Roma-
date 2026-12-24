// Banco strategico: coerenza (niente dal nulla), determinismo, salvataggio a metà, coda di eventi ordinata.
import { describe, expect, it } from "vitest";
import { Coda } from "../src/strategia/coda";
import { esegui } from "../src/strategia/banco";
import { avanza, carica, contesto, crea, salva, type DatiMondo } from "../src/strategia/mondo";
import dati from "../data/strategia/italia_753.json";
import regole from "../data/strategia/regole_eta_regia.json";
import economia from "../data/economia/eta_regia.json";
import type { EconomiaDati } from "../src/core/economy";

const C = contesto(dati as unknown as DatiMondo, regole, economia as unknown as EconomiaDati);

describe("coda di eventi", () => {
  it("ordina per tempo e, a parità, per id (ordine di inserimento)", () => {
    const c = new Coda<string>();
    c.metti(5, "c"); c.metti(1, "a"); c.metti(5, "d"); c.metti(1, "b"); c.metti(3, "x");
    const out: string[] = []; let e;
    while ((e = c.prendiEntro(10))) out.push(e.dati);
    expect(out).toEqual(["a", "b", "x", "c", "d"]);
  });
  it("non restituisce eventi oltre il tempo chiesto", () => {
    const c = new Coda<number>(); c.metti(7, 1);
    expect(c.prendiEntro(6)).toBeUndefined();
    expect(c.prendiEntro(7)?.dati).toBe(1);
    expect(c.lunghezza).toBe(0);
  });
});

describe("banco strategico 100 anni", () => {
  for (const seme of [1, 2, 3]) {
    it(`seme ${seme}: conti in pari a ogni stagione, corse identiche, ripresa da salvataggio identica`, () => {
      const r = esegui({ anni: 100, seme, controlli: true });
      expect(r.errori).toEqual([]);
      expect(r.stagioniControllate).toBe(400);
      expect(r.determinismo).toEqual({ stessaCorsa: true, ripresa: true });
    });
  }

  it("semi diversi danno storie diverse", () => {
    expect(esegui({ anni: 30, seme: 1 }).impronta).not.toBe(esegui({ anni: 30, seme: 2 }).impronta);
  });

  it("un evento storico si risolve una sola volta anche salvando e ricaricando a cavallo", () => {
    const S = crea(C, 7);
    avanza(S, C, 13 * 365 + 200); // appena prima della partenza dei coloni per Cuma (740 a.C.)
    const S2 = carica(salva(S));
    avanza(S2, C, 20 * 365);
    expect(S2.storiciFatti).toEqual([0]);
    expect(S2.cronaca.filter((v) => v.tipo === "fondazione" && v.testo.includes("Cuma"))).toHaveLength(1);
    expect(S2.ins.find((i) => i.nome === "Cuma")?.fondatoAnno).toBe(-740);
  });

  it("le stesse regole per tutti: nel codice non c'è nessun caso speciale per Roma", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["mondo.ts", "coda.ts"]) expect(readFileSync(`src/strategia/${f}`, "utf8")).not.toMatch(/["']roma["']|Romani/);
  });

  it("le merci viaggiano: una carovana parte, resta in viaggio e arriva dopo i giorni di cammino", () => {
    const S = crea(C, 1);
    avanza(S, C, 134); // primo autunno: mercati
    const v = S.viaggi.find((x) => x.tipo === "carovana");
    expect(v).toBeDefined();
    const evento = S.coda.heap.find((e) => e.dati.k === "arrivo" && (e.dati as { viaggio: number }).viaggio === v!.id)!;
    expect(evento.t).toBeGreaterThan(134);
    avanza(S, C, evento.t);
    expect(S.viaggi.find((x) => x.id === v!.id)).toBeUndefined();
  });
});

describe("il controllo dei conti se ne accorge", () => {
  it("una merce o una persona aggiunta di nascosto viene segnalata", async () => {
    const { fotografa, verificaConti } = await import("../src/strategia/mondo");
    const S = crea(C, 1), f0 = fotografa(S), c0 = structuredClone(S.conti);
    avanza(S, C, 400);
    expect(verificaConti(S, f0, c0)).toEqual([]);
    S.ins[0].scorte.sale += 1; S.ins[1].pop.u += 1;
    expect(verificaConti(S, f0, c0).join(" ")).toMatch(/sale.*persone/);
  });
});

describe("opere: fortificazioni e strade", () => {
  it("le fortificazioni alzano la difesa in proporzione al loro stato", async () => {
    const { bonusDifese } = await import("../src/strategia/mondo");
    const S = crea(C, 1), roma = S.ins.find((i) => i.nome === "Roma")!;
    expect(bonusDifese(C, roma)).toBe(1);
    roma.difese.palizzata = 1; roma.difese.fossato = 0.5;
    expect(bonusDifese(C, roma)).toBeCloseTo(1 + regole.opere.difese.palizzata.bonus + 0.5 * regole.opere.difese.fossato.bonus);
  });
  it("una strada accorcia il viaggio tra i due capi e solo tra loro", async () => {
    const { giorni } = await import("../src/strategia/mondo");
    const S = crea(C, 1), a = S.ins.find((i) => i.nome === "Gabii")!, b = S.ins.find((i) => i.nome === "Saline della foce (riva sinistra)")!, c = S.ins.find((i) => i.nome === "Tibur")!;
    const prima = giorni(C, a, b, undefined, S), altra = giorni(C, a, c, undefined, S);
    S.strade.push({ a: Math.min(a.id, b.id), b: Math.max(a.id, b.id), km: 36, anno: -750, popolo: a.popolo }); S.reteVersione++;
    expect(giorni(C, a, b, undefined, S)).toBeLessThan(prima);
    expect(giorni(C, a, c, undefined, S)).toBe(altra);
  });
  it("in 100 anni si fortifica e si aprono strade; la legna riservata è nei conti", () => {
    const r = esegui({ anni: 100, seme: 1 });
    expect(r.S.strade.length).toBeGreaterThan(0);
    expect(r.S.ins.some((i) => i.attivo && i.difese.palizzata > 0)).toBe(true);
    expect(r.S.conti.consumato.legna).toBeGreaterThan(0);
  });
});

describe("rete: Tevere, guadi e ponti", () => {
  it("i luoghi stanno sulla riva giusta del Tevere", async () => {
    const { riva } = await import("../src/strategia/rete");
    const S = crea(C, 1), lato = (n: string) => riva(S.ins.find((i) => i.nome === n)!, C.fiumi[0]);
    const destra = ["Veio", "Caere", "Capena", "Falerii", "Saline della foce (riva destra)"].map(lato);
    const sinistra = ["Roma", "Fidenae", "Crustumerium", "Antemnae", "Ficana", "Saline della foce (riva sinistra)", "Cures", "Eretum"].map(lato);
    expect(new Set(destra).size).toBe(1);
    expect(new Set(sinistra).size).toBe(1);
    expect(destra[0]).not.toBe(sinistra[0]);
  });
  it("si passa il fiume solo ai guadi, che in piena costano di più; un ponte accorcia", async () => {
    const { giorniRete, passaggiUsati } = await import("../src/strategia/rete");
    const S = crea(C, 1), id = (n: string) => S.ins.findIndex((i) => i.nome === n);
    const roma = id("Roma"), veio = id("Veio"), km = C.R.viaggio.terraKmGiorno;
    S.t = 120; // agosto: magra
    const magra = giorniRete(S, C, roma, veio, km);
    expect(passaggiUsati(S, C, roma, veio, km).length).toBeGreaterThan(0);
    S.t = 260; // gennaio: piena
    const piena = giorniRete(S, C, roma, veio, km);
    expect(piena).toBeGreaterThan(magra);
    for (const p of S.passaggi) p.ponte = 1;
    S.reteVersione++;
    expect(giorniRete(S, C, roma, veio, km)).toBeLessThan(piena);
  });
  it("il ponte è una tecnica: palizzate → carpenteria → travi → ponte, e si diffonde ai vicini", () => {
    const S0 = crea(C, 1);
    expect(S0.popoli.every((p) => !(p.tecniche.ponteLegno >= 1))).toBe(true);
    const r = esegui({ anni: 100, seme: 2 });
    const sanno = r.S.popoli.filter((p) => p.tecniche.ponteLegno >= 1);
    expect(sanno.length).toBeGreaterThan(1);
    const testo = r.S.cronaca.map((e) => e.testo).join("\n");
    expect(testo).toMatch(/dall'esperienza delle palizzate/);
    expect(testo).toMatch(/dai vicini/);
    expect(testo).toMatch(/dall'esperienza dei carpentieri/);
    // prima la carpenteria, poi il ponte, per ogni popolo
    for (const p of sanno) {
      const t = (re: RegExp) => r.S.cronaca.find((x) => re.test(x.testo) && x.testo.includes(p.nome))?.t ?? Infinity;
      expect(t(/imparano la carpenteria/)).toBeLessThan(t(/imparano a costruire il ponte/));
    }
    expect(r.S.conti.prodotto.travi).toBeGreaterThan(0);
    // le travi si squadrano solo nelle botteghe del carpentiere
    expect(r.S.ins.some((i) => i.botteghe.length > 0)).toBe(true);
    for (const i of r.S.ins) if (i.botteghe.length) expect(r.S.popoli.some((p) => p.tecniche.carpenteria >= 1)).toBe(true);
    expect(testo).toMatch(/apre la prima bottega del carpentiere/);
    // ogni ponte è stato costruito da chi sapeva già farlo
    for (const e of r.S.cronaca.filter((e) => /costruiscono un ponte/.test(e.testo))) {
      const chi = r.S.popoli.find((p) => e.testo.includes(p.nome))!;
      const imparato = r.S.cronaca.find((x) => /imparano a costruire il ponte/.test(x.testo) && x.testo.includes(chi.nome));
      expect(imparato && imparato.t <= e.t).toBe(true);
    }
  });
});
