// Chi lavora al ponte si vede lavorare: ognuno va dove serve la fase in corso (piazzale, punta del ponte, zattera d'opera),
// e i materiali camminano davvero dal bosco o dal villaggio al piazzale. Legge solo il nucleo: i conti non cambiano.
import type { Parte, Ponte } from "../core/ponti";
import { sullaVia } from "../core/trasporti";
import type { World } from "../core/world";
import { elencaAbitanti, type Abitante } from "../core/abitanti";
import type { TrasportoInfo } from "./officine";

/** zattera d'opera: dov'è (metri di scena), quanto è costruita, se batte i pali */
export interface ZatteraInfo { ponte: number; x: number; z: number; dir: number; q: number; batte: boolean; aRiva: boolean;
  /** tronchi e pietre caricati */ tronchi: number; sassi: number;
  /** palo in lavorazione: fila, numero, quanto è fatto (prima si alza col castello, poi scende a colpi) */ palo: { k: number; i: number; p: number } | null }
/** carico in mano a chi va dal piazzale all'opera */
export interface InMano { persona: number; merce: string }
interface Folla { n: number; id: Uint32Array; xz: Float32Array; stato: Uint8Array; dir: Float32Array; lavoro: Uint8Array }
/** punto rispetto al ponte: t = metri dalla riva di partenza lungo l'asse, l = metri di fianco */
interface P2 { t: number; l: number }
interface Uomo extends P2 { ponte: number; andata: boolean; bordo: boolean }
export interface AssePonte { ax: number; az: number; ux: number; uz: number; L: number; larg: number; rampa: number; fila: number[]; piazza: P2; riva: P2; lato: number }

const PASSO_MS = 1.5, ZATTERA_MS = 2.2, A_BORDO = 4, CARICO_VISTO = 3;
/** parti della fase dei pali: fin qui si carica a riva, fin qui si va alla fila; poi si batte */
export const PALI_CARICO = 0.2, PALI_VIA = 0.25;
const SPALLA_CARICO = 0.25, SPALLA_VIA = 0.3;
const ZAPPA = 0, SCURE = 3, BASTONE = 6, BATTIPALO = 9; // gesti di src/render/abitanti.ts

export function assePonte(w: World, p: Ponte): AssePonte {
  const m = w.cellCm / 100, half = (w.size * m) / 2, S = (c: [number, number]) => [(c[0] + 0.5) * m - half, half - (c[1] + 0.5) * m];
  const [ax, az] = S(p.a), [bx, bz] = S(p.b), L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L, k = L / (p.lunghezzaCm / 100), larg = p.progetto.larghezzaCm / 100;
  const fila: number[] = []; let s = 0; for (const c of p.progetto.campateCm) fila.push((s += (c / 100) * k));
  const [px, pz] = S(p.piazza ?? p.a), piazza = { t: (px - ax) * ux + (pz - az) * uz, l: (pz - az) * ux - (px - ax) * uz }, lato = piazza.l > 0 ? -1 : 1;
  // la zattera si costruisce sulla riva, dalla parte opposta al piazzale, dove comincia l'acqua
  let t0 = 0; const l0 = lato * (larg / 2 + 4.5);
  for (let t = -6; t < L / 2; t += 1) { const x = ax + ux * t - uz * l0, z = az + uz * t + ux * l0, c = Math.floor((half - z) / m) * w.size + Math.floor((x + half) / m); if (w.water[c] > 400) { t0 = t; break; } }
  return { ax, az, ux, uz, L, larg, rampa: p.rampeCm[0] / 100, fila, piazza, riva: { t: t0, l: l0 }, lato };
}

