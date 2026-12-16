import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;

describe("case degli abitanti nel mondo", () => {
  it("a inizio partita ogni famiglia ha la sua capanna nella radura; il salvataggio la riporta identica", () => {
    const w = new World(grid, ETA_REGIA, 1), E = w.edifici!, e = w.economia!;
    const capanne = E.capanneAbitabili();
    expect(capanne.length).toBe(e.famiglie.length);
    expect(e.case.size).toBe(e.famiglie.length);
    const abitanti = new Set(capanne.map((c) => c.famiglia));
    for (const f of e.famiglie) expect(abitanti.has(f.id)).toBe(true);
    for (let t = 0; t < DAY * 30; t++) w.step();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(w.stateHash());
    for (let t = 0; t < DAY * 40; t++) { w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(w.stateHash());
  });

  it("le famiglie nuove nascono solo dove c'è una capanna libera; due anni senza capanne nuove non superano il tetto", () => {
    const w = new World(grid, ETA_REGIA, 3), E = w.edifici!, e = w.economia!;
    for (let t = 0; t < DAY * 730; t++) w.step();
    const capanne = E.capanneAbitabili();
    // le famiglie nuove vengono solo in capanne libere; senza casa resta solo chi ha perso la capanna (fuoco o crollo)
    const perse = E.lista.filter((b) => !b.cantiere && b.stato <= 0).length;
    expect(e.famiglie.length).toBeLessThanOrEqual(capanne.length + perse);
    expect(e.case.size).toBeLessThanOrEqual(capanne.length);
    for (const f of e.famiglie) {
      const c = e.case.get(f.id);
      if (!c) continue;
      expect(f.uomini + f.donne + f.anziani + f.bambini).toBeLessThanOrEqual(c!.personeMax * 1.5);
    }
  });
});

describe("zona per abitazioni", () => {
  it("la radura è il primo quartiere; una zona nuova mette in cantiere le capanne scelte; si salva", () => {
    const w = new World(grid, ETA_REGIA, 2), E = w.edifici!;
    expect(w.quartieri.length).toBe(1);
    expect(w.capanneDelQuartiere(w.quartieri[0]).length).toBe(w.economia!.famiglie.length);
    // zona di 40×40 celle (80 m) accanto alla radura, sulla terra libera più vicina che ha posto
    const q0 = w.quartieri[0].zona, cx = Math.round(q0.reduce((s, p) => s + p[0], 0) / q0.length), cy = Math.round(q0.reduce((s, p) => s + p[1], 0) / q0.length);
    let fatto = false;
    for (const [dx, dy] of [[60, 0], [-60, 0], [0, 60], [0, -60], [60, 60], [-60, -60]]) {
      const zona: [number, number][] = [[cx + dx - 20, cy + dy - 20], [cx + dx + 20, cy + dy - 20], [cx + dx + 20, cy + dy + 20], [cx + dx - 20, cy + dy + 20]];
      const p = w.provaQuartiere(zona);
      if (!p.ok || p.entrano < 3) continue;
      const n0 = E.lista.length;
      w.enqueue({ tick: w.tick + 1, kind: "quartiere", op: { op: "crea", zona, capanne: 3 } });
      w.step();
      expect(w.quartieri.length).toBe(2);
      expect(E.lista.length - n0).toBe(3);
      expect(E.lista.slice(n0).every((ed) => ed.cantiere)).toBe(true);
      const q = w.quartieri[1];
      expect(w.capanneDelQuartiere(q).filter((c) => !c.finita).length).toBe(3);
      w.enqueue({ tick: w.tick + 1, kind: "quartiere", op: { op: "capanne", id: q.id, n: 2 } });
      w.step();
      expect(E.lista.length - n0).toBe(5);
      fatto = true; break;
    }
    expect(fatto).toBe(true);
    const h = w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    expect(w2.quartieri.length).toBe(2);
    w.enqueue({ tick: w.tick + 1, kind: "quartiere", op: { op: "togli", id: 2 } });
    w.step();
    expect(w.quartieri.length).toBe(1);
  });
});
