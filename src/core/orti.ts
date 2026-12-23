// L'orto di casa (DECISO utente 2026-12-22): ogni capanna ha accanto un piccolo orto recintato, già compreso nella costruzione.
// Funzioni pure: dove sta l'orto accanto a una capanna, e dove posare capanne e orti insieme in una zona.
// Allineati alla griglia da 10 m del bosco (5 celle), così alberi e terra combaciano. Cosa ci cresce: mercato.ts.
import type { ContestoPosa, EdificiDati, Impronta, Preventivo, Rotazione } from "./edifici";
import { impronta, puoPosare } from "./edifici";
import type { Rng } from "./rng";

/** x0, y0, larghezza, altezza in celle */
export type Lotto = [number, number, number, number];

export interface LottoDati {
  /** misure possibili in celle, la prima è quella preferita */
  latiCelle: [number, number][];
  /** celle libere attorno al lotto (passaggio tra i recinti) */
  passaggioCelle: number;
  /** pendenza media massima (dislivello / lato) */
  pendenzaMax: number;
  acquaMaxMm: number;
  recinto: { giornate: number; legnoTeneroKg: number };
  /** raggio (m) libero al centro del villaggio, per mercato, granai e botteghe */
  spiazzoM: number;
}

const GRIGLIA = 5;
const su = (n: number) => Math.ceil(n / GRIGLIA) * GRIGLIA, giu = (n: number) => Math.floor(n / GRIGLIA) * GRIGLIA;

export function celleLotto([x0, y0, w, h]: Lotto, S: number): Int32Array {
  const out = new Int32Array(w * h);
  let k = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out[k++] = y * S + x;
  return out;
}
const siToccano = (a: Lotto, b: Lotto, m = 0) => a[0] - m < b[0] + b[2] && b[0] < a[0] + a[2] + m && a[1] - m < b[1] + b[3] && b[1] < a[1] + a[3] + m;

/** Conta le celle vietate di un rettangolo in tempo costante (somme cumulate sulla finestra x0..x1, y0..y1 escluso). */
export function contaVietate(S: number, x0: number, y0: number, x1: number, y1: number, vietata: (i: number) => boolean): (l: Lotto) => number {
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(S, x1); y1 = Math.min(S, y1);
  const W = x1 - x0 + 1, H = y1 - y0 + 1, s = new Int32Array(Math.max(0, W * H));
  for (let y = 1; y < H; y++) { let r = 0; for (let x = 1; x < W; x++) { if (vietata((y0 + y - 1) * S + x0 + x - 1)) r++; s[y * W + x] = s[(y - 1) * W + x] + r; } }
  return ([x, y, w, h]) => {
    const a = x - x0, b = y - y0, c = a + w, d = b + h;
    if (a < 0 || b < 0 || c >= W || d >= H) return Infinity; // fuori dalla finestra (o dalla mappa)
    return s[d * W + c] - s[b * W + c] - s[d * W + a] + s[b * W + a];
  };
}

function troppoRipido([x, y, w, h]: Lotto, S: number, height: ArrayLike<number>, cellCm: number, max: number): boolean {
  const q = (gx: number, gy: number) => height[gy * S + gx];
  const a = q(x, y), b = q(x + w - 1, y), c = q(x, y + h - 1), d = q(x + w - 1, y + h - 1);
  return Math.hypot((b + d - a - c) / 2 / (w * cellCm), (c + d - a - b) / 2 / (h * cellCm)) > max;
}

