// Dal nucleo alla folla: per ogni abitante, dove deve stare e cosa si deve vedere mentre lavora.
// Regola (richiesta utente 2026-12-22): ogni lavoro assegnato ha le sue persone visibili sul posto.
import { elencaAbitanti } from "../core/abitanti";
import type { Fase, Posto } from "../core/economy";
import { celleImpronta, impronta } from "../core/edifici";
import type { World } from "../core/world";
import type { MetaPersona } from "./nav";
import { cellaDelPasso, PASSI, passoAttivo } from "./officine";

/** figura (render/abitanti.ts): 0 nessuna, 1 campo, 2 bosco, 3 pascolo */
const MESTIERE: Record<Posto["tipo"], number> = { campo: 1, fieno: 1, coltura: 1, bosco: 2, pascolo: 3, cantiere: 0, bottega: 0, traghetto: 0 };
/** gesto (render/abitanti.ts): 0 zappa o scavo, 1 semina, 2 falce, 3 scure */
const GESTO: Partial<Record<Fase, number>> = { semina: 1, mietitura: 2, fienagione: 2, raccoltaFrutti: 2, taglio: 3 };

/** posto finto di chi oggi è al mercato: non è un posto di lavoro dell'economia */
const POSTO_MERCATO = 1e9;

/** cambia quando la folla va aggiornata: assegnazioni, case, o il fronte di un cantiere di terra che avanza */
export function firmaMete(w: World): string {
  const e = w.economia!;
  let fronte = 0;
  for (const k of w.cantieri.values()) fronte += Math.floor(k.fatte / 100);
  const ora = e.filiera?.trasporti && w.edifici?.lista.some((b) => PASSI[b.tipo]) ? Math.floor(w.momentoDelGiorno()?.ora ?? 0) : 0; // col passare delle ore si passa al passo dopo
  return `${e.mercato?.fase ?? ""}:${w.ponti?.versione ?? 0}.${w.chiatte?.versione ?? 0}:${e.passo}:${e.revisione}:${e.case.size}:${e.posti.length}:${[...e.diretti].join(",")}:${e.famiglie.length}:${fronte}:${ora}`;
}

/** cella dell'aia dove si batte il grano di questo campo, se l'aia ha già covoni */
function celleAia(w: World, p: Posto): Int32Array | null {
  const e = w.economia!, A = e.aiaDi(p), E = w.edifici, ed = A && E?.lista.find((b) => b.id === A.id);
  if (!A || !E || !ed || !(A.covoni.farro + A.covoni.fave > 0 || A.aiata)) return null;
  return Int32Array.from(celleImpronta(impronta(E.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot), w.size));
}

const chiHaCelle = new WeakMap<World, Map<string, { passo: number; celle: Int32Array | null }>>();
/** Botteghe senza zona disegnata: l'edificio, oppure all'aperto il posto adatto più vicino al villaggio
 *  (canne e argilla: canneto; carbone: bosco; minatori: via, fuori mappa). null = niente di adatto, si resta al villaggio. */
