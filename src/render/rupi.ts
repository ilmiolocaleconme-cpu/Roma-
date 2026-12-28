// @ts-nocheck — geometria numerica a tuple, come poderi_geo.ts.
// Case nella roccia (core/rupe.ts): casa scavata nel tufo e capanna addossata alla parete. Forme della prova approvata dall'utente
// (2026-12-28), adattate al terreno vero: la parete sta fra due file di celle, dietro il terreno è vuoto e lo copre un tetto di prato
// ricavato dal pendio intorno. Solo aspetto: posto, quota, fasi arrivano dal nucleo.
// REGOLA (utente, 2026-12-28): i colori sono quelli della roccia che il gioco mostra lì vicino, con un po' di verde e qualche arbusto.
import * as THREE from "three";
import dati from "../../data/edifici/eta_regia.json";
import { impronta } from "../core/edifici";
import { parete } from "./edifici_geo";
import { cassa } from "./officine_geo";
import { catasta, cesto, Costruttore, fondi, panca, rum, tettoia, tono, vaso } from "./poderi_geo";
import type { PoderiRenderer } from "./poderi";
import { affiora, tintaRoccia } from "./roccia";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";
import { seccoVerde, tintaPrato } from "./vegetazione_colore";

const D = telefono ? 0.5 : 0.8, E = dati.edifici, DAVANTI = [[0, -1], [-1, 0], [0, 1], [1, 0]];
/** oltre: niente modello (c'è l'icona); la stanza si vede solo da vicino */
const MAX = 500, STANZA = telefono ? 45 : 70;
const lerp = (a, b, t) => a + (b - a) * t, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), sf = (a, b, v) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const tr = [0, 0, 0], tp = [1, 1, 1], TUFO_SUOLO = [0.62, 0.55, 0.42], mesc = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
const MEDIA = [0.63, 0.498, 0.349], suTexture = (c) => c.map((v, i) => v / MEDIA[i]);
const caso = (a, b, c = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
/** roccia spaccata: strati inclinati rotti in blocchi, ognuno sporge a modo suo; crepa = 1 nella fessura */
const blocco = (s, y, seme) => {
  const yy = y + 0.05 * s + 0.14 * rum(s * 0.35, y * 0.3, seme), H = 0.62, l = Math.floor(yy / H), w = 0.75 + 0.95 * caso(l, seme), sb = s / w + caso(l, seme, 7) + 0.12 * rum(y * 1.4, l, seme), b = Math.floor(sb), h = caso(l, b, seme), fx = sb - b, fy = yy / H - l, bordo = Math.min(Math.min(fx, 1 - fx) * w, Math.min(fy, 1 - fy) * H);
  return { h, crepa: 1 - sf(0.02, 0.13, bordo), tono: 0.82 + 0.3 * caso(b, l, seme + 3) };
};

/** chi disegna una casa: assi locali x = fuori dalla parete, y = quota meno pavimento, z = lungo la parete; origine al piede della parete */
class Rupe {
  readonly mat = {}; readonly dentro = {}; prato = null;
  constructor(private g: { q: number; ox: number; oz: number; c: number; s: number; U1: number; monte: (u: number, z: number) => number }, private seme: number) {}
  private pietra(u, z, y, fresca = 0) { const { ox, oz, c, s, q } = this.g; tintaRoccia(ox - u * c + z * s, oz + u * s + z * c, y + q, false, tr); return mesc(tr, TUFO_SUOLO, 0.18 + 0.42 * fresca).map((v) => v * 1.1); }
  private verde(u, z) { const { ox, oz, c, s } = this.g, X = ox - u * c + z * s, Z = oz + u * s + z * c; tintaPrato(seccoVerde(X + 1500, 1500 - Z), tp); return [0.4 * tp[0], 0.44 * tp[1], 0.26 * tp[2]]; }
  private prendi(K, dentro = false) { const M = dentro ? this.dentro : this.mat; for (const [n, p] of Object.entries(K.mat)) { const q = (M[n] ??= { p: [], n: [], u: [], c: [], i: [] }), b = q.p.length / 3; for (const k of ["p", "n", "u", "c"]) for (const v of p[k]) q[k].push(v); for (const i of p.i) q.i.push(i + b); } }
  private sasso(K, x, z, r) { const m = K.m("pietra"), n = m.c.length, [X, Y, Z] = K.P([x, 0, z]), c0 = suTexture(this.pietra(-X, Z, Y, K.r() * 0.4)); K.sasso(x, z, r); for (let i = n; i < m.c.length; i += 3) { const t = (m.c[i] + m.c[i + 1] + m.c[i + 2]) / 3 * 1.15; for (let k = 0; k < 3; k++) m.c[i + k] = c0[k] * t; } }

  /** livello: 0 parete nuda, poi una voce per ogni fase finita; 9 = tutto */
  scavata(livello) {
    const sp = 0.35, fin = -1.35, seme = this.seme, porta = { a: sp - 0.55, b: sp + 0.55, giu: () => 0, su: (s) => 1.62 + 0.36 * Math.sqrt(Math.max(0, 1 - ((s - sp) / 0.55) ** 2)) }, fine = { a: fin - 0.42, b: fin + 0.42, giu: () => 0.95, su: (s) => 1.5 + 0.16 * Math.sqrt(Math.max(0, 1 - ((s - fin) / 0.42) ** 2)) };
    const vani = livello >= 1 ? [porta, fine] : [], xf = this.taglio(vani, seme, sp); if (livello >= 1) this.interni(vani, seme, sp, fin, 0.62, xf, porta, livello); return this;
  }
  addossata(livello) {
    this.taglio([], this.seme, 0); if (livello < 1) return this;
    const K = new Costruttore(this.seme, D), w = 3.9, d = 3.2, alto = Math.min(3.0, this.g.monte(0.8, 0) + 0.1), h = 1.88, col = [0.95, 0.9, 0.82], sale = (f) => lerp(alto - 0.1, h - 0.05, f);
    for (const z of [-w / 2, -0.55, 0.55, w / 2]) K.tronco([d + 0.03, -0.25, z], [d + 0.03, h, z], 0.085); K.tronco([d + 0.05, h - 0.08, -w / 2 - 0.1], [d + 0.05, h - 0.08, w / 2 + 0.1], 0.08); for (const z of [-w / 2, w / 2]) K.tronco([-0.3, alto - 0.12, z], [d + 0.1, h - 0.06, z], 0.075);
    if (livello >= 2) {
      parete(K, -0.4, -w / 2, d, -w / 2, sale, { col }); parete(K, -0.4, w / 2, d, w / 2, sale, { col }); parete(K, d, -w / 2, d, -0.55, h, { col, vista: 0.3 }); parete(K, d, 0.55, d, w / 2, h, { col, vista: 0.3 });
      K.griglia("buio", [[[d - 0.6, 0, 0.6], [d - 0.6, h, 0.6]], [[d - 0.6, 0, -0.6], [d - 0.6, h, -0.6]]], (i, j) => [i, j], { n: () => [1, 0, 0] });
    }
    if (livello >= 3) {
      tettoia(K, -0.25, 0, 0, w + 0.35, d + 1.0, alto + 0.06, h - 0.05, {});
      for (let z = -w / 2 - 0.2; z <= w / 2 + 0.2; z += 0.33) K.dentro(0, alto + 0.12, 0, 0, () => this.sasso(K, -0.42 + K.r() * 0.2, z, 0.17 + K.r() * 0.1));
      catasta(K, d + 0.5, -w / 2 + 0.65, Math.PI / 2, 0.8, 4); vaso(K, d + 0.5, w / 2 - 0.5, 0.9, 2); vaso(K, d + 0.85, w / 2 - 0.9, 0.7, 0);
    }
    this.prendi(K); return this;
  }
  private taglio(vani, seme, sp) {
    const K = new Costruttore(seme + 60, D), q = 0, uf = 0, cimaDi = (s) => this.g.monte(0, cl(s, -4, 4)), xf = (y) => 0.1 * (y - q), vicino = (s, y) => { let d = 9; for (const v of vani) d = Math.min(d, Math.hypot(Math.max(v.a - s, 0, s - v.b), Math.max(v.giu(s) - (y - q), 0, y - q - v.su(cl(s, v.a, v.b))))); return d; };
    const pt = (s, y) => { const k = sf(0.05, 0.7, vicino(s, y)); return [uf + xf(y) - k * (0.04 + 0.24 * rum(s * 0.45, y * 0.5, seme) + 0.07 * rum(s * 2.6, y * 2.8, seme) + (() => { const b = blocco(s, y, seme); return 0.42 * b.h * (1 - 0.75 * b.crepa) - 0.12 * b.crepa; })()), s, y]; };
    // colonne: fitte nei vani, doppie sugli spigoli
    const col = []; const ss = []; for (let s = -4.15; s <= 4.15; s += telefono ? 0.27 : 0.2) if (!vani.some((v) => s > v.a - 0.05 && s < v.b + 0.05)) ss.push([s, null]); for (const v of vani) { ss.push([v.a, null], [v.b, null]); for (let i = 0; i <= 8; i++) ss.push([lerp(v.a, v.b, i / 8), v]); }
    ss.sort((x, y) => x[0] - y[0] || (x[1] ? (x[0] === x[1].a ? 1 : -1) : 0) - (y[1] ? (y[0] === y[1].a ? 1 : -1) : 0));
    for (const [s, v] of ss) { const cima = Math.max(q + 0.15, cimaDi(s)); col.push({ s, lo: Math.min(cima, q + (v ? v.giu(s) : 1.3)), hi: Math.min(cima, q + (v ? v.su(s) : 1.3)), cima }); }
    const A = col.map((c) => Array.from({ length: 8 }, (_, j) => pt(c.s, lerp(q - 0.3, c.lo, j / 7)))), nb = telefono ? 13 : 18, B = col.map((c) => Array.from({ length: nb + 1 }, (_, j) => pt(c.s, lerp(c.hi, c.cima, j / nb))));
    // facce piatte: ogni scheggia prende la sua luce; fessure scure
    const lontanoDaiVani = (s, y) => sf(0.05, 0.6, vicino(s, y));
    for (const P of [A, B]) this.schegge(K, P, (s, y) => { const b = blocco(s, y, seme), k = lontanoDaiVani(s, y), l = Math.floor((y + 0.05 * s) / 0.62); const lav = 1 - sf(0.5, 1.5, vicino(s, y)), alta = y - q, colata = sf(0.12, 0.5, rum(s * 1.15, y * 0.13, seme + 2)) * sf(0.6, 2.2, alta) * (1 - lav), umido = sf(0.05, 0.45, rum(s * 0.5, y * 0.55, seme + 6)), ripiano = sf(0.62, 0.95, (y + 0.05 * s) / 0.62 - l);
      let c = this.pietra(uf, s, y, Math.max(lav, 0.3 * b.h)).map((v) => v * 1.4 * [1, 0.9, 1.07][((l % 3) + 3) % 3]); c = c.map((v) => v * (1 - 0.34 * colata));
      c = mesc(c, this.verde(uf, s), (1 - lav) * Math.min(0.85, 0.75 * umido * (0.35 + 0.65 * ripiano) + 0.45 * b.crepa * umido + 0.4 * sf(0.9, 0.1, col[0] ? cimaDi(s) - y : 1)));
      return suTexture(c).map((v) => v * (0.72 + 0.28 * sf(-0.1, 0.8, alta)) * (1 - 0.45 * b.crepa * k) * lerp(1, b.tono, k) * (0.96 + 0.1 * rum(s * 4, y * 5, seme))); });
    // colpi di piccone attorno ai vani: la parete lavorata si distingue da quella naturale
    { const m = K.m("pietra"); for (let i = 0; i < (vani.length ? 130 : 0); i++) { const s = lerp(-2.6, 2.4, K.r()), y = q + 0.25 + K.r() * 2.1, d = vicino(s, y); if (d < 0.08 || d > 0.95) continue; const L = 0.03 + K.r() * 0.045, pende = 0.7 + K.r() * 1.1, x = -pt(s, y)[0] + 0.018, c = suTexture(this.pietra(uf, s, y, 1)).map((v) => v * (i % 3 ? 0.8 : 1.12)), id = [[-L, -L * pende], [-L + 0.022, -L * pende - 0.01], [L, L * pende], [L - 0.022, L * pende + 0.01]].map(([a, b]) => K.v(m, [x, y + b, s + a], [1, 0, 0], (s + a) / 2, (y + b) / 2, c)); m.i.push(id[0], id[2], id[1], id[0], id[3], id[2], id[0], id[1], id[2], id[0], id[2], id[3]); } }
    for (const v of vani) for (const [y0, y1] of [[v.su((v.a + v.b) / 2) + 0.12, 9], [0, v.giu() - 0.08]]) { const F2 = [v.a - 0.35, v.b + 0.35].map((s) => [y0, Math.min(y1, cimaDi(s) - q - 0.1)].map((y) => [-(uf + xf(q + y)) - 0.34, q + y, s])); if (F2[0][1][1] - F2[0][0][1] > 0.1) K.griglia("pietra", F2, (i, j) => [i, j], { centro: [-uf - 9, q + 1, v.a], col: suTexture(this.pietra(uf, v.a, q)).map((v) => v * 0.35) }); } // fondo dietro le fessure
    // erba nelle fessure e sul ciglio, pietrame caduto al piede
    const ciuffo = (x, y, s, h) => { for (let i = 0; i < 3; i++) { const a = K.r() * 6.283; K.foglia([x, y, s], [0.45 + 0.35 * Math.cos(a), 0.8, 0.5 * Math.sin(a)], h, h * 1.05, 7, { col: tono(0.85 + K.r() * 0.25, [0.95, 1, 0.72]), curva: 0.25 }); } };
    for (let s = -3.9; s < 3.9; s += 0.42) { const c = col.reduce((a, b) => Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a); if (c.cima - q < 0.6) continue;
      if (K.r() < 0.75) { const [u, , y] = pt(c.s, c.cima); ciuffo(-u - 0.05, y - 0.02, s, 0.3 + K.r() * 0.25); }
      for (let t = 0; t < 3; t++) { const y = q + 0.5 + K.r() * (c.cima - q - 0.7), b = blocco(s, y, seme); if (b.crepa > 0.45 && vicino(s, y) > 0.5 && K.r() < 0.55) { const [u] = pt(s, y); ciuffo(-u - 0.03, y - 0.04, s, 0.2 + K.r() * 0.2); } }
      if (K.r() < 0.2 && c.cima - q > 1.2) { const [u, , y] = pt(c.s, c.cima); this.arbusto(K, -u - 0.25, y - 0.05, s, 0.55 + K.r() * 0.5, 0.35); }
      if (K.r() < 0.13 && vicino(s, q + 2.4) > 0.8 && c.cima - q > 2.6) { const y = q + 2.2 + K.r() * (c.cima - q - 2.7), [u] = pt(s, y); this.arbusto(K, -u - 0.05, y, s, 0.4 + K.r() * 0.3, 0.9); }
      if (K.r() < 0.12 && vicino(s, q + 0.3) > 1.6) this.arbusto(K, -uf + 0.35, q - 0.02, s, 0.45 + K.r() * 0.35, 0.3);
      if (vicino(s, q + 0.3) > 1 && K.r() < 0.55) K.dentro(0, q - 0.02, 0, 0, () => this.sasso(K, -uf + 0.32 + K.r() * 0.5, s, 0.1 + K.r() * K.r() * 0.3)); }
    // cima: il prato del pendio, dal ciglio fin dove il terreno torna quello naturale
    const { U1, monte } = this.g, nu = Math.ceil(U1 / 0.7); this.prato = col.map((c, i) => Array.from({ length: nu + 1 }, (_, j) => { const u0 = B[i][nb][0], u = lerp(u0, U1 + 0.35, j / nu), orlo = Math.abs(c.s) > 3.95 || j === nu; return [u, c.s, j ? monte(Math.max(0, u), cl(c.s, -4, 4)) + (orlo ? -0.06 : 0.05 + 0.04 * rum(c.s, u, 2)) : c.cima]; }));
    this.prendi(K); return xf;
  }
  private arbusto(K, x, y, s, h, fuori) {
    for (let i = 0; i < 3; i++) K.tronco([x, y - 0.08, s], [x + (fuori * 0.6 + (K.r() - 0.5) * 0.5) * h, y + h * (0.5 + K.r() * 0.3), s + (K.r() - 0.5) * h * 0.9], 0.016, { segs: 3, tappo: false });
    const cella = K.r() < 0.5 ? 3 : 4, n = telefono ? 11 : 18, g = h * 0.62; for (let i = 0; i < n; i++) { const a = i * 2.4, e = Math.sqrt((i + 0.5) / n), c = [x + (fuori * 0.55 + 0.5 * e * Math.cos(a)) * h, y + h * (0.28 + 0.62 * (1 - e * 0.75) * (0.7 + 0.3 * K.r())), s + 0.6 * e * Math.sin(a) * h], d = [K.r() - 0.5, 0.4 + K.r() * 0.5, K.r() - 0.5], l = Math.hypot(...d); K.foglia([c[0] - d[0] / l * g / 2, c[1] - d[1] / l * g / 2, c[2] - d[2] / l * g / 2], d.map((v) => v / l), g, g, cella, { n: [0.45 * Math.cos(a), 0.85, 0.45 * Math.sin(a)], su: [K.r() - 0.5, K.r() - 0.5, K.r() + 0.2], col: tono(0.95 + 0.25 * (1 - e) + K.r() * 0.1) }); }
  }
  private schegge(K, P, tinta) {
    const m = K.m("pietra"); for (let i = 0; i + 1 < P.length; i++) for (let j = 0; j + 1 < P[0].length; j++) { const q = [P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1]].map(([u, s, y]) => [-u, y, s]); for (const T of (i + j) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) {
      const [a, b, c] = T.map((k) => q[k]), e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n); if (l < 1e-5) continue; const g = n[0] < 0 ? -1 : 1; n = n.map((v) => v * g / l);
      const id = [a, b, c].map((v) => K.v(m, v, n, v[2] / 2.1, v[1] / 2.1, tinta(v[2], v[1]))); m.i.push(id[0], id[g > 0 ? 1 : 2], id[g > 0 ? 2 : 1]); } }
  }
  private stanza(sp, fin, V, seme) {
    const K = new Costruttore(seme + 90, D), q = 0, x1 = -V - 0.02, x0 = x1 - 2.35, s0 = fin - 0.65, s1 = sp + 0.95, H = 2.15, fx = x1 - 1.35, fs = sp - 0.95, luce = (x, y, s) => { const f = Math.exp(-(((x - fx) ** 2 + (s - fs) ** 2) * 0.55 + (y - 0.3) ** 2 * 0.5)), p = Math.exp(-((x1 - x) * 0.9 + Math.max(0, Math.abs(s - sp) - 0.4) * 1.3 + y * 0.5)); return [0.62 + 0.6 * f + 0.3 * p, 0.54 + 0.38 * f + 0.34 * p, 0.45 + 0.15 * f + 0.38 * p]; };
    const muro = (a, b, na, nb, mat, f, verso) => { const P = Array.from({ length: na + 1 }, (_, i) => Array.from({ length: nb + 1 }, (_, j) => { const p = [0, 1, 2].map((k) => a[k] + (b[0][k]) * i / na + (b[1][k]) * j / nb); const e = 0.07 * rum(p[0] * 1.3 + p[1], p[1] * 1.7, p[2] * 1.3); return [p[0] + verso[0] * e, q + p[1] + verso[1] * e, p[2] + verso[2] * e]; }));
      K.griglia(mat, P, (i, j) => [(P[i][j][0] + P[i][j][2]) / 2, (P[i][j][1] + (verso[1] ? P[i][j][2] : 0)) / 2], { centro: (i, j) => P[i][j].map((v, k) => v - verso[k]), col: (i, j) => { const p = P[i][j], l = luce(p[0], p[1] - q, p[2]); return l.map((v, k) => cl(v * f[k])); } }); };
    const L = x1 - x0, W = s1 - s0, R = [1, 1, 1.05];
    muro([x0, 0, s0], [[0, 0, W], [0, H, 0]], 9, 6, "pietra", R, [1, 0, 0]); muro([x0, 0, s0], [[L, 0, 0], [0, H, 0]], 7, 6, "pietra", R, [0, 0, 1]); muro([x0, 0, s1], [[L, 0, 0], [0, H, 0]], 7, 6, "pietra", R, [0, 0, -1]); muro([x0, H, s0], [[L, 0, 0], [0, 0, W]], 7, 9, "pietra", R.map((v) => v * 0.7), [0, -1, 0]); muro([x0, 0.02, s0], [[L, 0, 0], [0, 0, W]], 7, 9, "battuta", [1, 0.92, 0.8], [0, 1, 0]);
    const roba = {}; for (const [n, m] of Object.entries(K.mat)) roba[n] = m.c.length;
    K.dentro(0, q, 0, 0, () => {
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; this.sasso(K, fx + Math.cos(a) * 0.36, fs + Math.sin(a) * 0.36, 0.11 + K.r() * 0.04); }
      vaso(K, fx - 0.05, fs + 0.55, 0.55, 2); vaso(K, x0 + 0.4, s1 - 0.45, 1.05, 2); vaso(K, x0 + 0.45, s1 - 1.0, 0.8, 0); cesto(K, x0 + 0.5, s1 - 1.55, 1);
      // letto: paglia su un telaio basso, con una pelle; mensola con ciotole; sgabello
      cassa(K, x0 + 0.62, 0.04, s0 + 0.95, 1.0, 0.22, 1.7, [0.34, 0.24, 0.15]); cassa(K, x0 + 0.62, 0.24, s0 + 0.95, 0.9, 0.14, 1.6, [1, 0.95, 0.8], 0, "paglia"); cassa(K, x0 + 0.64, 0.36, s0 + 1.25, 0.94, 0.05, 0.95, [0.5, 0.3, 0.2], 0.05);
      cassa(K, x0 + 0.16, 1.25, sp - 1.0, 0.26, 0.05, 1.5, [0.42, 0.3, 0.19]); for (const z of [-1.5, -1.1, -0.65]) K.dentro(0, 1.3, 0, 0, () => vaso(K, x0 + 0.17, sp + z, 0.32, 0)); panca(K, fx + 0.1, fs - 0.75, 0.1, 0.6);
    });
    for (const [n, m] of Object.entries(K.mat)) for (let i = roba[n] ?? 0; i < m.c.length; i += 3) { const l = luce(m.p[i], m.p[i + 1] - q, m.p[i + 2]); for (let k = 0; k < 3; k++) m.c[i + k] *= Math.min(1, l[k] * 1.25); }
    // brace, sempre viva
    K.dentro(fx, q + 0.05, fs, 0, () => { for (let i = 0; i < 5; i++) { const a = i * 1.26; K.tronco([Math.cos(a) * 0.26, 0.02, Math.sin(a) * 0.26], [-Math.cos(a) * 0.05, 0.14, -Math.sin(a) * 0.05], 0.045, { segs: 5, mat: "tinta", col: i % 2 ? [1, 0.42, 0.1] : [0.9, 0.24, 0.06] }); } });
    this.prendi(K, true);
  }
  private interni(vani, seme, sp, fin, V, xf, porta, livello) {
    const K = new Costruttore(seme, D), q = 0, uf = 0;
    // vani: stipiti profondi e buio in fondo
    this.stanza(sp, fin, V, seme);
    for (const v of vani) { const G = [], c = (v.a + v.b) / 2; G.push([v.a, v.giu()]); for (let i = 0; i <= 8; i++) { const s = lerp(v.a, v.b, i / 8); G.push([s, v.su(s)]); } G.push([v.b, v.giu()]); if (v !== porta) G.push([v.a, v.giu()]);
      const my = (v.giu() + v.su(c)) / 2, P = G.map(([s, y]) => [0, 0.5, 1].map((t) => [-(uf + xf(q + y)) - t * V + 0.02, q + y, s])); K.griglia("pietra", P, (i, j) => [i * 0.12, j * 0.18], { centro: (i, j) => [P[i][j][0], 2 * P[i][j][1] - (q + my), 2 * P[i][j][2] - c], col: (i, j) => suTexture(this.pietra(uf, c, q + 1, 1)).map((v) => v * [0.8, 0.62, 0.48][j]) });
      if (c > sp + 1.2) K.griglia("buio", [v.b + 0.05, v.a - 0.05].map((s) => [v.giu() - 0.05, v.su(c) + 0.05].map((y) => [-uf - V, q + y, s])), (i, j) => [i, j], { n: () => [1, 0, 0] }); }
    K.dentro(-uf, q, 0, 0, () => {
      if (livello < 2) return;
      // porta di assi socchiusa, telaio
      for (const e of [-1, 1]) K.tronco([-0.12, -0.1, sp + e * 0.5], [-0.14, 1.66, sp + e * 0.5], 0.065, { segs: 6 }); K.tronco([-0.12, 1.66, sp - 0.58], [-0.12, 1.66, sp + 0.58], 0.075, { segs: 6 });
      K.dentro(-0.02, 0.04, sp - 0.52, 1.37, () => { for (let i = 0; i < 5; i++) cassa(K, 0, 0, -0.1 - i * 0.18, 0.05, 1.56 + (i % 2) * 0.02, 0.17, tono(0.85 + K.r() * 0.3, [0.42, 0.3, 0.19])); for (const y of [0.35, 1.2]) cassa(K, 0.045, y, -0.46, 0.04, 0.1, 0.88, [0.33, 0.23, 0.15]); });
      // finestra: sbarre e sportello di assi aperto di lato
      for (const v of vani.slice(1)) { const c = (v.a + v.b) / 2, m = (v.b - v.a) / 2, y0 = v.giu(), y1 = v.su(c); for (const e of [-0.45, 0, 0.45]) K.tronco([-0.18, y0 - 0.05, c + e * m], [-0.18, y1 + 0.03, c + e * m], 0.024, { segs: 5, curva: 0 }); K.tronco([-0.02, y0 - 0.02, c - m - 0.1], [-0.02, y0 - 0.02, c + m + 0.1], 0.05, { segs: 6 }); K.dentro(0.06, y0, c - m - 0.02, 0.35, () => { for (let i = 0; i < 3; i++) cassa(K, 0, 0, -0.1 - i * 0.19, 0.04, y1 - y0, 0.18, tono(0.9 + K.r() * 0.25, [0.42, 0.3, 0.19])); }); }
      // tettoia sull'ingresso, sedile scavato, focolare, roba di casa
      if (livello < 3) return;
      tettoia(K, -0.25, sp, 0, 2.4, 2.4, 2.75, 2.12, { vecchia: seme % 2 === 0 });
      cassa(K, 0.38, -0.1, fin - 0.1, 0.5, 0.52, 1.1, suTexture(this.pietra(uf, fin, q, 0.9)), 0, "pietra");
      vaso(K, 0.6, sp + 1.35, 1.0, 2); vaso(K, 1.05, sp + 1.2, 0.75, 1); cesto(K, 1.2, fin - 0.3, 1); catasta(K, 3.4, 1.55, 0, 0.8, 4);
      const fx = 3.3, fz = fin + 0.1; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; this.sasso(K, fx + Math.cos(a) * 0.5, fz + Math.sin(a) * 0.5, 0.16 + K.r() * 0.05); } for (let i = 0; i < 4; i++) { const a = i * 1.6; K.tronco([fx - Math.cos(a) * 0.35, 0.05, fz - Math.sin(a) * 0.35], [fx + Math.cos(a) * 0.1, 0.24, fz + Math.sin(a) * 0.1], 0.05, { segs: 5, col: [0.35, 0.3, 0.27] }); } panca(K, 2.3, fz + 0.1, Math.PI / 2, 1.1);
    });
    this.prendi(K);
  }
}

