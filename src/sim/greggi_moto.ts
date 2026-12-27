// Movimento dei singoli capi delle greggi, SOLO per il disegno: gira nel worker accanto al nucleo, non entra nel
// salvataggio né nell'impronta (come la folla di src/sim/nav.ts). Il nucleo (src/core/greggi.ts) decide quanti capi
// ci sono, dove pascolano e se stanno al recinto; qui ogni capo sceglie un punto vicino al "centro di pascolo" del suo
// gregge (che si sposta piano dentro la zona), ci cammina, bruca o sta fermo un po', poi ne sceglie un altro.
// Limite noto: il cammino è una linea dritta (niente ricerca del percorso): può attraversare fossi o pendii.
// Il fiume largo no (utente 2026-12-25): si passa su un ponte, o in barca a turni, quanti ne porta; gli altri aspettano a riva.
import type { PassoGreggi } from "../core/chiatte";
import { postoABordo } from "../core/traversata";
import { Rng } from "../core/rng";
import type { SpecieGregge } from "../core/greggi";

export const AZIONE = { fermo: 0, passo: 1, pascolo: 2, trotto: 4 } as const; // 3 = tiro (solo animali da lavoro)
export const SPECIE_MOTO: SpecieGregge[] = ["pecora", "capra", "maiale", "bue", "asino", "cavallo"];
/** i cani da pastore seguono il gregge: indice di specie nello stato subito dopo le specie delle greggi */
export const SPECIE_CANE = SPECIE_MOTO.length;
const CANE_MS = 0.42;   // trotto del modello del cane (velocita_ms della clip): i piedi non scivolano
const MAX_PER_GREGGE = 300;            // oltre, si disegnano 300 capi (il conto vero resta quello del nucleo)
const SECONDI_TICK = 0.1;

/** ciò che il worker riceve dal nucleo per ogni gregge */
export interface GreggeDaMuovere {
  id: number; specie: SpecieGregge; capi: number;
  celleZona: Int32Array | null;        // celle del pascolo (indici della griglia), null = nessuna zona
  recinto: [number, number];           // cella
  alPascolo: boolean;
  cani?: number;                       // cani da pastore del gregge
  /** cella d'acqua dove il gregge va a bere (World.acquaGregge) */ acqua?: [number, number];
  /** tick prima del rientro della gente in cui si parte per il riparo (chi deve passare il fiume parte prima) */ anticipo?: number;
}
export interface DatiMoto { velocitaMs: number; raggioM: number }

/** stato da mandare al disegno: posizioni in celle (float), direzione (radianti), azione, specie */
export interface StatoMotoGreggi {
  n: number; cellaM: number;
  specie: Uint8Array; x: Float32Array; y: Float32Array; dir: Float32Array; azione: Uint8Array;
  /** barche che stanno passando le greggi: quanto sono avanti (0 = riva a) */ barche?: { chiave: string; u: number }[];
  /** per ogni capo: indice+1 in barche se è a bordo, e dove (metri avanti e di lato) */ bordo?: Uint8Array; posto?: Float32Array;
}

interface Capo { x: number; y: number; dir: number; tx: number; ty: number; azione: number; attesa: number; /** sta passando il fiume */ via?: Via }
/** verso 1 = da a verso b; fx, fy = dove si va, di là */
interface Via { p: PassoVivo; verso: 1 | -1; fase: "va" | "coda" | "ponte" | "bordo"; fx: number; fy: number; posto: [number, number] }
interface PassoVivo extends PassoGreggi { /** 0 = riva a, 1 = riva b */ u: number; k: number; fase: "ferma" | "sale" | "va"; verso: 1 | -1; t: number; carico: Capo[]; attiva: boolean }
const TICK_SALE = 4, ATTESA_MAX = 60, CANI_CORSA = 3; // tick per salire; quanto si aspettano i lenti prima di partire mezzi vuoti
const GRANDI: SpecieGregge[] = ["bue", "asino", "cavallo"];
const liscio = (t: number) => t * t * (3 - 2 * t);
/** tick che servono a un gregge per tornare al riparo passando in barca: cammino di qua e di là, e tutte le corse, vuote comprese */
export const tickTraghetto = (capi: number, aCorsa: number, tick: number) => 1.4 * TICK_TRASFERIMENTO + Math.max(0, 2 * Math.ceil(capi / Math.max(1, aCorsa)) - 1) * (tick + TICK_SALE);
/** posti sulla barca, in metri dal mezzo [avanti, di lato]: file fitte, col posto per i traghettatori a prua e a poppa */
export function postiGregge(n: number, m: { lunga: number; larga: number }): [number, number][] {
  const L = Math.max(1, m.lunga - 3), W = Math.max(0.3, m.larga - 1), file = Math.max(1, Math.min(n, Math.ceil(Math.sqrt((n * W) / L)))), righe = Math.ceil(n / file);
  return Array.from({ length: n }, (_, i) => [righe > 1 ? L / 2 - (Math.floor(i / file) * L) / (righe - 1) : 0, file > 1 ? -W / 2 + ((i % file) * W) / (file - 1) : 0]);
}
interface GreggeMoto { g: GreggeDaMuovere; capi: Capo[]; cani: Capo[]; cx: number; cy: number; prossimoCentro: number; dentro: boolean; spinta: number; /** sta bevendo, o ci sta andando */ beve?: boolean }
/** tick (0,1 s) in cui il pastore porta il gregge dal pascolo al recinto o viceversa: la giornata simbolica dura ~3 min,
 *  quindi il trasferimento va compresso come il resto del tempo [semplificazione: corrono più del vero se il recinto è lontano] */
