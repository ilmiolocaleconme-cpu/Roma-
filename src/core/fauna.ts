// Fauna selvatica dell'età regia (DECISO utente 2026-12-15, scheda: "popolazioni vere + disegno vicino").
// Il nucleo conta i capi per zona quadrata (zonaM, 500 m) e per specie: habitat dalla vegetazione, nascite di
// stagione, morti, fame da sovraffollamento, spostamenti verso le zone vicine, arrivi dai bordi della mappa
// (fuori c'è altro bosco), disturbo del villaggio, paura dove si caccia, danni ai campi, caccia, branco di lupi
// che passa. Le posizioni dei singoli animali NON stanno qui: campione() dà un campione stabile vicino alla
// telecamera, che il worker muove solo per il disegno (come le greggi). Numeri in data/fauna/eta_regia.json.
import { Rng } from "./rng";
import { fnv1a, hex } from "./hash";

export type SpecieFauna = "capriolo" | "cinghiale" | "cervo" | "lepre" | "volpe";
export const SPECIE_FAUNA: SpecieFauna[] = ["capriolo", "cinghiale", "cervo", "lepre", "volpe"];

export interface DatiSpecieFauna {
  habitat: { prato: number; macchia: number; bosco: number; canneto: number }; // peso 0..1 di ogni vegetazione
  densita100ha: number;                       // capi ogni 100 ha di habitat pieno
  nascite: { mesi: number[]; perCapoAnno: number };
  mortiAnnue: number;
  kgCarne: number; pelle: boolean;
  fugaM: number;                              // distanza a cui scappa da una persona (disegno, e paura)
  dannoCampiKgMese: number;                   // raccolto mangiato per capo al mese se vive accanto ai campi
  cacciaCapiGiornata: number;                 // capi presi per giornata di caccia a densità piena
  passoMs: number; fugaMs: number;           // solo disegno: velocità delle clip passo e trotto
  inizioQuota: number;                        // all'inizio la zona è piena a questa quota della capienza
}
export interface DatiFauna {
  zonaM: number;
  disturboTaglia: number;      // disturbo 1 toglie questa quota della capienza
  immigrazioneBordo: number;   // zone di bordo: arriva al mese questa quota del posto libero
  dispersione: number;         // quota dell'eccesso che si sposta nelle zone vicine
  pauraCaccia: number;         // paura in più per 10 giornate di caccia nella zona
  pauraCalaMese: number;
  cacciaMaxMese: number;       // al massimo questa quota dei capi di una zona si prende in un mese
  specie: Record<SpecieFauna, DatiSpecieFauna>;
  lupi: { probMese: number; branco: number; kgCarneGiornoLupo: number; giorniPermanenza: number; prede: SpecieFauna[]; passoMs: number; fugaMs: number; fugaM: number };
}

/** strato vegetazione della griglia (base.ts: nessuna, prato, macchia, bosco, canneto) */
export interface TerrenoFauna { n: number; cellCm: number; veg: Uint8Array }

export interface EsitoMeseFauna {
  nati: number; morti: number; arrivati: number;
  lupiPresenti: boolean;
  /** moltiplicatore delle perdite per lupi delle greggi questo mese (media 1 con selvaggina piena) */
  fattoreLupi: number;
  predeDeiLupi: number;
  /** raccolto mangiato per zona (kg); l'economia lo toglie ai campi della zona */
  dannoCampiKg: Float32Array;
  dannoTotaleKg: number;
}
export interface Cacciagione { capi: number; carneKg: number; pelli: number }
export interface CampioneFauna { n: number; specie: Uint8Array; x: Float32Array; y: Float32Array; id: Uint32Array }

const S = SPECIE_FAUNA.length;

export class Fauna {
  /** zone per lato */
  readonly nz: number;
  /** celle della griglia per lato di zona */
  readonly celleZona: number;
  /** capi per zona×specie */
  readonly capi: Int32Array;
  /** ettari di habitat pesato per zona×specie (dalla vegetazione, ricalcolati a ogni mese) */
  readonly habitat: Float32Array;
  /** ettari della zona dentro la mappa */
  readonly haZona: Float32Array;
  /** paura 0..1 per zona (sale con la caccia, cala da sola) */
  readonly paura: Float32Array;
  /** disturbo 0..1 per zona dell'ultimo mese (villaggio, campi, cantieri), dato dall'economia */
  readonly disturbo: Float32Array;
  readonly rng: Rng;
  lupiPresenti = false;
  fattoreLupi = 1;

