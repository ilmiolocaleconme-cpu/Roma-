// Dal nucleo al disegno: a che punto è ogni produzione e chi sta portando le merci. SOLO LETTURA: qui non si calcola niente
// dell'economia. Quantità, attese, piazzali e viaggi vengono da Filiera e Trasporti; si aggiunge soltanto quale passo mostrare
// a quest'ora della giornata simbolica. Se il disegno non c'è, i conti del gioco sono identici.
import passiEtaRegia from "../../data/officine/eta_regia.json";
import { elencaAbitanti } from "../core/abitanti";
import type { Posto } from "../core/economy";
import { impronta, type Edificio } from "../core/edifici";
import { sullaVia, type MezzoVisto } from "../core/trasporti";
import type { World } from "../core/world";

export interface PassoDati { nome: string; tipo: "scorta" | "lavoro" | "attesa" | "uscita"; pos: [number, number]; ore?: [number, number]; merci?: string[]; pieno?: number; gesto?: number; fuoco?: number; fumo?: number }
export const PASSI: Record<string, PassoDati[]> = Object.fromEntries(Object.entries(passiEtaRegia).filter((v) => Array.isArray(v[1]))) as unknown as Record<string, PassoDati[]>;

/** q = quanto è pieno (0..1); attivo = si sta facendo adesso; testo = quantità vera */
export interface PassoInfo { nome: string; q: number; attivo: boolean; testo: string }
export interface OfficinaInfo { ed: number; tipo: string; x: number; y: number; rot: number; passi: PassoInfo[]; /** gradini di scavo (cave) */ scavo?: number; /** avviso per la scheda: viaggio in corso */ viaggio?: string }
export interface TrasportoInfo { posto: number; persona: number; tipo: number; mezzo: MezzoVisto; carico: boolean; merce: string; kg: number; x: number; y: number; dx: number; dy: number;
  /** quello che fa da fermo (render/pose_chiatta.ts) */ gesto?: number; /** solo l'animale: la persona è una voce a parte */ bestia?: boolean; /** l'animale sta fermo */ fermo?: boolean }

/** ora della giornata simbolica, o null se non si lavora (sera, notte) */
function oraDiLavoro(w: World): number | null { const m = w.momentoDelGiorno(); return !m ? 12 : m.momento === "giorno" || m.momento === "alba" ? m.ora : null; }
/** passo di lavoro da mostrare a quest'ora; -1 = nessuno */
export function passoAttivo(w: World, tipo: string): number {
  const o = oraDiLavoro(w), P = PASSI[tipo];
  return o === null || !P ? -1 : P.findIndex((p) => p.tipo === "lavoro" && o >= p.ore![0] && o < p.ore![1]);
}
/** ha lavorato davvero nell'ultima giornata? (appena caricata la partita l'esito non c'è ancora: vale chi è assegnato) */
const alLavoro = (w: World, p: Posto) => { const e = w.economia!, es = e.filiera?.esiti.get(p.id); return es ? es.ricette.length > 0 : e.assegnati.some((a) => a.posto === p.id && a.n > 0); };

/** celle attorno a un passo (metri dal centro dell'edificio, col suo giro) */
export function cellaDelPasso(w: World, b: Pick<Edificio, "tipo" | "x" | "y" | "rot">, pos: [number, number]): [number, number] {
  const im = impronta(w.edifici!.dati.edifici[b.tipo], b.x, b.y, b.rot), m = w.cellCm / 100, a = (-b.rot * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
  return [im.x0 + (im.w - 1) / 2 + (pos[0] * c + pos[1] * s) / m, im.y0 + (im.h - 1) / 2 - (-pos[0] * s + pos[1] * c) / m];
}

function quantita(w: World, o: Record<string, number>): string {
  const M = w.era.mestieri!.merci;
  return Object.entries(o).filter(([, q]) => q >= 0.1).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m, q]) => `${(q < 10 ? Math.round(q * 10) / 10 : Math.round(q)).toLocaleString("it-IT")}${m === "vino" ? " litri di" : M[m]?.unita === "pezzi" ? "" : " kg di"} ${(M[m]?.nome ?? m).replace(/ \(.*\)/, "")}`).join(", ");
}

