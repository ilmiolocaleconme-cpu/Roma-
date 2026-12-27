// @ts-nocheck — geometria numerica a tuple, come poderi_geo.ts: i tipi pubblici sono sulle funzioni esportate.
// Cave, botteghe e deposito fatti dal codice, un passo di lavoro alla volta. Geometria pura: riceve quanto è pieno ogni passo
// (0..1, calcolato dal nucleo) e disegna quello. Metri, Y in alto, davanti = +Z. Forme [Ipotesi] salvo dove i dati dicono altro.
import { catasta, cesto, Costruttore, tavolo, tettoia, tono, rum, vaso, type Modello } from "./poderi_geo";

const TAU = Math.PI * 2, Q = Math.PI / 2;
const TUFO = [0.66, 0.55, 0.4], TUFO2 = [0.56, 0.45, 0.33], CRETA = [0.52, 0.42, 0.33], COTTO = [0.72, 0.43, 0.28], CRUDO = [0.62, 0.53, 0.43], FERRO = [0.3, 0.31, 0.34], BRONZO = [0.66, 0.46, 0.2];
const LANA = [0.86, 0.82, 0.72], ROSSO = [0.62, 0.2, 0.14], BLU = [0.2, 0.3, 0.46], CUOIO = [0.45, 0.28, 0.16], NERO = [0.12, 0.11, 0.1], PELLE = [0.66, 0.5, 0.38], TERRA = [0.4, 0.31, 0.22], UVA = [0.28, 0.12, 0.24], CACIO = [0.92, 0.85, 0.64];
const var_ = (K, c, k = 0.12) => tono(1 - k + K.r() * 2 * k, c);

/** parallelepipedo (senza la faccia sotto), angolo in basso al centro */
export function cassa(K, x, y, z, w, h, d, c, rot = 0, mat = "tinta") {
  const m = K.m(mat), a = w / 2, b = d / 2;
  K.dentro(x, y, z, rot, () => {
    const f = (P, n, k) => { const i = P.map((p, j) => K.v(m, p, n, j === 1 || j === 2 ? w : 0, j > 1 ? h : 0, tono(k, c))); m.i.push(i[0], i[1], i[2], i[0], i[2], i[3]); };
    f([[-a, h, b], [a, h, b], [a, h, -b], [-a, h, -b]], [0, 1, 0], 1); f([[-a, 0, b], [a, 0, b], [a, h, b], [-a, h, b]], [0, 0, 1], 0.86); f([[a, 0, -b], [-a, 0, -b], [-a, h, -b], [a, h, -b]], [0, 0, -1], 0.7);
    f([[a, 0, b], [a, 0, -b], [a, h, -b], [a, h, b]], [1, 0, 0], 0.8); f([[-a, 0, -b], [-a, 0, b], [-a, h, b], [-a, h, -b]], [-1, 0, 0], 0.76);
  });
}
/** solido di rotazione a tinta unita */
export const giro = (K, x, y, z, P, c, segs = 12, amm = 0.02) => K.tornio(x, y, z, P, { mat: "tinta", col: c, segs, amm });
export const mucchio = (K, x, z, r, h, c, y = 0) => giro(K, x, y - 0.05, z, [[r, 0], [r * 0.82, h * 0.42], [r * 0.45, h * 0.84], [0.02, h]], c, 11, 0.16);
/** pelle o stoffa: rettangolo a due facce */
export function telo(K, a, b, h, c, onda = 0.06) {
  const n = K.d > 0.6 ? 6 : 3, P = Array.from({ length: n + 1 }, (_, i) => { const f = i / n, x = a[0] + (b[0] - a[0]) * f, z = a[2] + (b[2] - a[2]) * f, y = a[1] + (b[1] - a[1]) * f - 0.12 * Math.sin(Math.PI * f), o = onda * Math.sin(i * 2.1); return [[x, y, z], [x + o * 0.4, y - h * 0.5, z + o], [x, y - h, z + o * 0.6]]; });
  for (const s of [1, -1]) K.griglia("tinta", P, () => [0, 0], { centro: [(a[0] + b[0]) / 2, a[1] - h / 2, (a[2] + b[2]) / 2 - s * 5], col: (i, j) => tono(0.86 + 0.14 * ((i + j) % 2), c) });
}
/** terra calpestata adagiata sul terreno */
function piazzale(K, w, d, x0, z0, c = [0.86, 0.8, 0.72], scosceso = false) {
  const nx = Math.max(3, Math.round(w / 1.0)), nz = Math.max(3, Math.round(d / 1.0)), P = Array.from({ length: nx + 1 }, (_, i) => Array.from({ length: nz + 1 }, (_, j) => {
    const a = (i / nx - 0.5) * 2, b = (j / nz - 0.5) * 2, k = 1 - 0.13 * (a * a * b * b) + 0.03 * rum(i * 0.6, j * 0.6, K.seme), x = x0 + a * k * w / 2, z = z0 + b * k * d / 2, orlo = Math.max(Math.abs(a), Math.abs(b)) > 0.98;
    const y = scosceso ? Math.max(...[-0.8, 0, 0.8].flatMap((u) => [-0.8, 0, 0.8].map((v) => K.terra(x + u, z + v)))) : K.terra(x, z); // sul gradino dello scavo la terra battuta copre lo spigolo
    return [x, y + (orlo ? 0.1 : 0.15), z]; }));
  K.griglia("battuta", P, (i, j) => [i / nx * w / 3, j / nz * d / 3], { centro: [x0, -99, z0], n: () => [0, 1, 0], col: (i, j) => tono(0.82 + 0.16 * rum(i * 0.7, 3, j * 0.7), c) });
}
/** quante cose su n, con almeno una se c'è qualcosa */
const quante = (q, n) => (q <= 0.005 ? 0 : Math.max(1, Math.round(q * n)));
const fila = (n, per, fn) => { for (let i = 0; i < n; i++) fn(i % per, Math.floor(i / per), i); };
export const orcio = (K, x, z, s, c = COTTO, y = 0) => giro(K, x, y, z, [[0.09, 0], [0.24, 0.2], [0.29, 0.42], [0.22, 0.62], [0.13, 0.7], [0.17, 0.78], [0.12, 0.77]].map(([a, b]) => [a * s, b * s]), var_(K, c, 0.08), 10);
const dolio = (K, x, z, pieno) => { giro(K, x, -0.1, z, [[0.5, 0], [0.62, 0.35], [0.5, 0.7], [0.38, 0.78], [0.42, 0.86], [0.34, 0.86], [0.32, 0.74]], var_(K, COTTO), 12); if (pieno) giro(K, x, 0.62, z, [[0.36, 0], [0.02, 0.02]], UVA, 10); };
const fuocoBase = (K, x, z) => { for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; K.dentro(x, 0, z, 0, () => K.sasso(Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0.17)); } for (let i = 0; i < 4; i++) { const a = i * 1.6; K.tronco([x - Math.cos(a) * 0.4, 0.06, z - Math.sin(a) * 0.4], [x + Math.cos(a) * 0.1, 0.26, z + Math.sin(a) * 0.1], 0.05, { segs: 5, col: [0.4, 0.33, 0.28] }); } };
const paiolo = (K, x, z, liquido) => { for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; K.tronco([x + Math.cos(a) * 0.75, -0.1, z + Math.sin(a) * 0.75], [x, 1.75, z], 0.035, { segs: 5 }); } K.tubo([[x, 1.7, z], [x, 0.95, z]], 0.012, { segs: 3, tappo: false }); giro(K, x, 0.42, z, [[0.12, 0], [0.38, 0.14], [0.44, 0.36], [0.4, 0.5], [0.36, 0.48]], [0.34, 0.24, 0.2], 12); giro(K, x, 0.82, z, [[0.38, 0], [0.02, 0.02]], liquido, 10); };
/** tettoia a una falda sul fondo, alta verso chi guarda: il lavoro davanti resta allo scoperto */
const tettoiaLibera = (K, w, d, alto = 2.75, basso = 2.5, z = 0) => tettoia(K, 0, z + d / 2, -Q, w, d, alto, basso, { libera: true, vecchia: K.seme % 2 === 1 });
const ruota = (K, x, y, z, r, rot, coricata = false) => { // ruota piena di tre assi, con le traverse
  const S = 14, m = K.m("tinta"), c = [0.52, 0.38, 0.24]; K.dentro(x, y, z, rot, () => {
    const P = (a, q, l) => (coricata ? [Math.cos(a) * q, l, Math.sin(a) * q] : [Math.cos(a) * q, Math.sin(a) * q + r, l]), N = (l) => (coricata ? [0, l, 0] : [0, 0, l]);
    for (const s of [-1, 1]) { const o = K.v(m, P(0, 0, s * 0.05), N(s), 0, 0, c), id = Array.from({ length: S }, (_, i) => K.v(m, P(i / S * TAU, r, s * 0.05), N(s), 0, 0, tono(0.8 + 0.2 * (Math.floor((Math.cos(i / S * TAU) + 1) * 1.49) % 2), c))); for (let i = 0; i < S; i++) { const a = id[i], b = id[(i + 1) % S]; if ((s > 0) !== coricata) m.i.push(o, a, b); else m.i.push(o, b, a); } }
    const id = Array.from({ length: S + 1 }, (_, i) => [-1, 1].map((s) => { const a = i / S * TAU, n = P(a, 1, 0), o = P(0, 0, 0); return K.v(m, P(a, r, s * 0.05), [n[0] - o[0], n[1] - o[1], n[2] - o[2]], 0, 0, tono(0.7, c)); })); for (let i = 0; i < S; i++) { const [a, b] = id[i], [d, e] = id[i + 1]; if (coricata) m.i.push(a, b, e, a, e, d); else m.i.push(a, d, e, a, e, b); }
    if (!coricata) { cassa(K, 0, r - 0.05, 0.07, r * 1.5, 0.1, 0.05, tono(0.7, c)); giro(K, 0, r, 0, [[0.02, -0.02], [0.08, 0], [0.02, 0.02]], c, 6); }
  });
};
const scudo = (K, x, y, z, rot, c) => K.dentro(x, y, z, rot, () => { const m = K.m("tinta"), S = 14; for (const s of [1, -1]) { const o = K.v(m, [0, 0.44, 0.1 * s + (s > 0 ? 0.04 : 0)], [0, 0, s], 0, 0, s > 0 ? BRONZO : CUOIO), g = [0.14, 0.34, 0.44].map((r, k) => Array.from({ length: S }, (_, i) => K.v(m, [Math.cos(i / S * TAU) * r, 0.44 + Math.sin(i / S * TAU) * r, (0.1 - r * r * 0.45) * 1], [Math.cos(i / S * TAU) * 0.3, Math.sin(i / S * TAU) * 0.3, s], 0, 0, s < 0 ? CUOIO : k === 0 ? BRONZO : k === 1 ? (i % 4 < 2 ? c : tono(1.1, c)) : tono(0.6, c))));
  for (let i = 0; i < S; i++) { const j = (i + 1) % S; const t = (a, b, d) => (s > 0 ? m.i.push(a, b, d) : m.i.push(a, d, b)); t(o, g[0][i], g[0][j]); for (const k of [0, 1]) { t(g[k][i], g[k + 1][i], g[k + 1][j]); t(g[k][i], g[k + 1][j], g[k][j]); } } } });
