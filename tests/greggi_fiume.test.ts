// Greggi in barca a turni e capanna dei traghettatori solo lontano dalle case (utente 2026-12-25).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import type { PassoGreggi } from "../src/core/chiatte";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { MotoGreggi, postiGregge, tickTraghetto } from "../src/sim/greggi_moto";

const S = 400, D = ETA_REGIA.chiatte!;
// fiume finto: colonne 200-244 (90 m); riva 1 a sinistra, 2 a destra
const riva = ([x]: [number, number]) => (x < 200 ? 1 : x > 244 ? 2 : 0);
const barca = (capi: number, ponte = false): PassoGreggi => ({ chiave: "v1", ponte, a: [199, 200], b: [245, 200], capi, grandi: 2, misura: { lunga: 9, larga: 4.6 }, tick: 20 });
const pascolo = Int32Array.from({ length: 400 }, (_, k) => (190 + Math.floor(k / 20)) * S + 280 + (k % 20));
const gregge = (capi: number, anticipo = 0) => ({ id: 1, specie: "pecora" as const, capi, cani: 2, celleZona: pascolo, recinto: [150, 200] as [number, number], alPascolo: true, anticipo });
const nuovo = (capi: number, p: PassoGreggi[]) => { const m = new MotoGreggi(S, 2, { pecora: { velocitaMs: 0.4, raggioM: 25 } } as never, riva); m.impostaPassi(p); m.imposta([gregge(capi)]); for (let t = 0; t < 300; t++) m.tick(false); return m; };

