// Partite vere salvate da versioni passate del gioco: devono aprirsi identiche. I file si aggiungono, non si rifanno mai.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli } from "../src/core/ruscelli";
import { loadWorld } from "../src/core/save";
import type { Command } from "../src/core/world";
import { World } from "../src/core/world";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), J = (n: string) => JSON.parse(leggi(n).toString());
const { grid, acque } = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), J("palatino_acque.json"), J("palatino_ruscelli.json"));

describe("salvataggi di versioni passate", () => {
  for (const v of [29]) it(`versione ${v}: si apre con lo stesso stato, scavi compresi, e la partita continua`, () => {
    const s = JSON.parse(gunzipSync(readFileSync(new URL(`./salvataggi/versione_${v}.json.gz`, import.meta.url))).toString());
    expect(s.versione).toBe(v);
    const w = loadWorld(s, grid, ETA_REGIA, "palatino_base_v3", acque);
    expect(w.stateHash()).toBe(s.improntaStato);
    const i = 700 * w.size + 900; expect(w.base.height[i] - w.height[i]).toBeGreaterThan(100); // lo scavo del giocatore c'è ancora
    const t = w.tick; for (let k = 0; k < 300; k++) w.step(); expect(w.tick).toBe(t + 300);
  }, 120_000);
});

describe("terreno di partenza", () => {
  it("non cambia mai: scavi, riporti, fossati e lavori degli abitanti toccano solo la copia", () => {
    const w = new World(grid, ETA_REGIA, 5, acque), prima = grid.height.slice(), suolo = grid.soil.slice();
    const ordini: Command[] = [{ tick: 1, kind: "scava", x: 900, y: 700, raggio: 4, cm: 150 }, { tick: 2, kind: "alza", x: 920, y: 700, raggio: 4, cm: 120 },
      { tick: 3, kind: "fossato", punti: [[930, 700], [960, 720]], larghezzaCm: 300, profonditaCm: 150 }];
    for (const c of ordini) w.enqueue(c);
    for (let k = 0; k < ETA_REGIA.tickPerGiorno * 40; k++) w.step();
    let mosse = 0; for (let i = 0; i < prima.length; i++) if (w.height[i] !== prima[i]) mosse++;
    expect(mosse).toBeGreaterThan(1000);
    expect(w.base).toBe(grid);
    expect(Buffer.from(grid.height.buffer).equals(Buffer.from(prima.buffer))).toBe(true);
    expect(Buffer.from(grid.soil.buffer).equals(Buffer.from(suolo.buffer))).toBe(true);
  }, 240_000);
});