const lancia = (K, x, z, rot) => K.dentro(x, 0, z, rot, () => { K.tronco([0, 0, 0], [0.3, 2.0, -0.1], 0.02, { segs: 4 }); giro(K, 0.3, 1.98, -0.1, [[0.02, 0], [0.05, 0.1], [0.005, 0.32]], FERRO, 5); });
const rotolo = (K, x, y, z, r, c) => { for (let k = 0; k < 3; k++) K.tubo(Array.from({ length: 11 }, (_, i) => { const a = i / 10 * TAU; return [x + Math.cos(a) * (r - k * 0.012), y + 0.05 + k * 0.075, z + Math.sin(a) * (r - k * 0.012)]; }), 0.045, { segs: 4, tappo: false, mat: "tinta", col: tono(0.9 + 0.1 * (k % 2), c) }); };
const pezza = (K, x, y, z, w, h, d, c) => { cassa(K, x, y, z, w, h, d, c, (K.r() - 0.5) * 0.1); };
const fascio = (K, x, z, rot, l, r, c, y = 0) => K.dentro(x, y, z, rot, () => { for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, u = Math.cos(a) * r * 0.6, v = r + Math.sin(a) * r * 0.6; K.tubo([[-l / 2 + K.r() * 0.2, v, u], [l / 2 - K.r() * 0.3, v, u]], r * 0.42, { segs: 4, tappo: false, mat: "tinta", col: var_(K, c, 0.18) }); } for (const e of [-0.25, 0.25]) K.tubo(Array.from({ length: 8 }, (_, i) => [l * e, r + Math.sin(i / 7 * TAU) * r * 1.08, Math.cos(i / 7 * TAU) * r * 1.08]), 0.02, { segs: 3, tappo: false }); });
const scaffale = (K, w, d, piani) => { for (const a of [-1, 1]) for (const b of [-1, 1]) K.tronco([a * w / 2, -0.1, b * d / 2], [a * w / 2, piani.at(-1) + 0.35, b * d / 2], 0.045, { segs: 5 }); for (const y of piani) cassa(K, 0, y - 0.05, 0, w + 0.12, 0.05, d + 0.1, [0.5, 0.39, 0.27]); };