describe("greggi che passano il fiume", () => {
  it("in barca a turni: mai più capi della barca, mai nessuno a piedi nell'acqua, e la sera sono tutti di qua", () => {
    const m = nuovo(50, [barca(20)]), limite = tickTraghetto(50, 20, 20); let corse = 0, prima = 0, massimo = 0;
    for (let t = 0; t < limite; t++) {
      m.tick(true); const s = m.stato(); let su = 0;
      for (let i = 0; i < s.n; i++) { const b = s.bordo?.[i] ?? 0; if (b && s.specie[i] === 0) su++; if (!b) expect(riva([Math.round(s.x[i]), 0])).not.toBe(0); }
      if (su && !prima) corse++; prima = su; massimo = Math.max(massimo, su);
    }
    expect(massimo).toBe(20); expect(corse).toBe(3);
    const s = m.stato(); for (let i = 0; i < s.n; i++) expect(s.x[i]).toBeLessThan(200);
    expect(m.inBarca).toBe(false);
    // al mattino tornano di là
    for (let t = 0; t < limite + 100; t++) m.tick(false);
    const g = m.stato(); for (let i = 0; i < g.n; i++) expect(g.x[i]).toBeGreaterThan(244);
  });
  it("sul ponte passano tutti insieme; senza ponte né barca restano di là", () => {
    const p = nuovo(50, [barca(Infinity, true)]); for (let t = 0; t < 400; t++) p.tick(true);
    let s = p.stato(); expect(s.barche).toBeUndefined(); for (let i = 0; i < s.n; i++) expect(s.x[i]).toBeLessThan(200);
    const n = nuovo(50, []); for (let t = 0; t < 400; t++) n.tick(true);
    s = n.stato(); for (let i = 0; i < s.n; i++) expect(s.x[i]).toBeGreaterThan(244);
  });
  it("se la barca sparisce a metà nessuno resta in mezzo al fiume", () => {
    const m = nuovo(50, [barca(20)]); let t = 0; while (!m.stato().bordo?.some((b) => b) && t++ < 500) m.tick(true); for (let k = 0; k < 10; k++) m.tick(true);
    m.impostaPassi([]); for (let k = 0; k < 50; k++) m.tick(true);
    const s = m.stato(); for (let i = 0; i < s.n; i++) expect(riva([Math.round(s.x[i]), 0])).not.toBe(0);
  });
  it("chi passa in barca parte prima di sera", () => {
    const m = nuovo(50, [barca(20)]); m.imposta([gregge(50, 300)]); for (let t = 0; t < 130; t++) m.tick(false, 400); expect(m.inBarca).toBe(false);
    let passa = false; for (let t = 0; t < 130; t++) { m.tick(false, 250); passa ||= m.inBarca; } expect(passa).toBe(true);
  });
  it("i capi di ogni barca ci stanno sul ponte, senza stare uno sull'altro", () => {
    for (const b of D.barche) { const p = postiGregge(b.corsa.capi, b.misura);
      p.forEach(([x, z], i) => { expect(Math.abs(x)).toBeLessThan(b.misura.lunga / 2 - 1); expect(Math.abs(z)).toBeLessThan(b.misura.larga / 2 - 0.3); for (const q of p.slice(i + 1)) expect(Math.hypot(q[0] - x, q[1] - z)).toBeGreaterThan(0.55); }); }
  });
});

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const EST: [number, number] = [604, 712], OVEST: [number, number] = [587, 702], ZONA: [number, number][] = [[540, 690], [580, 690], [580, 720], [540, 720]];
type Dentro = { ripariGreggi(): void; mondoEdifici(): Parameters<NonNullable<World["edifici"]>["posaFinita"]>[0] };
function conBarca(tipo: string) {
  const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; const e = w.economia!, C = w.chiatte!;
  for (const f of e.famiglie) Object.assign(f.esperienza, { traghettatore: 90, carpentiere: 90 });
  C.posa(w.mondoPonti(), EST, OVEST, tipo); for (let d = 0; d < 300 && C.lista[0].cantiere; d++) { const q = e.posti.find((x) => x.id === C.lista[0].posto)!; q.cantiere!.credito = 8; q.cantiere!.perGiorno = 8; e.granaio.legna = 1e6; C.giorno(w.mondoPonti(), 120); }
  e.posti.find((p) => p.id === C.lista[0].posto)!.traghettatori = 2; return w;
}
describe("dove dormono le greggi oltre il fiume", () => {
  it("con poche corse tornano allo stazzo di qua; se la barca non basta o è ferma dormono sulla riva del pascolo", () => {
    const w = conBarca("commerciale"), W = w as unknown as Dentro, G = w.greggi!, g = G.greggi.find((q) => q.specie === "pecora")!;
    for (const q of G.greggi) q.zona = q === g ? ZONA : null; g.adulti = 90; g.giovani = 30;
    const E = w.edifici!; let st = null; for (let r = 10; r < 300 && !st; r += 10) for (let a = 0; a < 16 && !st; a++) { const x = Math.round(EST[0] + 60 + r * Math.cos(a)), y = Math.round(EST[1] + r * Math.sin(a)); if (w.rivaDi([x, y]) === w.rivaDi(EST)) st = E.posaFinita(W.mondoEdifici(), "stazzo", x, y, 0); }
    expect(st).not.toBeNull(); W.ripariGreggi(); expect(w.rivaDi(g.recinto)).toBe(w.rivaDi(EST)); // 120 capi, 30 a corsa: 4 corse
    g.adulti = 300; W.ripariGreggi(); expect(w.rivaDi(g.recinto)).toBe(w.rivaDi(OVEST)); // 11 corse: troppe
    g.adulti = 90; w.chiatte!.lista[0].tipo = "piroga"; W.ripariGreggi(); expect(w.rivaDi(g.recinto)).toBe(w.rivaDi(OVEST));
    w.chiatte!.lista[0].tipo = "commerciale"; w.economia!.posti.find((p) => p.tipo === "traghetto")!.traghettatori = 0; W.ripariGreggi(); expect(w.rivaDi(g.recinto)).toBe(w.rivaDi(OVEST));
  });
});
describe("capanna o solo falò e fiaccole", () => {
  it("lontano dalle case la capanna, vicino falò e fiaccole: costa meno, brucia un po' di più e resta nel salvataggio", () => {
    const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; const e = w.economia!, C = w.chiatte!, M = w.mondoPonti();
    e.case.clear(); e.case.set(1, { x: EST[0] + 200, y: EST[1], personeMax: 5 }); const lontana = C.prova(M, EST, OVEST);
    e.case.set(1, { x: EST[0] + 100, y: EST[1], personeMax: 5 }); const vicina = C.prova(M, EST, OVEST);
    expect([lontana.vicino, vicina.vicino]).toEqual([false, true]); expect(vicina.legnaKg).toBeLessThan(lontana.legnaKg);
    C.posa(M, EST, OVEST); expect(C.lista[0].vicino).toBe(true); expect(C.preventivo("piroga", true, true).fasi.at(-1)!.nome).toBe("focolari e fiaccole");
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "p"))), grid, ETA_REGIA, "p"); expect(w2.chiatte!.lista[0].vicino).toBe(true); expect(w2.stateHash()).toBe(w.stateHash());
    C.lista[0].cantiere = null; e.posti.find((p) => p.id === C.lista[0].posto)!.traghettatori = 1; e.granaio.legna = 1000;
    const F = D.fuochi; expect(C.bruciaNotti(7, e, 500)).toBe(7 * (2 * F.legnaKgNotte + F.fiaccole * F.fiaccolaKgNotte));
  });
});
