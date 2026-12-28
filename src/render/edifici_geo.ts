// @ts-nocheck — geometria numerica a tuple, come poderi_geo.ts: i tipi pubblici sono sulle funzioni esportate.
// Magazzini, stalle e botteghe fatti dal codice, con la stessa mano delle capanne: tetti a corsi di paglia con la frangia,
// pareti di rami intrecciati e argilla, pali veri. Sostituiscono i modelli finiti di prima (tetti lisci a lastra); i pezzi del
// cantiere restano quelli. Geometria pura, metri, Y in alto, davanti = +Z, centro = centro dell'impronta.
// Ingombri = data/edifici/eta_regia.json. Forme [Ipotesi], sul poco che si sa di tettoie e granai su pali dell'età del ferro.
import { cassa, giro, mucchio, orcio, telo } from "./officine_geo";
import { Costruttore, recinto, rum, tono, type Modello } from "./poderi_geo";

const TAU = Math.PI * 2;
const ARGILLA = [1, 0.94, 0.86], BRACE = [1.5, 0.42, 0.1], FERRO = [0.3, 0.31, 0.34], CUOIO = [0.5, 0.32, 0.19], PELLE = [0.68, 0.53, 0.4], ACQUA = [0.2, 0.2, 0.17], PIETRA = [0.5, 0.48, 0.44];
const ROSSO = [0.6, 0.17, 0.12], BLU = [0.18, 0.29, 0.47], GIALLO = [0.76, 0.58, 0.2], LANA = [0.86, 0.82, 0.72];
const m3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** tetto a due falde, colmo lungo X: corsi di paglia sovrapposti con la frangia. sx, dx = testate finite (no = continua nella campata) */
function tetto(K, x0, x1, prof, gronda, colmo, o = {}) {
  const q = K.seme, vecchia = q % 3 === 1, pg = vecchia ? "paglia_vecchia" : "paglia", fr = vecchia ? "frangia_vecchia" : "frangia", sp = o.sporge ?? 0.55, sx = o.sx ?? true, dx = o.dx ?? true, z0 = o.z ?? 0;
  const a = x0 - (sx ? 0.5 : 0), b = x1 + (dx ? 0.5 : 0), L = b - a, mez = prof / 2 + sp, H = colmo - gronda, CO = K.d > 0.6 ? 5 : K.d > 0.4 ? 4 : 1, ni = Math.max(3, Math.round(L / (K.d > 0.6 ? 0.45 : K.d > 0.4 ? 0.7 : 3))), sole = 0.92 + K.r() * 0.08;
  // la falda s'incurva appena e il colmo cede in mezzo: niente lastre dritte
  const giu = gronda - H * (sp / (prof / 2)) * 0.8;
  const P = (s, f, h, e) => { const x = a + L * f, cede = (o.dritto ? 0 : 0.1) * Math.sin(Math.PI * f), z = mez * (1 - h), y = giu + (colmo - giu) * (h + 0.06 * Math.sin(Math.PI * h)) - cede * h; const n = 0.05 * rum(x * 1.1 + q, h * 5, s * 3) + 0.025 * rum(x * 4, h * 14, s + q); return [x, y + (e + n) * 0.8, z0 + s * (z + (e + n) * 0.5)]; };
  const lung = Math.hypot(mez, colmo - giu);
  for (const s of [-1, 1]) {
    for (let c = 0; c < CO; c++) {
      const h0 = Math.max(0, c / CO - 0.02), h1 = Math.min(1, (c + 1) / CO + 0.05), nj = CO === 1 ? 3 : 2, e = (h) => 0.12 + 0.1 * (1 - (h - h0) / (h1 - h0)), S = Array.from({ length: ni + 1 }, (_, i) => Array.from({ length: nj + 1 }, (_, j) => { const h = h0 + (h1 - h0) * j / nj; return P(s, i / ni, h, e(h)); }));
      const col = (i, j) => { const p = S[i][Math.min(j, nj)], k = sole * (0.88 + 0.13 * rum(p[0] * 0.7, p[1] * 0.9 + q, p[2] * 0.7)) * (j === 0 ? 0.9 : 1); return [k, k * 0.985, k * 0.95]; };
      K.griglia(pg, S, (i, j) => [(a + L * i / ni) / 1.2, -(h0 + (h1 - h0) * j / nj) * lung / 1.15], { centro: [(a + b) / 2, -20, z0 - s * 8], col });
      if (K.d < 0.4) continue;
      const F = S.map((w, i) => { const l = (c ? 0.17 : 0.32) * (1 + 0.22 * rum(i * 0.7, c * 9, q)); return [[w[0][0], w[0][1] + 0.04, w[0][2] - s * 0.05], [w[0][0], w[0][1] - l * 0.8, w[0][2] + s * l * 0.35]]; });
      K.griglia(fr, F, (i, j) => [(a + L * i / ni) / 1.1 + c * 0.37, j ? 0.98 : 0.02], { centro: [(a + b) / 2, colmo, z0 - s * 8], col });
      if (c && K.d > 0.6) K.tubo(Array.from({ length: 7 }, (_, i) => P(s, i / 6, h0 + 0.05, 0.24)), 0.018, { segs: 3, tappo: false, col: [0.85, 0.7, 0.5] }); // pertica che tiene la paglia
    }
    // sotto: paglia in ombra e correnti
    K.griglia(pg, [0, 1].map((i) => [0, 1].map((h) => P(s, i, h, -0.04))), (i, j) => [i * L / 1.2, j * lung / 1.15], { centro: [(a + b) / 2, colmo + 20, z0 + s * 9], col: tono(0.62) });
    if (K.d > 0.4) for (let i = 0, n = Math.max(2, Math.round((x1 - x0) / 1.3)); i <= n; i++) { const f = (x0 + (x1 - x0) * i / n - a) / L; K.tronco(P(s, f, 0.02, -0.1), P(s, f, 1, -0.12), 0.045, { segs: 4 }); }
    // taglio della paglia sulle testate
    for (const [f, si] of [[0, sx], [1, dx]]) if (si) K.griglia(pg, Array.from({ length: 5 }, (_, j) => [P(s, f, j / 4, -0.04), P(s, f, j / 4, 0.2)]), (j, k) => [j / 4 * lung / 1.2, k * 0.2], { centro: [(a + b) / 2, giu, z0], col: tono(0.74 * sole) });
  }
  if (K.d > 0.4) {
    const C = Array.from({ length: 7 }, (_, s) => Array.from({ length: ni + 1 }, (_, i) => { const u = s / 6 * Math.PI, p = P(1, i / ni, 1, 0.12), r = 0.27 + 0.03 * rum(i, s, q); return [p[0], p[1] - 0.1 + Math.sin(u) * r * 0.85, z0 + Math.cos(u) * r]; }));
    K.griglia(pg, C, (s, i) => [s / 6 * 0.8, i / ni * L / 1.2], { centro: [(a + b) / 2, colmo - 1, z0], col: tono(sole * 0.94) });
    for (const [f, si] of [[0.02, sx], [0.98, dx]]) if (si) for (const s of [-1, 1]) { const p = P(1, f, 1, 0); K.tronco([p[0], colmo - 0.35, z0 - s * 0.42], [p[0] + s * 0.04, colmo + 0.62, z0 + s * 0.4], 0.05, { segs: 5 }); } // travi incrociate come nelle urne a capanna
    K.tronco([x0 - 0.3, colmo - 0.12, z0], [x1 + 0.3, colmo - 0.12, z0], 0.075);
  }
}
/** parete di rami e argilla fra due punti; alto(f) = altezza lungo la parete; dentro e fuori */
export function parete(K, x0, z0, x1, z1, alto, o = {}) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / (K.d > 0.4 ? 0.55 : 2.5))), H = typeof alto === "function" ? alto : () => alto, nx = -(z1 - z0) / L, nz = (x1 - x0) / L, y0 = o.y ?? 0, q = K.seme, vista = o.vista ?? 0, nj = K.d > 0.4 ? 3 : 1, c = o.col ?? ARGILLA;
  for (const s of [-1, 1]) for (const [a, b, mt] of vista && K.d > 0.4 ? [[0, 1 - vista, "argilla"], [1 - vista, 1, "graticcio"]] : [[0, 1, o.mat ?? "argilla"]]) {
    const P = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: nj + 1 }, (_, j) => { const f = i / n, y = y0 + H(f) * (a + (b - a) * j / nj), g = 0.06 + (mt === "argilla" ? 0.03 : 0) + 0.035 * rum(f * L * 1.1 + q, y * 1.4, s) + 0.05 * Math.max(0, 1 - (y - y0) / 0.35); return [x0 + (x1 - x0) * f + nx * s * g, y, z0 + (z1 - z0) * f + nz * s * g]; }));
    K.griglia(mt, P, (i, j) => (mt === "argilla" ? [i / n * L / 1.6, (P[i][j][1] - y0) / 1.6] : [i / n * L / 1.7, (P[i][j][1] - y0) / 1.05]), { centro: [(x0 + x1) / 2 - nx * s * 5, y0 + 1, (z0 + z1) / 2 - nz * s * 5], col: (i, j) => { const p = P[i][j]; return tono(0.84 + 0.14 * rum(p[0] * 0.8 + q, p[1], p[2] * 0.8), c); } });
  }
  if (K.d > 0.4) for (let i = 0, m = Math.max(1, Math.round(L / 1.5)); i <= m; i++) { const f = i / m, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f; K.tronco([x + nx * 0.09, y0 - (o.y ? 0 : 0.25), z + nz * 0.09], [x + nx * 0.09, y0 + H(f) + 0.02, z + nz * 0.09], 0.07, { segs: 5 }); }
}
const pavimento = (K, w, d, z = 0, c = [0.98, 0.88, 0.76]) => K.griglia("battuta", Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => [(i / 3 - 0.5) * w, 0.085 + 0.01 * rum(i, j, K.seme), z + (j / 3 - 0.5) * d])), (i, j) => [i / 3 * w / 2.4, j / 3 * d / 2.4], { centro: [0, -50, 0], col: (i, j) => tono(0.85 + 0.15 * rum(i * 2, 1, j * 2), c) });
/** pali portanti con mensola, e architrave sopra */
function pali(K, xs, z, h, r = 0.1) { for (const x of xs) { K.tronco([x, -0.5, z], [x, h, z], r); if (K.d > 0.4) for (const s of [-1, 1]) K.tronco([x, h - 0.62, z], [x + s * 0.5, h - 0.04, z], 0.05, { segs: 4 }); } K.tronco([xs[0] - 0.35, h, z], [xs.at(-1) + 0.35, h, z], 0.085); }
const passi = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
/** catasta di tronchi con le teste verso chi guarda */
function legna(K, x, z, w, h, lung, r0 = 0.12) {
  if (K.d < 0.4) { cassa(K, x, 0, z, w, h * 0.9, lung, [0.42, 0.31, 0.22]); return; }
  const n = Math.max(2, Math.floor(w / (r0 * 2.05))), righe = Math.max(1, Math.floor(h / (r0 * 1.8)));
  for (let j = 0; j < righe; j++) for (let i = 0; i < n - (j % 2); i++) { const r = r0 * (0.8 + K.r() * 0.28), X = x - w / 2 + r0 + (i + (j % 2) / 2) * r0 * 2.05, Y = r0 + j * r0 * 1.76, e = (K.r() - 0.5) * 0.16; K.tubo([[X, Y, z - lung / 2 + e], [X, Y, z + lung / 2 + e]], r, { segs: 6, col: tono(0.72 + K.r() * 0.3, [1, 0.94, 0.86]) }); }
}
/** massa di fieno o paglia, irregolare */
function fieno(K, x, z, w, d, h, vecchio = false) {
  const a = K.d > 0.4 ? 9 : 5, b = K.d > 0.4 ? 7 : 4, P = Array.from({ length: a + 1 }, (_, i) => Array.from({ length: b + 1 }, (_, j) => { const u = i / a * 2 - 1, v = j / b * 2 - 1, k = Math.max(0, 1 - Math.max(Math.abs(u) ** 5, Math.abs(v) ** 5)); return [x + u * w / 2, 0.02 + h * k ** 0.4 * (1 + 0.16 * rum(i * 0.8, j * 0.8, K.seme)), z + v * d / 2]; }));
  K.griglia(vecchio ? "paglia_vecchia" : "paglia", P, (i, j) => [i / a * w / 1.1 + P[i][j][1] * 0.5, j / b * d / 1.1 + P[i][j][1] * 0.5], { centro: [x, -9, z], col: (i, j) => tono(0.72 + 0.3 * P[i][j][1] / h * (0.9 + 0.2 * rum(i, j, 3)), [1, 1, 0.92]) });
}
const scala = (K, x, z, h, inc = 0.7) => { if (K.d < 0.4) return; for (const s of [-0.22, 0.22]) K.tronco([x + s, 0, z + inc], [x + s * 0.85, h, z], 0.035, { segs: 5 }); for (let i = 1, n = Math.round(h / 0.32); i < n; i++) { const f = i / n; K.tronco([x - 0.25, h * f, z + inc * (1 - f)], [x + 0.25, h * f, z + inc * (1 - f)], 0.024, { segs: 4 }); } };
/** vasca o tino di pietra e argilla con dentro qualcosa */
const vasca = (K, x, z, r, h, dentro, c = PIETRA) => { giro(K, x, -0.1, z, [[r * 1.08, 0], [r * 1.05, h * 0.6], [r * 1.08, h + 0.1], [r * 0.9, h + 0.12], [r * 0.86, h]], c, 14, 0.06); giro(K, x, h - 0.04, z, [[r * 0.9, 0], [0.02, 0.01]], dentro, 14, 0); };

