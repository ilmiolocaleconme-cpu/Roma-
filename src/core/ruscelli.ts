// Ruscelli: il letto scavato nel terreno di partenza e la loro sorgente (richiesta utente 2026-12-26).
// Il letto scende a pozze e soglie, come un fosso di collina vero: ogni pozza tiene un velo d'acqua, la sorgente la fa traboccare
// nella successiva fino al Tevere. Così l'acqua si vede sempre scorrere e il calcolo resta quello di water.ts, senza regole in più.
// Solo numeri interi: stesso terreno su ogni dispositivo. Profondità sotto i 30 cm: a piedi si guada.
import type { Grid } from "./base";
import type { AcqueData, Sorgente } from "./water";
import { lineCells } from "./works";

export interface RuscelliDati { portataMese: number[]; ruscelli: { nome: string; mmPerPasso: number; punti: [number, number][] }[] }

/** acqua di una pozza piena, scavo minimo sotto il prato e dislivello massimo fra due pozze (cm) */
const POZZA_CM = 16, LETTO_CM = 55, SALTO_CM = 35;
/** pozza più lunga (celle) e quota a cui il letto entra nel fiume (cm) */
const POZZA_MAX = 14, FOCE_CM = 660;
/** quanto sale la sponda per ogni cella di distanza (cm) e fin dove si guarda (celle) */
const SPONDA_CM = 120, SPONDA_CELLE = 9;
/** una polla ogni tante celle: il ruscello raccoglie acqua lungo tutto il letto, non solo in cima */
const POLLA_CELLE = 28;
const FIUME_MM = 1500;

/** Scava i letti in una copia della griglia e aggiunge le sorgenti. */
export function scavaRuscelli(g: Grid, acque: AcqueData, D: RuscelliDati): { grid: Grid; acque: AcqueData } {
  const S = g.size, H = g.height.slice(), W = g.water.slice(), So = g.soil.slice(), V = g.veg.slice(), B = g.height, sorgenti: Sorgente[] = [...acque.sorgenti], letti = new Map<number, number>();
  for (const r of D.ruscelli) {
    const via: number[] = []; let foce = FOCE_CM;
    for (const i of lineCells(r.punti, S)) { if (g.water[i] >= FIUME_MM) break; if (letti.has(i)) { foce = letti.get(i)! + POZZA_CM; break; } via.push(i); } // al Tevere, o dentro un ruscello già scavato
    if (via.length < 10) continue;
    // fondo: scende sempre, almeno 1 cm per cella, mai sotto la foce
    const fondo = new Int32Array(via.length); let q = B[via[0]] - LETTO_CM;
    for (let k = 0; k < via.length; k++) { q = Math.max(foce, Math.min(q - 1, B[via[k]] - LETTO_CM)); fondo[k] = q; }
    // pozze: il fondo è piano fino alla soglia, poi salta alla successiva
    const letto = new Int32Array(via.length), soglia = new Uint8Array(via.length);
    for (let a = 0; a < via.length;) {
      let b = a + 1; while (b < via.length && b - a < POZZA_MAX && (fondo[a] - fondo[b] < SALTO_CM || b - a < 3)) b++;
      for (let k = a; k < b; k++) letto[k] = fondo[b - 1];
      if (b < via.length) soglia[b - 1] = 1;
      a = b;
    }
    // sponde: ogni cella prende la quota più bassa che le chiede il letto vicino, e a parità la pozza più vicina
    const fatto = new Map<number, [number, number]>();
    for (let k = 0; k < via.length; k++) {
      const x0 = via[k] % S, y0 = Math.floor(via[k] / S), meta = k * 3 < via.length ? 3 : 5; // mezza larghezza in mezze celle
      for (let y = Math.max(0, y0 - SPONDA_CELLE); y <= Math.min(S - 1, y0 + SPONDA_CELLE); y++) for (let x = Math.max(0, x0 - SPONDA_CELLE); x <= Math.min(S - 1, x0 + SPONDA_CELLE); x++) {
        const i = y * S + x; if (g.water[i] >= FIUME_MM) continue;
        const d2 = ((x - x0) ** 2 + (y - y0) ** 2) * 4, dentro = d2 <= meta * meta;
        let d = 0; while ((d + 1) * (d + 1) <= d2) d++; // distanza in mezze celle, intera
        const v = dentro ? letto[k] : letto[k] + POZZA_CM + 12 + Math.floor(((d - meta) * SPONDA_CM) / 2), p = fatto.get(i);
        if (!p || (dentro ? (p[1] >= 0 ? d2 < p[1] : true) : p[1] < 0 && v < p[0])) fatto.set(i, [v, dentro ? d2 : -1]);
        if (dentro && soglia[k]) fatto.set(i, [letto[k] + POZZA_CM, 0]);
      }
    }
    for (const [i, [v, d]] of fatto) {
      if (d < 0) { if (v < H[i]) { H[i] = v; if (V[i] !== 4) V[i] = 1; } continue; }
      const h = Math.min(v, B[i] - 20, H[i]); H[i] = h; letti.set(i, h); V[i] = 0; So[i] = 4; W[i] = 0;
    }
    for (let k = 0; k < via.length; k++) { // pozze già piene all'inizio
      const x0 = via[k] % S, y0 = Math.floor(via[k] / S);
      for (let y = Math.max(0, y0 - 3); y <= Math.min(S - 1, y0 + 3); y++) for (let x = Math.max(0, x0 - 3); x <= Math.min(S - 1, x0 + 3); x++) {
        const i = y * S + x, f = fatto.get(i); if (f && f[1] >= 0 && H[i] === letto[k]) W[i] = POZZA_CM * 10;
      }
    }
    for (let k = 2; k < via.length - 8; k += POLLA_CELLE) sorgenti.push({ nome: r.nome, x: via[k] % S, y: Math.floor(via[k] / S), raggio: 0, mmPerPasso: r.mmPerPasso, mese: D.portataMese });
  }
  return { grid: { ...g, height: H, water: W, soil: So, veg: V }, acque: { ...acque, sorgenti } };
}
