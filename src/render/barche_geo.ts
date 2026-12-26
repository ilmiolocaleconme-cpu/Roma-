// Forme delle imbarcazioni per passare il fiume (utente 2026-12-25), dalla piroga alla chiatta commerciale.
// +z è la prua, y = 0 il pelo dell'acqua. Una geometria sola per tipo, con le coordinate del legno (texture di works.ts).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** altezza del piano su cui si sta, sopra l'acqua (m) */
export const PIANI: Record<string, number> = { piroga: 0.12, zattera: 0.4, barca: 0.22, chiatta: 0.55, commerciale: 0.5 };

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); return g.toNonIndexed(); };
const tronco = (r: number, l: number, x: number, y: number, z: number, traverso = false) => { const g = new THREE.CylinderGeometry(r, r * 1.06, l, 8); if (traverso) g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2); g.translate(x, y, z); return g.toNonIndexed(); };
const ritto = (r: number, h: number, x: number, y: number, z: number) => { const g = new THREE.CylinderGeometry(r, r * 1.08, h, 7); g.translate(x, y, z); return g.toNonIndexed(); };

/** Scafo cavo: sezioni lungo z cucite fra loro. tondo = tronco scavato; piatto = fondo largo e sponde quasi dritte. */
function scafo(L: number, W: number, sotto: number, sponda: number, spesso: number, tondo: boolean): THREE.BufferGeometry {
  const N = 18, M = tondo ? 9 : 5, p: number[] = [], uv: number[] = [];
  const sezione = (t: number, dentro: number): [number, number, number][] => { // da un bordo all'altro passando dal fondo
    const a = Math.abs(t), punta = tondo ? Math.sqrt(Math.max(0, 1 - a ** 3.2)) : 1 - 0.38 * Math.max(0, (a - 0.72) / 0.28) ** 1.6, sale = tondo ? 0.22 * a ** 4 : 0;
    const w = Math.max(0.02, (W / 2) * punta - dentro), alto = sponda + sale + (tondo ? 0 : 0.18 * Math.max(0, (a - 0.72) / 0.28)), fondo = -sotto + dentro + (tondo ? (sotto + sponda * 0.5) * a ** 6 : (sotto + 0.1) * Math.max(0, (a - 0.72) / 0.28) ** 1.4), z = t * (L / 2 - dentro);
    return Array.from({ length: M }, (_, i) => {
      if (tondo) { const g = Math.PI * (i / (M - 1)); return [-Math.cos(g) * w, alto - Math.sin(g) ** 0.7 * (alto - fondo), z]; }
      return ([[-w, alto, z], [-w * 0.94, fondo, z], [0, fondo, z], [w * 0.94, fondo, z], [w, alto, z]] as [number, number, number][])[i];
    });
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { for (const q of [a, b, c, a, c, d]) { p.push(q[0], q[1], q[2]); uv.push(q[0] * 0.6 + q[1] * 0.6, q[2] * 0.25); } };
  const F = Array.from({ length: N + 1 }, (_, k) => sezione((k / N) * 2 - 1, 0)), D = Array.from({ length: N + 1 }, (_, k) => sezione((k / N) * 2 - 1, spesso));
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < M - 1; i++) { quad(F[k][i], F[k][i + 1], F[k + 1][i + 1], F[k + 1][i]); quad(D[k][i], D[k + 1][i], D[k + 1][i + 1], D[k][i + 1]); }
    quad(F[k][0], F[k + 1][0], D[k + 1][0], D[k][0]); quad(F[k][M - 1], D[k][M - 1], D[k + 1][M - 1], F[k + 1][M - 1]);
  }
  for (const [k, giro] of [[0, false], [N, true]] as const) for (let i = 0; i < M - 1; i++) { // prua e poppa
    const q = [F[k][i], D[k][i], D[k][i + 1], F[k][i + 1]]; if (giro) q.reverse(); quad(q[0], q[1], q[2], q[3]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

const FORME: Record<string, (L: number, W: number, y: number) => THREE.BufferGeometry[]> = {
  piroga: (L, W, y) => [scafo(L, W, 0.22, 0.42, 0.09, true), box(W * 0.42, 0.04, L * 0.66, 0, y - 0.02, 0), ...[-0.22, 0.2].map((z) => box(W * 0.86, 0.05, 0.22, 0, 0.34, z * L))],
  zattera: (L, W, y) => [
    ...Array.from({ length: 9 }, (_, i) => tronco(0.17 + (i % 3) * 0.015, L - 0.3 - ((i * 7) % 5) * 0.16, (i / 8 - 0.5) * (W - 0.36), 0.08, (((i * 5) % 4) - 1.5) * 0.09)),
    ...Array.from({ length: Math.round(L / 0.42) }, (_, i) => tronco(0.07, W - 0.1 - (i % 3) * 0.12, ((i % 2) - 0.5) * 0.08, y - 0.08, (i - Math.round(L / 0.42) / 2 + 0.5) * 0.4, true))],
  barca: (L, W, y) => [scafo(L, W, 0.25, 0.55, 0.07, false), ...Array.from({ length: 12 }, (_, i) => box(W * 0.84, 0.05, (L * 0.74) / 12 - 0.03, 0, y - 0.025, ((i + 0.5) / 12 - 0.5) * L * 0.74)), ...[-0.4, 0.4].map((z) => box(W * 0.8, 0.07, 0.5, 0, 0.5, z * L))],
  chiatta: (L, W, y) => [
    ...Array.from({ length: 6 }, (_, i) => tronco(0.28, L - 0.4, (i / 5 - 0.5) * (W - 0.6), 0.12, 0)),                               // tronchi che galleggiano
    ...Array.from({ length: 22 }, (_, i) => box(W, 0.09, L / 22 - 0.03, 0, y - 0.05, ((i + 0.5) / 22 - 0.5) * L)),                   // tavole
    ...[-1, 1].flatMap((s) => [...[-0.42, 0, 0.42].map((z) => ritto(0.06, 1, s * (W / 2 - 0.1), y + 0.45, z * L)), tronco(0.045, L * 0.86, s * (W / 2 - 0.1), y + 0.9, 0)]),
    ...[-1, 1].map((z) => box(W * 0.8, 0.07, 1.6, 0, y - 0.12, z * (L / 2 + 0.6)))],                                                 // pedane per salire
  commerciale: (L, W, y) => [
    scafo(L, W, 0.4, 0.95, 0.1, false), ...Array.from({ length: 24 }, (_, i) => box(W * 0.88, 0.07, (L * 0.8) / 24 - 0.03, 0, y - 0.035, ((i + 0.5) / 24 - 0.5) * L * 0.8)),
    ...[-1, 1].flatMap((s) => [-0.3, -0.1, 0.1, 0.3].map((z) => ritto(0.07, 1.05, s * (W / 2 + 0.02), 0.5, z * L))),                   // costole fuori dalle sponde
    ...[-1, 1].map((z) => box(W * 0.6, 0.08, 1.9, 0, 0.72, z * (L / 2 + 0.35)))],
};
const fatte = new Map<string, THREE.BufferGeometry>();
/** forma pronta di una barca (condivisa: non va eliminata) */
export function barcaGeo(tipo: string, m: { lunga: number; larga: number }): THREE.BufferGeometry {
  let g = fatte.get(`${tipo}:${m.lunga}:${m.larga}`);
  if (!g) { const p = (FORME[tipo] ?? FORME.chiatta)(m.lunga, m.larga, PIANI[tipo] ?? 0.55); g = mergeGeometries(p.map((q) => { for (const k of Object.keys(q.attributes)) if (!["position", "normal", "uv"].includes(k)) q.deleteAttribute(k); return q; }))!; p.forEach((q) => q.dispose()); fatte.set(`${tipo}:${m.lunga}:${m.larga}`, g); }
  return g;
}
