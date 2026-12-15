// Movimento della fauna selvatica vicino alla telecamera, SOLO per il disegno: gira nel worker, non entra nel
// salvataggio né nell'impronta (come le greggi). Il nucleo (src/core/fauna.ts) dice quanti animali ci sono e dove
// vivono (campione() vicino alla telecamera, con un id stabile per animale); qui ognuno bruca e gira attorno al suo
// posto e scappa al trotto da chi si avvicina più della sua distanza di fuga, poi torna piano.
// Il branco di lupi, quando passa, gira lontano dalle persone attorno a un punto dato dal worker.
// Limite noto: linea dritta (niente percorsi), niente galoppo (si scappa al trotto delle clip).
import { Rng } from "../core/rng";
import { SPECIE_FAUNA, type CampioneFauna, type DatiFauna } from "../core/fauna";
import { AZIONE, type StatoMotoGreggi } from "./greggi_moto";

/** indice del lupo nello stato: dopo le specie della fauna (stesso ordine di FAUNA_DISEGNO in src/render/animali.ts) */
export const SPECIE_LUPO = SPECIE_FAUNA.length;
const SECONDI_TICK = 0.1;
const GIRO_M = 15;            // si gira entro 15 m dal proprio posto

interface Selvatico { id: number; sp: number; casaX: number; casaY: number; x: number; y: number; dir: number; tx: number; ty: number; azione: number; attesa: number; fugge: boolean }
export interface Persone { n: number; x: Float32Array; y: Float32Array }

export class MotoFauna {
  private animali = new Map<number, Selvatico>();
  private rng = new Rng(0xfa0a);
  private passo: number[]; private fuga: number[]; private fugaCelle: number[];

  constructor(private size: number, private cellaM: number, dati: DatiFauna) {
    const sp = [...SPECIE_FAUNA.map((k) => dati.specie[k]), dati.lupi];
    this.passo = sp.map((s) => (s.passoMs * SECONDI_TICK) / cellaM);
    this.fuga = sp.map((s) => (s.fugaMs * SECONDI_TICK) / cellaM);
    this.fugaCelle = sp.map((s) => s.fugaM / cellaM);
  }

  /**
   * Nuovo campione dal nucleo (quando la telecamera si sposta o passa un mese). Chi c'era resta dov'è, i nuovi
   * compaiono al loro posto, chi non c'è più sparisce. lupi: posto del branco (celle) e quanti, o null.
   */
  imposta(c: CampioneFauna, lupi: { x: number; y: number; n: number } | null) {
    const visti = new Set<number>();
    for (let i = 0; i < c.n; i++) {
      const id = c.id[i]; visti.add(id);
      const a = this.animali.get(id);
      if (a) { a.casaX = c.x[i]; a.casaY = c.y[i]; continue; }
      this.animali.set(id, this.nuovo(id, c.specie[i], c.x[i], c.y[i]));
    }
    if (lupi) for (let k = 0; k < lupi.n; k++) {
      const id = 0x7f000000 + k; visti.add(id);
      const a = this.animali.get(id);
      if (a) { a.casaX = lupi.x; a.casaY = lupi.y; }
      else this.animali.set(id, this.nuovo(id, SPECIE_LUPO, lupi.x + (k - lupi.n / 2) * 1.5, lupi.y + (k % 2) * 2));
    }
    for (const id of [...this.animali.keys()]) if (!visti.has(id)) this.animali.delete(id);
  }

  private nuovo(id: number, sp: number, x: number, y: number): Selvatico {
    return { id, sp, casaX: x, casaY: y, x, y, dir: this.casuale() * 6.283, tx: x, ty: y, azione: AZIONE.pascolo, attesa: this.rng.int(200), fugge: false };
  }

  /** un tick (0,1 s): persone = posizioni in celle di chi cammina nel mondo (abitanti, soldati) */
  tick(persone: Persone) {
    const giro = GIRO_M / this.cellaM;
    for (const a of this.animali.values()) {
      // la persona più vicina
      let px = 0, py = 0, d2 = Infinity;
      for (let i = 0; i < persone.n; i++) {
        const dx = persone.x[i] - a.x, dy = persone.y[i] - a.y, q = dx * dx + dy * dy;
        if (q < d2) { d2 = q; px = persone.x[i]; py = persone.y[i]; }
      }
      const fuga = this.fugaCelle[a.sp], d = Math.sqrt(d2);
      if (d < fuga) {
        // scappa dalla parte opposta, un po' oltre la distanza di fuga
        const ux = d > 1e-3 ? (a.x - px) / d : 1, uy = d > 1e-3 ? (a.y - py) / d : 0;
        a.tx = this.dentro(a.x + ux * fuga * 0.8); a.ty = this.dentro(a.y + uy * fuga * 0.8);
        a.azione = AZIONE.trotto; a.fugge = true;
      } else if (a.fugge && d > fuga * 1.3) {
        a.fugge = false; a.azione = AZIONE.fermo; a.attesa = 50 + this.rng.int(100); // si ferma a guardare
      }
      if (a.azione === AZIONE.passo || a.azione === AZIONE.trotto) {
        const v = a.azione === AZIONE.trotto ? this.fuga[a.sp] : this.passo[a.sp];
        const dx = a.tx - a.x, dy = a.ty - a.y, l = Math.hypot(dx, dy);
        if (l <= v) {
          a.x = a.tx; a.y = a.ty;
          if (!a.fugge) { a.azione = this.casuale() < 0.7 ? AZIONE.pascolo : AZIONE.fermo; a.attesa = 60 + this.rng.int(300); }
          else { a.azione = AZIONE.fermo; a.attesa = 20; }
        } else { a.x += (dx / l) * v; a.y += (dy / l) * v; a.dir = Math.atan2(dx, dy); }
      } else if (--a.attesa <= 0) {
        // nuovo punto attorno a casa (chi è scappato lontano ci torna piano)
        const ang = this.casuale() * 6.283, rr = giro * Math.sqrt(this.casuale());
        a.tx = this.dentro(a.casaX + Math.cos(ang) * rr); a.ty = this.dentro(a.casaY + Math.sin(ang) * rr);
        a.azione = AZIONE.passo;
      }
    }
  }

  stato(): StatoMotoGreggi {
    const n = this.animali.size;
    const s: StatoMotoGreggi = { n, cellaM: this.cellaM, specie: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), dir: new Float32Array(n), azione: new Uint8Array(n) };
    let i = 0;
    for (const a of this.animali.values()) { s.specie[i] = a.sp; s.x[i] = a.x; s.y[i] = a.y; s.dir[i] = a.dir; s.azione[i] = a.azione; i++; }
    return s;
  }

  private dentro(v: number): number { return Math.max(0, Math.min(this.size - 1, v)); }
  private casuale(): number { return this.rng.int(1_000_000) / 1_000_000; }
}
