// Movimento dei buoi, asini e cavalli al lavoro, SOLO per il disegno (come greggi_moto.ts: niente salvataggio né impronta).
// Il nucleo decide quanti animali sono su quale posto (src/core/animali_lavoro.ts) e la fase del posto (economia.fasi);
// qui ogni animale fa il gesto della fase: le coppie di buoi arano a solchi avanti e indietro nella zona, i buoi da
// traino e gli asini da basto vanno e tornano tra il posto e la catasta del villaggio, gli altri riposano sul posto.
// Limite noto: cammino in linea dritta (niente ricerca del percorso), come per le greggi.
import type { SpecieLavoro } from "../core/animali_lavoro";

/** codici fissati col thread animali (render): stato di ogni animale al lavoro */
export const STATO_LAVORO = { alPosto: 0, ara: 1, traina: 2, bastoCarico: 3, bastoVuoto: 4, riposo: 5 } as const;

/** un animale al lavoro, come lo vuole il disegno: posizione in celle (float), direzione in radianti */
export interface AnimaleAlLavoro { gregge: number; specie: SpecieLavoro; indice: number; posto: number; stato: number; x: number; y: number; dir: number }

/** ciò che il worker passa per ogni posto con animali */
export interface PostoConAnimali {
  posto: number;
  /** che lavoro c'è oggi: aratura, trasporto (taglio della legna), oppure niente */
  lavoro: "aratura" | "trasporto" | null;
  /** riquadro della zona del posto in celle [x0, y0, x1, y1] */
  riquadro: [number, number, number, number];
  squadra: Record<SpecieLavoro, number>;
  /** dove si porta il carico (cella): assente = la catasta del villaggio */
  meta?: [number, number];
}

const VEL_MS: Record<SpecieLavoro, number> = { bue: 0.7, asino: 1.1, cavallo: 1.4 }; // ≈ velocitaMh dei dati / 3600
const SECONDI_TICK = 0.1;

interface Moto { a: AnimaleAlLavoro; specie: SpecieLavoro; fase: number }

export class MotoLavoro {
  private animali: Moto[] = [];
  private posti: PostoConAnimali[] = [];

  /** gregge: id del primo gregge di ogni specie (gli animali al lavoro vengono da lì); catasta: cella dove si scarica */
  constructor(private cellaM: number, private gregge: Partial<Record<SpecieLavoro, number>>, private catasta: [number, number]) {}

  imposta(posti: PostoConAnimali[]) {
    const vecchi = new Map(this.animali.map((m) => [`${m.a.posto}:${m.specie}:${m.a.indice}`, m]));
    this.posti = posti;
    const nuovi: Moto[] = [], indice: Partial<Record<SpecieLavoro, number>> = {};
    for (const p of posti) {
      const [x0, y0, x1, y1] = p.riquadro, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      for (const sp of ["bue", "asino", "cavallo"] as SpecieLavoro[]) {
        for (let k = 0; k < p.squadra[sp]; k++) {
          const i = indice[sp] ?? 0; indice[sp] = i + 1;
          const v = vecchi.get(`${p.posto}:${sp}:${i}`);
          // gli animali già in giro tengono il loro punto; i nuovi partono dal centro del posto, un po' sparsi
          const a: AnimaleAlLavoro = v ? { ...v.a, posto: p.posto } : { gregge: this.gregge[sp] ?? 0, specie: sp, indice: i, posto: p.posto, stato: STATO_LAVORO.alPosto, x: cx + (k % 4) * 1.5, y: cy + Math.floor(k / 4) * 1.5, dir: 0 };
          a.gregge = this.gregge[sp] ?? 0; a.indice = i;
          nuovi.push({ a, specie: sp, fase: v?.fase ?? k * 0.37 });
        }
      }
    }
    this.animali = nuovi;
  }

  /** un tick: ogni animale fa un passo verso il punto della sua fase */
  tick() {
    const perPosto = new Map(this.posti.map((p) => [p.posto, p]));
    const [vx, vy] = this.catasta;
    for (const m of this.animali) {
      const p = perPosto.get(m.a.posto); if (!p) continue;
      const passo = (VEL_MS[m.specie] * SECONDI_TICK) / this.cellaM;
      const [x0, y0, x1, y1] = p.riquadro, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      let tx = cx, ty = cy, stato: number = STATO_LAVORO.riposo;
      if (p.lavoro === "aratura" && m.specie === "bue") {
        // solchi: la coppia va da un lato all'altro della zona, poi scende di un solco (2 m)
        const coppia = m.a.indice >> 1;
        const giro = Math.floor(m.fase), andata = giro % 2 === 0;
        tx = andata ? x1 : x0;
        ty = y0 + ((coppia * 6 + giro) % Math.max(1, y1 - y0 + 1)) + (m.a.indice & 1) * 0.8;
        stato = STATO_LAVORO.ara;
        if (Math.abs(m.a.x - tx) < passo * 1.5 && Math.abs(m.a.y - ty) < 1.5) m.fase = giro + 1;
        else if (Math.abs(m.a.y - ty) > 3 || m.a.x < x0 - 2 || m.a.x > x1 + 2) stato = STATO_LAVORO.alPosto;
      } else if (p.lavoro === "trasporto") {
        // fase pari: carica al posto e porta alla catasta; dispari: torna vuoto
        const carico = Math.floor(m.fase) % 2 === 0;
        [tx, ty] = carico ? p.meta ?? [vx, vy] : [cx, cy];
        stato = m.specie === "bue" ? (carico ? STATO_LAVORO.traina : STATO_LAVORO.alPosto) : carico ? STATO_LAVORO.bastoCarico : STATO_LAVORO.bastoVuoto;
        if (Math.hypot(m.a.x - tx, m.a.y - ty) < 2) m.fase = Math.floor(m.fase) + 1;
      } else if (Math.hypot(m.a.x - cx, m.a.y - cy) > 6) stato = STATO_LAVORO.alPosto;
      const dx = tx - m.a.x, dy = ty - m.a.y, d = Math.hypot(dx, dy);
      if (d > 0.5 && (stato !== STATO_LAVORO.riposo || d > 6)) {
        const s = Math.min(d, passo);
        m.a.x += (dx / d) * s; m.a.y += (dy / d) * s; m.a.dir = Math.atan2(dy, dx);
      }
      m.a.stato = stato;
    }
  }

  stato(): AnimaleAlLavoro[] { return this.animali.map((m) => ({ ...m.a })); }
}