const TICK_TRASFERIMENTO = 120;
/** oltre questa distanza dal pascolo la bevuta non si disegna: correrebbero troppo [semplificazione] */
const BEVE_M = 260, TICK_BEVE = 220, RAGGIO_BEVE_M = 7;

export class MotoGreggi {
  private greggi = new Map<number, GreggeMoto>();
  private rng = new Rng(0x5eed);
  private t = 0;

  private passi = new Map<string, PassoVivo>(); private firmaPassi = "";
  /** riva = la terra di una cella (Sponde.di); assente = mondo senza fiumi */
  constructor(private size: number, private cellaM: number, private dati: Record<SpecieGregge, DatiMoto>, private riva: ((c: [number, number]) => number) | null = null) {}

  /** ponti e barche di oggi. Chi stava aspettando una barca che non c'è più resta dov'è. */
  impostaPassi(lista: PassoGreggi[]) {
    const f = JSON.stringify(lista); if (f === this.firmaPassi) return; this.firmaPassi = f;
    const prima = this.passi; this.passi = new Map(lista.map((p) => [p.chiave, Object.assign(prima.get(p.chiave) ?? { u: 0, k: 0, fase: "ferma" as const, verso: 1 as const, t: 0, carico: [], attiva: false }, p)]));
    for (const m of this.greggi.values()) for (const a of [...m.capi, ...m.cani]) if (a.via && !this.passi.has(a.via.p.chiave)) {
      if (a.via.fase === "bordo" || a.via.fase === "ponte") { const q = a.via.verso > 0 ? a.via.p.b : a.via.p.a; a.x = q[0]; a.y = q[1]; }
      delete a.via; a.azione = AZIONE.fermo; a.attesa = 50;
    }
  }
  private terra(x: number, y: number): number { return this.riva ? this.riva([Math.round(x), Math.round(y)]) : 0; }
  /** manda un capo in un punto: dritto se è sulla stessa riva, se no per il ponte o la barca più vicina. Falso = di là non si va. */
  private manda(a: Capo, x: number, y: number, azione: number): boolean {
    delete a.via; a.tx = x; a.ty = y; a.azione = azione;
    const r1 = this.terra(a.x, a.y), r2 = this.terra(x, y); if (!r1 || !r2 || r1 === r2) return true;
    let best: PassoVivo | null = null, verso: 1 | -1 = 1, d0 = Infinity;
    for (const p of this.passi.values()) {
      const ra = this.riva!(p.a), rb = this.riva!(p.b), v = ra === r1 && rb === r2 ? 1 : ra === r2 && rb === r1 ? -1 : 0; if (!v) continue;
      const q = v > 0 ? p.a : p.b, d = Math.hypot(q[0] - a.x, q[1] - a.y); if (d < d0) { d0 = d; best = p; verso = v; }
    }
    if (!best) { a.tx = a.x; a.ty = a.y; a.azione = AZIONE.fermo; a.attesa = 100; return false; }
    const [q, o] = verso > 0 ? [best.a, best.b] : [best.b, best.a], L = Math.hypot(o[0] - q[0], o[1] - q[1]) || 1, ux = (q[0] - o[0]) / L, uy = (q[1] - o[1]) / L;
    a.via = { p: best, verso, fase: "va", fx: x, fy: y, posto: [0, 0] }; a.tx = q[0]; a.ty = q[1];
    if (!best.ponte) { // si aspetta in un mucchio dietro l'approdo, senza occuparlo
      const m = (4 + this.casuale() * 9) / this.cellaM, l = ((this.casuale() < 0.5 ? -1 : 1) * (1 + this.casuale() * 5)) / this.cellaM, wx = q[0] + ux * m - uy * l, wy = q[1] + uy * m + ux * l;
      if (this.terra(wx, wy) === r1) { a.tx = wx; a.ty = wy; }
    }
    return true;
  }
  /** arrivato a un punto di passaggio: vero se il viaggio continua */
  private prosegue(a: Capo): boolean {
    const v = a.via; if (!v) return false;
    if (v.fase === "va") { if (v.p.ponte) { const o = v.verso > 0 ? v.p.b : v.p.a; v.fase = "ponte"; a.tx = o[0]; a.ty = o[1]; } else { v.fase = "coda"; a.azione = AZIONE.fermo; } return true; }
    if (v.fase === "ponte") { this.manda(a, v.fx, v.fy, a.azione); return true; }
    return true;
  }
  /** le barche: un gregge alla volta, quanti capi porta la barca; poi torna vuota a prendere gli altri */
  private traghetta() {
    const chi = new Map<PassoVivo, { m: GreggeMoto; a: Capo; cane: boolean }[]>();
    for (const m of this.greggi.values()) for (const [cane, l] of [[false, m.capi], [true, m.cani]] as const) for (const a of l) if (a.via && !a.via.p.ponte) { const v = chi.get(a.via.p); if (v) v.push({ m, a, cane }); else chi.set(a.via.p, [{ m, a, cane }]); }
    for (const p of this.passi.values()) {
      if (p.ponte) continue;
      const tutti = chi.get(p) ?? [], passo = 1 / Math.max(1, p.tick), da = (x: number) => (x < 0.5 ? 1 : -1);
      p.attiva = tutti.some((q) => q.a.via!.fase !== "va") || p.fase !== "ferma";
      if (!p.attiva) continue;
      if (p.fase === "ferma") {
        const pronti = tutti.filter((q) => q.a.via!.fase === "coda"); if (!pronti.length) continue;
        const qui = pronti.filter((q) => q.a.via!.verso === da(p.k)), primo = (qui.length ? qui : pronti)[0], v = primo.a.via!.verso;
        if (!qui.length) { p.k = Math.min(1, Math.max(0, p.k - v * passo)); p.u = liscio(p.k); p.t = 0; continue; } // vuota, a prendere chi aspetta
        const suoi = tutti.filter((q) => q.m === primo.m && q.a.via!.verso === v), arrivati = suoi.filter((q) => q.a.via!.fase === "coda"), cap = GRANDI.includes(primo.m.g.specie) ? p.grandi : p.capi;
        const bestie = arrivati.filter((q) => !q.cane).slice(0, cap), cani = arrivati.filter((q) => q.cane).slice(0, CANI_CORSA);
        if (bestie.length < Math.min(cap, suoi.filter((q) => !q.cane).length) && ++p.t < ATTESA_MAX) continue;
        const posti = GRANDI.includes(primo.m.g.specie) ? bestie.map((_, i) => postoABordo(i, bestie.length, true, p.misura)) : postiGregge(bestie.length, p.misura);
        bestie.forEach((q, i) => { q.a.via!.posto = posti[i]; }); cani.forEach((q, i) => { q.a.via!.posto = [-p.misura.lunga / 2 + 1 + i * 0.5, 0.35]; });
        p.carico = [...bestie, ...cani].map((q) => q.a); for (const a of p.carico) { a.via!.fase = "bordo"; a.azione = AZIONE.fermo; }
        p.fase = "sale"; p.verso = v; p.t = TICK_SALE;
      } else if (p.fase === "sale") { if (--p.t <= 0) p.fase = "va"; }
      else {
        p.k = Math.min(1, Math.max(0, p.k + p.verso * passo)); p.u = liscio(p.k);
        if (p.k === 0 || p.k === 1) { // scendono e vanno; la barca resta pronta di qua
          const q = p.k ? p.b : p.a; for (const a of p.carico) { const v = a.via!; a.x = q[0]; a.y = q[1]; this.manda(a, v.fx, v.fy, AZIONE.passo); }
          p.carico = []; p.fase = "ferma"; p.t = 0;
        }
      }
      const dir = Math.atan2(p.b[0] - p.a[0], p.b[1] - p.a[1]);
      for (const a of p.carico) { a.x = p.a[0] + (p.b[0] - p.a[0]) * p.u; a.y = p.a[1] + (p.b[1] - p.a[1]) * p.u; a.dir = dir + (p.verso < 0 ? Math.PI : 0); }
    }
  }
  /** toglie un capo che non c'è più */
  private via(l: Capo[]) { const a = l.pop(); if (a?.via) a.via.p.carico = a.via.p.carico.filter((q) => q !== a); }

