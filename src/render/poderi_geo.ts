// @ts-nocheck — geometria numerica a tuple: i tipi pubblici sono in fondo, sulle funzioni esportate.
// Case e orti dell'età regia fatti dal codice: ogni casa e ogni orto è diverso, ma sempre uguale a se stesso (stesso seme).
// Geometria pura, senza THREE e senza regole di gioco: quanto produce un orto lo decide solo src/core/mercato.ts.
// Metri, Y in alto. dett: 1 da vicino, 0,5 telefono, 0,2 da lontano (forme piene coi colori nei vertici).
// Forme [Probabile] dalle capanne del Palatino e dalle urne a capanna; aiuole, arnie e disposizione [Ipotesi].
const TAU = Math.PI * 2, Q = Math.PI / 2;
export function creaRng(seme: number) { let s = (Math.imul(seme + 11, 2654435761) >>> 0) || 1; const f = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; for (let i = 0; i < 6; i++) f(); return f; }
const h3 = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function rum(x, y, z) { // rumore a valori, -1..1
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t) => t * t * (3 - 2 * t), a = f(x - X), b = f(y - Y), c = f(z - Z), L = (p, q, t) => p + (q - p) * t;
  return 2 * L(L(L(h3(X, Y, Z), h3(X + 1, Y, Z), a), L(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), a), b), L(L(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), a), L(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), a), b), c) - 1;
}
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]), nor = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const BIANCO = [1, 1, 1], tono = (k, c = BIANCO) => [c[0] * k, c[1] * k, c[2] * k];

class Costruttore {
  constructor(seme, dett) { this.lontano = dett < 0.4; this.r = creaRng(seme); this.seme = seme % 977; this.d = dett; this.mat = {}; this.pila = [[0, 0, 0, 1, 0]]; }
  dentro(x, y, z, rot, fn) { const [X, Y, Z, C, S] = this.pila.at(-1), c = Math.cos(rot), s = Math.sin(rot); this.pila.push([X + x * C - z * S, Y + y, Z + x * S + z * C, C * c - S * s, S * c + C * s]); fn(); this.pila.pop(); }
  P([x, y, z]) { const [X, Y, Z, C, S] = this.pila.at(-1); return [X + x * C - z * S, Y + y, Z + x * S + z * C]; }
  N([x, y, z]) { const [, , , C, S] = this.pila.at(-1); return [x * C - z * S, y, x * S + z * C]; }
  m(nome) { return this.mat[nome] ??= { p: [], n: [], u: [], c: [], i: [] }; }
  v(m, p, n, u, v, c) { m.p.push(...this.P(p)); m.n.push(...this.N(n)); m.u.push(u, v); m.c.push(c[0], c[1], c[2]); return m.p.length / 3 - 1; }
  /** superficie a griglia; centro = punto (o funzione i,j) da cui la faccia deve guardare fuori */
  griglia(nome, P, UV, o = {}) {
    const m = this.m(nome), a = P.length, b = P[0].length, col = o.col ?? BIANCO, N = [];
    let voto = 0;
    for (let i = 0; i < a; i++) { N.push([]); for (let j = 0; j < b; j++) {
      let du = sub(P[Math.min(a - 1, i + 1)][j], P[Math.max(0, i - 1)][j]); const dv = sub(P[i][Math.min(b - 1, j + 1)], P[i][Math.max(0, j - 1)]);
      if (o.chiusa && (i === 0 || i === a - 1)) du = sub(P[1][j], P[a - 2][j]);
      const n = nor(cross(du, dv)); N[i].push(n);
      const c = typeof o.centro === "function" ? o.centro(i, j) : o.centro; voto += c ? Math.sign(dot(n, sub(P[i][j], c))) : 1; } }
    const g = voto < 0 ? -1 : 1, id = [];
    for (let i = 0; i < a; i++) { id.push([]); for (let j = 0; j < b; j++) { const [u, v] = UV(i, j); id[i].push(this.v(m, P[i][j], o.n ? o.n(i, j) : tono(g, N[i][j]), u, v, typeof col === "function" ? col(i, j) : col)); } }
    for (let i = 0; i < a - 1; i++) for (let j = 0; j < b - 1; j++) { const A = id[i][j], B = id[i + 1][j], C = id[i + 1][j + 1], D = id[i][j + 1]; if (g > 0) m.i.push(A, B, C, A, C, D); else m.i.push(A, C, B, A, D, C); }
  }
  /** tubo lungo una spezzata */
  tubo(P, r, o = {}) {
    const segs = Math.max(3, Math.round((o.segs ?? 6) * (this.d < 0.4 ? 0.5 : 1))), R = typeof r === "function" ? r : () => r, S = [], n = P.length, lun = [0], col = o.col ?? tono(0.85 + this.r() * 0.15);
    for (let j = 1; j < n; j++) lun.push(lun[j - 1] + len(sub(P[j], P[j - 1])));
    let u = null; const U = [], W = [];
    for (let j = 0; j < n; j++) { const d = nor(sub(P[Math.min(n - 1, j + 1)], P[Math.max(0, j - 1)])); if (!u) u = nor(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); u = nor(add(u, d, -dot(u, d))); U.push(u); W.push(cross(d, u)); }
    for (let s = 0; s <= segs; s++) { const a = s / segs * TAU, row = []; for (let j = 0; j < n; j++) { const rr = R(j / (n - 1)); row.push(add(add(P[j], U[j], Math.cos(a) * rr), W[j], Math.sin(a) * rr)); } S.push(row); }
    const mat = o.mat ?? "legno", r0 = R(0) || 0.02, ku = o.ku ?? Math.max(1, Math.round(r0 * TAU / 0.5)), kv = o.kv ?? 0.8, v0 = this.r();
    this.griglia(mat, S, (s, j) => [s / segs * ku + v0, lun[j] / kv + v0], { centro: (s, j) => P[j], col, chiusa: true });
    if (o.tappo !== false && this.d > 0.3) for (const [j, k] of [[0, 1], [n - 1, n - 2]]) { // testa del tronco, più chiara
      const m = this.m(mat), d = nor(sub(P[j], P[k])), c = mat === "tinta" && Array.isArray(col) ? col : [1, 0.95, 0.85], q = this.v(m, P[j], d, 0.5, 0.5, c), ids = S.slice(0, segs).map((w, s) => this.v(m, w[j], d, 0.5 + 0.1 * Math.cos(s / segs * TAU), 0.5 + 0.1 * Math.sin(s / segs * TAU), c));
      for (let s = 0; s < segs; s++) { const a = ids[s], b = ids[(s + 1) % segs]; if (j) m.i.push(q, a, b); else m.i.push(q, b, a); }
    }
  }
  tronco(a, b, r, o = {}) { const n = Math.max(1, Math.round(len(sub(b, a)) / 0.7 * this.d)), k = o.curva ?? 0.03, q = [this.r() - 0.5, this.r() - 0.5, this.r() - 0.5]; this.tubo(Array.from({ length: n + 1 }, (_, j) => add(mix(a, b, j / n), q, Math.sin(Math.PI * j / n) * k * 2)), (f) => r * (1.06 - 0.14 * f), o); }
  /** solido di rotazione: prof = [[raggio, quota]...] */
  tornio(x, y, z, prof, o = {}) {
    const segs = Math.max(5, Math.round((o.segs ?? 14) * Math.sqrt(this.d))), S = [], amm = o.amm ?? 0.02;
    for (let s = 0; s <= segs; s++) { const a = s / segs * TAU; S.push(prof.map(([r, q]) => { const rr = r * (1 + amm * rum(Math.cos(a) * 1.5 + x, q * 3, Math.sin(a) * 1.5 + z)); return [x + Math.cos(a) * rr, y + q, z + Math.sin(a) * rr]; })); }
    let L = [0]; for (let j = 1; j < prof.length; j++) L.push(L[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
    this.griglia(o.mat ?? "argilla", S, (s, j) => [s / segs * (o.ku ?? 1), L[j] / (o.kv ?? 1)], { col: o.col, chiusa: true, centro: (s, j) => { const p = prof[j], q = prof[Math.max(0, j - 1)], w = prof[Math.min(prof.length - 1, j + 1)]; return add(S[s][j], (() => { const a = s / segs * TAU, dr = w[0] - q[0], dq = w[1] - q[1]; return [Math.cos(a) * dq, -dr, Math.sin(a) * dq]; })(), -1); } });
  }
  sasso(x, z, r, y = 0) { const n = this.d > 0.6 ? 7 : 5, q = this.r() * 50, S = [], g = 0.72 + this.r() * 0.2; for (let i = 0; i <= n; i++) { const a = i / n * TAU, w = []; for (let j = 0; j <= 4; j++) { const b = -0.5 + j / 4 * 2.07, d = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)], k = r * (1 + 0.32 * rum(d[0] * 1.3 + q, d[1] * 1.3, d[2] * 1.3)); w.push([x + d[0] * k, y + d[1] * k * 0.7, z + d[2] * k * 1.15]); } S.push(w); } this.griglia("pietra", S, (i, j) => [i / n * 0.8 + q, j / 4 * 0.5], { centro: [x, y, z], chiusa: true, col: [g, g * 0.97, g * 0.9] }); }
  /** foglia o ciuffo: quadrato curvo; cella dell'atlante 4x2 */
  foglia(base, dir, alto, larg, cella, o = {}) {
    const m = this.m("foglie"), lato = nor(cross(dir, o.su ?? [0, 1, 0])), k = this.d > 0.6 ? (o.pieghe ?? 1) : 1, col = o.col ?? tono(0.8 + this.r() * 0.2), cx = cella % 4, cy = cella >> 2, curva = o.curva ?? 0, id = [], e = 0.006;
    for (let j = 0; j <= k; j++) { const f = j / k, c = add(add(base, dir, alto * f), [0, -1, 0], curva * f * f * alto); for (const s of [-1, 1]) {
      const p = add(c, lato, s * larg / 2), n = o.n ?? nor([dir[0] * 0.5, 1, dir[2] * 0.5]);
      id.push(this.v(m, p, n, (cx + (s < 0 ? e * 4 : 1 - e * 4)) / 4, (cy + 1 - e * 2 - f * (1 - e * 4)) / 2, tono(0.62 + 0.38 * f, col))); } }
    for (let j = 0; j < k; j++) m.i.push(id[2 * j], id[2 * j + 1], id[2 * j + 3], id[2 * j], id[2 * j + 3], id[2 * j + 2]);
  }
}

