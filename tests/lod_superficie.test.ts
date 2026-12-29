// Quanto il terreno disegnato a ciascun passo LOD si discosta dalla quota fisica (quotaSuperficie, passo 2 m).
// Misura reale: build() di src/render/terrain.ts su tutta la mappa v4. I triangoli si cercano per POSIZIONE
// (tests/helpers/triangoliPosizione.ts): la misura resta valida con una triangolazione adattiva futura.
import { readFileSync } from "node:fs";
import type { BufferGeometry } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { scavaRuscelli } from "../src/core/ruscelli";
import { quotaSuperficie } from "../src/core/superficie";
import { indiceTriangoli } from "./helpers/triangoliPosizione";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), J = (n: string) => JSON.parse(leggi(n).toString());
const { grid } = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200, { rumore: false }), J("palatino_acque.json"), J("palatino_ruscelli.json"));
const BASE_PASSO1 = 0; // cm: al passo 1 il disegno coincide con la quota fisica nei campioni (misurato, max = 0)
const S = grid.size, HALF = S, PASSI = [1, 2, 4, 10, 20], PUNTI = 300;

let T: { build(c: { cx: number; cy: number }, passo: number): BufferGeometry }, CHUNK = 0;
export type Scarto = { passo: number; punti: number; max: number; media: number; p50: number; p95: number; p99: number; triangoliPerChunk: number; msPerChunk: number };
const risultati: Scarto[] = [];

beforeAll(async () => {
  const G = globalThis as unknown as Record<string, unknown>; G.screen ??= { width: 1920, height: 1080 }; if (!G.navigator) G.navigator = { userAgent: "node" };
  const M = await import("../src/render/terrain"); CHUNK = M.CHUNK;
  T = Object.assign(Object.create(M.TerrainRenderer.prototype), { s: { ...grid, opera: new Uint8Array(S * S) }, cellM: 2, half: HALF, indexCache: new Map(), geometryBytes: 0, nRiva: 0, dRiva: new Float32Array(1), oltre: null, setBounds() {} });
}, 60_000);

describe("LOD: scarto del terreno disegnato dalla quota fisica", () => {
  it("misura lo scarto per ogni passo LOD su tutta la mappa", () => {
    const nb = S / CHUNK;
    for (const passo of PASSI) {
      const errori: number[] = []; let seme = 77 + passo; const caso = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
      let triangoli = 0, ms = 0, chunk = 0;
      for (let cy = 0; cy < nb; cy++) for (let cx = 0; cx < nb; cx++) {
        const t0 = performance.now();
        const geo = T.build({ cx, cy }, passo);
        ms += performance.now() - t0; chunk++;
        triangoli += geo.index!.count / 3;
        const ind = indiceTriangoli(geo, 2);
        for (let k = 0; k < PUNTI; k++) {
          const X = caso() * CHUNK, Y = caso() * CHUNK;
          const x = (cx * CHUNK + X) * 2 - HALF, z = HALF - (cy * CHUNK + Y) * 2;
          const L = ind.leggi(x, z);
          const q = quotaSuperficie(grid, (x + HALF) / 2, (HALF - z) / 2);
          errori.push(L === null ? Infinity : Math.abs(q - L.y) * 100);
        }
        geo.dispose();
      }
      errori.sort((a, b) => a - b);
      const pct = (p: number) => errori[Math.min(errori.length - 1, Math.floor(p * errori.length))];
      risultati.push({ passo, punti: errori.length, max: errori[errori.length - 1], media: errori.reduce((a, b) => a + b, 0) / errori.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), triangoliPerChunk: triangoli / chunk, msPerChunk: ms / chunk });
    }
    console.log("SCARTI_LOD " + JSON.stringify(risultati.map((r) => ({ passo: r.passo, punti: r.punti, max: +r.max.toFixed(2), media: +r.media.toFixed(3), p50: +r.p50.toFixed(3), p95: +r.p95.toFixed(2), p99: +r.p99.toFixed(2), triangoliPerChunk: Math.round(r.triangoliPerChunk), msPerChunk: +r.msPerChunk.toFixed(2) }))));
    expect(risultati.length).toBe(PASSI.length);
    expect(risultati.every((r) => r.punti === (S / CHUNK) ** 2 * PUNTI)).toBe(true);
    // BASELINE DI REGRESSIONE (cm): valori osservati con il build reale prima della fase 1. Non sono tolleranze fisiche.
    const base: Record<number, number> = { 1: BASE_PASSO1, 2: 167.2, 4: 262.9, 10: 743.8, 20: 1668.3 };
    for (const r of risultati) expect(r.max).toBeLessThanOrEqual(base[r.passo] + 0.05);
  }, 600_000);
});
