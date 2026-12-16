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

describe("fauna selvatica nel mondo", () => {
  it("vive mese per mese, i lupi passano solo in certi mesi, si salva; un salvataggio senza fauna si carica", () => {
    const w = new World(grid, ETA_REGIA, 1), F = w.fauna!;
    const n0 = F.totale();
    expect(n0).toBeGreaterThan(100);
    let mesiLupi = 0, mesi = 0, mesePrima = w.faunaMese;
    for (let t = 0; t < DAY * 240; t++) { w.step(); if (w.faunaMese !== mesePrima) { mesePrima = w.faunaMese; mesi++; if (w.ultimoMeseFauna?.lupiPresenti) mesiLupi++; } }
    expect(mesi).toBeGreaterThanOrEqual(7);
    expect(F.totale()).toBeGreaterThan(n0 * 0.5);
    expect(mesiLupi).toBeLessThan(mesi);
    const h = w.stateHash();
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    const w2 = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    for (let t = 0; t < DAY * 40; t++) { w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(w.stateHash());
    // salvataggio di prima della fauna: niente campo fauna, impronta senza fauna
    const vecchio = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    delete vecchio.fauna; vecchio.improntaStato = w.stateHash(true, false);
    const w3 = loadWorld(vecchio, grid, ETA_REGIA, BASE_ID);
    expect(w3.fauna!.totale()).toBeGreaterThan(0);
    console.log("fauna", n0, "→", F.totale(), "mesi con lupi", mesiLupi, "su", mesi);
  }, 180000);
});
