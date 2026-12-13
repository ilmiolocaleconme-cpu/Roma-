// Nucleo di simulazione della fase 0. TypeScript puro: nessuna dipendenza grafica,
// gira nel Web Worker del browser e in Node.js per i test.
import { Grid } from "./base";
import { EraData } from "./era";
import { fnv1a, hex } from "./hash";
import { Rng } from "./rng";
import { AcqueData, WaterSim } from "./water";
import { Alimento, Economia, EsitoPasso, Posto } from "./economy";
import { distanzaCelle, ettariCelle, MAX_LATO_AREA, MIN_CELLE_ZONA } from "./area";
import { celleSiToccano, controllaPoligono, Poligono, poligonoInCelle } from "./poligono";
import { codiceBotola, lineCells, MAX_DIGA_CM, OPERA, Paratoia, TipoOpera } from "./works";

export type Command =
  | { tick: number; kind: "scava" | "alza"; x: number; y: number; raggio: number; cm: number }
  /** Fossato lungo una linea: fondo in leggera discesa dal primo all'ultimo punto. */
  | { tick: number; kind: "fossato"; punti: [number, number][]; larghezzaCm: number; profonditaCm: number;
      /** quote del fondo scelte dal giocatore (cm); se mancano, il fondo parte a `profonditaCm` sotto l'inizio e scende */
      fondoInizioCm?: number; fondoFineCm?: number }
  /** Opera lungo una linea: argine di terra, palizzata, muro in pietra grezza o paratoia. */
  | { tick: number; kind: "opera"; punti: [number, number][]; tipo: TipoOpera; altezzaCm: number;
      /** solo diga: quota orizzontale della cima (cm) */
      cimaCm?: number;
      /** solo chiavica: larghezza della bocca (cm) */
      boccaCm?: number }
  /** Apre o chiude la paratoia più vicina al punto (entro 4 celle). */
  | { tick: number; kind: "paratoia"; x: number; y: number }
  /** Posti di lavoro (economia): il giocatore decide dove e quante persone. */
  | { tick: number; kind: "lavoro"; op: ComandoLavoro };

export type ComandoLavoro =
  /** con `zona` (disegnata a mano sulla mappa, vertici in celle) gli ettari si contano dalla terra adatta e `ettari` è ignorato */
  | { op: "crea"; tipo: "campo" | "bosco"; coltura?: Alimento; ettari?: number; lavoratori: number; priorita?: number; zona?: Poligono }
  | { op: "lavoratori"; id: number; n: number }
  | { op: "priorita"; id: number; p: number }
  | { op: "fissa"; id: number; famiglia: number; fissa: boolean }
  | { op: "chiudi"; id: number };

export interface EventoRegistro { tick: number; testo: string }

export interface DirtyRect { x0: number; y0: number; x1: number; y1: number } // estremi inclusi

/** scavo massimo di un fossato sotto il terreno alle estremità (cm) */
export const MAX_SCAVO_CM = 1500;
/** punti di un tracciato (uno ogni ~8 m: circa 2 km) */
export const MAX_PUNTI_FOSSATO = 256;

export class World {
  readonly size: number;
  readonly cellCm: number;
  readonly height: Int32Array;
  readonly water: Uint16Array;
  readonly soil: Uint8Array;
  readonly veg: Uint8Array;
  tick = 0;
  readonly rng: Rng;
  readonly registro: EventoRegistro[] = [];
  private pending: Command[] = [];
  /** zone modificate dall'ultimo prelievo, per la grafica */
  private dirty: DirtyRect[] = [];
  readonly waterSim: WaterSim;
  /** di che cosa è fatta ogni cella costruita (vedi OPERA); 0 = terreno naturale */
  readonly opera: Uint8Array;
  readonly paratoie: Paratoia[] = [];
  /** famiglie, scorte e lavoro; null se l'era non ha dati di economia */
  economia: Economia | null;
  /** esito dell'ultimo passo di economia (per l'interfaccia; non fa parte dello stato) */
  ultimoEsito: EsitoPasso | null = null;