/** un passo: chiave "edificio.indice" → funzione(K, q, attivo). Origine nel punto del passo, a terra */
const FARE = {
  // ---- cava di tufo
  "cava_tufo.0"(K, q) { for (let i = 0; i < 3; i++) K.tronco([-0.9 + i * 0.9, 0, -0.1], [-0.8 + i * 0.9, 1.1 + 0.1 * i, -0.55], 0.03, { segs: 4 }); fila(quante(q, 5), 3, (i, j) => cassa(K, -1 + i * 0.95, j * 0.5, 0.5 + j * 0.1, 0.85, 0.5, 0.6, var_(K, TUFO), K.r() * 0.5)); },
  "cava_tufo.1"(K, q) { cassa(K, 0, 0, 0, 1.1, 0.55 + 0.05 * (1 - q), 0.65, var_(K, TUFO)); fila(quante(q, 4), 2, (i, j) => cassa(K, 1.25 + i * 0.75, j * 0.42, 0, 0.7, 0.42, 0.5, var_(K, [0.76, 0.64, 0.47], 0.06))); mucchio(K, -0.9, 0.7, 0.35 + 0.35 * q, 0.12 + 0.18 * q, [0.7, 0.6, 0.46]); K.tronco([-0.2, 0.62, 0.05], [0.35, 0.72, 0.1], 0.025, { segs: 4 }); cassa(K, 0.38, 0.62, 0.1, 0.2, 0.09, 0.09, FERRO); },
  "cava_tufo.2"(K, q) { for (const z of [-0.9, 0.9]) K.tronco([-1.7, 0.07, z], [1.7, 0.07, z], 0.08, { segs: 5 }); fila(quante(q, 24), 8, (i, j) => cassa(K, -1.25 + (i % 4) * 0.84, 0.14 + j * 0.44, i < 4 ? -0.45 : 0.45, 0.78, 0.43, 0.66, var_(K, [0.76, 0.64, 0.47], 0.09), (K.r() - 0.5) * 0.06)); },
  // ---- cava d'argilla
  "cava_argilla.0"(K, q) { fila(quante(q, 7), 4, (i) => mucchio(K, -1.6 + i * 1.0, 1.0 + 0.4 * K.r(), 0.34, 0.26, var_(K, CRETA))); cassa(K, 1.9, 0, 0.3, 0.5, 0.04, 0.5, tono(0.6, CRETA)); },
  "cava_argilla.1"(K, q, att) { giro(K, 0, -0.05, 0, [[1.45, 0], [1.4, 0.24], [1.2, 0.26], [1.15, 0.12], [0.02, 0.12]], var_(K, TERRA), 14, 0.05); giro(K, 0, 0.1, 0, [[1.12, 0], [0.02, 0.05 + 0.06 * q]], att ? tono(0.72, CRETA) : tono(0.9, CRETA), 14, 0.08); K.dentro(0, 0, 0, 0, () => fila(quante(q, 5), 5, (i) => K.sasso(1.7 + 0.15 * (i % 2), -0.4 + i * 0.22, 0.1))); },
  "cava_argilla.2"(K, q) { for (const s of [-1, 1]) K.tronco([-1.5, 0.12, s * 0.5], [1.5, 0.12, s * 0.5], 0.05, { segs: 4 }); for (let i = 0; i < 7; i++) cassa(K, -1.35 + i * 0.45, 0.16, 0, 0.4, 0.04, 1.3, [0.52, 0.41, 0.29]); fila(quante(q, 21), 7, (i, j) => cassa(K, -1.35 + i * 0.45, 0.2, -0.42 + j * 0.42, 0.33, 0.17, 0.3, var_(K, CRUDO, 0.08))); },
  "cava_argilla.3"(K, q) { fila(quante(q, 32), 8, (i, j) => cassa(K, -0.75 + (i % 4) * 0.42, j * 0.2, i < 4 ? -0.25 : 0.2, 0.38, 0.19, 0.38, var_(K, CRUDO, 0.1), (K.r() - 0.5) * 0.12)); },
  // ---- canestraio
  "canestraio.0"(K, q) { cassa(K, 0, 0, 0, 1.9, 0.34, 1.0, [0.5, 0.42, 0.32]); cassa(K, 0, 0.3, 0, 1.65, 0.06, 0.78, [0.24, 0.31, 0.3]); fila(quante(q, 5), 3, (i, j) => fascio(K, 0.1, -0.25 + i * 0.25, 0, 2.3, 0.1, [0.62, 0.58, 0.36], 0.26 + j * 0.2)); },
  "canestraio.1"(K, q) { const h = 0.12 + 0.42 * q; giro(K, 0.2, 0, 0, [[0.3, 0], [0.36, h * 0.6], [0.4, h], [0.36, h], [0.28, 0.05]], [0.66, 0.5, 0.3], 14); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; K.tubo([[0.2 + Math.cos(a) * 0.36, h * 0.7, Math.sin(a) * 0.36], [0.2 + Math.cos(a) * 0.5, 0.95, Math.sin(a) * 0.5]], 0.012, { segs: 3, tappo: false }); } fascio(K, -0.75, 0, Q, 1.2, 0.09, [0.62, 0.58, 0.36]); },
  "canestraio.2"(K, q) { for (const s of [-1, 1]) { K.tronco([s * 2.3, -0.1, -0.2], [s * 2.3, 1.15, 0], 0.06, { segs: 5 }); K.tronco([s * 2.3, -0.1, 0.25], [s * 2.3, 1.1, 0], 0.05, { segs: 5 }); } const n = 1 + quante(q, 3); for (let i = 0; i < n; i++) K.tubo(Array.from({ length: 9 }, (_, k) => { const f = k / 8; return [-2.3 + 4.6 * f, 1.0 - 0.1 * i - 0.12 * Math.sin(Math.PI * f), 0.06 * i]; }), 0.022, { segs: 4, tappo: false, mat: "tinta", col: [0.72, 0.6, 0.4] }); mucchio(K, 0, 0.5, 0.4, 0.3 * (1 - q * 0.7), [0.7, 0.62, 0.42]); },
  "canestraio.3"(K, q) { fila(quante(q, 9), 3, (i, j) => { if ((i + j) % 3 === 2) rotolo(K, -0.6 + i * 0.6, 0, -0.6 + j * 0.62, 0.22, [0.72, 0.6, 0.4]); else K.dentro(-0.6 + i * 0.6, 0, -0.6 + j * 0.62, 0, () => cesto(K, 0, 0, 0.95)); }); },
  // ---- casaro
  "caseificio.0"(K, q) { fila(quante(q, 6), 2, (i, j) => { orcio(K, i * 0.6 - 0.3, -0.8 + j * 0.65, 0.9); giro(K, i * 0.6 - 0.3, 0.68, -0.8 + j * 0.65, [[0.1, 0], [0.01, 0.01]], [0.96, 0.94, 0.88], 6); }); },
  "caseificio.1"(K) { fuocoBase(K, 0, 0); paiolo(K, 0, 0, [0.96, 0.94, 0.88]); },
  "caseificio.2"(K, q) { tavolo(K, 0, 0, 0, 1.5, 0.75, 0.7); fila(quante(q, 6), 3, (i, j) => { giro(K, -0.45 + i * 0.45, 0.78, -0.15 + j * 0.32, [[0.12, 0], [0.15, 0.13], [0.12, 0.13]], [0.66, 0.5, 0.3], 9); giro(K, -0.45 + i * 0.45, 0.88, -0.15 + j * 0.32, [[0.12, 0], [0.01, 0.03]], CACIO, 8); }); },
  "caseificio.3"(K, q) { scaffale(K, 0.7, 2.2, [0.45, 0.95, 1.45]); fila(quante(q, 18), 6, (i, j) => giro(K, -0.17 + (i % 2) * 0.34, 0.45 + j * 0.5, -0.8 + Math.floor(i / 2) * 0.75, [[0.14, 0], [0.155, 0.06], [0.14, 0.12], [0.01, 0.12]], var_(K, CACIO, 0.07), 10)); },
  // ---- torchio
  "torchio.0"(K, q) { fila(quante(q, 8), 2, (i, j) => { K.dentro(-0.35 + i * 0.7, 0, -1.2 + j * 0.72, 0, () => cesto(K, 0, 0, 1.1)); mucchio(K, -0.35 + i * 0.7, -1.2 + j * 0.72, 0.27, 0.16, i % 2 ? UVA : tono(1.3, UVA), 0.32); }); },
  "torchio.1"(K, q, att) { const c = [0.62, 0.56, 0.47]; for (const [x, z, w, d] of [[0, -0.95, 2.5, 0.25], [0, 0.95, 2.5, 0.25], [-1.13, 0, 0.25, 1.7], [1.13, 0, 0.25, 1.7]]) cassa(K, x, 0, z, w, 0.75, d, var_(K, c, 0.06)); cassa(K, 0, 0.0, 0, 2.0, att || q > 0 ? 0.4 + 0.12 * (1 - q) : 0.12, 1.65, q > 0 ? tono(1 - 0.25 * q, UVA) : tono(0.8, c)); giro(K, 1.55, 0, 0.5, [[0.22, 0], [0.3, 0.22], [0.27, 0.3], [0.22, 0.28]], COTTO, 10); if (q > 0.1) giro(K, 1.55, 0.2, 0.5, [[0.24, 0], [0.01, 0.01]], UVA, 8); },
  "torchio.2"(K, q) { K.tronco([-0.5, -0.2, -1.4], [-0.5, 2.1, -1.4], 0.13); K.tronco([0.5, -0.2, -1.4], [0.5, 2.1, -1.4], 0.13); cassa(K, 0, 0, -0.55, 1.1, 0.4, 1.1, [0.6, 0.54, 0.46]); const n = 5; for (let i = 0; i < n; i++) giro(K, 0, 0.4 + i * 0.16 * (1 - 0.4 * q), -0.55, [[0.36, 0], [0.38, 0.06], [0.36, 0.12 * (1 - 0.3 * q)], [0.01, 0.12 * (1 - 0.3 * q)]], [0.56, 0.44, 0.28], 12); const y = 1.32 - 0.36 * q; K.tronco([0, y + 0.12, -1.5], [0, y - 0.35 * q, 2.1], 0.11); K.tubo([[0, y - 0.35 * q, 1.95], [0, 0.55 - 0.2 * q, 1.95]], 0.03, { segs: 4, tappo: false }); K.dentro(0, 0.12 + 0.2 * (1 - q), 1.95, 0, () => K.sasso(0, 0, 0.42)); },
  "torchio.3"(K, q) { for (let i = 0; i < 3; i++) dolio(K, -0.9 + i * 1.15, (i % 2) * 0.35 - 0.2, q > i / 3 + 0.01); },
  "torchio.4"(K, q) { K.tronco([-1.1, 0.3, -0.42], [1.1, 0.3, -0.42], 0.05); fila(quante(q, 10), 5, (i, j) => orcio(K, -0.9 + i * 0.46, -0.1 + j * 0.46, 0.95, j ? [0.78, 0.6, 0.42] : COTTO)); },
  // ---- tessitoria
  "tessitoria.0"(K, q) { fila(quante(q, 6), 3, (i, j) => { K.dentro(-0.6 + i * 0.6, 0, -0.35 + j * 0.65, 0, () => cesto(K, 0, 0, 0.95)); mucchio(K, -0.6 + i * 0.6, -0.35 + j * 0.65, 0.26, 0.24, var_(K, LANA, 0.08), 0.28); }); },
  "tessitoria.1"(K, q) { K.tronco([-0.35, -0.05, 0], [-0.35, 1.5, 0], 0.035, { segs: 5 }); mucchio(K, -0.35, 0, 0.17, 0.4, LANA, 1.35); K.tubo([[-0.3, 1.45, 0], [0.25, 1.0, 0.1], [0.3, 0.5, 0.12]], 0.008, { segs: 3, tappo: false, mat: "tinta", col: LANA }); giro(K, 0.3, 0.2, 0.12, [[0.01, 0], [0.05, 0.08], [0.03 + 0.06 * q, 0.2], [0.01, 0.34]], LANA, 7); fila(quante(q, 4), 4, (i) => giro(K, -0.1 + i * 0.2, 0, 0.5, [[0.05, 0], [0.09, 0.09], [0.05, 0.18], [0.01, 0.18]], var_(K, LANA), 7)); },
  "tessitoria.2"(K, q) { for (const x of [-1.15, 1.15]) for (const s of [-1, 1]) K.tronco([x * s * s, -0.1, s * 0.12 - 0.1], [x, 2.05, -0.2], 0.05, { segs: 5 }); K.tronco([-1.35, 2.0, -0.2], [1.35, 2.0, -0.2], 0.055); const n = K.d > 0.6 ? 26 : 13; for (let i = 0; i < n; i++) { const x = -0.95 + 1.9 * i / (n - 1); K.tubo([[x, 1.95, -0.2], [x, 0.42, 0.06 * (i % 2 ? 1 : -1) - 0.1]], 0.007, { segs: 3, tappo: false, mat: "tinta", col: LANA }); if (i % 2 === 0) giro(K, x, 0.26, -0.16, [[0.03, 0], [0.06, 0.06], [0.03, 0.16], [0.01, 0.16]], COTTO, 5); } const h = 0.08 + 1.2 * q; telo(K, [-0.97, 1.96, -0.17], [0.97, 1.96, -0.17], h, K.seme % 2 ? LANA : [0.8, 0.7, 0.55], 0.01); if (q > 0.25) cassa(K, 0, 1.96 - h * 0.45, -0.155, 1.9, 0.09, 0.01, ROSSO); },
  "tessitoria.3"(K, q) { tavolo(K, 0, 0, 0, 1.3, 0.7, 0.6); pezza(K, -0.1, 0.72, 0, 0.9 - 0.3 * q, 0.05 + 0.07 * q, 0.45, LANA); telo(K, [0.25, 0.77, 0.3], [0.6, 0.77, 0.3], 0.5 * q + 0.05, LANA, 0.03); },
  "tessitoria.4"(K, q) { scaffale(K, 0.75, 1.7, [0.4, 0.95, 1.5]); fila(quante(q, 12), 4, (i, j) => pezza(K, 0, 0.4 + j * 0.55, -0.62 + i * 0.41, 0.55, 0.2 + 0.1 * K.r(), 0.34, [LANA, [0.72, 0.62, 0.48], [0.6, 0.5, 0.4], [0.8, 0.74, 0.6]][(i + j) % 4])); },
  // ---- carbonaia
  "carbonaia.0"(K, q) { for (let i = 0, n = quante(q, 3); i < n; i++) catasta(K, 0, -0.9 + i * 0.95, 0, 1.3, 5); },
  "carbonaia.1"(K, q) { K.tronco([-0.5, 0, 0.2], [0.1, 0.05, 0.4], 0.03, { segs: 4 }); mucchio(K, 1.0, 0.1, 0.5 * (1.15 - q * 0.6), 0.4 * (1.1 - q * 0.7), TERRA); },
  "carbonaia.2"(K, q, att, p) { const f = att ? 1 : p[1]?.q ?? 0; // legna in piedi a cono, poi la copertura di terra
    const n = K.d > 0.6 ? 22 : 14; for (let i = 0; i < n * Math.max(0.35, f); i++) { const a = i * 2.4, r = 1.55 - 0.02 * i; K.tronco([Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * 0.22, 1.7, Math.sin(a) * 0.22], 0.08, { segs: 5 }); }
    if (f > 0.15) { const h = 1.95 * Math.min(1, f * 1.1); giro(K, 0, -0.05, 0, [[1.95, 0], [1.75, h * 0.35], [1.2, h * 0.75], [0.45, h * 0.98], [0.16, h * (h > 1.8 ? 1.02 : 0.9)]], att ? tono(0.62, TERRA) : TERRA, 16, 0.07); } },
  "carbonaia.3"(K, q) { mucchio(K, 0, 0, 0.35 + 0.65 * Math.cbrt(q), 0.15 + 0.6 * q, NERO); fila(quante(q, 4), 2, (i, j) => { K.dentro(-0.35 + i * 0.7, 0, 1 + j * 0.65, 0, () => cesto(K, 0, 0, 1)); mucchio(K, -0.35 + i * 0.7, 1 + j * 0.65, 0.25, 0.16, NERO, 0.28); }); },
  // ---- fornace
  "fornace.0"(K, q) { fila(quante(q, 18), 6, (i, j) => cassa(K, -0.5 + (i % 3) * 0.42, j * 0.2, i < 3 ? -0.2 : 0.22, 0.37, 0.19, 0.36, var_(K, CRUDO), (K.r() - 0.5) * 0.15)); mucchio(K, 0.95, 0, 0.45 * Math.sqrt(q) + 0.05, 0.4 * q + 0.02, CRETA); },
  "fornace.1"(K, q) { ruota(K, 0, 0.12, 0, 0.42, 0, true); giro(K, 0, 0, 0, [[0.1, 0], [0.08, 0.5]], [0.5, 0.38, 0.26], 6); ruota(K, 0, 0.5, 0, 0.24, 0, true); const h = 0.12 + 0.34 * ((q * 4) % 1); giro(K, 0, 0.56, 0, [[0.09, 0], [0.1 + 0.08 * Math.min(1, h * 3), h * 0.5], [0.1, h], [0.08, h * 0.98]], tono(0.85, CRETA), 12); K.tronco([-0.5, 0.35, 0.55], [0.5, 0.35, 0.55], 0.06); for (const s of [-0.4, 0.4]) K.tronco([s, -0.05, 0.55], [s, 0.35, 0.55], 0.05, { segs: 4 }); giro(K, 0.75, 0, 0.1, [[0.15, 0], [0.19, 0.2], [0.16, 0.2]], COTTO, 8); },
  "fornace.2"(K, q) { for (const y of [0.35, 0.95]) { cassa(K, 0, y, 0, 1.9, 0.05, 0.5, [0.52, 0.41, 0.29]); } for (const x of [-0.9, 0.9]) for (const z of [-0.2, 0.2]) K.tronco([x, -0.05, z], [x, 1.35, z], 0.04, { segs: 4 }); fila(quante(q, 12), 6, (i, j) => orcio(K, -0.75 + i * 0.3, 0, 0.5, CRUDO, 0.4 + j * 0.6)); },
  "fornace.4"(K, q) { fila(quante(q, 16), 4, (i, j) => (((i + j) % 3) === 0 ? K.dentro(-0.75 + i * 0.5, 0, -0.75 + j * 0.45, 0, () => vaso(K, 0, 0, 0.75)) : orcio(K, -0.75 + i * 0.5, -0.75 + j * 0.45, 0.7))); },
  // ---- fucina
  "fucina.0"(K, q) { mucchio(K, 0, 0, 0.3 + 0.6 * Math.sqrt(q), 0.1 + 0.5 * q, NERO); mucchio(K, 0.9, 0.5, 0.35 * Math.sqrt(q) + 0.08, 0.3 * q + 0.04, [0.5, 0.26, 0.17]); },
  "fucina.1"(K, q, att) { giro(K, 0, -0.05, 0, [[0.55, 0], [0.5, 0.4], [0.36, 0.95], [0.26, 1.25], [0.2, 1.25], [0.2, 1.05]], att ? [0.62, 0.36, 0.24] : [0.6, 0.45, 0.34], 12, 0.05); cassa(K, 0, 0.02, 0.52, 0.26, 0.24, 0.1, att ? [1, 0.55, 0.15] : NERO); K.dentro(-0.95, 0.1, 0.25, 0.5, () => giro(K, 0, 0, 0, [[0.05, 0], [0.26, 0.05], [0.28, 0.16], [0.2, 0.28 - 0.1 * (q * 10 % 1)], [0.02, 0.3]], CUOIO, 10)); },
  "fucina.2"(K, q, att) { K.tronco([0, -0.1, 0], [0, 0.55, 0], 0.24, { segs: 10, curva: 0 }); cassa(K, 0, 0.55, 0, 0.42, 0.13, 0.2, [0.4, 0.4, 0.42]); cassa(K, 0.05, 0.68, 0, 0.5, 0.03, 0.06, att ? [1, 0.42, 0.12] : FERRO); K.tronco([-0.5, 0.05, 0.4], [-0.1, 0.05, 0.6], 0.02, { segs: 4 }); cassa(K, -0.5, 0, 0.4, 0.13, 0.1, 0.1, FERRO); giro(K, 0.7, 0, 0.25, [[0.18, 0], [0.24, 0.3], [0.2, 0.3]], COTTO, 9); giro(K, 0.7, 0.24, 0.25, [[0.2, 0], [0.01, 0.01]], [0.2, 0.28, 0.3], 8); },
  "fucina.3"(K, q) { for (const s of [-1, 1]) { K.tronco([s * 1.0, -0.1, -0.25], [s * 1.0, 1.05, 0], 0.045, { segs: 4 }); } K.tronco([-1.15, 1.0, 0], [1.15, 1.0, 0], 0.045, { segs: 5 }); fila(quante(q, 9), 9, (i) => { const x = -0.85 + i * 0.21; if (i % 3 === 2) lancia(K, x, 0.25, 0); else { K.tronco([x, 0, 0.35], [x, 1.1, 0.05], 0.018, { segs: 4 }); cassa(K, x, 1.02, 0.12, 0.05, 0.13, 0.26, FERRO); } }); },
  // ---- conceria
  "conceria.0"(K, q) { fila(quante(q, 8), 4, (i, j) => cassa(K, -0.1 + (j % 2) * 0.8, 0.02 + i * 0.07, 0, 0.8, 0.07, 1.1, var_(K, PELLE, 0.2), K.r() * 0.5)); mucchio(K, -0.9, 0.4, 0.4, 0.35, [0.42, 0.26, 0.17]); },
  "conceria.1"(K, q) { for (const x of [-0.75, 0.75]) { cassa(K, x, 0, -0.62, 1.35, 0.4, 0.12, [0.52, 0.44, 0.36]); cassa(K, x, 0, 0.62, 1.35, 0.4, 0.12, [0.52, 0.44, 0.36]); for (const s of [-0.68, 0.68]) cassa(K, x + s * 0.9, 0, 0, 0.1, 0.4, 1.15, [0.48, 0.41, 0.33]); cassa(K, x, 0, 0, 1.15, 0.3, 1.15, [0.27, 0.15, 0.09]); } fila(quante(q, 6), 2, (i, j) => cassa(K, -0.75 + i * 1.5, 0.29, -0.35 + j * 0.35, 0.8, 0.05, 0.28, tono(0.8, CUOIO), 0.3 - K.r() * 0.6)); },
  "conceria.2"(K, q) { for (const x of [-0.65, 0.65]) { for (const s of [-0.5, 0.5]) K.tronco([x + s, -0.1, 0.1], [x + s, 1.7, -0.15], 0.04, { segs: 4 }); for (const y of [0.25, 1.6]) K.tronco([x - 0.6, y, 0.1 - y * 0.15], [x + 0.6, y, 0.1 - y * 0.15], 0.035, { segs: 4 }); } for (let i = 0, n = quante(q, 2); i < n; i++) telo(K, [-1.05 + i * 1.3, 1.52, -0.12], [-0.25 + i * 1.3, 1.52, -0.12], 1.15, i ? CUOIO : PELLE, 0.02); },
  "conceria.3"(K, q) { tavolo(K, 0, 0, 0, 1.2, 0.6, 0.55); cassa(K, -0.2, 0.62, 0, 0.5, 0.03, 0.35, CUOIO); fila(quante(q, 6), 3, (i, j) => cassa(K, 0.1 + i * 0.16, 0.63, -0.1 + j * 0.2, 0.09, 0.05, 0.17, tono(0.85, CUOIO))); K.tronco([-0.3, 0, 0.6], [-0.3, 0.38, 0.6], 0.16, { segs: 8 }); },
  "conceria.4"(K, q) { scaffale(K, 0.6, 1.5, [0.35, 0.85, 1.35]); fila(quante(q, 18), 6, (i, j) => (j === 2 ? giro(K, 0, 1.35, -0.6 + i * 0.24, [[0.02, 0], [0.11, 0.06], [0.12, 0.16], [0.03, 0.26]], var_(K, CUOIO), 7) : cassa(K, -0.12 + (i % 2) * 0.24, 0.35 + j * 0.5, -0.55 + Math.floor(i / 2) * 0.5, 0.1, 0.09, 0.27, var_(K, CUOIO, 0.2)))); },
  // ---- carpentiere
  "bottega_carpentiere.0"(K, q) { fila(quante(q, 10), 4, (i, j) => K.tronco([-1.3, 0.16 + j * 0.27, -0.55 + i * 0.32 + j * 0.16], [1.3, 0.16 + j * 0.27, -0.55 + i * 0.32 + j * 0.16], 0.15, { segs: 8 })); },
  "bottega_carpentiere.1"(K, q) { for (const x of [-0.8, 0.8]) { K.tronco([x - 0.25, -0.05, -0.3], [x + 0.15, 0.65, 0.2], 0.05, { segs: 4 }); K.tronco([x + 0.25, -0.05, -0.3], [x - 0.15, 0.65, 0.2], 0.05, { segs: 4 }); } if (q < 0.5) K.tronco([-1.3, 0.72, 0], [1.3, 0.72, 0], 0.15, { segs: 8, curva: 0 }); else cassa(K, 0, 0.58, 0, 2.6, 0.22, 0.22, [0.74, 0.58, 0.38]); fila(quante(q, 4), 4, (i) => cassa(K, 0, (i >> 1) * 0.2, 0.85 + (i % 2) * 0.24, 2.3, 0.19, 0.21, var_(K, [0.72, 0.56, 0.37], 0.07))); mucchio(K, 0.3, 0.45, 0.3 + 0.4 * q, 0.08 + 0.1 * q, [0.82, 0.7, 0.5]); },
  "bottega_carpentiere.2"(K, q) { for (const z of [-0.45, 0.45]) if (q > (z < 0 ? 0.02 : 0.2)) K.dentro(0, 0, z * 1.55, 0, () => ruota(K, 0, 0, 0, 0.55, 0)); if (q > 0.35) K.tronco([0, 0.55, -0.85], [0, 0.55, 0.85], 0.06, { segs: 6, curva: 0 }); if (q > 0.45) for (const z of [-0.42, 0.42]) K.tronco([-1.0, 0.66, z], [1.1, 0.66, z], 0.05, { segs: 5 }); if (q > 0.6) for (let i = 0; i < quante((q - 0.6) * 2.5, 6); i++) cassa(K, -0.85 + i * 0.34, 0.7, 0, 0.31, 0.05, 1.0, [0.62, 0.48, 0.32]); if (q <= 0.2) cassa(K, 0.7, 0, 0, 0.7, 0.08, 0.4, [0.62, 0.48, 0.32]); },
  "bottega_carpentiere.3"(K, q) { const n = quante(q, 6); if (n > 0) carretto(K, 0, 0, null); for (let i = 1; i < n; i++) scudo(K, 1.0, 0, -1.0 + i * 0.42, -Q + 0.2, [0.62, 0.45, 0.28]); },
  // ---- tintoria
  "tintoria.0"(K, q) { fila(quante(q, 6), 3, (i, j) => { K.dentro(-0.6 + i * 0.6, 0, -0.3 + j * 0.6, 0, () => cesto(K, 0, 0, 0.95)); mucchio(K, -0.6 + i * 0.6, -0.3 + j * 0.6, 0.25, 0.2, (i + j) % 2 ? [0.55, 0.22, 0.14] : [0.26, 0.36, 0.3], 0.28); }); },
  "tintoria.1"(K) { fuocoBase(K, 0, 0); paiolo(K, 0, 0, K.seme % 2 ? ROSSO : [0.5, 0.14, 0.1]); giro(K, 1.05, 0, 0.35, [[0.3, 0], [0.36, 0.5], [0.3, 0.5]], COTTO, 10); giro(K, 1.05, 0.42, 0.35, [[0.31, 0], [0.01, 0.01]], BLU, 9); },
  "tintoria.2"(K, q) { for (const x of [-1.6, 0, 1.6]) K.tronco([x, -0.1, 0], [x, 1.95, 0], 0.045, { segs: 5 }); K.tubo([[-1.6, 1.85, 0], [0, 1.8, 0], [1.6, 1.85, 0]], 0.015, { segs: 3, tappo: false }); const C = [ROSSO, BLU, [0.7, 0.55, 0.22], ROSSO]; for (let i = 0, n = quante(q, 4); i < n; i++) telo(K, [-1.5 + i * 0.78, 1.82, 0], [-0.85 + i * 0.78, 1.82, 0], 1.15, C[i], 0.05); if (q > 0.5) scudo(K, 1.9, 0, 0.5, -0.4, ROSSO); },
  "tintoria.3"(K, q) { const n = quante(q, 7); cassa(K, 0, 0.35, -0.2, 1.2, 0.05, 0.6, [0.52, 0.41, 0.29]); for (const s of [-0.5, 0.5]) K.tronco([s, -0.05, -0.2], [s, 0.35, -0.2], 0.05, { segs: 4 }); for (let i = 0; i < Math.min(4, n); i++) pezza(K, 0, 0.4 + i * 0.12, -0.2, 0.8, 0.12, 0.45, [ROSSO, BLU, ROSSO, [0.7, 0.55, 0.22]][i]); for (let i = 4; i < n; i++) scudo(K, -0.7 + (i - 4) * 0.7, 0, 0.45, 0.1, i % 2 ? ROSSO : BLU); },
  // ---- deposito: una campata per tipo di merce
  "deposito.0"(K, q) { fila(quante(q, 24), 6, (i, j) => cassa(K, -0.45 + (i % 2) * 0.88, j * 0.42, -1.7 + Math.floor(i / 2) * 0.72, 0.82, 0.4, 0.66, var_(K, i > 3 ? CRUDO : [0.76, 0.64, 0.47], 0.08))); },
  "deposito.1"(K, q) { scaffale(K, 1.6, 0.6, [0.55, 1.2]); const n = quante(q, 22); fila(Math.min(n, 10), 5, (i, j) => orcio(K, -0.62 + i * 0.31, 0, 0.5, COTTO, 0.55 + j * 0.65)); fila(Math.max(0, n - 10), 3, (i, j) => K.dentro(-0.5 + i * 0.5, 0, 0.85 + j * 0.5, 0, () => cesto(K, 0, 0, 0.8))); if (q > 0.3) fascio(K, 0, -0.9, 0, 1.7, 0.16, [0.62, 0.58, 0.36]); },
  "deposito.2"(K, q) { const n = quante(q, 6); for (let i = 0; i < Math.min(n, 3); i++) { K.dentro(-0.55 + i * 0.55, 0, -1.2, 0, () => cesto(K, 0, 0, 1)); mucchio(K, -0.55 + i * 0.55, -1.2, 0.25, 0.16, NERO, 0.28); } for (let i = 0; i < n; i++) rotolo(K, -0.4 + (i % 2) * 0.7, Math.floor(i / 2) * 0.24, 0.2, 0.26, [0.72, 0.6, 0.4]); if (q > 0.4) ruota(K, 0.1, 0, 1.4, 0.5, 0.2); },
  "deposito.3"(K, q) { const n = quante(q, 14); scaffale(K, 1.5, 0.5, [0.5, 1.05]); for (let i = 0; i < Math.min(8, n); i++) cassa(K, -0.5 + (i % 4) * 0.33, 0.5 + Math.floor(i / 4) * 0.55, 0, 0.12, 0.09, 0.42, i % 3 === 2 ? BRONZO : FERRO); for (let i = 0; i < Math.min(5, n - 3); i++) lancia(K, -0.8 + i * 0.22, -1.1, 0); for (let i = 0; i < Math.min(4, n - 6); i++) scudo(K, -0.6 + i * 0.42, 0, 1.0, 0.12, i % 2 ? BLU : ROSSO); },
  "deposito.4"(K, q) { scaffale(K, 1.6, 0.8, [0.45, 1.0, 1.55]); fila(quante(q, 15), 5, (i, j) => pezza(K, -0.62 + i * 0.31, 0.45 + j * 0.55, 0, 0.27, 0.18 + 0.12 * K.r(), 0.6, [LANA, [0.72, 0.62, 0.48], ROSSO, CUOIO, BLU, [0.8, 0.74, 0.6]][(i * 2 + j) % 6])); if (q > 0.5) { K.dentro(0, 0, 1.2, 0, () => cesto(K, 0, 0, 1.3)); mucchio(K, 0, 1.2, 0.34, 0.26, LANA, 0.36); } },
  "deposito.5"(K, q) { scaffale(K, 1.4, 0.55, [0.95, 1.5]); const n = quante(q, 20); fila(Math.min(8, n), 4, (i, j) => giro(K, -0.48 + i * 0.32, 0.95 + j * 0.55, 0, [[0.13, 0], [0.15, 0.06], [0.13, 0.12], [0.01, 0.12]], var_(K, CACIO, 0.07), 9)); fila(Math.max(0, n - 8), 4, (i, j) => orcio(K, -0.55 + i * 0.38, 0.75 + j * 0.45, 0.85)); },
};

