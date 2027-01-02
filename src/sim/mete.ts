// Dal nucleo alla folla: per ogni abitante, dove deve stare e cosa si deve vedere mentre lavora.
// Regola (richiesta utente 2026-12-22): ogni lavoro assegnato ha le sue persone visibili sul posto.
import { elencaAbitanti } from "../core/abitanti";
import type { Fase, Posto } from "../core/economy";
import { celleImpronta, impronta } from "../core/edifici";
import type { World } from "../core/world";
import type { MetaPersona } from "./nav";
import { cellaDelPasso, PASSI, passoAttivo } from "./officine";

/** figura (render/abitanti.ts): 0 nessuna, 1 campo, 2 bosco, 3 pascolo */
const MESTIERE: Record<Posto["tipo"], number> = { campo: 1, fieno: 1, coltura: 1, bosco: 2, pascolo: 3, cantiere: 0, bottega: 0, traghetto: 0, acqua: 0 };
/** gesto (render/abitanti.ts): 0 zappa o scavo, 1 semina, 2 falce, 3 scure */
const GESTO: Partial<Record<Fase, number>> = { semina: 1, mietitura: 2, fienagione: 2, raccoltaFrutti: 2, taglio: 3 };

/** posto finto di chi oggi è al mercato: non è un posto di lavoro dell'economia */
const POSTO_MERCATO = 1e9;
/** posto finto di chi va a prendere l'acqua, e gesto della brocca (render/abitanti.ts) */
const POSTO_ACQUA = 1e9 + 1;
export const GESTO_BROCCA = 20;
/** Il viaggio intero non sta nella giornata visibile: oltre questi metri metà della gente si vede alla fonte che riempie e si avvia,
 *  metà vicino a casa che arriva con la brocca. I tempi veri li ha già contati il nucleo (acqua_bere.ts). */
const TRATTO_ACQUA_M = 45;
/** acqua (mm) oltre cui non si sta in piedi asciutti: ci si ferma sull'orlo */
const ORLO_MM = 100;
/** pendenza oltre cui la folla non passa (nav.ts: 40 gradi, con un po' di margine) */
const RIPIDO = 0.68;

