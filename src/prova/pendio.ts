// @ts-nocheck — geometria numerica a tuple, come poderi_geo.ts.
// PROVA VISIVA del villaggio su pendio (tappa 1, seconda versione dopo il «non mi piace» dell'utente del 2026-12-28).
// Regola: il prato resta com'è fin contro le costruzioni; ogni casa si prende solo il suo piccolo spiano, tagliato dietro e
// raccordato ai lati. Il bordo e le scale sono del materiale del posto: pietra dove c'è il muro di pietra, tronchi dove è terra,
// scavati dove è roccia. Il terreno vicino è rifatto più fine (0,4 m) con lo stesso materiale del gioco.
// Solo disegno. Forme [Ipotesi]; fondi di capanna tagliati nel tufo del Palatino documentati, case scavate con porta e finestra ipotesi di gioco.
import * as THREE from "three";
import { AMBIENTE_LAMBERT } from "../render/alberi";
import { edificioModello, parete } from "../render/edifici_geo";
import { conFuochi } from "../render/fuochi_shader";
import { cassa } from "../render/officine_geo";
import { aiuola, albero, casaModello, catasta, cesto, Costruttore, gallina, ortoModello, panca, pollaio, recinto, rum, tettoia, tono, vaso } from "../render/poderi_geo";
import { affiora, tintaRoccia } from "../render/roccia";
import { telefono } from "../render/scena";
import { seccoVerde, tintaPrato } from "../render/vegetazione_colore";
import { O } from "./pendio_forma";

