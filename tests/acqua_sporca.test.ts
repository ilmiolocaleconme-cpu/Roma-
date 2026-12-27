import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AcquaBere, quantoSporca, type AcquaBereDati, type PuntoAcqua } from "../src/core/acqua_bere";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import type { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), acque, RU), DAY = ETA_REGIA.tickPerGiorno;
const D = ETA_REGIA.acquaBere as AcquaBereDati, N = D.sporca, VIA = { velocitaMh: 4000, fattorePercorso: 1.3, oreLavoro: 8 }, GL = 0.75, FORO = "s:Fonte di Giuturna (Foro)";
const mondo = () => new World(R.grid, ETA_REGIA, 1, R.acque);
const fam = { id: 1, uomini: 1, donne: 1, anziani: 1, bambini: 2 }, casa = () => ({ x: 0, y: 0 });
const punto = (chiave: string, m: number, qualita: number, vista = qualita): PuntoAcqua => ({ chiave, tipo: "fonte", nome: chiave, litriGiorno: 1e6, strada: () => ({ m, salitaM: 0 }), bonta: () => ({ qualita, vista, perche: [] }) });
const beve = (q: number, volte: number) => { const A = new AcquaBere(D, VIA); for (let k = 0; k < volte; k++) A.passo([fam], casa, [punto("p", 50, q)], 7); return A; };
const p = (w: World, chiave: string) => w.puntiAcqua().find((q) => q.chiave === chiave)!;

