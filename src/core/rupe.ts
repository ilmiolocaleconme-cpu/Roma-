// Case nella roccia (tappa 2 dei pendii, punto 5; utente, 2026-12-28): la casa scavata, con porta e finestra nella parete, e la
// capanna addossata, con tre pareti e il tetto appoggiato alla roccia. Tutte e due nascono da un taglio: un cortile in piano
// davanti a una parete verticale. L'impronta va dal dietro (sotto la collina) al davanti (cortile).
// Funzioni pure, quote in centimetri interi; numeri in data/edifici (rupe).
import type { Impronta, Rotazione } from "./edifici";
import type { PianoSostegno, SostegniDati } from "./sostegni";

export interface RupeDati {
  forma: "scavata" | "addossata";
  /** file di celle dietro la parete: vuote sotto la collina (stanza, o solo il taglio) */
  dietro: number;
  /** altezza della parete che serve, e oltre la quale non si taglia più (cm) */
  pareteMinCm: number; pareteMaxCm: number;
  /** nome della fase del taglio */
  fase: string;
  /** esperienza che serve in almeno una famiglia */
  esperienza?: { mestiere: string; minimo: number };
  /** kg di pietra buona che escono da una fase dell'edificio (es. lo scavo della stanza) */
  resaFasi?: Record<string, number>;
}
/** davanti del modello nella griglia, per rotazione (come in scale.ts) */
const DAVANTI = [[0, -1], [-1, 0], [0, 1], [1, 0]];

/** fila di una cella dell'impronta, contata dal dietro */
export function filaDi(p: Impronta, rot: number, x: number, y: number): number {
  const r = rot & 3; return r === 0 ? p.y0 + p.h - 1 - y : r === 1 ? p.x0 + p.w - 1 - x : r === 2 ? y - p.y0 : x - p.x0;
}

/** Il taglio in quel punto con quel verso, o il motivo per cui non si può. `parete` = altezza minima della parete (cm). */
export function pianoRupe(D: SostegniDati, R: RupeDati, p: Impronta, rot: Rotazione, c: { size: number; height: ArrayLike<number>; tufo?: (i: number) => boolean }): (PianoSostegno & { parete: number }) | string {
  const S = c.size, H = c.height, d = DAVANTI[rot & 3], n = (rot & 1) === 0 ? p.h : p.w;
  if (p.x0 < 1 || p.y0 < 1 || p.x0 + p.w >= S || p.y0 + p.h >= S) return "fuori dalla mappa";
  let q = Infinity, parete = Infinity; const celle: [number, number][] = []; // [cella, fila]
  for (let y = p.y0; y < p.y0 + p.h; y++) for (let x = p.x0; x < p.x0 + p.w; x++) { const i = y * S + x, r = filaDi(p, rot, x, y); if (c.tufo && !c.tufo(i)) return "serve roccia di tufo sotto tutta la casa"; celle.push([i, r]); if (r >= n - 2) q = Math.min(q, H[i]); }
  for (const [i, r] of celle) {
    if (r === R.dietro) parete = Math.min(parete, Math.floor((H[i] + H[i - d[1] * S - d[0]]) / 2) - q);
    if (r === 0) parete = Math.min(parete, H[i - d[1] * S - d[0]] - q); // la collina deve restare alta anche dietro
  }
  const m = (cm: number) => (Math.max(0, cm) / 100).toLocaleString("it-IT", { maximumFractionDigits: 1 });
  if (parete < R.pareteMinCm) return `la parete di roccia verrebbe alta ${m(parete)} m, ne servono ${m(R.pareteMinCm)}: cerca dove il tufo è più ripido`;
  if (parete > R.pareteMaxCm) return `la parete verrebbe alta ${m(parete)} m: troppo da tagliare`;
  const terreno: [number, number][] = [], T = D.tipi.roccia; let m3 = 0;
  for (const [i, r] of celle) { if (H[i] !== q) terreno.push([i, q]); if (r >= R.dietro) m3 += Math.max(0, H[i] - q) * 0.04; } // dietro la parete si scava solo la stanza, contata nella sua fase
  return { tipo: "roccia", quota: q, altezze: celle.map(() => 0), terreno, scala: null, parete, resaPietraKg: Math.round(m3 * (T.resaKgM3 ?? 0)),
    fase: { nome: R.fase, giornate: Math.max(1, Math.round((m3 / (T.m3Giornata ?? 1)) * 2) / 2), materiali: {} } };
}
