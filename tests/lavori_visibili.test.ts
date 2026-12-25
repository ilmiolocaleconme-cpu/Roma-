// Richiesta utente 2026-12-22: finito un lavoro gli uomini tornano subito disponibili, e in ogni lavoro si vedono gli abitanti.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { firmaMete, meteAbitanti } from "../src/sim/mete";
import { buildNavMesh, initNav, Popolo } from "../src/sim/nav";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const PASSO = Math.ceil(365 / ETA_REGIA.economia!.passiPerAnno) * ETA_REGIA.tickPerGiorno;
const VX = 935, VY = 750; // villaggio in celle da 2 m
const BOSCO: [number, number][] = [[905, 640], [955, 640], [955, 690], [905, 690]];

function mondo(seme: number) { const w = new World(grid, ETA_REGIA, seme); w.cantieriAttivi = true; w.step(); return w; } // al primo tick partono i pastori
function argine(w: World) {
  w.enqueue({ tick: w.tick + 1, kind: "opera", punti: [[VX + 50, VY + 30], [VX + 54, VY + 30]], tipo: "argine", altezzaCm: 50 });
  w.step();
  return w.economia!.posti.find((p) => p.tipo === "cantiere")!;
}
const liberi = (w: World) => [...w.economia!.adultiLiberi().values()].reduce((a, b) => a + b, 0);
const nelPosto = (w: World, id: number) => w.economia!.assegnati.reduce((n, a) => n + (a.posto === id ? a.n : 0), 0);

describe("uomini disponibili appena il lavoro finisce", () => {
  it("un cantiere nuovo riceve subito gente e, quando finisce, la libera subito", () => {
    const w = mondo(5), e = w.economia!, adulti = liberi(w) + e.occupatiOra(), p = argine(w);
    expect(nelPosto(w, p.id)).toBeGreaterThan(0); // senza aspettare il passo dopo
    expect(liberi(w) + e.occupatiOra()).toBe(adulti);
    const presi = nelPosto(w, p.id), prima = liberi(w);
    while (w.cantieri.has(p.id) && w.tick < 2 * PASSO) w.step();
    expect(w.cantieri.has(p.id)).toBe(false);
    expect(w.economia!.passo).toBeLessThanOrEqual(1); // qualche giorno di calendario: entro la seconda giornata (7 giorni l'una)
    expect(nelPosto(w, p.id)).toBe(0);
    expect(Math.abs(liberi(w) + e.occupatiOra() - adulti)).toBeLessThanOrEqual(2); // qualcuno può essere cresciuto o morto; nessuno resta "occupato" in un lavoro finito
    expect(liberi(w)).toBeGreaterThan(prima + presi / 2); // qualcuno può essere passato subito a un altro posto
  });

  it("chi si libera va dove manca gente; togliere persone le rende subito libere; salvataggio uguale", () => {
    const w = mondo(6), e = w.economia!;
    for (const p of e.posti) w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: p.id, n: 0 } }); // solo i posti di questa prova
    w.step();
    const tutti = liberi(w);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 500, zona: BOSCO } }); w.step();
    const b = e.posti.find((p) => p.tipo === "bosco")!;
    expect(nelPosto(w, b.id)).toBe(tutti);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: b.id, n: tutti - 10 } }); w.step();
    expect(liberi(w)).toBe(10);
    const p = argine(w);
    expect(nelPosto(w, p.id)).toBeGreaterThan(0); // solo quanti ne servono per finire
    expect(liberi(w)).toBe(10 - nelPosto(w, p.id));
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: b.id, n: tutti } }); w.step();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v1"))), grid, ETA_REGIA, "palatino_base_v1");
    while (w.cantieri.has(p.id) && w.tick < 2 * PASSO) { w.step(); w2.step(); }
    expect(nelPosto(w, b.id)).toBe(tutti); // finito l'argine, tornano al bosco che ne chiedeva ancora
    while (w.tick < PASSO + 10) { w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.economia!.assegnati).toEqual(e.assegnati);
  }, 60000);

  it("mai più persone al lavoro di quante ce ne sono", () => {
    const w = mondo(7), e = w.economia!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 60, zona: BOSCO } });
    argine(w);
    for (let t = 0; t < 2 * PASSO; t++) {
      w.step();
      if (t % 100) continue;
      for (const f of e.famiglie) expect(e.assegnati.reduce((n, a) => n + (a.famiglia === f.id ? a.n : 0), 0)).toBeLessThanOrEqual(f.uomini + f.donne);
    }
  }, 60000);
});