// ---------- casa ----------
/** T: A,B mezzi assi; n quadratura (na = verso -X, per le case con l'abside); muro, colmo; porta = angolo; */
function capanna(K, T) {
  const { A, B, n = 2, na = T.n ?? 2, muro, colmo, porta = 0, meta = 0, gronda = 1.11, stile = "colmo" } = T, r = K.r, q = K.seme, R = Math.max(0.35, Math.sqrt(K.d));
  const ell = (t, s = 1, dx = 0) => { const c = Math.cos(t), v = Math.sin(t), e = c < 0 ? na : n, x = A * s * Math.sign(c) * Math.abs(c) ** (2 / e), z = B * s * Math.sign(v) * Math.abs(v) ** (2 / e); return [x + dx * Math.max(-1, Math.min(1, x / (0.35 * A * s || 1))), z]; };
  const F = 1440, cum = [0], tt = (k) => porta + k / F * TAU; for (let k = 1; k <= F; k++) { const a = ell(tt(k - 1)), b = ell(tt(k)); cum.push(cum[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const PER = cum[F], tDi = (l) => { l = ((l % PER) + PER) % PER; let a = 0, b = F; while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= l) a = m; else b = m; } return tt(a + (l - cum[a]) / (cum[b] - cum[a] || 1)); };
  const norm = (t) => { const a = ell(t - 0.01), b = ell(t + 0.01); return nor([b[1] - a[1], 0, a[0] - b[0]]); };
  const LP = 0.52, pali = Math.round(PER / (T.passo ?? 1.25)), passo = PER / pali, tinta = T.argilla, W = Math.max(26, Math.round(PER / 0.28 * R));
  // muro di graticcio e argilla: fascia di rami a vista in alto o in basso secondo la variante
  const fasce = T.vista === 1 ? [[0, 0.62, "argilla"], [0.62, 1, "graticcio"]] : T.vista === 2 ? [[0, 0.34, "graticcio"], [0.34, 1, "argilla"]] : [[0, 1, "argilla"]];
  const pm = (l, y, in_ = 0) => { const t = tDi(l), [x, z] = ell(t), N = norm(t), f = (l / passo) % 1, o = 0.05 * Math.sin(Math.PI * f) ** 2 + 0.035 * rum(x * 1.3 + q, y * 1.4, z * 1.3) + 0.014 * rum(x * 5, y * 5, z * 5) + 0.07 * Math.max(0, 1 - y / 0.3) - in_; return [x + N[0] * o, y, z + N[2] * o]; };
  for (const [a, b, mt] of fasce) { const nj = Math.max(2, Math.round((b - a) * 7 * R)), P = []; for (let i = 0; i <= W; i++) { const l = LP + (PER - 2 * LP) * i / W, w = []; for (let j = 0; j <= nj; j++) w.push(pm(l, muro * (a + (b - a) * j / nj), mt === "graticcio" ? 0.03 : 0)); P.push(w); }
    this_griglia(K, mt, P, (i, j) => mt === "graticcio" ? [(LP + (PER - 2 * LP) * i / W) / 1.7, muro * (a + (b - a) * j / nj) / 1.05] : [(PER * i / W) / 1.5, muro * (a + (b - a) * j / nj) / 1.5], [0, muro / 2, 0], (i, j) => { const p = P[i][j], k = (1 - 0.38 * (p[1] / muro) ** 4) * 0.9 + 0.1 * rum(p[0] * 0.9, p[1], p[2] * 0.9 + q), s = 0.66 + 0.34 * Math.min(1, p[1] / 0.4), m = rum(p[0] * 0.8 + q, p[1] * 1.3, p[2] * 0.8) > 0.35 ? 1.12 : 1; return [Math.min(1, tinta[0] * k * s * m), Math.min(1, tinta[1] * k * s * m), Math.min(1, tinta[2] * k * s * m)]; }); }
  // vano della porta
  const t0 = tDi(0), [dx, dz] = ell(t0), ND = norm(t0), rp = Math.atan2(ND[2], ND[0]), hp = Math.min(muro - 0.08, 1.72);
  K.dentro(dx, 0, dz, rp, () => {
    const Q = (m, a, b, c, d, n0, k = BIANCO) => K.griglia(m, [[a, d], [b, c]], (i, j) => [i, j], { n: () => n0, col: k });
    Q("buio", [-0.75, 0, -0.7], [-0.75, 0, 0.7], [-0.75, muro, 0.7], [-0.75, muro, -0.7], [1, 0, 0]);
    for (const s of [-1, 1]) { K.griglia("argilla", [[[0.03, 0, s * LP], [0.03, muro, s * LP]], [[-0.75, 0, s * LP], [-0.75, muro, s * LP]]], (i, j) => [i, j], { n: () => [0, 0, -s], col: tono(0.55, tinta) }); K.tronco([0.07, -0.1, s * LP], [0.07, hp, s * LP], 0.085); }
    K.tronco([0.08, hp, -LP - 0.2], [0.08, hp + 0.02, LP + 0.2], 0.08); K.tronco([0.1, 0.03, -LP], [0.1, 0.03, LP], 0.06);
    const g = 0.35 + r() * 0.8, c = Math.cos(g), s = Math.sin(g), w = 2 * LP - 0.16, h = hp - 0.12; // battente di vimini socchiuso verso l'interno
    for (const e of [0, 0.04]) K.griglia("vimini", [[[0, 0.05, -LP + 0.09], [0, h, -LP + 0.09]], [[-s * w - e, 0.05, -LP + 0.09 + c * w], [-s * w - e, h, -LP + 0.09 + c * w]]], (i, j) => [i * 0.9, j * 1.5], { n: () => nor([c * (e ? -1 : 1), 0, s * (e ? -1 : 1)]), col: tono(0.72) });
  });
  // pali e corona
  const cime = []; for (let i = 0; i < pali; i++) { const l = passo * (i + 0.5), t = tDi(l), [x, z] = ell(t), N = norm(t), a = [x + N[0] * 0.07, 0, z + N[2] * 0.07]; cime.push(a); if (l < LP + 0.3 || l > PER - LP - 0.3) continue; K.tronco([a[0], -0.3, a[2]], [a[0], muro + 0.05, a[2]], 0.075 + r() * 0.03); }
  if (K.d > 0.4) for (let i = 0; i < pali; i++) { const a = cime[i], b = cime[(i + 1) % pali]; K.tronco([a[0], muro - 0.06, a[2]], [b[0], muro - 0.04, b[2]], 0.055, { segs: 5 }); }
  // tetto a corsi di paglia
  const META = A * meta, H = colmo - muro, orlo = muro - 0.22, prof = [[gronda, orlo], [gronda * 0.94, orlo + 0.24], [0.66, muro + H * 0.5], [0.3, muro + H * 0.84], [stile === "cappello" ? 0.12 : 0.05, colmo]];
  const sg = prof.slice(1).map((p, i) => Math.hypot((p[0] - prof[i][0]) * (A + B) / 2, p[1] - prof[i][1])), tot = sg.reduce((a, b) => a + b), PR = (h) => { let d = h * tot; for (let i = 0; i < sg.length; i++) { if (d <= sg[i] || i === sg.length - 1) { const f = Math.min(1, d / sg[i]); return mix([...prof[i], 0], [...prof[i + 1], 0], f); } d -= sg[i]; } };
  const alza = (t, h) => { let a = Math.abs(((t - porta + Math.PI) % TAU + TAU) % TAU - Math.PI); const [x, z] = ell(t), d = Math.hypot(x - dx, z - dz); return T.portico === false ? 0.32 * Math.exp(-d * d / 0.9) * (1 - h) ** 2 : 0.24 * Math.exp(-d * d / 2.2) * (1 - h) ** 2; };
  const tetto = (t, h, sp) => { const [s, y] = PR(h), [x, z] = ell(t, 1, 0), N = norm(t), cx = META * Math.min(1, h * 1.15) * Math.max(-1, Math.min(1, x / (0.35 * A))), p = [x * s + cx * (1), y + alza(t, h), z * s]; const nn = nor([N[0], 0.75, N[2]]); return add(p, nn, sp + 0.07 * rum(p[0] * 1.1 + q, p[1] * 1.1, p[2] * 1.1) + 0.03 * rum(p[0] * 4, p[1] * 3, p[2] * 4 + q)); };
  const CO = K.d > 0.6 ? 5 : K.d > 0.4 ? 3 : 1, NT = Math.max(18, Math.round(PER * gronda / 0.27 * R)), ts = Array.from({ length: NT + 1 }, (_, i) => tDi(PER * i / NT)), rip = Math.round(PER * gronda / 1.25), pg = T.vecchia ? "paglia_vecchia" : "paglia", fr = T.vecchia ? "frangia_vecchia" : "frangia", sole = 0.9 + r() * 0.1;
  ts[NT] = ts[0] + TAU;
  for (let c = 0; c < CO; c++) {
    const h0 = Math.max(0, c / CO - 0.03), h1 = Math.min(1, (c + 1) / CO + 0.05), nj = CO === 1 ? 5 : 4, sp = (h) => 0.1 * (1 - (h - h0) / (h1 - h0)) + 0.012 * (CO - c), P = ts.map((t) => Array.from({ length: nj + 1 }, (_, j) => { const h = h0 + (h1 - h0) * j / nj; return tetto(t, h, sp(h)); }));
    const colp = (i, j) => { const p = P[i % (NT + 1)][Math.min(j, nj)], k = sole * (0.9 + 0.12 * rum(p[0] * 0.8, p[1] * 0.8 + q, p[2] * 0.8)) * (j === 0 ? 0.92 : 1); return [k, k * 0.985, k * 0.95]; };
    K.griglia(pg, P, (i, j) => [i / NT * rip, -(h0 + (h1 - h0) * j / nj) * tot / 1.15], { centro: [0, muro - 1, 0], chiusa: true, col: colp });
    if (K.d < 0.4) continue;
    const E = P.map((w, i) => { const giu = nor(add(nor(sub(w[0], w[1])), [0, -0.5, 0])), L = (c ? 0.2 : 0.34) * (1 + 0.16 * rum(i * 0.5, c * 9, q)); return [add(w[0], giu, -0.07), add(w[0], giu, L)]; });
    K.griglia(fr, E, (i, j) => [i / NT * rip * 1.15 + c * 0.37, j ? 0.98 : 0.02], { centro: [0, muro - 1, 0], chiusa: true, col: colp });
    if (c === 0) K.griglia(pg, P.map((w, i) => { const g = sub(w[0], [w[0][0] * 0.16, -0.2, w[0][2] * 0.16]); return [w[0], g]; }), (i, j) => [i / NT * rip, j * 0.4], { centro: (i) => [P[i][0][0], P[i][0][1] + 3, P[i][0][2]], col: tono(0.6), chiusa: true }); // sotto gronda
    if (c && K.d > 0.6) { const h = h0 + 0.045; K.tubo(ts.filter((_, i) => i % 2 === 0 || i === NT).map((t) => tetto(t, h, sp(h) + 0.012)), 0.014, { segs: 3, tappo: false, col: [0.9, 0.72, 0.5] }); }
  }
  if (stile === "cappello") { // sfiato per il fumo con cappello di paglia
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; K.tronco([Math.cos(a) * 0.3, colmo - 0.35, Math.sin(a) * 0.25], [Math.cos(a) * 0.26, colmo + 0.3, Math.sin(a) * 0.22], 0.03, { segs: 4 }); }
    K.tornio(0, colmo + 0.16, 0, [[0.05, 0.42], [0.3, 0.27], [0.56, 0.04], [0.6, -0.03], [0.4, 0.02]].reverse(), { mat: pg, ku: 3, kv: 0.9, segs: 16, amm: 0.12, col: tono(sole) });
  } else if (stile === "punta") { for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.3; K.tronco([0.15 * Math.cos(a), colmo - 0.4, 0.15 * Math.sin(a)], [-0.24 * Math.cos(a), colmo + 0.5 + r() * 0.15, -0.24 * Math.sin(a)], 0.032, { segs: 5 }); } K.tubo(Array.from({ length: 9 }, (_, s) => [Math.cos(s / 8 * TAU) * 0.13, colmo + 0.1, Math.sin(s / 8 * TAU) * 0.13]), 0.035, { segs: 4, mat: pg }); }
  else { // colmo legato, con le travi incrociate delle urne a capanna
    const S = [], M = META * 1.08; for (let s = 0; s <= 10; s++) { const a = s / 10 * TAU, w = []; for (let j = 0; j <= 10; j++) { const f = j / 10, k = 0.2 * (1 - 0.3 * (2 * f - 1) ** 6); w.push([-M + 2 * M * f, colmo + 0.06 + Math.sin(a) * k * 0.8 + 0.03 * rum(f * 6, s, q), Math.cos(a) * k]); } S.push(w); }
    K.griglia(pg, S, (s, j) => [s / 10 * 1.2, j / 10 * META * 1.6], { centro: (s, j) => [S[s][j][0], colmo + 0.06, 0], chiusa: true, col: tono(sole * 0.95) });
    const nx = stile === "corna" ? Math.max(2, Math.round(META * 1.6)) : 2; for (let i = 0; i < nx; i++) { const x = -M + 2 * M * i / (nx - 1); for (const s of [-1, 1]) K.tronco([x, colmo - 0.3, -s * 0.36], [x + 0.03 * s, colmo + 0.62, s * 0.36], 0.05, { segs: 5 }); }
    for (const f of [-0.6, 0, 0.6]) K.tubo(Array.from({ length: 9 }, (_, s) => [M * f, colmo + 0.06 + Math.sin(s / 8 * TAU) * 0.18, Math.cos(s / 8 * TAU) * 0.22]), 0.018, { segs: 4, tappo: false });
  }
  return { ell, norm, porta: [dx, dz], rp, per: PER, tDi };
}
const this_griglia = (K, m, P, UV, centro, col) => K.griglia(m, P, UV, { centro, col });

