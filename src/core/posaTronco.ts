/**
 * Appoggio di un tronco (cilindro orizzontale) su un terreno irregolare.
 *
 * Modello rigido, senza affondo: il tronco poggia su una retta che sta sopra tutti i punti del
 * terreno sotto di lui (lungo la sua lunghezza e per tutta la sua larghezza). La distanza dal
 * terreno è la distanza massima fra fondo del tronco e terreno sotto di lui. La penetrazione
 * effettiva è zero per costruzione: il terreno non viene mai spostato per adattarsi al tronco.
 *
 * Il risultato è accettato solo se: distanza ≤ distanzaMax, contatti su entrambi i lati del centro,
 * penetrazione ≤ penetrazioneMax (default 0). Le tolleranze sono parametri espliciti.
 *
 * Funzione pura: nessuna dipendenza da three.js. Il terreno è dato come funzione quota(x, z).
 */

export type Punto3 = [number, number, number];

/** tolleranze di default, documentate. Il solver non le usa per affondare nulla: servono solo al verdetto */
export const TOLLERANZE = {
  /** distanza massima accettata fra tronco e terreno (m) */
  distanzaMax: 0.05,
  /** penetrazione massima accettata nel terreno (m). Default 0: nessun affondo */
  penetrazioneMax: 0,
  /** un punto è un contatto se dista dal terreno non più di questo valore (m) */
  contatto: 0.01,
  /** distanza fra i campioni lungo il tronco (m) */
  passo: 0.2,
} as const;

export interface OpzioniPosa {
  /** cerca una posizione migliore con piccoli spostamenti. Default true */
  cerca?: boolean;
  /** spostamento massimo laterale (m) */
  lato?: number;
  /** spostamento massimo lungo il tronco (m) */
  lungo?: number;
  /** rotazione massima attorno alla verticale (rad) */
  imbardata?: number;
  distanzaMax?: number;
  penetrazioneMax?: number;
  contatto?: number;
  passo?: number;
}

export interface PosaTronco {
  /** estremi dell'asse [x, quota, z], dopo lo spostamento scelto */
  p: Punto3;
  q: Punto3;
  /** distanza massima fra fondo del tronco e terreno (m), separata dalla penetrazione */
  distanza: number;
  /** penetrazione effettiva nel terreno (m): zero nel modello rigido */
  penetrazione: number;
  /** contatti entro `contatto` da un lato e dall'altro del centro (campioni lungo il tronco) */
  contattiSx: number;
  contattiDx: number;
  /** due contatti su lati opposti del centro */
  appoggio: boolean;
  /** accettato: distanza, appoggio e penetrazione entro le tolleranze */
  accettato: boolean;
  /** pendenza lungo il tronco (tangente dell'angolo dell'asse) */
  pendenza: number;
  spostamento: { lato: number; lungo: number; imbardata: number };
}

const W_SEZ = (R: number) => [-R, -2 * R / 3, -R / 3, 0, R / 3, 2 * R / 3, R];

/** quote richieste: V[i][j] = quota minima dell'asse perché il punto (s_i, w_j) della sezione non entri nel terreno */
function quoteRichieste(terra: (x: number, z: number) => number, cx: number, cz: number, ux: number, uz: number, L0: number, R: number, passo: number) {
  let L = L0;
  // lunghezza al nanometro: un ceil su 3,2000000000000006 darebbe un campione in più e un'altra retta
  L = Math.round(L * 1e9) / 1e9;
  const N = Math.max(2, Math.ceil(L / passo)), W = W_SEZ(R);
  const s: number[] = [], U: number[] = [], V: number[][] = [];
  for (let i = 0; i <= N; i++) {
    const si = -L / 2 + (L * i) / N; s.push(si);
    const riga = W.map((w) => {
      // sezione circolare: a distanza w dall'asse il fondo sta sopra l'asse di sqrt(R²-w²)
      // coordinate al micrometro: solver e verifica leggono gli stessi punti anche quando la lunghezza
      // ricalcolata da p e q differisce di ~1e-15 m. Senza questo, un punto sul bordo di un tronco
      // sotto cadeva dentro in un calcolo e fuori nell'altro (anomalia da 24 cm)
      const x = Math.round((cx + ux * si - uz * w) * 1e6) / 1e6, z = Math.round((cz + uz * si + ux * w) * 1e6) / 1e6;
      return terra(x, z) + Math.sqrt(Math.max(0, R * R - w * w));
    });
    V.push(riga); U.push(Math.max(...riga));
  }
  return { s, U, V, W };
}

