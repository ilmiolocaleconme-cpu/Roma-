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
const PASSO = Math.ceil(365 / ETA_REGIA.economia!.passiPerAnno) * DAY; // tick di una giornata simbolica (per eccesso)

describe("economia dentro il mondo", () => {
  it("la partita comincia il 21 aprile 753 a.C. con i campi seminati", () => {
    const w = new World(grid, ETA_REGIA, 1);
    expect(w.calendar()).toEqual({ anno: -753, giorno: 111 });
    expect(w.economia!.posti.filter((p) => p.tipo === "campo").length).toBe(2);
  });

  it("l'economia avanza con i giorni del mondo e obbedisce ai comandi di lavoro", () => {
    const w = new World(grid, ETA_REGIA, 2);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", ettari: 0, lavoratori: 10 } });
    w.enqueue({ tick: 2, kind: "lavoro", op: { op: "crea", tipo: "campo", ettari: 5, lavoratori: 3 } }); // senza coltura: rifiutato
    const legna0 = w.economia!.granaio.legna;
    while (w.tick < PASSO) w.step();
    expect(w.economia!.passo).toBe(1);
    expect(w.ultimoEsito!.lavoro.legnaKg).toBeGreaterThan(0);
    expect(w.economia!.granaio.legna).toBeGreaterThan(legna0 - 1); // tagliata più di quanta il granaio ne abbia data
    expect(w.registro.some((r) => r.testo.startsWith("comando lavoro rifiutato"))).toBe(true);
    expect(w.economia!.posti.length).toBe(3);
  });

  it("salvataggio a metà di una giornata simbolica: ricaricato finisce identico", () => {
    const cmd = { tick: 5, kind: "lavoro" as const, op: { op: "crea" as const, tipo: "bosco" as const, ettari: 0, lavoratori: 12 } };
    const fine = PASSO * 2 + 7;
    const a = new World(grid, ETA_REGIA, 3); a.enqueue(cmd);
    while (a.tick < fine) a.step();
    const b = new World(grid, ETA_REGIA, 3); b.enqueue(cmd);
    while (b.tick < PASSO + 333) b.step();
    const s = JSON.parse(JSON.stringify(saveWorld(b, BASE_ID)));
    expect(s.versione).toBe(5);
    expect(s.economia.posti.length).toBe(3);
    const c = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    while (c.tick < fine) c.step();
    expect(c.stateHash()).toBe(a.stateHash());
    // l'impronta copre anche l'economia: una famiglia in più = salvataggio danneggiato
    s.economia.famiglie[0].uomini += 1;
    expect(() => loadWorld(s, grid, ETA_REGIA, BASE_ID)).toThrow(/danneggiato/);
  });

  it("un salvataggio della versione 4 (senza economia) si carica ancora", () => {
    const w = new World(grid, ETA_REGIA, 4);
    while (w.tick < 50) w.step();
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    s.versione = 4; delete s.economia; s.improntaStato = w.worldHash();
    const l = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    expect(l.economia!.passo).toBe(0);
    expect(l.stateHash()).toBe(w.stateHash());
  });
});