/** tettoia: +X = lato basso (fuori), -X appoggiato; w lungo Z */
function tettoia(K, x, z, rot, w, d, alto, basso, o = {}) {
  K.dentro(x, 0, z, rot, () => {
    const n = w < 3.2 ? 2 : 4, pg = o.vecchia ? "paglia_vecchia" : "paglia", fr = o.vecchia ? "frangia_vecchia" : "frangia";
    for (let i = 0; i < n; i++) { const zz = -w / 2 + 0.15 + (w - 0.3) * i / (n - 1); K.tronco([d - 0.25, -0.7, zz], [d - 0.25, basso + 0.02, zz], 0.085); if (o.libera) K.tronco([0.1, -0.12, zz], [0.1, alto - 0.05, zz], 0.085); K.tronco([-0.1, alto + 0.02, zz], [d + 0.06, basso + 0.03, zz], 0.05, { segs: 5 }); }
    K.tronco([d - 0.25, basso, -w / 2 - 0.15], [d - 0.25, basso, w / 2 + 0.15], 0.07); if (o.libera) K.tronco([0.1, alto - 0.04, -w / 2 - 0.15], [0.1, alto - 0.04, w / 2 + 0.15], 0.07);
    const ni = Math.max(3, Math.round(w / 0.3 * K.d)), nj = 6, f = (i, j, e) => { const zz = -w / 2 - 0.25 + (w + 0.5) * i / ni, s = j / nj, xx = -0.2 + (d + 0.5) * s; return [xx, alto + 0.1 + (basso - alto) * (xx / d) + e + 0.05 * rum(xx * 1.6 + K.seme, 3, zz * 1.6), zz]; };
    const S = Array.from({ length: ni + 1 }, (_, i) => Array.from({ length: nj + 1 }, (_, j) => f(i, j, 0.13 + (j % 3 === 0 ? 0 : 0.03)))), G = Array.from({ length: ni + 1 }, (_, i) => Array.from({ length: nj + 1 }, (_, j) => f(i, j, 0)));
    K.griglia(pg, S, (i, j) => [i / ni * (w / 1.1), j / nj * (d / 1.1)], { centro: [d / 2, -5, 0], col: (i, j) => tono(0.86 + 0.12 * rum(i, j, K.seme)) }); K.griglia(pg, G, (i, j) => [i / ni * (w / 1.1), j / nj * (d / 1.1)], { centro: [d / 2, 9, 0], col: tono(0.55) });
    K.griglia(pg, S.map((a, i) => [a[0], G[i][0]]), (i, j) => [i / ni * (w / 1.1), j * 0.15], { centro: [d, alto, 0], col: tono(0.8) });
    for (const k of [0, ni]) K.griglia(pg, [S[k], G[k]], (i, j) => [j / nj * 2, i * 0.15], { centro: [d / 2, alto, 0], col: tono(0.8) });
    K.griglia(fr, S.map((s, i) => [add(s[nj], [-0.08, 0.02, 0]), add(s[nj], [0.09, -0.3 - 0.06 * rum(i, 2, 3), 0])]), (i, j) => [i / ni * (w / 1.1), j ? 0.98 : 0.02], { centro: [0, alto, 0] });
    if (K.d > 0.6) for (const s of [0.3, 0.7]) K.tubo(Array.from({ length: 6 }, (_, i) => add(f(i / 5 * ni, s * nj, 0.17), [0, 0, 0])), 0.022, { segs: 4 });
  });
}

