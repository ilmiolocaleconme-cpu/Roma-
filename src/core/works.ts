// Opere per l'acqua (fase 1): argini di terra, palizzate, muri in pietra grezza, paratoie.
// Sono costruzioni sulla griglia: alzano le celle e lo strato `opera` dice di che cosa sono fatte.
// L'acqua le rispetta perché scorre solo seguendo le quote; i canali le rispettano col controllo
// dell'ostacolo lungo ogni tratto (water.ts). Materiali dell'età regia: terra, legno, pietra grezza.
// Costi, manodopera e tempi di costruzione: non ancora (le opere compaiono subito).

export type TipoOpera = "argine" | "palizzata" | "muro" | "paratoia" | "diga" | "chiavica";

/** valori dello strato `opera` */
export const OPERA = { nessuna: 0, argine: 1, palizzata: 2, muro: 3, paratoiaChiusa: 4, paratoiaAperta: 5, diga: 6, chiavicaChiusa: 7, chiavicaAperta: 8,
  chiavicaMuroChiusa: 9, chiavicaMuroAperta: 10, chiavicaPaloChiusa: 11, chiavicaPaloAperta: 12,
  /** uscita della bocca sull'altro fianco del rialzo di terra (asciutta / con acqua) */ uscitaChiusa: 13, uscitaAperta: 14,
  /** canaletto rivestito ai piedi della bocca */ canaletto: 15 } as const;

/** codice della botola chiusa secondo l'opera che la ospita (aperta = chiusa + 1) */
export function codiceBotola(ospite: number): number {
  if (ospite === OPERA.muro) return OPERA.chiavicaMuroChiusa;
  if (ospite === OPERA.palizzata) return OPERA.chiavicaPaloChiusa;
  return OPERA.chiavicaChiusa; // terra: argine, diga o nessuna opera
}

/** una diga può alzarsi al massimo di tanto sopra il punto più basso della sua linea (cm) */
export const MAX_DIGA_CM = 1000;

export interface Paratoia {
  id: number;
  celle: number[]; // indici di cella
  orig: number[]; // quota originale di ogni cella (cm): aperta torna qui
  cima: number; // quota quando è chiusa (cm)
  aperta: boolean;
}

/** Celle di una linea spezzata, 8-connesse (Bresenham): una linea così ferma l'acqua che scorre in 4 direzioni. */
export function lineCells(pts: [number, number][], size: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (let k = 1; k < pts.length; k++) {
    let [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (x0 >= 0 && y0 >= 0 && x0 < size && y0 < size) {
        const i = y0 * size + x0;
        if (!seen.has(i)) { seen.add(i); out.push(i); }
      }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  return out;
}
