// Campo a celle da 10 m (piano "Campi visibili", passo 1): dove si è arato, seminato, mietuto.
// L'economia conta il lavoro in ettari (aratoHa, seminatoHa, …); qui gli ettari diventano celle sulla mappa.
// Il lavoro avanza a strisce lungo il lato lungo della zona, avanti e indietro come l'aratro, quindi lo stato di
// ogni cella si RICAVA dai contatori: la cella k è fatta per un lavoro quando gli ettari di quel lavoro coprono
// almeno metà della cella, contando le celle nell'ordine delle strisce. Niente stato in più da salvare: i contatori
// sono già nel salvataggio, e celle e ettari non possono andare in disaccordo.
// Funzioni pure: le usano il mondo (worker → disegno) e i test.

/** codici di stato per cella (fissati col thread grafica/edifici: non cambiarne il significato, solo aggiungere) */
export const STATO_CELLA = {
  fuori: 0,      // fuori dal campo (o terra non coltivabile nella cella)
  incolto: 1,    // terra del campo non ancora lavorata
  pulito: 2,     // sterpi tolti (passo 2: fase pulizia)
  arato: 3,      // prima aratura
  arato2: 4,     // aratura incrociata (passo 2)
  erpicato: 5,   // zolle rotte (passo 2)
  seminato: 6,   // seminato, la coltura cresce
  sarchiato: 7,  // seminato e sarchiato
  covoni: 8,     // mietuto, covoni in piedi sul campo
  stoppie: 9,    // covoni portati via (trebbiati), restano le stoppie
} as const;

/** le celle da 10 m di un campo: riquadro, ettari coltivabili per cella, ordine delle strisce */
export interface CelleCampo {
  /** riquadro in celle da 10 m (x0, y0 = angolo in alto a sinistra) */
  x0: number; y0: number; w: number; h: number;
  /** lato della cella grossa in celle fini (5 = 10 m con celle da 2 m) */
  k: number;
  /** ettari coltivabili in ogni cella (w*h, 0 = fuori) */
  peso: Float32Array;
  /** indici (in w*h) delle celle con peso > 0, nell'ordine del lavoro */
  ordine: Int32Array;
}

/** Celle da 10 m di una zona: `celle` = celle fini della zona, `adatta(i)` = la cella fine si coltiva. */
export function preparaCelleCampo(celle: ArrayLike<number>, size: number, cellCm: number, adatta: (i: number) => boolean, cellaM = 10): CelleCampo {
  const k = Math.max(1, Math.round((cellaM * 100) / cellCm)), haFine = (cellCm / 100) ** 2 / 10000;
  let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  for (let n = 0; n < celle.length; n++) {
    const i = celle[n], x = Math.floor((i % size) / k), y = Math.floor(Math.floor(i / size) / k);
    if (x < gx0) gx0 = x; if (y < gy0) gy0 = y; if (x > gx1) gx1 = x; if (y > gy1) gy1 = y;
  }
  if (!celle.length) return { x0: 0, y0: 0, w: 0, h: 0, k, peso: new Float32Array(0), ordine: new Int32Array(0) };
  const w = gx1 - gx0 + 1, h = gy1 - gy0 + 1, peso = new Float32Array(w * h);
  for (let n = 0; n < celle.length; n++) {
    const i = celle[n];
    if (!adatta(i)) continue;
    const x = Math.floor((i % size) / k) - gx0, y = Math.floor(Math.floor(i / size) / k) - gy0;
    peso[y * w + x] += haFine;
  }
  // strisce parallele al lato lungo; una striscia avanti, la successiva indietro
  const ordine: number[] = [], lungoX = w >= h;
  const strisce = lungoX ? h : w, lungo = lungoX ? w : h;
  for (let s = 0; s < strisce; s++)
    for (let t = 0; t < lungo; t++) {
      const u = s % 2 === 0 ? t : lungo - 1 - t;
      const j = lungoX ? s * w + u : u * w + s;
      if (peso[j] > 0) ordine.push(j);
    }
  return { x0: gx0, y0: gy0, w, h, k, peso, ordine: Int32Array.from(ordine) };
}

/** contatori del campo (dall'economia); quelli del passo 2 possono mancare */
export interface AvanzamentoCampo {
  pulitoHa?: number; aratoHa: number; arato2Ha?: number; erpicatoHa?: number;
  seminatoHa: number; sarchiatoHa: number; raccoltoHa: number;
  /** grano mietuto ancora in covoni sul campo (kg) e resa per ettaro, per sapere quanta terra hanno già liberato */
  covoniKg: number; resaKgHa: number;
  /** ciclo finito: la terra non ancora riarata mostra le stoppie */
  stoppie?: boolean;
}

/** Stato di ogni cella e kg di covoni per cella (solo celle con stato covoni). Indici in w*h. */
export function statiCelle(c: CelleCampo, a: AvanzamentoCampo): { stati: Uint8Array; covoniKg: Float32Array } {
  const S = STATO_CELLA, n = c.w * c.h, stati = new Uint8Array(n), covoniKg = new Float32Array(n);
  // ettari mietuti già sgomberati (trebbiati): i primi nell'ordine; i covoni stanno sul resto del mietuto
  const covoniHa = a.resaKgHa > 0 ? Math.min(a.raccoltoHa, a.covoniKg / a.resaKgHa) : 0;
  const sgomberoHa = a.raccoltoHa - covoniHa;
  const fatto = (ha: number | undefined, meta: number) => (ha ?? 0) >= meta;
  let W = 0;
  const conCovoni: number[] = [];
  for (let q = 0; q < c.ordine.length; q++) {
    const j = c.ordine[q], p = c.peso[j], meta = W + p / 2;
    W += p;
    let s: number = a.stoppie ? S.stoppie : S.incolto;
    if (fatto(a.raccoltoHa, meta)) { if (fatto(sgomberoHa, meta)) s = S.stoppie; else { s = S.covoni; conCovoni.push(j); } }
    else if (fatto(a.sarchiatoHa, meta) && fatto(a.seminatoHa, meta)) s = S.sarchiato;
    else if (fatto(a.seminatoHa, meta)) s = S.seminato;
    else if (fatto(a.erpicatoHa, meta)) s = S.erpicato;
    else if (fatto(a.arato2Ha, meta)) s = S.arato2;
    else if (fatto(a.aratoHa, meta)) s = S.arato;
    else if (fatto(a.pulitoHa, meta)) s = S.pulito;
    stati[j] = s;
  }
  // i covoni rimasti si dividono sulle celle che li hanno, in proporzione alla terra
  let tot = 0; for (const j of conCovoni) tot += c.peso[j];
  if (tot > 0) for (const j of conCovoni) covoniKg[j] = (a.covoniKg * c.peso[j]) / tot;
  return { stati, covoniKg };
}

/** ettari totali delle celle (deve coincidere con gli ettari del posto, a meno degli arrotondamenti float) */
export function ettariCampo(c: CelleCampo): number { let s = 0; for (let j = 0; j < c.peso.length; j++) s += c.peso[j]; return s; }
