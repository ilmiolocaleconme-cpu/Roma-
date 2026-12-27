// Calendario (utente 2026-12-23): una giornata visibile = 3 minuti = 7 giorni; si parte all'alba del 20 aprile.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync("data/terrain/palatino_base.bin");
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);

describe("calendario a 7 giorni per giornata", () => {
  it("la prima giornata dura 3 minuti, va da alba ad alba e porta avanti la data di 7 giorni", () => {
    const w = new World(grid, ETA_REGIA, 1), alba = w.oraDelGiorno();
    expect(w.calendar()).toEqual({ anno: -753, giorno: 110 }); // 20 aprile
    expect(w.momentoDelGiorno()!.momento).toBe("alba");
    expect(alba).toBeGreaterThan(4.5); expect(alba).toBeLessThan(6);
    const visti = new Set<string>();
    while (w.economia!.passo === 0) { w.step(); visti.add(w.momentoDelGiorno()!.momento); }
    expect(Math.abs(w.tick / ETA_REGIA.tickPerSecondo - 180)).toBeLessThan(1);
    expect(w.calendar().giorno).toBe(117);
    expect(Math.abs(w.oraDelGiorno() - alba)).toBeLessThan(0.3);
    expect([...visti].sort()).toEqual(["alba", "giorno", "notte", "rientro", "sera"]);
  });
  it("un salvataggio della versione 11 tiene la data e continua", () => {
    const w = new World(grid, ETA_REGIA, 2);
    while (w.tick < 148 * 30 + 9) w.step();
    const s = JSON.parse(JSON.stringify(saveWorld(w, "b"))); s.versione = 11; delete s.economia.mercato; s.improntaStato = w.stateHash(true, true, true, true, false, false); // 30 giorni col vecchio passo: 21 maggio
    const l = loadWorld(s, grid, ETA_REGIA, "b");
    const g = l.calendar().giorno; // si riprende dall'alba della giornata in cui cade
    expect(g).toBeGreaterThan(141 - 7); expect(g).toBeLessThanOrEqual(141);
    const p = l.economia!.passo; for (let i = 0; i < 1900; i++) l.step();
    expect(l.economia!.passo).toBe(p + 1);
    const r = loadWorld(JSON.parse(JSON.stringify(saveWorld(l, "b"))), grid, ETA_REGIA, "b");
    expect(r.stateHash()).toBe(l.stateHash());
  });
});
