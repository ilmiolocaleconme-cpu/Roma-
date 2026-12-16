import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import type { Edificio } from "../src/core/edifici";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;

/** un falò finito vicino alla cella (cx, cy): la prima cella libera a spirale */
function falo(w: World, cx: number, cy: number, tipo = "falo"): Edificio {
  const E = w.edifici!;
  for (let r = 0; r < 40; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = cx + dx, y = cy + dy;
    if (!E.prova(w.mondoEdifici(), tipo, x, y, 0).ok) continue;
    const ed = E.posaFinita(w.mondoEdifici(), tipo, x, y, 0);
    if (ed) return ed;
  }
  throw new Error("nessun posto per il falò");
}
const passi = (w: World, giorni: number) => { for (let t = 0; t < DAY * giorni; t++) w.step(); };

describe("falò e fiaccole", () => {
  it("di notte bruciano la legna comune; senza legna restano spenti; spenti dal giocatore non bruciano", () => {
    const w = new World(grid, ETA_REGIA, 1), E = w.edifici!, e = w.economia!;
    const c = E.capanneAbitabili()[0];
    const f = falo(w, c.x + 12, c.y), t = falo(w, c.x - 12, c.y, "fiaccola");
    passi(w, 30);
    expect(E.accesi.has(f.id)).toBe(true);
    expect(E.accesi.has(t.id)).toBe(true);
    expect(w.legnaFuochiKg).toBeGreaterThan(0);
    // spento dal giocatore: smette subito, alla giornata dopo non brucia
    w.enqueue({ tick: w.tick + 1, kind: "fuoco", id: f.id, acceso: false });
    passi(w, 1);
    expect(E.accesi.has(f.id)).toBe(false);
    passi(w, 30);
    expect(E.accesi.has(f.id)).toBe(false);
    expect(E.accesi.has(t.id)).toBe(true);
    // niente legna comune: anche la fiaccola si spegne
    w.enqueue({ tick: w.tick + 1, kind: "fuoco", id: f.id, acceso: true });
    e.granaio.legna = 0;
    passi(w, 30);
    expect(e.granaio.legna).toBeGreaterThanOrEqual(0);
    const r = E.bruciaNotti(12, { kg: 50 }); // 50 kg: basta alla fiaccola (12), non al falò (96)
    expect(E.accesi.has(f.id)).toBe(false);
    expect(E.accesi.has(t.id)).toBe(true);
    expect(r).toEqual({ kg: 12, senzaLegna: 1 });
    expect(E.info(e).find((q) => q.id === f.id)!.fuoco!.spento).toBe(false);
  });

  it("un fuoco acceso vicino allo stazzo dimezza i lupi; lontano o spento no", () => {
    const w = new World(grid, ETA_REGIA, 2), E = w.edifici!, g = w.greggi!.greggi[0];
    const lupi = () => (w as unknown as { lupiFuoco(g: unknown): number }).lupiFuoco(g);
    expect(lupi()).toBe(1);
    const f = falo(w, g.recinto[0], g.recinto[1]);
    expect(lupi()).toBe(1); // non ancora acceso: si accende alla prossima giornata dell'economia
    passi(w, 30);
    expect(E.accesi.has(f.id)).toBe(true);
    const d = Math.hypot(f.x - g.recinto[0], f.y - g.recinto[1]) * (w.cellCm / 100);
    expect(d).toBeLessThanOrEqual(12);
    expect(lupi()).toBe(0.5);
    w.enqueue({ tick: w.tick + 1, kind: "fuoco", id: f.id, acceso: false });
    passi(w, 1);
    expect(lupi()).toBe(1);
  });

  it("la luce parte dal centro dell'impronta all'altezza dei dati", () => {
    const w = new World(grid, ETA_REGIA, 1), E = w.edifici!;
    const c = E.capanneAbitabili()[0], f = falo(w, c.x + 12, c.y, "fiaccola");
    const l = E.luci(w.cellCm / 100).find((q) => q.id === f.id)!;
    expect([l.x, l.y, l.zM, l.raggioM, l.acceso]).toEqual([f.x, f.y, 2.45, 6, false]);
  });

  it("il salvataggio riporta fuochi accesi e spenti identici", () => {
    const w = new World(grid, ETA_REGIA, 4), E = w.edifici!;
    const c = E.capanneAbitabili()[0];
    const a = falo(w, c.x + 12, c.y), b = falo(w, c.x - 12, c.y);
    passi(w, 30);
    w.enqueue({ tick: w.tick + 1, kind: "fuoco", id: b.id, acceso: false });
    passi(w, 2);
    expect(E.accesi.has(a.id)).toBe(true);
    expect(E.spenti.has(b.id)).toBe(true);
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.edifici!.spenti.has(b.id)).toBe(true);
    passi(w, 40); passi(w2, 40);
    expect(w2.stateHash()).toBe(w.stateHash());
  });
});
