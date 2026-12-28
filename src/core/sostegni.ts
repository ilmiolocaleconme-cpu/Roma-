// Sostegni degli edifici sui pendii (tappa 2, utente 2026-12-28): al posto dello spianamento di tutta l'impronta, l'edificio
// poggia su ciò che il posto chiede: travi a terra, pali, appoggi in pietra, un piccolo terrazzo retto da tronchi o da pietre,
// o un taglio nella roccia. Lo scelgono gli abitanti; il giocatore può cambiarlo prima del cantiere.
// Funzioni pure, quote in centimetri interi. Tutti i numeri stanno in data/edifici (cantiere.sostegni) e sono [Ipotesi].
import { costoScala, type Scala, type ScaleDati } from "./scale";
import type { ContestoPosa, FaseCantiere, Impronta, MaterialiKg } from "./edifici";

export type Sostegno = "appoggio" | "pali" | "pietre" | "terrazzoLegno" | "terrazzoPietra" | "roccia";
/** ordine fisso: entra nell'impronta dei salvataggi, si aggiunge solo in coda */
export const SOSTEGNI: Sostegno[] = ["appoggio", "pali", "pietre", "terrazzoLegno", "terrazzoPietra", "roccia"];

export interface SostegnoDati {
  nome: string; fase: string;
  /** altezza da reggere (cm) entro cui si può usare; min: sotto non ha senso */
  maxCm: number; minCm?: number;
  /** quanto il pavimento sta sopra il punto più alto (cm); assente = sta sulla terra spostata */
  alzaCm?: number;
  /** kg e giornate per punto d'appoggio (uno per cella) e per metro di altezza */
  puntoKg?: MaterialiKg; metroKg?: MaterialiKg; puntoGiornate?: number; metroGiornate?: number;
  /** kg e giornate per m² di faccia da reggere (terrazzi) */
  facciaKg?: MaterialiKg; facciaGiornate?: number;
  /** m³ di terra o roccia mossi in una giornata; kg di pietra buona resi da un m³ tagliato */
  m3Giornata?: number; resaKgM3?: number;
  soloTufo?: boolean;
}
export interface SostegniDati {
  tipi: Record<Sostegno, SostegnoDati>;
  /** ordine di preferenza degli abitanti per famiglia di edifici: dove c'è tufo e dove c'è terra */
  classi: Record<string, { tufo: Sostegno[]; terra: Sostegno[] }>;
  /** a monte la prima fila di celle resta al massimo così sopra il pavimento: la terra non preme sulla parete */
  monteCm: number;
  /** quanto si può scavare sotto il terreno naturale (cm) */
  scavoMaxCm: number;
  scale: ScaleDati;
}

export interface PianoSostegno {
  tipo: Sostegno;
  /** quota del pavimento (cm) */
  quota: number;
  /** altezza da reggere sotto ogni cella dell'impronta, nell'ordine delle celle (cm) */
  altezze: number[];
  /** celle di terreno da portare a una quota nuova (vuoto: il pendio resta com'è) */
  terreno: [number, number][];
  fase: FaseCantiere;
  /** scala e pianerottolo, già nel conto della fase */
  scala: Scala | null;
  /** pietra buona che esce dal taglio (kg) */
  resaPietraKg: number;
}
export interface VoceSostegno { tipo: Sostegno; nome: string; giornate: number; materialiKg: MaterialiKg; resaPietraKg: number; quota: number; altezzaCm: number; scala: Scala | null }
export interface SceltaSostegno { scelto: Sostegno; motivo: string; voci: VoceSostegno[] }

type Posto = Pick<ContestoPosa, "size" | "height" | "tufo"> & { /** cella attorno che si può toccare */ libera?: (i: number) => boolean; /** la scala che servirebbe con quel pavimento e quel terreno */ scala?: (tipo: Sostegno, quota: number, terreno: [number, number][]) => Scala | null };

const somma = (a: MaterialiKg, b: MaterialiKg | undefined, k: number) => { for (const [m, v] of Object.entries(b ?? {})) a[m as keyof MaterialiKg] = (a[m as keyof MaterialiKg] ?? 0) + (v as number) * k; };
const celle = (p: Impronta, S: number) => { const o: number[] = []; for (let y = p.y0; y < p.y0 + p.h; y++) for (let x = p.x0; x < p.x0 + p.w; x++) o.push(y * S + x); return o; };

/** più di metà dell'impronta è tufo */
export const suTufo = (p: Impronta, c: Posto): boolean => { const q = celle(p, c.size); return !!c.tufo && q.filter((i) => c.tufo!(i)).length * 2 > q.length; };

/**
 * Il sostegno `tipo` in quel posto, o il motivo per cui non regge.
 * `quota`: pavimento già deciso (campata in più di un edificio che c'è già).
 */