/** Il nucleo conta il lavoro una volta al giorno: qui l'opera cresce mentre la gente lavora, un po' in ritardo sui conti, e aspetta che la zattera sia al suo posto. */
export class Avanzamento {
  private v = new Map<number, { v: number; ora: number; ritmo: number }>(); private mondo: World | null = null;
  private conti(w: World, p: Ponte): number { const c = p.cantiere!, pr = w.ponti!.prev.get(p.id); return c.fase + Math.min(1, c.giornateFase / Math.max(1e-9, pr?.fasi[c.fase]?.giornate ?? 1)); }
  /** fasi fatte da mostrare (3.25 = tre finite e un quarto della quarta) */
  visto(w: World, p: Ponte): number {
    if (this.mondo !== w) { this.mondo = w; this.v.clear(); }
    if (!p.cantiere) { this.v.delete(p.id); return Infinity; }
    const ora = this.conti(w, p); let x = this.v.get(p.id);
    if (!x || ora < x.v - 1e-9 || ora - x.v > 5) this.v.set(p.id, x = { v: ora, ora, ritmo: 0 }); // molto indietro (tempo veloce): si salta
    if (ora !== x.ora) { x.ora = ora; x.ritmo = (ora - x.v) / (0.8 * w.era.tickPerGiorno); }
    return x.v;
  }
  avanza(w: World, p: Ponte, tick: number, limite: number): void { this.visto(w, p); const x = this.v.get(p.id); if (x) x.v = Math.max(x.v, Math.min(x.ora, limite, x.v + x.ritmo * tick)); }
}

export class CantieriPonte {
  readonly avanza = new Avanzamento();
  private uomini = new Map<number, Uomo>();
  /** carichi in mano, aggiornati da muovi */ mani: InMano[] = [];
  private zattere = new Map<number, P2>();
  private assi = new Map<number, AssePonte>();
  private mondo: World | null = null; private tick = 0;