// ---------- terra ----------
function curva(pt, chiusa) { const n = pt.length, out = [], g = (i) => chiusa ? pt[(i + n) % n] : pt[Math.max(0, Math.min(n - 1, i))]; for (let i = 0; i < (chiusa ? n : n - 1); i++) { const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; for (let k = 0; k < 14; k++) { const t = k / 14, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t2 + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t3))); } } out.push(chiusa ? pt[0] : pt[n - 1]); return out; }
function camminata(P) { const c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return { L: c.at(-1), a(l) { l = Math.max(0, Math.min(c.at(-1), l)); let i = 1; while (i < c.length - 1 && c[i] < l) i++; const f = (l - c[i - 1]) / (c[i] - c[i - 1] || 1); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f]; }, vicino(q) { let m = 1e9, k = 0; P.forEach((p, i) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < m) { m = d; k = c[i]; } }); return k; } }; }

/** recinto di rami intrecciati; cancelli = punti vicino a cui aprire un varco */
function recinto(K, pt, o = {}) {
  const C = camminata(curva(pt, o.chiuso)), h = o.h ?? 1.05, r = K.r, passo = K.lontano ? 3 : o.passo ?? 0.95, var_ = (o.cancelli ?? []).map((q) => C.vicino(q)), G = 0.62, tr = [];
  let a = 0; for (const v of var_.sort((x, y) => x - y)) { if (v - G > a + 0.2) tr.push([a, v - G]); a = v + G; } if (C.L > a + 0.2) tr.push([a, C.L]);
  const n2 = (l) => { const p = C.a(l - 0.05), q = C.a(l + 0.05); return nor([q[1] - p[1], 0, p[0] - q[0]]); };
  for (const [s, e] of tr) {
    const np = Math.max(1, Math.round((e - s) / passo)), ps = (e - s) / np, ni = Math.max(2, Math.round((e - s) / (K.d > 0.6 ? 0.24 : K.d > 0.4 ? 0.5 : 2.5)));
    for (let i = 0; i <= np; i++) { const [x, z] = C.a(s + ps * i), g = i === 0 || i === np ? 1.35 : 1; K.tronco([x, -0.15, z], [x + (r() - 0.5) * 0.08, h + 0.08 + r() * 0.22, z + (r() - 0.5) * 0.08], (0.045 + r() * 0.015) * g, { segs: 5 }); }
    const bordo = (l) => h * (0.9 + 0.09 * rum(l * 1.7, K.seme, 1)), piega = (l, k) => Math.sin(((l - s) / ps + k) * Math.PI) * 0.055;
    for (const f of [-1, 1]) K.griglia("graticcio", Array.from({ length: ni + 1 }, (_, i) => { const l = s + (e - s) * i / ni, [x, z] = C.a(l), N = n2(l); return [0, 0.5, 1].map((y) => { const w = f * 0.028 + 0.02 * rum(l * 2, y * 4, K.seme); return [x + N[0] * w, -0.05 + (bordo(l) + 0.05) * y, z + N[2] * w]; }); }), (i, j) => [(s + (e - s) * i / ni) / 1.9, 1 - j / 2], { n: (i) => { const N = n2(s + (e - s) * i / ni); return [N[0] * f, 0.05, N[2] * f]; }, col: (i, j) => { const k = (0.88 + 0.12 * rum(i * 0.4, j, K.seme)) * (j ? 1 : 0.72); return [k, k * 0.97, k * 0.92]; } });
    const rami = K.d > 0.6 ? 5 : K.d > 0.4 ? 1 : 0, mm = Math.max(2, Math.round((e - s) / 0.32)); // rami grossi in rilievo, davanti e dietro ai pali
    for (let k = 0; k < rami; k++) { const y = (k + 0.7) / rami, rr = 0.02 + r() * 0.012; K.tubo(Array.from({ length: mm + 1 }, (_, i) => { const l = s + (e - s) * i / mm, [x, z] = C.a(l), N = n2(l), w = piega(l, k % 2) + 0.012 * rum(l * 3, k, 0); return [x + N[0] * w, bordo(l) * y + 0.025 * rum(l * 1.3, k * 3, K.seme), z + N[2] * w]; }), rr, { segs: K.d > 0.6 ? 4 : 3, tappo: false, col: [0.82, 0.74, 0.62] }); }
  }
  for (const v of var_) { const [x, z] = C.a(v), N = n2(v), rot = Math.atan2(N[2], N[0]); K.dentro(x, 0, z, rot, () => { for (const s of [-1, 1]) K.tronco([0, -0.15, s * G], [0, h + 0.42, s * G], 0.075);
    K.dentro(0, 0, -G + 0.06, o.aperto ? 0.9 : 0, () => { const w = 2 * G - 0.14, H = h - 0.05; for (const zz of [0.04, w - 0.02]) K.tronco([0.02, 0.1, zz], [0.02, H, zz], 0.038, { segs: 5 }); for (const y of [0.2, H - 0.1]) K.tronco([0.02, y, 0], [0.02, y, w], 0.034, { segs: 5 }); K.tronco([0.05, 0.22, 0.04], [0.05, H - 0.12, w - 0.04], 0.03, { segs: 5 }); for (let i = 1; i < 6; i++) K.tronco([-0.01, 0.12, w * i / 6], [-0.01, H - 0.02, w * i / 6], 0.026, { segs: 4 }); }); }); }
}
const COLTURE = {
  cavolo(K, w, d) { righe(K, w, d, 0.46, 0.5, (x, z) => { const t = tono(0.75 + K.r() * 0.25), n = K.d > 0.6 ? 11 : 6, a0 = K.r() * TAU, s = 0.8 + K.r() * 0.4; for (let i = 0; i < n; i++) { const a = a0 + i * 2.4, e = 0.25 + 0.95 * i / n; K.foglia([x, 0.04, z], nor([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]), 0.38 * s, 0.35 * s, 0, { pieghe: 2, curva: 0.28 * (1 - i / n), col: t }); } }); },
  bietola(K, w, d) { righe(K, w, d, 0.34, 0.42, (x, z) => { const t = tono(0.8 + K.r() * 0.2), n = K.d > 0.6 ? 9 : 5, a0 = K.r() * TAU; for (let i = 0; i < n; i++) { const a = a0 + i * 2.4, e = 0.55 + 0.8 * i / n; K.foglia([x, 0.03, z], nor([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]), 0.46, 0.25, 1, { pieghe: 2, curva: 0.35, col: t }); } }); },
  cipolla(K, w, d) { righe(K, w, d, 0.19, 0.26, (x, z) => { const n = K.d > 0.6 ? 5 : 3; for (let i = 0; i < n; i++) { const a = K.r() * TAU, e = 1.05 + K.r() * 0.45; K.foglia([x, 0.02, z], [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], 0.42 + K.r() * 0.18, 0.05, 6, { pieghe: 2, curva: 0.18, su: [Math.sin(a), 0.2, -Math.cos(a)] }); } }); },
  fave(K, w, d) { righe(K, w, d, 0.32, 0.5, (x, z) => { const H = 0.75 + K.r() * 0.3, n = K.d > 0.6 ? 7 : 3; for (let i = 0; i < n; i++) { const a = i * 2.4 + x * 5; K.foglia([x, H * i / n, z], nor([Math.cos(a), 0.75, Math.sin(a)]), 0.36, 0.3, 2, { curva: 0.2 }); } }); },
  rampicanti(K, w, d) { // capanne di canne con le piante che salgono
    const n = Math.max(2, Math.round(w / 0.45)); for (let i = 0; i <= n; i++) { const x = -w / 2 + 0.12 + (w - 0.24) * i / n; for (const s of [-1, 1]) { K.tronco([x, 0, s * d * 0.36], [x + (K.r() - 0.5) * 0.1, 1.62 + K.r() * 0.15, -s * 0.07], 0.016, { segs: 4 }); const nf = K.d > 0.6 ? 11 : 4, H = 0.8 + K.r() * 0.35; for (let k = 0; k < nf; k++) { const f = k / nf * H, a = K.r() * TAU; K.foglia([x + (K.r() - 0.5) * 0.12, 1.5 * f, s * d * 0.36 * (1 - f)], nor([Math.cos(a) * 0.7, 0.5, Math.sin(a) * 0.4 + s * 0.8]), 0.3, 0.26, 2, { curva: 0.3 }); } } } K.tronco([-w / 2, 1.55, 0], [w / 2, 1.55, 0], 0.02, { segs: 4 }); },
  erbe(K, w, d) { righe(K, w, d, 0.45, 0.45, (x, z) => { for (let i = 0; i < (K.d > 0.6 ? 5 : 3); i++) { const a = i * 1.3 + x; K.foglia([x, -0.02, z], nor([Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]), 0.4, 0.42, 7, {}); } }); },
};
function righe(K, w, d, px, pz, fn) { const k = K.d > 0.6 ? 1 : 1.12, nx = Math.max(1, Math.floor((w - 0.2) / (px * k))), nz = Math.max(1, Math.floor((d - 0.2) / (pz * k))); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (K.r() > 0.05) fn(-w / 2 + (i + 0.5) * w / nx + (K.r() - 0.5) * 0.08, -d / 2 + (j + 0.5) * d / nz + (K.r() - 0.5) * 0.08); }
/** aiuola: cornice di tronchi, terra smossa, piante */
const VERDI = { cavolo: [0.5, 0.56, 0.45], bietola: [0.5, 0.55, 0.35], cipolla: [0.52, 0.58, 0.4], fave: [0.46, 0.52, 0.34], rampicanti: [0.46, 0.52, 0.34], erbe: [0.52, 0.53, 0.4] };
function aiuola(K, S, x, z, w, d, rot, coltura) {
  S.aiuole.push([x, z, w, d, rot]);
  if (K.lontano) { const H = { fave: 0.7, rampicanti: 1.4, cipolla: 0.35 }[coltura] ?? 0.3; K.dentro(x, 0, z, rot, () => {
    K.griglia("terra", [[[-w / 2, 0.12, -d / 2], [-w / 2, 0.12, d / 2]], [[w / 2, 0.12, -d / 2], [w / 2, 0.12, d / 2]]], () => [0, 0], { centro: [0, -9, 0], col: [0.55, 0.46, 0.38] });
    for (let i = 0; i < 2; i++) { const zz = (i - 0.5) * d * 0.48, q = d * 0.17; K.griglia("tinta", [-1, 1].map((e) => [[e * w * 0.46, 0.1, zz - q], [e * w * 0.44, 0.1 + H, zz], [e * w * 0.46, 0.1, zz + q]]), () => [0, 0], { centro: [0, -1, zz], col: (a, b) => tono(b === 1 ? 0.85 : 0.5, VERDI[coltura]) }); } }); return; }
  K.dentro(x, 0, z, rot, () => {
    for (const s of [-1, 1]) { K.tronco([-w / 2 - 0.08, 0.08, s * d / 2], [w / 2 + 0.08, 0.08, s * d / 2], 0.075, { segs: 5 }); K.tronco([s * w / 2, 0.07, -d / 2], [s * w / 2, 0.07, d / 2], 0.07, { segs: 5 }); }
    const a = Math.max(2, Math.round(w / 0.24 * K.d)), b = Math.max(2, Math.round(d / 0.12 * K.d));
    K.griglia("terra", Array.from({ length: a + 1 }, (_, i) => Array.from({ length: b + 1 }, (_, j) => { const X = -w / 2 + w * i / a, Z = -d / 2 + d * j / b; return [X, 0.1 + 0.03 * Math.cos(Z * TAU / 0.48) * Math.min(1, K.d * 1.5) + 0.025 * rum(X * 4, Z * 4, K.seme), Z]; })), (i, j) => [i / a * w, j / b * d], { centro: [0, -9, 0], col: [0.5, 0.42, 0.35] });
    K.dentro(0, 0.11, 0, 0, () => COLTURE[coltura](K, w, d));
  });
}
function albero(K, x, z, alt, cella, o = {}) {
  if (K.lontano) { const t = tono(0.66 + K.r() * 0.22, cella === 3 ? [0.33, 0.43, 0.2] : [0.4, 0.47, 0.22]), R = alt * 0.42; K.tronco([x, -0.2, z], [x, alt * 0.5, z], 0.09); K.tornio(x, alt * 0.42, z, [[0.1, 0], [R, alt * 0.14], [R * 0.95, alt * 0.32], [R * 0.45, alt * 0.52], [0.04, alt * 0.56]], { mat: "tinta", segs: 14, amm: 0.3, col: t }); return; }
  const r = K.r, tips = [], ramo = (p, d, l, rr, k) => { const q = add(p, d, l), m = add(mix(p, q, 0.5), [r() - 0.5, 0.1, r() - 0.5], l * 0.16); K.tubo([p, m, q], (f) => rr * (1 - 0.38 * f), { segs: k ? 5 : 7, tappo: false }); if (k >= 2) { tips.push(q, mix(m, q, 0.4)); return; } const n = k ? 3 : 4, a0 = r() * TAU; for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU + (r() - 0.5) * 0.6; ramo(q, nor(add(tono(0.75, d), [Math.cos(a) * 0.85, 0.35, Math.sin(a) * 0.85])), l * (0.66 + r() * 0.2), rr * 0.6, k + 1); } };
  ramo([x, -0.1, z], nor([(r() - 0.5) * 0.25, 1, (r() - 0.5) * 0.25]), alt * 0.36, alt * 0.032, 0);
  const c = tips.reduce((a, b) => add(a, b), [0, 0, 0]).map((v) => v / tips.length), nf = (K.d > 0.6 ? 7 : K.d > 0.4 ? 4 : 2), g = (o.fg ?? 0.62) * (K.d > 0.6 ? 1 : K.d > 0.4 ? 1.35 : 2);
  for (const t of tips) for (let i = 0; i < nf; i++) { const e = nor([r() - 0.5, r() - 0.35, r() - 0.5]), p = add(t, e, 0.28 * r()), N = nor(add(nor(sub(p, c)), [0, 0.45, 0])), dd = nor([r() - 0.5, r() * 0.7 - 0.15, r() - 0.5]); K.foglia(add(p, dd, -g / 2), dd, g, g, cella, { n: N, su: nor([r() - 0.5, r() - 0.5, r() - 0.5]), col: tono(0.72 + 0.28 * Math.min(1, len(sub(p, c)) / (alt * 0.4)) * (0.85 + r() * 0.15)) }); }
}