/** parte fissa di ogni edificio nuovo (quelli che hanno già il loro modello mettono solo il piazzale davanti) */
const FERMO = {
  cava_tufo(K, scavo) {
    piazzale(K, 15, 11.5, 0, 0, [0.95, 0.88, 0.76], scavo > 0);
    // fronte a gradoni: blocchi a corsi sfalsati; col materiale cavato il gradone davanti si consuma
    const corso = 0.62;
    for (let g = 0; g < 3; g++) {
      const righe = 6 - g * 2, z = -4.9 + g * 1.05, resta = g === 2 ? Math.max(0, 1 - scavo * 0.34) : g === 1 ? Math.max(0.25, 1 - Math.max(0, scavo - 2) * 0.3) : 1;
      for (let r = -3; r < righe; r++) { const n = 9, sf = (r & 1) * 0.75;
        for (let i = 0; i < n; i++) {
          const x = -6.9 + sf + (i + 0.5) * 1.48, bordo = Math.abs(x) / 7; if (x > 7.2 || (r > 2 && bordo > 0.98 - (r - 2) * 0.09)) continue;
          if (r === righe - 1 && g > 0 && (i + 0.5) / n > resta) continue; if (r === righe - 1 && rum(x * 0.6, g * 3, K.seme) > 0.25) continue;
          const y = K.terra(x, z) + r * corso, avanti = (K.r() - 0.5) * 0.2, c = tono(0.95 + 0.12 * rum(x * 0.35, r * 0.6, 1), r % 3 === 0 ? [0.64, 0.54, 0.41] : [0.7, 0.6, 0.46]);
          cassa(K, x, y - 0.02, z + avanti, 1.5, corso + 0.03, 1.15 + 0.3 * rum(x * 0.7, y, 5), var_(K, c, 0.07), (K.r() - 0.5) * 0.09);
        } }
    }
    // dietro e di fianco la collina: terra ed erba a scendere
    const P = Array.from({ length: 15 }, (_, i) => Array.from({ length: 5 }, (_, j) => { const f = i / 14 * 2 - 1, x = f * (7.2 + j * 0.35), h = 3.75 * Math.sqrt(Math.max(0, 1 - Math.abs(f) ** 3.2)) * [1, 0.98, 0.7, 0.32, 0][j], z = -4.6 - [0, 0.7, 1.5, 2.3, 3.0][j]; return [x, K.terra(x, z) + h + 0.12 * rum(i, j, K.seme) - (j === 4 ? 0.25 : 0), z]; }));
    K.griglia("tinta", P, () => [0, 0], { centro: [0, -9, -4], col: (i, j) => tono(0.85 + 0.2 * rum(i * 1.3, j, 4), j === 0 ? [0.5, 0.42, 0.28] : [0.35, 0.4, 0.2]) });
    for (let i = 0; i < 16; i++) { const x = -6 + K.r() * 12, z = -1.8 + K.r() * 2.2; K.dentro(0, K.terra(x, z), 0, 0, () => K.sasso(x, z, 0.12 + K.r() * 0.2)); }
    for (const s of [-1, 1]) K.tronco([4.6 + s * 0.35, K.terra(4.6, -1.4), -1.3], [4.6 + s * 0.3, K.terra(4.6, -3) + 2.9, -3.1], 0.045, { segs: 5 }); for (let i = 1; i < 9; i++) { const f = i / 9, y = K.terra(4.6, -1.4) + (K.terra(4.6, -3) + 2.9 - K.terra(4.6, -1.4)) * f; K.tronco([4.25, y, -1.3 - 1.8 * f], [4.95, y, -1.3 - 1.8 * f], 0.025, { segs: 4 }); }
  },
  cava_argilla(K, scavo) {
    piazzale(K, 13, 11.2, 0, 0, [0.8, 0.68, 0.55], scavo > 0);
    // fossa: il fondo scende davvero col terreno; attorno, la terra buttata fuori
    const n = 22; for (let i = 0; i < n; i++) { const a = i / n * TAU; if (Math.abs(a - Q) < 0.45) continue; const x = -1.5 + Math.cos(a) * 3.3, z = -2.6 + Math.sin(a) * 2.5; mucchio(K, x, z, 0.75, 0.42 + 0.1 * scavo + 0.12 * K.r(), var_(K, TERRA), K.terra(x, z)); }
    const P = Array.from({ length: 9 }, (_, i) => Array.from({ length: 7 }, (_, j) => { const a = i / 8 * TAU, r = j / 6, x = -1.5 + Math.cos(a) * 2.8 * r, z = -2.6 + Math.sin(a) * 2.1 * r; return [x, K.terra(x, z) + 0.2, z]; }));
    K.griglia("tinta", P, () => [0, 0], { n: () => [0, 1, 0], centro: [-1.5, -99, -2.6], col: (i, j) => tono(0.62 + 0.3 * j / 6 + 0.1 * rum(i, j, 2), CRETA) });
    
  },
  canestraio(K) { piazzale(K, 10, 8, 0, 0.3); K.dentro(1.4, 0, -2.2, 0, () => tettoiaLibera(K, 6.2, 2.6)); for (let i = 0; i < 26; i++) { const x = -4.6 + K.r() * 1.8, z = -3.6 + K.r() * 1.6; K.tubo([[x, 0, z], [x + (K.r() - 0.5) * 0.3, 1.8 + K.r() * 0.7, z]], 0.018, { segs: 3, tappo: false, mat: "tinta", col: var_(K, [0.52, 0.55, 0.28], 0.2) }); } },
  caseificio(K) { piazzale(K, 10, 7.8, 0, 0); tettoiaLibera(K, 8.6, 2.8, 2.7, 2.45, -2.2); },
  torchio(K) { piazzale(K, 12, 7.8, 0, 0); tettoiaLibera(K, 10.4, 2.5, 2.9, 2.65, -2.4); },
  tessitoria(K) { piazzale(K, 10, 7.8, 0, 0); tettoiaLibera(K, 8.6, 2.8, 2.8, 2.55, -2.2); },
  carbonaia(K) { piazzale(K, 7.8, 7.6, 0, 0.2, [0.72, 0.66, 0.6]); },
  deposito(K) { piazzale(K, 14, 8, 0, 0); tettoiaLibera(K, 13.2, 3.4, 3.1, 2.8, -1.9); },
};
const DAVANTI = { fornace: [9.5, 3.6, 5.2], fucina: [9.5, 3.4, 4.6], conceria: [13, 3.4, 5.4], bottega_carpentiere: [12.6, 3.8, 5], tintoria: [11.4, 3.4, 4.8] };

