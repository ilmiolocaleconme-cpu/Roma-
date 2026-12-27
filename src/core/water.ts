// Acqua naturale sulla griglia (fase 1). Solo numeri interi: stesso risultato su ogni dispositivo.
// Calcolo lento (ogni `tickPerPasso` tick) e solo nei riquadri dove qualcosa cambia.
// Il Tevere ha livello fissato dal calendario; fonti e evaporazione sono dati.
// Unità: quote in cm, acqua in mm (le pendenze dolci di un canale si misurano in millimetri per cella).
import { EraData } from "./era";

export interface Sorgente { nome: string; x: number; y: number; raggio: number; mmPerPasso: number; /** portata mese per mese, in % (gonfio d'inverno, un filo d'estate) */ mese?: number[] }
export interface AcqueData { sorgenti: Sorgente[] }

export const TILE = 50;
/** da quanto sotto il terreno di partenza (cm) una cella è uno scavo che raccoglie pioggia: più dei terrazzi dei campi */
const SCAVO_CM = 50;

/**
 * Canale scavato che collega due punti: l'acqua che lungo la griglia impiegherebbe giorni a
 * percorrerlo viaggia invece come portata (rete costruita del documento di progetto).
 * Presa e scarico si scambiano da soli: l'acqua va sempre dal lato più alto al più basso.
 */
export interface Canale {
  id: number;
  a: [number, number]; // primo punto (cella)
  b: [number, number]; // ultimo punto
  raggio: number; // celle intorno a presa e scarico
  fondoA: number; fondoB: number; // quota del fondo alle due estremità, cm
  larghezza: number; // celle
  pendenzaPerMille: number;
  /** bocca con botola attraverso una diga o un muro: passa anche se l'opera è più alta; ferma se chiusa */
  chiavica?: { aperta: boolean; cella: number; /** codice della botola chiusa (dipende dal materiale dell'opera) */ codice?: number; /** cella dell'uscita sull'altro fianco (solo terra) */ uscita?: number };
}

export class WaterSim {
  readonly tiles: number; // riquadri per lato
  readonly active: Uint8Array; // riquadri da calcolare al prossimo passo
  readonly river: Uint8Array; // 1 = cella del Tevere
  private riverTiles: number[] = [];
  private delta: Int32Array;
  private touched: number[] = [];
  private changed!: Uint8Array; // riquadri cambiati per la grafica
  private sub!: Uint8Array; // riquadri cambiati nel giro corrente: solo questi si ricalcolano al giro dopo
  /** riquadri·giri calcolati nell'ultimo passo (misura del lavoro) */
  lastWork = 0;
  lastActive = 0;
  readonly canali: Canale[] = [];
  /** acqua spostata dai canali nell'ultimo passo, in mm·cella */
  lastCanalFlow = 0;
  lastMs = 0; // durata dell'ultimo passo completo (somma dei suoi giri)
  tickMs = 0; // durata dell'ultimo giro
  private passMs = 0; private passWork = 0; private passCanalMs = 0; private passCanalFlow = 0;
  /** di cui nei canali */
  lastCanalMs = 0;
  riverLevel = 0;
  /** acqua tolta perché una cella superava il massimo che può contenere (65,535 m), in mm·cella.
   *  Non deve succedere in gioco normale: è contata e mostrata, mai persa in silenzio. */
  persaMm = 0;

  constructor(
    private size: number,
    private height: Int32Array,
    private water: Uint16Array,
    baseWater: Uint16Array,
    private era: EraData,
    private data: AcqueData,
    private cellCm = 200,
  ) {
    this.tiles = Math.ceil(size / TILE);
    this.active = new Uint8Array(this.tiles * this.tiles);
    this.changed = new Uint8Array(this.tiles * this.tiles);
    this.sub = new Uint8Array(this.tiles * this.tiles);
    this.river = new Uint8Array(size * size);
    const rt = new Set<number>();
    for (let i = 0; i < baseWater.length; i++)
      if (baseWater[i] >= 1500) { /* più di 1,5 m (in mm): alveo del Tevere */ this.river[i] = 1; rt.add(this.tileOf(i % size, (i / size) | 0)); }
    this.riverTiles = [...rt].sort((a, b) => a - b);
    this.delta = new Int32Array(size * size);
    this.wakeAllWet();
  }