  /** sposta nella folla chi lavora ai ponti; restituisce le zattere da disegnare */
  muovi(w: World, s: Folla): ZatteraInfo[] {
    if (this.mondo !== w || w.tick < this.tick) { this.mondo = w; this.tick = w.tick; this.uomini.clear(); this.zattere.clear(); this.assi.clear(); }
    const passati = w.tick - this.tick, dt = Math.min(20, passati / w.era.tickPerSecondo); this.tick = w.tick; this.mani = [];
    const P = w.ponti, e = w.economia, vivi = new Set<number>(), out: ZatteraInfo[] = [];
    if (!P || !e || !P.lista.some((p) => p.pila)) { this.uomini.clear(); this.zattere.clear(); this.assi.clear(); return out; }
    const gente = elencaAbitanti(e), dove = new Map<number, number>(); for (let i = 0; i < s.n; i++) dove.set(s.id[i], i);
    for (const p of P.lista) {
      if (!p.pila || !p.cantiere) continue;
      let A = this.assi.get(p.id); if (!A) this.assi.set(p.id, A = assePonte(w, p));
      const parti = P.parti(p), visto = this.avanza.visto(w, p), k = Math.min(parti.length - 1, Math.floor(visto + 1e-9)), q = parti[k], f = Math.max(0, Math.min(1, visto - k)), posto = P.posto.get(p.id);
      const qui = gente.filter((a) => a.posto === posto && dove.has(a.id)).map((a) => a.id);
      const attivi = qui.filter((id) => s.stato[dove.get(id)!] === 2);
      // ---------- la zattera: carica a riva, va alla fila, batte un palo alla volta; poi aspetta di fianco al ponte ----------
      const kz = parti.findIndex((x) => x.tipo === "zattera"), ultima = parti.reduce((t, x, i) => (x.tipo === "piano" ? i : t), -1);
      const N = q.tipo === "pali" ? p.progetto.file[q.k].pali : 0, palo = Math.min(N - 1, Math.floor(((f - PALI_VIA) / (1 - PALI_VIA)) * N + 1e-6));
      let Z: P2 | null = null, meta0: P2 = A.riva, aRiva = true, arrivata = true;
      const ciurma = attivi.slice(0, A_BORDO), aBordo = () => [...this.uomini.values()].filter((u) => u.ponte === p.id && u.bordo).length;
      if (kz >= 0 && k >= kz && k <= ultima) {
        meta0 = k === kz ? A.riva : zatteraA(A, p, parti, k, f, Math.max(0, palo));
        Z = this.zattere.get(p.id) ?? { ...meta0 }; this.zattere.set(p.id, Z);
        const dist = Math.hypot(Z.t - meta0.t, Z.l - meta0.l), vicina = dist < A.larg && Math.abs(Z.t - meta0.t) < 0.6;
        if (dist > 1e-3 && aBordo() > 0 && (vicina || ciurma.every((id) => this.uomini.get(id)?.bordo))) avvicina(Z, Math.abs(Z.t - meta0.t) > 0.6 ? [{ t: Z.t, l: A.riva.l }, { t: meta0.t, l: A.riva.l }, meta0] : [meta0], ZATTERA_MS * dt);
        aRiva = Math.hypot(Z.t - A.riva.t, Z.l - A.riva.l) < 0.4; arrivata = Math.hypot(Z.t - meta0.t, Z.l - meta0.l) < 0.4;
      } else this.zattere.delete(p.id);
      const inBarca = !!Z && k > kz && (q.tipo === "pali" || q.tipo === "traverse" || q.tipo === "spalla" || !arrivata);
      // ---------- l'opera cresce solo se c'è chi lavora, e i pali solo con la zattera al suo posto ----------
      const barca = !!Z && (q.tipo === "pali" || q.tipo === "spalla"), carico = q.tipo === "pali" ? PALI_CARICO : SPALLA_CARICO, viaZ = q.tipo === "pali" ? PALI_VIA : SPALLA_VIA;
      const fermo = !attivi.length || (barca && (f < carico - 1e-6 ? !arrivata : f >= viaZ - 1e-6 ? !arrivata || !aBordo() : false)) || (!!Z && q.tipo === "traverse" && (!arrivata || !aBordo()));
      if (!fermo) this.avanza.avanza(w, p, passati, barca && f < viaZ - 1e-6 ? k + (f < carico - 1e-6 ? carico : viaZ) : Infinity);
      // ---------- le persone ----------
      const carica = p.pila.legnoDuro + p.pila.travi + p.pila.pietra > 0, merce = IN_MANO[q.tipo];
      for (const id of qui) {
        const i = dove.get(id)!, lavora = attivi.includes(id), n = attivi.indexOf(id); let u = this.uomini.get(id);
        const vero = this.locale(A, s.xz[i * 2], s.xz[i * 2 + 1]);
        if (!u) { if (!lavora) continue; u = { ...vero, ponte: p.id, andata: true, bordo: false }; this.uomini.set(id, u); }
        vivi.add(id);
        const marinaio = inBarca && n >= 0 && n < A_BORDO, j = n >= 0 && n < A_BORDO ? n : id % A_BORDO, M = Z && { t: Z.t + (q.tipo === "spalla" ? 1.6 : j === 3 ? 1.2 : -0.5), l: Z.l + (q.tipo === "spalla" ? (j - 1.5) * 1.3 : j === 3 ? 2.4 : (j - 1) * 0.95) };
        let meta: P2, gesto = ZAPPA, stato = 2, vel = PASSO_MS, porta = false;
        if (u.bordo && M && (marinaio || (!arrivata && Math.hypot(Z!.t - A.riva.t, Z!.l - A.riva.l) > 0.4))) { // chi è a bordo va con lei e scende solo quando è ferma
          Object.assign(u, M); meta = M; if (!arrivata) gesto = BASTONE; else if (q.tipo === "pali") { if (f < PALI_VIA - 1e-6) stato = 0; else gesto = j === 3 ? BASTONE : BATTIPALO; } else if (q.tipo === "spalla" && f < SPALLA_VIA - 1e-6) stato = 0;
        } else if (marinaio && M) { meta = M; u.bordo = false; stato = 0; if (Math.hypot(u.t - M.t, u.l - M.l) < 0.5) { u.bordo = true; Object.assign(u, M); } }
        else {
          u.bordo = false;
          if (!lavora) { meta = vero; vel = 2.4; if (Math.hypot(u.t - vero.t, u.l - vero.l) < 2) { this.uomini.delete(id); continue; } }
          else {
            const r = compito(A, q, f, n - (Z && k > kz && !barca && q.tipo !== "traverse" && inBarca ? A_BORDO : 0), attivi.length, u.andata, w.tick / w.era.tickPerSecondo, carica, Z); meta = r; gesto = r.gesto;
            if (r.giro) { porta = u.andata && q.tipo !== "collaudo"; stato = porta ? 4 : 1; if (Math.hypot(u.t - r.t, u.l - r.l) < 0.5) u.andata = !u.andata; }
          }
        }
        const prima = { t: u.t, l: u.l };
        const via = u.bordo ? 0 : avvicina(u, [...this.porta(A, u, meta), meta], vel * dt);
        s.xz[i * 2] = A.ax + A.ux * u.t - A.uz * u.l; s.xz[i * 2 + 1] = A.az + A.uz * u.t + A.ux * u.l;
        s.lavoro[i] = gesto; if (porta && merce) this.mani.push({ persona: id, merce });
        const cammina = via > 0.02 && Math.hypot(meta.t - u.t, meta.l - u.l) > 0.05;
        s.stato[i] = cammina ? (stato === 4 && !merce ? 4 : 1) : stato === 2 ? 2 : 0;
        const verso = cammina ? { t: u.t - prima.t, l: u.l - prima.l } : guarda(A, q, f, u, u.bordo);
        s.dir[i] = Math.atan2(A.ux * verso.t - A.uz * verso.l, A.uz * verso.t + A.ux * verso.l);
      }
      if (Z) {
        const batte = q.tipo === "pali" && f >= PALI_VIA - 1e-6 && arrivata && aBordo() > 0, x = Math.max(0, ((f - PALI_VIA) / (1 - PALI_VIA)) * N);
        out.push({ ponte: p.id, x: A.ax + A.ux * Z.t - A.uz * Z.l, z: A.az + A.uz * Z.t + A.ux * Z.l, dir: Math.atan2(-A.uz, A.ux), q: k === kz ? f : 1, batte, aRiva,
          tronchi: q.tipo !== "pali" ? 0 : f < PALI_VIA - 1e-6 ? Math.min(N, Math.floor((f / PALI_CARICO) * N + 0.01)) : N - palo - 1, sassi: q.tipo !== "spalla" ? 0 : Math.ceil(f < SPALLA_VIA ? Math.min(1, f / SPALLA_CARICO) * 8 : 8 * (1 - (f - SPALLA_VIA) / (1 - SPALLA_VIA))),
          palo: q.tipo === "pali" && f >= PALI_VIA - 1e-6 ? { k: q.k, i: palo, p: Math.round(Math.max(0, Math.min(1, x - palo)) * 1000) / 1000 } : null });
      }
    }
    for (const id of [...this.uomini.keys()]) if (!vivi.has(id)) this.uomini.delete(id);
    return out;
  }
  private locale(A: AssePonte, x: number, z: number): P2 { return { t: (x - A.ax) * A.ux + (z - A.az) * A.uz, l: (z - A.az) * A.ux - (x - A.ax) * A.uz }; }
  /** si sale e si scende dal ponte solo per la rampa; alla zattera ferma di fianco si arriva dal piano; chi scende per andare a riva di lato esce prima dalla corsia */
  private porta(A: AssePonte, u: P2, meta: P2): (P2 | null)[] {
    const w = A.larg / 2 + 0.2, piede = -A.rampa - 0.8, zona = (p: P2) => (p.t > -A.rampa && Math.abs(p.l) <= w ? "corsia" : p.t > A.riva.t + 3.5 ? "acqua" : "terra"), fuori = { t: piede, l: Math.sign(meta.l || 1) * (w + 1) }, da = zona(u), a = zona(meta), out: (P2 | null)[] = [];
    if (da === "acqua" && a !== "corsia" && Math.abs(u.t - meta.t) > 0.6) out.push({ t: u.t, l: 0 });
    if (da === "acqua" && a === "corsia") out.push({ t: u.t, l: 0 });
    if (a === "terra") { if (da !== "terra") out.push({ t: piede, l: 0 }, fuori); else if (meta.t > piede && u.t <= -A.rampa && u.t > piede - 1.5 && Math.abs(u.l) < w + 0.9) out.push(fuori); return out; }
    if (da === "terra" && !(u.t <= -A.rampa && Math.abs(u.l) <= w)) out.push({ t: piede, l: 0 });
    if (a === "acqua" && Math.abs(u.t - meta.t) > 0.6) out.push({ t: meta.t, l: 0 });
    return out;
  }
}

