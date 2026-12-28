// PROVA VISIVA del villaggio su pendio (tappa 1). Solo questo ramo: non è una regola di gioco e non si salva.
// Qui c'è la forma del terreno, usata dal nucleo prima di creare il mondo e dalla grafica per i muri.
// u = metri verso monte (ovest), s = metri lungo il pendio (verso sud), dall'origine O in scena.
export const O = { x: 640, z: 10 };
export interface Gradone { q: number; s0: number; s1: number }
/** tre terrazzi: quota (m) e tratto lungo il pendio */
export const TERRAZZI: Gradone[] = [{ q: 19.9, s0: -36, s1: 27 }, { q: 22.0, s0: -31, s1: 23 }, { q: 24.4, s0: -25, s1: 19 }];
/** i quattro cigli: davanti al primo terrazzo, fra i terrazzi, e il taglio nella roccia dietro l'ultimo */
export const ciglio = (k: number, s: number): number =>
  [-5 + 1.3 * Math.sin(s / 14 + 0.5), 11.6 + 1.0 * Math.sin(s / 13), 21.6 + 1.1 * Math.sin(s / 11 + 1), 33 + 0.35 * Math.sin(s / 12 + 2)][k];
const sfuma = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const peso = (g: Gradone, s: number) => sfuma((s - g.s0 + 8) / 8) * sfuma((g.s1 + 8 - s) / 8);

/** quota nuova (m) di un nodo della griglia, da quella naturale. Il terreno sale solo dopo il ciglio: il muro sta sempre davanti alla salita. */
export function quotaPendio(u: number, s: number, nat: number): number {
  for (let k = 2; k >= 0; k--) if (u >= ciglio(k, s) + 2 && u < ciglio(k + 1, s) + 2) { const w = peso(TERRAZZI[k], s); return nat + (TERRAZZI[k].q - nat) * w; }
  return nat;
}
/** modella il terreno di partenza (cm), prima che il mondo nasca */
export function modellaPendio(g: { size: number; height: Int32Array; water: Uint16Array }): void {
  const S = g.size;
  for (let gy = 715; gy < 775; gy++) for (let gx = 1040; gx < 1080; gx++) {
    const i = gy * S + gx, u = O.x - (gx * 2 - 1500), s = 1500 - gy * 2 - O.z; if (g.water[i]) continue;
    g.height[i] = Math.round(quotaPendio(u, s, g.height[i] / 100) * 100);
  }
}
/** prato al posto della macchia, a mondo già nato: se lo si fa prima, il villaggio ci semina il grano */
export function pratoPendio(w: { size: number; veg: Uint8Array }): void {
  for (let gy = 700; gy < 790; gy++) for (let gx = 1042; gx < 1110; gx++) { const i = gy * w.size + gx; if (w.veg[i] >= 2) w.veg[i] = 1; }
}
