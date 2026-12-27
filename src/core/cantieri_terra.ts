// Cantieri delle opere di terra: scavi, riporti, fossati, argini, palizzate, muri, dighe, paratoie, chiaviche.
// L'opera si calcola subito per intero (stesse regole di prima), ma il terreno cambia una cella alla volta,
// man mano che le persone del posto di lavoro "cantiere" spendono le loro giornate. DECISO utente 2026-12-11:
// ogni lavoro è fatto da persone, con tempo. Le velocità sono [Ipotesi] (data/economia: lavoro.cantieri).
import type { CantieriDati, EconomiaDati } from "./economy";
import type { Canale } from "./water";
import type { Paratoia } from "./works";
import { fnv1a } from "./hash";

export interface CantiereTerra {
  posto: number;
  /** scava, alza, fossato, argine, palizzata, muro, paratoia, diga, chiavica */
  tipo: string;
  /** tick in cui è nato (per unire le pennellate) */
  creato: number;
  /** celle in ordine di lavoro (dal primo punto tracciato verso l'ultimo) */
  celle: Int32Array;
  /** quota prima e dopo, vegetazione e opera finali, giornate-uomo per cella */
  prima: Int32Array; quota: Int32Array; veg: Uint8Array; opera: Uint8Array; costo: Float64Array;
  /** strati di lavoro: prima tutta l'opera fino al primo strato, poi il secondo sopra (o sotto, per gli scavi), ecc.
   *  REGOLA utente 2026-12-14: prima ciò che regge, poi ciò che ci poggia sopra. */
  strati: number;
  /** unità finite (strato × cella, strato per strato) e giornate già spese sull'unità in corso */
  fatte: number; parziale: number;
  /** parti della rete d'acqua e paratoie che esistono solo a opera finita */
  canali: Canale[]; paratoie: Paratoia[];
  /** linea tracciata dal giocatore (celle), per disegnare il progetto */
  traccia: [number, number][];
  testo: string;
}

export const NOME_CANTIERE: Record<string, string> = {
  scava: "Scavo", alza: "Riporto di terra", fossato: "Fossato", argine: "Argine", palizzata: "Palizzata", muro: "Muro in pietra",
  paratoia: "Paratoia", diga: "Diga", chiavica: "Bocca con botola", rivesti: "Fodera d'argilla",
};

/** parte della giornata che è trasporto (la possono fare gli animali); 0 = niente da portare (scavi: la terra resta a lato) */
export function quotaTrasportoTerra(d: EconomiaDati, tipo: string): number {
  return d.lavoro.cantieri?.quotaTrasportoTerra?.[tipo] ?? 0;
}

/** giornate-uomo per una cella: m³ di terra mossa (2 m × 2 m × dislivello) o cella di palizzata */
export function costoCella(D: CantieriDati, tipo: string, prima: number, dopo: number, operaCambia: boolean, cellM2: number): number {
  const m3 = (Math.abs(dopo - prima) / 100) * cellM2;
  let g: number;
  if (operaCambia && (tipo === "palizzata" || tipo === "paratoia")) g = D.giornatePalizzataCella;
  else if (tipo === "muro" && operaCambia) g = m3 / D.m3MuroGiornata;
  else g = m3 / (dopo < prima ? D.m3ScavoGiornata : D.m3RiportoGiornata);
  return Math.max(0.05, g);
}

/** spessore di uno strato in cm: terra battuta a strati di ~50 cm, muro a corsi di ~40 cm [Ipotesi] */
const STRATO_TERRA_CM = 50, STRATO_MURO_CM = 40, MAX_STRATI = 8;

/** quanti strati: pali di palizzata e paratoie si piantano interi (1), terra e pietra a strati */
export function stratiCantiere(tipo: string, prima: ArrayLike<number>, quota: ArrayLike<number>): number {
  if (tipo === "palizzata" || tipo === "paratoia") return 1;
  let max = 0;
  for (let j = 0; j < prima.length; j++) max = Math.max(max, Math.abs(quota[j] - prima[j]));
  return Math.max(1, Math.min(MAX_STRATI, Math.ceil(max / (tipo === "muro" ? STRATO_MURO_CM : STRATO_TERRA_CM))));
}

