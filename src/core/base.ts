// Terreno di base: lettura del file fisso e passaggio alla griglia fine a 2 m.
// Solo aritmetica intera: il risultato è identico su ogni dispositivo.

export const SOIL = ["tufo", "argilla", "alluvionale", "fango", "sabbia"] as const;
export const VEG = ["nessuna", "prato", "macchia", "bosco", "canneto"] as const;

export interface BaseFile {
  version: number;
  n: number; // campioni per lato
  cellCm: number; // lato cella in cm
  height: Int16Array; // cm
  water: Uint16Array; // profondità acqua, cm
  soil: Uint8Array;
  veg: Uint8Array;
}

export function parseBase(buf: ArrayBuffer): BaseFile {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== "RMTB") throw new Error("File di terreno non valido");
  const version = dv.getUint32(4, true);
  if (version !== 1) throw new Error(`Versione del terreno non supportata: ${version}`);
  const n = dv.getUint32(8, true);
  const n2 = dv.getUint32(12, true);
  if (n !== n2) throw new Error("Il terreno di base deve essere quadrato");
  const cellCm = dv.getUint32(16, true);
  const cells = n * n;
  let off = 20;
  const height = new Int16Array(cells);
  for (let i = 0; i < cells; i++, off += 2) height[i] = dv.getInt16(off, true);
  const water = new Uint16Array(cells);
  for (let i = 0; i < cells; i++, off += 2) water[i] = dv.getUint16(off, true);
  const soil = new Uint8Array(buf.slice(off, off + cells));
  off += cells;
  const veg = new Uint8Array(buf.slice(off, off + cells));
  return { version, n, cellCm, height, water, soil, veg };
}

export interface Grid {
  size: number; // celle per lato
  cellCm: number;
  height: Int32Array; // quota in cm
  water: Uint16Array; // profondità acqua in millimetri (il file di base la tiene in cm)
  soil: Uint8Array;
  veg: Uint8Array;
}

/** Hash intero di una coordinata, per il micro-rilievo. */
function hash2(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Porta la griglia di base (es. 10 m) a quella fine (es. 2 m) con interpolazione
 * bilineare intera, più un micro-rilievo deterministico di ±12 cm sulle celle asciutte.
 */
/**
 * Espansione della base alla cella fine. `rumore` (predefinito true, come palatino_base_v2 e v3) aggiunge
 * a ogni cella asciutta ±12 cm pseudo-casuali: sono quote inventate, non dati del territorio.
 * palatino_base_v4 usa `rumore: false`: la geometria è la sola interpolazione della sorgente.
 */
export function expandBase(base: BaseFile, fineCellCm: number, opzioni: { rumore?: boolean } = {}): Grid {
  const rumore = opzioni.rumore !== false;
  const ratio = base.cellCm / fineCellCm;
  if (!Number.isInteger(ratio)) throw new Error("La cella di base deve essere multipla di quella fine");
  const n = base.n;
  const size = n * ratio;
  const cells = size * size;
  const height = new Int32Array(cells);
  const water = new Uint16Array(cells);
  const soil = new Uint8Array(cells);
  const veg = new Uint8Array(cells);
  // centro della cella fine j in unità di base*2*ratio: (2j+1) ; centro base i: (2i+1)*ratio
  const den = 2 * ratio;
  for (let y = 0; y < size; y++) {
    let ny = 2 * y + 1 - ratio; // posizione relativa al centro della prima cella di base
    if (ny < 0) ny = 0;
    let y0 = Math.floor(ny / den);
    let fy = ny - y0 * den;
    if (y0 >= n - 1) { y0 = n - 2; fy = den; }
    for (let x = 0; x < size; x++) {
      let nx = 2 * x + 1 - ratio;
      if (nx < 0) nx = 0;
      let x0 = Math.floor(nx / den);
      let fx = nx - x0 * den;
      if (x0 >= n - 1) { x0 = n - 2; fx = den; }
      const a = y0 * n + x0, b = a + 1, c = a + n, d = c + 1;
      const wa = (den - fx) * (den - fy), wb = fx * (den - fy), wc = (den - fx) * fy, wd = fx * fy;
      const tot = den * den;
      const h = Math.floor((base.height[a] * wa + base.height[b] * wb + base.height[c] * wc + base.height[d] * wd + (tot >> 1)) / tot);
      const w = Math.floor((base.water[a] * wa + base.water[b] * wb + base.water[c] * wc + base.water[d] * wd + (tot >> 1)) / tot);
      const i = y * size + x;
      const near = (fy * 2 < den ? y0 : y0 + 1) * n + (fx * 2 < den ? x0 : x0 + 1);
      const wet = w >= 5;
      height[i] = wet || !rumore ? h : h + ((hash2(x, y) % 25) - 12);
      water[i] = wet ? Math.min(65535, w * 10) : 0;
      soil[i] = base.soil[near];
      veg[i] = base.veg[near];
    }
  }
  return { size, cellCm: fineCellCm, height, water, soil, veg };
}