  tileOf(x: number, y: number) { return ((y / TILE) | 0) * this.tiles + ((x / TILE) | 0); }

  /** Una cella ha cambiato livello: si ricalcola il suo riquadro e, se è sul bordo, quello accanto. */
  private markChanged(i: number) {
    const S = this.size, T = this.tiles;
    const x = i % S, y = (i / S) | 0;
    const t = this.tileOf(x, y);
    const A = this.active, B = this.sub;
    A[t] = 1; B[t] = 1; this.changed[t] = 1;
    if (x % TILE === 0 && x > 0) { A[t - 1] = 1; B[t - 1] = 1; }
    if (x % TILE === TILE - 1 && x < S - 1) { A[t + 1] = 1; B[t + 1] = 1; }
    if (y % TILE === 0 && y > 0) { A[t - T] = 1; B[t - T] = 1; }
    if (y % TILE === TILE - 1 && y < S - 1) { A[t + T] = 1; B[t + T] = 1; }
  }

  wakeRect(x0: number, y0: number, x1: number, y1: number) {
    const tx0 = Math.max(0, ((x0 - 1) / TILE) | 0), tx1 = Math.min(this.tiles - 1, ((x1 + 1) / TILE) | 0);
    const ty0 = Math.max(0, ((y0 - 1) / TILE) | 0), ty1 = Math.min(this.tiles - 1, ((y1 + 1) / TILE) | 0);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.active[ty * this.tiles + tx] = 1;
  }

  /** Avvio senza salvataggio: tutti i riquadri con acqua sono da calcolare. */
  wakeAllWet() {
    const S = this.size;
    for (let i = 0; i < this.water.length; i++)
      if (this.water[i] > 0) this.active[this.tileOf(i % S, (i / S) | 0)] = 1;
  }

  activeList(): number[] { return flags(this.active); }
  subList(): number[] { return flags(this.sub); }
  setActive(list: number[], sub: number[]) { setFlags(this.active, list); setFlags(this.sub, sub); }
  /** stato che decide il lavoro futuro: entra nell'impronta */
  get flagsForHash(): Uint8Array[] { return [this.active, this.sub]; }

  /** Riquadri cambiati dall'ultimo prelievo, per la grafica. */
  takeChangedTiles(): number[] { const t: number[] = []; for (let k = 0; k < this.changed.length; k++) if (this.changed[k]) { t.push(k); this.changed[k] = 0; } return t; }

  private monthOf(giorno: number) { return Math.min(11, Math.floor(((giorno - 1) * 12) / this.era.giorniPerAnno)); }

  /** mese del calendario (0-11): decide la portata delle sorgenti */
  private mese = 0;
  setRiverLevelFor(giorno: number) {
    this.mese = this.monthOf(giorno);
    const lvl = this.era.acqua.livelloTevereCm[this.monthOf(giorno)];
    if (lvl !== this.riverLevel) {
      this.riverLevel = lvl;
      for (const t of this.riverTiles) this.active[t] = 1;
    }
  }

  /** quanto versa una sorgente a ogni passo d'acqua, in mm per cella */
  private versa(s: Sorgente): number {
    return Math.floor((s.mmPerPasso * this.era.acqua.tickPerPasso * (s.mese ? Math.floor((s.mese[this.mese] * this.gonfio) / 100) : 100)) / 500);
  }
  /** litri versati da una sorgente in un tick, oggi */
  litriSorgente(s: Sorgente): number { return (this.versa(s) * (2 * s.raggio + 1) ** 2 * (this.cellCm / 100) ** 2) / this.era.acqua.tickPerPasso; }

  /** portata dei ruscelli di oggi, in % di quella del mese (pioggia.ts) */
  private gonfio = 100;
  impostaGonfio(q: number) { this.gonfio = q; }