  constructor(readonly dati: DatiFauna, readonly n: number, readonly cellCm: number, seme: number) {
    this.celleZona = Math.max(1, Math.round((dati.zonaM * 100) / cellCm));
    this.nz = Math.ceil(n / this.celleZona);
    const Z = this.nz * this.nz;
    this.capi = new Int32Array(Z * S); this.habitat = new Float32Array(Z * S); this.haZona = new Float32Array(Z);
    this.paura = new Float32Array(Z); this.disturbo = new Float32Array(Z);
    this.rng = new Rng(seme ^ 0xfa07a);
  }

  /** fauna di partenza: ogni zona piena alla quota iniziale della sua capienza */
  static iniziale(dati: DatiFauna, t: TerrenoFauna, seme: number): Fauna {
    const f = new Fauna(dati, t.n, t.cellCm, seme);
    f.aggiornaHabitat(t);
    for (let z = 0; z < f.nz * f.nz; z++) for (let s = 0; s < S; s++)
      f.capi[z * S + s] = f.intero(f.capienza(z, s) * dati.specie[SPECIE_FAUNA[s]].inizioQuota);
    return f;
  }

  /** ettari di habitat per zona dalla vegetazione (il disboscamento toglie bosco, i campi diventano prato) */
  aggiornaHabitat(t: TerrenoFauna) {
    const { n, nz, celleZona: L } = this, haCella = (t.cellCm / 100) ** 2 / 10000;
    this.habitat.fill(0); this.haZona.fill(0);
    const pesi = SPECIE_FAUNA.map((k) => { const h = this.dati.specie[k].habitat; return [0, h.prato, h.macchia, h.bosco, h.canneto]; });
    const conta = new Float64Array(nz * nz * 5);
    for (let y = 0; y < n; y++) {
      const zy = (y / L) | 0;
      for (let x = 0; x < n; x++) conta[(zy * nz + ((x / L) | 0)) * 5 + Math.min(4, t.veg[y * n + x])]++;
    }
    for (let z = 0; z < nz * nz; z++) {
      let tot = 0; for (let v = 0; v < 5; v++) tot += conta[z * 5 + v];
      this.haZona[z] = tot * haCella;
      for (let s = 0; s < S; s++) { let h = 0; for (let v = 1; v < 5; v++) h += conta[z * 5 + v] * pesi[s][v]; this.habitat[z * S + s] = h * haCella; }
    }
  }

  /** capi che la zona può tenere per la specie, tolti disturbo e paura */
  capienza(z: number, s: number): number {
    const d = this.dati, sp = d.specie[SPECIE_FAUNA[s]];
    return (this.habitat[z * S + s] * sp.densita100ha / 100) * (1 - d.disturboTaglia * this.disturbo[z]) * (1 - 0.5 * this.paura[z]);
  }

  zonaDi(x: number, y: number): number {
    const L = this.celleZona;
    return Math.min(this.nz - 1, (y / L) | 0) * this.nz + Math.min(this.nz - 1, (x / L) | 0);
  }

  totale(specie?: SpecieFauna): number {
    let t = 0;
    for (let z = 0; z < this.nz * this.nz; z++) for (let s = 0; s < S; s++) if (!specie || SPECIE_FAUNA[s] === specie) t += this.capi[z * S + s];
    return t;
  }
  inZona(z: number, specie: SpecieFauna): number { return this.capi[z * S + SPECIE_FAUNA.indexOf(specie)]; }

