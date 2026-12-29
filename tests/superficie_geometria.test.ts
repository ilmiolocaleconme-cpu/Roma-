// La quota interrogata è quella che si vede: 112.500 punti contro i triangoli veri costruiti da src/render/terrain.ts.
// I triangoli si cercano per POSIZIONE (tests/helpers/triangoliPosizione.ts), non per indice: così la verifica vale
// anche per una triangolazione adattiva futura. La diagonale fisica (1,0)–(0,1) è verificata a parte, con gli stessi punti.
import { readFileSync } from "node:fs";
import type { BufferGeometry } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { scavaRuscelli } from "../src/core/ruscelli";
import { indiceTriangoli, posizioniXZ } from "./helpers/triangoliPosizione";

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
      const geo = T.build({ cx, cy }, 1), ind = indiceTriangoli(geo, 2);
      for (let k = 0; k < PUNTI; k++) {
        // un punto su dieci cade nell'ultima fila di celle del blocco, dove due blocchi si toccano
        const X = k % 10 ? caso() * CHUNK : CHUNK - 1 + caso(), Y = caso() * CHUNK;
        const x = (cx * CHUNK + X) * 2 - HALF, z = HALF - (cy * CHUNK + Y) * 2;
        const L = ind.leggi(x, z);
        punti++;
        scarto = Math.max(scarto, L === null ? Infinity : Math.abs(T.heightAt(x, z) - L.y));
        const m = T.normalAt(x, z); storta = Math.max(storta, L === null ? Infinity : Math.hypot(m[0] - L.normale[0], m[1] - L.normale[1], m[2] - L.normale[2]));
      }
      geo.dispose();
    }
    expect(punti).toBe(112_500);
    expect(scarto).toBeLessThan(0.001);
    expect(storta).toBeLessThan(0.001);
  }, 120_000);

  it("la diagonale è quella fisica: stessi triangoli di quotaSuperficie, letti per posizione", () => {
    // quotaSuperficie usa due triangoli per cella: (i,j),(i+1,j),(i,j+1) se u+v<=1, altrimenti (i+1,j),(i+1,j+1),(i,j+1)
    const geo = T.build({ cx: 3, cy: 4 }, 1), ind = indiceTriangoli(geo, 2);
    let seme = 5, controllati = 0, sbagliati = 0; const caso = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 4000; k++) {
      const X = caso() * (CHUNK - 1), Y = caso() * (CHUNK - 1);
      const gx = 3 * CHUNK + X, gy = 4 * CHUNK + Y;                      // coordinate di cella, fini
      const x = gx * 2 - HALF, z = HALF - gy * 2;
      const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j;
      const sopra = u + v > 1;
      const atteso = sopra
        ? [[i + 1, j], [i + 1, j + 1], [i, j + 1]]
        : [[i, j], [i + 1, j], [i, j + 1]];
      const attesoXZ = atteso.map(([p, q]) => [p * 2 - HALF, HALF - q * 2, 0] as [number, number, number]);
      const L = ind.leggi(x, z);
      if (!L) continue;
      controllati++;
      const ok = posizioniXZ(L.corners).join("|") === posizioniXZ(attesoXZ.map((c) => [c[0], 0, c[1]] as [number, number, number])).join("|");
      if (!ok) sbagliati++;
    }
    geo.dispose();
    expect(controllati).toBeGreaterThan(3500);
    expect(sbagliati).toBe(0);
  }, 120_000);
});
