import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { Rng } from "../src/core/rng";
import { loadWorld, saveWorld } from "../src/core/save";
import { Command, World } from "../src/core/world";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const baseFile = parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const grid: Grid = expandBase(baseFile, 200);

/** Partita di prova: comandi casuali ma ripetibili dal seme. */
function scriptedCommands(seed: number, count: number, maxTick: number): Command[] {
  const r = new Rng(seed);
  const out: Command[] = [];
  for (let k = 0; k < count; k++) {
    out.push({
      tick: 1 + r.int(maxTick - 1),
      kind: r.int(2) ? "scava" : "alza",
      x: r.int(grid.size),
      y: r.int(grid.size),
      raggio: 2 + r.int(20),
      cm: 20 + r.int(300),
    });
  }
  return out.sort((a, b) => a.tick - b.tick);
}

function run(seed: number, cmds: Command[], until: number, w = new World(grid, ETA_REGIA, seed)): World {
  for (const c of cmds) if (c.tick > w.tick) w.enqueue(c);
  while (w.tick < until) w.step();
  return w;
}

describe("terreno di base", () => {
  it("ha la griglia 3x3 km a 2 m", () => {
    expect(baseFile.n).toBe(300);
    expect(grid.size).toBe(1500);
    expect(grid.size * grid.cellCm).toBe(300_000);
  });
  it("ha quote plausibili e acqua (Tevere e paludi)", () => {
    let min = Infinity, max = -Infinity, wet = 0;
    for (let i = 0; i < grid.height.length; i++) {
      min = Math.min(min, grid.height[i]); max = Math.max(max, grid.height[i]);
      if (grid.water[i] > 0) wet++;
    }
    expect(min).toBeGreaterThan(0);
    expect(max).toBeLessThan(10_000);
    expect(wet / grid.height.length).toBeGreaterThan(0.02);
  });
  it("l'espansione è deterministica", () => {
    const again = expandBase(baseFile, 200);
    expect(Buffer.from(again.height.buffer).equals(Buffer.from(grid.height.buffer))).toBe(true);
  });
});

describe("determinismo", () => {
  const cmds = scriptedCommands(42, 60, 3000);
  it("stesso seme e stessi comandi danno lo stesso stato", () => {
    const a = run(7, cmds, 3000);
    const b = run(7, cmds, 3000);
    expect(a.stateHash()).toBe(b.stateHash());
  });
  it("semi diversi danno stati diversi", () => {
    expect(run(7, cmds, 3000).stateHash()).not.toBe(run(8, cmds, 3000).stateHash());
  });
  it("i comandi cambiano davvero il terreno", () => {
    expect(run(7, cmds, 3000).stateHash()).not.toBe(run(7, [], 3000).stateHash());
  });
});

describe("salvataggio a delta", () => {
  const cmds = scriptedCommands(99, 80, 4000);
  it("salva e ricarica uno stato identico", () => {
    const w = run(3, cmds, 2000);
    const json = JSON.stringify(saveWorld(w, BASE_ID));
    const l = loadWorld(JSON.parse(json), grid, ETA_REGIA, BASE_ID);
    expect(l.stateHash()).toBe(w.stateHash());
    expect(JSON.stringify(saveWorld(l, BASE_ID))).toBe(json);
  });
  it("una partita ricaricata a metà finisce come quella continua", () => {
    const full = run(3, cmds, 4000);
    const half = run(3, cmds, 2000);
    const reloaded = loadWorld(JSON.parse(JSON.stringify(saveWorld(half, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    // i comandi oltre il tick 2000 sono già in coda nel salvataggio
    while (reloaded.tick < 4000) reloaded.step();
    expect(reloaded.stateHash()).toBe(full.stateHash());
  });
  it("contiene solo le differenze", () => {
    const w = new World(grid, ETA_REGIA, 1);
    w.enqueue({ tick: 1, kind: "scava", x: 700, y: 700, raggio: 10, cm: 200 });
    w.step();
    const s = saveWorld(w, BASE_ID);
    const changed = s.delta.quota.reduce((n, r) => n + r.length - 1, 0);
    expect(changed).toBeGreaterThan(100);
    expect(changed).toBeLessThan(21 * 21);
    // terreno, acqua e opere a delta; il bosco (alberi per cella di 10 m) si salva intero
    const { bosco, ...resto } = s;
    // dal 2026-12-15 anche i posti "pascolo" (pastori) con la zona di ogni gregge
    // e le 40 capanne di partenza (thread casa)
    // e dalla versione 30 il sostegno di ognuna sul pendio: misurati 1.732 byte in tutto su questo scenario (50.790 con i sostegni, 49.058 senza)
    expect(JSON.stringify(resto).length).toBeLessThan(52_000);
    expect(bosco).toBeDefined();
  });
  it("rifiuta salvataggi danneggiati o di un altro terreno", () => {
    const w = run(3, cmds, 500);
    const s = saveWorld(w, BASE_ID);
    expect(() => loadWorld({ ...s, base: { ...s.base, impronta: "00000000" } }, grid, ETA_REGIA, BASE_ID)).toThrow();
    expect(() => loadWorld({ ...s, tick: s.tick + 1 }, grid, ETA_REGIA, BASE_ID)).toThrow(/danneggiato/);
    expect(() => loadWorld({ ...s, versione: 99 }, grid, ETA_REGIA, BASE_ID)).toThrow();
  });
});

describe("separazione dalla grafica", () => {
  it("il nucleo non importa librerie grafiche né il DOM", () => {
    for (const f of ["base", "world", "save", "rng", "hash", "era"]) {
      const src = readFileSync(new URL(`../src/core/${f}.ts`, import.meta.url), "utf8");
      expect(src).not.toMatch(/from ["']three|document\.|window\./);
    }
  });
});