const FATTI = {
  // ---- granaio su pali: il grano sta alto e asciutto, con dischi di pietra contro i topi
  granaio_pali(K) {
    const Y = 1.05, w = 3.3, d = 3.1; if (!K.terra) pavimento(K, 4.2, 4); // sul terreno naturale niente spiazzo: ogni palo scende fino alla sua terra
    for (const x of [-1.35, 0, 1.35]) for (const z of [-1.2, 1.2]) { K.tronco([x, (K.terra?.(x, z) ?? 0) - 0.4, z], [x, Y - 0.12, z], 0.13); giro(K, x, Y - 0.26, z, [[0.1, 0], [0.34, 0.03], [0.34, 0.1], [0.1, 0.13]], PIETRA, 10, 0.08); }
    for (const z of [-1.2, 1.2]) K.tronco([-1.95, Y - 0.05, z], [1.95, Y - 0.05, z], 0.1); const n = K.d > 0.4 ? 13 : 1; if (n > 1) for (let i = 0; i < n; i++) K.tronco([-1.85 + 3.7 * i / (n - 1), Y + 0.06, -1.85], [-1.85 + 3.7 * i / (n - 1), Y + 0.06, 1.9], 0.075, { segs: 5 }); else cassa(K, 0, Y - 0.05, 0, 3.8, 0.15, 3.7, [0.42, 0.32, 0.23]);
    K.dentro(0, 0, 0, 0, () => { const h = 1.35, y = Y + 0.12, punta = (f) => h + 1.25 * (1 - Math.abs(2 * f - 1));
      parete(K, -w / 2, -d / 2, w / 2, -d / 2, h, { y, vista: 0.35 }); parete(K, -w / 2, -d / 2, -w / 2, d / 2, punta, { y }); parete(K, w / 2, -d / 2, w / 2, d / 2, punta, { y }); parete(K, -w / 2, d / 2, -0.45, d / 2, h, { y, vista: 0.35 }); parete(K, 0.45, d / 2, w / 2, d / 2, h, { y, vista: 0.35 });
      cassa(K, 0, y, d / 2 - 0.05, 0.92, h - 0.12, 0.05, [0.5, 0.39, 0.27]); if (K.d > 0.4) { K.tronco([-0.5, y + h - 0.1, d / 2 + 0.05], [0.5, y + h - 0.1, d / 2 + 0.05], 0.06); K.tronco([-0.42, y + 0.55, d / 2 + 0.04], [0.42, y + 0.6, d / 2 + 0.04], 0.03, { segs: 4 }); } });
    tetto(K, -1.75, 1.75, 3.2, Y + 1.5, Y + 2.95, { sporge: 0.5 }); { const g = K.terra?.(0, 2.6) ?? 0; K.dentro(0, g, 0, 0, () => scala(K, 0, 1.95, Y + 0.15 - g, 0.65)); }
  },
  granaio_pali_campata(K) { // prolunga: stesso granaio, unito di fianco
    const Y = 1.05, d = 3.1; for (const x of [-1.2, 1.3]) for (const z of [-1.2, 1.2]) { K.tronco([x, -0.4, z], [x, Y - 0.12, z], 0.13); giro(K, x, Y - 0.26, z, [[0.1, 0], [0.34, 0.03], [0.34, 0.1], [0.1, 0.13]], PIETRA, 10, 0.08); }
    for (const z of [-1.2, 1.2]) K.tronco([-2.2, Y - 0.05, z], [1.95, Y - 0.05, z], 0.1); cassa(K, -0.1, Y, 0, 3.9, 0.12, 3.6, [0.45, 0.35, 0.25]);
    const h = 1.35, y = Y + 0.12; parete(K, -2.4, -d / 2, 1.65, -d / 2, h, { y, vista: 0.35 }); parete(K, -2.4, d / 2, 1.65, d / 2, h, { y, vista: 0.35 }); parete(K, 1.65, -d / 2, 1.65, d / 2, (f) => h + 1.25 * (1 - Math.abs(2 * f - 1)), { y });
    tetto(K, -2.3, 1.75, 3.2, Y + 1.5, Y + 2.95, { sporge: 0.5, sx: false });
  },
  // ---- discesa al fiume: spiazzo in alto, gradoni di tronchi verso l'acqua (+Z), tavolato in fondo e pali per legare le bestie
  discesa_fiume(K) {
    const L = [0.5, 0.4, 0.29], giu = (z) => 0.16 - Math.max(0, z - 5.4) * 0.6; pavimento(K, 5.4, 5.2, -1.1);
    for (let i = 0; i < 8; i++) { const z = 2.1 + i * 0.75, y = giu(z); cassa(K, 0, y - 1.7, z + 0.36, 3.5, 1.7, 0.72, tono(0.9 + 0.12 * K.r(), [0.55, 0.47, 0.37])); K.tronco([-1.9, y - 0.06, z], [1.9, y - 0.06, z], 0.12, { segs: 6 }); for (const s of [-1, 1]) K.tronco([s * 1.72, y - 2.6, z - 0.16], [s * 1.72, y + 0.12, z - 0.16], 0.06, { segs: 5 });
      if (K.d > 0.4) for (let k = 0; k < 3; k++) K.dentro(0, y, 0, 0, () => K.sasso(-1.4 + K.r() * 2.8, z + 0.2 + K.r() * 0.35, 0.09 + K.r() * 0.07)); }
    const Y = giu(8.1) - 0.02, n = K.d > 0.4 ? 9 : 1; // tavolato sull'acqua
    if (n > 1) for (let i = 0; i < n; i++) cassa(K, 0, Y, 8.1 + i * 0.29, 3.3 + 0.2 * K.r(), 0.07, 0.25, tono(0.85 + 0.25 * K.r(), L)); else cassa(K, 0, Y, 9.25, 3.4, 0.07, 2.6, L);
    for (const x of [-1.45, 1.45]) { K.tronco([x, Y - 0.08, 7.9], [x, Y - 0.08, 10.6], 0.09); for (const z of [8.2, 10.4]) K.tronco([x, Y - 3, z], [x, Y + (z > 9 ? 0.75 : 0.1), z], 0.1); }
    for (const x of [-2.3, 2.3]) for (const z of [-2.6, 0.6]) K.tronco([x, -0.6, z], [x, 1.1, z], 0.08); for (const x of [-2.3, 2.3]) K.tronco([x, 0.92, -2.8], [x, 0.92, 0.8], 0.05, { segs: 5 });
    if (K.d > 0.4) for (const [x, z, s] of [[-1.5, -2.4, 0.9], [-0.95, -2.7, 0.75], [1.4, -2.5, 0.85]]) orcio(K, x, z, s);
  },
  // ---- fosse granarie: bocche col collare d'argilla, chiuse da un cappello di paglia; una aperta
  fosse_granarie(K) {
    const pg = K.seme % 3 === 1 ? "paglia_vecchia" : "paglia", fr = K.seme % 3 === 1 ? "frangia_vecchia" : "frangia"; pavimento(K, 5.7, 5.7, 0, [0.96, 0.85, 0.72]);
    [[-1.45, -1.35, 1], [1.4, -1.5, 0.94], [-1.35, 1.45, 0.9], [1.5, 1.35, 0]].forEach(([x, z, g], i) => {
      giro(K, x, -0.02, z, [[1.12, 0], [1.02, 0.2], [0.82, 0.26], [0.7, 0.2], [0.66, 0.05]], [0.62, 0.5, 0.39], 16, 0.05);
      if (!g) { giro(K, x, 0.07, z, [[0.7, 0], [0.02, 0.01]], [0.09, 0.07, 0.05], 14, 0); K.tornio(x, 0.1, z, [[0.56, 0], [0.4, 0.05], [0.02, 0.1]], { mat: "tinta", col: [0.78, 0.6, 0.28], segs: 12 }); return; }
      K.tornio(x, 0.16, z, [[1.16 * g, 0], [1.02 * g, 0.3], [0.62 * g, 0.78], [0.24 * g, 1.16], [0.05, 1.3]], { mat: pg, ku: 5, kv: 1.15, segs: 22, amm: 0.07, col: tono(0.9 + 0.08 * K.r()) });
      if (K.d > 0.4) for (const [r, y, l] of [[1.16, 0.2, 0.2], [0.86, 0.68, 0.16], [0.48, 1.06, 0.13]]) K.griglia(fr, Array.from({ length: 23 }, (_, k) => { const a = k / 22 * TAU, c = Math.cos(a), v = Math.sin(a); return [[x + c * r * g, y, z + v * r * g], [x + c * (r * g + 0.09), y - l, z + v * (r * g + 0.09)]]; }), (k, j) => [k / 22 * 5 * r + i * 0.3, j ? 0.98 : 0.02], { centro: [x, y, z], chiusa: true });
      if (K.d > 0.4) K.tubo(Array.from({ length: 13 }, (_, k) => [x + Math.cos(k / 12 * TAU) * 0.2, 1.3, z + Math.sin(k / 12 * TAU) * 0.2]), 0.03, { segs: 4, tappo: false });
    });
    if (K.d > 0.4) { K.dentro(2.4, 0.05, 0.1, 0, () => orcio(K, 0, 0, 0.8)); for (let i = 0; i < 9; i++) K.dentro(0, 0.04, 0, 0, () => K.sasso(-2.6 + K.r() * 5.2, (K.r() - 0.5) * 0.8, 0.07 + K.r() * 0.08)); }
  },
  // ---- legnaia: tettoia aperta davanti, legna in cataste
  legnaia(K) { pavimento(K, 5.8, 3.8); pali(K, passi(-2.7, 2.7, 3), 1.55, 2.1); pali(K, passi(-2.7, 2.7, 3), -1.55, 2.1); parete(K, -2.7, -1.6, 2.7, -1.6, 1.5, { mat: "graticcio" }); tetto(K, -2.75, 2.75, 3.1, 2.15, 3.35); legna(K, -1.65, -0.45, 1.9, 1.55, 1.8); legna(K, 0.35, -0.45, 1.7, 1.15, 1.8, 0.1); legna(K, 2.0, -0.5, 1.15, 1.5, 1.7, 0.14); if (K.d > 0.4) { giro(K, 1.5, 0, 1.15, [[0.24, 0], [0.26, 0.42], [0.02, 0.43]], [0.5, 0.39, 0.28], 10); K.tronco([1.45, 0.42, 1.1], [1.0, 0.95, 1.3], 0.022, { segs: 4 }); } },
  legnaia_campata(K) { pavimento(K, 4, 3.8); pali(K, passi(-1.9, 1.7, 2), 1.55, 2.1); pali(K, passi(-1.9, 1.7, 2), -1.55, 2.1); parete(K, -2.2, -1.6, 1.7, -1.6, 1.5, { mat: "graticcio" }); tetto(K, -2.3, 1.75, 3.1, 2.15, 3.35, { sx: false }); legna(K, -0.9, -0.45, 1.8, 1.5, 1.8); legna(K, 0.95, -0.45, 1.5, 1.2, 1.8, 0.1); },
  // ---- fienile: alto e arioso
  fienile(K) { pavimento(K, 7.6, 5.6); for (const z of [-2.35, 2.35]) pali(K, passi(-3.6, 3.6, 3), z, 2.75, 0.12); parete(K, -3.6, -2.4, 3.6, -2.4, 1.1, { mat: "graticcio" }); parete(K, -3.65, -2.35, -3.65, 2.35, 1.1, { mat: "graticcio" }); tetto(K, -3.7, 3.7, 4.7, 2.8, 4.45, { sporge: 0.6 }); fieno(K, -0.9, -0.4, 5, 3.6, 2.25); fieno(K, 2.5, 0.2, 1.9, 2.8, 1.1, true); scala(K, 0.6, 1.5, 2.5, 0.9); },
  fienile_campata(K) { pavimento(K, 4, 5.6); for (const z of [-2.35, 2.35]) pali(K, passi(-1.8, 1.7, 1), z, 2.75, 0.12); parete(K, -2.2, -2.4, 1.7, -2.4, 1.1, { mat: "graticcio" }); tetto(K, -2.3, 1.75, 4.7, 2.8, 4.45, { sporge: 0.6, sx: false }); fieno(K, -0.2, -0.3, 3.6, 3.8, 2.1); },
  // ---- stalla dei buoi: chiusa dietro e di fianco, mangiatoia lungo il muro
  stalla_buoi(K) { const h = 2.05, t = (f) => h + 1.35 * (1 - Math.abs(2 * f - 1)); pavimento(K, 9.6, 5.8, 0, [0.86, 0.75, 0.62]); parete(K, -4.6, -2.55, 4.6, -2.55, h, { vista: 0.3 }); parete(K, -4.6, -2.55, -4.6, 2.5, t); parete(K, 4.6, -2.55, 4.6, 2.5, t); parete(K, -4.6, 2.5, -2.6, 2.5, h, { vista: 0.3 }); parete(K, 2.6, 2.5, 4.6, 2.5, h, { vista: 0.3 }); pali(K, passi(-2.6, 2.6, 2), 2.5, h + 0.06, 0.12);
    tetto(K, -4.7, 4.7, 5.1, h + 0.1, h + 1.65, { sporge: 0.6 }); if (K.d > 0.4) { for (const s of [-1, 1]) K.tronco([-4.2, 0.55 + s * 0.02, -1.75 + s * 0.28], [4.2, 0.58, -1.75 + s * 0.28], 0.07); for (const x of passi(-4, 4, 4)) K.tronco([x, 0, -1.75], [x, 0.5, -1.75], 0.09); for (const x of [-2.4, 0, 2.4]) K.tronco([x, 0.9, -2.2], [x, 1.05, 0.3], 0.06); } fieno(K, 0, -1.75, 8, 0.5, 0.75); fieno(K, 0, 0.4, 7.6, 2.6, 0.16, true); },
  stalla_buoi_campata(K) { const h = 2.05, t = (f) => h + 1.35 * (1 - Math.abs(2 * f - 1)); pavimento(K, 4.2, 5.8, 0, [0.86, 0.75, 0.62]); parete(K, -2.4, -2.55, 1.6, -2.55, h, { vista: 0.3 }); parete(K, 1.6, -2.55, 1.6, 2.5, t); parete(K, 0.2, 2.5, 1.6, 2.5, h, { vista: 0.3 }); pali(K, [-2.2, 0.2], 2.5, h + 0.06, 0.12); tetto(K, -2.3, 1.7, 5.1, h + 0.1, h + 1.65, { sporge: 0.6, sx: false }); fieno(K, -0.3, -1.75, 3.6, 0.5, 0.75); },
  // ---- stazzo: recinto di rami, riparo in fondo
  stazzo(K) { const w = 15.2, d = 11.2; if (K.d > 0.4) recinto(K, [[-w / 2, -d / 2], [-w / 2, -1], [-w / 2, d / 2 - 0.6], [-w / 2 + 0.6, d / 2], [0, d / 2], [w / 2 - 0.6, d / 2], [w / 2, d / 2 - 0.6], [w / 2, -1], [w / 2, -d / 2]], { h: 1.15, passo: 1.5, cancelli: [[0, d / 2]], aperto: true }); else for (const [a, b, c, e] of [[-1, -1, -1, 1], [1, -1, 1, 1], [-1, 1, 1, 1]]) parete(K, a * w / 2, b * d / 2, c * w / 2, e * d / 2, 1.1, { mat: "graticcio" });
    K.dentro(0, 0, -3.7, 0, () => { parete(K, -7.2, -1.75, 7.2, -1.75, 1.7, { vista: 0.4 }); parete(K, -7.2, -1.75, -7.2, 1.2, 1.7); parete(K, 7.2, -1.75, 7.2, 1.2, 1.7); pali(K, passi(-7, 7, 5), 1.6, 1.85); tetto(K, -7.3, 7.3, 3.5, 1.85, 3.0, { sporge: 0.45 }); fieno(K, 0, -0.4, 13.6, 2.4, 0.18, true); });
    fieno(K, 5.2, 2.2, 1.7, 1.4, 0.8); if (K.d > 0.4) { for (const s of [-0.24, 0.24]) K.tronco([-5.6, 0.3, 1.5 + s], [-2.4, 0.32, 1.5 + s], 0.09); cassa(K, -4, 0.02, 1.5, 3.1, 0.26, 0.44, ACQUA); } },
  // ---- fucina: tettoia alta sulla forgia di pietra e argilla
  fucina(K) { const h = 2.45; pavimento(K, 7.6, 5.6, 0, [0.7, 0.62, 0.56]); parete(K, -3.6, -2.4, 3.6, -2.4, h, { vista: 0.25 }); parete(K, -3.6, -2.4, -3.6, 0.6, (f) => h + 0.9 * f, { col: [0.8, 0.73, 0.66] }); pali(K, passi(-3.5, 3.5, 3), 2.35, h, 0.12); tetto(K, -3.7, 3.7, 4.7, h + 0.05, 4.05);
    cassa(K, -1.7, 0, -1.2, 1.9, 0.75, 1.35, PIETRA); giro(K, -1.7, 0.72, -1.2, [[0.62, 0], [0.55, 0.14], [0.36, 0.1], [0.3, 0.02]], [0.42, 0.33, 0.28], 12, 0.08); giro(K, -1.7, 0.76, -1.2, [[0.36, 0], [0.2, 0.09], [0.02, 0.11]], BRACE, 9, 0.2); giro(K, -1.7, 1.5, -1.45, [[0.95, 0], [0.7, 0.45], [0.36, 0.95], [0.3, 2.5]], [0.62, 0.5, 0.41], 12, 0.05);
    if (K.d > 0.4) { K.dentro(-3, 0.55, -1.1, 0, () => { giro(K, 0, 0, 0, [[0.05, 0], [0.4, 0.1], [0.42, 0.28], [0.05, 0.4]], CUOIO, 10, 0.05); K.tubo([[0.3, 0.2, 0], [0.75, 0.24, 0]], 0.05, { segs: 5, mat: "tinta", col: [0.5, 0.36, 0.28] }); }); giro(K, 0.4, 0, -0.5, [[0.3, 0], [0.27, 0.55], [0.02, 0.56]], [0.46, 0.35, 0.25], 10); cassa(K, 0.4, 0.55, -0.5, 0.5, 0.2, 0.24, FERRO); vasca(K, 1.6, -1.1, 0.36, 0.55, ACQUA, [0.42, 0.33, 0.25]); for (let i = 0; i < 6; i++) K.tronco([2.2 + i * 0.2, 0.9 + 0.1 * (i % 2), -2.26], [2.2 + i * 0.2, 1.75, -2.27], 0.022, { segs: 4, mat: "tinta", col: FERRO }); mucchio(K, 2.7, -1.2, 0.6, 0.42, [0.12, 0.11, 0.1]); } },
  // ---- fornace: cupola d'argilla con la bocca del fuoco; accanto la tettoia per legna e vasi. La cupola sta dov'era: da lì esce il fumo
  fornace(K) {
    pavimento(K, 7.6, 7.6); const x = -1.95, z = -0.2, c = [0.96, 0.8, 0.66];
    giro(K, x, -0.1, z, [[1.55, 0], [1.52, 0.45], [1.42, 0.62]], PIETRA, 20, 0.05);
    K.tornio(x, 0.45, z, [[1.42, 0], [1.4, 0.55], [1.18, 1.15], [0.78, 1.62], [0.42, 1.84], [0.34, 2.0], [0.24, 1.98], [0.2, 1.7]], { mat: "argilla", ku: 5, kv: 1.6, segs: 24, amm: 0.05, col: (i, j) => tono(j > 3 ? 0.62 : 0.9 + 0.1 * rum(i, j, 3), c) }); // annerita in cima dal fumo
    giro(K, x, 2.1, z, [[0.26, 0], [0.02, 0.01]], [0.05, 0.04, 0.03], 10, 0);
    K.dentro(x, 0, z + 1.35, 0, () => { for (const s of [-1, 1]) cassa(K, s * 0.42, 0, 0.25, 0.26, 0.62, 0.7, PIETRA); cassa(K, 0, 0.6, 0.25, 1.15, 0.2, 0.72, tono(0.9, PIETRA)); cassa(K, 0, 0.02, 0.3, 0.6, 0.58, 0.5, [0.05, 0.035, 0.03]); cassa(K, 0, 0.03, 0.56, 0.42, 0.14, 0.04, BRACE); });
    K.dentro(2.05, 0, -0.75, 0, () => { pali(K, [-1.45, 1.45], 1.75, 2.1); pali(K, [-1.45, 1.45], -1.75, 2.1); parete(K, -1.45, -1.8, 1.45, -1.8, 1.4, { mat: "graticcio" }); tetto(K, -1.6, 1.6, 3.5, 2.15, 3.35, { sporge: 0.45 }); legna(K, -0.55, -0.7, 1.6, 1.1, 1.7, 0.09); if (K.d > 0.4) for (let i = 0; i < 6; i++) K.dentro(0.75 + (i % 2) * 0.55, 0.06, -1.1 + (i >> 1) * 0.75, 0, () => orcio(K, 0, 0, 0.85)); });
  },
  // ---- conceria: vasche in fila, pelli tese ad asciugare
  conceria(K) { const h = 2.2; pavimento(K, 11.6, 7.4, 0, [0.84, 0.72, 0.6]); K.dentro(0, 0, -1.7, 0, () => { parete(K, -5.5, -1.75, 5.5, -1.75, h, { vista: 0.45 }); parete(K, -5.5, -1.75, -5.5, 1.5, (f) => h + 1.1 * (1 - Math.abs(2 * f - 1))); pali(K, passi(-5.4, 5.4, 4), 1.65, h); tetto(K, -5.6, 5.6, 3.5, h + 0.05, 3.5); });
    const L = [[0.34, 0.2, 0.12], [0.26, 0.16, 0.1], [0.42, 0.3, 0.2], [0.3, 0.2, 0.13]]; for (let i = 0; i < 4; i++) vasca(K, -4.2 + i * 1.75, -1.8, 0.7, 0.42, L[i]);
    for (let i = 0; i < (K.d > 0.4 ? 3 : 2); i++) { const x = -3.8 + i * 3.4, z = 2.0; for (const s of [-1.1, 1.1]) K.tronco([x + s, -0.2, z], [x + s, 2.0, z], 0.06, { segs: 5 }); K.tronco([x - 1.2, 1.95, z], [x + 1.2, 1.95, z], 0.05, { segs: 5 }); telo(K, [x - 0.95, 1.9, z + 0.04], [x - 0.08, 1.9, z + 0.04], 1.3, i % 2 ? CUOIO : PELLE); telo(K, [x + 0.1, 1.9, z + 0.04], [x + 0.95, 1.9, z + 0.04], 1.15, i % 2 ? PELLE : tono(0.8, PELLE)); }
    if (K.d > 0.4) { mucchio(K, 4.4, -1.6, 0.75, 0.6, [0.4, 0.27, 0.17]); for (let i = 0; i < 3; i++) telo(K, [4.6, 1.5 - i * 0.02, -3.2 + i * 0.12], [5.3, 1.5, -3.2 + i * 0.12], 0.9, i % 2 ? CUOIO : PELLE); } },
  // ---- carpentiere: tettoia lunga, legname dritto e trave sui cavalletti
  bottega_carpentiere(K) { const h = 2.4; pavimento(K, 9.6, 5.6, 0, [1, 0.9, 0.74]); parete(K, -4.6, -2.4, 4.6, -2.4, h, { vista: 0.35 }); parete(K, 4.6, -2.4, 4.6, 2.2, (f) => h + 1.2 * (1 - Math.abs(2 * f - 1))); pali(K, passi(-4.5, 4.5, 3), 2.35, h, 0.12); tetto(K, -4.7, 4.7, 4.7, h + 0.05, 3.95);
    legna(K, -3.6, -0.9, 1.5, 0.95, 2.6, 0.15); for (const x of [-0.9, 1.5]) for (const s of [-1, 1]) K.tronco([x, 0, -0.4 + s * 0.42], [x, 0.85, -0.4 - s * 0.14], 0.05, { segs: 5 }); K.dentro(0, 0, 0, 0, () => cassa(K, 0.3, 0.72, -0.4, 3.6, 0.24, 0.24, [0.72, 0.56, 0.38]));
    if (K.d > 0.4) { for (let i = 0; i < 7; i++) cassa(K, 2.5 + i * 0.27, 0, -2.2 + 0.03 * (i % 3), 0.22, 1.7 + 0.35 * K.r(), 0.06, tono(0.8 + K.r() * 0.3, [0.66, 0.5, 0.34])); for (let i = 0; i < 5; i++) K.tronco([-2.4 + i * 0.22, 1.1, -2.25], [-2.4 + i * 0.22, 1.65, -2.26], 0.02, { segs: 4 }); for (let i = 0; i < 9; i++) mucchio(K, -0.8 + K.r() * 2.6, 0.1 + K.r() * 0.9, 0.2, 0.05, [0.8, 0.64, 0.42]); } },
  // ---- tintoria: tini di colore e stoffe stese sotto il tetto
  tintoria(K) { const h = 2.3; pavimento(K, 9.6, 5.6, 0, [0.86, 0.76, 0.68]); parete(K, -4.6, -2.4, 4.6, -2.4, h, { vista: 0.3 }); parete(K, -4.6, -2.4, -4.6, 2.2, (f) => h + 1.2 * (1 - Math.abs(2 * f - 1))); pali(K, passi(-4.5, 4.5, 3), 2.35, h, 0.12); tetto(K, -4.7, 4.7, 4.7, h + 0.05, 3.85);
    [ROSSO, BLU, GIALLO].forEach((c, i) => vasca(K, -3 + i * 1.75, -1.1, 0.68, 0.7, c, i === 1 ? [0.6, 0.42, 0.32] : PIETRA)); if (K.d > 0.4) K.tronco([-3.1, 0.3, -1.3], [-2.4, 1.6, -0.7], 0.03, { segs: 4 });
    K.tronco([1.5, 2.0, -1.9], [1.5, 2.0, 1.9], 0.04, { segs: 5 }); K.tronco([3.1, 2.0, -1.9], [3.1, 2.0, 1.9], 0.04, { segs: 5 }); for (const [x, k] of [[1.5, 0], [3.1, 1]]) for (let i = 0; i < 3; i++) telo(K, [x, 1.98, -1.7 + i * 1.2], [x, 1.98, -0.75 + i * 1.2], 1.35, [ROSSO, LANA, BLU, GIALLO][(i + k * 2) % 4]);
    if (K.d > 0.4) for (let i = 0; i < 4; i++) orcio(K, -4 + i * 0.6, 1.2, 0.9); },
};
export const RIFATTI = Object.keys(FATTI);
/** modello finito di un edificio (o di una sua campata, con la stessa paglia della base); null = tipo non rifatto */
export function edificioModello(tipo: string, dett: number, terra?: (x: number, z: number) => number): Modello | null {
  const f = FATTI[tipo]; if (!f) return null; const b = tipo.replace("_campata", ""), K = new Costruttore(b.length * 13 + b.charCodeAt(2), dett); K.terra = terra; f(K); return K.mat;
}
