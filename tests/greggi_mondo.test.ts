import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { poligonoInCelle } from "../src/core/poligono";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;

describe("greggi nel mondo", () => {
  it("partono con un pascolo fuori dai campi, vivono i mesi, si salvano identiche", () => {
    const w = new World(grid, ETA_REGIA, 1), G = w.greggi!;
    expect(G.greggi.length).toBe(6); // pecore, capre, maiali, buoi, asini, cavalli
    const campi = new Set<number>();
    for (const p of w.economia!.posti) if (p.zona && p.tipo !== "pascolo") for (const c of w.celleDelPosto(p)) campi.add(c);
    for (const g of G.greggi) {
      expect(g.zona).not.toBeNull();
      for (const c of poligonoInCelle(g.zona!, w.size)) expect(campi.has(c)).toBe(false);
    }
    const t0 = G.totale();
    for (let t = 0; t < DAY * 45; t++) w.step();
    expect(w.ultimoMeseGreggi).not.toBeNull();
    expect(w.prodottiGreggi.letame).toBeGreaterThan(0);
    expect(G.totale()).not.toBe(t0);
    const h = w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    for (let t = 0; t < DAY * 40; t++) { w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.greggi!.totale()).toBe(w.greggi!.totale());
  });
});

describe("pastori nel mondo (posto pascolo)", () => {
  it("ogni gregge ha il suo posto pascolo con i pastori che servono; senza pastori si perdono più capi", () => {
    const anno = (conPastori: boolean) => {
      const w = new World(grid, ETA_REGIA, 3), G = w.greggi!, e = w.economia!;
      // i cani restano: aiutano il pastore ma non lo sostituiscono (DECISO utente 2026-12-15)
      const pascoli = e.posti.filter((p) => p.tipo === "pascolo");
      expect(pascoli.length).toBe(G.greggi.filter((g) => g.zona).length);
      for (const p of pascoli) {
        const g = G.greggi.find((q) => q.id === p.gregge)!;
        expect(p.lavoratoriVoluti).toBe(G.pastoriVoluti(g));
        if (!conPastori) e.setLavoratori(p.id, 0);
      }
      const giorni = 365 * ETA_REGIA.tickPerGiorno;
      for (let t = 0; t < giorni; t++) w.step();
      if (conPastori) expect(pascoli.some((p) => (p.pastori ?? 0) > 0)).toBe(true);
      return G.totale();
    };
    expect(anno(true)).toBeGreaterThan(anno(false));
  }, 120_000);
});
