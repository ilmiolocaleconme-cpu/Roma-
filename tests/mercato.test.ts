// Orto di casa, paga in merci e mercato tra famiglie (DECISO utente 2026-12-22)
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import type { Economia } from "../src/core/economy";
import { celleLotto } from "../src/core/orti";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { nastroRecinto } from "../src/render/recinti_geo";

const ID = "palatino_base_v1", raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const L = ETA_REGIA.edifici!.quartiere.lotto!;
const fino = (w: World, n: number) => { while (w.economia!.passo < n) w.step(); };
const comando = (w: World, op: any) => { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op }); w.step(); w.step(); };
/** tutte le merci del villaggio: granaio, magazzini, dispense e beni delle famiglie */
const totali = (e: Economia) => {
  const t: Record<string, number> = { ...e.granaio } as any, piu = (o: object) => { for (const [k, v] of Object.entries(o)) t[k] = (t[k] ?? 0) + v; };
  piu(e.filiera!.merci); for (const f of e.famiglie) { piu(f.scorte); piu(e.mercato!.casa(f.id).beni); }
  return t;
};
const uguali = (a: Record<string, number>, b: Record<string, number>) => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) expect(Math.abs((a[k] ?? 0) - (b[k] ?? 0))).toBeLessThan(0.01); };

describe("orto di casa", () => {
  it("ogni famiglia parte con capanna e piccolo orto attaccato; villaggio raccolto, niente sovrapposizioni", () => {
    for (const seme of [1, 2, 3]) {
      const w = new World(grid, ETA_REGIA, seme), E = w.edifici!, visti = new Set<number>();
      expect(E.lista.length).toBe(w.economia!.famiglie.length);
      for (const p of w.economia!.posti) if (p.zona && p.tipo !== "pascolo") for (const i of w.celleDelPosto(p)) visti.add(i);
      for (const b of E.lista) {
        const [x, y, lw, lh] = b.lotto!; expect(lw * lh * 4).toBeLessThanOrEqual(600);
        expect(Math.max(x - b.x, b.x - (x + lw), 0) + Math.max(y - b.y, b.y - (y + lh), 0)).toBeLessThanOrEqual(8);
        expect(Math.hypot(b.x - 935, b.y - 750) * 2).toBeLessThan(200);
        for (const i of celleLotto(b.lotto!, w.size)) { expect(visti.has(i)).toBe(false); visti.add(i); expect(E.cella[i]).toBe(0); expect(w.water[i]).toBeLessThanOrEqual(L.acquaMaxMm); }
      }
    }
  });
  it("il prodotto è della famiglia, cambia a comando, e una zona di lavoro non può coprire l'orto", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!, M = e.mercato!, f = e.famiglie[0];
    comando(w, { op: "orto", famiglia: f.id, prodotto: "miele" }); expect(M.casa(f.id).prodotto).toBe("miele");
    comando(w, { op: "orto", famiglia: f.id, prodotto: "oro" }); expect(M.casa(f.id).prodotto).toBe("miele");
    M.ortoM2.set(f.id, 400); const prima = M.casa(f.id).beni.miele ?? 0; M.orti(e, 30, 6);
    expect(M.casa(f.id).beni.miele).toBeGreaterThan(prima);
    M.ortoM2.clear(); const m = M.casa(f.id).beni.miele; M.orti(e, 30, 6); expect(M.casa(f.id).beni.miele).toBe(m);
    const [x, y] = w.edifici!.lista[0].lotto!, n = e.posti.length;
    comando(w, { op: "crea", tipo: "campo", coltura: "farro", lavoratori: 5, zona: [[x - 10, y - 10], [x + 20, y - 10], [x + 20, y + 20], [x - 10, y + 20]] }); expect(e.posti.length).toBe(n);
  });
  it("una capanna nuova prenota l'orto e fa prima il recinto; il disegno lascia il varco", () => {
    const w = new World(grid, ETA_REGIA, 1), E = w.edifici!; w.cantieriAttivi = true;
    let q: number[] | null = null;
    for (let r = 40; r < 300 && !q; r += 5) for (let a = 0; a < 24 && !q; a++) { const x = Math.round(935 + r * Math.cos(a / 24 * Math.PI * 2)), y = Math.round(750 + r * Math.sin(a / 24 * Math.PI * 2)); if (E.prova(w.mondoEdifici(), "capanna_ovale", x, y, 0).ok) q = [x, y]; }
    w.enqueue({ tick: w.tick + 1, kind: "edificio", tipo: "capanna_ovale", x: q![0], y: q![1], rot: 0 }); w.step();
    const ed = E.lista.at(-1)!; expect(ed.lotto).toBeDefined(); expect(E.prev.get(ed.id)!.fasi[0].nome).toContain("recinto");
    expect(E.info(w.economia).at(-1)!.recinto).toBe(false);
    expect(E.prova(w.mondoEdifici(), "granaio_pali", ed.lotto![0] + 4, ed.lotto![1] + 4, 0).ok).toBe(false);
    const pos: number[] = [], uv: number[] = [];
    expect(nastroRecinto({ id: 1, x: 98, y: 105, lotto: [100, 100, 10, 10], recinto: true }, () => 5, (x, y) => [x * 2, -y * 2], 2, pos, uv)).toBeCloseTo(76, 3);
  });
});