  /**
   * Un mese. disturbo: 0..1 per zona (persone, capanne, campi, cantieri: lo calcola l'economia; assente = 0).
   * campiHa: ettari coltivati per zona (per i danni; assente = nessun campo).
   */
  passoMese(mese: number, t: TerrenoFauna, opz: { disturbo?: Float32Array; campiHa?: Float32Array } = {}): EsitoMeseFauna {
    const D = this.dati, Z = this.nz * this.nz, nz = this.nz;
    this.aggiornaHabitat(t);
    if (opz.disturbo) this.disturbo.set(opz.disturbo.subarray(0, Z)); else this.disturbo.fill(0);
    const e: EsitoMeseFauna = { nati: 0, morti: 0, arrivati: 0, lupiPresenti: false, fattoreLupi: 0, predeDeiLupi: 0, dannoCampiKg: new Float32Array(Z), dannoTotaleKg: 0 };
    const K = new Float32Array(Z * S);
    for (let z = 0; z < Z; z++) for (let s = 0; s < S; s++) K[z * S + s] = this.capienza(z, s);

    // nascite e morti
    for (let s = 0; s < S; s++) {
      const sp = D.specie[SPECIE_FAUNA[s]];
      const nasce = sp.nascite.mesi.includes(mese);
      // la densità che frena le nascite si misura su tutta la mappa: le zone sono troppo piccole (spesso meno di un capo)
      let nTot = 0, kTot = 0; for (let z = 0; z < Z; z++) { nTot += this.capi[z * S + s]; kTot += K[z * S + s]; }
      const freno = Math.min(1, Math.max(0, 1.5 - nTot / Math.max(0.01, kTot))); // piene sotto metà capienza, metà a capienza
      for (let z = 0; z < Z; z++) {
        const i = z * S + s, N = this.capi[i], k = K[i];
        if (N <= 0) continue;
        const nati = nasce ? this.intero((N * sp.nascite.perCapoAnno / sp.nascite.mesi.length) * freno) : 0;
        const fame = N > k + 1 ? (N - k - 1) * 0.3 : 0; // sovraffollamento (con un capo di tolleranza: le zone sono piccole)
        const morti = Math.min(N, this.intero(N * sp.mortiAnnue / 12 + fame));
        this.capi[i] = N + nati - morti; e.nati += nati; e.morti += morti;
      }
    }
    // spostamenti: l'eccesso va nelle zone vicine con posto libero
    for (let s = 0; s < S; s++) {
      for (let z = 0; z < Z; z++) {
        const i = z * S + s, ecc = this.capi[i] - K[i];
        const zx = z % nz, zy = (z / nz) | 0, vicini: number[] = [];
        if (zx > 0) vicini.push(z - 1); if (zx < nz - 1) vicini.push(z + 1);
        if (zy > 0) vicini.push(z - nz); if (zy < nz - 1) vicini.push(z + nz);
        // gli animali si allargano piano verso le zone vicine meno affollate (così una zona cacciata si ripopola)
        if (this.capi[i] > 0 && K[i] > 0) for (const v of vicini) {
          const j = v * S + s; if (K[j] <= 0) continue;
          const flusso = 0.25 * D.dispersione * (this.capi[i] / K[i] - this.capi[j] / K[j]) * Math.min(K[i], K[j]);
          const m = Math.min(this.capi[i], this.intero(flusso));
          if (m > 0) { this.capi[i] -= m; this.capi[j] += m; }
        }
        if (ecc <= 0.5) continue;
        let posto = 0; for (const v of vicini) posto += Math.max(0, K[v * S + s] - this.capi[v * S + s]);
        if (posto <= 0) continue;
        let muovi = Math.min(this.intero(ecc * D.dispersione), Math.floor(posto));
        for (const v of vicini) {
          if (muovi <= 0) break;
          const p = Math.max(0, K[v * S + s] - this.capi[v * S + s]);
          const m = Math.min(muovi, Math.round((p / posto) * this.intero(ecc * D.dispersione)));
          if (m <= 0) continue;
          this.capi[v * S + s] += m; this.capi[i] -= m; muovi -= m;
        }
      }
    }
    // arrivi dai bordi: fuori dalla mappa il bosco continua
    for (let z = 0; z < Z; z++) {
      const zx = z % nz, zy = (z / nz) | 0;
      if (zx > 0 && zy > 0 && zx < nz - 1 && zy < nz - 1) continue;
      for (let s = 0; s < S; s++) {
        const i = z * S + s, libero = K[i] - this.capi[i];
        if (libero <= 0) continue;
        const a = this.intero(libero * D.immigrazioneBordo); this.capi[i] += a; e.arrivati += a;
      }
    }
    // lupi: un branco esterno passa; più facile e più affamato di greggi se la selvaggina scarseggia
    const L = D.lupi;
    let nPrede = 0, kPrede = 0;
    for (const p of L.prede) { const s = SPECIE_FAUNA.indexOf(p); for (let z = 0; z < Z; z++) { nPrede += this.capi[z * S + s]; kPrede += K[z * S + s]; } }
    const q = kPrede > 0 ? Math.min(1, nPrede / kPrede) : 0;
    this.lupiPresenti = this.rng.int(1_000_000) < L.probMese * 1_000_000;
    this.fattoreLupi = this.lupiPresenti ? (1.5 - 0.5 * q) / L.probMese : 0;
    if (this.lupiPresenti && nPrede > 0) {
      // il branco mangia selvaggina in proporzione alla carne disponibile
      let kgVoluti = L.branco * L.kgCarneGiornoLupo * L.giorniPermanenza, biomassa = 0;
      for (const p of L.prede) biomassa += this.totale(p) * D.specie[p].kgCarne;
      for (const p of L.prede) {
        const s = SPECIE_FAUNA.indexOf(p), kgS = this.totale(p) * D.specie[p].kgCarne;
        if (kgS <= 0) continue;
        let presi = this.intero((kgVoluti * (kgS / biomassa)) / D.specie[p].kgCarne);
        for (let z = 0; z < Z && presi > 0; z++) {
          const i = z * S + s, m = Math.min(this.capi[i], Math.ceil(presi * this.capi[i] / Math.max(1, this.totale(p))));
          this.capi[i] -= m; presi -= m; e.predeDeiLupi += m; e.morti += m;
        }
      }
    }
    e.lupiPresenti = this.lupiPresenti; e.fattoreLupi = this.fattoreLupi;
    // danni ai campi: chi vive in una zona con campi ne mangia una parte
    if (opz.campiHa) for (let z = 0; z < Z; z++) {
      const ha = opz.campiHa[z]; if (!(ha > 0) || this.haZona[z] <= 0) continue;
      const vicino = Math.min(1, (3 * ha) / this.haZona[z]); // [Ipotesi] con un terzo di campi tutti ci vanno
      let kg = 0; for (let s = 0; s < S; s++) kg += this.capi[z * S + s] * D.specie[SPECIE_FAUNA[s]].dannoCampiKgMese * vicino;
      e.dannoCampiKg[z] = kg; e.dannoTotaleKg += kg;
    }
    for (let z = 0; z < Z; z++) this.paura[z] = Math.max(0, this.paura[z] - D.pauraCalaMese);
    return e;
  }

