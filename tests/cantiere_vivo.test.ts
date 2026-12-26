// Cantiere vivo dei ponti (data/ponti/cantiere.json): i materiali viaggiano, si ammucchiano, si adoperano; molte fasi; zattera dove l'acqua è profonda.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { datiTipo, partiDi, partiPonte, preventivoPonte, serveZattera } from "../src/core/ponti";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno, EST: [number, number] = [604, 712], OVEST: [number, number] = [587, 702];
const nuovo = (legna = 90000) => { const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; for (const f of w.economia!.famiglie) f.esperienza.carpentiere = 100; w.step(); w.economia!.granaio.legna += legna; return w; };
const posa = (w: World, tipo = "pali") => { w.enqueue({ tick: w.tick + 1, kind: "ponte", a: EST, b: OVEST, tipo }); w.step(); return w.ponti!.lista[0]; };
const passi = (w: World, n: number) => { for (let k = 0; k < n; k++) w.step(); };
const pileKg = (w: World) => w.ponti!.lista.reduce((t, p) => t + (p.pila?.legnoDuro ?? 0) + (p.viaggi ?? []).reduce((s, v) => s + (v.m === "legnoDuro" ? v.kg : 0), 0), 0);

describe("cantiere vivo", () => {
  it("almeno otto tappe; le fasi fini hanno lo stesso legno di prima più la zattera d'opera, e quasi le stesse giornate", () => {
    const w = nuovo(), P = w.ponti!;
    for (const tipo of ["pali", "puntoni"]) {
      const r = P.prova(w.mondoPonti(), EST, OVEST, { tipo }), D = datiTipo(P.dati, tipo), vecchio = structuredClone(D); delete vecchio.cantiere;
      const a = r.preventivo!, b = preventivoPonte(r.progetto!, r.sito, vecchio), kg = (x: typeof a) => x.fasi.reduce((t, f) => t + (f.materiali.legnoDuro ?? 0) + (f.materiali.travi ?? 0), 0);
      expect(b.fasi).toHaveLength(partiPonte(r.progetto!.campateCm.length).length);
      expect(a.fasi).toHaveLength(partiDi(r.progetto!, D).length); expect(a.fasi.length).toBeGreaterThan(b.fasi.length);
      expect(Math.abs(kg(a) - kg(b) - (serveZattera(r.progetto!, D) ? D.cantiere!.zattera.legnoKg : 0))).toBeLessThan(a.fasi.length);
      const g = (x: typeof a) => x.fasi.reduce((t, f) => t + f.giornate, 0); expect(Math.abs(g(a) - g(b))).toBeLessThan(g(b) * 0.06 + D.cantiere!.zattera.giornate);
    }
    posa(w); expect(P.info()[0].cant!.tappe.length).toBeGreaterThanOrEqual(8);
  });
  it("la zattera d'opera serve solo se una fila di pali sta in acqua profonda", () => {
    const w = nuovo(), r = w.ponti!.prova(w.mondoPonti(), EST, OVEST), D = w.ponti!.dati;
    expect(Math.max(...r.progetto!.file.map((f) => f.acquaCm!))).toBeGreaterThan(D.cantiere!.acquaAPiediCm); expect(serveZattera(r.progetto!, D)).toBe(true);
    const basso = { ...r.progetto!, file: r.progetto!.file.map((f) => ({ ...f, acquaCm: 80 })) };
    expect(serveZattera(basso, D)).toBe(false); expect(partiDi(basso, D).some((q) => q.tipo === "zattera")).toBe(false);
  });
  it("il legno esce dalla scorta alla partenza, si adopera solo dopo l'arrivo, e niente si perde", () => {
    const w = nuovo(), p = posa(w); let k = 0; const tronchi = () => p.viaggi!.find((v) => v.m === "legnoDuro")!; while (!tronchi() && k++ < DAY) w.step();
    const v = tronchi(); expect(v.m).toBe("legnoDuro"); expect(p.pila!.legnoDuro).toBe(0); expect(v.via.length).toBeGreaterThan(1);
    const kg = v.kg, prima = w.economia!.granaio.legna + pileKg(w); passi(w, v.arriva - w.tick); expect(p.pila!.legnoDuro).toBeGreaterThanOrEqual(kg);
    expect(w.economia!.granaio.legna + pileKg(w)).toBeLessThanOrEqual(prima); // nel mezzo solo i focolari
    const pr = w.ponti!.fabbisogno(p, w.economia!); expect(pr.legnoDuro).toBeGreaterThan(0);
    // chiudere il cantiere rende quello che c'è
    const scorta = w.economia!.granaio.legna, resto = pileKg(w); w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: w.ponti!.posto.get(p.id)! } }); w.step();
    expect(w.ponti!.lista).toHaveLength(0); expect(Math.abs(w.economia!.granaio.legna - scorta - resto)).toBeLessThan(60);
  });
  it("i tronchi vengono dal taglio del bosco dove si lavora; il piazzale è asciutto, libero e sulla riva del villaggio", () => {
    const w = nuovo(); let ok = false;
    for (const [x, y] of [[852, 640], [828, 664]]) {
      const n = w.economia!.posti.length; w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 10, zona: [[x, y], [x + 24, y], [x + 24, y + 24], [x, y + 24]] } }); w.step();
      if (w.economia!.posti.length > n) { ok = true; break; }
    }
    expect(ok).toBe(true); passi(w, DAY); const p = posa(w); passi(w, DAY * 2);
    expect(p.viaggi!.map((v) => v.da)).toContain("dal taglio del bosco");
    const [x, y] = p.piazza!, k = y * w.size + x; expect(w.water[k]).toBe(0); expect(w.opera[k]).toBe(0); const S = (w as unknown as { sponde: { di(c: [number, number]): number } }).sponde; expect(S.di([x, y])).toBe(S.di(EST));
  });
  it("le pietre che in magazzino non ci sono vengono dalla roccia, su un viaggio; chi monta la spalla usa solo quelle arrivate", () => {
    const w = nuovo(), p = posa(w), visti = new Set<string>(); let messe = 0;
    for (let d = 0; d < 12 * DAY; d++) { w.step(); for (const v of p.viaggi!) if (v.m === "pietra") { visti.add(v.da); if (v.da === "dalla roccia affiorante") expect(v.raccolta).toBe(true); } messe = Math.max(messe, p.pila!.raccolta ?? 0); expect(p.pila!.pietra).toBeGreaterThanOrEqual(p.pila!.raccolta ?? 0); }
    expect([...visti]).toContain("dalla roccia affiorante"); expect(messe).toBeGreaterThan(500);
    expect(p.cantiere!.fase).toBeGreaterThan(w.ponti!.parti(p).findIndex((q) => q.tipo === "rive"));
  });
  it("salvare e ricaricare a metà cantiere dà lo stesso seguito; guardare non cambia i conti", () => {
    const w = nuovo(), p = posa(w); passi(w, DAY * 6); expect(p.pila).toBeDefined();
    const L = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "p"))), grid, ETA_REGIA, "p"); L.cantieriAttivi = true;
    for (let d = 0; d < 4; d++) { passi(w, DAY); w.ponti!.info(); passi(L, DAY); }
    expect(L.ponti!.lista[0]).toEqual(w.ponti!.lista[0]);
  });
  it("un cantiere di prima della versione 79 continua con le sue fasi e prende il legno dalla scorta", () => {
    const w = nuovo(), p = posa(w); for (const k of ["piazza", "pila", "viaggi", "nViaggio"] as const) delete p[k];
    expect(w.ponti!.parti(p)).toEqual(partiPonte(p.progetto.campateCm.length)); expect(w.ponti!.info()[0].cant).toBeNull();
  });
});