/** livello del disegno dalle fasi finite; null = si sta ancora tagliando la parete */
function livello(e): number | null { if (!e.cant) return 9; const k = e.cant.fase - (e.cant.nFasi - E[e.tipo].fasi.length); return k < 0 ? null : k; }

export class RupiRenderer {
  readonly group = new THREE.Group(); triangoli = 0;
  private lista = []; private fatte = new Map<number, { g: THREE.Group; dentro: THREE.Group; chiave: string; x: number; z: number; tri: number }>();
  constructor(private terrain: TerrainRenderer, private poderi: PoderiRenderer) { this.group.name = "rupi"; }
  prende(e): boolean { return !!E[e.tipo]?.rupe && !e.cant; }
  /** modello d'anteprima (su un pendio qualunque) e icona del pannello */
  registra(ed) {
    for (const tipo of Object.keys(E)) { const R = E[tipo].rupe; if (!R) continue;
      const r = new Rupe({ q: 60, ox: 0, oz: 0, c: 1, s: 0, U1: R.dietro * 2 + 1, monte: (u) => (R.forma === "scavata" ? 3.4 : 2.5) + u * 0.4 }, 11), M = (R.forma === "scavata" ? r.scavata(9) : r.addossata(9)).mat, g = this.poderi.geometria(fondi(M));
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2)); g.translate(0, 0, -(E[tipo].impronta[1] - 2 * R.dietro)); ed.aggiungi(tipo, [{ geometry: g, material: this.poderi.materiale("tinta") }], icona(R.forma)); }
  }
  imposta(lista) { this.lista = lista.filter((e) => E[e.tipo]?.rupe && e.sostegno); const vivi = new Set(this.lista.map((e) => e.id)); for (const id of [...this.fatte.keys()]) if (!vivi.has(id)) this.butta(id); }
  private butta(id) { const v = this.fatte.get(id); if (!v) return; this.group.remove(v.g); v.g.traverse((m) => m.geometry?.dispose()); this.fatte.delete(id); }
  /** una casa alla volta, per non fermare il gioco */
  update(cam: THREE.Camera) {
    let fatta = false; this.triangoli = 0;
    for (const e of this.lista) {
      const T = this.terrain, d = E[e.tipo], p = impronta(d, e.x, e.y, e.rot & 3), [cx, cz] = T.toScene(p.x0 + (p.w - 1) / 2, p.y0 + (p.h - 1) / 2), dist = Math.hypot(cx - cam.position.x, cz - cam.position.z, e.sostegno.quota / 100 - cam.position.y), l = livello(e), v = this.fatte.get(e.id);
      if (l === null || dist > MAX) { if (l === null) this.butta(e.id); else if (v) v.g.visible = false; continue; }
      const f = DAVANTI[e.rot & 3], avanti = d.impronta[1] - 2 * d.rupe.dietro, fx = f[0], fz = -f[1], q = e.sostegno.quota / 100; // piede della parete: indietro dal centro
      const ox = cx - fx * avanti, oz = cz - fz * avanti, U1 = d.rupe.dietro * 2 + 1, c = fx, s = -fz, alt = (u, z) => T.heightAt(ox - u * c + z * s, oz + u * s + z * c) - q;
      const chiave = `${l}|${q}|${[0, U1 / 2, U1].map((u) => [alt(u, -4), alt(u, 4)].map((h) => h.toFixed(1)))}|${[-2, 0, 2].map((z) => alt(U1, z).toFixed(1))}`;
      if (v && v.chiave !== chiave && !fatta) this.butta(e.id);
      if (!this.fatte.has(e.id)) {
        if (fatta) continue; fatta = true;
        const monte = (u, z) => { const k = (z + 4) / 8, b = cl(u / U1); return lerp(alt(u, -4), alt(u, 4), k) + (alt(U1, z) - lerp(alt(U1, -4), alt(U1, 4), k)) * b; };
        const r = new Rupe({ q, ox, oz, c, s, U1, monte }, (e.id * 7 + 5) % 97); if (d.rupe.forma === "scavata") r.scavata(l); else r.addossata(l);
        const g = new THREE.Group(), dentro = new THREE.Group(); let tri = this.monta(g, r.mat); tri += this.monta(dentro, r.dentro); g.add(dentro);
        g.position.set(ox, q, oz); g.rotation.y = Math.atan2(-fz, fx); g.add(this.prato(r.prato, ox, oz, c, s, q)); g.updateMatrixWorld(true); this.group.add(g); this.fatte.set(e.id, { g, dentro, chiave, x: cx, z: cz, tri });
      }
      const n = this.fatte.get(e.id); n.g.visible = true; n.dentro.visible = dist < STANZA; this.triangoli += n.tri;
    }
  }
  private monta(g, mat): number {
    let t = 0; for (const [n, p] of Object.entries(mat)) { if (!p.i.length) continue; const geo = this.poderi.geometria(p); if (n === "pietra") geo.setAttribute("color", new THREE.Float32BufferAttribute(p.c.map((v) => Math.pow(cl(v, 0, 2), 2.2)), 3)); // oltre 1: toglie il rosso della texture
      const m = new THREE.Mesh(geo, this.poderi.materiale(n)); m.castShadow = m.receiveShadow = true; g.add(m); t += p.i.length / 3; } return t;
  }
  /** il prato sopra la casa, col materiale del terreno: stesso colore del pendio lì attorno */
  private prato(P, ox, oz, c, s, q) {
    const a = P.length, b = P[0].length, pos = [], col = [], uv = [], pr = [], ix = [];
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
      const [u, z, y] = P[i][j], X = ox - u * c + z * s, Z = oz + u * s + z * c, w = y + q, A = P[Math.min(a - 1, i + 1)][j], B = P[Math.max(0, i - 1)][j], F = P[i][Math.min(b - 1, j + 1)], G = P[i][Math.max(0, j - 1)], pn = Math.hypot((A[2] - B[2]) / Math.max(0.2, A[1] - B[1]), (F[2] - G[2]) / Math.max(0.2, F[0] - G[0]));
      pos.push(-u, y, z); uv.push(X / 9, Z / 9); tintaPrato(seccoVerde(X + 1500, 1500 - Z), tp); let k = [0.515 * tp[0], 0.522 * tp[1], 0.322 * tp[2]], p = 1; const t = cl((w - 10) / 60) * 0.12; k = [k[0] + t, k[1] + t, k[2] + t * 0.7];
      tintaRoccia(X, Z, w, false, tr); const ro = Math.max(cl(affiora(Math.min(pn, 1.2), X, Z, w, false)), 1 - sf(0.1, 1.1, u + 0.5 * rum(z, u, 7))); k = mesc(k, mesc(tr, TUFO_SUOLO, 0.4), ro); p = lerp(p, -1, ro); pr.push(p); for (const v of k) col.push(Math.pow(cl(v), 2.2));
    }
    for (let i = 0; i + 1 < a; i++) for (let j = 0; j + 1 < b; j++) { const A = i * b + j; ix.push(A, A + b + 1, A + b, A, A + 1, A + b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("aPrato", new THREE.Float32BufferAttribute(pr, 1)); g.setAttribute("aBosco", new THREE.Float32BufferAttribute(new Float32Array(pr.length), 1)); g.setIndex(ix); g.computeVertexNormals();
    const n = g.getAttribute("normal").array; let v = 0; for (let i = 1; i < n.length; i += 3) v += n[i]; if (v < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.setIndex(ix); g.computeVertexNormals(); }
    const m = new THREE.Mesh(g, this.terrain.materiale); m.receiveShadow = true; return m;
  }
}

/** icona disegnata: la parete con la porta, oppure la capanna contro la roccia */
function icona(forma: string): string {
  const roccia = '<path d="M4 58V20l9-8 14-4 17 5 16 9v36z" fill="#b3a27c" stroke="#5a4a34" stroke-width="2"/><path d="M4 20l9-8 14-4 17 5 16 9-6 2-14-5-13-2-13 4z" fill="#75844c"/>';
  const casa = forma === "scavata" ? '<path d="M27 58V37q0-8 8-8t8 8v21z" fill="#2a1d12"/><rect x="12" y="35" width="9" height="9" rx="3" fill="#2a1d12"/><path d="M21 29l27-4 3 6-32 3z" fill="#c9a24e" stroke="#5a4a34" stroke-width="1.5"/>' : '<path d="M13 58V39h38v19z" fill="#a98a62" stroke="#5a4a34" stroke-width="2"/><path d="M27 58V44h10v14z" fill="#2a1d12"/><path d="M15 26h34l8 15H7z" fill="#c9a24e" stroke="#5a4a34" stroke-width="2"/>';
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${roccia}${casa}</svg>`);
}