  /** aggiorna l'elenco delle greggi (dopo ogni passo del nucleo): aggiunge o toglie capi, cambia zona e recinto */
  imposta(lista: GreggeDaMuovere[]) {
    const visti = new Set<number>();
    for (const g of lista) {
      visti.add(g.id);
      let m = this.greggi.get(g.id);
      if (!m) { m = { g, capi: [], cani: [], cx: g.recinto[0], cy: g.recinto[1], prossimoCentro: 0, dentro: false, spinta: 0 }; this.greggi.set(g.id, m); }
      const cambiaPosto = m.g.alPascolo !== g.alPascolo || m.g.celleZona !== g.celleZona;
      m.g = g;
      if (cambiaPosto) m.prossimoCentro = 0;
      const voluti = Math.min(MAX_PER_GREGGE, g.capi);
      while (m.capi.length > voluti) this.via(m.capi);
      while (m.capi.length < voluti) {
        // i nuovi nascono accanto a un capo esistente, o al recinto
        // al primo arrivo al pascolo nascono già nella zona (non ore di cammino dal recinto lontano)
        const v = m.capi.length ? m.capi[this.rng.int(m.capi.length)] : null;
        let bx = g.recinto[0], by = g.recinto[1];
        if (v) { bx = v.x; by = v.y; }
        else if (g.alPascolo && g.celleZona && g.celleZona.length) { const c = g.celleZona[this.rng.int(g.celleZona.length)]; bx = c % this.size; by = Math.floor(c / this.size); m.cx = bx; m.cy = by; }
        const x = bx + this.casuale() * 2 - 1, y = by + this.casuale() * 2 - 1;
        m.capi.push({ x, y, dir: this.casuale() * 6.283, tx: x, ty: y, azione: AZIONE.fermo, attesa: this.rng.int(50) });
      }
      // cani: nascono accanto al gregge
      const nc = Math.min(20, Math.max(0, g.cani ?? 0));
      while (m.cani.length > nc) this.via(m.cani);
      while (m.cani.length < nc) {
        const v = m.capi.length ? m.capi[this.rng.int(m.capi.length)] : null;
        const x = (v ? v.x : m.cx) + this.casuale() * 4 - 2, y = (v ? v.y : m.cy) + this.casuale() * 4 - 2;
        m.cani.push({ x, y, dir: this.casuale() * 6.283, tx: x, ty: y, azione: AZIONE.fermo, attesa: this.rng.int(30) });
      }
    }
    for (const id of [...this.greggi.keys()]) if (!visti.has(id)) this.greggi.delete(id);
  }

