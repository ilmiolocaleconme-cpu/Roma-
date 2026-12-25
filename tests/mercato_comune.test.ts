import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import type { Economia } from "../src/core/economy";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { BANCHI, merceModello, mercatoModello, ortoModello, pezziSulBanco, triangoli } from "../src/render/poderi_geo";

const ID = "palatino_base_v1", raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const D = ETA_REGIA.mercato!;
/** tutte le merci: comuni, delle famiglie e sui banchi */
const totali = (e: Economia) => {
  const t: Record<string, number> = { ...e.granaio } as any, piu = (o: object) => { for (const [k, v] of Object.entries(o)) t[k] = (t[k] ?? 0) + v; };
  piu(e.filiera!.merci); for (const f of e.famiglie) { piu(f.scorte); piu(e.mercato!.casa(f.id).beni); } for (const b of e.mercato!.banchi.values()) piu(b);
  return t;
};
const uguali = (a: Record<string, number>, b: Record<string, number>) => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) expect(Math.abs((a[k] ?? 0) - (b[k] ?? 0)), k).toBeLessThan(0.01); };
const kg = (b: Record<string, number>) => Object.entries(b).reduce((t, [m, q]) => t + q * (D.mercato.trasporto.pesoPezzo[m] ?? 1), 0);

describe("mercato comune", () => {
  it("il villaggio parte col mercato nello spiazzo, e ogni famiglia sa quanto è lontano", () => {
    const w = new World(grid, ETA_REGIA, 1), M = w.mercatoComune()!; expect(M.tipo).toBe("mercato");
    w.step(); while (w.economia!.passo < 1) w.step();
    const s = w.economia!.mercato!.strada!; expect(s.size).toBeGreaterThan(30); for (const m of s.values()) expect(m).toBeLessThan(500);
  });
  it("la merce esce di casa, sta sui banchi, si scambia e torna: nessun chilo creato o perso", () => {
    const w = new World(grid, ETA_REGIA, 2), e = w.economia!, M = e.mercato!; while (e.passo < 3) w.step();
    M.fase = ""; M.banchi.clear(); M.mese = -1; const prima = totali(e);
    e.famiglie[0].scorte.farro += 5000; prima.farro += 5000; M.casa(e.famiglie[1].id).beni.frutta = 60; prima.frutta = totali(e).frutta;
    const giornate = M.passo(e, 5); expect(M.fase).toBe("andata"); expect(giornate).toBeGreaterThan(0); uguali(prima, totali(e));
    const mio = M.banchi.get(e.famiglie[1].id)!; expect(mio.frutta).toBeGreaterThan(0); expect(M.casa(e.famiglie[1].id).beni.frutta ?? 0).toBeCloseTo(60 - mio.frutta, 5); // sui banchi, non più in casa
    const T = D.mercato.trasporto; for (const f of e.famiglie) expect(kg(M.banchi.get(f.id) ?? {})).toBeLessThanOrEqual(T.viaggiMax * T.kgViaggio * (f.uomini + f.donne) + 1e-6);
    M.passo(e, 5); expect(M.fase).toBe("ritorno"); expect(Object.keys(M.ultimo).length).toBeGreaterThan(0); uguali(prima, totali(e));
    M.passo(e, 5); expect(M.fase).toBe(""); expect(M.banchi.size).toBe(0); uguali(prima, totali(e));
  });
  it("chi abita lontano porta meno; senza mercato si baratta tra vicini e la merce sui banchi torna a casa", () => {
    const w = new World(grid, ETA_REGIA, 3), e = w.economia!, M = e.mercato!; while (e.passo < 2) w.step();
    const f = e.famiglie[0], prova = (m: number) => { M.fase = ""; M.banchi.clear(); M.mese = -1; M.strada = new Map(e.famiglie.map((q) => [q.id, q === f ? m : 50])); f.scorte.legna = 60_000; M.passo(e, 5); return kg(M.banchi.get(f.id) ?? {}); };
    const vicino = prova(50), lontano = prova(4000); expect(lontano).toBeLessThan(vicino);
    prova(50); const prima = totali(e); M.strada = null; M.passo(e, 5); expect(M.fase).toBe(""); expect(M.banchi.size).toBe(0); uguali(prima, totali(e));
    M.passo(e, 6); expect(M.fase).toBe(""); uguali(prima, totali(e));
  });
  it("salvataggio a metà mercato: ripresa identica", () => {
    const w = new World(grid, ETA_REGIA, 4), M = w.economia!.mercato!; for (let k = 0; M.fase !== "andata" && k < 40; k++) { const p = w.economia!.passo; while (w.economia!.passo === p) w.step(); }
    expect(M.fase).toBe("andata"); const b = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), grid, ETA_REGIA, ID); expect(b.stateHash()).toBe(w.stateHash());
    const p = w.economia!.passo; while (w.economia!.passo < p + 3) { w.step(); b.step(); } expect(b.stateHash()).toBe(w.stateHash());
  }, 120_000);
});

