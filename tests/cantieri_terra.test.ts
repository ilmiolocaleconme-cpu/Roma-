import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { elencaAbitanti } from "../src/core/abitanti";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;
const PASSO = Math.ceil(365 / ETA_REGIA.economia!.passiPerAnno) * DAY;
const FOSSATO = { kind: "fossato" as const, punti: [[952, 760], [992, 760]] as [number, number][], larghezzaCm: 200, profonditaCm: 100 };

function mondo(seed: number) { const w = new World(grid, ETA_REGIA, seed); w.cantieriAttivi = true; return w; }

describe("opere di terra come cantieri", () => {
  it("il fossato non compare subito: diventa un posto di lavoro e scende cella per cella", () => {
    const w = mondo(1), i = 760 * w.size + 970, h0 = w.height[i];
    const nCan = w.waterSim.canali.length;
    w.enqueue({ tick: 1, ...FOSSATO }); w.step();
    expect(w.height[i]).toBe(h0);
    const p = w.economia!.posti.find((q) => q.tipo === "cantiere")!;
    expect(p).toBeTruthy();
    const k = w.cantieri.get(p.id)!;
    const tot = p.cantiere!.restaGiornate;
    // giornate = m³ scavati / 1,5 m³ al giorno (celle da 4 m²)
    let m3 = 0; for (let j = 0; j < k.celle.length; j++) m3 += ((k.prima[j] - k.quota[j]) / 100) * 4;
    expect(tot).toBeCloseTo(m3 / 1.5, 6);
    expect(tot).toBeGreaterThan(100); expect(tot).toBeLessThan(500);
    expect(w.waterSim.canali.length).toBe(nCan); // la rete d'acqua arriva a opera finita
    while (w.tick < PASSO + DAY * 3) w.step();
    expect(k.fatte).toBeGreaterThan(0);
    expect(k.fatte).toBeLessThan(k.celle.length * k.strati);
    // chi ci lavora è nel posto
    expect(elencaAbitanti(w.economia!).filter((a) => a.posto === p.id && a.fase === "cantiere").length).toBe(10);
    // salvataggio a metà cantiere
    const h = w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    for (let t = 0; t < PASSO * 2; t++) { w.step(); w2.step(); }
    expect(w2.stateHash()).toBe(w.stateHash());
    for (let t = 0; t < PASSO * 12 && w.cantieri.size; t++) w.step();
    expect(w.cantieri.size).toBe(0);
    expect(w.height[i]).toBeLessThanOrEqual(h0 - 80);
    expect(w.waterSim.canali.length).toBeGreaterThan(nCan);
    expect(w.economia!.posti.some((q) => q.id === p.id)).toBe(false);
    expect(w.registro.some((r) => r.testo.startsWith(`cantiere ${p.id} finito`))).toBe(true);
  });

  it("pennellate di scavo vicine nel tempo fanno un solo cantiere e si sommano; senza cantieri si scava subito", () => {
    const w = mondo(2), i = 700 * w.size + 960, h0 = w.height[i];
    w.enqueue({ tick: 1, kind: "scava", x: 960, y: 700, raggio: 6, cm: 50 });
    w.enqueue({ tick: 5, kind: "scava", x: 960, y: 700, raggio: 6, cm: 50 });
    w.enqueue({ tick: 9, kind: "scava", x: 966, y: 700, raggio: 6, cm: 50 });
    for (let t = 0; t < 10; t++) w.step();
    expect(w.cantieri.size).toBe(1);
    const k = [...w.cantieri.values()][0];
    expect(k.quota[k.celle.indexOf(i)]).toBe(h0 - 100);
    expect(w.height[i]).toBe(h0);
    const v = new World(grid, ETA_REGIA, 2); // istantaneo (prove del nucleo)
    v.enqueue({ tick: 1, kind: "scava", x: 960, y: 700, raggio: 6, cm: 50 }); v.step();
    expect(v.height[i]).toBe(h0 - 50);
  });

  it("chiudere il cantiere lo ferma dov'è", () => {
    const w = mondo(3);
    w.enqueue({ tick: 1, ...FOSSATO }); w.step();
    const id = [...w.cantieri.keys()][0];
    while (w.tick < PASSO + DAY * 2) w.step();
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id } }); w.step();
    expect(w.cantieri.size).toBe(0);
    const h = w.stateHash();
    expect(loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID).stateHash()).toBe(h);
  });

  it("si lavora a strati: tutto il fossato scende di uno strato prima che si vada più a fondo", () => {
    const w = mondo(4);
    w.enqueue({ tick: 1, ...FOSSATO, profonditaCm: 150 }); w.step();
    const k = [...w.cantieri.values()][0], n = k.celle.length;
    expect(k.strati).toBeGreaterThanOrEqual(3);
    let visto = false;
    for (let t = 0; t < PASSO * 30 && w.cantieri.size; t++) {
      w.step();
      if (k.fatte > n && k.fatte < 2 * n && !visto) {
        visto = true;
        // il primo strato è finito su tutta l'opera; nessuna cella è già al fondo
        for (let j = 0; j < n; j++) {
          const h = w.height[k.celle[j]], q1 = k.prima[j] + Math.round((k.quota[j] - k.prima[j]) / k.strati);
          expect(h).toBeLessThanOrEqual(q1);
          if (k.quota[j] < q1) expect(h).toBeGreaterThan(k.quota[j]);
        }
      }
    }
    expect(visto).toBe(true);
    expect(w.cantieri.size).toBe(0);
    for (let j = 0; j < n; j++) expect(w.height[k.celle[j]]).toBeLessThanOrEqual(k.quota[j]);
  });
});