  /** un tick del worker (0,1 s di gioco). notte = dalla sera all'alba i pastori tengono le bestie nel recinto (utente 2026-12-22); mancano = tick alla sera */
  tick(sera = false, mancano = Infinity) {
    this.t++; if (this.passi.size) this.traghetta();
    for (const m of this.greggi.values()) {
      const d = this.dati[m.g.specie], notte = sera || mancano <= (m.g.anticipo ?? 0);
      const raggio = d.raggioM / this.cellaM;
      const alPascolo = m.g.alPascolo && m.g.celleZona && m.g.celleZona.length > 0;
      const pascolo = alPascolo && !notte;
      // cambio tra pascolo e recinto: tutti i capi partono insieme, alla velocità che serve per arrivare in tempo
      if (alPascolo && notte !== m.dentro) {
        m.dentro = notte; m.beve = false;
        if (notte) { m.cx = m.g.recinto[0]; m.cy = m.g.recinto[1]; } else { const c = m.g.celleZona![this.rng.int(m.g.celleZona!.length)]; m.cx = c % this.size; m.cy = Math.floor(c / this.size); }
        m.prossimoCentro = this.t + 600 + this.rng.int(600);
        let lontano = 0; for (const a of m.capi) lontano = Math.max(lontano, Math.hypot(a.x - m.cx, a.y - m.cy));
        m.spinta = lontano / TICK_TRASFERIMENTO;
        const rr0 = notte ? this.raggioRecinto(m) : raggio;
        for (const a of [...m.capi, ...m.cani]) {
          const ang = this.casuale() * 6.283, rr = rr0 * Math.sqrt(this.casuale());
          const x = Math.max(0, Math.min(this.size - 1, m.cx + Math.cos(ang) * rr)), y = Math.max(0, Math.min(this.size - 1, m.cy + Math.sin(ang) * rr));
          if (a.via?.fase === "bordo" || a.via?.fase === "ponte") { a.via.fx = x; a.via.fy = y; } else this.manda(a, x, y, m.cani.includes(a) ? AZIONE.trotto : AZIONE.passo);
        }
      }
      const passoCelle = Math.max((d.velocitaMs * SECONDI_TICK) / this.cellaM, m.spinta);
      // il centro del gregge: al pascolo si sposta su una cella della zona ogni ~1-2 minuti; altrimenti è il recinto
      if (this.t >= m.prossimoCentro) {
        const A = m.g.acqua, va = pascolo && !m.beve && !!A && Math.hypot(A[0] - m.cx, A[1] - m.cy) * this.cellaM <= BEVE_M && mancano > 900;
        if (va || m.beve) { // una volta sì e una no il pastore porta il gregge all'acqua, tutti insieme, e poi lo riporta
          m.beve = !!va; const c = va ? null : m.g.celleZona![this.rng.int(m.g.celleZona!.length)]; const q: [number, number] = va ? this.orlo(A!, [m.cx, m.cy]) : [c! % this.size, Math.floor(c! / this.size)];
          m.cx = q[0]; m.cy = q[1]; let lontano = 0; for (const a of m.capi) lontano = Math.max(lontano, Math.hypot(a.x - m.cx, a.y - m.cy)); m.spinta = lontano / TICK_BEVE;
          for (const a of [...m.capi, ...m.cani]) { if (a.via) continue; const t = this.casuale() * 6.283, l = (va ? RAGGIO_BEVE_M / this.cellaM + Math.sqrt(m.capi.length) * 0.25 : raggio) * Math.sqrt(this.casuale()); this.gira(m, a, m.cx + Math.cos(t) * l, m.cy + Math.sin(t) * l, m.cani.includes(a) ? AZIONE.trotto : AZIONE.passo); }
        } else if (pascolo) { const c = m.g.celleZona![this.rng.int(m.g.celleZona!.length)]; m.cx = c % this.size; m.cy = Math.floor(c / this.size); }
        else { m.cx = m.g.recinto[0]; m.cy = m.g.recinto[1]; }
        m.prossimoCentro = this.t + 600 + this.rng.int(600);
      }
      const r = m.beve ? RAGGIO_BEVE_M / this.cellaM + Math.sqrt(m.capi.length) * 0.25 : pascolo ? raggio : Math.min(raggio, this.raggioRecinto(m));
      for (const a of m.capi) {
        if (a.via?.fase === "coda" || a.via?.fase === "bordo") continue;
        if (a.azione === AZIONE.passo) {
          const dx = a.tx - a.x, dy = a.ty - a.y, l = Math.hypot(dx, dy);
          if (l <= passoCelle) { a.x = a.tx; a.y = a.ty; if (this.prosegue(a)) continue; a.azione = pascolo ? AZIONE.pascolo : AZIONE.fermo; a.attesa = notte ? 600 + this.rng.int(600) : 80 + this.rng.int(250); }
          else { a.x += (dx / l) * passoCelle; a.y += (dy / l) * passoCelle; a.dir = Math.atan2(dx, dy); }
        } else if (--a.attesa <= 0) {
          // nuovo punto vicino al centro del gregge (dentro un cerchio, più fitto al centro)
          const ang = this.casuale() * 6.283, rr = r * Math.sqrt(this.casuale());
          this.gira(m, a, m.cx + Math.cos(ang) * rr, m.cy + Math.sin(ang) * rr, AZIONE.passo);
        }
      }
      // cani: girano al bordo del gregge al trotto, si fermano poco a guardare
      const passoCane = Math.max((CANE_MS * SECONDI_TICK) / this.cellaM, m.spinta * 1.2);
      // a trasferimento finito si torna al passo normale
      if (m.spinta > 0 && m.capi.every((a) => a.azione !== AZIONE.passo && !a.via)) m.spinta = 0;
      for (const a of m.cani) {
        if (a.via?.fase === "coda" || a.via?.fase === "bordo") continue;
        if (a.azione === AZIONE.trotto) {
          const dx = a.tx - a.x, dy = a.ty - a.y, l = Math.hypot(dx, dy);
          if (l <= passoCane) { a.x = a.tx; a.y = a.ty; if (this.prosegue(a)) continue; a.azione = AZIONE.fermo; a.attesa = 30 + this.rng.int(120); }
          else { a.x += (dx / l) * passoCane; a.y += (dy / l) * passoCane; a.dir = Math.atan2(dx, dy); }
        } else if (--a.attesa <= 0) {
          const ang = this.casuale() * 6.283, rr = r * (0.9 + this.casuale() * 0.35);
          this.gira(m, a, m.cx + Math.cos(ang) * rr, m.cy + Math.sin(ang) * rr, AZIONE.trotto);
        }
      }
    }
  }

