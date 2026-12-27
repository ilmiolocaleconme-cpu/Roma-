import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { gonfioRuscelli, pioggiaDelGiorno } from "../src/core/pioggia";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import type { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), acque, RU), S = R.grid.size, DAY = ETA_REGIA.tickPerGiorno, P = ETA_REGIA.acqua.pioggia!;
// solo terra e acqua: qui non servono gente e botteghe
const nudo = { ...ETA_REGIA, economia: undefined, edifici: undefined, ponti: undefined, chiatte: undefined, mercato: undefined, case: undefined, greggi: undefined, filiera: undefined, terra: undefined, colture: undefined, fauna: undefined, animaliLavoro: undefined, mestieri: undefined, bosco: undefined, fuoco: undefined } as unknown as typeof ETA_REGIA;
const mondo = () => new World({ ...R.grid, soil: R.grid.soil.slice() }, nudo, 1, R.acque);
/** un quadrato asciutto e quasi piano, alto sul Tevere */
function piano(w: World, da = 200): number {
  for (let y = da; y < 1300; y += 10) for (let x = 100; x < 1400; x += 10) {
    const i = y * S + x; let ok = w.height[i] > 900; for (let a = -12; a <= 12 && ok; a += 3) for (let c = -12; c <= 12 && ok; c += 3) { const k = i + a * S + c; ok = !w.water[k] && Math.abs(w.height[k] - w.height[i]) < 40; }
    if (ok) return i;
  }
  throw new Error("nessun piano");
}
const buca = (w: World, c: number, suolo: number, mm: number) => { const q = w.height[c]; for (let y = -5; y < 5; y++) for (let x = -5; x < 5; x++) { const i = c + y * S + x; w.height[i] = q - 150; w.water[i] = mm; if (suolo >= 0) w.soil[i] = suolo; } };
const dentro = (w: World, c: number) => { let s = 0; for (let y = -5; y < 5; y++) for (let x = -5; x < 5; x++) s += w.water[c + y * S + x]; return s / 100; };

describe("pioggia e suolo che assorbe", () => {
  it("in un anno cade l'acqua di Roma: molta d'autunno, quasi niente a luglio", () => {
    for (const seme of [1, 753, 42]) {
      const m = Array(12).fill(0); let giorni = 0;
      for (let d = 0; d < 365 * 30; d++) { const p = pioggiaDelGiorno(P, seme, d, 365); m[Math.min(11, Math.floor(((d % 365) * 12) / 365))] += p / 30; if (p) giorni++; }
      const anno = m.reduce((a, c) => a + c, 0); expect(anno).toBeGreaterThan(620); expect(anno).toBeLessThan(900);
      expect(giorni / 30).toBeGreaterThan(60); expect(giorni / 30).toBeLessThan(95); expect(m[10]).toBeGreaterThan(m[6] * 3);
    }
  });
  it("i ruscelli si gonfiano dopo la pioggia e non più di 2,2 volte", () => {
    let min = 999, max = 0; for (let d = 0; d < 3650; d++) { const g = gonfioRuscelli(P, 1, d, 365); min = Math.min(min, g); max = Math.max(max, g); }
    expect(min).toBe(65); expect(max).toBeGreaterThan(150); expect(max).toBeLessThanOrEqual(220);
  });
  it("la sabbia perde l'acqua in fretta, l'argilla la tiene, il resto del terreno non si allaga", () => {
    const w = mondo(), a = piano(w), s = piano(w, Math.floor(a / S) + 60); buca(w, a, 1, 1000); buca(w, s, 4, 1000);
    const bagnate = () => { let n = 0; for (let i = 0; i < S * S; i++) if (w.water[i] && !w.waterSim.river[i]) n++; return n; }, prima = bagnate();
    while (w.tick < 60 * DAY) w.step();
    expect(dentro(w, s)).toBeLessThan(330); expect(dentro(w, a)).toBeGreaterThan(700); expect(bagnate()).toBeLessThan(prima * 1.15);
  });
  it("stessa partita, stesso tempo: anche dopo un salvataggio", () => {
    const w = mondo(); buca(w, piano(w), -1, 0); while (w.tick < 12 * DAY + 40) w.step();
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "x"))), R.grid, nudo, "x", R.acque);
    for (let k = 0; k < 6 * DAY; k++) { w.step(); v.step(); } expect(v.stateHash()).toBe(w.stateHash());
  });
});
