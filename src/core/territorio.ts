// Territorio intorno alla mappa del Palatino: quote, fiumi, copertura del suolo, strade e villaggi per chilometri.
//
// Il mondo è continuo: la mappa di gioco (3×3 km, quella con la simulazione) è il riquadro centrale di una griglia di
// riquadri uguali. Qui ci sono solo le domande "com'è la terra in questo punto?": chi disegna le usa per costruire i
// riquadri intorno alla vista (src/render/riquadri.ts). Niente three.js e niente stato: stessi dati, stesso paesaggio.
//
// Fonte: public/territorio/*.json (tools/territorio/roma_veio.py). Rilievo APPROSSIMATO [Ipotesi], non satellite: quando
// ci saranno le quote Copernicus cambia il file, non questo codice.
// Coordinate: metri di scena, x = est, z = sud, origine al centro del Palatino.

/** lato di un riquadro (m): uguale alla mappa del Palatino, che è il riquadro (0, 0) */
export const LATO_RIQUADRO = 3000;
const MEZZO = LATO_RIQUADRO / 2;
/** oltre questa distanza dal bordo del Palatino le quote sono solo quelle del pacchetto (m) */
const RACCORDO = 250;

export interface PaccoTerritorio {
  versione: number; x0: number; z0: number; passo: number; nx: number; nz: number;
  /** quote in decimetri: interi a 16 bit, differenze per riga, deflate, base64 */
  quote: string;
  /** 0..255: quanto è bosco, coltivato, umido (8 bit, stessa compressione) */
  copertura: { passo: number; nx: number; nz: number; bosco: string; coltivo: string; umido: string };
  fiumi: { nome: string; larghezza: number; profondita: number; p: number[]; y: number[] }[];
  strade: { nome: string; p: number[] }[];
  guado: [number, number];
  citta: { nome: string; x: number; z: number }[];
  /** capanne da disegnare: x, z, modello, quarti di giro */
  case: [number, number, number, number][];
}

async function sgonfia(b64: string): Promise<Uint8Array> {
  const bin = atob(b64), z = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) z[i] = bin.charCodeAt(i);
  const s = new Blob([z]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** rifà i valori dalle differenze: ogni riga parte dal primo valore della riga sopra */
export function somma(a: Int16Array | Uint8Array, nx: number, nz: number) {
  for (let j = 0; j < nz; j++) {
    if (j) a[j * nx] += a[(j - 1) * nx];
    for (let i = 1; i < nx; i++) a[j * nx + i] += a[j * nx + i - 1];
  }
}

const liscio = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function h2(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rumore(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), a = x - xi, b = y - yi, u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b);
  const p = h2(xi, yi), q = h2(xi + 1, yi), r = h2(xi, yi + 1), s = h2(xi + 1, yi + 1);
  return p + (q - p) * u + (r - p) * w + (p - q - r + s) * u * w;
}

/** linea percorribile: punti e distanza dall'inizio */
export class Percorso {
  readonly n: number; readonly s: Float64Array;
  constructor(readonly nome: string, readonly p: number[]) {
    this.n = p.length / 2; this.s = new Float64Array(this.n);
    for (let i = 1; i < this.n; i++) this.s[i] = this.s[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
  }
  get lunghezza(): number { return this.s[this.n - 1]; }
  /** punto a s metri dall'inizio (fermo ai capi) e verso di marcia (atan2(dx, dz), come gli abitanti) */
  punto(s: number, out = { x: 0, z: 0, dir: 0 }) {
    s = Math.min(this.lunghezza, Math.max(0, s));
    let a = 0, b = this.n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (this.s[m] <= s) a = m; else b = m; }
    const t = (s - this.s[a]) / Math.max(1e-6, this.s[b] - this.s[a]), p = this.p;
    const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
    out.x = p[a * 2] + dx * t; out.z = p[a * 2 + 1] + dz * t; out.dir = Math.atan2(dx, dz);
    return out;
  }
}

