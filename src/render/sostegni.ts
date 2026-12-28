// Forme dei sostegni sui pendii (core/sostegni.ts): legni e pietre da mettere sotto un edificio. Funzione pura, senza three.
// Il pavimento sta a quota `q`; il terreno sotto si legge e non si tocca.
import type { Scala } from "../core/scale";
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

/** Scala e pianerottolo (core/scale.ts). `lastre`: stesso formato delle pietre, y = faccia di sopra; pietre raccolte sul posto, mai uguali. */
export function scalaForme(s: Scala, quota: (gx: number, gy: number) => number, scena: (gx: number, gy: number) => [number, number], seme: number): { legni: number[]; pietre: number[]; lastre: number[] } {
  const legni: number[] = [], pietre: number[] = [], lastre: number[] = []; if (!s.n) return { legni, pietre, lastre };
  let h = Math.imul(seme + 77, 2654435761) >>> 0; const r = () => { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return h / 4294967296; };
  const q = s.quota / 100, { da, dir, prof, mezza } = s.piano, lat = [-dir[1], dir[0]], inPietra = s.tipo === "pietra" || s.tipo === "roccia";
  const legno = (a: number[], b: number[], d: number) => legni.push(a[0], a[1], a[2], b[0], b[1], b[2], d, r());
  /** punto del pianerottolo: f in fuori, l di lato (celle) */
  const P = (f: number, l: number, y: number) => { const [x, z] = scena(da[0] + dir[0] * f + lat[0] * l, da[1] + dir[1] * f + lat[1] * l); return [x, y, z]; };
  const terra = (f: number, l: number) => quota(da[0] + dir[0] * f + lat[0] * l, da[1] + dir[1] * f + lat[1] * l);
  /** colonna di pietre a secco da terra fino a `su` */
  const pila = (x: number, z: number, giu: number, su: number, k: number) => { for (let y = giu - 0.08; y < su - 0.05; ) { const a = Math.min(0.2 + r() * 0.09, Math.max(0.12, su - y)); pietre.push(x + (r() - 0.5) * 0.08, y + a / 2, z + (r() - 0.5) * 0.08, r() * 6.28, k * (1.05 + r() * 0.35), a * 2, k * (0.95 + r() * 0.35), r()); y += a; } };
  /** una fila di pietre accostate a giunti storti, larga `largo` m, profonda `prof` m, col centro in (x, z); asse = direzione della larghezza */
  const fila = (x: number, z: number, y: number, asse: number, largo: number, profM: number, sp: number) => {
    const scavato = s.tipo === "roccia", n = scavato ? 1 : Math.max(1, Math.round(largo / 0.5 + (r() - 0.5))), pesi = Array.from({ length: n }, () => 0.6 + r() * 0.8), tot = pesi.reduce((a, b) => a + b, 0), c = Math.cos(asse), sn = -Math.sin(asse); let t = -largo / 2;
    for (const p of pesi) { const w = p / tot * largo, m = t + w / 2, g = (r() - 0.5) * 0.07; lastre.push(x + c * m - sn * g, y + (r() - 0.5) * 0.035, z + sn * m + c * g, asse + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.2, w * 1.1, sp * (0.9 + r() * 0.3), profM * (1.02 + r() * 0.22), scavato ? 0.5 + r() * 0.03 : r()); t += w; }
  };
  const [sx0, sz0] = P(0, 0, 0).filter((_, i) => i !== 1), [sx1, sz1] = P(1, 0, 0).filter((_, i) => i !== 1), angLato = Math.atan2(-(sx1 - sx0), -(sz1 - sz0)); // larghezza di traverso a `dir`
  // pianerottolo
  if (inPietra) {
    const nf = Math.max(2, Math.round(prof * 2 / 0.5)), pf = prof * 2 / nf;
    for (let i = 0; i < nf; i++) { const [x, , z] = P(prof * (i + 0.5) / nf, 0, 0); fila(x, z, q, angLato, mezza * 4, pf, 0.2); }
    for (const [f, l] of [...[-1, -0.6, -0.2, 0.2, 0.6, 1].map((k) => [prof * 0.84, k * mezza * 0.86]), ...[-1, 1].flatMap((k) => [[prof * 0.5, k * mezza * 0.86], [prof * 0.16, k * mezza * 0.86]])]) { const [x, , z] = P(f, l, 0); pila(x, z, terra(f, l), q - 0.12, 0.54); }
  } else {
    for (const l of [-1, 1]) { const f = prof - 0.06, k = l * (mezza - 0.06), t = terra(f, k); if (q - 0.2 - t > 0.02) legno(P(f, k, t - 0.45), P(f, k, q - 0.18), 0.17 + r() * 0.03); legno(P(-0.05, k, q - 0.14), P(prof + 0.04, k, q - 0.14), 0.16); }
    const n = Math.round(prof * 2 / 0.17); for (let i = 0; i < n; i++) { const f = prof * (i + 0.5) / n; legno(P(f, -mezza - 0.03 - r() * 0.03, q - 0.03), P(f, mezza + 0.03 + r() * 0.03, q - 0.03), 0.155 + r() * 0.025); }
  }
  // rampa
  const [ax, az] = scena(s.cima[0], s.cima[1]), [bx, bz] = scena(s.piede[0], s.piede[1]), qb = s.quotaPiede / 100, L = Math.hypot(bx - ax, bz - az) || 0.1, ux = (bx - ax) / L, uz = (bz - az) / L, alz = (q - qb) / s.n, passo = L / s.n;
  const su = (t: number, l: number, y: number) => [ax + ux * t - uz * l, y, az + uz * t + ux * l], trav = Math.atan2(-ux, -uz), suolo = (t: number) => quota(s.cima[0] + (s.piede[0] - s.cima[0]) * t / L, s.cima[1] + (s.piede[1] - s.cima[1]) * t / L);
  if (s.tipo === "pioli") {
    for (const l of [-0.26, 0.26]) legno(su(L + 0.05, l, qb - 0.15), su(-0.12, l, q + 0.75), 0.09);
    for (let i = 1; i <= s.n; i++) { const t = L * (1 - i / s.n), y = qb + (q - qb) * i / s.n - 0.02; legno(su(t, -0.31, y), su(t, 0.31, y), 0.055); }
    return { legni, pietre, lastre };
  }
  const largo = 1.15;
  if (!inPietra) { // due fianchi inclinati, gradini di due mezzi tronchi, un corrimano dove è alta
    for (const l of [-0.47, 0.47]) legno(su(-0.05, l, q - 0.24), su(L + 0.12, l, qb - 0.2), 0.17);
    for (let i = 1; i < s.n; i++) { const y = q - alz * i - 0.05, t = passo * (i - 0.5), d = Math.min(0.17, passo * 0.56); for (const k of [-0.27, 0.27]) legno(su(t + passo * k, -largo / 2 - r() * 0.05, y), su(t + passo * k, largo / 2 + r() * 0.05, y), d); }
    if (q - qb > 0.9) { const l = largo / 2 + 0.03; for (const t of [0.05, L - 0.15]) { const y = q - (q - qb) * t / L; legno(su(t, l, Math.max(y - 0.6, suolo(t) - 0.3)), su(t, l, y + 0.9), 0.09); } legno(su(-0.05, l, q + 0.86), su(L, l, qb + 0.95), 0.08); }
    return { legni, pietre, lastre };
  }
  for (let i = 1; i <= s.n; i++) { // l'ultimo è a filo del prato
    const y = q - alz * i + (i === s.n ? 0.03 : 0), t = passo * (i - 0.5), [x, , z] = su(t, 0, 0), g = suolo(t);
    fila(x, z, y, trav, largo + (r() - 0.5) * 0.24, passo * 1.12, Math.max(0.2, alz + 0.06));
    if (y - alz - g > 0.06) for (const l of [-0.42, 0, 0.42]) { const [px, , pz] = su(t, l, 0); pila(px, pz, g, y - 0.1, Math.min(0.5, passo * 1.5)); }
    if (r() < 0.45) { const l = (r() < 0.5 ? -1 : 1) * (largo / 2 + 0.12 + r() * 0.15), [px, , pz] = su(t, l, 0), k = 0.22 + r() * 0.25; pietre.push(px, g + k * 0.15, pz, r() * 6.28, k * 1.2, k * 1.1, k, r()); } // massi ai lati
  }
  return { legni, pietre, lastre };
}
