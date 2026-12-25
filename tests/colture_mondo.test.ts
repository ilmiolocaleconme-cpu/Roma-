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

describe("vigne e oliveti nel mondo", () => {
  it("la vigna si pianta a novembre col lavoro, l'olivo nel 753 a.C. non c'è ancora; si salva", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!;
    const zona = w.greggi!.greggi.find((q) => q.specie === "pecora")!.zona!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "coltura", pianta: "olivo", lavoratori: 10, zona } });
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "coltura", pianta: "vite", lavoratori: 15, zona } });
    w.step();
    expect(e.posti.filter((p) => p.tipo === "coltura").length).toBe(1); // solo la vigna
    expect(w.registro.some((r) => r.testo.includes("olivo non è ancora arrivato"))).toBe(true);
    const p = e.posti.find((q) => q.tipo === "coltura")!, c = w.colture!.coltura(p.colturaId!)!;
    expect(p.ettari).toBeGreaterThan(0.5);
    expect(c.daPiantare).toBeCloseTo(p.ettari * 200, 0);
    // fino a ottobre non si pianta: le piante aspettano
    for (let t = 0; t < DAY * 150; t++) w.step();
    expect(c.daPiantare).toBeCloseTo(p.ettari * 200, 0);
    expect(c.mesi).toBe(0);
    // salvataggio a metà
    const h = w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    // novembre: si pianta con le giornate del posto
    for (let t = 0; t < DAY * 80; t++) { w.step(); w2.step(); }
    expect(c.daPiantare ?? 0).toBeLessThan(p.ettari * 200);
    expect(w2.stateHash()).toBe(w.stateHash());
  }, 180000);

  it("una vigna adulta dà vino a settembre-ottobre se ci sono le persone", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!;
    const zona = w.greggi!.greggi.find((q) => q.specie === "pecora")!.zona!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "coltura", pianta: "vite", lavoratori: 25, priorita: 5, zona } });
    w.step();
    const p = e.posti.find((q) => q.tipo === "coltura")!, c = w.colture!.coltura(p.colturaId!)!;
    delete c.daPiantare; c.mesi = 10 * 12; // vigna già adulta (prova)
    for (let t = 0; t < DAY * 200; t++) w.step(); // fino a inizio novembre
    expect(w.prodottiColture.uvaKg).toBeGreaterThan(0);
    expect(e.filiera!.prodotto["lavoroDiCasa.vino"]).toBeGreaterThan(0); // l'uva si pigia in casa (versione 66)
    console.log("vigna", Math.round(p.ettari * 100) / 100, "ha: uva", w.prodottiColture.uvaKg, "kg, vino", e.vinoL, "L, perso", w.prodottiColture.persoKg, "kg");
  }, 180000);
});