describe("specialità di famiglia", () => {
  it("sono di poche famiglie, le galline rare fino al 600 a.C., e valgono quanto gli altri orti", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!, M = e.mercato!, n = e.famiglie.length;
    for (const [id, p] of Object.entries(D.orto.prodotti)) { const v = p.kgAnno * M.valore(p.merce); expect(v).toBeGreaterThanOrEqual(89); expect(v).toBeLessThanOrEqual(176); expect(p.mesi.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      if (p.speciale) { const q = e.famiglie.filter((f) => M.casa(f.id).prodotto === id).length; expect(q).toBeGreaterThan(0); expect(q / n).toBeLessThanOrEqual(0.2); } }
    expect(M.postiLiberi("uova", -753, n)).toBe(0); expect(M.postiLiberi("uova", -600, n)).toBeGreaterThan(0); expect(M.postiLiberi("frutta", -753, n)).toBe(Infinity);
    const f = e.famiglie.find((q) => M.casa(q.id).prodotto === "ortaggi")!; w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "orto", famiglia: f.id, prodotto: "uova" } }); w.step(); w.step();
    expect(M.casa(f.id).prodotto).toBe("ortaggi");
  });
});

describe("mercato disegnato", () => {
  it("banchi nell'impronta, pezzi secondo la quantità, orti speciali nei limiti", () => {
    const [w, h] = ETA_REGIA.edifici!.edifici.mercato.impronta; expect(BANCHI).toHaveLength(ETA_REGIA.edifici!.edifici.mercato.funzione.banchi!);
    for (const q of Object.values(mercatoModello(0.5))) for (let i = 0; i < q.p.length; i += 3) { expect(Math.abs(q.p[i])).toBeLessThan(w + 0.3); expect(Math.abs(q.p[i + 2])).toBeLessThan(h + 0.3); }
    expect(triangoli(mercatoModello(0.5))).toBeLessThan(14000); expect(triangoli(mercatoModello(0.5, 1))).toBeLessThan(triangoli(mercatoModello(0.5, 3)));
    for (const m of [...Object.keys(ETA_REGIA.mestieri!.merci), "fave"]) { expect(pezziSulBanco(m, 0)).toBe(0); expect(pezziSulBanco(m, 1)).toBeGreaterThan(0); expect(triangoli(merceModello(3, m, 1e6))).toBeLessThan(6000); expect(triangoli(merceModello(3, m, 1e6))).toBeGreaterThanOrEqual(triangoli(merceModello(3, m, 0.5))); }
    for (const p of ["uova", "fruttaSecca", "cesti"]) for (let s = 0; s < 5; s++) { expect(triangoli(ortoModello(20, 20, p, s, 0.5, [0, 12]).mat)).toBeLessThan(18000); expect(triangoli(ortoModello(20, 20, p, s, 0.2, [0, 12]).mat)).toBeLessThan(5000); }
  });
});
