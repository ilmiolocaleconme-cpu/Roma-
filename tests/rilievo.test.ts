import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import { quotaTerrazzo, RITOCCO_MAX_CM, scarpa } from "../src/core/terrazze";
import type { AcqueData } from "../src/core/water";
import { lineCells } from "../src/core/works";
import { World } from "../src/core/world";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const base = (n: string) => { const b = leggi(n); return expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200); };
const nuova = base("palatino_base.bin"), vecchia = base("palatino_base_v2.bin");
const acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(nuova, acque, RU), S = nuova.size, DAY = ETA_REGIA.tickPerGiorno, ID = "palatino_base_v3";

describe("rilievo dei colli", () => {
  it("i colli salgono di più, pianura e acqua restano dov'erano", () => {
    let diverse = 0; for (let i = 0; i < S * S; i++) if (vecchia.height[i] < 1300 && nuova.height[i] !== vecchia.height[i]) diverse++;
    expect(diverse).toBeLessThan(S * S * 0.002); // solo celle accanto alla scarpata, per l'interpolazione
    expect(Buffer.from(nuova.water.buffer).equals(Buffer.from(vecchia.water.buffer))).toBe(true);
    const ripide = (h: Int32Array) => { let n = 0; for (let i = S * 5; i < S * (S - 5); i++) if (Math.hypot(h[i + 5] - h[i - 5], h[i + 5 * S] - h[i - 5 * S]) > 900) n++; return n; }; // oltre ~24 gradi su 20 m
    expect(ripide(nuova.height)).toBeGreaterThan(ripide(vecchia.height) * 2.5);
    const cima = 750 * S + 935; expect(nuova.height[cima]).toBeGreaterThan(vecchia.height[cima] + 1500);
  });
});

const vicinoFiume = (i: number) => { for (let b = -15; b <= 15; b += 3) for (let a = -15; a <= 15; a += 3) if ((nuova.water[i + b * S + a] ?? 0) >= 1500) return true; return false; };

describe("ruscelli", () => {
  it("il letto scende sempre fino al Tevere, si guada a piedi e non taglia i colli", () => {
    for (const r of RU.ruscelli) {
      let prima = Infinity, n = 0, taglio = 0;
      for (const i of lineCells(r.punti, S)) {
        if (R.grid.water[i] >= 1500) break;
        const h = R.grid.height[i] - (R.grid.water[i] ? 0 : 16); // le soglie stanno 16 cm sopra la loro pozza
        expect(h).toBeLessThanOrEqual(prima + 16); prima = Math.min(prima, h); n++;
        expect(R.grid.water[i]).toBeLessThan(300); taglio = Math.max(taglio, nuova.height[i] - R.grid.height[i]);
      }
      expect(n).toBeGreaterThan(100); expect(taglio).toBeLessThan(700);
    }
  });
  it("non toccano la palude del Foro: la prosciuga il giocatore", () => {
    const f = acque.sorgenti[0]; let n = 0;
    for (let y = f.y - 190; y <= f.y + 190; y++) for (let x = f.x - 260; x <= f.x + 190; x++) { const i = y * S + x; if (nuova.water[i] >= 5 && nuova.water[i] < 1500 && !vicinoFiume(i) && R.grid.height[i] !== nuova.height[i]) n++; }
    expect(n).toBe(0);
  });
  it("l'acqua corre tutto l'anno, di più in primavera che in agosto, e non allaga la valle", () => {
    const w = new World(R.grid, ETA_REGIA, 1, R.acque), out: Record<string, { bagnate: number; vol: number; max: number }[]> = {};
    const misura = (k: string) => { out[k] = RU.ruscelli.map((r) => { let b = 0, v = 0, n = 0, m = 0; for (const i of lineCells(r.punti, S)) { if (w.waterSim.river[i]) break; n++; if (w.water[i] >= 50) b++; v += w.water[i]; m = Math.max(m, w.water[i]); } return { bagnate: Math.round((b * 100) / n), vol: Math.round(v / n), max: m }; }); };
    const allagate = () => { let n = 0; for (let i = 0; i < S * S; i++) if (w.water[i] >= 50 && R.grid.water[i] === 0) n++; return n; };
    while (w.tick < 4 * DAY) w.step(); misura("aprile"); const a1 = allagate();
    while (w.calendar().giorno < 225) w.step(); misura("agosto");
    console.log(JSON.stringify(out), "celle nuove bagnate", a1, allagate(), "riquadri attivi", w.waterSim.lastActive, "persa", w.waterSim.persaMm);
    out.aprile.forEach((q, k) => { expect(q.bagnate).toBeGreaterThan(30); expect(q.max).toBeLessThan(450); expect(q.vol).toBeGreaterThan(out.agosto[k].vol); });
    expect(a1).toBeLessThan(4000); expect(w.waterSim.persaMm).toBe(0);
  }, 300_000);
});

