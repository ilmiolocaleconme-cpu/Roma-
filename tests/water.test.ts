import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const acque: AcqueData = JSON.parse(readFileSync(new URL("../data/terrain/palatino_acque.json", import.meta.url), "utf8"));
const DAY = ETA_REGIA.tickPerGiorno;
const F = acque.sorgenti[0]; // fonte di Giuturna, nel Foro

/** celle con almeno 5 cm d'acqua e volume (mm·cella) in un quadrato di 160 m intorno alla fonte */
function forumWet(w: World) { return forum(w).wet; }
function forum(w: World) {
  let wet = 0, vol = 0;
  for (let y = F.y - 40; y <= F.y + 40; y++) for (let x = F.x - 40; x <= F.x + 40; x++) {
    const a = w.water[y * w.size + x]; // mm
    if (a >= 50) wet++;
    vol += a;
  }
  return { wet, vol };
}
/** cella del Tevere più vicina a un punto, cercando verso ovest-sud-ovest */
function nearestRiver(w: World, x: number, y: number): [number, number] {
  let best: [number, number] = [x, y], bd = Infinity;
  for (let yy = y - 250; yy <= y + 250; yy++) for (let xx = x - 400; xx <= x; xx++) {
    if (xx < 0 || yy < 0 || xx >= w.size || yy >= w.size) continue;
    if (!w.waterSim.river[yy * w.size + xx]) continue;
    const d = (xx - x) ** 2 + (yy - y) ** 2;
    if (d < bd) { bd = d; best = [xx, yy]; }
  }
  return best;
}
const BASE_ID = "palatino_base_v2";

describe("fase 1: acqua naturale", () => {
  it("la palude del Foro resta senza canale e si prosciuga in parte con un canale verso il Tevere", () => {
    const a = new World(grid, ETA_REGIA, 1, acque);
    const t0 = performance.now();
    while (a.tick < 10 * DAY) a.step();
    const ms = (performance.now() - t0) / (10 * DAY / ETA_REGIA.acqua.tickPerPasso);
    const before = forumWet(a);
    console.log("palude dopo 10 giorni:", before, "celle; ms per passo d'acqua", ms.toFixed(2), "riquadri attivi", a.waterSim.lastActive);
    expect(before).toBeGreaterThan(1000);

    const b = new World(grid, ETA_REGIA, 1, acque);
    while (b.tick < 10 * DAY) b.step();
    // canale dalla fonte, attraverso il Velabro, fino al fiume
    const end = nearestRiver(b, F.x - 120, F.y - 70);
    b.enqueue({ tick: b.tick + 1, kind: "fossato", punti: [[F.x, F.y], [F.x - 60, F.y - 40], [F.x - 130, F.y - 80], end], larghezzaCm: 400, profonditaCm: 150 });
    while (b.tick < 30 * DAY) b.step();
    while (a.tick < 30 * DAY) a.step();
    const keep = forum(a), drained = forum(b);
    console.log("dopo 30 giorni: senza canale", keep, "con canale", drained, "canale fino a", end);
    expect(keep.wet).toBeGreaterThan(1000);
    // la palude ha il fondo quasi piano: prima si abbassa (volume), poi la riva si ritira (celle bagnate)
    expect(drained.vol).toBeLessThan(keep.vol * 0.55);
    expect(drained.wet).toBeLessThan(keep.wet * 0.95);
  }, 120_000);

  it("con l'acqua che scorre, salvare e ricaricare a metà dà lo stesso risultato", () => {
    const full = new World(grid, ETA_REGIA, 5, acque);
    const half = new World(grid, ETA_REGIA, 5, acque);
    const cmd = { tick: 400, kind: "fossato" as const, punti: [[F.x, F.y], [F.x - 80, F.y - 50]] as [number, number][], larghezzaCm: 300, profonditaCm: 100 };
    full.enqueue({ ...cmd }); half.enqueue({ ...cmd });
    while (full.tick < 1500) full.step();
    while (half.tick < 700) half.step();
    const re = loadWorld(JSON.parse(JSON.stringify(saveWorld(half, BASE_ID))), grid, ETA_REGIA, BASE_ID, acque);
    while (re.tick < 1500) re.step();
    expect(re.stateHash()).toBe(full.stateHash());
  }, 120_000);
});

describe("fase 1: fondo del fossato scelto dal giocatore", () => {
  it("rispetta le quote scelte alle estremità e le limita sotto il terreno", () => {
    const w = new World(grid, ETA_REGIA, 3, acque);
    const a: [number, number] = [F.x, F.y], b: [number, number] = [F.x - 100, F.y - 60];
    const hA = w.height[a[1] * w.size + a[0]], hB = w.height[b[1] * w.size + b[0]];
    w.enqueue({ tick: 1, kind: "fossato", punti: [a, b], larghezzaCm: 200, profonditaCm: 100, fondoInizioCm: hA - 300, fondoFineCm: hB + 500 });
    w.step();
    expect(w.height[a[1] * w.size + a[0]]).toBe(hA - 300);
    expect(w.height[b[1] * w.size + b[0]]).toBe(hB - 20); // sopra il terreno non si può: almeno 20 cm di scavo
    expect(w.waterSim.canali[0].fondoA).toBe(hA - 300);
  });
});