// ---------- oggetti ----------
const COTTO = [[0.74, 0.55, 0.45], [0.62, 0.45, 0.38], [0.42, 0.34, 0.31], [0.72, 0.6, 0.5]];
const vaso = (K, x, z, s, t = (K.r() * 3) | 0) => K.tornio(x, 0, z, (t === 0 ? [[0.02, 0], [0.13, 0], [0.24, 0.2], [0.25, 0.32], [0.16, 0.47], [0.13, 0.52], [0.17, 0.58], [0.14, 0.58], [0.1, 0.5]] : t === 1 ? [[0.02, 0], [0.14, 0], [0.28, 0.14], [0.32, 0.24], [0.33, 0.27], [0.3, 0.27], [0.22, 0.12], [0.02, 0.07]] : [[0.02, 0], [0.18, 0], [0.33, 0.3], [0.35, 0.55], [0.27, 0.78], [0.2, 0.86], [0.25, 0.92], [0.2, 0.92], [0.16, 0.8]]).map(([a, b]) => [a * s, b * s]), { col: COTTO[(K.r() * 4) | 0], segs: 16 });
const cesto = (K, x, z, s) => K.tornio(x, 0, z, [[0.02, 0], [0.18, 0], [0.24, 0.16], [0.27, 0.3], [0.29, 0.31], [0.26, 0.29], [0.2, 0.1], [0.02, 0.06]].map(([a, b]) => [a * s, b * s]), { mat: "vimini", col: tono(0.85), ku: 1, kv: 0.6 });
const catasta = (K, x, z, rot, l = 0.7, b = 5) => K.dentro(x, 0, z, rot, () => { for (let f = 0; f < 3; f++) for (let i = 0; i < b - f; i++) K.tronco([-l / 2 + K.r() * 0.08, 0.08 + f * 0.14, (i + f / 2 - b / 2) * 0.17], [l / 2 + K.r() * 0.08, 0.08 + f * 0.14, (i + f / 2 - b / 2) * 0.17], 0.075, { segs: 6, curva: 0 }); });
const tavolo = (K, x, z, rot, w = 1.1, h = 0.72, d = 0.5) => K.dentro(x, 0, z, rot, () => { for (const a of [-1, 1]) for (const b of [-1, 1]) K.tronco([a * w * 0.42, -0.05, b * d * 0.36], [a * w * 0.4, h, b * d * 0.32], 0.035, { segs: 5 }); for (let i = 0; i < 4; i++) K.tronco([-w / 2, h + 0.02, (i - 1.5) * d / 4], [w / 2, h + 0.02, (i - 1.5) * d / 4], d / 7.4, { segs: 5, curva: 0 }); });
const panca = (K, x, z, rot, w = 1.2) => tavolo(K, x, z, rot, w, 0.4, 0.3);
const arnia = (K, x, z, rot) => K.dentro(x, 0, z, rot, () => { for (const s of [-0.22, 0.22]) K.tronco([s, -0.05, -0.05], [s, 0.42, 0], 0.045, { segs: 5 }); K.tronco([-0.42, 0.58, 0], [0.42, 0.58, 0], 0.17, { segs: 10, curva: 0 }); K.griglia("paglia", Array.from({ length: 7 }, (_, i) => { const a = -0.3 + i / 6 * 3.74; return [[-0.5, 0.6 + Math.sin(a) * 0.23, Math.cos(a) * 0.25], [0.5, 0.6 + Math.sin(a) * 0.23, Math.cos(a) * 0.25]]; }), (i, j) => [j, i / 6 * 0.6], { centro: [0, 0.55, 0] }); });

