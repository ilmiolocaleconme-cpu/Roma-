import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { giroAcqua } from "../src/core/acqua_bere";
import { expandBase, parseBase } from "../src/core/base";
import type { Edificio } from "../src/core/edifici";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import type { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";
import { acquaioli, momentoGiro } from "../src/sim/acquaioli";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), acque, RU), DAY = ETA_REGIA.tickPerGiorno, D = ETA_REGIA.acquaBere!, AN = ETA_REGIA.animaliLavoro!;
function mondo(): { w: World; k: Edificio } {
  const w = new World(R.grid, ETA_REGIA, 1, R.acque), c = [...w.economia!.case.values()][0];
  for (let r = 4; r < 90; r += 3) for (let i = 0; i < 16; i++) { const e = w.edifici!.posaFinita(w.mondoEdifici(), "cisterna", Math.round(c.x + r * Math.cos(i * 0.39)), Math.round(c.y + r * Math.sin(i * 0.39)), 0); if (e) return { w, k: w.edifici!.lista[w.edifici!.lista.length - 1] }; }
  throw new Error("nessun posto per la cisterna");
}
const manda = (w: World, op: object) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op } as never); w.step(); };
const fino = (w: World, g: number) => { while (w.tick < g * DAY) w.step(); };

describe("quanta acqua si porta", () => {
  const via = { m: 700, salitaM: 60 }, niente = { asino: 0, cavallo: 0, bue: 0 }, giro = (n: number, s: Partial<typeof niente>, v = via) => giroAcqua(D, n, n * 0.75, { ...niente, ...s }, v, 8, AN, 4000);
  it("con gli asini molta di più che a spalla; una persona ne guida tre", () => {
    expect(giro(1, { asino: 3 }).litri).toBeGreaterThan(giro(1, {}).litri * 2.5);
    const g = giro(2, { asino: 4 }); expect(g.guide).toBe(2); expect(g.aSpalla).toBe(0); expect(giro(1, { asino: 9 }).bestie.asino).toBe(3);
    expect(giro(1, { bue: 1 }).litri).toBeGreaterThan(giro(1, {}).litri); expect(giro(0, { asino: 3 }).litri).toBe(0);
  });
  it("più lontano e più in salita, meno acqua", () => { expect(giro(2, {}, { m: 1400, salitaM: 60 }).litri).toBeLessThan(giro(2, {}).litri); expect(giro(2, {}, { m: 700, salitaM: 0 }).litri).toBeGreaterThan(giro(2, {}).litri); });
});

describe("acquaioli nel mondo", () => {
  it("riempiono la cisterna dal Tevere, con gli asini di più; piena, smettono", () => {
    const { w, k } = mondo(); manda(w, { op: "acquaioli", edificio: k.id, lavoratori: 2 }); const p = w.acquaioliDi(k.id)!; expect(p.fonte).toBe("tevere");
    fino(w, 10); const a = w.giroAcquaioli(p)!; expect(a.nome).toBe("Tevere"); expect(a.aSpalla).toBe(2); expect(p.litri).toBeGreaterThan(0);
    manda(w, { op: "animali", id: p.id, specie: "asino", n: 4 }); const c = w.giroAcquaioli(p)!; expect(c.bestie.asino).toBe(4); expect(c.litri).toBeGreaterThan(a.litri * 2);
    fino(w, 40); expect(k.acquaL!).toBeGreaterThan(15000);
    k.acquaL = 39990; fino(w, w.tick / DAY + 1); expect(k.acquaL!).toBeLessThanOrEqual(40000); k.acquaL = 40000; expect(w.economia!.cisternaPiena!(p)).toBe(true);
  });
  it("si sceglie Tevere o fonte; dalla fonte non si toglie l'acqua alle famiglie", () => {
    const { w, k } = mondo(); manda(w, { op: "acquaioli", edificio: k.id, lavoratori: 3 }); const p = w.acquaioliDi(k.id)!, t = w.fonteAcquaioli(p)!.m;
    manda(w, { op: "acquaioli", edificio: k.id, fonte: "fonte" }); expect(w.economia!.posti.filter((q) => q.tipo === "acqua")).toHaveLength(1);
    const f = w.fonteAcquaioli(p)!; expect(f.m).toBeLessThan(t); expect(w.giroAcquaioli(p)!.litri + w.economia!.acqua!.presi(f.punto.chiave)).toBeLessThanOrEqual(f.punto.litriGiorno);
  });
  it("demolita la cisterna il posto si chiude e gli asini tornano liberi", () => {
    const { w, k } = mondo(); manda(w, { op: "acquaioli", edificio: k.id }); const p = w.acquaioliDi(k.id)!; manda(w, { op: "animali", id: p.id, specie: "asino", n: 2 }); expect(w.animali!.alLavoro("asino")).toBe(2);
    w.enqueue({ tick: w.tick + 1, kind: "demolisci", id: k.id }); fino(w, 15); expect(w.acquaioliDi(k.id)).toBeUndefined(); expect(w.animali!.alLavoro("asino")).toBe(0);
  });
  it("salvata e ricaricata continua identica", () => {
    const { w, k } = mondo(); manda(w, { op: "acquaioli", edificio: k.id, lavoratori: 3 }); manda(w, { op: "animali", id: w.acquaioliDi(k.id)!.id, specie: "asino", n: 3 }); fino(w, 9);
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "x"))), R.grid, ETA_REGIA, "x", R.acque); fino(w, 25); fino(v, 25); expect(v.stateHash()).toBe(w.stateHash());
  });
});

describe("acquaioli visibili", () => {
  it("il giro va nell'ordine: riempie, carica, sale, versa, scende", () => {
    const visti: string[] = []; for (let t = 0; t < 3000; t += 5) { const m = momentoGiro(t, 800, 1, true); if (visti[visti.length - 1] !== m.momento) visti.push(m.momento); expect(m.q).toBeGreaterThanOrEqual(0); expect(m.q).toBeLessThanOrEqual(1); }
    expect(visti.slice(0, 6)).toEqual(["riempie", "carica", "sale", "versa", "scende", "riempie"]); expect(momentoGiro(0, 800, 1, false).momento).toBe("riempie");
  });
  it("si vedono persone e asini assegnati, e il disegno non cambia i conti", () => {
    const { w, k } = mondo(), { w: z, k: j } = mondo(); for (const [q, id] of [[w, k.id], [z, j.id]] as const) { manda(q, { op: "acquaioli", edificio: id, lavoratori: 2 }); manda(q, { op: "animali", id: q.acquaioliDi(id)!.id, specie: "asino", n: 4 }); }
    while (w.tick < 8 * DAY) { w.step(); if (w.tick % 20 === 0) acquaioli(w); } fino(z, 8); expect(z.stateHash()).toBe(w.stateHash());
    while (w.momentoDelGiorno()!.momento !== "giorno") w.step(); const V = acquaioli(w); expect(V.filter((v) => !v.bestia)).toHaveLength(2); expect(V.filter((v) => v.bestia)).toHaveLength(4);
    while (w.momentoDelGiorno()!.momento !== "notte") w.step(); expect(acquaioli(w)).toHaveLength(0);
  });
});
