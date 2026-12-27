import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AcquaBere, type AcquaBereDati, type PuntoAcqua } from "../src/core/acqua_bere";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import type { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), acque, RU), DAY = ETA_REGIA.tickPerGiorno;
const D = ETA_REGIA.acquaBere as AcquaBereDati, VIA = { velocitaMh: 4000, fattorePercorso: 1.3, oreLavoro: 8 }, GL = 0.75;
const mondo = () => new World(R.grid, ETA_REGIA, 1, R.acque);
const fam = (id: number) => ({ id, uomini: 1, donne: 1, anziani: 1, bambini: 2 });
const punto = (chiave: string, m: number, litriGiorno = 1e6, tipo: PuntoAcqua["tipo"] = "fonte", salitaM = 0): PuntoAcqua => ({ chiave, tipo, nome: chiave, litriGiorno, strada: () => ({ m, salitaM }) });
const casa = () => ({ x: 0, y: 0 });

describe("acqua da bere", () => {
  it("si va al punto più comodo; quando finisce, al successivo", () => {
    const A = new AcquaBere(D, VIA), g = [1, 2, 3].map(fam), uno = A.bisogno(g[0]);
    A.passo(g, casa, [punto("lontano", 400), punto("vicino", 60, uno * 1.5)], 7);
    expect(A.famiglie.get(1)!.prese).toEqual([{ chiave: "vicino", litri: uno }]);
    expect(A.famiglie.get(2)!.prese.map((p) => p.chiave).sort()).toEqual(["lontano", "vicino"]);
    expect(A.famiglie.get(3)!.prese[0].chiave).toBe("lontano");
    for (const a of A.famiglie.values()) expect(a.copertura).toBe(1);
  });
  it("più l'acqua è lontana e in salita, meno lavoro resta; con l'acqua in casa se ne guadagna un poco", () => {
    const resa = (m: number, s: number) => { const A = new AcquaBere(D, VIA); A.passo([fam(1)], casa, [punto("p", m, 1e6, "fonte", s)], 7); return A.resa(fam(1), GL); };
    expect(resa(20, 0)).toBeGreaterThan(1); expect(resa(20, 0)).toBeLessThanOrEqual(D.casa.resaMassima);
    expect(resa(300, 60)).toBeLessThan(resa(300, 0)); expect(resa(900, 60)).toBeLessThan(resa(300, 60)); expect(resa(1500, 60)).toBeGreaterThanOrEqual(D.casa.resaMinima);
  });
  it("una famiglia non cambia punto per una differenza da poco", () => {
    const A = new AcquaBere(D, VIA); A.passo([fam(1)], casa, [punto("a", 300), punto("b", 310)], 7); expect(A.famiglie.get(1)!.prese[0].chiave).toBe("a");
    A.passo([fam(1)], casa, [punto("a", 310), punto("b", 300)], 7); expect(A.famiglie.get(1)!.prese[0].chiave).toBe("a");
    A.passo([fam(1)], casa, [punto("a", 310), punto("b", 100)], 7); expect(A.famiglie.get(1)!.prese[0].chiave).toBe("b");
  });
  it("la sete uccide solo se l'acqua manca del tutto per giorni; poca acqua toglie lavoro", () => {
    const A = new AcquaBere(D, VIA), g = [fam(1)];
    for (let k = 0; k < 5; k++) A.passo(g, casa, [punto("p", 50, A.bisogno(g[0]) / 2)], 7);
    expect(A.famiglie.get(1)!.copertura).toBeCloseTo(0.5, 1); expect(A.muore(1)).toBe(false); expect(A.resa(g[0], GL)).toBeLessThan(0.9);
    A.passo(g, casa, [], 7); expect(A.muore(1)).toBe(false);
    A.passo(g, casa, [], 7); expect(A.muore(1)).toBe(true);
    A.passo(g, casa, [punto("p", 50)], 7); expect(A.muore(1)).toBe(false); expect(A.famiglie.get(1)!.giorniSenza).toBe(0);
  });
  it("il villaggio di partenza beve tutto, non dalla palude, e lavora come prima", () => {
    const w = mondo(), e = w.economia!, A = e.acqua!; expect(A.famiglie.size).toBe(e.famiglie.length);
    let resa = 0, adulti = 0; for (const f of e.famiglie) { expect(A.famiglie.get(f.id)!.copertura).toBe(1); const n = f.uomini + f.donne; resa += A.resa(f, GL) * n; adulti += n; }
    expect(resa / adulti).toBeGreaterThan(0.98); expect(resa / adulti).toBeLessThan(1.02);
    expect(new Set([...A.famiglie.values()].map((a) => a.prese[0].chiave)).has("s:Fonte di Giuturna (Foro)")).toBe(true);
  });
  it("una cisterna finita sul colle serve chi le sta vicino e gli rende tempo", () => {
    const w = mondo(), e = w.economia!, E = w.edifici!, c = [...e.case.entries()][0]; let ed = null;
    for (let r = 4; r < 60 && !ed; r += 2) for (let k = 0; k < 12 && !ed; k++) ed = E.posaFinita(w.mondoEdifici(), "cisterna", Math.round(c[1].x + r * Math.cos(k / 2)), Math.round(c[1].y + r * Math.sin(k / 2)), 0);
    expect(ed).not.toBeNull(); w.edifici!.lista.find((q) => q.id === ed!.id)!.acquaL = 30000; const prima = new Map([...e.acqua!.famiglie].map(([id, a]) => [id, a.ore]));
    while (e.passo < 1) w.step();
    const usa = [...e.acqua!.famiglie].filter(([, a]) => a.prese[0].chiave === `e${ed!.id}`); expect(usa.length).toBeGreaterThan(0);
    for (const [id, a] of usa) expect(a.ore).toBeLessThan(prima.get(id)!);
  });
  it("salvata e ricaricata, la partita continua identica; una partita vecchia si apre senza sete", () => {
    const w = mondo(); while (w.tick < 9 * DAY + 40) w.step();
    const s = JSON.parse(JSON.stringify(saveWorld(w, "x"))), v = loadWorld(s, R.grid, ETA_REGIA, "x", R.acque);
    for (let k = 0; k < 8 * DAY; k++) { w.step(); v.step(); } expect(v.stateHash()).toBe(w.stateHash());
    const z = mondo(); while (z.tick < 9 * DAY) z.step(); const vecchio = JSON.parse(JSON.stringify(saveWorld(z, "x")));
    delete vecchio.economia.acqua; vecchio.versione = 24; vecchio.improntaStato = z.stateHash(true, true, true, true, true, false);
    const o = loadWorld(vecchio, R.grid, ETA_REGIA, "x", R.acque); for (const a of o.economia!.acqua!.famiglie.values()) expect(a.copertura).toBe(1);
  });
});
