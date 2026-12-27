import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { giroAcqua, type AcquaBereDati } from "../src/core/acqua_bere";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { Greggi, type DatiGreggi } from "../src/core/greggi";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import type { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";
import { MotoGreggi } from "../src/sim/greggi_moto";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), acque, RU), D = ETA_REGIA.acquaBere as AcquaBereDati, DAY = ETA_REGIA.tickPerGiorno;
const mondo = () => new World(R.grid, ETA_REGIA, 1, R.acque), RIVA: [number, number] = [650, 680];

describe("discesa al fiume", () => {
  it("si aggancia alla riva, girata verso l'acqua; lontano dal fiume è rifiutata", () => {
    const w = mondo(), q = w.aggancia("discesa_fiume", RIVA[0], RIVA[1], 0), m = w.mondoEdifici(); expect(w.edifici!.prova(m, "discesa_fiume", q.x, q.y, q.rot).ok).toBe(true);
    const [dx, dy] = [[0, -1], [-1, 0], [0, 1], [1, 0]][q.rot]; expect([4, 5].some((k) => w.waterSim.river[(q.y + dy * k) * w.size + q.x + dx * k])).toBe(true);
    const v = w.centroVillaggio(); expect(w.aggancia("discesa_fiume", v.x, v.y, 1)).toEqual({ x: v.x, y: v.y, rot: 1 }); expect(w.edifici!.prova(m, "discesa_fiume", v.x, v.y, 1).ok).toBe(false);
    expect(w.aggancia("pozzo", RIVA[0], RIVA[1], 2)).toEqual({ x: RIVA[0], y: RIVA[1], rot: 2 });
  });
  it("il comando la posa agganciata; finita fa prendere l'acqua più in fretta, e segue il divieto sul Tevere", () => {
    const w = mondo(), E = w.edifici!, q = w.aggancia("discesa_fiume", RIVA[0], RIVA[1], 0); w.enqueue({ tick: w.tick + 1, kind: "edificio", tipo: "discesa_fiume", x: RIVA[0], y: RIVA[1], rot: 0 }); w.step(); w.step();
    const s = E.lista.find((x) => x.tipo === "discesa_fiume")!; expect([s.x, s.y, s.rot]).toEqual([q.x, q.y, q.rot]); expect(w.puntiAcqua().some((p) => p.chiave === `e${s.id}`)).toBe(false);
    s.cantiere = null; const p = w.puntiAcqua().find((x) => x.chiave === `e${s.id}`)!, T = w.puntiAcqua().find((x) => x.chiave === "tevere")!, A = w.economia!.acqua!, casa = { x: q.x, y: q.y };
    expect(p.tipo).toBe("tevere"); expect(p.bonta(casa).qualita).toBe(T.bonta(casa).qualita); expect(A.minuti(p, casa)!).toBeLessThan(A.minuti(T, casa)!);
    const f = [{ id: 1, uomini: 1, donne: 1, anziani: 0, bambini: 1 }]; for (const x of w.puntiAcqua()) if (x !== p && x.tipo !== "tevere") A.vietati.add(x.chiave);
    A.passo(f, () => casa, w.puntiAcqua(), 1); expect(A.famiglie.get(1)!.prese[0].chiave).toBe(p.chiave);
    A.vietati.add("tevere"); A.passo(f, () => casa, w.puntiAcqua(), 1); expect(A.famiglie.get(1)!.prese.length).toBe(0);
  });
  it("gli acquaioli portano di più con la discesa", () => {
    const via = { m: 700, salitaM: 30 }, B = { asino: 0, cavallo: 0, bue: 0 }, conta = (carico?: number) => giroAcqua(D, 4, 4, B, { ...via, carico }, 8, null, 4000).litri;
    expect(conta(D.discesa.carico)).toBeGreaterThan(conta()); expect(conta(1)).toBe(conta());
  });
});

describe("le bestie bevono", () => {
  it("all'inizio tutte le greggi hanno acqua vicina e rendono come prima", () => {
    for (const g of mondo().greggi!.greggi) { expect(g.acquaM).toBeGreaterThanOrEqual(0); expect(g.quotaAcqua).toBe(1); }
  });
  it("una vasca piena vicino al pascolo conta, una pozza troppo piccola no", () => {
    const w = mondo(), g = w.greggi!.greggi.find((q) => q.specie === "pecora")!, S = w.size; w.water.fill(0); expect(w.acquaGregge(g)).toBe(null);
    const c = [Math.round(g.zona!.reduce((t, p) => t + p[0], 0) / g.zona!.length), Math.round(g.zona!.reduce((t, p) => t + p[1], 0) / g.zona!.length)];
    w.water[(c[1] + 30) * S + c[0]] = 200; expect(w.acquaGregge(g)).toBe(null); // 800 litri per 120 pecore: non bastano cinque giorni
    for (let y = 40; y < 44; y++) for (let x = 0; x < 4; x++) w.water[(c[1] + y) * S + c[0] + x] = 500;
    expect(w.acquaGregge(g)!.m).toBeLessThan(200);
  });
  it("lontano dall'acqua: meno latte e nascite, nessun morto in più", () => {
    const prova = (quotaAcqua?: number) => { const G = new Greggi(ETA_REGIA.greggi as DatiGreggi, 5), n = 200, g = G.aggiungi("pecora", 400, 0, [10, 10]); g.zona = [[0, 0], [n, 0], [n, n], [0, n]]; g.stazzoCapi = 1000; g.quotaAcqua = quotaAcqua; const t = { n, veg: new Uint8Array(n * n).fill(1), acquaMm: new Uint16Array(n * n) }; let latte = 0, nati = 0, morti = 0; for (let m = 0; m < 12; m++) { const e = G.passoMese(m, t); latte += e.prodotti.latte; nati += e.nati; morti += m ? 0 : e.morti; } return { latte, nati, morti }; };
    const bene = prova(1), male = prova(D.bestie.resaMinima); expect(prova()).toEqual(bene); expect(male.latte).toBeLessThan(bene.latte); expect(male.nati).toBeLessThan(bene.nati); expect(male.morti).toBe(bene.morti);
  });
  it("salvata e ricaricata, la partita continua identica", () => {
    const w = mondo(); while (w.tick < 10 * DAY) w.step(); const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "x"))), R.grid, ETA_REGIA, "x", R.acque);
    expect(v.stateHash()).toBe(w.stateHash()); while (w.tick < 40 * DAY) { w.step(); v.step(); } expect(v.stateHash()).toBe(w.stateHash());
  });
  it("si vede il gregge andare a bere e tornare al pascolo", () => {
    const zona = new Int32Array(400); for (let i = 0; i < 400; i++) zona[i] = (100 + Math.floor(i / 20)) * 400 + 100 + (i % 20);
    const M = new MotoGreggi(400, 2, (ETA_REGIA.greggi as DatiGreggi).specie); M.imposta([{ id: 1, specie: "pecora", capi: 40, celleZona: zona, recinto: [110, 110], alPascolo: true, acqua: [170, 110] }]);
    const vicini = () => { const s = M.stato(); let n = 0; for (let i = 0; i < s.n; i++) if (Math.hypot(s.x[i] - 170, s.y[i] - 110) < 12) n++; return n; };
    let max = 0, dopo = 40; for (let t = 0; t < 6000; t++) { M.tick(); const n = vicini(); max = Math.max(max, n); if (max >= 35) dopo = Math.min(dopo, n); } expect(max).toBeGreaterThan(30); expect(dopo).toBe(0);
  });
});