/** Il lotto attaccato alla capanna: sui quattro lati, il più centrato che sia libero. null = accanto non c'è posto. */
export function trovaLotto(D: LottoDati, im: Impronta, S: number, height: ArrayLike<number>, cellCm: number, vietate: (l: Lotto) => number, altri: readonly Lotto[] = []): Lotto | null {
  const cx = im.x0 + im.w / 2, cy = im.y0 + im.h / 2, cand: { l: Lotto; d: number }[] = [];
  const agg = (l: Lotto, k: number) => cand.push({ l, d: Math.abs(l[0] + l[2] / 2 - cx) + Math.abs(l[1] + l[3] / 2 - cy) + k * 1000 });
  D.latiCelle.forEach(([w, h], k) => {
    for (let y = giu(cy) - h + GRIGLIA; y <= giu(cy); y += GRIGLIA) { agg([su(im.x0 + im.w), y, w, h], k); agg([giu(im.x0) - w, y, w, h], k); }
    for (let x = giu(cx) - w + GRIGLIA; x <= giu(cx); x += GRIGLIA) { agg([x, su(im.y0 + im.h), w, h], k); agg([x, giu(im.y0) - h, w, h], k); }
  });
  cand.sort((a, b) => a.d - b.d || a.l[1] - b.l[1] || a.l[0] - b.l[0]);
  const P = D.passaggioCelle;
  for (const { l } of cand) {
    if (vietate(l) > 0 || altri.some((a) => siToccano(l, a, P)) || troppoRipido(l, S, height, cellCm, D.pendenzaMax)) continue;
    return l;
  }
  return null;
}

/** Fase in più del cantiere: il recinto si fa per primo, coi pali e i rami dalla scorta di legna. */
export function conRecinto(p: Preventivo, D: LottoDati): Preventivo {
  const R = D.recinto;
  return { ...p, giornateTotali: p.giornateTotali + R.giornate, materialiKg: { ...p.materialiKg, legnoTenero: (p.materialiKg.legnoTenero ?? 0) + R.legnoTeneroKg },
    fasi: [{ nome: "recinto dell'orto", giornate: R.giornate, materiali: { legnoTenero: R.legnoTeneroKg } }, ...p.fasi] };
}

export interface PosaCasa { tipo: string; x: number; y: number; rot: Rotazione; lotto: Lotto }
/**
 * Capanne con il loro orto dentro una zona (celle ordinate), dalle più vicine al centro. Capanna e lotto stanno tutti nella zona,
 * fuori da acqua, opere, edifici, altri posti di lavoro e dalle celle `escluse`, col passaggio dai lotti `esistenti`. Deterministico con lo stesso seme.
 */
export function posaConLotti(dati: EdificiDati, D: LottoDati, zona: Int32Array, quante: number, c: ContestoPosa, cellCm: number, rng: Rng,
  centro: { x: number; y: number }, escluse?: (i: number) => boolean, esistenti: readonly Lotto[] = []): PosaCasa[] {
  const S = c.size, dentro = new Uint8Array(S * S), out: PosaCasa[] = [];
  let x0 = S, y0 = S, x1 = 0, y1 = 0;
  for (const i of zona) { dentro[i] = 1; const x = i % S, y = (i / S) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  for (const a of c.aree ?? []) for (const i of a) dentro[i] = 0;
  const no = (i: number) => dentro[i] === 0 || c.opera[i] !== 0 || (!!c.edificio && c.edificio[i] !== 0) || c.water[i] > D.acquaMaxMm || !!escluse?.(i);
  const vietate = contaVietate(S, x0, y0, x1 + 1, y1 + 1, no);
  const cand: number[] = [];
  for (let y = su(y0) + 1; y <= y1; y += GRIGLIA) for (let x = su(x0) + 1; x <= x1; x += GRIGLIA) if (!no(y * S + x)) cand.push(y * S + x);
  const d2 = (i: number) => (i % S - centro.x) ** 2 + (((i / S) | 0) - centro.y) ** 2;
  cand.sort((a, b) => d2(a) - d2(b) || a - b);
  const presi: Lotto[] = [...esistenti]; // lotti e capanne già posati
  const V = dati.quartiere.varianti;
  for (const i of cand) {
    if (out.length >= quante) break;
    const x = i % S, y = (i / S) | 0, tipo = V[rng.int(V.length)], rot = rng.int(4) as Rotazione, im = impronta(dati.edifici[tipo], x, y, rot);
    const casa: Lotto = [im.x0, im.y0, im.w, im.h];
    if (vietate(casa) > 0 || presi.some((p) => siToccano(casa, p, 1)) || !puoPosare(dati, tipo, im, { ...c, aree: undefined }).ok) continue;
    const lotto = trovaLotto(D, im, S, c.height, cellCm, vietate, presi);
    if (!lotto) continue;
    presi.push(casa, lotto); out.push({ tipo, x, y, rot, lotto });
  }
  return out;
}