describe("il lavoro cambia il terreno", () => {
  it("il terrazzo pareggia la terra e non passa il ritocco massimo; in piano non fa niente", () => {
    const n = 200, H = new Int32Array(n * n), P = new Int32Array(n * n).fill(1000); for (let i = 0; i < H.length; i++) H[i] = 1000 + (i % n) * 25;
    let s = 0, max = 0, cambiate = 0;
    for (let y = 10; y < n - 10; y++) for (let x = 10; x < n - 10; x++) { const i = y * n + x, d = quotaTerrazzo(H, i, n) - H[i]; s += d; max = Math.max(max, Math.abs(d)); if (d) cambiate++; expect(quotaTerrazzo(P, i, n)).toBe(1000); }
    expect(max).toBeLessThanOrEqual(RITOCCO_MAX_CM); expect(cambiate).toBeGreaterThan(20000); expect(Math.abs(s / cambiate)).toBeLessThan(4);
  });
  it("attorno a un edificio la scarpa toglie il gradino", () => {
    const n = 60, H = new Int32Array(n * n); for (let i = 0; i < H.length; i++) H[i] = 1000 + (i % n) * 40;
    const im = { x0: 25, y0: 25, w: 8, h: 6 }, q = 1000 + 29 * 40, prima = Math.abs(H[27 * n + 33] - q);
    for (const [i, v] of scarpa(im, q, H, n, () => true)) H[i] = v;
    expect(prima).toBeGreaterThan(100); expect(Math.abs(H[27 * n + 33] - q)).toBeLessThanOrEqual(10);
  });
  it("campi e orti diventano terrazzi col passare dei giorni, e la partita ricaricata prosegue identica", () => {
    const w = new World(R.grid, ETA_REGIA, 753, R.acque), conta = () => { let n = 0; for (let i = 0; i < S * S; i++) if (w.height[i] !== R.grid.height[i]) n++; return n; };
    const c0 = conta(), ha0 = w.economia!.posti.reduce((t, p) => t + (p.tipo === "campo" ? p.ettari : 0), 0);
    while (w.tick < 2 * DAY + 30) w.step();
    console.log("celle terrazzate", conta() - c0);
    expect(conta()).toBeGreaterThan(c0 + 500);
    expect(w.economia!.posti.reduce((t, p) => t + (p.tipo === "campo" ? p.ettari : 0), 0)).toBeCloseTo(ha0, 1); // il campo non perde terra
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, ID))), R.grid, ETA_REGIA, ID, R.acque);
    for (let k = 0; k < 9 * DAY; k++) { w.step(); v.step(); }
    expect(v.stateHash()).toBe(w.stateHash());
  }, 120_000);
});

describe("partite di prima", () => {
  it("un salvataggio sul terreno vecchio si riapre solo su quello", () => {
    const w = new World(vecchia, ETA_REGIA, 3, acque); while (w.tick < 50) w.step();
    const s = JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v2")));
    expect(loadWorld(s, vecchia, ETA_REGIA, "palatino_base_v2", acque).stateHash()).toBe(w.stateHash());
    expect(() => loadWorld(s, R.grid, ETA_REGIA, ID, R.acque)).toThrow("terreno di base diverso");
  });
});
