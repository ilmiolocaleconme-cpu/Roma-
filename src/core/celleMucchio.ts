/**
 * Dipendenza esatta dei mucchi dal terreno, per celle.
 *
 * La quota del terreno in un punto è bilineare sulle celle della griglia (vedi superficie.ts):
 * dipende dalle celle d'angolo (floor/ceil) del punto. L'insieme delle celle che influenzano un
 * mucchio è l'unione di queste celle per ogni punto di appoggio. Una modifica del terreno che non
 * tocca nessuna di queste celle non cambia nessuna quota di appoggio del mucchio.
 */
export interface Rettangolo { x0: number; y0: number; x1: number; y1: number }

/** celle (indice = riga * dimensione + colonna) che influenzano la quota nei punti (x, z) di scena */
export function celleDi(punti: [number, number][], dimensione: number, cellaM: number, meta: number): Int32Array {
  const set = new Set<number>();
  for (const [x, z] of punti) {
    const gx = (x + meta) / cellaM, gy = (meta - z) / cellaM;
    for (const i of [Math.floor(gx), Math.ceil(gx)]) for (const j of [Math.floor(gy), Math.ceil(gy)]) {
      if (i >= 0 && j >= 0 && i < dimensione && j < dimensione) set.add(j * dimensione + i);
    }
  }
  return Int32Array.from([...set].sort((a, b) => a - b));
}

/** vero se una delle celle cade nel rettangolo modificato (coordinate di griglia, estremi inclusi) */
export function toccaRettangolo(celle: Int32Array, dimensione: number, r: Rettangolo): boolean {
  for (const c of celle) {
    const i = c % dimensione, j = (c - i) / dimensione;
    if (i >= r.x0 && i <= r.x1 && j >= r.y0 && j <= r.y1) return true;
  }
  return false;
}
