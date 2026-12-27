// Territorio intorno alla mappa del Palatino: quote, fiumi, copertura del suolo, strade e villaggi per chilometri.
//
// Il mondo è continuo: la mappa di gioco (3×3 km, quella con la simulazione) è il riquadro centrale di una griglia di
// riquadri uguali. Qui ci sono solo le domande "com'è la terra in questo punto?": chi disegna le usa per costruire i
// riquadri intorno alla vista (src/render/riquadri.ts). Niente three.js e niente stato: stessi dati, stesso paesaggio.
//
// Due pacchetti: roma_veio.json (24×30 km, un punto ogni 30 m) e, intorno, tirreno.json (78×69 km fino al mare e alle
// miniere della Tolfa, un punto ogni 100 m). Dove si sovrappongono vale il primo, con un bordo sfumato (allarga).
//
// Fonte: public/territorio/*.json (tools/territorio/roma_veio.py, tirreno.py). Rilievo APPROSSIMATO [Ipotesi], non satellite: quando
// ci saranno le quote Copernicus cambia il file, non questo codice.
// Coordinate: metri di scena, x = est, z = sud, origine al centro del Palatino.

/** lato di un riquadro (m): uguale alla mappa del Palatino, che è il riquadro (0, 0) */
export const LATO_RIQUADRO = 3000;
const MEZZO = LATO_RIQUADRO / 2;
/** oltre questa distanza dal bordo del Palatino le quote sono solo quelle del pacchetto (m) */
const RACCORDO = 250;

/**
 * q = larghezza in ogni punto rispetto a quella piena (0,2 alla sorgente, poi strettoie e slarghi, imbuto alla foce); manca = 1 ovunque.
 * v = velocità della corrente (m/s), curva = quanto e da che parte gira (1/m, positivo = verso +z girando da +x), foce = larghezza di chi lo riceve
 */
export interface Fiume { nome: string; larghezza: number; profondita: number; p: number[]; y: number[]; q?: number[]; v?: number[]; curva?: number[]; foce?: number }
/** com'è la riva in un punto: quote 0..1. ansa > 0 = lato interno della curva (deposita), < 0 = esterno (scava) */
export interface Sponda { d: number; larg: number; ansa: number; sabbia: number; ghiaia: number; taglio: number }
/** fino a questa larghezza (m) un fiume è un affluente: il letto si adatta al terreno (adattaFiumi) */
const AFFLUENTE_M = 20;
export interface PaccoTerritorio {
  versione: number; x0: number; z0: number; passo: number; nx: number; nz: number;
  /** quote in decimetri: interi a 16 bit, differenze per riga, deflate, base64 */
  quote: string;
  /** 0..255: quanto è bosco, coltivato, umido (8 bit, stessa compressione) */
  copertura: { passo: number; nx: number; nz: number; bosco: string; coltivo: string; umido: string };
  fiumi: Fiume[];
  strade: { nome: string; p: number[] }[];
  guado: [number, number];
  citta: { nome: string; x: number; z: number }[];
  /** capanne da disegnare: x, z, modello, quarti di giro */
  case: [number, number, number, number][];
}
export interface Miniera { nome: string; tipo: "rame" | "ferro"; x: number; z: number }
/** il territorio largo: come l'altro, più mare, lago e miniere (un solo passo per quote, copertura e riva) */
export interface PaccoLargo extends Omit<PaccoTerritorio, "guado"> {
  /** distanza dalla riva di mare, stagni e lago: 128 + metri/10, sotto 128 è acqua */
  riva: string;
  lago: { nome: string; x: number; z: number; r: number; y: number };
  miniere: Miniera[];
}
interface Largo { d: PaccoLargo; H: Int16Array; B: Uint8Array; C: Uint8Array; U: Uint8Array; R: Uint8Array }
/** m: fascia al bordo del pacchetto fine dove si passa a quello largo */
const SFUMA = 900;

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

/** toglie gli spigoli a una linea (due giri di taglio degli angoli); i capi restano */
export function smussa(p: number[]): number[] {
  for (let g = 0; g < 2; g++) {
    const o = [p[0], p[1]];
    for (let i = 0; i + 3 < p.length; i += 2) for (const t of [0.25, 0.75]) o.push(p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t);
    o.push(p[p.length - 2], p[p.length - 1]); p = o;
  }
  return p;
}