  /**
   * Il cielo e il suolo di un giorno (richiesta utente 2026-12-27), prima dell'evaporazione.
   * Piove sugli specchi d'acqua e negli scavi, che raccolgono anche lo scolo dei bordi; sul resto del terreno l'acqua va al Tevere e non si segue.
   * Il suolo beve solo dove l'acqua ce l'ha portata qualcuno: palude e ruscelli stanno su terra già piena, e così tutto ciò che è sotto il pelo del Tevere.
   */
  cieloESuolo(mm: number, suolo: Uint8Array, base: { height: Int32Array; water: Uint16Array }, asciutte: Uint8Array | null) {
    const P = this.era.acqua.pioggia; if (!P) return;
    const W = this.water, H = this.height, S = this.size, B = base.height, BW = base.water, scavo = Math.floor((mm * (10 + P.scoloDecimi)) / 10), falda = this.riverLevel;
    for (let i = 0; i < W.length; i++) {
      if (!W[i] && !mm) continue;
      const scavata = H[i] <= B[i] - SCAVO_CM; if ((!W[i] && !scavata) || this.river[i]) continue;
      const naturale = BW[i] > 0; if (!W[i] && (naturale || !asciutte || asciutte[i])) continue;
      const beve = naturale || H[i] <= falda ? 0 : P.assorbeMmGiorno[suolo[i]] ?? 0, w = Math.max(0, Math.min(65535, W[i] + (scavata && !naturale ? scavo : mm) - beve));
      if (w === W[i]) continue;
      W[i] = w; const t = this.tileOf(i % S, (i / S) | 0); this.changed[t] = 1;
      if (scavata && !naturale) this.active[t] = 1; // nei fossati il velo deve correre verso il fondo; gli specchi salgono e scendono insieme e non si svegliano
    }
  }

  /** Inizio di un nuovo giorno: livello del Tevere ed evaporazione. */
  onNewDay(giorno: number) {
    const m = this.monthOf(giorno);
    this.setRiverLevelFor(giorno);
    const ev = this.era.acqua.evaporazioneMmGiorno[m];
    const S = this.size;
    if (ev > 0) {
      for (let i = 0; i < this.water.length; i++) {
        if (this.water[i] > 0 && !this.river[i]) {
          // l'evaporazione abbassa tutto lo specchio d'acqua insieme: i dislivelli cambiano al massimo di pochi mm
          // (velo che si asciuga), quindi non sveglia i riquadri (prima li svegliava tutti ogni giorno).
          // Si segna solo per ridisegnare.
          const prima = this.water[i];
          this.water[i] = prima > ev ? prima - ev : 0;
          this.changed[this.tileOf(i % S, (i / S) | 0)] = 1;
        }
      }
    }
  }

