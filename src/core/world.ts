// Nucleo di simulazione della fase 0. TypeScript puro: nessuna dipendenza grafica,
// gira nel Web Worker del browser e in Node.js per i test.
import { Grid } from "./base";
import { EraData } from "./era";
import { fnv1a, hex } from "./hash";
import { Rng } from "./rng";

export type Command =
  | { tick: number; kind: "scava" | "alza"; x: number; y: number; raggio: number; cm: number };

export interface EventoRegistro { tick: number; testo: string }

export interface DirtyRect { x0: number; y0: number; x1: number; y1: number } // estremi inclusi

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

  constructor(readonly base: Grid, readonly era: EraData, readonly seed: number) {
    this.size = base.size;
    this.cellCm = base.cellCm;
    this.height = base.height.slice();
    this.water = base.water.slice();
    this.soil = base.soil.slice();
    this.veg = base.veg.slice();
    this.rng = new Rng(seed);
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
    // Sistemi lenti (acqua, fertilità, boschi) arriveranno nelle fasi successive.
    // Il generatore avanza comunque a ogni tick, così il determinismo è verificato anche su di lui.
    this.rng.nextU32();
  }

  private apply(c: Command): void {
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
        if (this.water[i] > 0) this.water[i] = Math.max(0, Math.min(65535, this.water[i] - dh));
        if (c.kind === "scava" && this.veg[i] !== 0) this.veg[i] = 0;
      }
    }
    this.dirty.push({ x0, y0, x1, y1 });
    this.registro.push({ tick: this.tick, testo: `${c.kind} a (${c.x}, ${c.y}) r=${r} ${Math.abs(amount)} cm` });
  }

  takeDirty(): DirtyRect[] { const d = this.dirty; this.dirty = []; return d; }

  /** Giorno e anno del calendario dell'era. */
  calendar(): { anno: number; giorno: number } {
    const giorni = Math.floor(this.tick / this.era.tickPerGiorno);
    const anniPassati = Math.floor(giorni / this.era.giorniPerAnno);
    let anno = this.era.annoInizio + anniPassati;
    if (this.era.annoInizio < 0 && anno >= 0) anno += 1; // non esiste l'anno 0
    return { anno, giorno: (giorni % this.era.giorniPerAnno) + 1 };
  }

  /** Impronta dell'intero stato: uguale se e solo se (salvo collisioni) lo stato è uguale. */
  stateHash(): string {
    const meta = new Int32Array([this.tick, this.rng.state | 0, this.pending.length]);
    return hex(fnv1a([meta, this.height, this.water, this.soil, this.veg]));
  }

  memoryBytes(): number {
    return this.height.byteLength + this.water.byteLength + this.soil.byteLength + this.veg.byteLength;
  }
}