/** gallina: corpo, collo, coda, zampe; ferma o che becca */
const GALLINE = [[0.62, 0.4, 0.24], [0.86, 0.8, 0.68], [0.3, 0.24, 0.2], [0.7, 0.5, 0.3]];
function gallina(K, x, z, rot, s = 1) { const c = GALLINE[(K.r() * 4) | 0], becca = K.r() < 0.45, cr = [0.72, 0.16, 0.1]; K.dentro(x, 0, z, rot, () => {
  for (const e of [-0.05, 0.05]) K.tronco([0, 0, e * s], [0, 0.14 * s, e * s], 0.012 * s, { segs: 3, mat: "tinta", col: [0.75, 0.55, 0.25], curva: 0 });
  K.tubo([[-0.24, 0.33, 0], [-0.12, 0.25, 0], [0.04, 0.23, 0], [0.16, 0.29, 0]].map((p) => tono(s, p)), (f) => s * (f < 0.1 ? 0.03 : 0.12 * Math.sin(Math.PI * (0.15 + f * 0.75))), { segs: 7, mat: "tinta", col: c });
  K.tubo((becca ? [[0.13, 0.27, 0], [0.22, 0.2, 0], [0.27, 0.07, 0]] : [[0.13, 0.27, 0], [0.18, 0.36, 0], [0.23, 0.43, 0]]).map((p) => tono(s, p)), (f) => s * (0.075 - 0.035 * f), { segs: 6, mat: "tinta", col: c });
  const t = becca ? [0.27, 0.09, 0] : [0.23, 0.45, 0]; K.tubo([t, add(t, becca ? [0.05, -0.05, 0] : [0.08, -0.01, 0])].map((p) => tono(s, p)), (f) => s * 0.02 * (1 - 0.8 * f), { segs: 4, mat: "tinta", col: [0.8, 0.6, 0.25] }); K.tubo([add(t, [-0.03, 0.035, 0]), add(t, [0.03, 0.05, 0])].map((p) => tono(s, p)), 0.014 * s, { segs: 4, mat: "tinta", col: cr });
}); }
/** pollaio su pali: graticcio, tetto di paglia, scaletta */
function pollaio(K, x, z, rot) { K.dentro(x, 0, z, rot, () => {
  const w = 0.75, d = 0.55, h0 = 0.5, h1 = 1.15; for (const a of [-1, 1]) for (const b of [-1, 1]) K.tronco([a * w, -0.2, b * d], [a * w, h1, b * d], 0.045, { segs: 5 });
  const cr = [[-w, -d], [w, -d], [w, d], [-w, d], [-w, -d]]; for (let k = 0; k < 4; k++) K.griglia("graticcio", [cr[k], cr[k + 1]].map((p) => [h0, h1].map((y) => [p[0], y, p[1]])), (i, j) => [i * 0.8, 1 - j * 0.65], { centro: [0, 0.8, 0] });
  K.griglia("legno", [-1, 1].map((a) => [-1, 1].map((b) => [a * w, h0, b * d])), (i, j) => [i, j], { centro: [0, 0.8, 0], col: tono(0.6) });
  for (const e of [-1, 1]) K.griglia("paglia", [0, 1, 2, 3].map((i) => [0, 1].map((j) => [(-1 + i * 2 / 3) * (w + 0.2), h1 + 0.5 - j * 0.6, e * j * (d + 0.28)])), (i, j) => [i * 0.5, j * 0.8], { centro: [0, 0.4, 0] });
  K.griglia("buio", [[[w + 0.01, h0 + 0.05, -0.14], [w + 0.01, h0 + 0.4, -0.14]], [[w + 0.01, h0 + 0.05, 0.14], [w + 0.01, h0 + 0.4, 0.14]]], (i, j) => [i, j], { centro: [0, 0.8, 0] }); K.tronco([w, h0, 0], [w + 0.8, 0, 0], 0.05, { segs: 4 });
}); }
/** graticcio basso con frutta a seccare al sole */
function essiccatoio(K, x, z, rot) { K.dentro(x, 0, z, rot, () => { const w = 1.1, d = 0.6; for (const a of [-1, 1]) for (const b of [-1, 1]) K.tronco([a * w, -0.1, b * d], [a * w, 0.62 + (b < 0 ? 0.12 : 0), b * d], 0.035, { segs: 5 });
  const y = (zz) => 0.66 - zz * 0.1; K.griglia("graticcio", [-1, 0, 1].map((a) => [-1, 1].map((b) => [a * w * 1.08, y(b * d), b * d * 1.1])), (i, j) => [i * 0.6, j * 0.7], { centro: [0, -3, 0] });
  if (K.lontano) return; const rado = K.d > 0.6 ? 0.1 : 0.55; for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) if (K.r() > rado) { const zz = (j - 2) * 0.23; frutto(K, (i - 4) * 0.24 + (K.r() - 0.5) * 0.06, y(zz) + 0.03, zz, 0.05, a_caso(K, FICHI)); } }); }
const FICHI = [[0.4, 0.26, 0.2], [0.5, 0.34, 0.22], [0.33, 0.22, 0.22]], a_caso = (K, l) => l[(K.r() * l.length) | 0];
const frutto = (K, x, y, z, r, col, alto = 1) => K.tornio(x, y - r * 0.7 * alto, z, [[r * 0.15, 0], [r * 0.85, r * 0.35 * alto], [r, r * 0.85 * alto], [r * 0.7, r * 1.45 * alto], [r * 0.08, r * 1.7 * alto]], { mat: "tinta", segs: 7, amm: 0, col });
/** filare di salici da vimini, tagliati bassi ogni inverno */
function salici(K, S, x, z, w, rot) { S.aiuole.push([x, z, w, 0.7, rot]); K.dentro(x, 0, z, rot, () => { const n = Math.round(w / 0.85); for (let i = 0; i < n; i++) { const X = -w / 2 + (i + 0.5) * w / n; K.tronco([X, -0.1, 0], [X, 0.35, 0], 0.09, { segs: 6, curva: 0 }); if (K.lontano) { K.tornio(X, 0.3, 0, [[0.1, 0], [0.38, 0.7], [0.3, 1.25], [0.04, 1.5]], { mat: "tinta", segs: 7, amm: 0.2, col: [0.4, 0.46, 0.24] }); continue; } const nv = K.d > 0.6 ? 13 : 6; for (let k = 0; k < nv; k++) { const a = k * 2.4 + i, e = 1.0 + K.r() * 0.45, L = 1.2 + K.r() * 0.5, D = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]; K.tubo([[X, 0.33, 0], add([X, 0.33, 0], D, L)], (f) => 0.012 * (1 - 0.6 * f), { segs: 3, tappo: false, col: [0.85, 0.62, 0.36] }); K.foglia(add([X, 0.33, 0], D, L * 0.35), D, L * 0.75, 0.24, 2, { col: [0.72, 0.78, 0.62] }); } } }); }