describe("paga e mercato", () => {
  it("il lavoro fuori casa si paga coi suoi prodotti, poi col cibo; quello che manca resta non pagato", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!, M = e.mercato!, f = e.famiglie[0];
    const prima = totali(e), legna = f.scorte.legna; e.granaio.legna += 50_000; prima.legna += 50_000;
    M.segna(f.id, "taglio", 20); const r = M.paga(e, f, 20);
    expect(r.nonPagato).toBe(0); expect(r.valore).toBeCloseTo(32, 0);
    expect(f.scorte.legna).toBe(legna + 800); // metà della paga in legna: 16 kg di farro = 800 kg
    uguali(prima, totali(e));
    e.granaio.farro = e.granaio.fave = e.granaio.legna = 0; e.filiera!.merci = {};
    M.segna(f.id, "cantiere", 10); expect(M.paga(e, f, 10).nonPagato).toBe(1);
  });
  it("il mercato sposta le merci senza crearne né perderne, e chi ha di più prende quello che gli manca", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!, M = e.mercato!, [a, b] = e.famiglie;
    for (const f of e.famiglie) { f.scorte.farro = 200; f.scorte.fave = 100; }
    M.casa(a.id).beni = { miele: 60 }; M.casa(b.id).beni = { frutta: 400 }; e.filiera!.merci.calzari = 5; M.casa(a.id).uso = {}; e.granaio.farro = 0; e.granaio.fave = 0;
    const prima = totali(e); M.tieniMercato(e); uguali(prima, totali(e));
    expect(M.casa(a.id).beni.frutta).toBeGreaterThan(0); expect(M.casa(b.id).beni.miele).toBeGreaterThan(0);
    for (const f of e.famiglie) { for (const v of Object.values(f.scorte)) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); } for (const v of Object.values(M.casa(f.id).beni)) expect(v).toBeGreaterThan(0); }
  });
  it("chi ha dispensa, cibi vari e beni sale di tenore, ed è più contento", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!, M = e.mercato!, [ricca, povera] = e.famiglie;
    for (let k = 0; k < 60; k++) {
      ricca.scorte.farro = 3000; Object.assign(M.casa(ricca.id).beni, { ortaggi: 300, frutta: 200, miele: 50, calzari: 20, vasiTornio: 20, tessutoTinto: 20 });
      povera.scorte.farro = povera.scorte.fave = 0; M.casa(povera.id).beni = {}; M.casa(povera.id).uso = {};
      M.fineGiornata(e, ricca, 12, 12 / 365); M.fineGiornata(e, povera, 12, 12 / 365);
    }
    expect(M.livello(M.casa(ricca.id).tenore)).toBe("benestante"); expect(M.livello(M.casa(povera.id).tenore)).toBe("povera");
    expect(M.calma(ricca.id)).toBeGreaterThan(M.calma(povera.id)); expect(M.nascite(ricca.id)).toBeGreaterThan(M.nascite(povera.id));
  });
  it("si salva a metà e riprende identico; un salvataggio della versione 12 riceve orti e mercato", () => {
    const w = new World(grid, ETA_REGIA, 2); fino(w, 14); w.step();
    const b = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), grid, ETA_REGIA, ID);
    expect(b.stateHash()).toBe(w.stateHash()); fino(w, 24); fino(b, 24); expect(b.stateHash()).toBe(w.stateHash());
    for (const ed of w.edifici!.lista) delete ed.lotto;
    const v = JSON.parse(JSON.stringify(saveWorld(w, ID))); v.versione = 12; delete v.economia.mercato; v.improntaStato = w.stateHash(true, true, true, true, false);
    const o = loadWorld(v, grid, ETA_REGIA, ID);
    expect(o.economia!.mercato).not.toBeNull(); expect(o.edifici!.lista.filter((q) => q.lotto).length).toBeGreaterThan(10);
  }, 120_000);
  it("la paglia sciolta con la virgola non rovina il salvataggio", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!; e.pagliaKg = 1000; e.prendiPaglia(333.4);
    expect(loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), grid, ETA_REGIA, ID).stateHash()).toBe(w.stateHash());
  });
});