  /** due celle prima dell'acqua, dal lato da cui arriva il gregge */
  private orlo(a: [number, number], da: [number, number]): [number, number] { const L = Math.hypot(da[0] - a[0], da[1] - a[1]) || 1, k = Math.min(2, L); return [a[0] + ((da[0] - a[0]) / L) * k, a[1] + ((da[1] - a[1]) / L) * k]; }
  /** passo piccolo intorno al centro del gregge: mai nel fiume, e sull'altra riva solo se il centro è là */
  private gira(m: GreggeMoto, a: Capo, x: number, y: number, azione: number) {
    x = Math.max(0, Math.min(this.size - 1, x)); y = Math.max(0, Math.min(this.size - 1, y));
    if (this.riva) { const qui = this.terra(a.x, a.y), centro = this.terra(m.cx, m.cy); if (this.terra(x, y) !== (centro || qui)) { x = m.cx; y = m.cy; if (centro === qui && qui) { a.attesa = 40; return; } } }
    this.manda(a, x, y, azione);
  }
  /** una barca sta passando le greggi adesso? */
  get inBarca(): boolean { for (const p of this.passi.values()) if (p.attiva) return true; return false; }

  stato(): StatoMotoGreggi {
    let n = 0; for (const m of this.greggi.values()) n += m.capi.length + m.cani.length;
    const s: StatoMotoGreggi = { n, cellaM: this.cellaM, specie: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), dir: new Float32Array(n), azione: new Uint8Array(n) };
    const B = [...this.passi.values()].filter((p) => p.attiva); let i = 0;
    if (B.length) { s.barche = B.map((p) => ({ chiave: p.chiave, u: p.u })); s.bordo = new Uint8Array(n); s.posto = new Float32Array(n * 2); }
    const metti = (a: Capo) => { if (a.via?.fase === "bordo" && s.bordo) { s.bordo[i] = B.indexOf(a.via.p) + 1; s.posto!.set(a.via.posto, i * 2); } };
    for (const m of this.greggi.values()) {
      const sp = SPECIE_MOTO.indexOf(m.g.specie);
      for (const a of m.capi) { metti(a); s.specie[i] = sp; s.x[i] = a.x; s.y[i] = a.y; s.dir[i] = a.dir; s.azione[i] = a.azione; i++; }
      for (const a of m.cani) { metti(a); s.specie[i] = SPECIE_CANE; s.x[i] = a.x; s.y[i] = a.y; s.dir[i] = a.dir; s.azione[i] = a.azione; i++; }
    }
    return s;
  }

  /** raggio (celle) in cui i capi stanno stretti nel recinto: 1,5 m² a capo come lo stazzo per pecore e capre (data/edifici) */
  private raggioRecinto(m: GreggeMoto): number { return Math.max(2, Math.sqrt((m.capi.length * 1.5) / Math.PI) / this.cellaM); }

  private casuale(): number { return this.rng.int(1_000_000) / 1_000_000; }
}