const D = telefono ? 0.5 : 0.8, U0 = -10, U1 = 58, S0 = -52, S1 = 70, DU = 0.4, DS = telefono ? 0.8 : 0.5;
export const VISTE = [
  { nome: "Tutto", x: 616, z: 8, yaw: -0.72, dist: 112, pitch: 0.44 },
  { nome: "Case scavate", x: 604, z: 46, yaw: -1.35, dist: 31, pitch: 0.34 },
  { nome: "Porta e finestra", x: 604.5, z: 37, yaw: -1.62, dist: 15, pitch: 0.17 },
  { nome: "Dentro casa", x: 602.6, z: 39.2, yaw: -1.95, dist: 4.2, pitch: 0.08 },
  { nome: "Misto a terrazzi", x: 612, z: -28, yaw: -1.3, dist: 36, pitch: 0.4 },
  { nome: "Contro la roccia", x: 609, z: 6, yaw: -1.2, dist: 17, pitch: 0.3 },
  { nome: "Con la terra", x: 633, z: -21, yaw: -1.9, dist: 32, pitch: 0.42 },
  { nome: "Muro e scale", x: 623, z: -4, yaw: -1.9, dist: 20, pitch: 0.3 },
  { nome: "Su pali", x: 622, z: 66, yaw: -2.5, dist: 13, pitch: 0.13 },
];
const lerp = (a, b, t) => a + (b - a) * t, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), sf = (a, b, v) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const tr = [0, 0, 0], tp = [1, 1, 1];
// REGOLA (utente, 2026-12-28): la pietra delle costruzioni ha i colori della roccia che il gioco mostra lì vicino. Due soli colori di
// partenza, gli stessi del terreno: il cappellaccio grigio di tintaRoccia() e il tufo di SOIL. Verde = quello del prato nello stesso punto.
const TUFO_SUOLO = [0.62, 0.55, 0.42], mesc = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
/** pietra nel punto (sRGB). fresca 0 = parete vecchia, grigia; 1 = tagliata da poco, più vicina al tufo del suolo */
const pietra = (u, s, y, fresca = 0) => { tintaRoccia(O.x - u, O.z + s, y, false, tr); return mesc(tr, TUFO_SUOLO, 0.18 + 0.42 * fresca).map((v) => v * 1.1); };
/** la stessa pietra per il terreno, a strati */
const roccia = (u, s, y, k = 1) => { const l = Math.floor(y * 2.1 + 0.7 * rum(s * 0.22, u * 0.2, 4)); return pietra(u, s, y, 1).map((v) => v * k * (0.9 + 0.1 * (l % 2) + 0.05 * (l % 3))); };
/** colore da dare a un pezzo con la texture «pietra» perché a schermo risulti c (la texture è argilla rossastra: qui si toglie la sua tinta) */
const MEDIA = [0.63, 0.498, 0.349], suTexture = (c) => c.map((v, i) => v / MEDIA[i]);
/** prato del gioco nel punto, un po' più scuro: muschio e erba bassa */
const verde = (u, s) => { tintaPrato(seccoVerde(O.x - u + 1500, 1500 - O.z - s), tp); return [0.4 * tp[0], 0.44 * tp[1], 0.26 * tp[2]]; };
const caso = (a, b, c = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
/** roccia spaccata: strati inclinati rotti in blocchi, ognuno sporge a modo suo; crepa = 1 nella fessura */
const blocco = (s, y, seme) => {
  const yy = y + 0.05 * s + 0.14 * rum(s * 0.35, y * 0.3, seme), H = 0.62, l = Math.floor(yy / H), w = 0.75 + 0.95 * caso(l, seme), sb = s / w + caso(l, seme, 7) + 0.12 * rum(y * 1.4, l, seme), b = Math.floor(sb), h = caso(l, b, seme), fx = sb - b, fy = yy / H - l, bordo = Math.min(Math.min(fx, 1 - fx) * w, Math.min(fy, 1 - fy) * H);
  return { h, crepa: 1 - sf(0.02, 0.13, bordo), tono: 0.82 + 0.3 * caso(b, l, seme + 3) };
};

export class ProvaPendio {
  readonly group = new THREE.Group();
  private escluse = new Set<number>();
  private spiani = []; private scale_ = []; private vie = [];
  /** focolari da accendere di notte, per luci.ts */
  readonly fuochi = [];
  private grotte = [];
  triangoli = 0;
  constructor(private terrain, private poderi, base: string) {
    this.group.name = "prova-pendio";
    // quote naturali, prima di toccare la copia disegnata
    const S = terrain.state.size; this.nat0 = { gx: 1030, gy: 700, w: 60, h: 85, d: new Float32Array(60 * 85) };
    for (let y = 0; y < 85; y++) for (let x = 0; x < 60; x++) this.nat0.d[y * 60 + x] = terrain.state.height[(700 + y) * S + 1030 + x] / 100;
    const mt = new THREE.TextureLoader().load(`${base}edifici/muro_secco.jpg`); mt.colorSpace = THREE.SRGBColorSpace; mt.wrapS = mt.wrapT = THREE.RepeatWrapping; mt.anisotropy = 4;
    this.muroMat = telefono ? new THREE.MeshLambertMaterial({ map: mt, emissiveMap: mt, vertexColors: true, emissive: new THREE.Color(1, 1, 1).multiplyScalar(AMBIENTE_LAMBERT) }) : new THREE.MeshStandardMaterial({ map: mt, vertexColors: true, roughness: 0.95 });
    this.muroMat.onBeforeCompile = (sh) => conFuochi(sh);
    this.pianta(); this.suoloFine(); this.costruisci();
    this.group.traverse((o) => { if (o.isMesh) { this.triangoli += o.geometry.index.count / 3; o.matrixAutoUpdate = false; o.updateMatrixWorld(true); } });
    terrain.sopra = (x, z) => { const u = O.x - x, s = z - O.z; return u > U0 && u < U1 && s > S0 && s < S1 ? this.F(u, s) : null; };
  }
  coperta(ix: number, iy: number): boolean { return this.escluse.has(iy * 65536 + ix); }
  update(cam) { this.group.visible = cam.distanceTo(new THREE.Vector3(O.x, 22, O.z)) < 2500; }

  // ---------- forma del terreno ----------
  private n0(gx, gy) { const n = this.nat0, x = cl(gx - n.gx, 0, n.w - 1), y = cl(gy - n.gy, 0, n.h - 1); return n.d[y * n.w + x]; }
  /** terreno naturale: all'orlo identico a quello del gioco, dentro senza la rugosità della griglia */
  N(u, s) {
    const X = (O.x - u + 1500) / 2, Y = (1500 - O.z - s) / 2, x = Math.floor(X), y = Math.floor(Y), a = X - x, b = Y - y, B = (f) => (f(x, y) * (1 - a) + f(x + 1, y) * a) * (1 - b) + (f(x, y + 1) * (1 - a) + f(x + 1, y + 1) * a) * b;
    const grezzo = B((i, j) => this.n0(i, j)), o = Math.min(u - U0, U1 - u, s - S0, S1 - s), k = sf(1, 7, o); if (k <= 0) return grezzo;
    const liscio = B((i, j) => { let t = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) t += this.n0(i + p, j + q) * (p && q ? 1 : p || q ? 2 : 4); return t / 16; });
    return lerp(grezzo, liscio + 0.05 * rum(u * 0.5, s * 0.5, 3), k);
  }
  /** distanza dal bordo di uno spiano (negativa dentro), con l'orlo mosso */
  private dist(p, u, s) {
    const cu = (p.u0 + p.u1) / 2, cs = (p.s0 + p.s1) / 2, qx = Math.abs(u - cu) - ((p.u1 - p.u0) / 2 - p.r), qy = Math.abs(s - cs) - ((p.s1 - p.s0) / 2 - p.r), ax = Math.max(qx, 0), ay = Math.max(qy, 0), l = Math.hypot(ax, ay);
    return { d: l + Math.min(Math.max(qx, qy), 0) - p.r + (p.mosso ?? 0.28) * rum(u * 0.45 + p.seme, s * 0.45, p.seme), nu: l > 1e-6 ? (u < cu ? -ax : ax) / l : 0 };
  }
  F(u, s) {
    let h = this.N(u, s);
    for (const p of this.spiani) { if (u < p.u0 - 9 || u > p.u1 + 9 || s < p.s0 - 9 || s > p.s1 + 9) continue; const { d, nu } = this.dist(p, u, s), k = lerp(p.ks, nu < 0 ? p.kf : p.kb, nu * nu), g = d <= 0 ? 0 : k * d * (1 + 0.2 * rum(u * 0.8, s * 0.8, 9)); h = cl(h, p.q - g, p.q + g); }
    for (const r of this.scale_) { const du = r.b[0] - r.a[0], ds = r.b[1] - r.a[1], L2 = du * du + ds * ds, t = ((u - r.a[0]) * du + (s - r.a[1]) * ds) / L2; if (t < 0 || t > 1) continue; const e = Math.abs((u - r.a[0]) * ds - (s - r.a[1]) * du) / Math.sqrt(L2) - r.w / 2 + 0.1 * rum(u, s, 5); if (e > 5) continue; const y = lerp(r.ya, r.yb, t) - (r.tipo === "roccia" ? 0.16 : r.tipo === "pietra" ? 0.13 : 0.03), g = e <= 0 ? 0 : e * (r.tipo === "roccia" ? 3.2 : r.tipo === "pietra" ? 0.7 : 0.8); h = cl(h, y - g, y + g); }
    return h;
  }
  private pianta() {
    const p = (o) => { this.spiani.push({ r: 1.8, kf: 0.8, kb: 0.95, ks: 0.8, seme: this.spiani.length * 7 + 3, ...o }); return this.spiani.at(-1); };
    this.pA = p({ u0: 3.2, u1: 10.2, s0: -36, s1: -26, q: this.N(6, -31) + 0.05 });
    this.pB = p({ u0: 14.6, u1: 21.6, s0: -20, s1: -11.2, q: this.N(18.2, -15) + 0.05, kf: 9 });
    this.pO = p({ u0: 14.2, u1: 20.8, s0: -9.4, s1: 2, q: this.N(17.4, -4), kf: 8 });
    this.pC = p({ u0: 15.6, u1: 21.4, s0: 9.5, s1: 16.5, q: this.N(18.2, 13) });
    this.pD = p({ u0: 26.6, u1: 35.1, s0: -8.5, s1: 1, q: this.N(27, -4) - 0.1, kf: 1, kb: 8, ks: 2.4 }); this.pD.uf = 34;
    // case scavate: cortile tagliato nella roccia, la parete sta dove il taglio è alto almeno 3,6 m
    const grotta = (s0, s1, u0, meta = false) => { const s = (s0 + s1) / 2, q = this.N(u0 + 0.6, s) - 0.35; let uf = u0 + 5; while ((meta ? this.N(uf + 1.8, s) : Math.min(this.N(uf + 1.8, s0 + 1), this.N(uf + 1.8, s1 - 1))) - q < 3.5 && uf < 53) uf += 0.2; const g = p({ u0, u1: uf + 1.15, s0, s1, q, kf: 1.2, kb: 9, ks: 4, r: 1.2, mosso: 0.15 }); g.uf = uf; this.grotte.push(g); return g; };
    this.g1 = grotta(24, 34, 29); this.g2 = grotta(38, 47, 36.5); this.g1.sp = 29.3; VISTE.find((v) => v.nome === "Dentro casa").x = O.x - this.g1.uf + 0.7; this.g2.sp = 42.6;
    // gruppo misto: due terrazzi sfalsati (uno retto da pietre, uno da tronchi) e sopra un cortile nella roccia
    this.m1 = p({ u0: 17.4, u1: 24.6, s0: -47.5, s1: -37, q: this.N(20.8, -42) + 0.1, kf: 9, ks: 1, kb: 1.3 });
    this.m2 = p({ u0: 17, u1: 23.6, s0: -35.6, s1: -24, q: this.N(20.2, -30), kf: 8, ks: 1, kb: 1.2 });
    this.g3 = grotta(-46, -29.5, 30, true); this.g3.sp = -33.4;
    const sc = (tipo, a, b, w, ya, yb) => this.scale_.push({ tipo, a, b, w, ya: ya ?? this.N(...a), yb: yb ?? this.N(...b) });
    sc("pietra", [11.9, -12.6], [14.7, -12.6], 1.3, undefined, this.pB.q);
    sc("legno", [9, 6.6], [16.2, 11.6], 1.25, undefined, this.pC.q);
    sc("roccia", [21.4, -5.6], [27.2, -4.6], 1.3, undefined, this.pD.q);
    sc("legno", [21, 15.4], [29.4, 25.6], 1.2, this.pC.q, this.g1.q);
    sc("roccia", [this.g1.u0 + 1.4, 33.2], [this.g2.u0 + 1.2, 39.2], 1.35, this.g1.q, this.g2.q);
    sc("pietra", [15, -45], [17.6, -45], 1.3, undefined, this.m1.q);
    sc("legno", [13.6, -36.3], [19.4, -36.3], 1.2, undefined, (this.m1.q + this.m2.q) / 2);
    sc("roccia", [23.8, -37.4], [31.2, -38.4], 1.35, this.m1.q, this.g3.q);
    this.vie = [[[8, -11], [13.6, -17], [14.4, -27], [13.6, -36.3]], [[14.4, -27], [14.6, -40], [15, -45]], [[17.6, -45], [19.4, -43.4]], [[19.4, -36.3], [21, -37.6], [23.8, -37.4]], [[20, -36.4], [20, -34.4]], [[31.2, -38.4], [this.g3.uf - 4.4, -41]], [[31.2, -38.4], [this.g3.uf - 0.6, -33.6]],
      [[-12, 2], [-3, 3], [4, 5], [9, 6.6]], [[4, 5], [6, -4], [8, -11], [11.9, -12.6]], [[2, 3.6], [0, -12], [2.4, -24], [4, -30]], [[14.7, -12.6], [15.6, -14.6]], [[16.2, 11.6], [16.6, 13]], [[12, 8.6], [15, 5], [21.4, -5.6]], [[27.2, -4.6], [29, -3.8]], [[29.4, 25.6], [31, 28.4], [this.g1.uf - 0.6, 29.6]], [[30.4, 33.2], [31.4, 30.6]], [[this.g2.u0 + 1.2, 39.2], [this.g2.uf - 0.6, 42.4]], [[20, 15], [21, 15.4]], [[12, 8.6], [13, 30], [15, 52]]];
  }
  private calpesto(u, s) { let m = 0; for (const v of this.vie) for (let i = 0; i + 1 < v.length; i++) { const [a, b] = [v[i], v[i + 1]], du = b[0] - a[0], ds = b[1] - a[1], t = cl(((u - a[0]) * du + (s - a[1]) * ds) / (du * du + ds * ds)), d = Math.hypot(u - a[0] - du * t, s - a[1] - ds * t); m = Math.max(m, 1 - sf(0.25, 1.15, d + 0.35 * rum(u * 0.9, s * 0.9, 2))); }
    for (const r of this.scale_) if (r.tipo === "legno") { const du = r.b[0] - r.a[0], ds = r.b[1] - r.a[1], t = cl(((u - r.a[0]) * du + (s - r.a[1]) * ds) / (du * du + ds * ds)), d = Math.hypot(u - r.a[0] - du * t, s - r.a[1] - ds * t); m = Math.max(m, 1 - sf(0.4, 0.95, d)); }
    for (const r of this.scale_) if (r.tipo === "pietra") { const du = r.b[0] - r.a[0], ds = r.b[1] - r.a[1], t = cl(((u - r.a[0]) * du + (s - r.a[1]) * ds) / (du * du + ds * ds)), d = Math.hypot(u - r.a[0] - du * t, s - r.a[1] - ds * t); m = Math.max(m, 0.9 * (1 - sf(0.3, 0.75, d + 0.2 * rum(u * 1.7, s * 1.7, 6)))); }
    for (const [cu, cs, R] of [[4.2, -31, 2.6], [15.6, -15.6, 2.4], [15.9, 13, 2.2], [29.4, -3.6, 3.4], [18.4, -42.4, 2.4]]) m = Math.max(m, 0.85 * (1 - sf(R * 0.45, R * 1.15, Math.hypot((u - cu) * 1.3, s - cs) + 0.5 * rum(u, s, 8))));
    for (const g of this.grotte) if (u > g.u0 - 1 && u < g.uf + 1 && s > g.s0 - 1 && s < g.s1 + 1) m = Math.max(m, 0.9 * (1 - sf(-0.7, 0.3, this.dist(g, u, s).d)));
    return m; }

  /** superficie col materiale del terreno: P[i][j] = punto (u, s, y); tinta(i, j) = [colore sRGB, erba 1 … roccia -1] */
  private superficie(P, tinta, su = [0, 1, 0], salta = null) {
    const a = P.length, b = P[0].length, pos = [], col = [], uv = [], pr = [], ix = [];
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) { const [u, s, y] = P[i][j], x = O.x - u, z = O.z + s, [c, p] = tinta(i, j); pos.push(x, y, z); uv.push(x / 9, z / 9 + (p < 0 ? y / 9 : 0)); pr.push(p); for (const v of c) col.push(Math.pow(cl(v), 2.2)); }
    for (let i = 0; i + 1 < a; i++) for (let j = 0; j + 1 < b; j++) { if (salta?.(i, j)) continue; const A = i * b + j; ix.push(A, A + b, A + b + 1, A, A + b + 1, A + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("aPrato", new THREE.Float32BufferAttribute(pr, 1)); g.setAttribute("aBosco", new THREE.Float32BufferAttribute(new Float32Array(pr.length), 1));
    g.setIndex(ix); g.computeVertexNormals(); const n = g.getAttribute("normal").array; let v = 0; for (let i = 0; i < n.length; i += 3) v += n[i] * su[0] + n[i + 1] * su[1] + n[i + 2] * su[2];
    if (v < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.setIndex(ix); g.computeVertexNormals(); }
    const m = new THREE.Mesh(g, this.terrain.materiale); m.receiveShadow = true; m.castShadow = false; this.group.add(m); return m;
  }
  /** colore del suolo nel punto: prato come intorno, sentieri, tagli di terra e di roccia */
  private tintaSuolo(u, s, y, pend) {
    const n = this.N(u, s), x = O.x - u, z = O.z + s, pn = Math.hypot(this.N(u + 2, s) - this.N(u - 2, s), this.N(u, s + 2) - this.N(u, s - 2)) / 4;
    tintaPrato(seccoVerde(x + 1500, 1500 - z), tp); let c = [(0.47 * 0.7 + 0.62 * 0.3) * tp[0], (0.51 * 0.7 + 0.55 * 0.3) * tp[1], (0.28 * 0.7 + 0.42 * 0.3) * tp[2]], p = 1; const t = cl((y - 10) / 60) * 0.12; c = [c[0] + t, c[1] + t, c[2] + t * 0.7];
    const verso = (k, d, q) => { c = c.map((v, i) => lerp(v, d[i], k)); p = lerp(p, q, k); };
    const ro = affiora(pn, x, z, y, false), tagl = sf(0.12, 0.5, Math.abs(y - n)) * sf(0.75, 1.35, pend), dur = sf(22, 26, u + 1.5 * rum(u * 0.3, s * 0.3, 1));
    const cal = this.calpesto(u, s); verso(cal * 0.85, [0.56, 0.47, 0.35], 0);
    if (ro > 0) verso(ro, roccia(u, s, y), -1);
    if (tagl > 0) verso(tagl, dur > 0.5 ? roccia(u, s, y) : tono(0.9 + 0.2 * rum(u, s * 0.8, 6), [0.44, 0.35, 0.24]), dur > 0.5 ? -1 : 0);
    for (const g of this.grotte) { if (u < g.u0 - 2 || u > g.u1 + 2 || s < g.s0 - 2 || s > g.s1 + 2) continue; const d = this.dist(g, u, s).d; if (d < 0.6) verso(1 - sf(-0.4, 0.6, d), tono(1.0 + 0.07 * rum(u, s, 3), [0.68, 0.58, 0.42]), -0.12); }
    for (const r of this.scale_) if (r.tipo === "roccia") { const du = r.b[0] - r.a[0], ds = r.b[1] - r.a[1], q = ((u - r.a[0]) * du + (s - r.a[1]) * ds) / (du * du + ds * ds), d = Math.hypot(u - r.a[0] - du * cl(q), s - r.a[1] - ds * cl(q)); verso(1 - sf(0.8, 1.7, d), roccia(u, s, y), -1); }
    return [c, p];
  }
  private suoloFine() {
    const T = this.terrain, nu = Math.round((U1 - U0) / DU), ns = Math.round((S1 - S0) / DS), P = [], pend = (u, s) => Math.hypot(this.F(u + 0.3, s) - this.F(u - 0.3, s), this.F(u, s + 0.3) - this.F(u, s - 0.3)) / 0.6;
    for (let i = 0; i <= nu; i++) { const r = []; for (let j = 0; j <= ns; j++) { const u = U0 + i * DU, s = S0 + (S1 - S0) * j / ns, orlo = i === 0 || j === 0 || i === nu || j === ns; r.push([u, s, this.F(u, s) + (orlo ? -0.25 : 0.03)]); } P.push(r); }
    this.superficie(P, (i, j) => { const [u, s, y] = P[i][j]; return this.tintaSuolo(u, s, y, pend(u, s)); }, [0, 1, 0], (i, j) => { const u = U0 + (i + 0.5) * DU, s = S0 + (S1 - S0) * (j + 0.5) / ns; return this.grotte.some((g) => u > g.uf + 0.5 && u < g.uf + 2.1 && s > g.sp - 3.5 && s < g.sp + 1.5); }).name = "suolo-fine";
    // la griglia grossa del gioco sprofonda sotto quella fine, e l'erba non cresce su tagli, sentieri e cortili
    const X0 = 1500 + O.x, gx0 = Math.ceil((X0 - U1) / 2) + 2, gx1 = Math.floor((X0 - U0) / 2) - 2, gy0 = Math.ceil((1500 - O.z - S1) / 2) + 2, gy1 = Math.floor((1500 - O.z - S0) / 2) - 2, w = gx1 - gx0 + 1, h = gy1 - gy0 + 1, st = T.state, S = st.size;
    const q = new Int32Array(w * h), wa = new Uint16Array(w * h), ve = new Uint8Array(w * h), op = new Uint8Array(w * h), so = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const gx = gx0 + x, gy = gy0 + y, i = gy * S + gx, k = y * w + x, u = X0 - gx * 2, s = 1500 - O.z - gy * 2; let m = Infinity; for (const a of [-2, -1, 0, 1, 2]) for (const b of [-2, 0, 2]) m = Math.min(m, this.F(u + a, s + b));
      for (const g of this.grotte) if (u > g.uf - 2.1 && u < g.uf + 6.2 && s > g.sp - 5.6 && s < g.sp + 3.6) m = Math.min(m, g.q - 0.4); // sotto c'è la stanza
      q[k] = Math.round((m - 0.7) * 100); wa[k] = st.water[i]; ve[k] = st.veg[i]; op[k] = st.opera[i]; so[k] = st.soil[i];
      if (pend(u, s) > 0.85 || this.calpesto(u, s) > 0.45) this.escluse.add(gy * 65536 + gx); }
    T.patch(gx0, gy0, w, h, q, wa, ve, op, so);
  }

  // ---------- pezzi ----------
  private escludi(u0, u1, s0, s1) { for (let u = u0; u <= u1; u += 1) for (let s = s0; s <= s1; s += 1) { const [x, y] = this.terrain.toGrid(O.x - u, O.z + s); this.escluse.add(y * 65536 + x); } }
  private aggiungi(mat, x = O.x, y = 0, z = O.z, rot = 0, scala = 1) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rot; g.scale.setScalar(scala);
    for (const [n, p] of Object.entries(mat)) { if (!p.i.length) continue; const geo = this.poderi.geometria(p), nv = p.p.length / 3; if (n === "pietra") geo.setAttribute("color", new THREE.Float32BufferAttribute(p.c.map((v) => Math.pow(cl(v, 0, 2), 2.2)), 3)); // oltre 1: compensa il rosso della texture
      if (n === "roccia") { geo.setAttribute("aPrato", new THREE.Float32BufferAttribute(new Float32Array(nv).fill(-0.15), 1)); geo.setAttribute("aBosco", new THREE.Float32BufferAttribute(new Float32Array(nv), 1)); const uv = []; for (let i = 0; i < nv; i++) uv.push((p.p[i * 3] + p.p[i * 3 + 1]) / 9, (p.p[i * 3 + 2] + p.p[i * 3 + 1] * 0.7) / 9); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); }
      const m = new THREE.Mesh(geo, n === "roccia" ? this.terrain.materiale : n === "muro" ? this.muroMat : this.poderi.materiale(n)); m.castShadow = m.receiveShadow = true; g.add(m); }
    this.group.add(g); g.updateMatrixWorld(true);
  }
  private alza(K) { for (const m of Object.values(K.mat)) for (let i = 0; i < m.p.length; i += 3) m.p[i + 1] += this.F(-m.p[i], m.p[i + 2]); }

  /** sasso grigio (quello delle case è color cotto) */
  private sasso(K, x, z, r) { const m = K.m("pietra"), n = m.c.length, [X, Y, Z] = K.P([x, 0, z]), c0 = suTexture(pietra(-X, Z, Y, K.r() * 0.4)); K.sasso(x, z, r); for (let i = n; i < m.c.length; i += 3) { const t = (m.c[i] + m.c[i + 1] + m.c[i + 2]) / 3 * 1.15, c = c0; for (let k = 0; k < 3; k++) m.c[i + k] = c[k] * t; } }
  /** muro sul fronte di uno spiano, lungo il suo orlo mosso: "pietra" a secco o "legno" (tronchi coricati fra pali) */
  private fronte(K, p, tipo) {
    const cu = (p.u0 + p.u1) / 2, C = [], passo = tipo === "pietra" ? 0.45 : 0.9;
    for (let s = p.s0 + 0.3; s <= p.s1 - 0.3; s += passo) { let a = cu, b = p.u0 - 1.2; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (this.dist(p, m, s).d < 0) a = m; else b = m; } const giu = Math.min(this.F(a - 0.7, s), this.N(a - 0.5, s)); C.push({ u: a, s, b: giu, h: p.q - giu }); }
    if (tipo === "pietra") {
      const nj = 4, P = C.map((c) => Array.from({ length: nj + 2 }, (_, j) => { const f = Math.min(1, j / nj), y = c.b - 0.25 + (Math.max(0, c.h) + 0.33) * f, sc = 0.13 * c.h * (1 - f); return [-c.u + (j > nj ? -0.35 : 0.27 + sc + 0.05 * rum(c.s * 1.6, y * 2, 3)), y, c.s]; }));
      K.griglia("muro", P, (i, j) => [C[i].s / 2.4, P[i][j][1] / 2.4 + (j > nj ? 0.15 : 0)], { centro: (i, j) => [P[i][j][0] - 3, P[i][j][1] - 1.5, P[i][j][2]], col: (i, j) => tono(0.72 + 0.28 * cl((P[i][j][1] - C[i].b) / 0.5) + 0.08 * rum(i * 0.7, j, 2)) });
      for (const c of C) { if (c.h < 0.12) continue; for (let k = 0; k < 2; k++) K.dentro(0, p.q + 0.0, 0, 0, () => this.sasso(K, -c.u + 0.08 + K.r() * 0.16 - k * 0.2, c.s + (k ? 0.22 : 0) + K.r() * 0.1, 0.17 + K.r() * 0.1)); if (K.r() < 0.4) K.dentro(0, c.b - 0.03, 0, 0, () => this.sasso(K, -c.u + 0.5 + K.r() * 0.5, c.s, 0.08 + K.r() * 0.16)); }
    } else for (let i = 0; i + 2 < C.length; i += 2) { const a = C[i], b = C[i + 2], n = Math.max(1, Math.round(Math.max(a.h, b.h) / 0.23)); if (Math.max(a.h, b.h) < 0.15) continue;
      for (let j = 0; j < n; j++) K.tronco([-a.u + 0.14, p.q - 0.08 - j * 0.23, a.s - 0.2], [-b.u + 0.14, p.q - 0.08 - j * 0.23, b.s + 0.2], 0.12 + 0.02 * K.r(), { segs: 6, curva: 0.02 });
      K.tronco([-a.u + 0.36, a.b - 0.3, a.s], [-a.u + 0.3, p.q + 0.16 + K.r() * 0.12, a.s], 0.075, { segs: 6 }); }
  }
  private scala(K, r) {
    const du = r.b[0] - r.a[0], ds = r.b[1] - r.a[1], L = Math.hypot(du, ds), H = r.yb - r.ya, n = Math.max(2, Math.round(r.tipo === "legno" ? Math.max(H / 0.19, L / 1.1) : H / 0.19)), rot = Math.atan2(ds, -du), p = L / n, ripiani = []; // rot: +X locale = verso monte
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, u = lerp(r.a[0], r.b[0], t), s = lerp(r.a[1], r.b[1], t), y = r.ya + H * (i + 1) / n;
      if (r.tipo === "legno") { // tronchi di traverso, ripieno di terra battuta in piano fino al tronco dopo
        const P = (t, e) => [lerp(r.a[0], r.b[0], t) - ds / L * e, lerp(r.a[1], r.b[1], t) + du / L * e], w = r.w / 2 * (1 + K.r() * 0.1), alza = H / n, q = (t, e, y) => { const [a, b] = P(t, e); return [-a, y, b]; };
        for (let k = 0; k < (alza > 0.17 ? 2 : 1); k++) K.tronco(q(i / n, -w - 0.12, y - 0.075 - k * 0.15), q(i / n, w + 0.12, y - 0.075 - k * 0.15), 0.088 + K.r() * 0.016, { segs: 7, curva: 0.012 });
        for (const e of [-0.78, 0.78]) K.tronco(q((i - 0.11 / p) / n, w * e, y - alza - 0.25), q((i - 0.11 / p) / n, w * e, y + 0.03), 0.034, { segs: 5 });
        const righe = [0.03, 0.5, 1].map((f) => [-1.45, -1, -0.4, 0.4, 1, 1.45].map((e) => { const [u2, s2] = P((i + f) / n, e * w), orlo = Math.abs(e) > 1.2; return [u2, s2, orlo ? Math.min(this.F(u2, s2) - 0.03, y - 0.05) : y - 0.015 - (Math.abs(e) < 0.5 ? 0.02 : 0) + 0.012 * rum(u2 * 3, s2 * 3, 1)]; }));
        ripiani.push([righe, (a, b) => { const [u2, s2] = righe[a][b], e = Math.abs(b - 2.5); return [e > 2 ? [0.42, 0.42, 0.25] : tono((e > 1 ? 0.86 : 1.02) + 0.08 * rum(u2 * 2, s2 * 2, 4), [0.66, 0.55, 0.4]), e > 2 ? 0.5 : 0]; }]); continue; }
      if (r.tipo === "roccia") this.gradino(K, -u, y - 0.6, s, p * 1.12, 0.6, r.w * (0.97 + K.r() * 0.1), rot, u);
      else this.gradinoPietre(K, u, s, y, p, H / n, r.w, rot, i);
    }
    // tutti i ripiani in una sola superficie: righe in fila, saltando il passaggio fra l'uno e l'altro
    if (ripiani.length) { const R = ripiani.flatMap(([P]) => P); this.superficie(R, (i, j) => ripiani[Math.floor(i / 3)][1](i % 3, j), [0, 1, 0], (i) => i % 3 === 2); }
  }
  /** gradino di pietre raccolte sul posto (utente, 2026-12-28: «non voglio delle lastre quadrate»): pezzi di larghezza diversa accostati
   *  a giunto storto, ognuno a modo suo per altezza, sporgenza e pendenza; terra e erba nei giunti, massi affondati nel prato ai lati */
  private gradinoPietre(K, u, s, y, p, alza, w, rot, i) {
    const r = () => K.r(), va = 0.16 * (r() - 0.5), a0 = -w / 2 - 0.02 - r() * 0.16 + va, a1 = w / 2 + 0.02 + r() * 0.16 + va, m = i % 3 === 1 ? 2 : r() < 0.35 ? 4 : 3;
    const pesi = Array.from({ length: m }, () => 0.55 + r()), tot = pesi.reduce((a, b) => a + b, 0), tagli = [[a0, a0 + 0.12 * (r() - 0.5)]]; let z = a0;
    for (let k = 0; k < m; k++) { z += pesi[k] / tot * (a1 - a0); const st = k === m - 1 ? 0.12 * (r() - 0.5) : 0.4 * (r() - 0.5); tagli.push([z + st, z - st]); } // [davanti, dietro]
    K.dentro(-u, 0, s, rot, () => {
      for (let k = 0; k < m; k++) {
        const g = r() * 0.012, [f0, b0] = tagli[k], [f1, b1] = tagli[k + 1], X0 = -p * 0.5 - 0.05 - r() * 0.11, X1 = p * 0.5 + 0.02 + r() * 0.05, l = f1 - f0, gb = (r() - 0.5) * 0.09;
        // contorno a 6-8 lati: fronte spezzato e panciuto, angoli mangiati in misura diversa
        const c = [[X0 + 0.03 + r() * 0.13, f0 + g + l * r() * 0.05], [X0 - r() * 0.07, f0 + l * (0.2 + r() * 0.25)], [X0 + (r() - 0.4) * 0.1, f0 + l * (0.62 + r() * 0.2)], [X0 + 0.03 + r() * 0.13, f1 - g - l * r() * 0.05], [gb, lerp(f1, b1, 0.5) - g - r() * 0.015], [X1 - r() * 0.07, b1 - g - (b1 - b0) * r() * 0.12], [X1, lerp(b0, b1, 0.3 + r() * 0.4)], [X1 - 0.03 - r() * 0.07, b0 + g + (b1 - b0) * r() * 0.12]];
        if (l < 0.3) c.splice(2, 1); else if (r() < 0.4) c.splice(6, 1);
        this.pietraPiatta(K, c, y + (r() - 0.5) * 0.05, alza + 0.13 + r() * 0.05, u, s, [(r() - 0.5) * 0.09, (r() - 0.5) * 0.09]);
        if (k && r() < 0.6) this.ciuffo(K, X0 + 0.03 + r() * 0.1, y - alza * 0.9, f0, 0.1 + r() * 0.08); // erba nel giunto, ai piedi
      }
      // zeppe: sassetti nei vuoti fra un gradino e l'altro
      for (let k = 0; k < (telefono ? 1 : 2); k++) K.dentro(0, y - alza - 0.02, 0, 0, () => this.sasso(K, -p * 0.5 - 0.1, lerp(a0, a1, r()), 0.035 + r() * 0.035));
    });
    // massi ai lati, sul prato vero: non a ogni gradino e mai alla stessa distanza
    for (const l of [-1, 1]) { const f = r(); if (f < 0.24) continue; const grosso = f > 0.62, R = grosso ? 0.2 + r() * 0.13 : 0.09 + r() * 0.08, e = l * (w / 2 + 0.12 + R * 0.7 + r() * 0.12), dx = (r() - 0.5) * p, ct = Math.cos(rot), st = Math.sin(rot), U = u - (dx * ct - e * st), S = s + dx * st + e * ct, q = this.F(U, S);
      K.dentro(0, q - R * 0.12, 0, 0, () => this.sasso(K, -U, S, R)); if (r() < 0.7) this.ciuffo(K, -U + (r() - 0.5) * R, q - 0.02, S + l * R * 0.9, 0.13 + r() * 0.12); }
  }
  /** una pietra: contorno dato (x, z), faccia quasi piana e mossa, spigolo consumato, fianchi che rientrano sotto */
  private pietraPiatta(K, c, y, sp, u, s, inc) {
    const n = c.length, cx = c.reduce((a, q) => a + q[0], 0) / n, cz = c.reduce((a, q) => a + q[1], 0) / n, seme = K.r() * 90, G = [];
    for (let i = 0; i < n; i++) { const a = c[i], b = c[(i + 1) % n]; for (const t of telefono ? [0.2, 0.8] : [0.16, 0.5, 0.84]) G.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]); } G.push(G[0]); // angoli smussati, lati quasi dritti
    const PR = [[0.86, -sp], [1.0, -sp * 0.55], [0.975, -0.06], [0.91, -0.012], [0.55, 0], [0.003, 0.002]], orlo = 0.55 + 0.45 * K.r();
    const P = G.map(([x, z]) => PR.map(([k, h], j) => { const X = cx + (x - cx) * k, Z = cz + (z - cz) * k, on = j < 4 ? 0.045 * rum(X * 5 + seme, h * 8, Z * 6) : 0; return [X + on, y + h + inc[0] * (X - cx) + inc[1] * (Z - cz) + (j > 2 ? 0.026 * rum(X * 4.5 + seme, Z * 4.5, 1) : 0.03 * rum(X * 6, Z * 6 + seme, 2) * orlo), Z + on]; }));
    const lu = 0.84 + K.r() * 0.26, base = pietra(u, s + cz, y, 0.1 + K.r() * 0.5).map((v) => v * lu), vd = verde(u, s), mu = K.r() < 0.45 ? 0.5 : 0.18;
    K.griglia("pietra", P, (i, j) => [P[i][j][0] / 1.3 + seme, (P[i][j][2] + P[i][j][1]) / 1.3], { centro: [cx, y - sp * 0.5, cz], chiusa: true, col: (i, j) => { const [X, , Z] = P[i][j], k = [0.5, 0.72, 0.92, 1.1, 1.06, 1.04][j] * (1 + 0.1 * rum(X * 5, Z * 5, seme)), v = mu * (j < 4 ? sf(0.1, 0.6, rum(X * 3 + seme, Z * 3, 5)) : 0.25 * sf(0.3, 0.7, rum(X * 3 + seme, Z * 3, 5))); return suTexture(mesc(base, vd, v)).map((q) => q * k); } });
  }
  /** ciuffo d'erba corta, del verde del prato lì attorno */
  private ciuffo(K, x, y, z, h) { const [X, , Z] = K.P([x, y, z]), v = verde(-X, Z).map((q) => q * 3); for (let i = 0; i < 3; i++) { const a = i * 2.1 + K.r(), d = [Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35], l = Math.hypot(...d); K.foglia([x, y, z], d.map((q) => q / l), h, h * 0.9, 5, { su: [Math.sin(a), 0, -Math.cos(a)], n: [0, 1, 0], col: v }); } }
  /** gradino scavato: spigolo consumato nel mezzo, stesso materiale della roccia */
  private gradino(K, x, y, z, lung, h, w, rot, u) {
    const n = 6; K.dentro(x, y, z, rot, () => { const P = Array.from({ length: n + 1 }, (_, i) => { const f = i / n * 2 - 1, zz = f * w / 2, cavo = 0.045 * (1 - f * f), e = 0.03 * rum(i, u * 3, 2); return [[-lung / 2 - 0.02 + e, 0, zz], [-lung / 2 + e, h - 0.05 - cavo, zz], [-lung / 2 + 0.06 + e, h - cavo, zz], [lung / 2, h - cavo * 0.6, zz]]; });
      K.griglia("roccia", P, (i, j) => [i, j], { centro: [0.3, h - 1.5, 0], col: (i, j) => tono(j < 1 ? 0.6 : j === 1 ? 0.82 : 1.06 + 0.05 * rum(i, u, 3), roccia(u, z, y + h, 1)) }); });
  }

  // ---------- costruzioni ----------
  private costruisci() {
    const casa = (forma, v, u, s, y, giro = 0, scala = 1) => { this.aggiungi(casaModello(forma, v, D), O.x - u, y, O.z + s, Math.PI / 2 + giro, scala); this.escludi(u - 2.4, u + 2.4, s - 3.2, s + 3.2); };
    const K = new Costruttore(41, D); this.fronte(K, this.pB, "pietra"); this.fronte(K, this.pO, "legno"); this.fronte(K, this.m1, "pietra"); this.fronte(K, this.m2, "legno"); for (const r of this.scale_) this.scala(K, r); this.aggiungi(K.mat);
    // agiata: spiano solo sotto la casa, la terra intorno segue il prato
    casa("abside", 1, 7, -31, this.pA.q, 0.1);
    { const K = new Costruttore(97, D), S = { aiuole: [] }, B = [[-3.5, -44], [-5, -36], [-4.6, -26], [-3, -18.5], [3, -17], [9, -17.6], [12.4, -23], [13.2, -31], [12.6, -39], [9, -45], [3, -46]].map(([u, s]) => [-u, s]);
      recinto(K, B, { chiuso: true, h: 1.0, cancelli: [[2, -24.5]], aperto: true });
      for (const [u, s, w, d, r, c] of [[-1.6, -37.5, 1.7, 4.6, 0.12, "cavolo"], [1.2, -39.4, 1.6, 4.4, 0.1, "cipolla"], [-1.4, -22.4, 1.6, 3.8, -0.16, "bietola"], [4, -20.6, 1.6, 4.2, -0.1, "fave"], [7, -21.4, 1.6, 4.4, -0.06, "cavolo"], [6.6, -41.4, 1.6, 4.2, 0.08, "rampicanti"], [9.6, -40.4, 1.6, 3.8, 0.12, "fave"]]) aiuola(K, S, -u, s, w, d, r, c);
      albero(K, -11.4, -34.6, 3.3, 3); albero(K, -10.6, -26, 3.0, 4); albero(K, -3.4, -43.4, 3.1, 3); albero(K, 2.6, -30, 3.2, 4);
      pollaio(K, -8.6, -37, 0.4); for (const [x, z] of [[-6.6, -38], [-7.4, -36], [-5.6, -36.6]]) gallina(K, x, z, K.r() * 6);
      this.alza(K); this.aggiungi(K.mat); for (const [u, s] of [[-1.6, -37.5], [1.2, -39.4], [-1.4, -22.4], [4, -20.6], [7, -21.4], [6.6, -41.4], [9.6, -40.4]]) this.escludi(u - 1, u + 1, s - 2.4, s + 2.4); }
    // modesta: metà della terra di fianco, retta dai tronchi
    casa("colmo", 0, 18.3, -16, this.pB.q, -0.08);
    this.aggiungi(ortoModello(6, 10.4, "ortaggi", 12, D, [0, -9], (x, z) => this.F(17.5 - x, -3.7 + z) - this.pO.q).mat, O.x - 17.5, this.pO.q, O.z - 3.7); this.escludi(15, 20.4, -8.6, 1);
    // povera: solo lo spiazzo
    casa("tonda", 2, 18.7, 13, this.pC.q, 0.12, 0.88);
    { const K = new Costruttore(23, D); catasta(K, -17.6, 16.4, 0.2, 0.9, 5); panca(K, -15.9, 10.8, 1.5, 1.1); cesto(K, -15.4, 15, 1); this.alza(K); this.aggiungi(K.mat); }
    this.taglio(this.pD, [], 3); this.controRoccia(this.pD, -3.8, 5.4, 3.4, 3);
    this.scavata(this.g1, 29.3, 5); this.scavata(this.g2, 42.6, 8);
    // la stessa roccia spunta dal prato sopra e accanto ai tagli: così le pareti non sembrano incollate
    { const K = new Costruttore(311, D), a = this.g1.uf, b = this.g2.uf, c = this.g3.uf; [[a + 4.6, 27, 1.9, 2.8, 0.9], [a + 3.6, 21, 1.5, 2.2, 0.8], [a - 2, 20.4, 1.7, 1.3, 0.75], [b + 3.8, 45.4, 1.6, 2.6, 0.9], [b - 1, 50.4, 2.0, 1.7, 1.0], [b - 5, 52.8, 1.5, 1.2, 0.7], [38.4, -5.6, 1.7, 2.6, 0.85], [37, 3.6, 1.9, 1.5, 0.8], [32.6, 5.2, 1.3, 1.0, 0.55], [30.6, 12.6, 1.8, 1.4, 0.7], [c + 4.4, -34, 1.9, 3.0, 1.0], [c + 3.8, -42.6, 1.5, 2.2, 0.8], [c - 2.4, -26, 1.8, 1.4, 0.85], [30.2, -21.6, 1.7, 1.2, 0.65], [27.8, -14.4, 1.4, 1.1, 0.55]].forEach(([u, s, lu, ls, h], i) => { for (let k = 0; k < 3; k++) { const t = caso(i, k, 9), e = [0.85, 0.62, 0.45][k]; this.affioramento(K, u + (k ? (t - 0.5) * 1.5 * lu : 0), s + (k === 1 ? 0.85 : k ? -0.85 : 0) * ls * (0.8 + 0.4 * t), lu * e, ls * e, h * [1.15, 0.8, 0.55][k], i * 3 + k + 5); } }); this.aggiungi(K.mat); }
    // gruppo misto
    casa("angoli", 1, 21.2, -42.4, this.m1.q, 0.1);
    this.aggiungi(ortoModello(5.6, 10, "ortaggi", 31, D, [-9, 0], (x, z) => this.F(20.1 - x, -29.6 + z) - this.m2.q).mat, O.x - 20.1, this.m2.q, O.z - 29.6); this.escludi(17.4, 23, -34.4, -24.8);
    this.scavata(this.g3, this.g3.sp, 11); this.controRoccia(this.g3, -42, 5, 3.2, 14);
    { const u = 19, s = 57, y = Math.max(...[-1.4, 1.4].flatMap((a) => [-1.3, 1.3].map((b) => this.F(u + a, s + b)))); this.aggiungi(edificioModello("granaio_pali", D, (x, z) => this.F(u - z, s - x) - y), O.x - u, y, O.z + s, Math.PI / 2); }
  }
  /** capanna con tre pareti: il tetto s'infila nel taglio */
  private controRoccia(g, s, w, d, seme) {
    const K = new Costruttore(seme, D), c = g.uf + 0.02, y = g.q, alto = Math.min(3.0, this.N(c + 0.8, s) - y + 0.15), h = 1.88, col = [0.95, 0.9, 0.82], sale = (f) => lerp(alto - 0.1, h - 0.05, f);
    parete(K, -0.4, -w / 2, d, -w / 2, sale, { col }); parete(K, -0.4, w / 2, d, w / 2, sale, { col }); parete(K, d, -w / 2, d, -0.55, h, { col, vista: 0.3 }); parete(K, d, 0.55, d, w / 2, h, { col, vista: 0.3 });
    K.griglia("buio", [[[d - 0.6, 0, 0.6], [d - 0.6, h, 0.6]], [[d - 0.6, 0, -0.6], [d - 0.6, h, -0.6]]], (i, j) => [i, j], { n: () => [1, 0, 0] });
    for (const z of [-0.55, 0.55]) K.tronco([d + 0.03, -0.2, z], [d + 0.03, h, z], 0.085); K.tronco([d + 0.05, h - 0.08, -0.8], [d + 0.05, h - 0.08, 0.8], 0.08);
    tettoia(K, -0.25, 0, 0, w + 0.35, d + 1.0, alto + 0.06, h - 0.05, {});
    for (let z = -w / 2 - 0.2; z <= w / 2 + 0.2; z += 0.33) K.dentro(0, alto + 0.12, 0, 0, () => this.sasso(K, -0.42 + K.r() * 0.2, z, 0.17 + K.r() * 0.1));
    catasta(K, d + 0.5, -w / 2 + 0.7, Math.PI / 2, 0.8, 4); vaso(K, d + 0.5, w / 2 - 0.8, 0.9, 2); vaso(K, d + 0.8, w / 2 - 1.3, 0.7, 0);
    this.aggiungi(K.mat, O.x - c, y, O.z + s); this.escludi(c - d - 1, c, s - w / 2, s + w / 2);
  }
  /** casa scavata: parete di roccia con porta e finestra vere (vani profondi), tettoia sull'ingresso, cortile davanti */
  private scavata(g, sp, seme) {
    const K = new Costruttore(seme, D), q = g.q, uf = g.uf, fin = sp - 2.5, V = 0.62, porta = { a: sp - 0.55, b: sp + 0.55, giu: () => 0, su: (s) => 1.62 + 0.36 * Math.sqrt(Math.max(0, 1 - ((s - sp) / 0.55) ** 2)) }, f1 = (c, m, y0, y1) => ({ a: c - m, b: c + m, giu: () => y0, su: (s) => y1 + 0.16 * Math.sqrt(Math.max(0, 1 - ((s - c) / m) ** 2)) }), vani = [porta, f1(fin, 0.42, 0.95, 1.5)];
    if (g === this.g1) vani.push(f1(sp + 2.6, 0.3, 1.15, 1.55));
    const xf = this.taglio(g, vani, seme, porta);
    this.interni(K, g, vani, seme, sp, fin, V, xf, porta);
  }
  /** parete di roccia tagliata dietro uno spiano, coi vani aperti; il prato arriva fin sul ciglio */
  private taglio(g, vani, seme, porta = null) {
    const K = new Costruttore(seme + 60, D), q = g.q, uf = g.uf, xf = (y) => 0.1 * (y - q), vicino = (s, y) => { let d = 9; for (const v of vani) d = Math.min(d, Math.hypot(Math.max(v.a - s, 0, s - v.b), Math.max(v.giu(s) - (y - q), 0, y - q - v.su(cl(s, v.a, v.b))))); return d; };
    const pt = (s, y) => { const k = sf(0.05, 0.7, vicino(s, y)); return [uf + xf(y) - k * (0.04 + 0.24 * rum(s * 0.45, y * 0.5, seme) + 0.07 * rum(s * 2.6, y * 2.8, seme) + (() => { const b = blocco(s, y, seme); return 0.42 * b.h * (1 - 0.75 * b.crepa) - 0.12 * b.crepa; })()), s, y]; };
    // colonne: fitte nei vani, doppie sugli spigoli
    const col = []; const ss = []; for (let s = g.s0 - 1.3; s <= g.s1 + 1.3; s += telefono ? 0.27 : 0.2) if (!vani.some((v) => s > v.a - 0.05 && s < v.b + 0.05)) ss.push([s, null]); for (const v of vani) { ss.push([v.a, null], [v.b, null]); for (let i = 0; i <= 8; i++) ss.push([lerp(v.a, v.b, i / 8), v]); }
    ss.sort((x, y) => x[0] - y[0] || (x[1] ? (x[0] === x[1].a ? 1 : -1) : 0) - (y[1] ? (y[0] === y[1].a ? 1 : -1) : 0));
    for (const [s, v] of ss) { const cima = Math.max(q + 0.15, this.F(uf + 2.1, s)); col.push({ s, lo: Math.min(cima, q + (v ? v.giu(s) : 1.3)), hi: Math.min(cima, q + (v ? v.su(s) : 1.3)), cima }); }
    const A = col.map((c) => Array.from({ length: 8 }, (_, j) => pt(c.s, lerp(q - 0.3, c.lo, j / 7)))), nb = telefono ? 13 : 18, B = col.map((c) => Array.from({ length: nb + 1 }, (_, j) => pt(c.s, lerp(c.hi, c.cima, j / nb))));
    // facce piatte: ogni scheggia prende la sua luce; fessure scure
    const lontanoDaiVani = (s, y) => sf(0.05, 0.6, vicino(s, y));
    for (const P of [A, B]) this.schegge(K, P, (s, y) => { const b = blocco(s, y, seme), k = lontanoDaiVani(s, y), l = Math.floor((y + 0.05 * s) / 0.62); const lav = 1 - sf(0.5, 1.5, vicino(s, y)), alta = y - q, colata = sf(0.12, 0.5, rum(s * 1.15, y * 0.13, seme + 2)) * sf(0.6, 2.2, alta) * (1 - lav), umido = sf(0.05, 0.45, rum(s * 0.5, y * 0.55, seme + 6)), ripiano = sf(0.62, 0.95, (y + 0.05 * s) / 0.62 - l);
      let c = pietra(uf, s, y, Math.max(lav, 0.3 * b.h)).map((v) => v * [1, 0.9, 1.07][((l % 3) + 3) % 3]); c = c.map((v) => v * (1 - 0.34 * colata));
      c = mesc(c, verde(uf, s), (1 - lav) * Math.min(0.85, 0.75 * umido * (0.35 + 0.65 * ripiano) + 0.45 * b.crepa * umido + 0.4 * sf(0.9, 0.1, col[0] ? this.F(uf + 2.1, s) - y : 1)));
      return suTexture(c).map((v) => v * (0.62 + 0.38 * sf(-0.1, 0.8, alta)) * (1 - 0.55 * b.crepa * k) * lerp(1, b.tono, k) * (0.96 + 0.1 * rum(s * 4, y * 5, seme))); });
    // colpi di piccone attorno ai vani: la parete lavorata si distingue da quella naturale
    { const m = K.m("pietra"); for (let i = 0; i < (vani.length ? 130 : 0); i++) { const s = lerp(g.sp - 3.6, g.sp + 1.6, K.r()), y = q + 0.25 + K.r() * 2.1, d = vicino(s, y); if (d < 0.08 || d > 0.95) continue; const L = 0.03 + K.r() * 0.045, pende = 0.7 + K.r() * 1.1, x = -pt(s, y)[0] + 0.018, c = suTexture(pietra(uf, s, y, 1)).map((v) => v * (i % 3 ? 0.8 : 1.12)), id = [[-L, -L * pende], [-L + 0.022, -L * pende - 0.01], [L, L * pende], [L - 0.022, L * pende + 0.01]].map(([a, b]) => K.v(m, [x, y + b, s + a], [1, 0, 0], (s + a) / 2, (y + b) / 2, c)); m.i.push(id[0], id[2], id[1], id[0], id[3], id[2], id[0], id[1], id[2], id[0], id[2], id[3]); } }
    for (const v of vani) for (const [y0, y1] of [[v.su((v.a + v.b) / 2) + 0.12, 9], [0, v.giu() - 0.08]]) { const F2 = [v.a - 0.35, v.b + 0.35].map((s) => [y0, Math.min(y1, this.F(uf + 2.1, s) - q - 0.1)].map((y) => [-(uf + xf(q + y)) - 0.34, q + y, s])); if (F2[0][1][1] - F2[0][0][1] > 0.1) K.griglia("pietra", F2, (i, j) => [i, j], { centro: [-uf - 9, q + 1, v.a], col: suTexture(pietra(uf, v.a, q)).map((v) => v * 0.35) }); } // fondo dietro le fessure
    // erba nelle fessure e sul ciglio, pietrame caduto al piede
    const ciuffo = (x, y, s, h) => { for (let i = 0; i < 3; i++) { const a = K.r() * 6.283; K.foglia([x, y, s], [0.45 + 0.35 * Math.cos(a), 0.8, 0.5 * Math.sin(a)], h, h * 1.05, 7, { col: tono(0.85 + K.r() * 0.25, [0.95, 1, 0.72]), curva: 0.25 }); } };
    for (let s = g.s0 - 0.6; s < g.s1 + 0.6; s += 0.42) { const c = col.reduce((a, b) => Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a); if (c.cima - q < 0.6) continue;
      if (K.r() < 0.75) { const [u, , y] = pt(c.s, c.cima); ciuffo(-u - 0.05, y - 0.02, s, 0.3 + K.r() * 0.25); }
      for (let t = 0; t < 3; t++) { const y = q + 0.5 + K.r() * (c.cima - q - 0.7), b = blocco(s, y, seme); if (b.crepa > 0.45 && vicino(s, y) > 0.5 && K.r() < 0.55) { const [u] = pt(s, y); ciuffo(-u - 0.03, y - 0.04, s, 0.2 + K.r() * 0.2); } }
      if (K.r() < 0.2 && c.cima - q > 1.2) { const [u, , y] = pt(c.s, c.cima); this.arbusto(K, -u - 0.25, y - 0.05, s, 0.55 + K.r() * 0.5, 0.35); }
      if (K.r() < 0.13 && vicino(s, q + 2.4) > 0.8 && c.cima - q > 2.6) { const y = q + 2.2 + K.r() * (c.cima - q - 2.7), [u] = pt(s, y); this.arbusto(K, -u - 0.05, y, s, 0.4 + K.r() * 0.3, 0.9); }
      if (K.r() < 0.12 && vicino(s, q + 0.3) > 1.6) this.arbusto(K, -uf + 0.35, q - 0.02, s, 0.45 + K.r() * 0.35, 0.3);
      if (vicino(s, q + 0.3) > 1 && K.r() < 0.55) K.dentro(0, q - 0.02, 0, 0, () => this.sasso(K, -uf + 0.32 + K.r() * 0.5, s, 0.1 + K.r() * K.r() * 0.3)); }
    // cima: il prato arriva fin sul ciglio e copre il taglio
    const CM = col.map((c, i) => Array.from({ length: 6 }, (_, j) => { const u0 = B[i][nb][0], u = lerp(u0, uf + 2.6, j / 5); return [u, c.s, j ? Math.max(this.F(u, c.s) + 0.05, lerp(c.cima, this.F(uf + 2.6, c.s), j / 5) + 0.05 + 0.04 * rum(c.s, j, 2)) : c.cima]; }));
    this.superficie(CM, (i, j) => { const [u, s, y] = CM[i][j], [c, p] = this.tintaSuolo(uf + 2.6, s, this.N(uf + 2.6, s), 0.5), k = sf(0.3, 2.6, j + 0.8 * rum(s, j, 7)); const r = roccia(u, s, y, 1.05); return [r.map((v, e) => lerp(v, c[e], k)), lerp(-1, p, k)]; });
    this.aggiungi(K.mat); return xf;
  }
  /** arbusto basso: pochi rametti e foglie del gioco; fuori = quanto si sporge dalla parete */
  private arbusto(K, x, y, s, h, fuori) {
    for (let i = 0; i < 3; i++) K.tronco([x, y - 0.08, s], [x + (fuori * 0.6 + (K.r() - 0.5) * 0.5) * h, y + h * (0.5 + K.r() * 0.3), s + (K.r() - 0.5) * h * 0.9], 0.016, { segs: 3, tappo: false });
    const cella = K.r() < 0.5 ? 3 : 4, n = telefono ? 11 : 18, g = h * 0.62; for (let i = 0; i < n; i++) { const a = i * 2.4, e = Math.sqrt((i + 0.5) / n), c = [x + (fuori * 0.55 + 0.5 * e * Math.cos(a)) * h, y + h * (0.28 + 0.62 * (1 - e * 0.75) * (0.7 + 0.3 * K.r())), s + 0.6 * e * Math.sin(a) * h], d = [K.r() - 0.5, 0.4 + K.r() * 0.5, K.r() - 0.5], l = Math.hypot(...d); K.foglia([c[0] - d[0] / l * g / 2, c[1] - d[1] / l * g / 2, c[2] - d[2] / l * g / 2], d.map((v) => v / l), g, g, cella, { n: [0.45 * Math.cos(a), 0.85, 0.45 * Math.sin(a)], su: [K.r() - 0.5, K.r() - 0.5, K.r() + 0.2], col: tono(0.95 + 0.25 * (1 - e) + K.r() * 0.1) }); }
  }
  /** roccia che affiora dal prato: dorso allungato e consumato, sepolto ai bordi, col verde nelle pieghe */
  private affioramento(K, u0, s0, lu, ls, h, seme) {
    const na = telefono ? 14 : 18, nr = telefono ? 6 : 8, m = K.m("pietra"), P = [], y0 = this.F(u0, s0), rot = (caso(seme, 1) - 0.5) * 0.9, ct = Math.cos(rot), st = Math.sin(rot), gole = (u, s) => 1 - sf(0.02, 0.2, Math.abs(rum(s * 1.25 + 0.3 * rum(u, s, 2), u * 0.22, seme + 3)));
    for (let i = 0; i <= na; i++) { const a = (i % na) / na * 6.2832, w = []; for (let j = 0; j <= nr; j++) { const e = j / nr, k = e * (1 + 0.22 * rum(Math.cos(a) * 1.4, Math.sin(a) * 1.4, seme)), a1 = Math.cos(a) * lu * k, b1 = Math.sin(a) * ls * k, u = u0 + a1 * ct - b1 * st, s = s0 + a1 * st + b1 * ct, gola = gole(u, s); w.push([u, s, this.F(u, s) + h * (Math.pow(Math.max(0, 1 - e * e), 0.55) * (1 - 0.55 * gola) * (0.85 + 0.35 * rum(u * 1.3, s * 1.3, seme + 1))) - 0.14 * e]); } P.push(w); }
    const tinta = (u, s, y) => { const alto = (y - this.F(u, s)) / h, v = cl(sf(0.3, 0.0, alto) + 0.9 * gole(u, s) * sf(0.9, 0.4, alto) + 0.7 * sf(0.2, 0.45, rum(u * 0.9, s * 0.9, seme + 4))); return suTexture(mesc(pietra(u, s, y).map((c) => c * (1.08 + 0.22 * rum(s * 1.8, u * 0.5, seme)) * (1 - 0.4 * gole(u, s))), verde(u, s), v * 0.85)); };
    for (let i = 0; i < na; i++) for (let j = 0; j < nr; j++) { const q = [P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1]].map(([u, s, y]) => [-u, y, s]); for (const T of [[0, 1, 2], [0, 2, 3]]) { const [a, b, c] = T.map((k) => q[k]), e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n); if (l < 1e-5) continue; const g = n[1] < 0 ? -1 : 1; n = n.map((v) => v * g / l); const id = [a, b, c].map((v) => K.v(m, v, n, v[0] / 2.1, v[2] / 2.1, tinta(-v[0], v[2], v[1]))); m.i.push(id[0], id[g > 0 ? 1 : 2], id[g > 0 ? 2 : 1]); } }
    for (let i = 0; i < (seme % 3 ? 1 : 0); i++) { const a = K.r() * 6.28, u = u0 + Math.cos(a) * lu * 0.95, s = s0 + Math.sin(a) * ls * 0.95; this.arbusto(K, -u, this.F(u, s) - 0.03, s, 0.4 + K.r() * 0.45, 0.1); }
    this.escludi(u0 - lu * 0.8, u0 + lu * 0.8, s0 - ls * 0.8, s0 + ls * 0.8);
  }
  /** superficie a schegge: due triangoli per quadro, ognuno con la sua normale */
  private schegge(K, P, tinta) {
    const m = K.m("pietra"); for (let i = 0; i + 1 < P.length; i++) for (let j = 0; j + 1 < P[0].length; j++) { const q = [P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1]].map(([u, s, y]) => [-u, y, s]); for (const T of (i + j) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) {
      const [a, b, c] = T.map((k) => q[k]), e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n); if (l < 1e-5) continue; const g = n[0] < 0 ? -1 : 1; n = n.map((v) => v * g / l);
      const id = [a, b, c].map((v) => K.v(m, v, n, v[2] / 2.1, v[1] / 2.1, tinta(v[2], v[1]))); m.i.push(id[0], id[g > 0 ? 1 : 2], id[g > 0 ? 2 : 1]); } }
  }
  /** la stanza scavata dietro porta e finestra: focolare, letto di paglia, mensola, giare. Buia, coi colori scaldati dal fuoco. */
  private stanza(g, sp, fin, V, seme) {
    const K = new Costruttore(seme + 90, D), q = g.q, x1 = -g.uf - V - 0.02, x0 = x1 - 2.7, s0 = fin - 0.75, s1 = sp + 0.95, H = 2.15, fx = x1 - 1.35, fs = sp - 0.95, luce = (x, y, s) => { const f = Math.exp(-(((x - fx) ** 2 + (s - fs) ** 2) * 0.55 + (y - 0.3) ** 2 * 0.5)), p = Math.exp(-((x1 - x) * 0.9 + Math.max(0, Math.abs(s - sp) - 0.4) * 1.3 + y * 0.5)); return [0.62 + 0.6 * f + 0.3 * p, 0.54 + 0.38 * f + 0.34 * p, 0.45 + 0.15 * f + 0.38 * p]; };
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
    this.fuochi.push({ x: O.x + fx, y: q + 0.3, z: O.z + fs, raggioM: 3.5, fuori: false, fiaccola: true });
    this.aggiungi(K.mat);
  }
  private interni(K, g, vani, seme, sp, fin, V, xf, porta) {
    const q = g.q, uf = g.uf;
    // vani: stipiti profondi e buio in fondo
    this.stanza(g, sp, fin, V, seme);
    for (const v of vani) { const G = [], c = (v.a + v.b) / 2; G.push([v.a, v.giu()]); for (let i = 0; i <= 8; i++) { const s = lerp(v.a, v.b, i / 8); G.push([s, v.su(s)]); } G.push([v.b, v.giu()]); if (v !== porta) G.push([v.a, v.giu()]);
      const my = (v.giu() + v.su(c)) / 2, P = G.map(([s, y]) => [0, 0.5, 1].map((t) => [-(uf + xf(q + y)) - t * V + 0.02, q + y, s])); K.griglia("pietra", P, (i, j) => [i * 0.12, j * 0.18], { centro: (i, j) => [P[i][j][0], 2 * P[i][j][1] - (q + my), 2 * P[i][j][2] - c], col: (i, j) => suTexture(pietra(uf, c, q + 1, 1)).map((v) => v * [0.8, 0.62, 0.48][j]) });
      if (c > sp + 1.2) K.griglia("buio", [v.b + 0.05, v.a - 0.05].map((s) => [v.giu() - 0.05, v.su(c) + 0.05].map((y) => [-uf - V, q + y, s])), (i, j) => [i, j], { n: () => [1, 0, 0] }); }
    K.dentro(-uf, q, 0, 0, () => {
      // porta di assi socchiusa, telaio
      for (const e of [-1, 1]) K.tronco([-0.12, -0.1, sp + e * 0.5], [-0.14, 1.66, sp + e * 0.5], 0.065, { segs: 6 }); K.tronco([-0.12, 1.66, sp - 0.58], [-0.12, 1.66, sp + 0.58], 0.075, { segs: 6 });
      K.dentro(-0.02, 0.04, sp - 0.52, 1.37, () => { for (let i = 0; i < 5; i++) cassa(K, 0, 0, -0.1 - i * 0.18, 0.05, 1.56 + (i % 2) * 0.02, 0.17, tono(0.85 + K.r() * 0.3, [0.42, 0.3, 0.19])); for (const y of [0.35, 1.2]) cassa(K, 0.045, y, -0.46, 0.04, 0.1, 0.88, [0.33, 0.23, 0.15]); });
      // finestra: sbarre e sportello di assi aperto di lato
      for (const v of vani.slice(1)) { const c = (v.a + v.b) / 2, m = (v.b - v.a) / 2, y0 = v.giu(), y1 = v.su(c); for (const e of [-0.45, 0, 0.45]) K.tronco([-0.18, y0 - 0.05, c + e * m], [-0.18, y1 + 0.03, c + e * m], 0.024, { segs: 5, curva: 0 }); K.tronco([-0.02, y0 - 0.02, c - m - 0.1], [-0.02, y0 - 0.02, c + m + 0.1], 0.05, { segs: 6 }); K.dentro(0.06, y0, c - m - 0.02, 0.35, () => { for (let i = 0; i < 3; i++) cassa(K, 0, 0, -0.1 - i * 0.19, 0.04, y1 - y0, 0.18, tono(0.9 + K.r() * 0.25, [0.42, 0.3, 0.19])); }); }
      // tettoia sull'ingresso, sedile scavato, focolare, roba di casa
      tettoia(K, -0.25, sp, 0, 3.0, 2.6, 2.75, 2.12, { vecchia: seme % 2 === 0 });
      cassa(K, 0.38, -0.1, fin - 0.1, 0.5, 0.52, 1.7, suTexture(pietra(uf, fin, q, 0.9)), 0, "pietra");
      vaso(K, 0.75, sp + 1.75, 1.0, 2); vaso(K, 1.1, sp + 1.3, 0.75, 1); cesto(K, 0.6, fin - 1.3, 1); catasta(K, 0.6, sp + 3.1, Math.PI / 2, 0.8, 5);
      const fx = 3.4, fz = fin - 0.4; this.fuochi.push({ x: O.x - uf + fx, y: q + 0.12, z: O.z + fz, raggioM: 8, fuori: false }); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; this.sasso(K, fx + Math.cos(a) * 0.5, fz + Math.sin(a) * 0.5, 0.16 + K.r() * 0.05); } for (let i = 0; i < 4; i++) { const a = i * 1.6; K.tronco([fx - Math.cos(a) * 0.35, 0.05, fz - Math.sin(a) * 0.35], [fx + Math.cos(a) * 0.1, 0.24, fz + Math.sin(a) * 0.1], 0.05, { segs: 5, col: [0.35, 0.3, 0.27] }); } panca(K, 2.2, fz + 0.2, Math.PI / 2, 1.1);
    });
    this.aggiungi(K.mat); this.escludi(g.u0, uf + 1.5, g.s0, g.s1);
  }
}

