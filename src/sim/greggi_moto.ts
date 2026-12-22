// Movimento dei singoli capi delle greggi, SOLO per il disegno: gira nel worker accanto al nucleo, non entra nel
// salvataggio né nell'impronta (come la folla di src/sim/nav.ts). Il nucleo (src/core/greggi.ts) decide quanti capi
// ci sono, dove pascolano e se stanno al recinto; qui ogni capo sceglie un punto vicino al "centro di pascolo" del suo
// gregge (che si sposta piano dentro la zona), ci cammina, bruca o sta fermo un po', poi ne sceglie un altro.
// Limite noto: il cammino è una linea dritta (niente ricerca del percorso): può attraversare acqua o pendii.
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
}
export interface DatiMoto { velocitaMs: number; raggioM: number }

/** stato da mandare al disegno: posizioni in celle (float), direzione (radianti), azione, specie */
export interface StatoMotoGreggi {
  n: number; cellaM: number;
  specie: Uint8Array; x: Float32Array; y: Float32Array; dir: Float32Array; azione: Uint8Array;
}

interface Capo { x: number; y: number; dir: number; tx: number; ty: number; azione: number; attesa: number }
interface GreggeMoto { g: GreggeDaMuovere; capi: Capo[]; cani: Capo[]; cx: number; cy: number; prossimoCentro: number; dentro: boolean; spinta: number }
/** tick (0,1 s) in cui il pastore porta il gregge dal pascolo al recinto o viceversa: la giornata simbolica dura ~3 min,
 *  quindi il trasferimento va compresso come il resto del tempo [semplificazione: corrono più del vero se il recinto è lontano] */
const TICK_TRASFERIMENTO = 120;

export class MotoGreggi {
  private greggi = new Map<number, GreggeMoto>();
  private rng = new Rng(0x5eed);
  private t = 0;

