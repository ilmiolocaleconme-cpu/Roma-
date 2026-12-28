// PROVA VISIVA del villaggio su pendio (tappa 1, seconda versione). Solo questo ramo: non è una regola di gioco e non si salva.
/** origine in scena: u = metri verso monte (ovest), s = metri lungo il pendio (verso sud) */
export const O = { x: 640, z: 10 };
/** prato al posto della macchia, a mondo già nato: se lo si fa prima, il villaggio ci semina il grano */
export function pratoPendio(w: { size: number; veg: Uint8Array }): void {
  for (let gy = 698; gy < 790; gy++) for (let gx = 1042; gx < 1110; gx++) { const i = gy * w.size + gx; if (w.veg[i] >= 2) w.veg[i] = 1; }
}
