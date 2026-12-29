// La quota interrogata è quella che si vede: 112.500 punti contro i triangoli veri costruiti da src/render/terrain.ts.
import { readFileSync } from "node:fs";
import type { BufferGeometry } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { scavaRuscelli } from "../src/core/ruscelli";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), J = (n: string) => JSON.parse(leggi(n).toString());
const { grid } = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), J("palatino_acque.json"), J("palatino_ruscelli.json"));
const S = grid.size, HALF = S; // m: mezzo lato con celle da 2 m
const PUNTI = 500; // per blocco

type Disegno = { build(c: { cx: number; cy: number }, passo: number): BufferGeometry; heightAt(x: number, z: number): number; normalAt(x: number, z: number): [number, number, number] };
let T: Disegno, CHUNK = 0;

beforeAll(async () => {
  // il modulo del disegno guarda la misura dello schermo appena caricato: in Node si finge un computer
  const G = globalThis as unknown as Record<string, unknown>; G.screen ??= { width: 1920, height: 1080 }; if (!G.navigator) G.navigator = { userAgent: "node" };
  const M = await import("../src/render/terrain"); CHUNK = M.CHUNK;
  // solo la parte che costruisce la geometria: niente texture, luci o scheda grafica
  T = Object.assign(Object.create(M.TerrainRenderer.prototype), { s: { ...grid, opera: new Uint8Array(S * S) }, cellM: 2, half: HALF, indexCache: new Map(), geometryBytes: 0, nRiva: 0, dRiva: new Float32Array(1), oltre: null, setBounds() {} });
}, 60_000);

describe("quota interrogata e terreno disegnato", () => {
  it("coincidono entro 1 mm su tutta la mappa, normali comprese", () => {
    const nb = S / CHUNK; let seme = 77, punti = 0, scarto = 0, storta = 0; const caso = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
    for (let cy = 0; cy < nb; cy++) for (let cx = 0; cx < nb; cx++) {
      const geo = T.build({ cx, cy }, 1), P = geo.getAttribute("position"), I = geo.index!.array;
      for (let k = 0; k < PUNTI; k++) {
        // un punto su dieci cade nell'ultima fila di celle del blocco, dove due blocchi si toccano
        const X = k % 10 ? caso() * CHUNK : CHUNK - 1 + caso(), Y = caso() * CHUNK, i = Math.min(CHUNK - 1, Math.floor(X)), j = Math.min(CHUNK - 1, Math.floor(Y));
        const x = (cx * CHUNK + X) * 2 - HALF, z = HALF - (cy * CHUNK + Y) * 2; let y = NaN, n = [0, 0, 0];
        for (let t = 0; t < 2 && Number.isNaN(y); t++) { // i due triangoli della cella, letti dagli indici del disegno
          const [a, b2, c] = [0, 1, 2].map((q) => I[((j * CHUNK + i) * 2 + t) * 3 + q]).map((v) => [P.getX(v), P.getY(v), P.getZ(v)]);
          const D = (b2[2] - c[2]) * (a[0] - c[0]) + (c[0] - b2[0]) * (a[2] - c[2]), p = ((b2[2] - c[2]) * (x - c[0]) + (c[0] - b2[0]) * (z - c[2])) / D, q = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / D, r = 1 - p - q;
          if (Math.min(p, q, r) < -1e-9) continue;
          y = p * a[1] + q * b2[1] + r * c[1];
          const u = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
          const l = Math.hypot(...n); n = n.map((v) => v / l);
        }
        punti++; scarto = Math.max(scarto, Number.isNaN(y) ? Infinity : Math.abs(T.heightAt(x, z) - y));
        const m = T.normalAt(x, z); storta = Math.max(storta, Math.hypot(m[0] - n[0], m[1] - n[1], m[2] - n[2]));
      }
      geo.dispose();
    }
    expect(punti).toBe(112_500);
    expect(scarto).toBeLessThan(0.001);
    expect(storta).toBeLessThan(0.001);
  }, 120_000);
});