export function officine(w: World): OfficinaInfo[] {
  const e = w.economia, F = e?.filiera, E = w.edifici, out: OfficinaInfo[] = [];
  if (!e || !F || !E) return out;
  const ora = oraDiLavoro(w);
  for (const b of E.lista) {
    const P = PASSI[b.tipo]; if (!P || b.cantiere || b.stato <= 0 || E.inDemolizione(b.id)) continue;
    const p = e.posti.find((q) => q.tipo === "bottega" && q.edificio === b.id), lavora = !!p && alLavoro(w, p), k = lavora ? passoAttivo(w, b.tipo) : -1;
    const passi = P.map((d, i): PassoInfo => {
      if (d.tipo === "lavoro") {
        const q = !lavora || ora === null ? 0 : Math.min(1, Math.max(0, (ora - d.ore![0]) / (d.ore![1] - d.ore![0])));
        return { nome: d.nome, q, attivo: i === k, testo: "" };
      }
      const o: Record<string, number> = {};
      for (const m of d.merci!) o[m] = d.tipo === "scorta" ? F.disponibile(e, m)
        : d.tipo === "attesa" ? F.attese.reduce((t, a) => t + (p && a.posto === p.id && a.merce === m ? a.kg : 0), 0)
        : (p && F.trasporti.piazzali.get(p.id)?.[m]) || 0;
      const tot = Object.values(o).reduce((a, c) => a + c, 0);
      return { nome: d.nome, q: Math.min(1, tot / d.pieno!), attivo: d.tipo === "attesa" && tot > 0.01, testo: quantita(w, o) };
    });
    const v = p && F.trasporti.viaggi.find((q) => q.posto === p.id), sc = F.trasporti.scavo.get(b.id);
    out.push({ ed: b.id, tipo: b.tipo, x: b.x, y: b.y, rot: b.rot, passi, ...(sc ? { scavo: sc.livello } : {}),
      ...(v ? { viaggio: Object.keys(v.merci).length ? `In viaggio ${v.mezzo === "carro" ? "col carro" : v.mezzo === "asino" ? "con l'asino" : "a spalla"}: ${quantita(w, v.merci)}` : "Scaricato al deposito, si torna indietro" } : {}) });
  }
  return out;
}

/** chi porta: il primo lavorante della bottega (se è rimasta senza nessuno, una figura a parte) */
export function trasporti(w: World): TrasportoInfo[] {
  const e = w.economia, T = e?.filiera?.trasporti;
  if (!e || !T?.viaggi.length) return [];
  const gente = elencaAbitanti(e), D = e.filiera!.dati.trasporto!;
  return T.viaggi.map((v) => {
    const a = gente.find((q) => q.posto === v.posto), carico = w.tick < v.arriva;
    const q = carico ? (w.tick - v.parte) / Math.max(1, v.arriva - v.parte) : 1 - (w.tick - v.arriva) / Math.max(1, v.torna - v.arriva), k = carico ? 1 : -1;
    // strada lunga: si vede partire e poi arrivare al passo vero, il tratto in mezzo si salta (il tempo del viaggio resta quello del nucleo)
    const lung = v.via.reduce((t, p, i) => t + (i ? Math.hypot(p[0] - v.via[i - 1][0], p[1] - v.via[i - 1][1]) : 0), 0) * w.cellCm / 100;
    const visto = Math.min(1, (D.velocitaMs[v.mezzo] * (v.arriva - v.parte)) / w.era.tickPerSecondo / Math.max(1, lung)), s = sullaVia(v.via, q < 0.5 ? q * visto : 1 - (1 - q) * visto);
    const [merce, kg] = Object.entries(v.merci).sort((x, y) => T.peso(y[0]) * y[1] - T.peso(x[0]) * x[1])[0] ?? ["", 0];
    return { posto: v.posto, persona: a?.id ?? 4_000_000_000 + v.posto, tipo: a?.tipo ?? 0, mezzo: v.mezzo, carico, merce, kg, x: s.x, y: s.y, dx: s.dx * k, dy: s.dy * k };
  });
}