// ---------- mercato ----------
/** posti dei banchi su 16 × 12 m: due file che guardano il corridoio in mezzo */
export const BANCHI: [number, number, number][] = Array.from({ length: 10 }, (_, i) => [(i % 5 - 2) * 3.1, i < 5 ? -3.6 : 3.6, i < 5 ? 1 : -1]);
const PIANO = 0.82;
/** i banchi vuoti. avanzamento 1..3 = fasi del cantiere (pali, tettoie, piani) */
export function mercatoModello(dett: number, avanzamento = 3, quota: (x: number, z: number) => number = () => 0): Modello {
  const K = new Costruttore(77, dett);
  BANCHI.forEach(([x, z, v], i) => K.dentro(x, 0, z, v > 0 ? Q : -Q, () => { // +X = verso il corridoio
    const w = 2.3, vecchia = (i * 7) % 3 === 0;
    if (avanzamento >= 2) tettoia(K, -1.1, 0, 0, w, 2.1, 2.3, 1.95, { libera: true, vecchia }); else for (const a of [-1, 0.75]) for (const b of [-1, 1]) K.tronco([a, -0.7, b * (w / 2 - 0.15)], [a, a < 0 ? 2.2 : 1.95, b * (w / 2 - 0.15)], 0.085);
    if (avanzamento >= 3) { for (const a of [-0.2, 0.42]) for (const b of [-0.9, 0.9]) K.tronco([a, -0.4, b], [a, PIANO - 0.04, b], 0.05, { segs: 5 }); for (let k = 0; k < 4; k++) K.tronco([-0.28 + k * 0.24, PIANO, -1.02], [-0.28 + k * 0.24, PIANO, 1.02], 0.075, { segs: 5, curva: 0 }); if (!K.lontano) K.griglia("graticcio", [-1, 0, 1].map((b) => [0.15, PIANO - 0.03].map((y) => [0.5, y, b * 0.98])), (a, j) => [a * 0.6, 1 - j * 0.65], { centro: [-1, 0.5, 0], col: tono(0.9) }); }
  }));
  for (const m of Object.values(K.mat)) for (let i = 0; i < m.p.length; i += 3) m.p[i + 1] += quota(m.p[i], m.p[i + 2]);
  return K.mat;
}
/** quanto vale un pezzo disegnato, nell'unità della merce (kg o pezzi), e quanti al massimo sul banco */
const PEZZO = { farro: [25, 12], fave: [20, 10], legna: [12, 26], ortaggi: [6, 8], frutta: [8, 8], fruttaSecca: [5, 8], miele: [1.5, 12], uova: [2, 8], latte: [8, 9], vino: [8, 9], olio: [6, 9], formaggio: [1.2, 16], carne: [5, 9], cesti: [1, 12], vasiImpasto: [1, 12], vasiTornio: [1, 12], otri: [1, 8] };
export const pezziSulBanco = (merce: string, q: number): number => { const [u, max] = PEZZO[merce] ?? [2, 12]; return q <= 0 ? 0 : Math.max(1, Math.min(max, Math.ceil(q / u))); };
const pieno = (K, x, y, z, s, fn) => K.dentro(x, y, z, 0, () => { cesto(K, 0, 0, s); fn(0.26 * s); });
/** la merce su un banco: tanti pezzi quanta ce n'è davvero */
export function merceModello(banco: number, merce: string, q: number, quota: (x: number, z: number) => number = () => 0): Modello {
  const K = new Costruttore(banco * 19 + 5, 0.6), [bx, bz, v] = BANCHI[banco], n = pezziSulBanco(merce, q), tav = (i, passo = 0.42, file = 2) => [0.28 - (i % file) * passo * 0.95, PIANO + 0.07, (Math.floor(i / file) - (Math.ceil(n / file) - 1) / 2) * passo];
  K.dentro(bx, 0, bz, v > 0 ? Q : -Q, () => { for (let i = 0; i < n; i++) {
    const r = K.r;
    if (merce === "farro" || merce === "fave") { const x = 0.95 + Math.floor(i / 5) * 0.45, z = (i % 5 - 2) * 0.46; K.tornio(x > 1.6 ? -0.6 : x, 0, z, [[0.02, 0], [0.19, 0.02], [0.22, 0.25], [0.16, 0.46], [0.19, 0.52], [0.13, 0.5], [0.02, 0.47]], { mat: "vimini", ku: 1, kv: 0.7, segs: 10, amm: 0.12, col: merce === "farro" ? [1, 0.95, 0.8] : [0.72, 0.62, 0.45] }); }
    else if (merce === "legna") { let k = i, f = 0; while (k >= 7 - f) { k -= 7 - f; f++; } K.tronco([0.9, 0.08 + f * 0.13, (k + f / 2 - 3) * 0.17], [1.6, 0.08 + f * 0.13, (k + f / 2 - 3) * 0.17], 0.07, { segs: 6, curva: 0 }); }
    else if (["latte", "vino", "olio", "vasiImpasto", "vasiTornio", "miele", "otri"].includes(merce)) { const [x, y, z] = tav(i, merce === "miele" ? 0.3 : 0.4); K.dentro(x, y, z, 0, () => vaso(K, 0, 0, merce === "miele" ? 0.42 : 0.62, merce === "vasiTornio" ? 1 : merce === "miele" ? 0 : (i % 2) * 2 * +(merce === "vasiImpasto"))); }
    else if (merce === "formaggio") { const [x, y, z] = tav(i % 8, 0.3); K.tornio(x, y + 0.1 * +(i > 7), z, [[0.01, 0], [0.12, 0], [0.13, 0.05], [0.12, 0.1], [0.01, 0.1]], { mat: "tinta", segs: 10, col: [0.88, 0.8, 0.6] }); }
    else if (merce === "cesti") { const [x, y, z] = tav(i, 0.38); K.dentro(x, y, z, 0, () => cesto(K, 0, 0, 0.7 + r() * 0.25)); }
    else if (["ortaggi", "frutta", "fruttaSecca", "uova"].includes(merce)) { const [x, y, z] = tav(i, 0.5); pieno(K, x, y, z, 0.8, (R) => {
      if (merce === "ortaggi") for (let k = 0; k < 7; k++) { const a = k * 2.4, e = 0.4 + 0.15 * k; K.foglia([Math.cos(a) * 0.05, 0.18, Math.sin(a) * 0.05], nor([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]), 0.27, 0.24, (i + k) % 3 ? 0 : 1, { curva: 0.25 }); }
      else for (let k = 0; k < 9; k++) { const a = k * 2.4, d = R * 0.72 * Math.sqrt(k / 9); frutto(K, Math.cos(a) * d, 0.25 + 0.03 * (3 - k / 3), Math.sin(a) * d, merce === "uova" ? 0.042 : merce === "frutta" ? 0.055 : 0.045, merce === "uova" ? [0.93, 0.87, 0.76] : merce === "frutta" ? a_caso(K, [[0.72, 0.2, 0.13], [0.74, 0.62, 0.2], [0.42, 0.26, 0.34]]) : a_caso(K, FICHI), merce === "uova" ? 1.3 : 1); } }); }
    else { const c = { carne: [0.55, 0.22, 0.18], lana: [0.9, 0.86, 0.76], tessuto: [0.82, 0.76, 0.62], tunica: [0.8, 0.72, 0.58], tessutoTinto: i % 2 ? [0.6, 0.22, 0.16] : [0.25, 0.32, 0.45], calzari: [0.45, 0.3, 0.2], sandali: [0.5, 0.34, 0.22], cuoio: [0.5, 0.33, 0.2] }[merce] ?? [0.6, 0.52, 0.42], [x, y, z] = tav(i % 8, 0.4), h = merce === "lana" ? 0.1 : 0.055, Y = y + (i > 7 ? h * 1.7 : 0); K.tubo([[x - 0.14, Y + h * 0.7, z], [x + 0.14, Y + h * 0.7, z]], h, { segs: 6, mat: "tinta", col: tono(0.9 + r() * 0.1, c) }); K.tubo([[x - 0.14, Y + h * 0.7, z + h * 1.7], [x + 0.14, Y + h * 0.7, z + h * 1.7]], h, { segs: 6, mat: "tinta", col: tono(0.85 + r() * 0.1, c) }); }
  } });
  for (const m of Object.values(K.mat)) for (let i = 0; i < m.p.length; i += 3) m.p[i + 1] += quota(m.p[i], m.p[i + 2]);
  return K.mat;
}

// ---------- case per il gioco ----------
const ARGILLE = [[0.94, 0.97, 1], [0.9, 0.91, 0.92], [0.78, 0.8, 0.84], [1, 1, 1], [0.84, 0.8, 0.78]];
// mezze misure del muro: con la gronda la casa resta nella sua impronta (6×4 m, la grande 10×6 m)
const CASE = {
  ovale: { A: 2.7, B: 1.8, muro: 1.82, colmo: 4.15, meta: 0.14, stile: "cappello" },
  tonda: { A: 2.05, B: 1.95, muro: 1.7, colmo: 4.6, meta: 0, stile: "punta", passo: 1.1 },
  angoli: { A: 2.7, B: 1.75, n: 4.2, muro: 1.85, colmo: 4.35, meta: 0.6, stile: "corna" },
  colmo: { A: 2.7, B: 1.8, n: 2.8, muro: 1.82, colmo: 4.25, meta: 0.46, stile: "colmo" },
  abside: { A: 2.75, B: 1.75, n: 4.5, na: 2, muro: 1.85, colmo: 4.2, meta: 0.62, stile: "colmo" },
  capo: { A: 4.45, B: 2.65, n: 2.8, muro: 2.2, colmo: 5.7, meta: 0.46, stile: "corna", passo: 1.05 },
};
/** aspetti possibili per ogni tipo di capanna del nucleo */
export const FORME: Record<string, string[]> = { capanna_ovale: ["ovale", "tonda", "colmo"], capanna_rettangolare: ["angoli", "abside", "colmo"], capanna_grande: ["capo"] };
export const VARIANTI = 3;

export interface Pezzi { p: number[]; n: number[]; u: number[]; c: number[]; i: number[] }
export type Modello = Record<string, Pezzi>;

/** una capanna con la porta verso +Z; gli oggetti stanno contro il muro */
export function casaModello(forma: string, variante: number, dett: number): Modello {
  const C = CASE[forma], K = new Costruttore(variante * 53 + Object.keys(CASE).indexOf(forma) * 17 + 5, dett), r = K.r, a = (l) => l[(r() * l.length) | 0];
  const com = { argilla: ARGILLE[(variante * 2 + (r() * 2 | 0)) % ARGILLE.length], vecchia: variante % 3 === 1, vista: variante % 3 }, capo = forma === "capo", portico = capo || variante !== 2;
  const h = capanna(K, { ...com, ...C, colmo: C.colmo * (0.97 + r() * 0.07), porta: Q, gronda: 1.1, portico });
  if (portico) K.dentro(h.porta[0], 0, h.porta[1], h.rp, () => tettoia(K, 0.05, 0, 0, capo ? 3.6 : 2 + r() * 0.5, capo ? 1.5 : 1.0, C.muro + 0.4, C.muro - 0.02, com));
  if (!K.lontano) for (const s of [-1, 1]) { // attorno alla porta
    const t = h.tDi(s * (capo ? 2.6 : 1.75)), [x, z] = h.ell(t), N = h.norm(t), q = (d, w = 0) => [x + N[0] * d - N[2] * w, z + N[2] * d + N[0] * w], g = (r() * 4) | 0;
    if (g === 0) catasta(K, ...q(0.45), Math.atan2(N[2], N[0]) + Q, 0.7, 4); else if (g === 1) { vaso(K, ...q(0.45), 0.85, 0); vaso(K, ...q(0.6, 0.45 * s), 0.7, 1); } else if (g === 2) panca(K, ...q(0.4), Math.atan2(N[2], N[0]) + Q, 0.95); else { cesto(K, ...q(0.45), 1); vaso(K, ...q(0.45, 0.5 * s), 0.8, 2); }
  }
  return K.mat;
}

