// Aree dei posti di lavoro sulla mappa: quali celle vanno bene e quanto sono lontane dal villaggio.
// Funzioni pure, usate dal nucleo (World) e dall'anteprima dell'interfaccia: così i due contano allo stesso modo.
import type { TrasportoDati } from "./economy";

/** acqua oltre la quale una cella non si coltiva (mm) */
export const ACQUA_MAX_CAMPO_MM = 20;
/** terreno scavato più di così sotto la quota di partenza non si coltiva (fossati, buche) (cm) */
export const SCAVO_MAX_CAMPO_CM = 30;
/** lato massimo della zona di un posto di lavoro (celle) */
export const MAX_LATO_AREA = 750;
/** zona più piccola accettata (celle da 2 m: 25 celle = 100 m²) */
export const MIN_CELLE_ZONA = 25;
const VEG_MACCHIA = 2, VEG_BOSCO = 3, VEG_CANNETO = 4;

/** Campo: terra asciutta, senza opere, senza bosco, macchia o canneto. Bosco: alberi o macchia, senza opere. */
export function cellaAdatta(tipo: "campo" | "bosco", opera: number, veg: number, acquaMm: number): boolean {
  if (opera !== 0) return false;
  if (tipo === "bosco") return veg === VEG_BOSCO || veg === VEG_MACCHIA;
  return acquaMm < ACQUA_MAX_CAMPO_MM && veg !== VEG_BOSCO && veg !== VEG_MACCHIA && veg !== VEG_CANNETO;
}

/** ettari adatti fra le celle della zona; con le quote (attuale e di partenza) esclude anche fossati e buche scavate */
export function ettariCelle(tipo: "campo" | "bosco", celle: ArrayLike<number>, cellCm: number,
  opera: ArrayLike<number>, veg: ArrayLike<number>, water: ArrayLike<number>, quote?: { ora: ArrayLike<number>; base: ArrayLike<number> }): number {
  let n = 0;
  for (let k = 0; k < celle.length; k++) {
    const i = celle[k];
    if (!cellaAdatta(tipo, opera[i], veg[i], water[i])) continue;
    if (tipo === "campo" && quote && quote.base[i] - quote.ora[i] > SCAVO_MAX_CAMPO_CM) continue;
    n++;
  }
  return (n * (cellCm / 100) ** 2) / 10000;
}

/** metri di cammino dal villaggio al baricentro delle celle (linea d'aria × fattore di percorso, niente strade per ora) */
export function distanzaCelle(celle: ArrayLike<number>, size: number, cellCm: number, T: TrasportoDati | undefined): number {
  if (!T || celle.length === 0) return 0;
  const m = cellCm / 100, half = (size * m) / 2;
  const vx = (T.villaggioM[0] + half) / m, vy = (half - T.villaggioM[1]) / m;
  let sx = 0, sy = 0;
  for (let k = 0; k < celle.length; k++) { sx += celle[k] % size; sy += Math.floor(celle[k] / size); }
  return Math.round(Math.hypot(sx / celle.length - vx, sy / celle.length - vy) * m * T.fattorePercorso);
}
