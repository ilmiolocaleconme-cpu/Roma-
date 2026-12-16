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

describe("prato da fieno", () => {
  it("si falcia a maggio-giugno, il fieno va in scorta e d'inverno lo mangiano le greggi; si salva", () => {
    const anno = (conFieno: boolean) => {
      const w = new World(grid, ETA_REGIA, 1), e = w.economia!;
      if (conFieno) {
        const g = w.greggi!.greggi.find((q) => q.specie === "pecora")!;
        w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "fieno", lavoratori: 30, zona: g.zona! } });
        w.step();
        expect(e.posti.some((p) => p.tipo === "fieno" && p.ettari > 0)).toBe(true);
      }
      let massimo = 0;
      for (let t = 0; t < DAY * 300; t++) { w.step(); massimo = Math.max(massimo, e.fienoKg); }
      return { w, massimo, pecore: w.greggi!.greggi.filter((g) => g.specie === "pecora").reduce((n, g) => n + g.adulti + g.giovani, 0) };
    };
    const con = anno(true), senza = anno(false);
    expect(con.massimo).toBeGreaterThan(1000);
    expect(senza.massimo).toBe(0);
    expect(con.pecore).toBeGreaterThanOrEqual(senza.pecore);
    const h = con.w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(con.w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    for (let t = 0; t < DAY * 30; t++) { con.w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(con.w.stateHash());
    console.log("fieno max", con.massimo, "pecore con/senza", con.pecore, senza.pecore, "fieno ora", con.w.economia!.fienoKg);
  }, 120000);
});