  constructor(private size: number, private cellaM: number, private dati: Record<SpecieGregge, DatiMoto>) {}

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
      while (m.capi.length > voluti) m.capi.pop();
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
      while (m.cani.length > nc) m.cani.pop();
      while (m.cani.length < nc) {
        const v = m.capi.length ? m.capi[this.rng.int(m.capi.length)] : null;
        const x = (v ? v.x : m.cx) + this.casuale() * 4 - 2, y = (v ? v.y : m.cy) + this.casuale() * 4 - 2;
        m.cani.push({ x, y, dir: this.casuale() * 6.283, tx: x, ty: y, azione: AZIONE.fermo, attesa: this.rng.int(30) });
      }
    }
    for (const id of [...this.greggi.keys()]) if (!visti.has(id)) this.greggi.delete(id);
  }

  /** un tick del worker (0,1 s di gioco). notte = dalla sera all'alba i pastori tengono le bestie nel recinto (utente 2026-12-22) */
  tick(notte = false) {
    this.t++;
    for (const m of this.greggi.values()) {
      const d = this.dati[m.g.specie];
      const raggio = d.raggioM / this.cellaM;
      const alPascolo = m.g.alPascolo && m.g.celleZona && m.g.celleZona.length > 0;
      const pascolo = alPascolo && !notte;
      // cambio tra pascolo e recinto: tutti i capi partono insieme, alla velocità che serve per arrivare in tempo
      if (alPascolo && notte !== m.dentro) {
        m.dentro = notte;
        if (notte) { m.cx = m.g.recinto[0]; m.cy = m.g.recinto[1]; } else { const c = m.g.celleZona![this.rng.int(m.g.celleZona!.length)]; m.cx = c % this.size; m.cy = Math.floor(c / this.size); }
        m.prossimoCentro = this.t + 600 + this.rng.int(600);
        let lontano = 0; for (const a of m.capi) lontano = Math.max(lontano, Math.hypot(a.x - m.cx, a.y - m.cy));
        m.spinta = lontano / TICK_TRASFERIMENTO;
        const rr0 = notte ? this.raggioRecinto(m) : raggio;
        for (const a of [...m.capi, ...m.cani]) {
          const ang = this.casuale() * 6.283, rr = rr0 * Math.sqrt(this.casuale());
          a.tx = Math.max(0, Math.min(this.size - 1, m.cx + Math.cos(ang) * rr)); a.ty = Math.max(0, Math.min(this.size - 1, m.cy + Math.sin(ang) * rr));
          a.azione = m.cani.includes(a) ? AZIONE.trotto : AZIONE.passo;
        }
      }
      const passoCelle = Math.max((d.velocitaMs * SECONDI_TICK) / this.cellaM, m.spinta);
      // il centro del gregge: al pascolo si sposta su una cella della zona ogni ~1-2 minuti; altrimenti è il recinto
      if (this.t >= m.prossimoCentro) {
        if (pascolo) { const c = m.g.celleZona![this.rng.int(m.g.celleZona!.length)]; m.cx = c % this.size; m.cy = Math.floor(c / this.size); }
        else { m.cx = m.g.recinto[0]; m.cy = m.g.recinto[1]; }
        m.prossimoCentro = this.t + 600 + this.rng.int(600);
      }
      const r = pascolo ? raggio : Math.min(raggio, this.raggioRecinto(m));
      for (const a of m.capi) {
        if (a.azione === AZIONE.passo) {
          const dx = a.tx - a.x, dy = a.ty - a.y, l = Math.hypot(dx, dy);
          if (l <= passoCelle) { a.x = a.tx; a.y = a.ty; a.azione = pascolo ? AZIONE.pascolo : AZIONE.fermo; a.attesa = notte ? 600 + this.rng.int(600) : 80 + this.rng.int(250); }
          else { a.x += (dx / l) * passoCelle; a.y += (dy / l) * passoCelle; a.dir = Math.atan2(dx, dy); }
        } else if (--a.attesa <= 0) {
          // nuovo punto vicino al centro del gregge (dentro un cerchio, più fitto al centro)
          const ang = this.casuale() * 6.283, rr = r * Math.sqrt(this.casuale());
          a.tx = Math.max(0, Math.min(this.size - 1, m.cx + Math.cos(ang) * rr));
          a.ty = Math.max(0, Math.min(this.size - 1, m.cy + Math.sin(ang) * rr));
          a.azione = AZIONE.passo;
        }
      }
      // cani: girano al bordo del gregge al trotto, si fermano poco a guardare
      const passoCane = Math.max((CANE_MS * SECONDI_TICK) / this.cellaM, m.spinta * 1.2);
      // a trasferimento finito si torna al passo normale
      if (m.spinta > 0 && m.capi.every((a) => a.azione !== AZIONE.passo)) m.spinta = 0;
      for (const a of m.cani) {
        if (a.azione === AZIONE.trotto) {
          const dx = a.tx - a.x, dy = a.ty - a.y, l = Math.hypot(dx, dy);
          if (l <= passoCane) { a.x = a.tx; a.y = a.ty; a.azione = AZIONE.fermo; a.attesa = 30 + this.rng.int(120); }
          else { a.x += (dx / l) * passoCane; a.y += (dy / l) * passoCane; a.dir = Math.atan2(dx, dy); }
        } else if (--a.attesa <= 0) {
          const ang = this.casuale() * 6.283, rr = r * (0.9 + this.casuale() * 0.35);
          a.tx = Math.max(0, Math.min(this.size - 1, m.cx + Math.cos(ang) * rr));
          a.ty = Math.max(0, Math.min(this.size - 1, m.cy + Math.sin(ang) * rr));
          a.azione = AZIONE.trotto;
        }
      }
    }
  }

  stato(): StatoMotoGreggi {
    let n = 0; for (const m of this.greggi.values()) n += m.capi.length + m.cani.length;
    const s: StatoMotoGreggi = { n, cellaM: this.cellaM, specie: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), dir: new Float32Array(n), azione: new Uint8Array(n) };
    let i = 0;
    for (const m of this.greggi.values()) {
      const sp = SPECIE_MOTO.indexOf(m.g.specie);
      for (const a of m.capi) { s.specie[i] = sp; s.x[i] = a.x; s.y[i] = a.y; s.dir[i] = a.dir; s.azione[i] = a.azione; i++; }
      for (const a of m.cani) { s.specie[i] = SPECIE_CANE; s.x[i] = a.x; s.y[i] = a.y; s.dir[i] = a.dir; s.azione[i] = a.azione; i++; }
    }
    return s;
  }

  /** raggio (celle) in cui i capi stanno stretti nel recinto: 1,5 m² a capo come lo stazzo per pecore e capre (data/edifici) */
  private raggioRecinto(m: GreggeMoto): number { return Math.max(2, Math.sqrt((m.capi.length * 1.5) / Math.PI) / this.cellaM); }

  private casuale(): number { return this.rng.int(1_000_000) / 1_000_000; }
}