/** carro a due ruote; carico = colore e forma della merce a bordo (null = vuoto) */
function carretto(K, x, z, merce) {
  K.dentro(x, 0, z, 0, () => {
    for (const s of [-0.72, 0.72]) K.dentro(0, 0, s, 0, () => ruota(K, 0, 0, 0, 0.55, 0));
    K.tronco([0, 0.55, -0.8], [0, 0.55, 0.8], 0.06, { segs: 6, curva: 0 }); cassa(K, 0, 0.62, 0, 2.1, 0.08, 1.2, [0.58, 0.44, 0.29]);
    for (const s of [-0.56, 0.56]) { for (let i = 0; i < 4; i++) K.tronco([-0.9 + i * 0.6, 0.68, s], [-0.9 + i * 0.6, 1.1, s * 1.05], 0.025, { segs: 4 }); K.tronco([-1.0, 1.08, s * 1.05], [1.0, 1.08, s * 1.05], 0.03, { segs: 4 }); }
    K.tronco([1.0, 0.66, 0], [2.9, 0.95, 0], 0.055, { segs: 6 }); // timone verso +X, dove tira il bue
    if (merce) K.dentro(0, 0.7, 0, 0, () => CARICO[merceDisegno(merce)](K, 1));
  });
}
/** carichi: k = 1 carro, 0.42 a spalla */
const CARICO = {
  pietra(K, k) { fila(k > 0.6 ? 8 : 2, 4, (i, j) => cassa(K, (-0.72 + i * 0.48) * k, j * 0.36 * k, (j ? 0.05 : 0) * k, 0.46 * k, 0.36 * k, 0.8 * k, var_(K, [0.76, 0.64, 0.47]))); },
  argilla(K, k) { fila(k > 0.6 ? 10 : 4, 5, (i, j) => cassa(K, (-0.76 + i * 0.38) * k, j * 0.22 * k, 0, 0.36 * k, 0.22 * k, 0.8 * k, var_(K, CRUDO))); },
  vasi(K, k) { fila(k > 0.6 ? 8 : 2, 4, (i, j) => orcio(K, (-0.7 + i * 0.47) * k, (-0.25 + j * 0.5) * k, 0.8 * Math.max(k, 0.6))); },
  cesti(K, k) { fila(k > 0.6 ? 6 : 1, 3, (i, j) => { const s = Math.max(k, 0.8); K.dentro((-0.6 + i * 0.6) * k, 0, (-0.28 + j * 0.56) * k, 0, () => cesto(K, 0, 0, s)); mucchio(K, (-0.6 + i * 0.6) * k, (-0.28 + j * 0.56) * k, 0.25 * s, 0.16, [0.72, 0.6, 0.4], 0.28 * s); }); },
  carbone(K, k) { fila(k > 0.6 ? 6 : 1, 3, (i, j) => { const s = Math.max(k, 0.8); K.dentro((-0.6 + i * 0.6) * k, 0, (-0.28 + j * 0.56) * k, 0, () => cesto(K, 0, 0, s)); mucchio(K, (-0.6 + i * 0.6) * k, (-0.28 + j * 0.56) * k, 0.25 * s, 0.18, NERO, 0.28 * s); }); },
  cacio(K, k) { fila(k > 0.6 ? 9 : 4, 3, (i, j) => giro(K, (-0.5 + i * 0.5) * k, j * 0.12, 0, [[0.16, 0], [0.18, 0.06], [0.16, 0.12], [0.01, 0.12]], var_(K, CACIO, 0.07), 9)); },
  stoffe(K, k) { fila(k > 0.6 ? 9 : 3, 3, (i, j) => pezza(K, (-0.55 + i * 0.55) * k, j * 0.17, 0, 0.5 * Math.max(k, 0.7), 0.17, 0.6 * Math.max(k, 0.6), [LANA, ROSSO, BLU][(i + j) % 3])); },
  metallo(K, k) { K.dentro(0, 0, 0, 0, () => cesto(K, 0, 0, Math.max(k, 0.9))); for (let i = 0; i < 4; i++) cassa(K, -0.12 + i * 0.08, 0.2, (i % 2) * 0.1 - 0.05, 0.05, 0.4, 0.05, FERRO); },
  scudi(K, k) { for (let i = 0; i < (k > 0.6 ? 5 : 1); i++) scudo(K, (-0.7 + i * 0.35) * k, 0, 0, Q - 0.2, i % 2 ? BLU : ROSSO); },
  legno(K, k) { ruota(K, 0, 0, 0, 0.45 * Math.max(k, 0.7), 0.1); if (k > 0.6) ruota(K, 0.5, 0, 0.3, 0.45, 0.1); },
};
function merceDisegno(m) {
  return { pietra: "pietra", argilla: "argilla", vasiTornio: "vasi", vasiImpasto: "vasi", vino: "vasi", olio: "vasi", latte: "vasi", carbone: "carbone", formaggio: "cacio", tunica: "stoffe", tessuto: "stoffe", tessutoTinto: "stoffe", filato: "stoffe", calzari: "stoffe", sandali: "stoffe", otri: "stoffe",
    scudo: "scudi", scudoDipinto: "scudi", ruota: "legno", travi: "legno", carro: "legno", aratro: "legno", giogo: "legno", zappa: "metallo", falce: "metallo", ascia: "metallo", vomere: "metallo", lancia: "metallo", spada: "metallo", ferro: "metallo", rame: "metallo", bronzo: "metallo", fibula: "metallo" }[m] ?? "cesti";
}