/** pulsanti della prova, in basso */
export function pannelloProva(vai: (v: (typeof VISTE)[number]) => void, gente: { apri: () => void; vaiA: (chi: "Gente" | "Animali") => void } | null = null): void {
  const e = document.createElement("div"); e.id = "prova"; e.className = "panel"; e.setAttribute("role", "group"); e.setAttribute("aria-label", "Viste della prova");
  e.style.cssText = "position:fixed;left:80px;right:8px;bottom:max(34px,calc(env(safe-area-inset-bottom) + 26px));z-index:15;display:flex;gap:4px;padding:5px;overflow-x:auto;scrollbar-width:none;touch-action:pan-x";
  for (const v of VISTE) { const b = document.createElement("button"); b.textContent = v.nome; b.style.cssText = "min-height:44px;padding:4px 12px;font-size:13px;white-space:nowrap;flex:none;touch-action:pan-x"; b.onclick = () => vai(v); e.append(b); }
  if (gente) { const b = e.firstElementChild!.cloneNode() as HTMLButtonElement; b.textContent = "+ Gente e animali"; b.onclick = () => {
    for (const chi of ["Animali", "Gente"] as const) { const v = b.cloneNode() as HTMLButtonElement; v.textContent = chi; v.onclick = () => gente.vaiA(chi); e.prepend(v); }
    b.remove(); e.scrollLeft = 0; gente.apri();
  }; e.prepend(b); }
  document.body.append(e);
}