type Trasporto = { da: { x: number; z: number }; a: { x: number; z: number } };
/** Chi va per acqua oggi: per ogni famiglia le persone libere, prima donne e anziani, poi i bambini. */
function chiPrendeAcqua(w: World, tutti: ReturnType<typeof elencaAbitanti>, occupati: Set<number>, scena: (c: [number, number]) => { x: number; z: number }): Map<number, { merce: Trasporto; celle: Int32Array; luogo: number }> {
  const e = w.economia!, A = e.acqua, out = new Map<number, { merce: Trasporto; celle: Int32Array; luogo: number }>(); if (!A) return out;
  const S = w.size, cm = w.cellCm / 100, punti = new Map(w.puntiAcqua().map((p) => [p.chiave, p])), perFam = new Map<number, typeof tutti>();
  for (const a of tutti) { const l = perFam.get(a.famiglia); if (l) l.push(a); else perFam.set(a.famiglia, [a]); }
  // terra comoda: asciutta e non troppo ripida (la folla non sale le scarpate)
  const H = w.height, W = w.water, P = 4, dolce = (x: number, y: number) => {
    if (x < P || y < P || x >= S - P || y >= S - P) return false; const i = y * S + x, lim = RIPIDO * P * w.cellCm;
    return W[i] < ORLO_MM && [P, -P, P * S, -P * S].every((d) => Math.abs(H[i + d] - H[i]) <= lim && W[i + d] < 300);
  };
  const intorno = (x: number, y: number) => { const o: number[] = []; for (let b = y - 2; b <= y + 2; b++) for (let a = x - 2; a <= x + 2; a++) if (a >= 0 && b >= 0 && a < S && b < S && W[b * S + a] < ORLO_MM) o.push(b * S + a); return Int32Array.from(o); };
  /** la cella comoda più vicina a un punto */
  const comoda = (x: number, y: number): [number, number] => { for (let r = 0; r <= 40; r += 2) for (let k = 0; k < Math.max(1, r * 2); k++) { const t = (k / Math.max(1, r * 2)) * Math.PI * 2, a = Math.round(x + r * Math.cos(t)), b = Math.round(y + r * Math.sin(t)); if (dolce(a, b)) return [a, b]; } return [x, y]; };
  /** il pezzo di strada che si vede: da un punto, il più possibile verso la meta, girando dove è ripido */
  const pezzo = (da: [number, number], verso: [number, number]): [number, number] => {
    const t0 = Math.atan2(verso[1] - da[1], verso[0] - da[0]);
    for (const L of [TRATTO_ACQUA_M, TRATTO_ACQUA_M * 0.6, TRATTO_ACQUA_M * 0.35]) for (let k = 0; k < 12; k++) {
      const t = t0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8), n = Math.round(L / cm); let ok = true;
      for (let d = 2; d <= n && ok; d += 2) ok = dolce(Math.round(da[0] + d * Math.cos(t)), Math.round(da[1] + d * Math.sin(t)));
      if (ok) return [Math.round(da[0] + n * Math.cos(t)), Math.round(da[1] + n * Math.sin(t))];
    }
    return da;
  };
  const orli = new Map<string, [number, number]>();
  for (const [fam, q] of A.famiglie) {
    const casa = e.case.get(fam), p = q.prese[0] && punti.get(q.prese[0].chiave), c = casa && p?.cella(casa); if (!casa || !c) continue;
    const qui: [number, number] = [casa.x, casa.y], chiave = `${c[0]},${c[1]}`; let orlo = orli.get(chiave);
    if (!orlo) { // sull'orlo della polla, dal lato del villaggio
      const L = Math.hypot(qui[0] - c[0], qui[1] - c[1]), via = (k: number): [number, number] => [Math.round(c[0] + ((qui[0] - c[0]) * k) / Math.max(1, L)), Math.round(c[1] + ((qui[1] - c[1]) * k) / Math.max(1, L))];
      let k = 0; while (k < L - 3 && W[via(k)[1] * S + via(k)[0]] >= ORLO_MM) k++;
      orli.set(chiave, orlo = p!.tipo === "pozzo" || p!.tipo === "cisterna" ? via(Math.min(2, L)).map(Math.round) as [number, number] : comoda(...via(k)));
    }
    const lontano = Math.hypot(qui[0] - orlo[0], qui[1] - orlo[1]) * cm > TRATTO_ACQUA_M * 1.5;
    const ordine = (a: (typeof tutti)[number]) => [2, 0, 1, 3][a.tipo] ?? 3;
    const liberi = (perFam.get(fam) ?? []).filter((a) => a.posto <= 0 && !a.diretto && !a.ripara && !occupati.has(a.id)).sort((a, b) => ordine(a) - ordine(b) || a.id - b.id);
    liberi.slice(0, q.ore > 1.5 && liberi.length > 2 ? 2 : 1).forEach((a, k) => {
      const allaFonte = lontano && (fam + k) % 2 === 0, da = lontano && !allaFonte ? pezzo(qui, orlo!) : orlo!, ad = allaFonte ? pezzo(orlo!, qui) : qui, sosta = allaFonte ? orlo! : qui, celle = intorno(sosta[0], sosta[1]);
      if (celle.length) out.set(a.id, { merce: { da: scena(da), a: scena(ad) }, celle, luogo: allaFonte ? 1 : 2 });
    });
  }
  return out;
}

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
  const scale = w.edifici?.scale(w.mondoEdifici()), viaDi = new Map<number, number[]>(); // chi abita sopra il terreno sale dalla sua scala, chi abita nella roccia passa dal cortile
  for (const b of w.edifici?.lista ?? []) { const s = b.famiglia !== undefined ? scale?.get(b.id) : undefined; if (s?.n || s?.tipo === "roccia") viaDi.set(b.famiglia!, s.via.flatMap(([x, y, q]) => [x * cm - half, q / 100, half - y * cm])); } // x, y interi = centro della cella, come nel disegno (terrain.toScene)
  const casaDi = (fam: number) => { const c = e.case.get(fam), via = viaDi.get(fam); return c ? { x: (c.x + 0.5) * cm - half, z: half - (c.y + 0.5) * cm, ...(via ? { via } : {}) } : null; };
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
  const acqua = chiPrendeAcqua(w, tutti, portano, scena);
  const tipoDi = (p: Posto) => (p.tipo === "bottega" && p.edificio !== undefined ? w.edifici?.lista.find((b) => b.id === p.edificio)?.tipo ?? "" : "");
  const passo = (p: Posto) => (tipoDi(p) ? passoAttivo(w, tipoDi(p)) : -2);
  const gestoBottega = (p: Posto) => PASSI[tipoDi(p)]?.[passo(p)]?.gesto;
  return tutti.map((a) => {
    const p = a.posto > 0 ? posti.get(a.posto) : undefined, casa = casaDi(a.famiglia);
    if (piazza && casa && portano.has(a.id)) {
      const c = piazza[(a.famiglia * 37) % piazza.length], banco = scena([c % w.size, Math.floor(c / w.size)]), andata = MK!.fase === "andata";
      return { id: a.id, tipo: a.tipo, posto: POSTO_MERCATO, luogo: andata ? 1 : 2, lavora: false, celle: piazza, casa, merce: andata ? { da: casa, a: banco } : { da: banco, a: casa } };
    }
    const q = acqua.get(a.id);
    if (q && casa) return { id: a.id, tipo: a.tipo, posto: POSTO_ACQUA, luogo: q.luogo, lavora: false, celle: q.celle, casa, merce: q.merce, gesto: GESTO_BROCCA };
    if (!p || !(p.zona || (p.tipo === "bottega" && celleDi(p, a.fase).campo))) return { id: a.id, tipo: a.tipo, posto: 0, lavora: !!a.ripara && !!casa, ripara: !!a.ripara && !!casa, celle: null, casa };
    const c = celleDi(p, a.fase);
    // trebbiatura con l'aia: finché ci sono covoni nel campo metà li porta, gli altri battono sull'aia
    const sullAia = !!c.aia && (p.covoniKg <= 0 || a.id % 2 === 0);
    return { id: a.id, tipo: a.tipo, posto: p.id, lavora: !!a.fase, celle: sullAia ? c.aia : c.campo, luogo: sullAia ? 1 : passo(p) + 2,
      ...(p.extraPonteM ? { ingresso: ingressoDi(p) } : {}), porta: a.fase === "taglio" && !(p.disbosca && p.debbio), casa, mestiere: MESTIERE[p.tipo], gesto: gestoBottega(p) ?? (a.fase ? GESTO[a.fase] ?? 0 : 0) };
  });
}
