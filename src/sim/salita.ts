// Salire e scendere dalla scala di casa (src/core/scale.ts): il tratto fuori dalla navmesh. Funzioni pure, senza Recast.
// Strada = terne x, y, z in metri di scena, dal piede fin dentro la porta.

/** numero fisso da due interi */
export function mescola(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return h >>> 0;
}

/** passo sui gradini (m/s) */
export const PASSO_SCALA = 0.7;
const tratto = (v: number[], i: number) => Math.hypot(v[i + 3] - v[i], v[i + 4] - v[i + 1], v[i + 5] - v[i + 2]);
export const lunga = (v: number[]) => { let l = 0; for (let i = 0; i + 5 < v.length; i += 3) l += tratto(v, i); return l; };
export const vicinoA = (q: { x: number; z: number }, v: number[]) => Math.hypot(q.x - v[0], q.z - v[2]) < 3;
/** dove si ferma chi rientra: due su tre in casa, gli altri sul pianerottolo a prendere il fresco */
export const fermata = (id: number, v: number[]) => lunga(v) - (mescola(id, 21) % 3 ? 0 : 1.7);
/** punto sulla scala a `m` metri dal piede; sul pianerottolo ognuno sta un po' di lato */
export function sullaScala(v: number[], m: number, id: number): { x: number; y: number; z: number; dir: number } {
  let i = 0, r = m; while (i + 8 < v.length && r > tratto(v, i)) { r -= tratto(v, i); i += 3; }
  const t = Math.min(1, r / Math.max(0.01, tratto(v, i))), dx = v[i + 3] - v[i], dz = v[i + 5] - v[i + 2], l = Math.hypot(dx, dz) || 1, k = ((mescola(id, 22) % 100) / 100 - 0.5) * (i ? 0.7 : 0.4) * Math.min(1, m);
  return { x: v[i] + dx * t - (dz / l) * k, y: v[i + 1] + (v[i + 4] - v[i + 1]) * t, z: v[i + 2] + dz * t + (dx / l) * k, dir: Math.atan2(dx, dz) };
}