/** rettangoli di terra lavorata (centro x,z, larghezza, profondità): lì l'erba non cresce */
export type Aiuola = [number, number, number, number, number];
/**
 * L'orto di una famiglia, w × d metri attorno all'origine. `varco`: dov'è la capanna. Quello che ci cresce segue il prodotto scelto
 * nel gioco (ortaggi, legumi, frutta, miele, galline, frutta secca, vimini) e serve solo a vederlo. `quota(x, z)`: rilievo sotto ogni punto.
 */
export function ortoModello(w: number, d: number, prodotto: string, seme: number, dett: number, varco: [number, number], quota: (x: number, z: number) => number = () => 0): { mat: Modello; aiuole: Aiuola[] } {
  const K = new Costruttore(seme * 31 + 7, dett), r = K.r, S = { aiuole: [] }, a = (l) => l[(r() * l.length) | 0], W = w / 2 - 0.3, D = d / 2 - 0.3;
  const giro = []; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, Q], [-1, -1, 2 * Q], [1, -1, 3 * Q]]) { const R = 2.2; for (let k = 0; k <= 3; k++) { const t = a0 + k / 3 * Q; giro.push([sx * (W - R) + Math.cos(t) * R, sz * (D - R) + Math.sin(t) * R]); } const n = [[-1, 1], [-1, -1], [1, -1], [1, 1]][Math.round(a0 / Q)], p = giro.at(-1), q = [n[0] * (W - (a0 / Q % 2 ? 0 : R)), n[1] * (D - (a0 / Q % 2 ? R : 0))]; for (let k = 1; k < 5; k++) giro.push([p[0] + (q[0] - p[0]) * k / 5, p[1] + (q[1] - p[1]) * k / 5]); }
  // il varco sta a metà del lato verso la casa, mai in un angolo
  const lato = Math.abs(varco[0]) / W > Math.abs(varco[1]) / D, vx = lato ? Math.sign(varco[0]) * W : Math.max(-W + 3.5, Math.min(W - 3.5, varco[0])), vz = lato ? Math.max(-D + 3.5, Math.min(D - 3.5, varco[1])) : Math.sign(varco[1] || 1) * D;
  recinto(K, giro, { chiuso: true, h: 0.98 + r() * 0.2, cancelli: [[vx, vz]], aperto: r() < 0.4 });
  // posti in file: libero quello davanti al varco
  const nx = Math.max(2, Math.round((w - 2) / 6)), nz = Math.max(2, Math.round((d - 2) / 4.4)), px = (w - 2.6) / nx, pz = (d - 2.6) / nz, posti = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = (i - (nx - 1) / 2) * px, z = (j - (nz - 1) / 2) * pz; posti.push({ x, z, v: Math.hypot(x - vx, z - vz) }); }
  posti.sort((p, q) => p.v - q.v); posti.shift(); if (!prodotto) posti.length = 0; // orto non ancora coltivato for (let i = posti.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [posti[i], posti[j]] = [posti[j], posti[i]]; }
  const letto = (p, c, doppio = r() < 0.3) => { const L = px - 1.1 - r() * 0.6, g = (r() - 0.5) * 0.08; if (doppio && pz > 3.6) for (const s of [-1, 1]) aiuola(K, S, p.x, p.z + s * 0.92, L, 1.15, g, c()); else aiuola(K, S, p.x, p.z, L, 1.5 + r() * 0.35, g, c()); };
  const frutto = r() < 0.6 ? 3 : 4, pianta = (p, k = 0) => albero(K, p.x + (r() - 0.5) * 0.8, p.z + (r() - 0.5) * 0.6 + k, 2.8 + r() * 0.9, r() < 0.8 ? frutto : 7 - frutto), n = posti.length;
  const verdure = () => a(["cavolo", "bietola", "cipolla", "cavolo", "cipolla", "erbe"]), legumi = () => a(["fave", "fave", "rampicanti"]);
  const arnie = Math.min(4, n);
  posti.forEach((p, i) => {
    if (prodotto === "uova") { if (i === 0) { pollaio(K, p.x, p.z, r() * TAU); if (!K.lontano) for (let k = 0; k < 11; k++) { const a0 = r() * TAU, dd = 1.5 + r() * 2.2, gx = Math.max(-W + 0.8, Math.min(W - 0.8, p.x + Math.cos(a0) * dd)), gz = Math.max(-D + 0.8, Math.min(D - 0.8, p.z + Math.sin(a0) * dd)); gallina(K, gx, gz, r() * TAU, k ? 0.95 : 1.15); } } else if (i < n - 2) letto(p, verdure, false); else if (i === n - 1) pianta(p); }
    else if (prodotto === "fruttaSecca") { if (i < 3) for (const e of [-0.8, 0.8]) essiccatoio(K, p.x, p.z + e, 0); else if (i < n - 1) pianta(p); else letto(p, verdure, false); }
    else if (prodotto === "cesti") { if (i < n - 2) for (const e of [-0.85, 0.85]) salici(K, S, p.x, p.z + e, px - 1.4, 0); else if (i === n - 2) letto(p, verdure, false); else if (!K.lontano) for (let k = 0; k < 6; k++) cesto(K, p.x + (k % 3 - 1) * 0.6, p.z + (k > 2 ? 0.6 : 0), 0.9 + r() * 0.5); }
    else if (prodotto === "frutta") { if (i < n - 2) pianta(p); else letto(p, verdure, false); }
    else if (prodotto === "legumi") { if (i < n - 2) letto(p, legumi); else if (i === n - 2) letto(p, verdure, false); else pianta(p); }
    else if (prodotto === "miele") { if (i < arnie) for (const s of [-1, 0, 1]) { if (K.lontano) K.tronco([p.x + s * 1.35 - 0.45, 0.55, p.z], [p.x + s * 1.35 + 0.45, 0.55, p.z], 0.24, { mat: "paglia" }); else arnia(K, p.x + s * 1.35, p.z, (r() - 0.5) * 0.3); } else if (i < n - 2) letto(p, () => "erbe"); else pianta(p); }
    else if (i < n - 1) letto(p, verdure); else pianta(p);
  });
  if (!K.lontano) { const e = lato ? [0, 1] : [1, 0], dentro = 1.1, X = vx - (lato ? Math.sign(vx) * dentro : 0), Z = vz - (lato ? 0 : Math.sign(vz) * dentro); cesto(K, X + e[0] * 1.5, Z + e[1] * 1.5, 1.1); vaso(K, X - e[0] * 1.5, Z - e[1] * 1.5, 0.9, 1); }
  for (const m of Object.values(K.mat)) for (let i = 0; i < m.p.length; i += 3) m.p[i + 1] += quota(m.p[i], m.p[i + 2]);
  return { mat: K.mat, aiuole: S.aiuole };
}

/** colore medio (sRGB) delle texture, per i modelli da lontano */
const MEDIA = { paglia: [0.54, 0.45, 0.3], paglia_vecchia: [0.43, 0.39, 0.32], argilla: [0.63, 0.5, 0.35], legno: [0.58, 0.47, 0.36], vimini: [0.53, 0.42, 0.26], graticcio: [0.42, 0.33, 0.23], terra: [0.47, 0.38, 0.28], battuta: [0.6, 0.49, 0.36], pietra: [0.62, 0.58, 0.5], buio: [0.06, 0.045, 0.03], tinta: [1, 1, 1] };
/** tutto in un solo pezzo coi colori nei vertici: una chiamata di disegno, niente texture. Aggiunge in coda a `out`. */
export function fondi(mat: Modello, out: Pezzi = { p: [], n: [], u: [], c: [], i: [] }, x = 0, y = 0, z = 0): Pezzi {
  for (const [nome, m] of Object.entries(mat)) { const c = MEDIA[nome]; if (!c) continue; const b = out.p.length / 3; for (let i = 0; i < m.p.length; i += 3) { out.p.push(m.p[i] + x, m.p[i + 1] + y, m.p[i + 2] + z); out.n.push(m.n[i], m.n[i + 1], m.n[i + 2]); out.c.push(m.c[i] * c[0], m.c[i + 1] * c[1], m.c[i + 2] * c[2]); } for (const i of m.i) out.i.push(i + b); }
  return out;
}
export const triangoli = (m: Modello): number => Object.values(m).reduce((t, q) => t + q.i.length / 3, 0);

/** gli stessi attrezzi per chi modella altro nello stesso stile (src/render/officine_geo.ts) */
export { Costruttore, recinto, tettoia, vaso, cesto, catasta, tavolo, rum, tono, aiuola, albero, panca, pollaio, gallina };