export function unitaTotali(k: CantiereTerra): number { return k.celle.length * k.strati; }

/** quota della cella j quando lo strato s (da 0) è finito */
export function quotaStrato(k: CantiereTerra, j: number, s: number): number {
  return s + 1 >= k.strati ? k.quota[j] : k.prima[j] + Math.round(((k.quota[j] - k.prima[j]) * (s + 1)) / k.strati);
}

export function restaGiornate(k: CantiereTerra): number {
  const n = k.celle.length;
  if (k.fatte >= n * k.strati) return 0;
  const s0 = Math.floor(k.fatte / n), j0 = k.fatte % n;
  let tutto = 0, coda = 0;
  for (let j = 0; j < n; j++) { tutto += k.costo[j]; if (j >= j0) coda += k.costo[j]; }
  return Math.max(0, (coda + (k.strati - s0 - 1) * tutto) / k.strati - k.parziale);
}

export function improntaCantiere(k: CantiereTerra): number[] {
  const h = fnv1a([k.celle, k.prima, k.quota, k.veg, k.opera, k.costo]);
  return [k.posto, k.creato, k.strati, k.fatte, Math.round(k.parziale * 1e6), k.celle.length, h >>> 0, k.canali.length, k.paratoie.length];
}

export interface CantiereSalvato {
  posto: number; tipo: string; creato?: number; celle: number[]; prima: number[]; quota: number[]; veg: number[]; opera: number[]; costo: number[];
  strati?: number; fatte: number; parziale: number; canali: Canale[]; paratoie: Paratoia[]; traccia: [number, number][]; testo: string;
}

export function salvaCantiere(k: CantiereTerra): CantiereSalvato {
  return { posto: k.posto, tipo: k.tipo, creato: k.creato, celle: [...k.celle], prima: [...k.prima], quota: [...k.quota], veg: [...k.veg], opera: [...k.opera], costo: [...k.costo],
    strati: k.strati, fatte: k.fatte, parziale: k.parziale,
    canali: k.canali.map((c) => ({ ...c, a: [...c.a] as [number, number], b: [...c.b] as [number, number], ...(c.chiavica ? { chiavica: { ...c.chiavica } } : {}) })),
    paratoie: k.paratoie.map((g) => ({ ...g, celle: [...g.celle], orig: [...g.orig] })), traccia: k.traccia.map(([x, y]) => [x, y] as [number, number]), testo: k.testo };
}

export function caricaCantiere(s: CantiereSalvato, size: number): CantiereTerra {
  const n = s.celle.length, strati = s.strati ?? 1;
  const ok = Number.isInteger(strati) && strati >= 1 && strati <= 8 && [s.prima, s.quota, s.veg, s.opera, s.costo].every((a) => Array.isArray(a) && a.length === n)
    && s.celle.every((c) => Number.isInteger(c) && c >= 0 && c < size * size) && s.costo.every((c) => typeof c === "number" && c > 0)
    && Number.isInteger(s.fatte) && s.fatte >= 0 && s.fatte <= n * strati && typeof s.parziale === "number" && s.parziale >= 0;
  if (!ok) throw new Error("Salvataggio danneggiato: cantiere non valido");
  return { posto: s.posto, tipo: String(s.tipo), creato: Number(s.creato) | 0, celle: Int32Array.from(s.celle), prima: Int32Array.from(s.prima), quota: Int32Array.from(s.quota),
    veg: Uint8Array.from(s.veg), opera: Uint8Array.from(s.opera), costo: Float64Array.from(s.costo), strati, fatte: s.fatte, parziale: s.parziale,
    canali: s.canali ?? [], paratoie: s.paratoie ?? [], traccia: s.traccia ?? [], testo: String(s.testo ?? "") };
}
