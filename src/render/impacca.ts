// Posizione e normale di un vertice animato in 8 byte. Lo shader che le rilegge è in animali.ts (vatPos, vatNor).
/** la texture delle animazioni è il pezzo più pesante del gioco in memoria: un solo gruppo di 4 interi per vertice e fotogramma
 *  (x, y, z fra -PORTATA e +PORTATA metri, passi di 0,12 mm; nel quarto la normale, 8+8 bit). Dopo il caricamento nella scheda grafica la copia si butta. */
export const PORTATA = 4;
const ottetto = (v: number) => Math.round((v * 0.5 + 0.5) * 255);
export function impacca(d: Uint16Array, o: number, x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  const q = (v: number) => Math.max(0, Math.min(65535, Math.round((v / PORTATA * 0.5 + 0.5) * 65535)));
  d[o] = q(x); d[o + 1] = q(y); d[o + 2] = q(z);
  // normale "a ottaedro": due numeri al posto di tre
  const l = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1; let u = nx / l, v = ny / l;
  if (nz < 0) { const a = u; u = (1 - Math.abs(v)) * (a >= 0 ? 1 : -1); v = (1 - Math.abs(a)) * (v >= 0 ? 1 : -1); }
  d[o + 3] = ottetto(u) * 256 + ottetto(v);
}
