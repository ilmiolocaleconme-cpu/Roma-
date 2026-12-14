import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;
const PASSO = Math.ceil(365 / ETA_REGIA.economia!.passiPerAnno) * DAY;
const quadrato = (x: number, y: number, l: number): [number, number][] => [[x, y], [x + l, y], [x + l, y + l], [x, y + l]];
const BOSCO = quadrato(905, 655, 50); // 1 ha di bosco sotto il Palatino

describe("bosco vero: taglio e disboscamento", () => {
  it("il taglio consuma gli alberi della zona", () => {
    const w = new World(grid, ETA_REGIA, 1);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 20, zona: BOSCO } });
    w.step();
    const p = w.economia!.posti.at(-1)!;
    const prima = w.legnaNellaZona(p);
    expect(prima).toBeGreaterThan(10_000);
    while (w.tick < PASSO) w.step();
    const tagliata = w.ultimoEsito!.lavoro.legnaKg;
    expect(tagliata).toBeGreaterThan(0);
    expect(prima - w.legnaNellaZona(p)).toBeGreaterThanOrEqual(tagliata * 0.95);
  });

  it("disboscare libera la terra: poi ci si fa un campo", () => {
    const w = new World(grid, ETA_REGIA, 2);
    const piccolo = quadrato(910, 675, 20); // 0,16 ha
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "farro", lavoratori: 5, zona: piccolo } });
    w.enqueue({ tick: 2, kind: "lavoro", op: { op: "crea", tipo: "bosco", disbosca: true, lavoratori: 60, zona: piccolo } });
    w.step(); w.step();
    expect(w.registro.some((r) => r.testo.includes("nessuna terra libera"))).toBe(true);
    const p = w.economia!.posti.at(-1)!;
    expect(p.disbosca).toBe(true);
    let passi = 0;
    while (w.economia!.posti.includes(p) && passi++ < 60) { const t = w.tick + PASSO; while (w.tick < t) w.step(); }
    expect(w.economia!.posti.includes(p)).toBe(false); // chiuso da solo a lavoro finito
    expect(w.registro.some((r) => r.testo.startsWith("disboscamento finito"))).toBe(true);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "farro", lavoratori: 5, zona: piccolo } });
    w.step();
    expect(w.economia!.posti.at(-1)!.ettari).toBeGreaterThan(0.1);
  });

  it("debbio: molto più veloce del portare via la legna, ma niente legna", () => {
    const giorniPer = (debbio: boolean) => {
      const w = new World(grid, ETA_REGIA, 4);
      w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", disbosca: true, debbio, lavoratori: 6, zona: quadrato(910, 675, 20) } });
      w.step();
      const p = w.economia!.posti.at(-1)!;
      expect(!!p.debbio).toBe(debbio);
      let passi = 0, legna = 0;
      while (w.economia!.posti.includes(p) && passi < 80) { const t = w.tick + PASSO; while (w.tick < t) w.step(); passi++; legna += w.ultimoEsito?.lavoro.legnaKg ?? 0; }
      return { passi, legna, bruciate: w.fuoco!.bruciateTotali };
    };
    const porta = giorniPer(false), fuoco = giorniPer(true);
    expect(fuoco.passi).toBeLessThan(porta.passi / 2);
    expect(fuoco.bruciate).toBeGreaterThan(0); // il debbio accende fuoco vero
    expect(porta.bruciate).toBe(0);
    expect(fuoco.legna).toBe(0);
    expect(porta.legna).toBeGreaterThan(10_000);
  });

  it("il bosco cresce un mese alla volta e il salvataggio lo riporta identico", () => {
    const a = new World(grid, ETA_REGIA, 3);
    const fine = 35 * DAY + 20; // oltre il primo cambio di mese (21 aprile → maggio)
    const b = new World(grid, ETA_REGIA, 3);
    while (b.tick < 12 * DAY) b.step();
    const s = JSON.parse(JSON.stringify(saveWorld(b, "palatino_base_v1")));
    expect(JSON.stringify(s.bosco).length).toBeLessThan(800_000); // il bosco intero pesa ~720 KB
    const c = loadWorld(s, grid, ETA_REGIA, "palatino_base_v1");
    while (a.tick < fine) a.step();
    while (c.tick < fine) c.step();
    expect(a.boscoMese).toBeGreaterThan(a.meseAssoluto(0));
    expect(c.stateHash()).toBe(a.stateHash());
  });
});
