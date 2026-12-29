/**
 * Posa di un tronco (cilindro orizzontale) su un terreno irregolare.
 *
 * Il tronco poggia su una retta: la retta sta sopra i punti più alti del terreno sotto di lui,
 * lungo la sua lunghezza e per tutta la sua larghezza. Così ha due contatti ai lati del centro,
 * e tra il tronco e il terreno resta un vuoto piccolo. Il tronco può affondare nel terreno al
 * massimo di `affondo` metri. Il terreno non viene mai spianato.
 *
 * Funzione pura: nessuna dipendenza da three.js. Il terreno è dato come funzione quota(x, z).
 */

export interface PosaTronco {
  /** estremi dell'asse, [x, quota, z]: quelli di partenza più lo spostamento scelto */
  p: [number, number, number];
  q: [number, number, number];
  /** vuoto massimo fra fondo del tronco e terreno (m); negativo non c'è mai: l'affondo è dentro `affondo` */
  vuotoMax: number;
  /** affondo massimo nel terreno (m, positivo = sprofonda) */
  affondoMax: number;
  /** contatti (punti entro 1 cm dalla retta) da un lato e dall'altro del centro */
  contattiSx: number;
  contattiDx: number;
  /** spostamento scelto rispetto alla posa richiesta (metri lungo la normale, radianti di imbardata) */
  spostamento: { lato: number; lungo: number; imbardata: number };
}

export interface OpzioniPosa {
  /** affondo massimo nel terreno (m). Default 0.04 */
  affondo?: number;
  /** distanza fra i campioni lungo il tronco (m). Default 0.2 */
  passo?: number;
  /** spostamenti da provare per trovare il posto migliore; con `false` il tronco resta dov'è */
  cerca?: boolean;
  /** spostamenti massimi: laterale (m), lungo il tronco (m) e imbardata (rad) */
  lato?: number;
  lungo?: number;
  imbardata?: number;
}

const PASSO_PENDENZA = 0.01, PENDENZA_MAX = 0.6; // pendenza lungo il tronco: tangente, fino a ~31°
const VUOTO_OBIETTIVO = 0.03; // il vuoto che si cerca di ottenere affondando il tronco (il limite di accettazione è 5 cm)

/** a quale quota deve stare l'asse per non entrare nel terreno, lungo il tronco (A→B) */
function quoteRichieste(terra: (x: number, z: number) => number, cx: number, cz: number, ux: number, uz: number, L: number, R: number, passo: number): { s: number[]; U: number[] } {
  const N = Math.max(2, Math.ceil(L / passo)), W = [-R, -R / 2, 0, R / 2, R];
  const s: number[] = [], U: number[] = [];
  for (let i = 0; i <= N; i++) {
    const si = -L / 2 + (L * i) / N; s.push(si);
    let u = -Infinity;
    for (const w of W) {
      // la sezione del tronco è un cerchio: a distanza w dall'asse il fondo sta sopra l'asse di sqrt(R²-w²)
      const x = cx + ux * si - uz * w, z = cz + uz * si + ux * w;
      u = Math.max(u, terra(x, z) + Math.sqrt(Math.max(0, R * R - w * w)));
    }
    U.push(u);
  }
  return { s, U };
}

/** retta migliore con pendenza b: sta sopra tutti i punti, con il minimo vuoto massimo */
function rettaPer(s: number[], U: number[], b: number, affondo: number): { a: number; gap: number[]; vuotoMax: number } {
  let a = -Infinity;
  for (let i = 0; i < s.length; i++) a = Math.max(a, U[i] - b * s[i]);
  a -= affondo;
  const gap = s.map((si, i) => a + b * si - U[i]);
  return { a, gap, vuotoMax: Math.max(...gap) };
}

/** pendenza che dà il vuoto massimo più piccolo */
function miglioreRetta(s: number[], U: number[], affondo: number) {
  let best: { b: number; a: number; gap: number[]; vuotoMax: number } | null = null;
  for (let b = -PENDENZA_MAX; b <= PENDENZA_MAX + 1e-9; b += PASSO_PENDENZA) {
    const r = rettaPer(s, U, b, affondo);
    if (!best || r.vuotoMax < best.vuotoMax) best = { b, ...r };
  }
  return best!;
}

/** posa su due punti A e B (x, z), tronco di raggio R. Gli spostamenti si provano solo con `cerca`. */
export function posaTronco(terra: (x: number, z: number) => number, A: [number, number], B: [number, number], R: number, opz: OpzioniPosa = {}): PosaTronco {
  const affondo = opz.affondo ?? 0.04, passo = opz.passo ?? 0.2, cerca = opz.cerca ?? true;
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const ux0 = (B[0] - A[0]) / L, uz0 = (B[1] - A[1]) / L;
  const mx0 = (A[0] + B[0]) / 2, mz0 = (A[1] + B[1]) / 2;
  // candidati: spostamento laterale (lungo la normale) e imbardata; il primo è la posa richiesta
  const lato0 = opz.lato ?? 0.2, lungo0 = opz.lungo ?? 0, imb0 = opz.imbardata ?? 0.1;
  const lati = cerca ? [0, -lato0, lato0] : [0];
  const longi = cerca && lungo0 > 0 ? [0, -lungo0, lungo0] : [0];
  const imb = cerca ? [0, -imb0, imb0] : [0];
  let best: { r: ReturnType<typeof miglioreRetta>; lato: number; lungo: number; imbardata: number; s: number[] } | null = null;
  for (const lato of lati) for (const lungo of longi) for (const dy of imb) {
    const ang = Math.atan2(uz0, ux0) + dy, ux = Math.cos(ang), uz = Math.sin(ang);
    const nx = -uz, nz = ux, mx = mx0 + nx * lato + ux * lungo, mz = mz0 + nz * lato + uz * lungo;
    const { s, U } = quoteRichieste(terra, mx, mz, ux, uz, L, R, passo);
    const r = miglioreRetta(s, U, affondo);
    if (!best || r.vuotoMax < best.r.vuotoMax - 1e-9) best = { r, lato, lungo, imbardata: dy, s };
  }
  // l'affondo serve solo quanto basta: il vuoto cala dello stesso valore dell'affondo, fino a VUOTO_OBIETTIVO
  const { r: r0, s, lato, lungo, imbardata } = best!;
  const sprofonda = Math.min(affondo, Math.max(0, r0.vuotoMax + affondo - VUOTO_OBIETTIVO));
  const r = { ...r0, a: r0.a + affondo - sprofonda, gap: r0.gap.map((g) => g + affondo - sprofonda), vuotoMax: r0.vuotoMax + affondo - sprofonda };
  const ang = Math.atan2(uz0, ux0) + imbardata, ux = Math.cos(ang), uz = Math.sin(ang);
  const mx = mx0 + -uz * lato + ux * lungo, mz = mz0 + ux * lato + uz * lungo;
  const contatti = (lato: (si: number) => boolean) => s.reduce((n, si, i) => n + (lato(si) && r.gap[i] <= VUOTO_OBIETTIVO ? 1 : 0), 0);
  const affondoMax = sprofonda;
  return {
    // estremi effettivi (dopo lo spostamento): x, quota dell'asse, z
    p: [mx - (ux * L) / 2, r.a - r.b * (L / 2), mz - (uz * L) / 2],
    q: [mx + (ux * L) / 2, r.a + r.b * (L / 2), mz + (uz * L) / 2],
    vuotoMax: r.vuotoMax, affondoMax,
    contattiSx: contatti((si) => si < 0), contattiDx: contatti((si) => si > 0),
    spostamento: { lato, lungo, imbardata },
  };
}