  constructor(readonly base: Grid, readonly era: EraData, readonly seed: number, readonly acque: AcqueData = { sorgenti: [] }) {
    this.size = base.size;
    this.cellCm = base.cellCm;
    this.height = base.height.slice();
    this.water = base.water.slice();
    this.soil = base.soil.slice();
    this.veg = base.veg.slice();
    this.rng = new Rng(seed);
    this.opera = new Uint8Array(this.size * this.size);
    this.waterSim = new WaterSim(this.size, this.height, this.water, base.water, era, acque);
    this.waterSim.setRiverLevelFor(this.calendar().giorno);
    if (era.economia && era.economia.giornoInizio !== era.giornoInizio) throw new Error("Economia e calendario dell'era partono da giorni diversi");
    this.economia = era.economia ? Economia.nuova(era.economia, seed) : null;
  }

  /** giorni interi passati dall'inizio della partita */
  giorniPassati(): number { return Math.floor(this.tick / this.era.tickPerGiorno); }

  /** Fa i passi di economia i cui giorni sono finiti (un passo = una giornata simbolica, ~12 giorni del calendario). */
  private avanzaEconomia(): void {
    const e = this.economia;
    if (!e) return;
    const d = this.giorniPassati();
    for (;;) {
      const P = e.dati.passiPerAnno, k = e.passo % P, anno = Math.floor(e.passo / P);
      const fine = anno * 365 + Math.floor(((k + 1) * 365) / P);
      if (d < fine) break;
      this.aggiornaAree();
      this.ultimoEsito = e.step();
    }
  }

  /** celle di ogni zona dei posti (si ricalcolano dal poligono, non vanno nel salvataggio) */
  private celleZone = new Map<number, Int32Array>();
  celleDelPosto(p: Posto): Int32Array {
    let c = this.celleZone.get(p.id);
    if (!c) { c = poligonoInCelle(p.zona ?? [], this.size); this.celleZone.set(p.id, c); }
    return c;
  }
  ettariCelle(tipo: "campo" | "bosco", celle: Int32Array): number {
    return ettariCelle(tipo, celle, this.cellCm, this.opera, this.veg, this.water, { ora: this.height, base: this.base.height });
  }
  /** Prima di ogni passo: gli ettari seguono il terreno (un fossato o l'acqua dentro un campo lo riducono). */
  private aggiornaAree(): void {
    const e = this.economia!;
    for (const p of e.posti) {
      if (!p.zona) continue;
      const ha = this.ettariCelle(p.tipo, this.celleDelPosto(p));
      if (ha === p.ettari) continue;
      if (p.tipo === "campo") e.setEttari(p.id, ha); else p.ettari = ha;
    }
  }
  /** zona valida (vedi controllaPoligono) che non tocca la zona di un altro posto */
  private controllaZona(raw: unknown, posti: Posto[]): { zona: Poligono; celle: Int32Array } {
    const r = controllaPoligono(raw, this.size, { minCelle: MIN_CELLE_ZONA, maxLato: MAX_LATO_AREA });
    if (!r.ok) throw new Error(r.motivo);
    for (const p of posti) if (p.zona && celleSiToccano(r.celle, this.celleDelPosto(p))) throw new Error(`la zona tocca il posto ${p.id}`);
    return { zona: r.p, celle: r.celle };
  }

  /** Dopo aver ripristinato uno stato salvato. */
  afterLoad(attivi?: number[], giro?: number[]) {
    this.waterSim.setRiverLevelFor(this.calendar().giorno);
    if (attivi) this.waterSim.setActive(attivi, giro ?? []); else this.waterSim.wakeAllWet();
  }

  /** Accoda un comando; viene eseguito all'inizio del suo tick, in ordine di arrivo. */
  enqueue(cmd: Command): void {
    if (cmd.tick <= this.tick) throw new Error(`Comando per un tick già passato (${cmd.tick} <= ${this.tick})`);
    this.pending.push(cmd);
  }

  pendingCommands(): readonly Command[] { return this.pending; }