function celleBottega(w: World, p: Posto): Int32Array | null {
  const E = w.edifici, ed = p.edificio !== undefined ? E?.lista.find((b) => b.id === p.edificio) : undefined;
  if (E && ed && PASSI[ed.tipo]) {
    // accanto al passo che si fa a quest'ora (se no a quello che si fa tutto il giorno, o davanti all'edificio)
    const k = passoAttivo(w, ed.tipo), P = PASSI[ed.tipo], d = P[k] ?? P.find((q) => q.tipo === "lavoro") ?? P[0], [cx, cy] = cellaDelPasso(w, ed, d.pos), out: number[] = [];
    for (let y = Math.round(cy) - 1; y <= Math.round(cy) + 1; y++) for (let x = Math.round(cx) - 1; x <= Math.round(cx) + 1; x++) if (x >= 0 && y >= 0 && x < w.size && y < w.size) out.push(y * w.size + x);
    return Int32Array.from(out);
  }
  if (E && ed) return Int32Array.from(celleImpronta(impronta(E.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot), w.size));
  if (p.mestiere === "minatore") return null;
  const veg = p.mestiere === "raccoglitore" ? 4 : 3, passo = w.economia!.passo;
  let m = chiHaCelle.get(w); if (!m) chiHaCelle.set(w, m = new Map());
  const v = m.get(p.mestiere!);
  if (v && v.passo === passo) return v.celle;
  const S = w.size, T = w.economia!.dati.lavoro.trasporto, cm = w.cellCm / 100;
  const vx = Math.round(S / 2 + (T?.villaggioM[0] ?? 0) / cm), vy = Math.round(S / 2 - (T?.villaggioM[1] ?? 0) / cm);
  let best = -1, bd = Infinity;
  // pioggia e sole muovono la palude di qualche centimetro: il canneto resta dov'è, conta l'acqua di sempre finché la differenza è piccola
  const B = w.base.water, W = w.water, asciutto = (i: number) => w.opera[i] === 0 && (Math.abs(W[i] - B[i]) <= 60 ? B[i] : W[i]) < 200;
  const va = (i: number) => w.veg[i] === veg && asciutto(i);
  // ci si deve arrivare a piedi: scarta le strisce di canne chiuse dall'acqua
  const raggiungibile = (x: number, y: number) => {
    for (let dy = -8; dy <= 8; dy += 4) for (let dx = -8; dx <= 8; dx += 4) {
      const a = x + dx, b = y + dy;
      if (a < 0 || b < 0 || a >= S || b >= S || !asciutto(b * S + a)) return false;
    }
    return true;
  };
  for (let y = 0; y < S; y += 3) for (let x = 0, i = y * S; x < S; x += 3, i += 3) {
    const d = (x - vx) ** 2 + (y - vy) ** 2;
    if (d < bd && va(i) && raggiungibile(x, y)) { bd = d; best = i; }
  }
  const out: number[] = [];
  if (best >= 0) for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
    const x = (best % S) + dx, y = Math.floor(best / S) + dy;
    if (x >= 0 && y >= 0 && x < S && y < S && va(y * S + x)) out.push(y * S + x);
  }
  const celle = out.length ? Int32Array.from(out) : null;
  m.set(p.mestiere!, { passo, celle });
  return celle;
}

