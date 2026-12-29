// Quanto il terreno disegnato a ciascun passo LOD si discosta dalla quota fisica (quotaSuperficie, passo 2 m).
// Misura reale: build() di src/render/terrain.ts su tutta la mappa v4, campionando punti casuali nei triangoli.
// Il passo 1 è già coperto da superficie_geometria.test.ts (≤1 mm). Qui si misurano i passi 2, 4, 10, 20.
import { readFileSync, writeFileSync } from "node:fs";
import type { BufferGeometry } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { scavaRuscelli } from "../src/core/ruscelli";
import { quotaSuperficie } from "../src/core/superficie";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), J = (n: string) => JSON.parse(leggi(n).toString());
const { grid } = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200, { rumore: false }), J("palatino_acque.json"), J("palatino_ruscelli.json"));
const S = grid.size, HALF = S, PASSI = [2, 4, 10, 20], PUNTI = 300;

let T: { build(c: { cx: number; cy: number }, passo: number): BufferGeometry }, CHUNK = 0;
export type Scarto = { passo: number; punti: number; max: number; media: number; p50: number; p95: number; p99: number };
let risultati: Scarto[] = [];
const worst: { passo: number; celle: { cx: number; cy: number; max: number; x: number; z: number; q: number; y: number }[] }[] = [];

beforeAll(async () => {
  const G = globalThis as unknown as Record<string, unknown>; G.screen ??= { width: 1920, height: 1080 }; if (!G.navigator) G.navigator = { userAgent: "node" };
  const M = await import("../src/render/terrain"); CHUNK = M.CHUNK;
  T = Object.assign(Object.create(M.TerrainRenderer.prototype), { s: { ...grid, opera: new Uint8Array(S * S) }, cellM: 2, half: HALF, indexCache: new Map(), geometryBytes: 0, nRiva: 0, dRiva: new Float32Array(1), oltre: null, setBounds() {} });
}, 60_000);

describe("LOD: scarto del terreno disegnato dalla quota fisica", () => {
  it("misura lo scarto per ogni passo LOD su tutta la mappa", () => {
    const nb = S / CHUNK;
    for (const passo of PASSI) {
      const errori: number[] = []; const mappa: { cx: number; cy: number; max: number; x: number; z: number; q: number; y: number }[] = []; let seme = 77 + passo; const caso = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
      for (let cy = 0; cy < nb; cy++) for (let cx = 0; cx < nb; cx++) {
        const geo = T.build({ cx, cy }, passo), P = geo.getAttribute("position"), I = geo.index!.array, gc = CHUNK / passo;
        for (let k = 0; k < PUNTI; k++) {
          const X = caso() * CHUNK, Y = caso() * CHUNK;
          const i = Math.min(gc - 1, Math.floor(X / passo)), j = Math.min(gc - 1, Math.floor(Y / passo));
          const x = (cx * CHUNK + X) * 2 - HALF, z = HALF - (cy * CHUNK + Y) * 2;
          let y = NaN;
          for (let t = 0; t < 2 && Number.isNaN(y); t++) {
            const [a, bb, c] = [0, 1, 2].map((q) => I[((j * gc + i) * 2 + t) * 3 + q]).map((v) => [P.getX(v), P.getY(v), P.getZ(v)]);
            const D = (bb[2] - c[2]) * (a[0] - c[0]) + (c[0] - bb[0]) * (a[2] - c[2]);
            const p = ((bb[2] - c[2]) * (x - c[0]) + (c[0] - bb[0]) * (z - c[2])) / D;
            const q = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / D, r = 1 - p - q;
            if (Math.min(p, q, r) < -1e-9) continue;
            y = p * a[1] + q * bb[1] + r * c[1];
          }
          const q = quotaSuperficie(grid, (x + HALF) / 2, (HALF - z) / 2), e = Number.isNaN(y) ? Infinity : Math.abs(q - y) * 100;
          errori.push(e);
          if (!mappa[cy * nb + cx] || e > mappa[cy * nb + cx].max) mappa[cy * nb + cx] = { cx, cy, max: e, x, z, q, y };
        }
        geo.dispose();
      }
      errori.sort((a, b) => a - b);
      const pct = (p: number) => errori[Math.min(errori.length - 1, Math.floor(p * errori.length))];
      const s: Scarto = { passo, punti: errori.length, max: errori[errori.length - 1], media: errori.reduce((a, b) => a + b, 0) / errori.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99) };
      risultati.push(s);
      worst.push({ passo, celle: mappa.filter(Boolean) });
    }
    console.log("SCARTI_LOD " + JSON.stringify(risultati.map((r) => ({ ...r, max: +r.max.toFixed(2), media: +r.media.toFixed(3), p50: +r.p50.toFixed(3), p95: +r.p95.toFixed(2), p99: +r.p99.toFixed(2) }))));
    if (process.env.LOD_DUMP) writeFileSync(process.env.LOD_DUMP, JSON.stringify({ risultati, worst }));
    expect(risultati.length).toBe(PASSI.length);
    expect(risultati.every((r) => r.punti === nb * nb * PUNTI)).toBe(true);
    // BASELINE DI REGRESSIONE (cm): valori osservati oggi con il build reale. Non sono tolleranze fisiche:
    // se cambiano, qualcuno ha cambiato il disegno o la griglia, e va guardato prima di accettare la differenza.
    const base: Record<number, number> = { 2: 167.2, 4: 262.9, 10: 743.8, 20: 1668.3 };
    for (const r of risultati) expect(r.max).toBeLessThanOrEqual(base[r.passo] + 0.05);
  }, 600_000);
});
