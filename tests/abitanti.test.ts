import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { elencaAbitanti } from "../src/core/abitanti";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { buildNavMesh, initNav, Popolo } from "../src/sim/nav";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;
const PASSO = Math.ceil(365 / ETA_REGIA.economia!.passiPerAnno) * DAY;
// zona di taglio nel bosco a nord del villaggio, fuori dalla radura e dagli orti di casa (celle 2 m)
const X0 = 905, X1 = 955, Y0 = 640, Y1 = 690;
const ZONA: [number, number][] = [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]];

function conTaglio(seed: number) {
  const w = new World(grid, ETA_REGIA, seed);
  w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 8, zona: ZONA } });
  w.step(); w.step();
  return w;
}

describe("abitanti come persone", () => {
  it("una persona per ogni abitante, id stabili, chi lavora coincide con gli occupati", () => {
    const w = conTaglio(3), e = w.economia!;
    expect(e.posti.some((p) => p.tipo === "bosco" && p.zona)).toBe(true);
    const a0 = elencaAbitanti(e);
    expect(a0.length).toBe(e.popolazione());
    expect(new Set(a0.map((a) => a.id)).size).toBe(a0.length);
    while (w.tick < PASSO) w.step();
    const a1 = elencaAbitanti(e);
    expect(a1.filter((a) => a.posto > 0).length).toBe(w.ultimoEsito!.lavoro.occupati);
    expect(a1.filter((a) => a.posto > 0).every((a) => a.tipo <= 1)).toBe(true);
    const bosco = e.posti.find((p) => p.tipo === "bosco")!.id;
    expect(a1.filter((a) => a.posto === bosco && a.fase === "taglio").length).toBe(8);
  });

  it("gestione diretta: mandato al taglio lavora oltre i voluti; tenuto al villaggio non lavora; salvataggio uguale", () => {
    const w = conTaglio(4), e = w.economia!;
    const bosco = e.posti.find((p) => p.tipo === "bosco")!.id;
    const adulti = elencaAbitanti(e).filter((a) => a.tipo <= 1);
    const mandato = adulti[adulti.length - 1].id, fermo = adulti[0].id;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "dirigi", persona: mandato, posto: bosco } });
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "dirigi", persona: fermo, posto: 0 } });
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "dirigi", persona: 999999, posto: bosco } }); // non esiste
    while (w.tick < PASSO) w.step();
    const a = elencaAbitanti(e);
    expect(a.find((x) => x.id === mandato)).toMatchObject({ posto: bosco, fase: "taglio", diretto: true });
    expect(a.find((x) => x.id === fermo)).toMatchObject({ posto: 0, diretto: true });
    expect(a.filter((x) => x.posto === bosco).length).toBe(9);
    expect(w.registro.some((r) => r.testo.includes("persona inesistente"))).toBe(true);
    const h = w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    expect(elencaAbitanti(w2.economia!)).toEqual(a);
    // chiudere il posto toglie il comando
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: bosco } }); w.step();
    expect(e.diretti.has(mandato)).toBe(false);
    expect(e.diretti.get(fermo)).toBe(0);
  });

  it("la folla porta chi lavora dentro la zona del posto", async () => {
    await initNav();
    const w = conTaglio(5), e = w.economia!;
    while (w.tick < PASSO) w.step();
    const r = buildNavMesh(w.size, w.cellCm, w.height, w.water, { gx0: 685, gy0: 500, cells: 500, step: 4 }, 2);
    expect(r.navMesh).toBeTruthy();
    const pop = new Popolo(r.navMesh!, w.size, 2, { x: 370, z: 0 });
    const posto = e.posti.find((p) => p.tipo === "bosco")!;
    const celle = w.celleDelPosto(posto);
    const ab = elencaAbitanti(e);
    pop.sincronizza(ab.map((a) => ({ id: a.id, tipo: a.tipo, posto: a.posto, lavora: !!a.fase, celle: a.posto ? celle : null })));
    expect(pop.count).toBe(ab.length);
    expect(ab.filter((a) => a.posto === posto.id).length).toBeGreaterThan(0);
    for (let i = 0; i < 300; i++) pop.step(0.1);
    const s = pop.istantanea();
    const lav = ab.filter((a) => a.posto === posto.id).map((a) => a.id);
    // zona in metri di scena: x = gx·2 − 1500, z = 1500 − gy·2
    for (const id of lav) {
      const i = [...s.id].indexOf(id), x = s.xz[i * 2], z = s.xz[i * 2 + 1];
      expect(x).toBeGreaterThan(X0 * 2 - 1500 - 4); expect(x).toBeLessThan(X1 * 2 - 1500 + 4);
      expect(z).toBeLessThan(1500 - Y0 * 2 + 4); expect(z).toBeGreaterThan(1500 - Y1 * 2 - 4);
    }
    pop.destroy();
  }, 60000);
});

describe("radura del villaggio", () => {
  it("a inizio partita intorno al villaggio non ci sono alberi; i vecchi salvataggi tornano uguali", () => {
    const w = new World(grid, ETA_REGIA, 1), b = w.bosco!;
    const half = (w.size * w.cellCm) / 200;
    let alberi = 0;
    for (let cy = 0; cy < b.ny; cy++) for (let cx = 0; cx < b.nx; cx++) {
      const x = (cx + 0.5) * b.dati.cellaM - half, z = half - (cy + 0.5) * b.dati.cellaM;
      if (Math.hypot(x - 370, z) <= 55) { const r = b.disponibile([cy * b.nx + cx]); alberi += r.duro + r.tenero + r.ardere; }
    }
    expect(alberi).toBe(0);
    const h = w.stateHash();
    expect(loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID).stateHash()).toBe(h);
  });
});