/** che cosa si porta dal piazzale in ogni fase */
const IN_MANO: Partial<Record<Parte["tipo"], string>> = { rive: "pietra", spalla: "pietra", pali: "tronco", travi: "tronco", puntoni: "tronco", piano: "tavola", rampe: "tavola", parapetti: "palo" };
/** dove deve stare la zattera: a riva a caricare, davanti al palo da battere, di fianco al ponte quando non serve */
function zatteraA(A: AssePonte, p: Ponte, parti: Parte[], k: number, f: number, palo: number): P2 {
  const q = parti[k], F = p.progetto.file, fianco = (j: number): P2 => ({ t: Math.max(A.riva.t, A.fila[Math.min(j, F.length - 1)] - 2.4), l: A.riva.l });
  if (q.tipo === "pali") { if (f < PALI_CARICO - 1e-6) return A.riva; const D = F[q.k].diametroCm / 100, n = F[q.k].pali; return { t: A.fila[q.k] - 2.5, l: n > 1 ? (palo / (n - 1) - 0.5) * (A.larg - D) : 0 }; }
  if (q.tipo === "traverse") return { t: A.fila[q.k] - 2.5, l: 0 };
  if (q.tipo === "spalla") return f < SPALLA_CARICO - 1e-6 ? fianco(F.length - 1) : { t: A.L - 2.6, l: 0 };
  return "k" in q ? fianco(q.k) : A.riva;
}
/** passa per i punti dati (null = si salta); restituisce la strada fatta */
function avvicina(p: P2, tappe: (P2 | null)[], passo: number): number {
  let r = passo;
  for (const m of tappe) { if (!m || r <= 0) continue; const d = Math.hypot(m.t - p.t, m.l - p.l); if (d < 1e-6) continue; const k = Math.min(1, r / d); p.t += (m.t - p.t) * k; p.l += (m.l - p.l) * k; r -= d * k; if (k < 1) break; }
  return passo - r;
}
/** posto di lavoro dell'n-esimo operaio in questa fase */
function compito(A: AssePonte, q: Parte, f: number, n: number, quanti: number, andata: boolean, sec: number, carica: boolean, Z: P2 | null): P2 & { gesto: number; giro?: boolean } {
  const Y = A.piazza, w = A.larg / 2 - 0.45, da = "k" in q && q.k ? A.fila[q.k - 1] : 0, a = "k" in q ? A.fila[q.k] : A.L;
  const banco = (j: number) => ({ t: Y.t + 1.5 + (j % 2) * 1.6, l: Y.l + ((j >> 1) % 4) * 1.3 - 2, gesto: SCURE }); // squadrano sui cavalletti
  const punta = q.tipo === "piano" ? da + (a - da) * f - 0.7 : q.tipo === "parapetti" ? A.L * f - 0.5 : q.tipo === "rampe" ? -A.rampa * f : da - 0.8;
  const giro = (): P2 & { gesto: number; giro?: boolean } => { if (!carica) return banco(n); const m = n % 2 ? 0.45 : -0.45; return andata ? { t: Math.max(-A.rampa - 1, punta - 1.6), l: m, gesto: ZAPPA, giro: true } : { t: Y.t, l: Y.l - 1.5 + (n % CARICO_VISTO), gesto: ZAPPA, giro: true }; };
  switch (q.tipo) {
    case "tracciato": { const j = n % 8, x = ((n * 37) % 11) - 5; return j < 5 ? { t: Y.t + x * 0.9, l: Y.l + (((n * 23) % 9) - 4) * 1.1, gesto: ZAPPA } : { t: -1 - (j - 5) * 3, l: (n % 2 ? 1 : -1) * (A.larg / 2 + 0.6), gesto: ZAPPA }; }
    case "zattera": return n < 8 ? { t: A.riva.t + (n % 2 ? 2.6 : -2.6), l: A.riva.l + ((n >> 1) - 1.5) * 1.6, gesto: n % 3 ? ZAPPA : SCURE } : banco(n);
    case "spalla": { const da = A.fila[A.fila.length - 2] ?? 0; return n < A_BORDO && Z ? banco(n) : f < SPALLA_CARICO && Z && n < 12 ? (andata ? { t: Math.max(0, da - 2.4), l: Math.sign(Z.l || 1) * w * 0.8, gesto: ZAPPA, giro: true } : { t: Y.t + 4, l: Y.l + 3, gesto: ZAPPA, giro: true }) : banco(n); }
    case "rive": return n < 7 ? { t: -1.2 - (n % 2) * 0.9, l: (n / 6 - 0.5) * (A.larg + 1), gesto: ZAPPA } : n < 12 ? giro() : banco(n);
    case "collaudo": { const u = sec * 1.2 + n * 1.7, g = 2 * (A.L + 4), m = u % g; return { t: m < g / 2 ? m - 2 : g - m - 2, l: (n % 3 - 1) * w * 0.8, gesto: ZAPPA, giro: true }; }
    case "pali": case "traverse":
      if (Z) return n >= A_BORDO && n < 12 && q.tipo === "pali" && f < PALI_CARICO && Math.abs(Z.t - A.riva.t) < 1 ? (andata ? { t: Z.t - 1.9, l: Z.l + ((n % 4) - 1.5) * 1.2, gesto: ZAPPA, giro: true } : { t: Y.t - 3, l: Y.l + (n % 3) - 1, gesto: ZAPPA, giro: true }) : banco(n); // dal piazzale alla zattera
      if (n < 4) return { t: a - 0.9, l: (n / 3 - 0.5) * (A.larg + 0.8), gesto: ZAPPA }; return n < Math.max(6, quanti * 0.4) ? (carica && andata ? { t: Math.max(-1, da - 0.8), l: n % 2 ? 0.4 : -0.4, gesto: ZAPPA, giro: true } : { t: Y.t, l: Y.l + (n % 3) - 1, gesto: ZAPPA, giro: true }) : banco(n);
    default: return n < 4 ? { t: q.tipo === "rampe" ? punta : Math.max(-0.8, punta), l: (n / 3 - 0.5) * 2 * w, gesto: ZAPPA } : n < 10 ? giro() : banco(n);
  }
}
/** da che parte guarda chi lavora fermo: verso l'opera, o verso il tronco sul banco */
function guarda(A: AssePonte, q: Parte, f: number, u: P2, bordo: boolean): P2 {
  if (bordo) return { t: 1, l: 0 };
  if (q.tipo === "zattera" && Math.hypot(u.t - A.riva.t, u.l - A.riva.l) < 5) return { t: A.riva.t - u.t, l: 0 };
  if (Math.hypot(u.t - A.piazza.t, u.l - A.piazza.l) < 7) return { t: u.t > A.piazza.t + 2.3 ? -1 : 1, l: 0 };
  return { t: q.tipo === "rampe" && f > 0 ? -1 : 1, l: 0 };
}