export function pianoSostegno(D: SostegniDati, tipo: Sostegno, p: Impronta, c: Posto, quota?: number): PianoSostegno | string {
  const T = D.tipi[tipo], S = c.size, H = c.height, q0 = celle(p, S), terra = T.alzaCm === undefined;
  if (T.soloTufo && !suTufo(p, c)) return "qui sotto non c'è tufo";
  let hMin = Infinity, hMax = -Infinity, tot = 0;
  for (const i of q0) { hMin = Math.min(hMin, H[i]); hMax = Math.max(hMax, H[i]); tot += H[i]; }
  // il giro di una cella attorno, senza gli angoli
  const giro: [number, number][] = []; // [cella fuori, cella dentro accanto]
  for (let x = p.x0; x < p.x0 + p.w; x++) { if (p.y0 > 0) giro.push([(p.y0 - 1) * S + x, p.y0 * S + x]); if (p.y0 + p.h < S) giro.push([(p.y0 + p.h) * S + x, (p.y0 + p.h - 1) * S + x]); }
  for (let y = p.y0; y < p.y0 + p.h; y++) { if (p.x0 > 0) giro.push([y * S + p.x0 - 1, y * S + p.x0]); if (p.x0 + p.w < S) giro.push([y * S + p.x0 + p.w, y * S + p.x0 + p.w - 1]); }
  let q = quota ?? 0;
  if (quota === undefined) {
    if (tipo === "roccia") q = hMin;
    else if (terra) q = Math.round(tot / q0.length);
    else { let alto = hMax; for (const [f, d] of giro) alto = Math.max(alto, Math.ceil((H[f] + H[d]) / 2)); q = alto + T.alzaCm!; } // la parete sta a metà fra due celle
  }
  const reggi = q - hMin, dislivello = hMax - hMin;
  if ((terra ? dislivello : reggi - (T.alzaCm ?? 0)) > T.maxCm) return `troppo ripido: regge fino a ${(T.maxCm / 100).toLocaleString("it-IT")} m`;
  if (T.minCm !== undefined && dislivello < T.minCm && quota === undefined) return `serve un pendio di almeno ${(T.minCm / 100).toLocaleString("it-IT")} m`;
  if (hMax - q > D.scavoMaxCm) return "il terreno è troppo più alto del pavimento";
  const terreno: [number, number][] = [], m3 = (cm: number) => (cm / 100) * 4; let mosso = 0, tolto = 0;
  for (const i of q0) {
    const n = terra ? q : quota === undefined ? H[i] : Math.min(H[i], q - 10); if (n === H[i]) continue;
    terreno.push([i, n]); mosso += m3(Math.abs(n - H[i])); if (n < H[i]) tolto += m3(H[i] - n);
  }
  if (terra) for (const [f] of giro) if (H[f] > q + D.monteCm && (!c.libera || c.libera(f))) { terreno.push([f, q + D.monteCm]); mosso += m3(H[f] - q - D.monteCm); tolto += m3(H[f] - q - D.monteCm); }
  const altezze = q0.map((i) => Math.max(0, q - H[i])), mat: MaterialiKg = {}; let g = mosso / (T.m3Giornata ?? 1);
  if (!terra) for (const a of altezze) { somma(mat, T.puntoKg, 1); somma(mat, T.metroKg, a / 100); g += (T.puntoGiornate ?? 0) + (T.metroGiornate ?? 0) * a / 100; }
  if (terra) { let m2 = 0; for (const [f, d] of giro) if (H[f] < q) m2 += 2 * Math.max(0, q - Math.round((H[f] + H[d]) / 2)) / 100; somma(mat, T.facciaKg, m2); g += (T.facciaGiornate ?? 0) * m2; }
  const scala = quota === undefined ? c.scala?.(tipo, q, terreno) ?? null : null, cs = costoScala(D.scale, scala); somma(mat, cs.kg, 1); g += cs.giornate;
  for (const k of Object.keys(mat) as (keyof MaterialiKg)[]) { mat[k] = Math.round(mat[k]! / 10) * 10; if (!mat[k]) delete mat[k]; }
  return { tipo, quota: q, altezze, terreno, scala, resaPietraKg: Math.round(tolto * (T.resaKgM3 ?? 0)), fase: { nome: T.fase, giornate: Math.max(0.5, Math.round(g * 2) / 2), materiali: mat } };
}

const legno = (m: MaterialiKg) => (m.legnoDuro ?? 0) + (m.legnoTenero ?? 0);

/**
 * Che cosa scelgono gli abitanti, e tutto ciò che reggerebbe. Vale la prima voce dell'ordine di preferenza che regge;
 * se manca il legno si passa alla voce che regge e ne chiede meno (utente, 2026-12-28). null = qui non regge niente.
 */
export function scegliSostegno(D: SostegniDati, classe: string, p: Impronta, c: Posto, opz: { legnaKg?: number; soloSenzaTerra?: boolean } = {}): SceltaSostegno | null {
  const K = D.classi[classe]; if (!K) return null;
  const tufo = suTufo(p, c), voci: VoceSostegno[] = [];
  for (const t of tufo ? K.tufo : K.terra) {
    const r = pianoSostegno(D, t, p, c); if (typeof r === "string" || (opz.soloSenzaTerra && r.terreno.length)) continue;
    voci.push({ tipo: t, nome: D.tipi[t].nome, giornate: r.fase.giornate, materialiKg: r.fase.materiali, resaPietraKg: r.resaPietraKg, quota: r.quota, altezzaCm: Math.max(...r.altezze), scala: r.scala });
  }
  if (!voci.length) return null;
  const prima = voci[0], L = opz.legnaKg ?? Infinity;
  if (legno(prima.materialiKg) > L) {
    const povera = voci.reduce((a, b) => (legno(b.materialiKg) < legno(a.materialiKg) ? b : a));
    if (povera !== prima) return { scelto: povera.tipo, motivo: "manca il legno: si usa ciò che ne chiede meno", voci };
    return { scelto: prima.tipo, motivo: "manca il legno: il cantiere aspetterà", voci };
  }
  const perche: Record<Sostegno, string> = { appoggio: "terreno quasi in piano", pali: tufo ? "pendio ripido" : "pendio di terra: il terreno resta com'è", pietre: "pietra sul posto, pendio lieve",
    terrazzoLegno: "bordi di terra: reggono i tronchi", terrazzoPietra: "pietra sul posto: regge un muro a secco", roccia: "tufo ripido: conviene tagliarlo" };
  return { scelto: prima.tipo, motivo: perche[prima.tipo], voci };
}
