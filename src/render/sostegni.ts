// Forme dei sostegni sui pendii (core/sostegni.ts): legni e pietre da mettere sotto un edificio. Funzione pura, senza three.
// Il pavimento sta a quota `q`; il terreno sotto si legge e non si tocca.
import type { Sostegno } from "../core/sostegni";

export interface FormeSostegno {
  /** 8 numeri per legno: da (x, y, z), a (x, y, z), diametro (m), tono 0..1 */
  legni: number[];
  /** 8 numeri per pietra, come in basamenti.ts: x, y, z, angolo, larghezza, altezza, profondità, tono */
  pietre: number[];
  /** angoli del piano di terra battuta (assente dove il pavimento è di tronchetti) */
  piano: [number, number][] | null;
}

export function sostegnoForme(tipo: Sostegno, q: number, p: { x0: number; y0: number; w: number; h: number }, quota: (gx: number, gy: number) => number,
  scena: (gx: number, gy: number) => [number, number], seme: number): FormeSostegno {
  const legni: number[] = [], pietre: number[] = []; let s = Math.imul(seme + 11, 2654435761) >>> 0;
  const r = () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return s / 4294967296; };
  const gx0 = p.x0 - 0.5, gx1 = p.x0 + p.w - 0.5, gy0 = p.y0 - 0.5, gy1 = p.y0 + p.h - 0.5, giro: [number, number][] = [[gx0, gy0], [gx1, gy0], [gx1, gy1], [gx0, gy1]];
  const legno = (a: number[], b: number[], d: number) => legni.push(a[0], a[1], a[2], b[0], b[1], b[2], d, r());
  const punto = (gx: number, gy: number, y: number) => { const [x, z] = scena(gx, gy); return [x, y, z]; };
  const piano = giro.map(([a, b]) => scena(a, b)) as [number, number][];
  if (tipo === "roccia") return { legni, pietre, piano: null }; // il pavimento è la roccia tagliata
  // punti d'appoggio: uno per cella da 2 m lungo il bordo e all'interno, un poco rientrati
  const nx = p.w, ny = p.h, punti: [number, number][] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) punti.push([gx0 + 0.09 + (p.w - 0.18) * i / nx, gy0 + 0.09 + (p.h - 0.18) * j / ny]);
  if (tipo === "pali" || tipo === "pietre") {
    for (const [a, b] of punti) {
      const terra = quota(a, b), alto = q - 0.24 - terra; if (alto < 0.02) continue;
      if (tipo === "pali") { legno(punto(a, b, terra - 0.5), punto(a + (r() - 0.5) * 0.03, b + (r() - 0.5) * 0.03, q - 0.2), 0.2 + r() * 0.04); continue; }
      const [x, z] = scena(a, b); // pila di pietre a secco, più larga in basso
      for (let y = terra - 0.05; y < q - 0.22; ) { const h = Math.min(0.2 + r() * 0.08, Math.max(0.1, q - 0.2 - y)), k = 0.62 - 0.14 * (y - terra) / Math.max(0.3, alto); pietre.push(x + (r() - 0.5) * 0.06, y + h / 2, z + (r() - 0.5) * 0.06, r() * 6.28, k + r() * 0.1, h * 1.45, k * 0.9 + r() * 0.1, r()); y += h; }
    }
    // travi lungo il lato lungo, poi il solaio di tronchetti di traverso
    const lungoX = p.w >= p.h, n = lungoX ? ny : nx;
    for (let k = 0; k <= n; k++) { const f = 0.09 + ((lungoX ? p.h : p.w) - 0.18) * k / n; legno(lungoX ? punto(gx0 - 0.08, gy0 + f, q - 0.15) : punto(gx0 + f, gy0 - 0.08, q - 0.15), lungoX ? punto(gx1 + 0.08, gy0 + f, q - 0.15) : punto(gx0 + f, gy1 + 0.08, q - 0.15), 0.18); }
    const L = lungoX ? p.w : p.h, m = Math.round(L * 2 / 0.19); // celle da 2 m
    for (let k = 0; k < m; k++) { const f = L * (k + 0.5) / m, e = 0.03 + r() * 0.05; legno(lungoX ? punto(gx0 + f, gy0 - e, q - 0.03) : punto(gx0 - e, gy0 + f, q - 0.03), lungoX ? punto(gx0 + f, gy1 + e, q - 0.03) : punto(gx1 + e, gy0 + f, q - 0.03), 0.17 + r() * 0.03); }
    return { legni, pietre, piano: null };
  }
  // appoggio e terrazzi: si regge solo il lato dove il terreno sta sotto il pavimento
  for (let k = 0; k < 4; k++) {
    const [ax, ay] = giro[k], [bx, by] = giro[(k + 1) % 4], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay))), ox = Math.sign(by - ay), oy = -Math.sign(bx - ax); // verso fuori
    for (let i = 0; i < n; i++) {
      const A = [ax + (bx - ax) * i / n, ay + (by - ay) * i / n], B = [ax + (bx - ax) * (i + 1) / n, ay + (by - ay) * (i + 1) / n], giu = Math.min(quota(A[0] + ox * 0.15, A[1] + oy * 0.15), quota(B[0] + ox * 0.15, B[1] + oy * 0.15)), alto = q - giu;
      if (alto < 0.06) continue;
      if (tipo === "terrazzoPietra") {
        const [x0, z0] = scena(A[0], A[1]), [x1, z1] = scena(B[0], B[1]), l = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(-(z1 - z0), x1 - x0), [cx, cz] = scena(A[0] + ox, A[1] + oy), fx = (cx - x0) / 2, fz = (cz - z0) / 2;
        for (let y = giu - 0.12, c = 0; y < q; c++) { const h = 0.17 + r() * 0.08, sc = 0.12 * (q - y); for (let d = c % 2 ? 0.05 : 0.22; d < l; ) { const w = 0.3 + r() * 0.32; pietre.push(x0 + (x1 - x0) * d / l + fx * sc, y + h / 2, z0 + (z1 - z0) * d / l + fz * sc, ang + (r() - 0.5) * 0.25, w * 1.25, h * 1.5, 0.42 + r() * 0.14, r()); d += w * 0.95; } y += h; }
        continue;
      }
      const d = tipo === "appoggio" ? 0.2 : 0.23, m = Math.max(1, Math.ceil(alto / d)), e = 0.06;
      for (let j = 0; j < m; j++) { const y = q - 0.06 - d * (j + 0.4); legno(punto(A[0] - (bx - ax) / n * e, A[1] - (by - ay) / n * e, y), punto(B[0] + (bx - ax) / n * e, B[1] + (by - ay) / n * e, y), d + r() * 0.03); }
      if (tipo === "terrazzoLegno") legno(punto(A[0] + (bx - ax) / n * 0.1 + ox * 0.1, A[1] + (by - ay) / n * 0.1 + oy * 0.1, giu - 0.4), punto(A[0] + (bx - ax) / n * 0.1 + ox * 0.08, A[1] + (by - ay) / n * 0.1 + oy * 0.08, q + 0.08 + r() * 0.1), 0.15 + r() * 0.03);
    }
  }
  return { legni, pietre, piano };
}