  /** Un passo fisso di simulazione. */
  step(): void {
    this.tick++;
    if (this.pending.length) {
      const now: Command[] = [];
      const later: Command[] = [];
      for (const c of this.pending) (c.tick === this.tick ? now : later).push(c);
      this.pending = later;
      for (const c of now) this.apply(c);
    }
    if (this.tick % this.era.tickPerGiorno === 0) { this.waterSim.onNewDay(this.calendar().giorno); this.avanzaEconomia(); }
    this.waterSim.tickStep(this.tick % this.era.acqua.tickPerPasso);
    // Il generatore avanza a ogni tick, così il determinismo è verificato anche su di lui.
    this.rng.nextU32();
  }

  private apply(c: Command): void {
    if (c.kind === "fossato") { this.applyDitch(c); return; }
    if (c.kind === "opera") { this.applyWork(c); return; }
    if (c.kind === "paratoia") { this.toggleGate(c.x | 0, c.y | 0); return; }
    if (c.kind === "lavoro") { this.applyLavoro(c.op); return; }
    const r = Math.max(1, Math.min(40, c.raggio | 0));
    const amount = Math.max(1, Math.min(500, c.cm | 0)) * (c.kind === "scava" ? -1 : 1);
    const r2 = r * r;
    const x0 = Math.max(0, c.x - r), x1 = Math.min(this.size - 1, c.x + r);
    const y0 = Math.max(0, c.y - r), y1 = Math.min(this.size - 1, c.y + r);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d2 = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
        if (d2 > r2) continue;
        // profilo morbido: (r² - d²)² / r⁴, tutto intero
        const k = r2 - d2;
        const dh = Math.trunc((amount * k * k) / (r2 * r2));
        if (dh === 0) continue;
        const i = y * this.size + x;
        this.height[i] += dh;
        // acqua statica: la superficie resta dov'era
        if (this.water[i] > 0) this.water[i] = Math.max(0, Math.min(65535, this.water[i] - dh * 10));
        if (c.kind === "scava" && this.veg[i] !== 0) this.veg[i] = 0;
      }
    }
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    this.registro.push({ tick: this.tick, testo: `${c.kind} a (${c.x}, ${c.y}) r=${r} ${Math.abs(amount)} cm` });
  }

  private applyDitch(c: Extract<Command, { kind: "fossato" }>): void {
    const S = this.size;
    const pts = c.punti.slice(0, MAX_PUNTI_FOSSATO).map(([x, y]) => [Math.max(0, Math.min(S - 1, x | 0)), Math.max(0, Math.min(S - 1, y | 0))] as [number, number]);
    if (pts.length < 2) return;
    const halfW = Math.max(1, Math.min(10, Math.round(c.larghezzaCm / this.cellCm / 2))); // in celle
    const depth = Math.max(20, Math.min(400, c.profonditaCm | 0));
    // lunghezza progressiva (in celle, intera approssimata)
    const acc = [0];
    for (let k = 1; k < pts.length; k++) acc.push(acc[k - 1] + Math.round(Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])));
    const len = Math.max(1, acc[acc.length - 1]);
    const h0 = this.height[pts[0][1] * S + pts[0][0]];
    const hEnd = this.height[pts[pts.length - 1][1] * S + pts[pts.length - 1][0]];
    const scelto = Number.isInteger(c.fondoInizioCm) && Number.isInteger(c.fondoFineCm);
    // fondo scelto: almeno 20 cm e al massimo 15 m sotto il terreno di ciascuna estremità
    const clampBed = (b: number, h: number) => Math.max(h - MAX_SCAVO_CM, Math.min(h - 20, b));
    const bedStart = scelto ? clampBed(c.fondoInizioCm!, h0) : h0 - depth;
    // senza scelta il fondo scende almeno di 1 cm ogni 10 m (5 celle) verso l'ultimo punto
    const bedEnd = scelto ? clampBed(c.fondoFineCm!, hEnd) : Math.min(hEnd - depth, bedStart - Math.ceil(len / 5));
    let x0 = S, y0 = S, x1 = 0, y1 = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const ex = Math.min(ax, bx) - halfW, fx = Math.max(ax, bx) + halfW, ey = Math.min(ay, by) - halfW, fy = Math.max(ay, by) + halfW;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, ey); y <= Math.min(S - 1, fy); y++)
        for (let x = Math.max(0, ex); x <= Math.min(S - 1, fx); x++) {
          // proiezione sul segmento in millesimi, tutto intero
          let t = Math.floor((((x - ax) * dx + (y - ay) * dy) * 1000) / l2);
          if (t < 0) t = 0; else if (t > 1000) t = 1000;
          const px = ax * 1000 + dx * t, py = ay * 1000 + dy * t;
          const ddx = x * 1000 - px, ddy = y * 1000 - py;
          const rr = halfW * 1000 + 500;
          if (ddx * ddx + ddy * ddy > rr * rr) continue;
          const along = acc[k - 1] * 1000 + Math.floor((acc[k] - acc[k - 1]) * t);
          const bed = bedStart + Math.floor(((bedEnd - bedStart) * along) / (len * 1000));
          const i = y * S + x;
          if (this.height[i] > bed) {
            const dh = this.height[i] - bed;
            this.height[i] = bed;
            if (this.water[i] > 0) this.water[i] = Math.min(65535, this.water[i] + dh * 10);
            this.veg[i] = 0;
            if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
          }
        }
    }
    if (x1 < x0) return;
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    // ogni fossato diventa una catena di tratti della rete costruita, con un nodo ogni ~20 m:
    // l'acqua entra nel fossato lungo tutto il percorso e lo percorre in un passo, in discesa
    const PASSO = 10; // celle tra due nodi
    const nodes: { p: [number, number]; bed: number }[] = [];
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const segLen = acc[k] - acc[k - 1];
      const n = Math.max(1, Math.round(segLen / PASSO));
      for (let j = k === 1 ? 0 : 1; j <= n; j++) {
        const x = ax + Math.round(((bx - ax) * j) / n), y = ay + Math.round(((by - ay) * j) / n);
        const along = acc[k - 1] + Math.floor((segLen * j) / n);
        nodes.push({ p: [x, y], bed: bedStart + Math.floor(((bedEnd - bedStart) * along) / len) });
      }
    }
    const pend = Math.floor(((bedStart - bedEnd) * 10) / (len * (this.cellCm / 100)));
    for (let k = 1; k < nodes.length; k++) {
      this.waterSim.canali.push({
        id: this.waterSim.canali.length + 1,
        a: nodes[k - 1].p, b: nodes[k].p, raggio: halfW + 2,
        fondoA: nodes[k - 1].bed, fondoB: nodes[k].bed, larghezza: 2 * halfW + 1,
        pendenzaPerMille: pend,
      });
    }
    this.registro.push({ tick: this.tick, testo: `fossato di ${pts.length} punti, largo ${c.larghezzaCm} cm, ${scelto ? `fondo da ${bedStart} a ${bedEnd} cm` : `profondo ${depth} cm`}` });
  }

  private applyWork(c: Extract<Command, { kind: "opera" }>): void {
    const S = this.size, H = this.height;
    const pts = c.punti.slice(0, MAX_PUNTI_FOSSATO).map(([x, y]) => [Math.max(0, Math.min(S - 1, x | 0)), Math.max(0, Math.min(S - 1, y | 0))] as [number, number]);
    if (pts.length < 2) return;
    const tipo: TipoOpera = (["argine", "palizzata", "muro", "paratoia", "diga", "chiavica"] as const).includes(c.tipo) ? c.tipo : "argine";
    if (tipo === "chiavica") { this.applyCulvert(pts, c.boccaCm ?? 100); return; }
    const alt = Math.max(50, Math.min(tipo === "argine" ? 400 : 300, c.altezzaCm | 0));
    const line = lineCells(pts, S);
    // cima di ogni cella della linea: terreno + altezza, livellata a tratti lisci (media mobile di 5 celle)
    const ground = line.map((i) => H[i]);
    let top = ground.map((_, k) => {
      let sum = 0, n = 0;
      for (let j = Math.max(0, k - 2); j <= Math.min(ground.length - 1, k + 2); j++) { sum += ground[j]; n++; }
      return Math.floor(sum / n) + alt;
    });
    let cimaDiga = 0;
    if (tipo === "diga") {
      // cima orizzontale: tutta la linea alla stessa quota, al massimo MAX_DIGA_CM sopra il punto più basso
      const lo = Math.min(...ground);
      cimaDiga = Number.isInteger(c.cimaCm) ? Math.max(lo + 50, Math.min(lo + MAX_DIGA_CM, c.cimaCm!)) : Math.min(ground[0], ground[ground.length - 1]);
      top = ground.map(() => cimaDiga);
    }
    let x0 = S, y0 = S, x1 = 0, y1 = 0;
    const touch = (i: number) => { const x = i % S, y = (i / S) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
    const raise = (i: number, h: number, kind: number) => {
      if (H[i] < h) { H[i] = h; this.water[i] = 0; } // l'acqua che stava lì viene spostata dal riempimento (si perde)
      this.opera[i] = kind; this.veg[i] = 0; touch(i);
    };
    if (tipo === "argine" || tipo === "diga") {
      // terrapieno: cima larga una cella (diga: tre), scarpate 1:2 (scende 1 m ogni 2 m)
      const crest = tipo === "diga" ? 1 : 0;
      const r = Math.ceil(Math.max(...top.map((t, k) => t - ground[k]), 50) / 100) + crest;
      const kind = tipo === "diga" ? OPERA.diga : OPERA.argine;
      const best = new Map<number, number>();
      line.forEach((i, k) => {
        const cx = i % S, cy = (i / S) | 0;
        for (let y = Math.max(0, cy - r); y <= Math.min(S - 1, cy + r); y++)
          for (let x = Math.max(0, cx - r); x <= Math.min(S - 1, cx + r); x++) {
            const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
            const h = top[k] - Math.max(0, d - crest) * 100;
            const j = y * S + x;
            if ((best.get(j) ?? -Infinity) < h) best.set(j, h);
          }
      });
      for (const [j, h] of [...best.entries()].sort((a, b) => a[0] - b[0])) if (H[j] < h) raise(j, h, kind);
    } else if (tipo === "paratoia") {
      const cima = Math.max(...top);
      const g: Paratoia = { id: this.paratoie.length + 1, celle: line, orig: line.map((i) => H[i]), cima, aperta: false };
      this.paratoie.push(g);
      for (const i of line) raise(i, cima, OPERA.paratoiaChiusa);
    } else {
      line.forEach((i, k) => raise(i, top[k], tipo === "muro" ? OPERA.muro : OPERA.palizzata));
    }
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    this.registro.push({ tick: this.tick, testo: tipo === "diga" ? `diga di ${pts.length} punti, cima a ${cimaDiga} cm` : `${tipo} di ${pts.length} punti, alto ${alt} cm` });
  }

  /**
   * Chiavica: bocca con botola che attraversa un'opera da un lato all'altro. È un tratto della rete
   * costruita con il fondo alla soglia (la quota più bassa delle due estremità); nasce chiusa.
   */
  private applyCulvert(pts: [number, number][], boccaCm: number): void {
    const S = this.size, H = this.height, O = this.opera;
    // la botola va ESATTAMENTE nel punto toccato per primo; il trascinamento dice solo verso dove passa l'acqua.
    // Tolleranza: se il punto toccato è appena fuori da un'opera costruita (muro o palizzata larghi una cella),
    // si aggancia alla prima opera entro 2 celle lungo il trascinamento.
    const p0 = pts[0], pl = pts[pts.length - 1];
    let ux = pl[0] - p0[0], uy = pl[1] - p0[1];
    const n = Math.hypot(ux, uy) || 1; ux /= n; uy /= n;
    const costruita = (i: number) => O[i] === OPERA.argine || O[i] === OPERA.muro || O[i] === OPERA.diga || O[i] === OPERA.palizzata;
    const at = (k: number): number => {
      const x = Math.round(p0[0] + ux * k), y = Math.round(p0[1] + uy * k);
      return x < 0 || y < 0 || x >= S || y >= S ? -1 : y * S + x;
    };
    let cella = at(0);
    if (!costruita(cella)) for (let k = 1; k <= 2; k++) { const j = at(k); if (j >= 0 && costruita(j)) { cella = j; break; } }
    const kc = Math.round(Math.hypot((cella % S) - p0[0], ((cella / S) | 0) - p0[1]));
    // la bocca attraversa tutto lo sbarramento: da ogni lato prosegue finché è dentro un'opera costruita
    // o il terreno scende ancora (fianco di terra alzata); si ferma al piede, al massimo 20 celle
    const lato = (dir: 1 | -1): number => {
      let last = cella;
      for (let k = 1; k <= 20; k++) {
        const j = at(kc + dir * k);
        if (j < 0) break;
        last = j;
        if (costruita(j)) continue;
        // piede raggiunto: il terreno non scende più ed è vicino al più basso dei prossimi 8 m di quel lato
        let lo = H[j];
        for (let q = 1; q <= 4; q++) { const t = at(kc + dir * (k + q)); if (t >= 0) lo = Math.min(lo, H[t]); }
        const nx = at(kc + dir * (k + 1));
        if (nx < 0 || (H[nx] > H[j] - 20 && H[j] < lo + 50)) break;
      }
      return last;
    };
    const ia = lato(-1), ib = lato(1);
    const a: [number, number] = [ia % S, (ia / S) | 0], b: [number, number] = [ib % S, (ib / S) | 0];
    const larghezza = Math.max(1, Math.min(3, Math.round(boccaCm / this.cellCm)));
    const codice = codiceBotola(O[cella]);
    // la bocca è netta e stretta: dal piede fino alla faccia della botola si scava un canaletto largo una cella
    // (anche dentro il fianco dell'argine); la cima sopra la bocca resta intera. Dall'altro lato lo stesso fino
    // all'uscita, alla stessa altezza del fianco. Oltre i piedi il canaletto prosegue 3 celle. Fondo 40 cm sotto la soglia.
    const soglia = Math.min(H[ia], H[ib]);
    const fondo = soglia - 40;
    const kA = -Math.round(Math.hypot(a[0] - p0[0], a[1] - p0[1])), kB = Math.round(Math.hypot(b[0] - p0[0], b[1] - p0[1]));
    // uscita (solo nella terra): oltre il punto più alto, la prima cella che scende alla quota della botola
    let uscita: number | undefined;
    let kU = kc;
    if (codice === OPERA.chiavicaChiusa) {
      let kMax = kc;
      for (let k = kc + 1; k < kB; k++) { const j = at(k); if (j >= 0 && H[j] > H[at(kMax)]) kMax = k; }
      kU = kB - 1;
      for (let k = kMax + 1; k < kB; k++) { const j = at(k); if (j >= 0 && H[j] <= H[cella]) { kU = k; break; } }
      if (kU > kc) uscita = at(kU); else kU = kc;
    }
    const scavabile = (j: number) => O[j] === 0 || O[j] === OPERA.argine || O[j] === OPERA.diga || O[j] === OPERA.canaletto;
    const scavate: number[] = [];
    const scava = (k: number) => {
      const j = at(k);
      if (j < 0 || j === cella || j === uscita || !scavabile(j)) return;
      if (H[j] > fondo) H[j] = fondo;
      O[j] = OPERA.canaletto; this.veg[j] = 0; scavate.push(j);
    };
    for (let k = kc - 1; k >= kA - 3; k--) scava(k);
    for (let k = kU + 1; k <= kB + 3; k++) scava(k);
    this.waterSim.canali.push({
      id: this.waterSim.canali.length + 1, a, b, raggio: 1, fondoA: fondo, fondoB: fondo,
      larghezza, pendenzaPerMille: 1, chiavica: { aperta: false, cella, codice, ...(uscita !== undefined ? { uscita } : {}) },
    });
    O[cella] = codice;
    if (uscita !== undefined) O[uscita] = OPERA.uscitaChiusa;
    for (const j of [cella, ...scavate, ...(uscita !== undefined ? [uscita] : [])]) {
      const x = j % S, y = (j / S) | 0;
      this.dirty.push({ x0: x, y0: y, x1: x, y1: y });
    }
    this.waterSim.wakeRect(Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.max(a[0], b[0]) + 2, Math.max(a[1], b[1]) + 2);
    this.registro.push({ tick: this.tick, testo: `chiavica da (${a[0]}, ${a[1]}) a (${b[0]}, ${b[1]}), soglia ${soglia} cm, bocca ${larghezza} celle` });
  }

  private toggleGate(x: number, y: number): void {
    const S = this.size;
    let best: Paratoia | null = null, bd = 17; // entro 4 celle
    for (const g of this.paratoie)
      for (const i of g.celle) {
        const d = (i % S - x) ** 2 + (((i / S) | 0) - y) ** 2;
        if (d < bd) { bd = d; best = g; }
      }
    // una chiavica più vicina vince sulla paratoia
    let culvert: import("./water").Canale | null = null;
    for (const c of this.waterSim.canali) {
      if (!c.chiavica) continue;
      const i = c.chiavica.cella, d = (i % S - x) ** 2 + (((i / S) | 0) - y) ** 2;
      if (d < bd) { bd = d; culvert = c; }
    }
    if (culvert) {
      const ch = culvert.chiavica!;
      ch.aperta = !ch.aperta;
      const base = ch.codice ?? OPERA.chiavicaChiusa;
      this.opera[ch.cella] = ch.aperta ? base + 1 : base;
      for (const j of [ch.cella, ...(ch.uscita !== undefined ? [ch.uscita] : [])]) {
        if (j === ch.uscita) this.opera[j] = ch.aperta ? OPERA.uscitaAperta : OPERA.uscitaChiusa;
        const cx = j % S, cy = (j / S) | 0;
        this.dirty.push({ x0: cx, y0: cy, x1: cx, y1: cy });
      }
      this.waterSim.wakeRect(culvert.a[0], culvert.a[1], culvert.a[0], culvert.a[1]);
      this.waterSim.wakeRect(culvert.b[0], culvert.b[1], culvert.b[0], culvert.b[1]);
      this.registro.push({ tick: this.tick, testo: `chiavica ${culvert.id} ${ch.aperta ? "aperta" : "chiusa"}` });
      return;
    }
    if (!best) return;
    best.aperta = !best.aperta;
    let x0 = S, y0 = S, x1 = 0, y1 = 0;
    best.celle.forEach((i, k) => {
      const h = best!.aperta ? best!.orig[k] : best!.cima;
      if (!best!.aperta && this.height[i] < h) this.water[i] = 0;
      this.height[i] = h;
      this.opera[i] = best!.aperta ? OPERA.paratoiaAperta : OPERA.paratoiaChiusa;
      const cx = i % S, cy = (i / S) | 0;
      if (cx < x0) x0 = cx; if (cy < y0) y0 = cy; if (cx > x1) x1 = cx; if (cy > y1) y1 = cy;
    });
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    this.registro.push({ tick: this.tick, testo: `paratoia ${best.id} ${best.aperta ? "aperta" : "chiusa"}` });
  }

  takeDirty(): DirtyRect[] { const d = this.dirty; this.dirty = []; return d; }

  /** Comandi sui posti di lavoro. Un comando sbagliato non ferma il mondo: finisce nel registro. */
  private applyLavoro(o: ComandoLavoro): void {
    const e = this.economia;
    if (!e) return;
    try {
      switch (o.op) {
        case "crea": {
          if (o.tipo !== "campo" && o.tipo !== "bosco") throw new Error("tipo di posto sconosciuto");
          let ettari = Math.max(0, Math.min(1000, Number(o.ettari) || 0)), luogo: { zona: Poligono; distanzaM: number } | undefined, celle: Int32Array | null = null;
          if (o.zona !== undefined) {
            const z = this.controllaZona(o.zona, e.posti);
            celle = z.celle;
            ettari = this.ettariCelle(o.tipo, celle);
            if (ettari <= 0) throw new Error(o.tipo === "campo" ? "nessuna terra libera e asciutta nella zona" : "nessun bosco nella zona");
            luogo = { zona: z.zona, distanzaM: distanzaCelle(celle, this.size, this.cellCm, e.dati.lavoro.trasporto) };
          }
          const p = e.creaPosto(o.tipo, ettari, Math.max(0, Math.min(5000, o.lavoratori | 0)),
            o.tipo === "campo" ? o.coltura : undefined, Number(o.priorita) || 0, luogo);
          if (celle) this.celleZone.set(p.id, celle);
          const dove = luogo ? `, a ${luogo.distanzaM} m dal villaggio` : "";
          this.registro.push({ tick: this.tick, testo: p.tipo === "campo" ? `campo di ${p.coltura}, ${Math.round(p.ettari * 100) / 100} ha, ${p.lavoratoriVoluti} persone${dove}` : `taglio del bosco, ${Math.round(p.ettari * 100) / 100} ha, ${p.lavoratoriVoluti} persone${dove}` });
          break;
        }
        case "lavoratori": e.setLavoratori(o.id | 0, Math.max(0, Math.min(5000, o.n | 0))); break;
        case "priorita": e.setPriorita(o.id | 0, Number(o.p) || 0); break;
        case "fissa": e.fissaFamiglia(o.id | 0, o.famiglia | 0, !!o.fissa); break;
        case "chiudi": e.chiudiPosto(o.id | 0); this.registro.push({ tick: this.tick, testo: `posto ${o.id | 0} chiuso` }); break;
      }
    } catch (err) {
      this.registro.push({ tick: this.tick, testo: `comando lavoro rifiutato: ${(err as Error).message}` });
    }
  }

  /** Giorno e anno del calendario dell'era (la partita comincia a `giornoInizio`). */
  calendar(): { anno: number; giorno: number } {
    const giorni = Math.floor(this.tick / this.era.tickPerGiorno) + (this.era.giornoInizio ?? 0);
    const anniPassati = Math.floor(giorni / this.era.giorniPerAnno);
    let anno = this.era.annoInizio + anniPassati;
    if (this.era.annoInizio < 0 && anno >= 0) anno += 1; // non esiste l'anno 0
    return { anno, giorno: (giorni % this.era.giorniPerAnno) + 1 };
  }

  /** Impronta dell'intero stato: uguale se e solo se (salvo collisioni) lo stato è uguale. */
  stateHash(): string {
    const w = this.worldHash();
    return this.economia ? hex(fnv1a([new Uint32Array([parseInt(w, 16) >>> 0, this.economia.stateHash() >>> 0])])) : w;
  }

  /** Impronta del solo mondo fisico (terreno, acqua, opere): quella dei salvataggi fino alla versione 4. */
  worldHash(): string {
    const can: number[] = [];
    for (const c of this.waterSim.canali) can.push(c.id, c.a[0], c.a[1], c.b[0], c.b[1], c.raggio, c.fondoA, c.fondoB, c.larghezza, c.pendenzaPerMille,
      c.chiavica ? (c.chiavica.aperta ? 2 : 1) : 0, c.chiavica?.cella ?? -1, c.chiavica?.codice ?? 0, c.chiavica?.uscita ?? -1);
    const gates: number[] = [];
    for (const g of this.paratoie) gates.push(g.id, g.cima, g.aperta ? 1 : 0, g.celle.length, ...g.celle, ...g.orig);
    const meta = new Int32Array([this.tick, this.rng.state | 0, this.pending.length, ...can, ...gates]);
    return hex(fnv1a([meta, ...this.waterSim.flagsForHash, this.height, this.water, this.soil, this.veg, this.opera]));
  }

  memoryBytes(): number {
    return this.height.byteLength + this.water.byteLength + this.soil.byteLength + this.veg.byteLength
      + this.waterSim.river.byteLength + this.opera.byteLength + this.size * this.size * 4;
  }
}