describe("acqua sporca", () => {
  it("chi beve male lavora meno, muore solo se dura, e poi guarisce", () => {
    const sana = beve(1, 20); expect(sana.male(1)).toBe(0); expect(beve(N.sicura, 20).male(1)).toBe(0);
    const poco = beve(0.3, 2); expect(poco.male(1)).toBeGreaterThan(0); expect(poco.muoreDiAcqua(1)).toBe(0);
    const tanto = beve(0.3, 12); expect(tanto.muoreDiAcqua(1)).toBeGreaterThan(0); expect(tanto.resa(fam, GL)).toBeLessThan(sana.resa(fam, GL));
    for (let k = 0; k < 20; k++) tanto.passo([fam], casa, [punto("p", 50, 1)], 7); expect(tanto.male(1)).toBe(0); expect(tanto.muoreDiAcqua(1)).toBe(0);
  });
  it("si evita l'acqua che si vede sporca, non quella che sembra buona; il divieto manda altrove", () => {
    const A = new AcquaBere(D, VIA), va = (punti: PuntoAcqua[]) => { A.passo([fam], casa, punti, 7); return A.famiglie.get(1)!.prese[0]?.chiave; };
    expect(va([punto("sporca", 100, 0.2), punto("buona", 200, 1)])).toBe("buona");
    const B = new AcquaBere(D, VIA), due = [punto("inganna", 100, 0.2, 1), punto("buona", 200, 1)]; B.passo([fam], casa, due, 7); expect(B.famiglie.get(1)!.prese[0].chiave).toBe("inganna");
    expect(B.senzaDi("inganna", [fam], casa, due)).toBe(0); expect(B.senzaDi("inganna", [fam], casa, due.slice(0, 1))).toBe(1);
    B.vietati.add("inganna"); B.passo([fam], casa, due, 7); expect(B.famiglie.get(1)!.prese[0].chiave).toBe("buona");
  });
  it("lo sporco scende con la corrente: a valle sì, a monte no", () => {
    const via = [0, 50, 100, 150, 200].map((y, k) => ({ x: 0, y, quota: 1000 - k * 50 })), s = { x: 10, y: 100, quota: 1200, forza: 0.6, siVede: true, nome: "conceria" };
    expect(quantoSporca(N, s, "ruscello", via[0], via, 2)).toBe(0); const qui = quantoSporca(N, s, "ruscello", via[2], via, 2), giu = quantoSporca(N, s, "ruscello", via[4], via, 2);
    expect(qui).toBeGreaterThan(giu); expect(giu).toBeGreaterThan(0); expect(quantoSporca(N, s, "tevere", via[4], via, 2)).toBeLessThan(giu);
    expect(quantoSporca(N, { ...s, quota: 100 }, "fonte", via[2], null, 2)).toBe(0);
  });
  it("all'inizio la fonte del Foro è pulita; coi recinti addosso si guasta e nessuno lo vede", () => {
    const w = mondo(), c = w.centroVillaggio(); expect(p(w, FORO).bonta(c)).toEqual({ qualita: 1, vista: 1, perche: [] });
    const f = p(w, FORO).cella(c)!, S = w.size; let su: [number, number] | null = null;
    for (let r = 4; r < 40 && !su; r++) for (let a = 0; a < 24 && !su; a++) { const x = Math.round(f[0] + r * Math.cos(a / 4)), y = Math.round(f[1] + r * Math.sin(a / 4)); if (w.height[y * S + x] >= w.height[f[1] * S + f[0]]) su = [x, y]; }
    for (const g of w.greggi!.greggi) g.recinto = su!;
    const q = p(w, FORO).bonta(c); expect(q.vista).toBe(1); expect(q.qualita).toBeLessThan(N.sicura); expect(q.perche).toEqual(["bestie"]);
  });
  it("dopo le piogge Tevere e ruscelli si intorbidano, la fonte no", () => {
    const w = mondo(), c = w.centroVillaggio(); let max = 0, min = 1; const T = new Set<number>();
    for (let d = 0; d < 60; d++) { while (w.tick < d * DAY) w.step(); const t = w.torbida(); T.add(t > 0 ? 1 : 0); const q = p(w, "tevere").bonta(c).qualita; max = Math.max(max, q); min = Math.min(min, q); expect(p(w, FORO).bonta(c).qualita).toBe(1); if (T.size === 2 && min < 0.6) break; }
    expect(max).toBe(D.punti.tevere.qualita); expect(min).toBeLessThan(max);
  });
  it("la cisterna riempita dal Tevere peggiora, la pioggia la rimette a posto", () => {
    const w = mondo(), E = w.edifici!, c = [...w.economia!.case.values()][0]; let id = 0;
    for (let r = 4; r < 60 && !id; r += 2) for (let k = 0; k < 12 && !id; k++) id = E.posaFinita(w.mondoEdifici(), "cisterna", Math.round(c.x + r * Math.cos(k / 2)), Math.round(c.y + r * Math.sin(k / 2)), 0)?.id ?? 0;
    const v = E.lista.find((q) => q.id === id)!; v.acquaL = 6000; w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "acquaioli", edificio: id, lavoratori: 12 } });
    while (w.tick < 25 * DAY) w.step(); expect(v.acquaQ).toBeLessThan(D.punti.cisterna.qualita * 1000); expect(v.acquaQ).toBeGreaterThan(300);
    const s = JSON.parse(JSON.stringify(saveWorld(w, "x"))), z = loadWorld(s, R.grid, ETA_REGIA, "x", R.acque); expect(z.edifici!.lista.find((q) => q.id === id)!.acquaQ).toBe(v.acquaQ);
  });
  it("vietare un punto: rifiutato se qualcuno resta senza, poi comunque; salvata e ricaricata la partita continua identica", () => {
    const w = mondo(), A = w.economia!.acqua!, vieta = (chiave: string, comunque = false) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "vietaAcqua", chiave, vieta: true, comunque } }); w.step(); w.step(); };
    vieta(FORO); expect(A.vietati.has(FORO)).toBe(true); for (const a of A.famiglie.values()) { expect(a.copertura).toBe(1); expect(a.prese.some((q) => q.chiave === FORO)).toBe(false); }
    for (const q of w.puntiAcqua()) if (q.tipo === "ruscello") vieta(q.chiave);
    vieta("tevere"); expect(A.vietati.has("tevere")).toBe(false); expect(w.registro.at(-1)!.testo).toContain("restano senza abbastanza acqua");
    A.famiglie.get(w.economia!.famiglie[0].id)!.male = 0.4; while (w.tick < 8 * DAY + 30) w.step(); expect(w.economia!.famiglie.some((f) => A.male(f.id) > 0)).toBe(true);
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "x"))), R.grid, ETA_REGIA, "x", R.acque); expect([...v.economia!.acqua!.vietati].sort()).toEqual([...A.vietati].sort());
    for (let k = 0; k < 8 * DAY; k++) { w.step(); v.step(); } expect(v.stateHash()).toBe(w.stateHash());
    vieta("tevere", true); expect(A.vietati.has("tevere")).toBe(true); expect([...A.famiglie.values()].some((a) => a.copertura === 0)).toBe(true);
  });
});
