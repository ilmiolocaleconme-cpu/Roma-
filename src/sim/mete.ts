// Dal nucleo alla folla: per ogni abitante, dove deve stare e cosa si deve vedere mentre lavora.
// Regola (richiesta utente 2026-12-22): ogni lavoro assegnato ha le sue persone visibili sul posto.
import { elencaAbitanti } from "../core/abitanti";
import type { Fase, Posto } from "../core/economy";
import { celleImpronta, impronta } from "../core/edifici";
import type { World } from "../core/world";
import type { MetaPersona } from "./nav";

/** figura (render/abitanti.ts): 0 nessuna, 1 campo, 2 bosco, 3 pascolo */
const MESTIERE: Record<Posto["tipo"], number> = { campo: 1, fieno: 1, coltura: 1, bosco: 2, pascolo: 3, cantiere: 0 };
/** gesto (render/abitanti.ts): 0 zappa o scavo, 1 semina, 2 falce, 3 scure */
const GESTO: Partial<Record<Fase, number>> = { semina: 1, mietitura: 2, fienagione: 2, raccoltaFrutti: 2, taglio: 3 };

/** cambia quando la folla va aggiornata: assegnazioni, case, o il fronte di un cantiere di terra che avanza */
export function firmaMete(w: World): string {
  const e = w.economia!;
  let fronte = 0;
  for (const k of w.cantieri.values()) fronte += Math.floor(k.fatte / 100);
  return `${e.passo}:${e.revisione}:${e.case.size}:${e.posti.length}:${[...e.diretti].join(",")}:${e.famiglie.length}:${fronte}`;
}

/** cella dell'aia dove si batte il grano di questo campo, se l'aia ha già covoni */
function celleAia(w: World, p: Posto): Int32Array | null {
  const e = w.economia!, A = e.aiaDi(p), E = w.edifici, ed = A && E?.lista.find((b) => b.id === A.id);
  if (!A || !E || !ed || !(A.covoni.farro + A.covoni.fave > 0 || A.aiata)) return null;
  return Int32Array.from(celleImpronta(impronta(E.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot), w.size));
}

export function meteAbitanti(w: World): MetaPersona[] {
  const e = w.economia!, posti = new Map(e.posti.map((p) => [p.id, p]));
  const half = (w.size * w.cellCm) / 200, cm = w.cellCm / 100;
  const casaDi = (fam: number) => { const c = e.case.get(fam); return c ? { x: (c.x + 0.5) * cm - half, z: half - (c.y + 0.5) * cm } : null; };
  // le celle si calcolano una volta per posto, non per persona
  const celle = new Map<number, { campo: Int32Array; aia: Int32Array | null }>();
  const celleDi = (p: Posto, fase: Fase | null) => {
    let c = celle.get(p.id);
    if (!c) celle.set(p.id, c = { campo: (fase && w.celleFronte(p, fase)) ?? w.celleDelPosto(p), aia: fase === "trebbiatura" ? celleAia(w, p) : null });
    return c;
  };
  return elencaAbitanti(e).map((a) => {
    const p = a.posto > 0 ? posti.get(a.posto) : undefined, casa = casaDi(a.famiglia);
    if (!p?.zona) return { id: a.id, tipo: a.tipo, posto: 0, lavora: !!a.ripara && !!casa, ripara: !!a.ripara && !!casa, celle: null, casa };
    const c = celleDi(p, a.fase);
    // trebbiatura con l'aia: finché ci sono covoni nel campo metà li porta, gli altri battono sull'aia
    const sullAia = !!c.aia && (p.covoniKg <= 0 || a.id % 2 === 0);
    return { id: a.id, tipo: a.tipo, posto: p.id, lavora: !!a.fase, celle: sullAia ? c.aia : c.campo, luogo: sullAia ? 1 : 0,
      porta: a.fase === "taglio" && !(p.disbosca && p.debbio), casa, mestiere: MESTIERE[p.tipo], gesto: a.fase ? GESTO[a.fase] ?? 0 : 0 };
  });
}