  /**
   * Caccia in una zona per le giornate date (specie null = quello che capita, in proporzione ai capi). Le prese
   * crescono con la densità e si fermano a cacciaMaxMese dei capi; la paura sale e allontana gli animali.
   */
  caccia(z: number, specie: SpecieFauna | null, giornate: number): Cacciagione {
    const D = this.dati, r: Cacciagione = { capi: 0, carneKg: 0, pelli: 0 };
    if (z < 0 || z >= this.nz * this.nz || giornate <= 0) return r;
    const lista = specie ? [specie] : SPECIE_FAUNA;
    let tot = 0; for (const k of lista) tot += this.inZona(z, k);
    if (tot <= 0) return r;
    for (const k of lista) {
      const s = SPECIE_FAUNA.indexOf(k), i = z * S + s, sp = D.specie[k], N = this.capi[i];
      if (N <= 0) continue;
      const gg = specie ? giornate : giornate * (N / tot);
      const pieno = Math.max(0.01, this.habitat[i] * sp.densita100ha / 100);
      const presi = Math.min(Math.floor(N * D.cacciaMaxMese + 0.999), N, this.intero(gg * sp.cacciaCapiGiornata * Math.min(1.5, N / pieno)));
      this.capi[i] -= presi; r.capi += presi; r.carneKg += presi * sp.kgCarne; if (sp.pelle) r.pelli += presi;
    }
    this.paura[z] = Math.min(1, this.paura[z] + (D.pauraCaccia * giornate) / 10);
    return r;
  }