/** i carichi per strada verso i piazzali, come le altre merci in viaggio. `usate` = persone già disegnate altrove */
export function viaggiCantieri(w: World, usate: Set<number>): TrasportoInfo[] {
  const P = w.ponti, e = w.economia, C = P?.dati.cantiere, out: TrasportoInfo[] = []; if (!P || !e || !C) return out;
  let gente: Abitante[] | null = null;
  for (const p of P.lista) {
    if (!p.viaggi?.length) continue;
    gente ??= elencaAbitanti(e); const posto = P.posto.get(p.id), liberi = gente.filter((a) => a.posto === posto && !usate.has(a.id)).reverse(); // gli ultimi della squadra
    p.viaggi.forEach((v) => {
      const carico = v.kg > 0 && w.tick < v.arriva, q = carico ? (w.tick - v.parte) / Math.max(1, v.arriva - v.parte) : 1 - (w.tick - v.arriva) / Math.max(1, v.torna - v.arriva), k = carico ? 1 : -1;
      const lung = (v.via.reduce((t, c, i) => t + (i ? Math.hypot(c[0] - v.via[i - 1][0], c[1] - v.via[i - 1][1]) : 0), 0) * w.cellCm) / 100;
      const visto = Math.min(1, (C.trasporto.velocitaMs[v.mezzo] * (v.arriva - v.parte)) / w.era.tickPerSecondo / Math.max(1, lung)), via = (dietro: number) => sullaVia(v.via, Math.max(0, Math.min(1, (q < 0.5 ? q * visto : 1 - (1 - q) * visto) - (k * dietro) / Math.max(1, lung))));
      const uno = (j: number, dietro: number) => { const s = via(dietro), a = liberi.shift(); if (a) usate.add(a.id); out.push({ posto: 1_000_000 + p.id * 4000 + (v.n % 1000) * 4 + j, persona: a?.id ?? 4_100_000_000 + p.id * 4000 + (v.n % 1000) * 4 + j, tipo: a?.tipo ?? 0, mezzo: v.mezzo, carico: carico && (!j || v.m === "pietra"), merce: j && v.m !== "pietra" ? "" : v.m === "legnoDuro" ? "tronchi" : v.m, kg: v.kg, x: s.x, y: s.y, dx: s.dx * k, dy: s.dy * k }); };
      uno(0, 0); if (v.mezzo === "persona" && v.m === "legnoDuro") uno(1, 3.4); // un tronco lo portano in due
      if (v.mezzo === "persona" && v.m === "pietra") for (const j of [1, 2]) uno(j, j * 2.2); // le pietre in fila, una ciascuno
    });
  }
  return out;
}