export function meteAbitanti(w: World): MetaPersona[] {
  const e = w.economia!, posti = new Map(e.posti.map((p) => [p.id, p]));
  const half = (w.size * w.cellCm) / 200, cm = w.cellCm / 100;
  const casaDi = (fam: number) => { const c = e.case.get(fam); return c ? { x: (c.x + 0.5) * cm - half, z: half - (c.y + 0.5) * cm } : null; };
  const scena = (c: [number, number]) => ({ x: (c[0] + 0.5) * cm - half, z: half - (c[1] + 0.5) * cm });
  const ingressi = new Map<number, { x: number; z: number } | null>();
  const ingressoDi = (p: Posto) => {
    if (!p.extraPonteM || !p.zona?.length) return null;
    let v = ingressi.get(p.id);
    if (v === undefined) {
      const x = p.zona.reduce((t, q) => t + q[0], 0) / p.zona.length, y = p.zona.reduce((t, q) => t + q[1], 0) / p.zona.length;
      const r = w.camminoDalVillaggio([Math.floor(x), Math.floor(y)]);
      ingressi.set(p.id, v = r?.ultimo ? scena(r.ultimo.extra !== undefined ? r.uscita! /* chiatta: si vede sbarcare */ : r.uscita === r.ultimo.a ? r.ultimo.b : r.ultimo.a) : null);
    }
    return v;
  };
  // le celle si calcolano una volta per posto, non per persona
  const celle = new Map<number, { campo: Int32Array | null; aia: Int32Array | null }>();
  const celleDi = (p: Posto, fase: Fase | null) => {
    let c = celle.get(p.id);
    if (!c) celle.set(p.id, c = { campo: p.tipo === "bottega" ? celleBottega(w, p) : (fase && w.celleFronte(p, fase)) ?? w.celleDelPosto(p), aia: fase === "trebbiatura" ? celleAia(w, p) : null });
    return c;
  };
  // giornata di mercato: chi ha merce fuori casa la porta ai banchi (o la riporta), al massimo due persone per famiglia, prima chi è libero
  const MK = e.mercato, mercato = MK?.fase ? w.mercatoComune() : null, tutti = elencaAbitanti(e).filter((a) => a.fase !== "traghetto"), /* chi traghetta sta sulla chiatta e dorme nella sua capanna: lo disegna src/render/chiatte.ts */  portano = new Set<number>();
  const piazza = mercato ? Int32Array.from(celleImpronta(impronta(w.edifici!.dati.edifici[mercato.tipo], mercato.x, mercato.y, mercato.rot), w.size)) : null;
  if (piazza) for (const [fam, merci] of MK!.banchi) {
    if (!fam || !Object.values(merci).some((q) => q >= 0.5)) continue;
    const voto = (a: (typeof tutti)[number]) => (a.posto > 0 ? 4 : 0) + (a.tipo === 2 ? 2 : 0) + (a.ripara ? 1 : 0);
    const suoi = tutti.filter((a) => a.famiglia === fam && a.tipo < 3).sort((a, b) => voto(a) - voto(b) || a.id - b.id);
    suoi.filter((a, k) => k === 0 || (k === 1 && a.posto <= 0)).forEach((a) => portano.add(a.id));
  }
  const tipoDi = (p: Posto) => (p.tipo === "bottega" && p.edificio !== undefined ? w.edifici?.lista.find((b) => b.id === p.edificio)?.tipo ?? "" : "");
  const passo = (p: Posto) => (tipoDi(p) ? passoAttivo(w, tipoDi(p)) : -2);
  const gestoBottega = (p: Posto) => PASSI[tipoDi(p)]?.[passo(p)]?.gesto;
  return tutti.map((a) => {
    const p = a.posto > 0 ? posti.get(a.posto) : undefined, casa = casaDi(a.famiglia);
    if (piazza && casa && portano.has(a.id)) {
      const c = piazza[(a.famiglia * 37) % piazza.length], banco = scena([c % w.size, Math.floor(c / w.size)]), andata = MK!.fase === "andata";
      return { id: a.id, tipo: a.tipo, posto: POSTO_MERCATO, luogo: andata ? 1 : 2, lavora: false, celle: piazza, casa, merce: andata ? { da: casa, a: banco } : { da: banco, a: casa } };
    }
    if (!p || !(p.zona || (p.tipo === "bottega" && celleDi(p, a.fase).campo))) return { id: a.id, tipo: a.tipo, posto: 0, lavora: !!a.ripara && !!casa, ripara: !!a.ripara && !!casa, celle: null, casa };
    const c = celleDi(p, a.fase);
    // trebbiatura con l'aia: finché ci sono covoni nel campo metà li porta, gli altri battono sull'aia
    const sullAia = !!c.aia && (p.covoniKg <= 0 || a.id % 2 === 0);
    return { id: a.id, tipo: a.tipo, posto: p.id, lavora: !!a.fase, celle: sullAia ? c.aia : c.campo, luogo: sullAia ? 1 : passo(p) + 2,
      ...(p.extraPonteM ? { ingresso: ingressoDi(p) } : {}), porta: a.fase === "taglio" && !(p.disbosca && p.debbio), casa, mestiere: MESTIERE[p.tipo], gesto: gestoBottega(p) ?? (a.fase ? GESTO[a.fase] ?? 0 : 0) };
  });
}