/** Retta con pendenza b che sta sopra tutti i punti. f(b) = quota minima dell'asse, g(b) = scarto dell'ultimo punto; la distanza massima è f+g, convessa in b. */
function rettaMigliore(s: number[], U: number[]) {
  const f = (b: number) => { let a = -Infinity; for (let i = 0; i < s.length; i++) a = Math.max(a, U[i] - b * s[i]); return a; };
  const dist = (b: number) => { const a = f(b); let d = -Infinity; for (let i = 0; i < s.length; i++) d = Math.max(d, a + b * s[i] - U[i]); return d; };
  // ricerca a sezione aurea su una pendenza larga (nessun limite di angolo: la geometria decide)
  const B = 50, phi = (Math.sqrt(5) - 1) / 2;
  let lo = -B, hi = B, c = hi - phi * (hi - lo), d = lo + phi * (hi - lo), fc = dist(c), fd = dist(d);
  for (let it = 0; it < 120; it++) {
    if (fc < fd) { hi = d; d = c; fd = fc; c = hi - phi * (hi - lo); fc = dist(c); }
    else { lo = c; c = d; fc = fd; d = lo + phi * (hi - lo); fd = dist(d); }
  }
  const b = (lo + hi) / 2, a = f(b);
  return { b, a, gap: s.map((si, i) => a + b * si - U[i]) };
}

/** convesso di punti (catena monotona di Andrew), antiorario */
function involucro(P: [number, number][]): [number, number][] {
  const Q = [...P].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (Q.length < 3) return Q;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bassi: [number, number][] = [], alti: [number, number][] = [];
  for (const p of Q) { while (bassi.length >= 2 && cross(bassi[bassi.length - 2], bassi[bassi.length - 1], p) <= 1e-12) bassi.pop(); bassi.push(p); }
  for (const p of [...Q].reverse()) { while (alti.length >= 2 && cross(alti[alti.length - 2], alti[alti.length - 1], p) <= 1e-12) alti.pop(); alti.push(p); }
  alti.pop(); bassi.pop();
  return [...bassi, ...alti];
}

/**
 * Appoggio statico: i punti di contatto (sopra il terreno entro `contatto`) formano un poligono
 * (involucro convesso); il baricentro del tronco (centro dell'asse, s = 0, w = 0) deve stare
 * all'interno, con margine. Sopra una pendenza trasversale il baricentro cade fuori dai contatti
 * e il tronco rotola: rifiutato. Lungo il tronco servono contatti su entrambi i lati.
 * È un controllo statico senza attrito: il rotolamento e lo scivolamento veri vengono dopo.
 */
export function giudizioAppoggio(s: number[], W: number[], V: number[][], a: number, b: number, contatto: number) {
  let sx = 0, dx = 0;
  const P: [number, number][] = [];
  for (let i = 0; i < s.length; i++) {
    const linea = a + b * s[i];
    for (let j = 0; j < W.length; j++) {
      if (linea - V[i][j] > contatto) continue; // punto fuori contatto
      P.push([s[i], W[j]]);
      if (s[i] < 0) sx++; else if (s[i] > 0) dx++;
    }
  }
  const H = involucro(P);
  let dentro = H.length >= 3;
  for (let k = 0; dentro && k < H.length; k++) {
    const p = H[k], q = H[(k + 1) % H.length];
    // baricentro (0,0) strettamente a sinistra di ogni lato dell'involucro antiorario
    if ((q[0] - p[0]) * (0 - p[1]) - (q[1] - p[1]) * (0 - p[0]) <= 1e-9) dentro = false;
  }
  return { contattiSx: sx, contattiDx: dx, appoggio: sx > 0 && dx > 0 && dentro };
}