export interface PassoDisegno { q: number; attivo: boolean; pos: [number, number] }
/** questi li disegna tutti qui (gli altri hanno già il loro modello: qui si aggiunge il lavoro davanti) */
export const TIPI_NUOVI = Object.keys(FERMO);

/** un edificio coi suoi passi. terra(x, z) = quota del terreno rispetto al centro, in metri */
export function officinaModello(tipo: string, seme: number, dett: number, passi: PassoDisegno[], scavo: number, terra: (x: number, z: number) => number): Modello {
  const K = new Costruttore(seme * 7 + 3, dett); K.terra = terra;
  if (FERMO[tipo]) FERMO[tipo](K, scavo);
  else if (DAVANTI[tipo]) piazzale(K, DAVANTI[tipo][0], DAVANTI[tipo][1], 0, DAVANTI[tipo][2], undefined, true);
  passi.forEach((p, i) => { const f = FARE[`${tipo}.${i}`]; if (f) { K.r = new Costruttore(seme * 31 + i, dett).r; K.dentro(p.pos[0], terra(p.pos[0], p.pos[1]) + 0.13, p.pos[1], 0, () => f(K, p.q, p.attivo, passi)); } });
  return K.mat;
}
/** quello che si porta: carro (davanti = +X) o carico a spalla (centro della schiena) */
export function trasportoModello(mezzo: "persona" | "carro" | "bue", merce: string, dett: number): Modello {
  const K = new Costruttore(5, dett); K.terra = () => 0;
  // tronchi per i ponti: a spalla in due, trascinati dal bue, o legati sul carro
  const tronco = (x0: number, y0: number, x1: number, y1: number, z: number, r: number) => K.tronco([x0, y0, z], [x1, y1, z], r, { segs: 7 });
  if (merce === "acqua") { // due brocche col bilanciere, oppure gli orci sulla slitta del bue
    if (mezzo === "persona") { K.tubo([[0.3, 0.47, -0.78], [0.3, 0.44, 0.78]], 0.022, { segs: 5 }); for (const z of [-0.72, 0.72]) { K.tubo([[0.3, 0.45, z], [0.3, 0.02, z]], 0.009, { segs: 3 }); orcio(K, 0.3, z, 0.52, CRETA, -0.36); } return K.mat; }
    for (const z of [-0.42, 0.42]) { K.tronco([1.5, 0.3, z], [0.9, 0.09, z], 0.05, { segs: 5 }); K.tronco([0.95, 0.09, z], [-1.3, 0.09, z], 0.05, { segs: 5 }); K.tubo([[3.5, 1.02, z * 1.08], [1.45, 0.3, z]], 0.03, { segs: 4 }); }
    cassa(K, -0.2, 0.13, 0, 2.1, 0.05, 1, [0.46, 0.33, 0.21]);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) orcio(K, -1 + i * 0.52, (j - 1) * 0.33, 0.62, CRETA, 0.17);
    K.tubo([[-1.2, 0.5, 0.5], [0.8, 0.5, 0.5], [0.8, 0.5, -0.5], [-1.2, 0.5, -0.5], [-1.2, 0.5, 0.5]], 0.014, { segs: 3 }); return K.mat;
  }
  if (mezzo === "bue") { K.tubo([[2.9, 0.95, 0], [1.2, 0.45, 0]], 0.03, { segs: 4 }); if (merce) for (const z of [-0.3, 0, 0.3]) tronco(1.3 - Math.abs(z), 0.34, -4, 0.14, z * 1.05, 0.15); else tronco(1.2, 0.3, 0.6, 0.1, 0, 0.05); return K.mat; }
  if (merce === "tronco") { tronco(-1.7, 0.42, 1.7, 0.42, 0.16, 0.1); return K.mat; }
  if (merce === "palo") { tronco(-1.2, 0.42, 1.2, 0.42, 0.16, 0.05); return K.mat; }
  if (merce === "tavola") { K.dentro(0, 0.42, 0.16, 0, () => cassa(K, 0, 0, 0, 2.2, 0.06, 0.24, [0.46, 0.33, 0.21])); return K.mat; }
  if (merce === "tronchi" || merce === "travi") {
    if (mezzo === "persona") tronco(0.6, 0.42, -4.2, 0.42, 0.16, 0.11);
    else { carretto(K, 0, 0, null); for (const [z, y] of [[-0.36, 0.9], [-0.12, 0.9], [0.12, 0.9], [0.36, 0.9], [-0.24, 1.12], [0, 1.12], [0.24, 1.12]]) tronco(1.3, y, -3.2, y, z, 0.12); }
    return K.mat;
  }
  if (mezzo === "carro") carretto(K, 0, 0, merce || null); else if (merce) CARICO[merceDisegno(merce)](K, 0.42);
  return K.mat;
}
/** cantiere di un edificio nuovo: picchetti e corde, poi i pali */
export function cantiereModello(w: number, d: number, fatto: number, dett: number, terra: (x: number, z: number) => number): Modello {
  const K = new Costruttore(3, dett); K.terra = terra;
  const A = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  A.forEach(([x, z], i) => { const [u, v] = A[(i + 1) % 4], y = terra(x, z), y2 = terra(u, v); K.tronco([x, y - 0.2, z], [x, y + 0.8, z], 0.04, { segs: 4 }); K.tubo([[x, y + 0.65, z], [u, y2 + 0.65, v]], 0.012, { segs: 3, tappo: false }); });
  if (fatto > 0.15) piazzale(K, w * 0.96, d * 0.96, 0, 0, [0.8, 0.68, 0.55]);
  if (fatto > 0.35) for (let i = 0, n = Math.round(4 + 6 * fatto); i < n; i++) { const x = (-0.42 + 0.84 * (i % 5) / 4) * w, z = (i < 5 ? -0.32 : 0.32) * d; K.tronco([x, terra(x, z) - 0.2, z], [x, terra(x, z) + 2.3, z], 0.09); }
  return K.mat;
}
