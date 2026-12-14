// Zone disegnate a mano (DECISO utente 2026-12-13): campi, taglio del bosco, rimboschimento, zone delle case.
// Forma unica per tutto il progetto: Poligono = vertici [x, y] in celle della griglia da 2 m, interi, 3..32, senza ripetere il primo.
// Funzioni pure: le usano il nucleo, l'anteprima dell'interfaccia e gli altri moduli (edifici, bosco).

export type Poligono = [number, number][];
export const MAX_VERTICI = 32;

/** riquadro che contiene il poligono (celle, estremi compresi) */
export function riquadro(p: Poligono): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
}

const distSeg = (p: [number, number], a: [number, number], b: [number, number]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
function dp(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts.slice();
  let max = -1, k = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = distSeg(pts[i], pts[0], pts[pts.length - 1]); if (d > max) { max = d; k = i; } }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  const a = dp(pts.slice(0, k + 1), tol), b = dp(pts.slice(k), tol);
  return [...a.slice(0, -1), ...b];
}

/** Tratto del dito → poligono chiuso: punti interi, Douglas-Peucker, tolleranza che cresce finché i vertici sono al massimo 32. */
export function semplifica(punti: [number, number][], tolleranzaCelle = 1.5): Poligono {
  let pts: [number, number][] = [];
  for (const [x, y] of punti) {
    const q: [number, number] = [Math.round(x), Math.round(y)];
    const l = pts[pts.length - 1];
    if (!l || l[0] !== q[0] || l[1] !== q[1]) pts.push(q);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) return pts;
  // anello chiuso: si spezza nel punto più lontano dal primo, così DP non perde la forma
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  let tol = tolleranzaCelle, out: [number, number][] = pts;
  for (let giro = 0; giro < 40; giro++) {
    const a = dp(pts.slice(0, far + 1), tol), b = dp([...pts.slice(far), pts[0]], tol);
    out = [...a.slice(0, -1), ...b.slice(0, -1)];
    if (out.length <= MAX_VERTICI) break;
    tol *= 1.3;
  }
  return out;
}

const orient = (a: [number, number], b: [number, number], c: [number, number]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const suSeg = (a: [number, number], b: [number, number], c: [number, number]) =>
  Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
function segmentiSiToccano(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && suSeg(a, b, c)) || (o2 === 0 && suSeg(a, b, d)) || (o3 === 0 && suSeg(c, d, a)) || (o4 === 0 && suSeg(c, d, b));
}
/** true se due lati non vicini si toccano (forma a otto) */
export function siIncrocia(p: Poligono): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // lati adiacenti attraverso la chiusura
      if (segmentiSiToccano(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return true;
    }
  return false;
}

/** Celle con il centro dentro il poligono (regola pari-dispari), indici y*size+x ordinati. */
export function poligonoInCelle(p: Poligono, size: number): Int32Array {
  if (p.length < 3) return new Int32Array(0);
  const r = riquadro(p), out: number[] = [];
  const y0 = Math.max(0, Math.ceil(r.y0)), y1 = Math.min(size - 1, Math.floor(r.y1));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    xs.length = 0;
    for (let i = 0, n = p.length; i < n; i++) {
      const [ax, ay] = p[i], [bx, by] = p[(i + 1) % n];
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k])), b = Math.min(size - 1, Math.ceil(xs[k + 1]) - 1); // mezzo aperto: lati condivisi non danno celle doppie
      for (let x = a; x <= b; x++) out.push(y * size + x);
    }
  }
  return Int32Array.from(out);
}

/** due insiemi di celle ordinati hanno celle in comune? */
export function celleSiToccano(a: Int32Array, b: Int32Array): boolean {
  let i = 0, j = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) return true; if (a[i] < b[j]) i++; else j++; }
  return false;
}

/** Poligono che arriva da fuori (comando, salvataggio): interi, dentro la mappa, 3..32 vertici, non incrociato, non troppo grande né piccolo. */
export function controllaPoligono(raw: unknown, size: number, o: { minCelle: number; maxLato: number }): { ok: true; p: Poligono; celle: Int32Array } | { ok: false; motivo: string } {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > MAX_VERTICI) return { ok: false, motivo: `la zona deve avere da 3 a ${MAX_VERTICI} vertici` };
  const p: Poligono = [];
  for (const q of raw) {
    if (!Array.isArray(q) || !Number.isFinite(Number(q[0])) || !Number.isFinite(Number(q[1]))) return { ok: false, motivo: "zona non valida" };
    p.push([Math.max(0, Math.min(size - 1, Math.round(Number(q[0])))), Math.max(0, Math.min(size - 1, Math.round(Number(q[1]))))]);
  }
  const r = riquadro(p);
  if (r.x1 - r.x0 + 1 > o.maxLato || r.y1 - r.y0 + 1 > o.maxLato) return { ok: false, motivo: "zona troppo grande" };
  if (siIncrocia(p)) return { ok: false, motivo: "la linea della zona si incrocia" };
  const celle = poligonoInCelle(p, size);
  if (celle.length < o.minCelle) return { ok: false, motivo: "zona troppo piccola" };
  return { ok: true, p, celle };
}

/** vertici in metri (centro delle celle) per i moduli che lavorano in metri, come il bosco */
export const inMetri = (p: Poligono, cellM: number) => p.map(([x, y]) => ({ x: (x + 0.5) * cellM, y: (y + 0.5) * cellM }));