const CASELLA = 300; // m: i tratti di fiume e di strada si cercano per caselle, non tutti ogni volta
/** distanza dal tratto più vicino fra molte linee */
class Linee {
  private caselle = new Map<number, number[]>();
  private t: { l: number; i: number; ax: number; az: number; ux: number; uz: number; q: number }[] = [];
  constructor(linee: number[][], raggio: number) {
    linee.forEach((p, l) => {
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], ux = p[i + 2] - ax, uz = p[i + 3] - az, k = this.t.length;
        this.t.push({ l, i: i / 2, ax, az, ux, uz, q: ux * ux + uz * uz || 1e-6 });
        for (let cx = Math.floor((Math.min(ax, ax + ux) - raggio) / CASELLA); cx <= Math.floor((Math.max(ax, ax + ux) + raggio) / CASELLA); cx++)
          for (let cz = Math.floor((Math.min(az, az + uz) - raggio) / CASELLA); cz <= Math.floor((Math.max(az, az + uz) + raggio) / CASELLA); cz++) {
            const c = this.chiave(cx, cz); let v = this.caselle.get(c); if (!v) this.caselle.set(c, (v = [])); v.push(k);
          }
      }
    });
  }
  private chiave(cx: number, cz: number) { return (cx + 5000) * 10000 + cz + 5000; }
  /** meno(l) = quanto togliere alla distanza per la linea l (mezza larghezza di un fiume) */
  vicino(x: number, z: number, meno: ((l: number) => number) | null, out: { d: number; l: number; i: number; t: number }): boolean {
    out.d = 1e9; const v = this.caselle.get(this.chiave(Math.floor(x / CASELLA), Math.floor(z / CASELLA))); if (!v) return false;
    for (const k of v) {
      const s = this.t[k], px = x - s.ax, pz = z - s.az, t = Math.min(1, Math.max(0, (px * s.ux + pz * s.uz) / s.q));
      const d = Math.hypot(px - s.ux * t, pz - s.uz * t) - (meno ? meno(s.l) : 0);
      if (d < out.d) { out.d = d; out.l = s.l; out.i = s.i; out.t = t; }
    }
    return out.d < 1e8;
  }
}

/** vegetazione, stessi numeri della griglia di gioco: 0 nessuna, 1 prato, 2 macchia, 3 bosco, 4 canneto */
export type Vegetazione = 0 | 1 | 2 | 3 | 4;
export interface Terra { bosco: number; coltivo: number; umido: number }
export interface AlberoFuori { specie: string; classe: 1 | 2 | 3; quanti: number }

export class Territorio {
  readonly strade: Percorso[];
  readonly fiumi: Percorso[];
  private lFiumi: Linee; private lStrade: Linee;
  private tmp = { d: 0, l: 0, i: 0, t: 0 };
  /** quota vera del bordo del Palatino (m), compresi gli scavi: i riquadri ci si attaccano senza gradino */
  bordo: ((x: number, z: number) => number) | null = null;

  constructor(readonly dati: PaccoTerritorio, private H: Int16Array, private B: Uint8Array, private C: Uint8Array, private U: Uint8Array) {
    this.strade = dati.strade.map((s) => new Percorso(s.nome, s.p));
    this.fiumi = dati.fiumi.map((s) => new Percorso(s.nome, s.p));
    this.lFiumi = new Linee(dati.fiumi.map((f) => f.p), 180); this.lStrade = new Linee(dati.strade.map((f) => f.p), 60);
  }

  static async leggi(d: PaccoTerritorio): Promise<Territorio> {
    const c = d.copertura;
    const [q, b, k, u] = await Promise.all([sgonfia(d.quote), sgonfia(c.bosco), sgonfia(c.coltivo), sgonfia(c.umido)]);
    const H = new Int16Array(q.buffer, 0, d.nx * d.nz);
    somma(H, d.nx, d.nz); for (const a of [b, k, u]) somma(a, c.nx, c.nz);
    return new Territorio(d, H, b, k, u);
  }

  /** il punto sta nella mappa di gioco del Palatino? */
  static dentro(x: number, z: number): boolean { return Math.abs(x) <= MEZZO && Math.abs(z) <= MEZZO; }
  /** riquadro di un punto: (0, 0) è il Palatino, colonne verso est e righe verso nord */
  static riquadro(x: number, z: number): [number, number] { return [Math.floor((x + MEZZO) / LATO_RIQUADRO), -Math.floor((z + MEZZO) / LATO_RIQUADRO)]; }
  /** limiti entro cui si può spostare la vista: un margine prima della fine dei dati */
  get limiti() { const d = this.dati, m = 1500; return { x0: d.x0 + m, x1: d.x0 + (d.nx - 1) * d.passo - m, z0: d.z0 + m, z1: d.z0 + (d.nz - 1) * d.passo - m }; }

  /** le griglie del pacchetto così come sono (quote in decimetri), per chi disegna tutto insieme (src/render/carta.ts) */
  get griglie() { return { H: this.H, B: this.B, C: this.C, U: this.U }; }
  /** quota del pacchetto (m) senza alvei né rugosità: basta per la vista lontanissima */
  rilievo(x: number, z: number): number { return this.grezza(x, z); }