/** scavi a cielo aperto: cinque fosse e i mucchi di detriti accanto (m da aggiungere alla quota) [Ipotesi] */
function scavo(m: Miniera, x: number, z: number, d: number): number {
  let h = 0;
  for (let i = 0; i < 5; i++) {
    const a = i * 1.9 + (m.tipo === "rame" ? 0.6 : 0), r = i ? 46 : 0, px = m.x + Math.cos(a) * r - x, pz = m.z + Math.sin(a) * r - z, R = 17 + ((i * 7) % 5) * 2;
    h -= (5 + (i % 3) * 1.5) * (1 - liscio(R * 0.35, R, Math.hypot(px, pz))); h += 4.5 * (1 - liscio(2, 15, Math.hypot(px + Math.cos(a) * 31, pz + Math.sin(a) * 31)));
  }
  return h * (1 - liscio(110, 170, d));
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
  /** meno(l, i, t) = quanto togliere alla distanza per la linea l nel tratto i (mezza larghezza di un fiume) */
  vicino(x: number, z: number, meno: ((l: number, i: number, t: number) => number) | null, out: { d: number; l: number; i: number; t: number }): boolean {
    out.d = 1e9; const v = this.caselle.get(this.chiave(Math.floor(x / CASELLA), Math.floor(z / CASELLA))); if (!v) return false;
    for (const k of v) {
      const s = this.t[k], px = x - s.ax, pz = z - s.az, t = Math.min(1, Math.max(0, (px * s.ux + pz * s.uz) / s.q));
      const d = Math.hypot(px - s.ux * t, pz - s.uz * t) - (meno ? meno(s.l, s.i, t) : 0);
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
  strade: Percorso[];
  fiumi: Percorso[];
  miniere: Miniera[] = [];
  private largo: Largo | null = null;
  private lFiumi!: Linee; private lGrandi!: Linee; private lPiccoli!: Linee; private lStrade: Linee;
  /** numero del fiume (in dati.fiumi) per ogni linea di lGrandi e lPiccoli */
  private nGrandi: number[] = []; private nPiccoli: number[] = [];
  private tmp = { d: 0, l: 0, i: 0, t: 0 };
  /** quota vera del bordo del Palatino (m), compresi gli scavi: i riquadri ci si attaccano senza gradino */
  bordo: ((x: number, z: number) => number) | null = null;

  constructor(readonly dati: PaccoTerritorio, private H: Int16Array, private B: Uint8Array, private C: Uint8Array, private U: Uint8Array) {
    this.strade = dati.strade.map((s) => new Percorso(s.nome, s.p));
    this.fiumi = dati.fiumi.map((s) => new Percorso(s.nome, s.p));
    this.indicizza(); this.lStrade = new Linee(dati.strade.map((f) => f.p), 60);
  }

  static async leggi(d: PaccoTerritorio): Promise<Territorio> {
    const c = d.copertura;
    const [q, b, k, u] = await Promise.all([sgonfia(d.quote), sgonfia(c.bosco), sgonfia(c.coltivo), sgonfia(c.umido)]);
    const H = new Int16Array(q.buffer, 0, d.nx * d.nz);
    somma(H, d.nx, d.nz); for (const a of [b, k, u]) somma(a, c.nx, c.nz);
    const T = new Territorio(d, H, b, k, u); T.adattaFiumi(d.fiumi);
    return T;
  }

  /** aggiunge il territorio largo intorno: fiumi, strade, città e capanne si sommano a quelli che c'erano */
  async allarga(d: PaccoLargo): Promise<this> {
    const c = d.copertura, [q, b, k, u, r] = await Promise.all([sgonfia(d.quote), sgonfia(c.bosco), sgonfia(c.coltivo), sgonfia(c.umido), sgonfia(d.riva)]);
    const H = new Int16Array(q.buffer, 0, d.nx * d.nz); somma(H, d.nx, d.nz); for (const a of [b, k, u, r]) somma(a, d.nx, d.nz);
    this.largo = { d, H, B: b, C: k, U: u, R: r }; this.miniere = d.miniere;
    const D = this.dati; this.originali = [...this.originali, ...d.fiumi]; D.strade = [...D.strade, ...d.strade]; D.citta = [...D.citta, ...d.citta]; D.case = [...D.case, ...d.case];
    this.strade = D.strade.map((s) => new Percorso(s.nome, s.p)); this.lStrade = new Linee(D.strade.map((f) => f.p), 60);
    this.preparaMonti();
    this.adattaFiumi(this.originali); // si rifà dai tracciati di partenza: ora il terreno intorno è un altro
    return this;
  }
  private originali: Fiume[] = []; private ansaVicina = 0;
  private indicizza() {
    const F = this.dati.fiumi; this.nGrandi = []; this.nPiccoli = []; F.forEach((f, i) => (f.larghezza > AFFLUENTE_M ? this.nGrandi : this.nPiccoli).push(i));
    this.fiumi = F.map((f) => new Percorso(f.nome, f.p));
    this.lFiumi = new Linee(F.map((f) => f.p), 180); this.lGrandi = new Linee(this.nGrandi.map((i) => F[i].p), 180); this.lPiccoli = new Linee(this.nPiccoli.map((i) => F[i].p), 180);
  }

  /**
   * Affluenti d'accordo col terreno (richiesta utente 2026-12-26: «il fiume finisce prima di unirsi, dove iniziano sembrano rampe»).
   * I tracciati portano una quota dell'acqua calcolata altrove: dove stava sopra il suolo nasceva un terrapieno. Qui la quota si rifà
   * dal terreno vero: sempre sotto le due sponde, sempre in discesa; l'ultimo tratto arriva al centro del fiume che lo riceve.
   * Alla sorgente è un filo d'acqua e cresce scendendo. I fiumi larghi non si toccano: ponti e traghetti contano su quelli.
   */
  private adattaFiumi(origine: Fiume[]) {
    this.originali = origine; const fatti = new Map<Fiume, Fiume>(), PASSO = 20;
    const ordine = [...origine].sort((a, b) => b.larghezza - a.larghezza);
    for (const f of ordine) {
      if (f.larghezza > AFFLUENTE_M) {
        // anche un fiume largo (Aniene) può finire in uno più largo: la foce si disegna sfumata
        const n = f.p.length, x = f.p[n - 2], z = f.p[n - 1]; let foce = 0;
        for (const g of fatti.values()) if (g.larghezza > f.larghezza * 1.5) for (let i = 0; i < g.y.length; i++) if (Math.hypot(g.p[i * 2] - x, g.p[i * 2 + 1] - z) < g.larghezza * 0.6) foce = g.larghezza;
        fatti.set(f, this.corre({ ...f, foce })); continue;
      }
      let p = [...f.p], arrivo = -Infinity; const ex = p[p.length - 2], ez = p[p.length - 1];
      // chi lo riceve: il fiume più grande entro 500 m dalla fine
      let b = 500, px = 0, pz = 0, riceve = 0;
      for (const g of fatti.values()) for (let i = 0; i + 1 < g.y.length; i++) {
        const ax = g.p[i * 2], az = g.p[i * 2 + 1], ux = g.p[i * 2 + 2] - ax, uz = g.p[i * 2 + 3] - az, t = Math.min(1, Math.max(0, ((ex - ax) * ux + (ez - az) * uz) / (ux * ux + uz * uz || 1e-6)));
        const d = Math.hypot(ax + ux * t - ex, az + uz * t - ez); if (d < b) { b = d; riceve = g.larghezza; px = ax + ux * t; pz = az + uz * t; arrivo = g.y[i] + (g.y[i + 1] - g.y[i]) * t; }
      }
      if (arrivo > -Infinity && b > 1) p.push(px, pz);
      // anse: la valle resta quella, il letto ci serpeggia dentro; dritto solo alla sorgente e alla foce
      { const L0 = new Percorso("", p), k = Math.max(3, Math.ceil(L0.lunghezza / 14) + 1), t = { x: 0, z: 0, dir: 0 }, passo = L0.lunghezza / (k - 1), A = f.larghezza * 1.5 + 7, onda = f.larghezza * 7 + 45, seme = f.nome.length * 17.3; p = [];
        for (let i = 0; i < k; i++) {
          const s = i * passo; L0.punto(s, t);
          const a = A * 2 * ((rumore(s / onda, seme) - 0.5) * 1.5 + (rumore(s / (onda * 0.42), seme + 5) - 0.5) * 0.5) * liscio(0, 150, s) * liscio(0, 90, L0.lunghezza - s);
          p.push(t.x + Math.cos(t.dir) * a, t.z - Math.sin(t.dir) * a);
        }
        p = smussa(p); }
      // punti fitti: fra due punti lontani il terreno potrebbe scendere sotto l'acqua
      const L = new Percorso("", p), n = Math.max(2, Math.ceil(L.lunghezza / PASSO) + 1), o = { x: 0, z: 0, dir: 0 }, s = L.lunghezza / (n - 1); p = [];
      const y = new Array<number>(n), q = new Array<number>(n); let min = Infinity;
      for (let i = 0; i < n; i++) {
        L.punto(i * s, o); p.push(o.x, o.z);
        const vario = 0.62 + 0.95 * rumore((i * s) / 95, f.nome.length * 7.7), resta = L.lunghezza - i * s; // strettoie e slarghi
        q[i] = (0.2 + 0.8 * liscio(0, 500, i * s)) * (arrivo > -Infinity ? vario + (2.3 - vario) * (1 - liscio(0, f.larghezza * 5 + 20, resta)) : vario); // alla foce si apre a imbuto
        // il punto più basso della sezione, fino a 36 m di lato: un ruscello sta in fondo alla valle, non a mezza costa
        const nx = Math.cos(o.dir), nz = -Math.sin(o.dir), m0 = (f.larghezza / 2) * q[i]; let g = this.suolo(o.x, o.z);
        for (const m of [5, 14, 24, 36]) g = Math.min(g, this.suolo(o.x + nx * (m0 + m), o.z + nz * (m0 + m)), this.suolo(o.x - nx * (m0 + m), o.z - nz * (m0 + m)));
        min = Math.min(min, g - 0.15 - 0.5 * q[i]);
        y[i] = Math.max(min, arrivo, 0.05);
      }
      if (arrivo > -Infinity) y[n - 1] = arrivo;
      for (let i = n - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] + 0.2 * s); // niente cascate: una valletta al posto del salto
      fatti.set(f, this.corre({ ...f, p, y, q, foce: arrivo > -Infinity ? riceve : 0 }));
    }
    this.dati.fiumi = origine.map((f) => fatti.get(f)!); this.indicizza();
  }
  /**
   * Forza del fiume: velocità dalla pendenza e dalla profondità (formula di Manning, scabrezza 0,035 nei grandi e 0,05 nei fossi [Probabile]),
   * poi continuità: la stessa acqua corre nelle strettoie e rallenta negli slarghi. E la curvatura, che decide dove scava e dove deposita.
   */
  private corre(f: Fiume): Fiume {
    const n = f.y.length, v = new Array<number>(n), c = new Array<number>(n), P = f.p, L = new Percorso("", P), grande = f.larghezza > AFFLUENTE_M, R = grande ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - R), b = Math.min(n - 1, i + R), S = Math.max(5e-5, (f.y[a] - f.y[b]) / Math.max(1, L.s[b] - L.s[a])), q = f.q ? f.q[i] : 1;
      v[i] = Math.min(4, Math.max(0.1, (Math.pow(f.profondita * 0.8, 2 / 3) * Math.sqrt(S)) / (grande ? 0.035 : 0.05) / Math.max(0.5, q)));
      const ux = P[i * 2] - P[a * 2], uz = P[i * 2 + 1] - P[a * 2 + 1], wx = P[b * 2] - P[i * 2], wz = P[b * 2 + 1] - P[i * 2 + 1], lu = Math.hypot(ux, uz) || 1, lw = Math.hypot(wx, wz) || 1;
      c[i] = Math.asin(Math.max(-1, Math.min(1, (ux * wz - uz * wx) / (lu * lw)))) / ((lu + lw) / 2);
    }
    f.v = v; f.curva = c; return f;
  }
  /** velocità (m/s) e verso della corrente nel fiume più vicino; null se non c'è acqua che corre */
  corrente(x: number, z: number): { v: number; dx: number; dz: number } | null {
    const a = this.acqua(x, z); if (!a || a.d >= 0) return null;
    const T = this.tmp, f = this.dati.fiumi[T.l], i = T.i, ux = f.p[i * 2 + 2] - f.p[i * 2], uz = f.p[i * 2 + 3] - f.p[i * 2 + 1], l = Math.hypot(ux, uz) || 1;
    const riva = Math.min(1, 0.25 + (-a.d / (f.larghezza * 0.3)) * 0.85); // a riva l'attrito la ferma
    return { v: (f.v ? f.v[i] : 0.8) * riva, dx: ux / l, dz: uz / l };
  }
  /** tipo di riva: sabbia dentro le curve lente, ghiaia dove l'acqua corre, terra tagliata fuori dalle curve; altrove erba fino all'acqua */
  sponda(x: number, z: number): Sponda | null {
    const a = this.acqua(x, z); if (!a || a.d > 60) return null;
    const T = this.tmp, f = this.dati.fiumi[T.l], v = f.v ? f.v[T.i] : 0.8, ansa = this.ansa(f, T.i, x, z), m = rumore(x / 47 + 3, z / 47), g = a.larg > AFFLUENTE_M;
    const B = (g ? 8 + 40 * Math.max(0, ansa) : 2 + 7 * Math.max(0, ansa)) * (0.3 + 1.5 * m) * (ansa < -0.3 ? 0.3 : 1), dep = 1 - liscio(B * 0.55, B + 1, a.d);
    const lento = 1 - liscio(0.9, 1.9, v);
    return { d: a.d, larg: a.larg, ansa, sabbia: dep * lento, ghiaia: dep * (1 - lento), taglio: liscio(0.2, 0.6, -ansa) * (1 - liscio(g ? 5 : 2, g ? 12 : 6, a.d)) };
  }
  /** -1..1: quanto il punto sta dentro (+) o fuori (-) dalla curva */
  private ansa(f: Fiume, i: number, x: number, z: number): number {
    if (!f.curva) return 0;
    const ax = f.p[i * 2], az = f.p[i * 2 + 1], lato = Math.sign((f.p[i * 2 + 2] - ax) * (z - az) - (f.p[i * 2 + 3] - az) * (x - ax));
    return Math.max(-1, Math.min(1, lato * f.curva[i] * f.larghezza * (f.larghezza > AFFLUENTE_M ? 7 : 4)));
  }
  private cresciuto(f: Fiume, i: number, t: number): number { return f.q ? f.q[i] + (f.q[i + 1] - f.q[i]) * t : 1; }

  /** tutto il territorio conosciuto (m di scena) */
  get area() { const d = this.largo?.d ?? this.dati; return { x0: d.x0, z0: d.z0, x1: d.x0 + (d.nx - 1) * d.passo, z1: d.z0 + (d.nz - 1) * d.passo }; }
  get lago() { return this.largo?.d.lago ?? null; }

  /** quanto vale il pacchetto fine in un punto: 1 dentro, 0 fuori, sfumato sul suo bordo */
  private fine(x: number, z: number): number {
    if (!this.largo) return 1;
    const d = this.dati;
    return liscio(0, SFUMA, Math.min(x - d.x0, d.x0 + (d.nx - 1) * d.passo - x, z - d.z0, d.z0 + (d.nz - 1) * d.passo - z));
  }
  private bil(A: Uint8Array, x: number, z: number): number {
    const d = this.largo!.d, n = d.nx, fx = Math.min(n - 1.001, Math.max(0, (x - d.x0) / d.passo)), fz = Math.min(d.nz - 1.001, Math.max(0, (z - d.z0) / d.passo));
    const i = Math.floor(fx), j = Math.floor(fz), t = fx - i, u = fz - j, k = j * n + i;
    return (A[k] * (1 - t) + A[k + 1] * t) * (1 - u) + (A[k + n] * (1 - t) + A[k + n + 1] * t) * u;
  }
  // ---------- montagne: i dati a 100 m per punto le hanno lisce e basse ----------
  /** 0..1 ogni 300 m: dove il monte può crescere. Zero vicino a strade, villaggi, miniere e laghi: lì il terreno resta quello che la gente percorre */
  private MM: Float32Array | null = null; private mm = { nx: 0, nz: 0 };
  private preparaMonti() {
    const A = this.area, P = 300, nx = Math.ceil((A.x1 - A.x0) / P) + 1, nz = Math.ceil((A.z1 - A.z0) / P) + 1, D = new Float32Array(nx * nz).fill(1e9), o = { x: 0, z: 0, dir: 0 };
    const segna = (x: number, z: number, r = 0) => { const i = Math.round((x - A.x0) / P), j = Math.round((z - A.z0) / P); if (i >= 0 && j >= 0 && i < nx && j < nz) D[j * nx + i] = Math.min(D[j * nx + i], -r); };
    for (const s of this.strade) for (let d = 0; d < s.lunghezza; d += 150) { s.punto(d, o); segna(o.x, o.z); }
    for (const c of [...this.dati.citta, ...this.miniere]) segna(c.x, c.z, 700);
    for (const [x, z] of this.dati.case) segna(x, z, 100);
    const g = this.lago; if (g) for (let a = -g.r; a <= g.r; a += P) for (let b = -g.r; b <= g.r; b += P) if (Math.hypot(a, b) < g.r) segna(g.x + a, g.z + b, 300);
    // distanza approssimata in due passate
    const q = P * 1.414;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; let v = D[k]; if (i) v = Math.min(v, D[k - 1] + P); if (j) { v = Math.min(v, D[k - nx] + P); if (i) v = Math.min(v, D[k - nx - 1] + q); if (i < nx - 1) v = Math.min(v, D[k - nx + 1] + q); } D[k] = v; }
    for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; let v = D[k]; if (i < nx - 1) v = Math.min(v, D[k + 1] + P); if (j < nz - 1) { v = Math.min(v, D[k + nx] + P); if (i) v = Math.min(v, D[k + nx - 1] + q); if (i < nx - 1) v = Math.min(v, D[k + nx + 1] + q); } D[k] = v; }
    for (let k = 0; k < D.length; k++) D[k] = liscio(200, 1900, D[k]);
    this.MM = D; this.mm = { nx, nz };
  }
  /** quota in più di un monte (m): sotto i 150 m niente, così le colline salgono dolci; sopra crinali e valloni [Ipotesi] */
  private monte(x: number, z: number, h: number): number {
    const D = this.MM; if (!D || h < 150) return 0;
    const A = this.area, { nx, nz } = this.mm, fx = Math.min(nx - 1.001, Math.max(0, (x - A.x0) / 300)), fz = Math.min(nz - 1.001, Math.max(0, (z - A.z0) / 300)), i = Math.floor(fx), j = Math.floor(fz), t = fx - i, u = fz - j, k = j * nx + i;
    const m = (D[k] * (1 - t) + D[k + 1] * t) * (1 - u) + (D[k + nx] * (1 - t) + D[k + nx + 1] * t) * u; if (m <= 0) return 0;
    const s = h - 150, cr = (a: number, o: number) => { const v = 1 - Math.abs(rumore(x / a + o, z / a - o) * 2 - 1); return v * v; }; // crinali: il rumore piegato in due
    const r = cr(1150, 3) * 0.62 + cr(430, 11) * 0.27 + cr(150, 23) * 0.11;
    return m * (s * 0.35 + Math.min(330, s * 0.95) * r);
  }

  private rv = { d: 0, y: 0 };
  /** acqua ferma (mare, stagni, lago): d = metri dalla riva, negativi in acqua, precisi fino a circa 1 km; y = pelo. null = lontana */
  riva(x: number, z: number): { d: number; y: number } | null {
    const L = this.largo; if (!L) return null;
    const v = this.bil(L.R, x, z); if (v > 200) return null;
    const o = this.rv, d = (v - 128) * 10, g = L.d.lago;
    o.d = Math.abs(d) < 200 ? d + (rumore(x / 90, z / 90) - 0.5) * 30 + (rumore(x / 24, z / 24) - 0.5) * 8 : d;
    o.y = Math.hypot(x - g.x, z - g.z) < g.r ? g.y : 0;
    return o;
  }

  /** il punto sta nella mappa di gioco del Palatino? */
  static dentro(x: number, z: number): boolean { return Math.abs(x) <= MEZZO && Math.abs(z) <= MEZZO; }
  /** riquadro di un punto: (0, 0) è il Palatino, colonne verso est e righe verso nord */
  static riquadro(x: number, z: number): [number, number] { return [Math.floor((x + MEZZO) / LATO_RIQUADRO), -Math.floor((z + MEZZO) / LATO_RIQUADRO)]; }
  /** limiti entro cui si può spostare la vista: un margine prima della fine dei dati */
  get limiti() { const d = this.area, m = 1500; return { x0: d.x0 + m, x1: d.x1 - m, z0: d.z0 + m, z1: d.z1 - m }; }

  /** quota del pacchetto (m) senza alvei né rugosità: basta per la vista lontanissima */
  rilievo(x: number, z: number): number { return this.grezza(x, z); }

  /** quota dei pacchetti: quella fine dove c'è, quella larga intorno */
  private grezza(x: number, z: number): number { const h = this.liscia(x, z); return h + this.monte(x, z, h); }
  private liscia(x: number, z: number): number {
    const w = this.fine(x, z);
    return w >= 1 ? this.cubica(this.dati, this.H, x, z) : w <= 0 ? this.cubica(this.largo!.d, this.largo!.H, x, z) : this.cubica(this.dati, this.H, x, z) * w + this.cubica(this.largo!.d, this.largo!.H, x, z) * (1 - w);
  }
  /** curva morbida fra i punti di una griglia (oltre il bordo dei dati resta la quota del bordo) */
  private cubica(g: { x0: number; z0: number; passo: number; nx: number; nz: number }, H: Int16Array, x: number, z: number): number {
    const { x0, z0, passo, nx, nz } = g;
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / passo)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / passo));
    const i = Math.floor(fx), j = Math.floor(fz), t = fx - i, u = fz - j;
    const i0 = i ? i - 1 : 0, i2 = i + 1, i3 = i + 2 < nx ? i + 2 : nx - 1;
    const a = ((-0.5 * t + 1) * t - 0.5) * t, b = (1.5 * t - 2.5) * t * t + 1, c = ((-1.5 * t + 2) * t + 0.5) * t, d = (0.5 * t - 0.5) * t * t;
    const riga = (r: number) => { const k = r * nx; return H[k + i0] * a + H[k + i] * b + H[k + i2] * c + H[k + i3] * d; };
    return (riga(j ? j - 1 : 0) * (((-0.5 * u + 1) * u - 0.5) * u) + riga(j) * ((1.5 * u - 2.5) * u * u + 1)
      + riga(j + 1) * (((-1.5 * u + 2) * u + 0.5) * u) + riga(j + 2 < nz ? j + 2 : nz - 1) * ((0.5 * u - 0.5) * u * u)) / 10;
  }

  /** fiume più vicino: d = distanza dalla riva (negativa in acqua), y = pelo dell'acqua, prof = profondità al centro, larg = larghezza piena */
  acqua(x: number, z: number): { d: number; y: number; prof: number; larg: number } | null { return this.presso(this.lFiumi, null, x, z); }
  private presso(L: Linee, nomi: number[] | null, x: number, z: number): { d: number; y: number; prof: number; larg: number } | null {
    const T = this.tmp, F = this.dati.fiumi, di = (l: number) => F[nomi ? nomi[l] : l];
    if (!L.vicino(x, z, (l, i, t) => { const f = di(l); return (f.larghezza / 2) * this.cresciuto(f, i, t); }, T)) return null;
    const f = di(T.l);
    // riva viva: rientranze, lingue di sabbia dentro la curva, scalzamento fuori. Vicino al Palatino si torna al tracciato, per combaciare
    const k = liscio(0, 260, Math.max(Math.abs(x), Math.abs(z)) - MEZZO), g = f.larghezza > AFFLUENTE_M;
    if (k > 0 && T.d < 70) {
      const an = this.ansa(f, T.i, x, z), am = g ? 15 : f.larghezza * 0.3;
      T.d += k * (((rumore(x / 61 + 11, z / 61) - 0.5) * am + (rumore(x / 19, z / 19 + 8) - 0.5) * am * 0.4) * (an < -0.2 ? 0.5 : 1) + (an > 0 ? an * f.larghezza * 0.12 : an * f.larghezza * 0.04));
    }
    return { d: T.d, y: f.y[T.i] + (f.y[T.i + 1] - f.y[T.i]) * T.t, prof: f.profondita * this.cresciuto(f, T.i, T.t), larg: f.larghezza };
  }
  /** suolo com'è senza alvei, miniere e spiagge, ma con la sua rugosità */
  private suolo(x: number, z: number): number {
    let h = this.grezza(x, z);
    const bd = Math.max(Math.abs(x), Math.abs(z)) - MEZZO;
    if (bd > 40) { const k = liscio(40, 400, bd); h += ((rumore(x / 38, z / 38) - 0.5) * 1.5 + (rumore(x / 11, z / 11) - 0.5) * 0.35) * k; }
    const w = 1 - this.fine(x, z);
    if (w > 0) h += ((rumore(x / 210 + 7, z / 210) - 0.5) * 9 + (rumore(x / 85, z / 85 + 3) - 0.5) * 4) * w * liscio(6, 90, h); // i colli a 100 m per punto sarebbero lisci
    return h;
  }

  /**
   * quota del suolo (m), alvei scavati compresi. passo = distanza fra i punti di chi disegna: da lontano gli alvei si
   * allargano un po', altrimenti fra due punti radi il fiume sparirebbe sotto terra.
   */
  quota(x: number, z: number, passo = 0): number {
    let h = this.suolo(x, z);
    const bd = Math.max(Math.abs(x), Math.abs(z)) - MEZZO;
    for (const m of this.miniere) { const d = Math.hypot(x - m.x, z - m.z); if (d < 170) h += scavo(m, x, z, d); }
    const s = this.riva(x, z);
    if (s && s.d < 130) h = s.d < 0 ? s.y - 0.1 - Math.min(35, -s.d * 0.035) : s.y - 0.1 + s.d * 0.03 + (Math.max(h, s.y + 0.6) - s.y + 0.1 - s.d * 0.03) * liscio(15, 130, s.d);
    // prima il fiume grande, poi l'affluente che ci entra: così la foce resta aperta anche dentro la sponda del grande
    const a = this.presso(this.lGrandi, this.nGrandi, x, z); this.ansaVicina = a && a.d > 0 && a.d < 42 ? this.ansa(this.dati.fiumi[this.nGrandi[this.tmp.l]], this.tmp.i, x, z) : 0;
    const mare = !!s && s.d < -20;
    if (a && a.d < 60 + passo && !mare) {
      const d = a.d - (passo > 8 ? Math.min(40, passo * 0.75) : 0), R = 42;
      if (d <= 0) h = a.y - a.prof * Math.min(1, -d / (a.larg * 0.28));
      else if (d < R) { // dentro la curva una spiaggia lunga e bassa, fuori un gradino di terra tagliata
        const an = this.ansaVicina, R1 = an < 0 ? R + an * 31 : R, piede = 0.05 - 0.022 * Math.max(0, an);
        if (d < R1) h = a.y + 0.03 + d * piede + (Math.max(h, a.y + 0.5) - a.y - 0.03 - d * piede) * liscio(0, R1, d); else h = Math.max(h, a.y + 0.5);
      }
    }
    if (!mare && !(a && a.d < 0)) {
      const c = this.presso(this.lPiccoli, this.nPiccoli, x, z);
      if (c) {
        const d = c.d - Math.min(40, passo * 0.85), alto = Math.max(0, h - c.y), R = Math.min(90, 11 + alto * 1.8); // valle tanto più larga quanto più è incassata
        if (d <= 0) h = Math.min(h, c.y - (c.prof + Math.min(2, passo * 0.08)) * Math.min(1, -d / (c.larg * 0.28)) + 0.02); // maglia larga: letto più largo e fondo, sennò la terra copre l'acqua a tratti
        else if (d < R) h = Math.min(h, c.y + 0.03 + d * 0.09 + (h - c.y - 0.03 - d * 0.09) * liscio(0, R, d)); // solo scavo, mai terrapieno
      }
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
  profondita(x: number, z: number): number { const s = this.riva(x, z); if (s && s.d < 0) { const y = s.y; return Math.max(0, y - this.quota(x, z)); } const a = this.acqua(x, z); return a && a.d < 0 ? Math.max(0, a.y - this.quota(x, z)) : 0; }

  /** Strada fra due punti che non passa fiumi larghi più di `oltreM` né mare e laghi: A* a passi di 60 m, evita le salite. null = non c'è */
  stradaLibera(da: { x: number; z: number }, a: { x: number; z: number }, oltreM: number, chiusa: (x: number, z: number) => boolean = () => false): number[] | null {
    const P = 60, M = 2400, x0 = Math.min(da.x, a.x) - M, z0 = Math.min(da.z, a.z) - M, nx = Math.ceil((Math.abs(da.x - a.x) + 2 * M) / P) + 1, nz = Math.ceil((Math.abs(da.z - a.z) + 2 * M) / P) + 1;
    const X = (k: number) => x0 + (k % nx) * P, Z = (k: number) => z0 + Math.floor(k / nx) * P, stato = new Uint8Array(nx * nz), H = new Float32Array(nx * nz);
    const libera = (k: number) => {
      if (!stato[k]) { const x = X(k), z = Z(k), w = this.acqua(x, z), s = this.riva(x, z); H[k] = this.grezza(x, z); stato[k] = (w && w.larg > oltreM && w.d < 45) || (s && s.d < 45) || chiusa(x, z) ? 2 : 1; }
      return stato[k] === 1;
    };
    const vicina = (p: { x: number; z: number }) => { let b = -1, d0 = 400; for (let k = 0; k < nx * nz; k++) { const d = Math.hypot(X(k) - p.x, Z(k) - p.z); if (d < d0 && libera(k)) { d0 = d; b = k; } } return b; };
    const S = vicina(da), G = vicina(a); if (S < 0 || G < 0) return null;
    const costo = new Float64Array(nx * nz).fill(Infinity), prima = new Int32Array(nx * nz).fill(-1), fatto = new Uint8Array(nx * nz), coda: [number, number][] = [];
    const meno = (p: [number, number], q: [number, number]) => p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]);
    const metti = (e: [number, number]) => { let i = coda.push(e) - 1; while (i) { const g = (i - 1) >> 1; if (!meno(coda[i], coda[g])) break; [coda[i], coda[g]] = [coda[g], coda[i]]; i = g; } };
    const togli = () => { const t = coda[0], u = coda.pop()!; if (coda.length) { coda[0] = u; for (let i = 0; ; ) { let k = 2 * i + 1; if (k >= coda.length) break; if (k + 1 < coda.length && meno(coda[k + 1], coda[k])) k++; if (!meno(coda[k], coda[i])) break; [coda[i], coda[k]] = [coda[k], coda[i]]; i = k; } } return t[1]; };
    const stima = (k: number) => Math.hypot(X(k) - X(G), Z(k) - Z(G)); costo[S] = 0; metti([stima(S), S]);
    while (coda.length) {
      const n = togli(); if (fatto[n]) continue; fatto[n] = 1; if (n === G) break;
      const i = n % nx, j = Math.floor(n / nx);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if ((!di && !dj) || i + di < 0 || j + dj < 0 || i + di >= nx || j + dj >= nz) continue;
        const m = n + dj * nx + di; if (fatto[m] || !libera(m)) continue;
        const d = Math.hypot(di, dj) * P, c = costo[n] + d + 14 * Math.abs(H[m] - H[n]);
        if (c + 1e-9 < costo[m]) { costo[m] = c; prima[m] = n; metti([c + stima(m), m]); }
      }
    }
    if (!fatto[G]) return null;
    const nodi: number[] = []; for (let k = G; k >= 0; k = prima[k]) nodi.push(k); nodi.reverse();
    return smussa(nodi.flatMap((k) => [X(k), Z(k)]));
  }

  /** distanza (m) dalla strada più vicina, 1e9 se lontana */
  strada(x: number, z: number): number { return this.lStrade.vicino(x, z, null, this.tmp) ? this.tmp.d : 1e9; }

  /** copertura 0..1, con i margini mossi dal rumore perché boschi e campi non abbiano la forma dei dati a 60 m */
  terra(x: number, z: number, out: Terra = { bosco: 0, coltivo: 0, umido: 0 }): Terra {
    this.copertura(x, z, out);
    const m = (rumore(x / 74 + 9.3, z / 74) - 0.5) * 0.5 + (rumore(x / 23, z / 23 + 4.1) - 0.5) * 0.3;
    out.bosco = liscio(0.40, 0.60, out.bosco + m) * (1 - liscio(0.25, 0.4, out.coltivo));
    return out;
  }
  /** copertura 0..1 come sta nei pacchetti */
  copertura(x: number, z: number, out: Terra): Terra {
    const c = this.dati.copertura;
    const fx = Math.min(c.nx - 1.001, Math.max(0, (x - this.dati.x0) / c.passo)), fz = Math.min(c.nz - 1.001, Math.max(0, (z - this.dati.z0) / c.passo));
    const i = Math.floor(fx), j = Math.floor(fz), t = fx - i, u = fz - j, k = j * c.nx + i;
    const w0 = (1 - t) * (1 - u), w1 = t * (1 - u), w2 = (1 - t) * u, w3 = t * u, n = c.nx;
    const v = (A: Uint8Array) => (A[k] * w0 + A[k + 1] * w1 + A[k + n] * w2 + A[k + n + 1] * w3) / 255;
    const p = this.fine(x, z), L = this.largo;
    const mix = (A: Uint8Array, G: Uint8Array | undefined) => (p >= 1 || !G ? v(A) : p <= 0 ? this.bil(G, x, z) / 255 : v(A) * p + (this.bil(G, x, z) / 255) * (1 - p));
    out.coltivo = mix(this.C, L?.C); out.umido = mix(this.U, L?.U);
    out.bosco = mix(this.B, L?.B);
    return out;
  }

  /** quanto è scavato (negativo) o ammucchiato (positivo) il terreno in una miniera (m) */
  scavato(m: Miniera, x: number, z: number): number { return scavo(m, x, z, Math.hypot(x - m.x, z - m.z)); }
  /** la miniera in cui cade il punto (terra smossa e detriti), o null */
  miniera(x: number, z: number): Miniera | null { for (const m of this.miniere) if (Math.hypot(x - m.x, z - m.z) < 90 + (rumore(x / 30, z / 30) - 0.5) * 40) return m; return null; }

  vegetazione(x: number, z: number): Vegetazione {
    const T = this.terra(x, z), a = this.acqua(x, z);
    if (a && a.d < 0) return 0;
    const s = this.riva(x, z); if (s && s.d < 25) return 0; // acqua e spiaggia
    if (this.miniera(x, z)) return 0;
    if (this.strada(x, z) < 3) return 0;
    if (a && a.d < 26 && T.umido > 0.45 && rumore(x / 19, z / 19) > 0.5) return 4;
    if (T.coltivo > 0.45) return 0;
    return T.bosco > 0.5 ? 3 : T.bosco > 0.2 ? 2 : 1;
  }

  /** cosa cresce in una cella di 10 m del bosco fuori dal Palatino; h1, h2 = numeri a caso ma fissi della cella */
  albero(x: number, z: number, h1: number, h2_: number): AlberoFuori | null {
    if (this.strada(x, z) < 5) return null;
    const s = this.riva(x, z); if ((s && s.d < 45) || this.miniera(x, z)) return null;
    const T = this.terra(x, z), a = this.acqua(x, z);
    if (a && a.d < 0) return a.d > -5 && a.larg > 20 && T.umido > 0.4 && h1 < 0.5 ? { specie: "canna_palustre", classe: 2, quanti: 2 } : null;
    if (a && a.d < (a.larg > 20 ? 45 : 16)) { // riva: canne, poi pioppi, salici e ontani
      if (a.d < 9 && rumore(x / 26, z / 26) > 0.52) return { specie: h2_ < 0.7 ? "canna_palustre" : "giunco", classe: 2, quanti: 3 };
      return h1 < 0.34 ? { specie: h2_ < 0.4 ? "pioppo" : h2_ < 0.75 ? "salice" : "ontano", classe: h1 < 0.2 ? 2 : 1, quanti: 1 } : null;
    }
    if (T.coltivo > 0.3) return h1 < 0.012 ? { specie: h2_ < 0.5 ? "fico" : "olmo", classe: 2, quanti: 1 } : null;
    if (T.bosco > 0.15 && h1 < 0.93) { // sulla pietra nuda resta solo qualche pianta: la parete si deve vedere
      if (Math.hypot(this.grezza(x + 8, z) - this.grezza(x - 8, z), this.grezza(x, z + 8) - this.grezza(x, z - 8)) / 16 > 0.27) return h1 < 0.1 ? { specie: "corniolo", classe: 1, quanti: 1 } : null;
    }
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