describe("abitanti visibili in ogni lavoro", () => {
  it("a mezzogiorno chi lavora è sul posto, anche nei campi a due chilometri; di notte nessuno resta fuori", async () => {
    await initNav();
    const w = mondo(3), e = w.economia!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 6, zona: BOSCO } });
    argine(w);
    const r = buildNavMesh(w.size, w.cellCm, w.height, w.water, { gx0: 0, gy0: 0, cells: 1499, step: 4 }, 2);
    const T = e.dati.lavoro.trasporto!, pop = new Popolo(r.navMesh!, w.size, 2, { x: T.villaggioM[0], z: T.villaggioM[1] });
    let firma = "", momento = "", controlli = 0, portatori = 0, aiBanchi = 0, notti = 0;
    const visti = new Set<string>();
    for (let t = 0; t < 5 * PASSO; t++) {
      w.step();
      const m = w.momentoDelGiorno()!;
      if (m.momento !== momento) { momento = m.momento; pop.momento(m.momento); }
      if (firmaMete(w) !== firma) { firma = firmaMete(w); pop.sincronizza(meteAbitanti(w)); }
      pop.step(0.1);
      if (m.momento === "notte" && m.ora > 23) { notti++; expect(pop.istantanea().n).toBeLessThan(w.economia!.popolazione() * 0.1); }
      if (m.momento !== "giorno" || Math.abs(m.ora - 12) > 0.05) continue;
      const s = pop.istantanea(), dove = new Map<number, number>();
      for (let i = 0; i < s.n; i++) dove.set(s.id[i], i);
      let tot = 0, vicini = 0;
      for (const a of meteAbitanti(w)) {
        if (!a.posto || a.porta) continue; // chi porta la legna fa avanti e indietro
        const i = dove.get(a.id);
        expect(i, `abitante ${a.id} non si vede`).toBeDefined();
        const gx = (s.xz[i! * 2] + 1500) / 2, gy = (1500 - s.xz[i! * 2 + 1]) / 2;
        const xs = Array.from(a.celle!, (c) => c % w.size), ys = Array.from(a.celle!, (c) => Math.floor(c / w.size)); // anche per le botteghe, che non hanno una zona
        const sulPosto = gx > Math.min(...xs) - 20 && gx < Math.max(...xs) + 20 && gy > Math.min(...ys) - 20 && gy < Math.max(...ys) + 20;
        if (a.merce) { if (a.luogo === 1) { portatori++; if (sulPosto) aiBanchi++; } continue; } // giornata di mercato: porta la merce ai banchi, non è a un posto di lavoro
        tot++; if (sulPosto) vicini++;
        visti.add(e.posti.find((p) => p.id === a.posto)!.tipo);
      }
      controlli++;
      expect(vicini / tot).toBeGreaterThan(0.95);
    }
    expect(portatori).toBeGreaterThan(10); expect(aiBanchi / portatori).toBeGreaterThan(0.6); // la merce arriva a piedi, non solo nei conti
    expect(controlli).toBeGreaterThan(3); expect(notti).toBeGreaterThan(3);
    expect([...visti].sort()).toEqual(expect.arrayContaining(["bottega", "campo", "pascolo"]));
    pop.destroy();
  }, 120000);
});