  /** quota del pacchetto, curva morbida fra i punti a 30 m (oltre il bordo dei dati resta quella del bordo) */
  private grezza(x: number, z: number): number {
    const { x0, z0, passo, nx, nz } = this.dati, H = this.H;
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / passo)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / passo));
    const i = Math.floor(fx), j = Math.floor(fz), t = fx - i, u = fz - j;
    const i0 = i ? i - 1 : 0, i2 = i + 1, i3 = i + 2 < nx ? i + 2 : nx - 1;
    const a = ((-0.5 * t + 1) * t - 0.5) * t, b = (1.5 * t - 2.5) * t * t + 1, c = ((-1.5 * t + 2) * t + 0.5) * t, d = (0.5 * t - 0.5) * t * t;
    const riga = (r: number) => { const k = r * nx; return H[k + i0] * a + H[k + i] * b + H[k + i2] * c + H[k + i3] * d; };
    return (riga(j ? j - 1 : 0) * (((-0.5 * u + 1) * u - 0.5) * u) + riga(j) * ((1.5 * u - 2.5) * u * u + 1)
      + riga(j + 1) * (((-1.5 * u + 2) * u + 0.5) * u) + riga(j + 2 < nz ? j + 2 : nz - 1) * ((0.5 * u - 0.5) * u * u)) / 10;
  }

  /** fiume più vicino: d = distanza dalla riva (negativa in acqua), y = pelo dell'acqua, prof = profondità al centro */
  acqua(x: number, z: number): { d: number; y: number; prof: number; larg: number } | null {
    const T = this.tmp, F = this.dati.fiumi;
    if (!this.lFiumi.vicino(x, z, (l) => F[l].larghezza / 2, T)) return null;
    const f = F[T.l], y = f.y[T.i] + (f.y[T.i + 1] - f.y[T.i]) * T.t;
    const g = Math.hypot(x - this.dati.guado[0], z - this.dati.guado[1]); // al guado si passa con l'acqua al ginocchio [Ipotesi]
    return { d: T.d, y, prof: f.larghezza > 50 ? 0.4 + (f.profondita - 0.4) * liscio(80, 180, g) : f.profondita, larg: f.larghezza };
  }

  /**
   * quota del suolo (m), alvei scavati compresi. passo = distanza fra i punti di chi disegna: da lontano gli alvei si
   * allargano un po', altrimenti fra due punti radi il fiume sparirebbe sotto terra.
   */
  quota(x: number, z: number, passo = 0): number {
    let h = this.grezza(x, z);
    const bd = Math.max(Math.abs(x), Math.abs(z)) - MEZZO;
    if (bd > 40) { const k = liscio(40, 400, bd); h += ((rumore(x / 38, z / 38) - 0.5) * 1.5 + (rumore(x / 11, z / 11) - 0.5) * 0.35) * k; }
    const a = this.acqua(x, z);
    if (a && a.d < 60 + passo) {
      const d = a.d - Math.min(40, passo * 0.75), grande = a.larg > 20, R = grande ? 42 : 11;
      if (d <= 0) h = a.y - a.prof * Math.min(1, -d / (a.larg * 0.28)) + (grande ? 0 : 0.02);
      else if (d < R) h = a.y + 0.03 + d * (grande ? 0.05 : 0.09) + (Math.max(h, a.y + 0.5) - a.y - 0.03 - d * (grande ? 0.05 : 0.09)) * liscio(0, R, d);
    }
    if (bd < RACCORDO && this.bordo) {
      const px = Math.min(MEZZO - 2, Math.max(-MEZZO, x)), pz = Math.min(MEZZO, Math.max(-MEZZO + 2, z));
      // dove il fiume attraversa il bordo il raccordo è corto: l'alveo segue il suo tracciato, non prosegue dritto
      const r = a ? 45 + (RACCORDO - 45) * liscio(50, 170, a.d) : RACCORDO;
      if (bd < r) h += (this.bordo(px, pz) - this.quotaPura(px, pz)) * (1 - liscio(0, r, bd));
    }
    return h;
  }
  /** la quota senza raccordo, sul bordo del Palatino */
  private quotaPura(x: number, z: number): number { const b = this.bordo; this.bordo = null; const h = this.quota(x, z); this.bordo = b; return h; }

  /** profondità dell'acqua (m) in un punto, 0 se asciutto */
  profondita(x: number, z: number): number { const a = this.acqua(x, z); return a && a.d < 0 ? Math.max(0, a.y - this.quota(x, z)) : 0; }

  /** distanza (m) dalla strada più vicina, 1e9 se lontana */
  strada(x: number, z: number): number { return this.lStrade.vicino(x, z, null, this.tmp) ? this.tmp.d : 1e9; }

  /** copertura 0..1, con i margini mossi dal rumore perché boschi e campi non abbiano la forma dei dati a 60 m */
  terra(x: number, z: number, out: Terra = { bosco: 0, coltivo: 0, umido: 0 }): Terra {
    const c = this.dati.copertura;
    const fx = Math.min(c.nx - 1.001, Math.max(0, (x - this.dati.x0) / c.passo)), fz = Math.min(c.nz - 1.001, Math.max(0, (z - this.dati.z0) / c.passo));
    const i = Math.floor(fx), j = Math.floor(fz), t = fx - i, u = fz - j, k = j * c.nx + i;
    const w0 = (1 - t) * (1 - u), w1 = t * (1 - u), w2 = (1 - t) * u, w3 = t * u, n = c.nx;
    const v = (A: Uint8Array) => (A[k] * w0 + A[k + 1] * w1 + A[k + n] * w2 + A[k + n + 1] * w3) / 255;
    out.coltivo = v(this.C); out.umido = v(this.U);
    const m = (rumore(x / 74 + 9.3, z / 74) - 0.5) * 0.5 + (rumore(x / 23, z / 23 + 4.1) - 0.5) * 0.3;
    out.bosco = liscio(0.40, 0.60, v(this.B) + m) * (1 - liscio(0.25, 0.4, out.coltivo));
    return out;
  }

  vegetazione(x: number, z: number): Vegetazione {
    const T = this.terra(x, z), a = this.acqua(x, z);
    if (a && a.d < 0) return 0;
    if (this.strada(x, z) < 3) return 0;
    if (a && a.d < 26 && T.umido > 0.45 && rumore(x / 19, z / 19) > 0.5) return 4;
    if (T.coltivo > 0.45) return 0;
    return T.bosco > 0.5 ? 3 : T.bosco > 0.2 ? 2 : 1;
  }

  /** cosa cresce in una cella di 10 m del bosco fuori dal Palatino; h1, h2 = numeri a caso ma fissi della cella */
  albero(x: number, z: number, h1: number, h2_: number): AlberoFuori | null {
    if (this.strada(x, z) < 5) return null;
    const T = this.terra(x, z), a = this.acqua(x, z);
    if (a && a.d < 0) return a.d > -5 && a.larg > 20 && T.umido > 0.4 && h1 < 0.5 ? { specie: "canna_palustre", classe: 2, quanti: 2 } : null;
    if (a && a.d < (a.larg > 20 ? 45 : 16)) { // riva: canne, poi pioppi, salici e ontani
      if (a.d < 9 && rumore(x / 26, z / 26) > 0.52) return { specie: h2_ < 0.7 ? "canna_palustre" : "giunco", classe: 2, quanti: 3 };
      return h1 < 0.34 ? { specie: h2_ < 0.4 ? "pioppo" : h2_ < 0.75 ? "salice" : "ontano", classe: h1 < 0.2 ? 2 : 1, quanti: 1 } : null;
    }
    if (T.coltivo > 0.3) return h1 < 0.012 ? { specie: h2_ < 0.5 ? "fico" : "olmo", classe: 2, quanti: 1 } : null;
    if (T.bosco > 0.5) {
      const s = rumore(x / 160 + 3, z / 160); // il bosco cambia specie a macchie, non albero per albero
      return { specie: h2_ < 0.12 ? "olmo" : s + (h2_ - 0.5) * 0.5 > 0.55 ? "leccio" : "quercia", classe: h1 < 0.13 ? 3 : h1 < 0.8 ? 2 : 1, quanti: h1 > 0.3 ? 2 : 1 };
    }
    if (T.bosco > 0.15) return h1 < 0.3 ? { specie: h2_ < 0.5 ? "corniolo" : h2_ < 0.8 ? "leccio" : "quercia", classe: 1, quanti: 1 } : null;
    return h1 < 0.012 ? { specie: "quercia", classe: h2_ < 0.4 ? 3 : 2, quanti: 1 } : null;
  }

  /** luogo da scrivere sullo schermo: la città più vicina e quanto manca */
  luogo(x: number, z: number): { nome: string; km: number } {
    let nome = "Roma", d = Math.hypot(x - 370, z);
    for (const c of this.dati.citta) { const e = Math.hypot(x - c.x, z - c.z); if (e < d) { d = e; nome = c.nome; } }
    return { nome, km: d / 1000 };
  }
}
