// Acquaioli visibili (richiesta utente 2026-12-27): riempiono alla riva, caricano le bestie, salgono, versano nella cisterna e tornano.
// SOLO LETTURA: quanti sono, con quali animali e quanti litri lo decide il nucleo (World.giroAcquaioli). Qui il giro di ogni squadra
// esce dal tick, senza memoria: una partita ricaricata mostra lo stesso momento.
import { elencaAbitanti } from "../core/abitanti";
import { sullaVia } from "../core/trasporti";
import type { World } from "../core/world";
import type { TrasportoInfo } from "./officine";

/** gesti (render/pose_chiatta.ts) */
export const GESTO_ACQUA = { riempie: 10, carica: 11, versa: 12 } as const;
/** durata dei lavori da fermi, in tick (10 al secondo) */
const RIEMPIE = 130, CARICA = 70, VERSA = 120;
/** la strada intera non sta nella giornata visibile: si vedono gli ultimi metri verso la cisterna e i primi dalla riva, al passo vero */
const VISTO_M = 28;
const PASSO_MS = { persona: 1, asino: 1, bue: 0.7 };

const vie = new WeakMap<World, Map<string, [number, number][] | null>>();
export type Momento = "riempie" | "carica" | "sale" | "versa" | "scende";
/** a che punto del giro è una squadra: momento, quota 0..1 del momento, quota di strada (0 = cisterna, 1 = riva) */
export function momentoGiro(t: number, metri: number, passoMs: number, bestie: boolean): { momento: Momento; f: number; q: number } {
  const v = Math.min(0.5, VISTO_M / Math.max(1, metri)), cammina = Math.max(20, Math.round(((v * 2 * metri) / passoMs) * 10)), carica = bestie ? CARICA : 0, giro = RIEMPIE + carica + cammina + VERSA + cammina;
  let r = ((t % giro) + giro) % giro; const q = (f: number) => (f < 0.5 ? f * 2 * v : 1 - (1 - f) * 2 * v); // il tratto in mezzo si salta
  if (r < RIEMPIE) return { momento: "riempie", f: r / RIEMPIE, q: 1 }; r -= RIEMPIE;
  if (r < carica) return { momento: "carica", f: r / carica, q: 1 }; r -= carica;
  if (r < cammina) return { momento: "sale", f: r / cammina, q: 1 - q(r / cammina) }; r -= cammina;
  if (r < VERSA) return { momento: "versa", f: r / VERSA, q: 0 }; r -= VERSA;
  return { momento: "scende", f: r / cammina, q: q(r / cammina) };
}

export function acquaioli(w: World): TrasportoInfo[] {
  const e = w.economia, out: TrasportoInfo[] = [], md = w.momentoDelGiorno(); if (!e || !w.edifici || (md && md.momento !== "giorno" && md.momento !== "alba")) return out;
  const posti = e.posti.filter((p) => p.tipo === "acqua" && e.fasi.some((f) => f.posto === p.id)); if (!posti.length) return out;
  const gente = elencaAbitanti(e), cm = w.cellCm / 100, D = w.animali?.dati; let m = vie.get(w); if (!m) vie.set(w, (m = new Map()));
  for (const p of posti) {
    const k = `${p.id}:${p.fonte}:${e.passo}`; let via = m.get(k);
    if (via === undefined) { for (const c of [...m.keys()]) if (c.startsWith(`${p.id}:`)) m.delete(c); m.set(k, (via = w.viaAcquaioli(p))); }
    if (!via) continue;
    const metri = via.reduce((t, q, i) => t + (i ? Math.hypot(q[0] - via![i - 1][0], q[1] - via![i - 1][1]) : 0), 0) * cm, chi = gente.filter((a) => a.posto === p.id), S = w.animali?.assegnati.get(p.id);
    // squadre come nel conto del nucleo: file di asini, poi buoi con la slitta, poi chi porta a spalla
    let asini = (S?.asino ?? 0) + (w.animali?.cavalliDaSoma ? S?.cavallo ?? 0 : 0), buoi = S?.bue ?? 0; const fila = D?.soma.animaliPerPersona ?? 3;
    const squadre = chi.map((a) => { const n = Math.min(asini, fila); if (n) { asini -= n; return { a, asini: n, bue: false }; } if (buoi) { buoi--; return { a, asini: 0, bue: true }; } return { a, asini: 0, bue: false }; });
    squadre.forEach((s, i) => {
      const mezzo = s.bue ? "bue" : s.asini ? "asino" : "persona", M = momentoGiro(w.tick + Math.round((i / squadre.length) * 1100) + p.id * 37, metri, PASSO_MS[mezzo], mezzo !== "persona"), fermo = M.momento !== "sale" && M.momento !== "scende";
      const su = M.momento === "sale" || M.momento === "versa" ? -1 : 1, o = sullaVia(via!, M.q), verso = fermo ? (M.momento === "versa" ? -1 : 1) : su;
      // attorno alla cisterna e lungo la riva non stanno tutti nello stesso punto
      const lato = (((i * 5) % 7) - 3) * 0.9 / cm, dx = o.dx * verso, dy = o.dy * verso, sosta = M.q === 0 ? 2.2 / cm : 0, X = o.x + o.dx * sosta - dy * lato, Y = o.y + o.dy * sosta + dx * lato, carico = M.momento === "sale" || (M.momento === "versa" && M.f < 0.7) || (M.momento === "carica" && M.f > 0.5);
      const gesto = !fermo ? undefined : M.momento === "riempie" ? GESTO_ACQUA.riempie : M.momento === "carica" ? GESTO_ACQUA.carica : GESTO_ACQUA.versa, base = 2_000_000 + p.id * 1000 + i * 8;
      const riva = M.momento === "riempie" ? 2.4 / cm : 0; // per riempire scende fino all'acqua, le bestie aspettano dietro
      if (M.momento === "versa") { // in cerchio attorno alla bocca, rivolti dentro
        const a = Math.atan2(o.dy, o.dx) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.8, r = 1.6 / cm;
        out.push({ posto: base, persona: s.a.id, tipo: s.a.tipo, mezzo: "persona", carico: false, merce: "", kg: 0, x: o.x + Math.cos(a) * r, y: o.y + Math.sin(a) * r, dx: -Math.cos(a), dy: -Math.sin(a), gesto: GESTO_ACQUA.versa });
      } else out.push({ posto: base, persona: s.a.id, tipo: s.a.tipo, mezzo: "persona", carico: mezzo === "persona" && !fermo, merce: mezzo === "persona" && !fermo ? "acqua" : "", kg: 28, x: X + dx * riva, y: Y + dy * riva, dx, dy, ...(gesto ? { gesto } : {}) });
      const bestia = (j: number, mz: "asino" | "bue") => { const dietro = (mz === "bue" ? 4.6 : 1.6 + j * 2) / cm, f = fermo ? 1.4 / cm : 0.5 / cm; out.push({ posto: base + 1 + j, persona: 0, tipo: 0, mezzo: mz, carico: mz === "bue" || carico, merce: "acqua", kg: 60, x: X - dx * dietro - dy * f, y: Y - dy * dietro + dx * f, dx, dy, bestia: true, fermo }); };
      for (let j = 0; j < s.asini; j++) bestia(j, "asino"); if (s.bue) bestia(0, "bue");
    });
  }
  return out;
}