  /**
   * Campione per il disegno: gli animali delle zone entro raggio (celle) da (cx, cy), al massimo max, con
   * posizioni stabili (stesso animale, stesso posto finché i conti non cambiano) sulle celle del suo habitat.
   */
  campione(cx: number, cy: number, raggio: number, max: number, t: TerrenoFauna): CampioneFauna {
    const L = this.celleZona, nz = this.nz, out: { s: number; x: number; y: number; id: number }[] = [];
    const z0x = Math.max(0, ((cx - raggio) / L) | 0), z1x = Math.min(nz - 1, ((cx + raggio) / L) | 0);
    const z0y = Math.max(0, ((cy - raggio) / L) | 0), z1y = Math.min(nz - 1, ((cy + raggio) / L) | 0);
    const pesi = SPECIE_FAUNA.map((k) => { const h = this.dati.specie[k].habitat; return [0, h.prato, h.macchia, h.bosco, h.canneto]; });
    for (let zy = z0y; zy <= z1y; zy++) for (let zx = z0x; zx <= z1x; zx++) {
      const z = zy * nz + zx;
      for (let s = 0; s < S; s++) {
        const N = this.capi[z * S + s];
        for (let k = 0; k < N; k++) {
          // posizione dal numero dell'animale: cerca una cella del suo habitat
          let h = (Math.imul(z * 977 + s * 131 + k, 0x9e3779b1) ^ 0x5bd1e995) >>> 0, x = 0, y = 0;
          for (let tent = 0; tent < 8; tent++) {
            h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; x = zx * L + (h % L);
            h = Math.imul(h ^ (h >>> 13), 0x297a2d39) >>> 0; y = zy * L + (h % L);
            if (x >= t.n || y >= t.n) continue;
            if (pesi[s][Math.min(4, t.veg[y * t.n + x])] >= 0.5) break;
          }
          if (x >= t.n || y >= t.n || Math.hypot(x - cx, y - cy) > raggio) continue;
          out.push({ s, x, y, id: ((z * S + s) << 12) | (k & 0xfff) });
        }
      }
    }
    // i più vicini per primi, fino a max
    out.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
    const n = Math.min(max, out.length), r: CampioneFauna = { n, specie: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), id: new Uint32Array(n) };
    for (let i = 0; i < n; i++) { r.specie[i] = out[i].s; r.x[i] = out[i].x; r.y[i] = out[i].y; r.id[i] = out[i].id; }
    return r;
  }

  /** arrotondamento casuale deterministico (come nelle greggi) */
  private intero(x: number): number {
    if (!(x > 0)) return 0;
    const f = Math.floor(x);
    return f + (this.rng.int(1_000_000) < (x - f) * 1_000_000 ? 1 : 0);
  }

  // ---------- salvataggio ----------
  serializza(): object {
    return { v: 1, rng: this.rng.state, capi: Array.from(this.capi), paura: Array.from(this.paura, (p) => Math.round(p * 1000)), lupi: this.lupiPresenti ? 1 : 0, fattoreLupi: this.fattoreLupi };
  }
  static deserializza(o: any, dati: DatiFauna, t: TerrenoFauna): Fauna {
    if (o.v !== 1) throw new Error(`fauna: versione ${o.v} non supportata`);
    const f = new Fauna(dati, t.n, t.cellCm, 1);
    if (o.capi.length !== f.capi.length) throw new Error("fauna: zone diverse dalla mappa");
    f.rng.state = o.rng >>> 0; f.capi.set(o.capi); f.paura.set(o.paura.map((p: number) => p / 1000));
    f.lupiPresenti = !!o.lupi; f.fattoreLupi = o.fattoreLupi;
    f.aggiornaHabitat(t);
    return f;
  }
  impronta(): string {
    const p = Int32Array.from(this.paura, (x) => Math.round(x * 1000));
    return hex(fnv1a([this.capi, p, new Int32Array([this.rng.state | 0, this.lupiPresenti ? 1 : 0, Math.round(this.fattoreLupi * 1000)])]));
  }
}