  /**
   * Un passo di scorrimento: `sottopassi` giri di livellamento tra celle vicine nei riquadri attivi.
   * Ogni cella cede al massimo metà del dislivello verso i vicini più bassi, in proporzione;
   * i flussi si calcolano dallo stato vecchio e si applicano insieme (l'ordine non conta).
   * Niente slancio: l'acqua non oscilla e i riquadri fermi si addormentano presto.
   */
  /**
   * Un tick d'acqua. Un passo completo dura `tickPerPasso` tick ed è diviso in giri, uno per tick
   * (`giro` = tick % tickPerPasso): il lavoro è spalmato nel tempo invece di arrivare tutto insieme.
   * Giro 0: fonti e riquadri attivi dal passo prima; giri successivi: solo i riquadri che si sono mossi.
   * Ogni cella cede al massimo metà del dislivello verso i vicini più bassi, in proporzione;
   * i flussi si calcolano dallo stato vecchio e si applicano insieme (l'ordine non conta).
   */
  tickStep(giro: number) {
    if (giro >= this.era.acqua.sottopassi) return;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const S = this.size, H = this.height, W = this.water, D = this.delta, T = this.tiles;
    const minD = this.era.acqua.pendenzaMinimaMm;
    const tp = this.era.acqua.tickPerPasso;
    let list: number[] = [];
    if (giro === 0) {
      // le portate dei dati sono per 5 tick: con passi più lunghi la fonte versa di più a ogni passo
      for (const s of this.data.sorgenti) {
        const add = this.versa(s);
        for (let y = s.y - s.raggio; y <= s.y + s.raggio; y++)
          for (let x = s.x - s.raggio; x <= s.x + s.raggio; x++) {
            if (x < 0 || y < 0 || x >= S || y >= S) continue;
            const i = y * S + x;
            W[i] = Math.min(65535, W[i] + add);
            this.markChanged(i);
          }
      }
      for (let t = 0; t < this.active.length; t++) if (this.active[t]) list.push(t);
      this.active.fill(0);
      this.lastActive = list.length;
      this.lastMs = this.passMs; this.passMs = 0;
      this.lastWork = this.passWork; this.passWork = 0;
      this.lastCanalMs = this.passCanalMs; this.passCanalMs = 0;
      this.lastCanalFlow = this.passCanalFlow; this.passCanalFlow = 0;
    } else {
      for (let t = 0; t < this.sub.length; t++) if (this.sub[t]) list.push(t);
    }
    this.sub.fill(0);
    this.passWork += list.length;
    const lvl = this.riverLevel;
    const touched = this.touched;
    touched.length = 0;
    for (const t of list) {
      const tx = t % T, ty = (t / T) | 0;
      const x0 = tx * TILE, y0 = ty * TILE, x1 = Math.min(S, x0 + TILE), y1 = Math.min(S, y0 + TILE);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = y * S + x;
          if (this.river[i]) {
            const want = (lvl - H[i]) * 10; const v = want > 0 ? (want < 65535 ? want : 65535) : 0;
            if (W[i] !== v) { W[i] = v; this.markChanged(i); }
          }
          const w = W[i];
          if (w === 0) continue;
          const s = H[i] * 10 + w;
          let d0 = 0, d1 = 0, d2 = 0, d3 = 0, max = 0;
          if (x > 0) { d0 = s - H[i - 1] * 10 - W[i - 1]; if (d0 < minD) d0 = 0; else if (d0 > max) max = d0; }
          if (x < S - 1) { d1 = s - H[i + 1] * 10 - W[i + 1]; if (d1 < minD) d1 = 0; else if (d1 > max) max = d1; }
          if (y > 0) { d2 = s - H[i - S] * 10 - W[i - S]; if (d2 < minD) d2 = 0; else if (d2 > max) max = d2; }
          if (y < S - 1) { d3 = s - H[i + S] * 10 - W[i + S]; if (d3 < minD) d3 = 0; else if (d3 > max) max = d3; }
          if (max === 0) continue;
          const sum = d0 + d1 + d2 + d3;
          let out = max >> 1; if (out > w) out = w;
          if (out === 0) continue;
          let gone = 0;
          if (d0) { const f = Math.floor((out * d0) / sum); if (f) { D[i - 1] += f; gone += f; touched.push(i - 1); } }
          if (d1) { const f = Math.floor((out * d1) / sum); if (f) { D[i + 1] += f; gone += f; touched.push(i + 1); } }
          if (d2) { const f = Math.floor((out * d2) / sum); if (f) { D[i - S] += f; gone += f; touched.push(i - S); } }
          if (d3) { const f = Math.floor((out * d3) / sum); if (f) { D[i + S] += f; gone += f; touched.push(i + S); } }
          if (gone) { D[i] -= gone; touched.push(i); }
        }
    }
    for (const i of touched) {
      const d = D[i];
      if (d === 0) continue;
      D[i] = 0;
      let w = W[i] + d;
      if (w < 0) w = 0; else if (w > 65535) { this.persaMm += w - 65535; w = 65535; }
      W[i] = w;
      this.markChanged(i);
    }
    // i canali lavorano a ogni giro; a parità di tempo di gioco fanno sempre lo stesso numero di giri (12 ogni 5 tick)
    const rip = Math.max(1, Math.ceil((12 * tp) / (5 * this.era.acqua.sottopassi)));
    const tc = t0 ? performance.now() : 0;
    for (let r = 0; r < rip; r++) for (const c of this.canali) this.passCanalFlow += this.flowCanal(c);
    if (t0) {
      const now = performance.now();
      this.passCanalMs += now - tc;
      this.tickMs = now - t0;
      this.passMs += this.tickMs;
    }
  }

  /** livello medio dell'acqua (mm assoluti, solo celle bagnate; fondo se asciutto) e acqua disponibile sopra il fondo */
  private endInfo(p: [number, number], r: number, bed: number) {
    const S = this.size, H = this.height, W = this.water;
    let n = 0, sum = 0, avail = 0;
    for (let y = Math.max(0, p[1] - r); y <= Math.min(S - 1, p[1] + r); y++)
      for (let x = Math.max(0, p[0] - r); x <= Math.min(S - 1, p[0] + r); x++) {
        const i = y * S + x;
        if (W[i] === 0) continue; // argini asciutti: non contano nel livello
        const s = H[i] * 10 + W[i];
        sum += s; n++;
        const above = s - bed * 10;
        if (above > 0) avail += above < W[i] ? above : W[i];
      }
    return { level: n ? Math.max(bed * 10, Math.floor(sum / n)) : bed * 10, avail };
  }

  /** C'è un punto lungo il tratto più alto del livello dell'acqua? (linea 8-connessa, come i muri) */
  private blocked(a: [number, number], b: [number, number], level: number): boolean {
    const S = this.size, H = this.height;
    let [x0, y0] = a;
    const [x1, y1] = b;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (H[y0 * S + x0] * 10 >= level) return true;
      if (x0 === x1 && y0 === y1) return false;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  /** Sposta acqua tra le estremità di un canale; restituisce i mm·cella spostati. */
  private flowCanal(c: Canale): number {
    const ia = this.endInfo(c.a, c.raggio, c.fondoA), ib = this.endInfo(c.b, c.raggio, c.fondoB);
    let from = c.a, to = c.b, fromBed = c.fondoA, src = ia, dst = ib;
    if (ib.level > ia.level) { from = c.b; to = c.a; fromBed = c.fondoB; src = ib; dst = ia; }
    const head = src.level - dst.level; // dislivello in mm
    if (head < 20 || src.avail === 0) return 0;
    if (c.chiavica) { if (!c.chiavica.aperta) return 0; }
    // un argine, un muro o una paratoia chiusa di traverso al canale lo sbarra
    else if (this.blocked(c.a, c.b, src.level)) return 0;
    // portata per giro: cresce con larghezza, profondità dell'acqua nel canale e pendenza del fondo (forma semplice, [Ipotesi])
    const depth = src.level - fromBed * 10;
    const cap = c.larghezza * Math.min(Math.max(depth, 0), 3000) * Math.max(1, c.pendenzaPerMille);
    // non più della metà del dislivello per non invertire il verso, né più dell'acqua disponibile
    const n = (2 * c.raggio + 1) ** 2;
    let q = Math.min(cap, src.avail, Math.floor((head * n) / 4));
    if (q <= 0) return 0;
    // togli dalle celle della presa, dalla più alta (ordine fisso: determinismo)
    const S = this.size, H = this.height, W = this.water;
    let left = q;
    for (let y = Math.max(0, from[1] - c.raggio); y <= Math.min(S - 1, from[1] + c.raggio) && left > 0; y++)
      for (let x = Math.max(0, from[0] - c.raggio); x <= Math.min(S - 1, from[0] + c.raggio) && left > 0; x++) {
        const i = y * S + x;
        const above = H[i] * 10 + W[i] - fromBed * 10;
        if (above <= 0) continue;
        let take = Math.min(above, W[i], Math.ceil(q / n) * 2, left);
        if (take <= 0) continue;
        W[i] -= take; left -= take; this.markChanged(i);
      }
    q -= left;
    // versa solo nelle celle del canale (fondo entro 30 cm dal fondo del nodo), mai sugli argini
    const toBed = from === c.a ? c.fondoB : c.fondoA;
    const cells: number[] = [];
    let low = -1;
    for (let y = Math.max(0, to[1] - c.raggio); y <= Math.min(S - 1, to[1] + c.raggio); y++)
      for (let x = Math.max(0, to[0] - c.raggio); x <= Math.min(S - 1, to[0] + c.raggio); x++) {
        const i = y * S + x;
        if (H[i] <= toBed + 30 || this.river[i]) cells.push(i);
        if (low < 0 || H[i] < H[low]) low = i;
      }
    if (cells.length === 0) cells.push(low);
    const per = Math.floor(q / cells.length), rest = q - per * cells.length;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k], add = per + (k < rest ? 1 : 0);
      if (add) {
        const w = W[i] + add;
        if (w > 65535) this.persaMm += w - 65535;
        W[i] = Math.min(65535, w); this.markChanged(i);
      }
    }
    return q;
  }
}


function flags(a: Uint8Array): number[] { const l: number[] = []; for (let t = 0; t < a.length; t++) if (a[t]) l.push(t); return l; }
function setFlags(a: Uint8Array, list: number[]) {
  a.fill(0);
  for (const t of list) { if (!Number.isInteger(t) || t < 0 || t >= a.length) throw new Error("Riquadro d'acqua fuori dalla griglia"); a[t] = 1; }
}
