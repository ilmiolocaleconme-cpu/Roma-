// Geometria dei recinti, senza THREE: si prova nei test.
export interface LottoDisegno { id: number; x: number; y: number; lotto?: [number, number, number, number]; recinto?: boolean }
export const ALTEZZA_M = 1.1;
const PASSO = 2, VARCO = 1; // celle: un riquadro ogni 4 m, varco di 4 m (2 celle) davanti alla capanna
const PER_TEXTURE_M = 4;

/** aggiunge a pos/uv i triangoli del recinto di un lotto; ritorna i metri di recinto disegnati */
export function nastroRecinto(e: LottoDisegno, quota: (gx: number, gy: number) => number, scena: (gx: number, gy: number) => [number, number], cellM: number, pos: number[], uv: number[]): number {
  const [x, y, w, h] = e.lotto!, x0 = x - 0.5, y0 = y - 0.5, x1 = x + w - 0.5, y1 = y + h - 0.5;
  const giro: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  // il varco sta sul bordo più vicino alla capanna
  const vx = Math.min(x1 - 2, Math.max(x0 + 2, e.x)), vy = Math.min(y1 - 2, Math.max(y0 + 2, e.y));
  const lati: [number, number, number][] = [[Math.abs(e.y - y0), vx, y0], [Math.abs(e.x - x1), x1, vy], [Math.abs(e.y - y1), vx, y1], [Math.abs(e.x - x0), x0, vy]];
  const v = lati.reduce((a, b) => (b[0] < a[0] ? b : a));
  let u = 0;
  const tratto = (a: [number, number], b: [number, number]) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) * cellM;
    if (L < 0.05) return;
    const [ax, az] = scena(...a), [bx, bz] = scena(...b), qa = quota(...a) - 0.05, qb = quota(...b) - 0.05, H = ALTEZZA_M + 0.05;
    const u0 = u / PER_TEXTURE_M, u1 = (u + L) / PER_TEXTURE_M;
    pos.push(ax, qa, az, bx, qb, bz, bx, qb + H, bz, ax, qa, az, bx, qb + H, bz, ax, qa + H, az);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    u += L;
  };
  for (let k = 0; k < 4; k++) {
    const a = giro[k], b = giro[(k + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / PASSO);
    const p = (t: number): [number, number] => [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L];
    const sulLato = Math.abs((v[1] - a[0]) * (b[1] - a[1]) - (v[2] - a[1]) * (b[0] - a[0])) < 1e-6;
    const tv = sulLato ? Math.hypot(v[1] - a[0], v[2] - a[1]) : -1e9;
    for (let i = 0; i < n; i++) {
      const s = (i * L) / n, f = ((i + 1) * L) / n;
      if (f <= tv - VARCO || s >= tv + VARCO) { tratto(p(s), p(f)); continue; }
      if (s < tv - VARCO) tratto(p(s), p(tv - VARCO));
      if (f > tv + VARCO) tratto(p(tv + VARCO), p(f));
    }
  }
  return u;
}