/** posa su due punti A e B (x, z), tronco di raggio R */
export function posaTronco(terra: (x: number, z: number) => number, A: [number, number], B: [number, number], R: number, opz: OpzioniPosa = {}): PosaTronco {
  const cerca = opz.cerca ?? true, passo = opz.passo ?? TOLLERANZE.passo, contatto = opz.contatto ?? TOLLERANZE.contatto;
  const distanzaMax = opz.distanzaMax ?? TOLLERANZE.distanzaMax, penetrazioneMax = opz.penetrazioneMax ?? TOLLERANZE.penetrazioneMax;
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const ux0 = (B[0] - A[0]) / L, uz0 = (B[1] - A[1]) / L;
  const mx0 = (A[0] + B[0]) / 2, mz0 = (A[1] + B[1]) / 2;
  const lato0 = opz.lato ?? 0.2, lungo0 = opz.lungo ?? 0.4, imb0 = opz.imbardata ?? 0.2;
  const lati = cerca ? [0, -lato0, lato0] : [0];
  const longi = cerca ? [0, -lungo0, lungo0] : [0];
  const imbs = cerca ? [0, -imb0, imb0] : [0];
  let best: { r: ReturnType<typeof rettaMigliore>; s: number[]; V: number[][]; W: number[]; lato: number; lungo: number; imbardata: number; ang: number; mx: number; mz: number; d: number } | null = null;
  for (const lato of lati) for (const lungo of longi) for (const dy of imbs) {
    const ang = Math.atan2(uz0, ux0) + dy, ux = Math.cos(ang), uz = Math.sin(ang);
    const mx = mx0 - uz * lato + ux * lungo, mz = mz0 + ux * lato + uz * lungo;
    const { s, U, V, W } = quoteRichieste(terra, mx, mz, ux, uz, L, R, passo);
    const r = rettaMigliore(s, U);
    const d = Math.max(...r.gap);
    if (!best || d < best.d - 1e-9) best = { r, s, V, W, lato, lungo, imbardata: dy, ang, mx, mz, d };
  }
  const { r, s, V, W, lato, lungo, imbardata, ang, mx, mz } = best!;
  const ux = Math.cos(ang), uz = Math.sin(ang);
  const distanza = Math.max(...r.gap);
  // la retta sta sopra tutti i punti per costruzione: nessuna penetrazione nel modello rigido
  const penetrazione = Math.max(0, -Math.min(...r.gap) - 1e-9);
  const { contattiSx, contattiDx, appoggio } = giudizioAppoggio(s, W, V, r.a, r.b, contatto);
  return {
    p: [mx - (ux * L) / 2, r.a - r.b * (L / 2), mz - (uz * L) / 2],
    q: [mx + (ux * L) / 2, r.a + r.b * (L / 2), mz + (uz * L) / 2],
    distanza, penetrazione, contattiSx, contattiDx, appoggio,
    accettato: distanza <= distanzaMax + 1e-9 && appoggio && penetrazione <= penetrazioneMax + 1e-9,
    pendenza: r.b,
    spostamento: { lato, lungo, imbardata },
  };
}

/** Verifica una posa già fatta (estremi fissi, nessuno spostamento): distanza, appoggio e accettazione con il terreno dato. */
export function verificaPosa(terra: (x: number, z: number) => number, p: Punto3, q: Punto3, R: number, opz: OpzioniPosa = {}): Omit<PosaTronco, "spostamento"> {
  const contatto = opz.contatto ?? TOLLERANZE.contatto, distanzaMax = opz.distanzaMax ?? TOLLERANZE.distanzaMax, penetrazioneMax = opz.penetrazioneMax ?? TOLLERANZE.penetrazioneMax;
  const L = Math.hypot(q[0] - p[0], q[2] - p[2]);
  const ux = (q[0] - p[0]) / L, uz = (q[2] - p[2]) / L, cx = (p[0] + q[0]) / 2, cz = (p[2] + q[2]) / 2;
  const { s, U, V, W } = quoteRichieste(terra, cx, cz, ux, uz, L, R, opz.passo ?? TOLLERANZE.passo);
  const b = (q[1] - p[1]) / L, a = (p[1] + q[1]) / 2; // quota dell'asse al centro
  const gap = s.map((si, i) => a + b * si - U[i]);
  const distanza = Math.max(...gap), penetrazione = Math.max(0, -Math.min(...gap) - 1e-9);
  const { contattiSx, contattiDx, appoggio } = giudizioAppoggio(s, W, V, a, b, contatto);
  return { p, q, distanza, penetrazione, contattiSx, contattiDx, appoggio, accettato: distanza <= distanzaMax + 1e-9 && appoggio && penetrazione <= penetrazioneMax + 1e-9, pendenza: b };
}
