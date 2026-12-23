// Fuoco che si propaga (CONFERMATO nel documento di progetto: parte, si propaga per materiale, vento e stagione).
// Primo pezzo: il fuoco del debbio che può sfuggire nel bosco. Celle da 10 m come il bosco.
// Il modulo non conosce il terreno: chi lo usa passa combustibile(cella) 0..1000 e riceve le celle spente.
// Tutto intero e deterministico (stesso seme, stesso incendio). Numeri di gioco nei dati: tutti [Ipotesi].
import { Rng } from "./rng";
import { fnv1a, hex } from "./hash";

export interface DatiFuoco {
  /** ogni quanti tick il fuoco fa un passo (64 tick ≈ 6 ore di calendario) */
  tickPerPasso: number;
  /** per quanti passi brucia una cella accesa */
  durataPassi: number;
  /** probabilità (per mille) di passare a una cella vicina piena di combustibile, con secchezza 1 e senza vento */
  probBasePerMille: number;
  /** secchezza per mese (0 = tutto bagnato, 1 = secco d'estate) */
  secchezzaMese: number[];
  /** vento: verso cui soffia (gradi, 0 = est, 90 = nord) e forza 0..1, per mese; ogni giorno cambia un po' */
  ventoVersoGradiMese: number[];
  ventoForzaMese: number[];
  ventoScartoGradi: number;
  /** quanto il vento spinge il fuoco sottovento (e lo frena controvento) */
  pesoVento: number;
  /** mesi dopo un incendio prima che una cella possa bruciare di nuovo (niente più da bruciare) */
  mesiCenere: number;
}

const DIR: [number, number, number][] = [[1, 0, 1000], [-1, 0, 1000], [0, 1, 1000], [0, -1, 1000], [1, 1, 707], [1, -1, 707], [-1, 1, 707], [-1, -1, 707]];

export class Fuoco {
  readonly n: number;
  /** passi rimasti per le celle che bruciano (0 = non brucia) */
  readonly brucia: Uint8Array;
  /** mesi rimasti prima che la cella possa ribruciare */
  readonly cenere: Uint8Array;
  readonly rng: Rng;
  ventoGradi = 0;
  ventoForza = 0; // millesimi
  /** celle bruciate dall'inizio della partita (per il registro e gli avvisi) */
  bruciateTotali = 0;

  constructor(readonly nx: number, readonly ny: number, readonly dati: DatiFuoco, seme = 1) {
    this.n = nx * ny;
    this.brucia = new Uint8Array(this.n);
    this.cenere = new Uint8Array(this.n);
    this.rng = new Rng(seme ^ 0x0f1e);
  }

  accendi(c: number): void {
    if (c < 0 || c >= this.n || this.cenere[c] > 0) return;
    if (this.brucia[c] < this.dati.durataPassi) this.brucia[c] = this.dati.durataPassi;
  }
  inCorso(): number { let k = 0; for (let c = 0; c < this.n; c++) if (this.brucia[c]) k++; return k; }

  /** vento del giorno: quello del mese con uno scarto a caso */
  nuovoGiorno(mese: number): void {
    const D = this.dati, s = D.ventoScartoGradi;
    this.ventoGradi = (D.ventoVersoGradiMese[mese] + (s > 0 ? this.rng.int(2 * s + 1) - s : 0) + 360) % 360;
    this.ventoForza = Math.round(D.ventoForzaMese[mese] * (700 + this.rng.int(601))); // 70%..130% della forza del mese
  }

  /** a ogni nuovo mese la cenere invecchia */
  nuovoMese(): void { for (let c = 0; c < this.n; c++) if (this.cenere[c] > 0) this.cenere[c]--; }

  /**
   * Un passo: ogni cella accesa prova ad accendere le otto vicine, poi si consuma.
   * combustibile(c) 0..1000. Restituisce le celle che hanno finito di bruciare (chi chiama uccide gli alberi).
   */
  passo(mese: number, combustibile: (c: number) => number): number[] {
    const D = this.dati, accese: number[] = [];
    for (let c = 0; c < this.n; c++) if (this.brucia[c]) accese.push(c);
    if (!accese.length) return [];
    const secco = Math.round(D.secchezzaMese[mese] * 1000);
    const rad = (this.ventoGradi * Math.PI) / 180;
    // spinta del vento verso ciascuna delle 8 direzioni (millesimi), calcolata una volta per passo
    const spinta = DIR.map(([dx, dy]) => {
      const cos = (dx * Math.cos(rad) - dy * Math.sin(rad)) / Math.hypot(dx, dy); // y della griglia cresce verso sud
      return Math.max(100, Math.round(1000 + D.pesoVento * this.ventoForza * cos));
    });
    const nuove: number[] = [];
    for (const c of accese) {
      const x = c % this.nx, y = (c / this.nx) | 0;
      DIR.forEach(([dx, dy, diag], k) => {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= this.nx || Y >= this.ny) return;
        const v = Y * this.nx + X;
        if (this.brucia[v] || this.cenere[v]) return;
        const f = combustibile(v);
        if (f <= 0) return;
        // probabilità in milionesimi: base × combustibile × secchezza × vento × diagonale
        const p = Math.round((D.probBasePerMille * f * secco * spinta[k] * diag) / 1e9);
        if (this.rng.int(1_000_000) < p) nuove.push(v);
      });
    }
    const spente: number[] = [];
    for (const c of accese) if (--this.brucia[c] === 0) { this.cenere[c] = D.mesiCenere; spente.push(c); this.bruciateTotali++; }
    for (const v of nuove) if (!this.brucia[v] && !this.cenere[v]) this.brucia[v] = D.durataPassi;
    return spente;
  }

  serializza(): object {
    const runs = (a: Uint8Array) => { const r: number[] = []; for (let c = 0; c < a.length; c++) if (a[c]) r.push(c, a[c]); return r; };
    return { v: 1, nx: this.nx, ny: this.ny, rng: this.rng.state, ventoGradi: this.ventoGradi, ventoForza: this.ventoForza,
      bruciateTotali: this.bruciateTotali, brucia: runs(this.brucia), cenere: runs(this.cenere) };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static deserializza(o: any, dati: DatiFuoco): Fuoco {
    if (!o || o.v !== 1) throw new Error("fuoco: salvataggio non valido");
    const f = new Fuoco(o.nx | 0, o.ny | 0, dati, 1);
    f.rng.state = o.rng >>> 0; f.ventoGradi = o.ventoGradi | 0; f.ventoForza = o.ventoForza | 0; f.bruciateTotali = o.bruciateTotali | 0;
    for (const [k, a] of [["brucia", f.brucia], ["cenere", f.cenere]] as const) {
      const r = o[k];
      if (!Array.isArray(r) || r.length % 2) throw new Error("fuoco: salvataggio non valido");
      for (let i = 0; i < r.length; i += 2) { const c = r[i] | 0; if (c < 0 || c >= f.n) throw new Error("fuoco: cella fuori mappa"); a[c] = r[i + 1] & 255; }
    }
    return f;
  }
  impronta(): string {
    return hex(fnv1a([this.brucia, this.cenere, new Uint32Array([this.rng.state, this.ventoGradi, this.ventoForza, this.bruciateTotali])]));
  }
}
