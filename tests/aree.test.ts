import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { Economia } from "../src/core/economy";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;
const PASSO = Math.ceil(365 / ETA_REGIA.economia!.passiPerAnno) * DAY;
// prato asciutto a ~440 m dal villaggio e bosco sotto il Palatino (trovati sul terreno di base)
const quadrato = (x: number, y: number, l: number): [number, number][] => [[x, y], [x + l, y], [x + l, y + l], [x, y + l]];
const PRATO = quadrato(750, 575, 50); // celle 750..799 × 575..624 = 1 ha
const BOSCO = quadrato(905, 640, 50); // 1 ha di bosco a nord del villaggio, fuori dalla radura iniziale

/** mondo senza i campi di partenza, che occupano la terra libera vicina (e questo prato) */
function mondo(seed: number) {
  const w = new World(grid, ETA_REGIA, seed);
  for (const p of [...w.economia!.posti]) w.economia!.chiudiPosto(p.id);
  return w;
}

describe("posti di lavoro sulla mappa", () => {
  it("gli ettari si contano dalla terra adatta e la distanza dal villaggio", () => {
    const w = mondo(1);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "farro", lavoratori: 10, zona: PRATO, ettari: 999 } });
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 10, zona: BOSCO } });
    w.step();
    const [campo, bosco] = w.economia!.posti.slice(-2);
    expect(campo.ettari).toBeCloseTo(1, 5); // 50×50 celle da 2 m = 1 ha (999 ignorato)
    expect(campo.distanzaM).toBeGreaterThan(500);
    expect(campo.distanzaM).toBeLessThan(650);
    expect(bosco.ettari).toBeCloseTo(1, 5);
    expect(bosco.distanzaM).toBeLessThan(250);
  });

  it("zona a mano libera (triangolo): ettari dalle celle dentro la linea", () => {
    const w = mondo(6);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "farro", lavoratori: 5, zona: [[750, 575], [800, 575], [750, 625]] } });
    w.step();
    const p = w.economia!.posti.at(-1)!;
    expect(p.zona!.length).toBe(3);
    expect(p.ettari).toBeGreaterThan(0.45);
    expect(p.ettari).toBeLessThan(0.55);
  });

  it("rifiuta aree che si toccano o troppo grandi; il campo nel bosco si disbosca prima", () => {
    const w = mondo(1);
    const n0 = w.economia!.posti.length;
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "farro", lavoratori: 5, zona: PRATO } });
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "fave", lavoratori: 5, zona: quadrato(790, 600, 30) } });
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "fave", lavoratori: 5, zona: BOSCO } });
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 5, zona: [[0, 0], [900, 0], [900, 10], [0, 10]] } });
    w.step();
    // il campo nel bosco non è rifiutato: diventa prima un disboscamento (DECISO utente 2026-12-17)
    expect(w.economia!.posti.length).toBe(n0 + 3); // campo sul prato + campo nel bosco col suo disboscamento
    expect(w.economia!.posti.at(-1)!.perCampo).toBe(w.economia!.posti.at(-2)!.id);
    const rif = w.registro.filter((r) => r.testo.startsWith("comando lavoro rifiutato")).map((r) => r.testo);
    expect(rif.length).toBe(2);
    expect(rif[0]).toContain("tocca il posto");
    expect(rif[1]).toContain("troppo grande");
  });

  it("la distanza toglie lavoro: più lontano, meno arato e meno legna portata a casa", () => {
    const D = ETA_REGIA.economia!;
    const e = new Economia(D, 1);
    const vicino = e.creaPosto("bosco", 10, 0);
    const lontano = e.creaPosto("bosco", 10, 0, undefined, 0, { zona: BOSCO, distanzaM: 2000 });
    expect(e.legnaPerGiorno(vicino)).toBe(D.lavoro.bosco.legnaKgPerGiornoLavoro);
    expect(e.legnaPerGiorno(lontano)).toBeLessThan(D.lavoro.bosco.legnaKgPerGiornoLavoro * 0.7);
    const campo = e.creaPosto("campo", 10, 0, "farro", 0, { zona: PRATO, distanzaM: 4000 });
    expect(e.fattoreCammino(campo)).toBeCloseTo(1 - 8000 / (D.lavoro.trasporto!.velocitaMh * D.lavoro.trasporto!.oreLavoro), 6);
  });

  it("stesso lavoro, bosco lontano: meno legna e giornate perse in cammino", () => {
    const legna = (distanzaM: number) => {
      const e = Economia.nuova(ETA_REGIA.economia!, 7);
      e.posti = [];
      e.creaPosto("bosco", 10, 20, undefined, 0, distanzaM ? { zona: BOSCO, distanzaM } : undefined);
      const es = e.step();
      return es.lavoro;
    };
    const a = legna(0), b = legna(1500);
    expect(a.camminoGiorni).toBe(0);
    expect(b.camminoGiorni).toBeGreaterThan(0);
    expect(b.legnaKg).toBeLessThan(a.legnaKg * 0.8);
  });

  it("un fossato scavato dentro il campo ne riduce gli ettari al passo dopo", () => {
    const w = mondo(4);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "campo", coltura: "fave", lavoratori: 10, zona: PRATO } });
    w.step();
    const p = w.economia!.posti.at(-1)!;
    const prima = p.ettari;
    w.enqueue({ tick: 2, kind: "fossato", punti: [[752, 600], [798, 600]], larghezzaCm: 400, profonditaCm: 100 });
    while (w.tick < PASSO) w.step();
    expect(p.ettari).toBeLessThan(prima);
    expect(p.ettari).toBeGreaterThan(prima * 0.8);
  });

  it("area e distanza restano nel salvataggio e l'impronta torna uguale", () => {
    const w = mondo(5);
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 8, zona: BOSCO } });
    while (w.tick < 50) w.step();
    const json = JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v1")));
    const b = loadWorld(json, grid, ETA_REGIA, "palatino_base_v1");
    expect(b.stateHash()).toBe(w.stateHash());
    expect(b.economia!.posti.at(-1)!.zona).toEqual(BOSCO);
    expect(b.economia!.posti.at(-1)!.distanzaM).toBe(w.economia!.posti.at(-1)!.distanzaM);
  });
});
