// Ritrova la quota disegnata in un punto (x, z) cercando il triangolo per POSIZIONE, non per indice.
// Funziona con qualunque triangolazione: regolare, a LOD o adattiva. Serve ai test di geometria grafica.
import type { BufferGeometry } from "three";

export type Vertice = [number, number, number];
export interface Lettura { y: number; normale: [number, number, number]; corners: [Vertice, Vertice, Vertice] }

/** Indice spaziale dei triangoli di una geometria, a celle quadrate di lato `cella` (m). */
export function indiceTriangoli(geo: BufferGeometry, cella = 2) {
  const P = geo.getAttribute("position"), I = geo.index!.array;
  const buckets = new Map<string, number[]>();
  const nT = I.length / 3;
  const v = (k: number): Vertice => [P.getX(k), P.getY(k), P.getZ(k)];
  const key = (a: number, b: number) => a + "," + b;
  for (let t = 0; t < nT; t++) {
    const i0 = I[t * 3], i1 = I[t * 3 + 1], i2 = I[t * 3 + 2];
    const xs = [P.getX(i0), P.getX(i1), P.getX(i2)], zs = [P.getZ(i0), P.getZ(i1), P.getZ(i2)];
    const x0 = Math.floor(Math.min(...xs) / cella), x1 = Math.floor(Math.max(...xs) / cella);
    const z0 = Math.floor(Math.min(...zs) / cella), z1 = Math.floor(Math.max(...zs) / cella);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) {
      const k = key(a, b); let l = buckets.get(k); if (!l) buckets.set(k, (l = [])); l.push(t);
    }
  }
  return {
    n: nT,
    /** lettura nel punto (x, z), o null se il punto non è coperto da nessun triangolo */
    leggi(x: number, z: number): Lettura | null {
      const l = buckets.get(key(Math.floor(x / cella), Math.floor(z / cella)));
      if (!l) return null;
      for (const t of l) {
        const i0 = I[t * 3], i1 = I[t * 3 + 1], i2 = I[t * 3 + 2];
        const a = v(i0), b = v(i1), c = v(i2);
        const D = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(D) < 1e-18) continue;
        const p = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / D;
        const q = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / D, r = 1 - p - q;
        if (Math.min(p, q, r) < -1e-9) continue;
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n: [number, number, number] = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const L = Math.hypot(...n); n = [n[0] / L, n[1] / L, n[2] / L];
        return { y: p * a[1] + q * b[1] + r * c[1], normale: n, corners: [a, b, c] };
      }
      return null;
    },
  };
}

/** Insieme ordinato delle posizioni (x, z) di tre vertici: confronto indipendente dall'ordine e dagli indici. */
export function posizioniXZ(corners: Vertice[]): string[] {
  return corners.map((c) => `${c[0].toFixed(6)},${c[2].toFixed(6)}`).sort();
}
