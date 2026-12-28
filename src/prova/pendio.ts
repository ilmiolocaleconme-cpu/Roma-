// @ts-nocheck — geometria numerica a tuple, come poderi_geo.ts.
// PROVA VISIVA del villaggio su pendio (tappa 1): tre terrazzi con gradini, tre case con terreno intero, metà e niente,
// due capanne addossate alla roccia, il granaio su pali sul terreno naturale. Solo disegno: nessuna regola, niente nei salvataggi.
// Forme [Ipotesi]. Fondi di capanna tagliati nel tufo del Palatino: documentati; la capanna senza parete di fondo è un'ipotesi di gioco.
import * as THREE from "three";
import { AMBIENTE_LAMBERT } from "../render/alberi";
import { edificioModello, parete } from "../render/edifici_geo";
import { conFuochi } from "../render/fuochi_shader";
import { cassa } from "../render/officine_geo";
import { aiuola, albero, casaModello, catasta, cesto, Costruttore, gallina, ortoModello, panca, pollaio, recinto, rum, tettoia, tono, vaso } from "../render/poderi_geo";
import { telefono } from "../render/scena";
import { ciglio, O, TERRAZZI } from "./pendio_forma";

const D = telefono ? 0.5 : 0.8, TUFO = [0.86, 0.96, 1.1], TUFO_S = [0.68, 0.78, 0.92], TERRA = [0.8, 0.72, 0.62];
export const VISTE = [
  { nome: "Tutto", x: 630, z: -8, yaw: -2.4, dist: 84, pitch: 0.42 },
  { nome: "Con la terra", x: 634, z: -9, yaw: -1.9, dist: 30, pitch: 0.42 },
  { nome: "Nella roccia", x: 611, z: 17, yaw: -1.25, dist: 17, pitch: 0.27 },
  { nome: "Su pali", x: 622, z: 50.5, yaw: -2.5, dist: 13, pitch: 0.13 },
];

export class ProvaPendio {
  readonly group = new THREE.Group();
  private escluse = new Set<number>();
  triangoli = 0;
  constructor(private terrain, private poderi, base: string) {
    this.group.name = "prova-pendio";
    this.muri(base); this.case_();
    this.group.traverse((o) => { if (o.isMesh) { this.triangoli += o.geometry.index.count / 3; o.matrixAutoUpdate = false; o.updateMatrixWorld(true); } });
  }
  coperta(ix: number, iy: number): boolean { return this.escluse.has(iy * 65536 + ix); }
  update(cam) { this.group.visible = cam.distanceTo(new THREE.Vector3(O.x, 22, O.z)) < 1500; }

  /** terreno vero in coordinate del pendio */
  private h(u, s) { return this.terrain.heightAt(O.x - u, O.z + s); }
  /** quota su cui si cammina: sopra il ciglio la terra riportata arriva fino al muro */
  private suolo(u, s) {
    const h = this.h(u, s); for (const k of [2, 1, 0]) { const c = ciglio(k, s); if (u >= c - 0.05 && u < c + 4.1) return Math.max(h, this.h(c + 4.1, s)); } return h;
  }
  private escludi(u0, u1, s0, s1) { for (let u = u0; u <= u1; u += 1) for (let s = s0; s <= s1; s += 1) { const [x, y] = this.terrain.toGrid(O.x - u, O.z + s); this.escluse.add(y * 65536 + x); } }
  private aggiungi(mat, x = O.x, y = 0, z = O.z, rot = 0, scala = 1, extra = {}) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rot; g.scale.setScalar(scala);
    for (const [n, p] of Object.entries(mat)) { if (!p.i.length) continue; const m = new THREE.Mesh(this.poderi.geometria(p), extra[n] ?? this.poderi.materiale(n)); m.castShadow = m.receiveShadow = true; g.add(m); }
    this.group.add(g); g.updateMatrixWorld(true);
  }

  // ---------- muri, cigli, gradini, sentieri ----------
  private muri(base) {
    const K = new Costruttore(41, D), passo = telefono ? 0.7 : 0.5;
    for (let k = 0; k < 4; k++) {
      const T = TERRAZZI[Math.min(k, 2)], ss = []; for (let s = T.s0 - 7; s <= T.s1 + 7; s += passo) ss.push(s);
      const giu = (s) => this.h(ciglio(k, s) - 0.6, s), su = (s) => { const c = ciglio(k, s), a = this.h(c + 4.1, s); return k < 3 ? a : a - Math.max(0, Math.min(0.9, (this.h(c + 8.1, s) - a) / 4)) * 4.1; };
      const col = ss.map((s) => { const b = giu(s), a = Math.max(b, su(s)); return { s, c: ciglio(k, s), b, a, h: a - b }; });
      const nj = k === 3 ? (telefono ? 7 : 11) : 5, q = k * 13;
      // faccia: 0 tronchi e terra, 1 pietre a secco, 2 e 3 taglio nel tufo
      const roccia = k >= 2, P = col.map((w) => Array.from({ length: nj + 1 }, (_, j) => {
        const f = j / nj, y = w.b - 0.3 + (w.h + 0.3) * f, n = roccia ? 0.16 * rum(w.s * 0.7, y * 1.1, q) + 0.1 * rum(w.s * 2.3, y * 3.1, q) + 0.07 * (Math.floor(y * 2.2 + 0.4 * rum(w.s * 0.25, 1, q)) % 2) : 0.05 * rum(w.s * 1.4, y * 2, q), sc = roccia ? 0.1 : 0.16;
        return [-(w.c) + 0.12 + n + sc * w.h * (1 - f) * 0.6, y, w.s];
      }));
      K.griglia(k === 1 ? "muro" : k === 0 ? "terra" : "pietra", P, (i, j) => [col[i].s / 2.2, P[i][j][1] / 2.2], { centro: (i, j) => [P[i][j][0] - 5, P[i][j][1], P[i][j][2]],
        col: (i, j) => { const p = P[i][j]; if (!roccia) return tono(k ? 0.95 + 0.1 * rum(p[2] * 0.5, p[1], 2) : 0.6); const st = Math.floor(p[1] * 2.2 + 0.4 * rum(p[2] * 0.25, 1, q)) % 2, m = (0.86 + 0.16 * rum(p[2] * 0.9, p[1] * 2, q)) * (0.72 + 0.28 * Math.min(1, (p[1] - col[i].b) / 0.7)); return tono(m, st ? TUFO : TUFO_S); } });
      // cima: terra battuta che copre la salita del terreno fino al muro; sulla roccia un lastrone
      const nt = 5, C = col.map((w, i) => Array.from({ length: nt + 1 }, (_, j) => { if (k >= 2 && j === 0) return [P[i][nj][0] + 0.02, P[i][nj][1] + 0.01, w.s]; const t = j === nt ? 4.25 : j * 0.85, u = w.c + t, fine = this.h(w.c + 4.1, w.s), linea = w.a + (fine - w.a) * Math.min(1, t / 4.1), n = roccia && k === 3 ? 0.07 * rum(w.s * 0.8, t, q) : 0.015 * rum(w.s, t * 2, q); return [-u + (j ? 0 : k === 3 ? 0.14 : 0.3), Math.max(linea, j === nt ? -1 : t > 2 && k === 3 ? this.h(u, w.s) : -1) + (j === nt ? -0.03 : 0.04) + n, w.s]; }));
      K.griglia(k === 3 ? "pietra" : "battuta", C, (i, j) => [col[i].s / 2.6, C[i][j][0] / 2.6], { centro: (i, j) => [C[i][j][0], C[i][j][1] - 5, C[i][j][2]], col: (i, j) => k === 3 ? tono(0.9 + 0.2 * rum(col[i].s * 0.7, j, 3), j > 2 ? [0.6, 0.78, 0.55] : [0.9, 1.0, 1.12]) : tono((j === nt ? 0.66 : 0.8) + 0.12 * rum(col[i].s * 0.5, j * 0.7, q), TERRA) });
      for (const w of col) if (w.h > 0.2) for (let t = 0; t < 3.2; t += 1) this.escludi(w.c + t, w.c + t, w.s, w.s);
      // orlo e piede
      for (const w of col) { if (w.h < 0.3) continue; const x = -w.c + 0.12;
        if (k === 1) K.dentro(0, w.a - 0.02, 0, 0, () => K.sasso(x - 0.12 + K.r() * 0.12, w.s + K.r() * 0.2, 0.24 + K.r() * 0.1));
        if (k >= 1 && K.r() < (k === 1 ? 0.18 : 0.34)) K.dentro(0, w.b, 0, 0, () => K.sasso(x + 0.35 + K.r() * 0.5, w.s, 0.1 + K.r() * 0.2)); }
      if (k === 0) for (let i = 0; i + 4 < col.length; i += 4) { const a = col[i], b = col[i + 4]; if (a.h < 0.3 && b.h < 0.3) continue; const n = 5;
        for (let j = 0; j < n; j++) { const f = (j + 0.5) / n; K.tronco([-a.c + 0.24, a.b + a.h * f, a.s - 0.15], [-b.c + 0.24, b.b + b.h * f, b.s + 0.15], 0.115 + 0.02 * K.r(), { segs: 6 }); }
        K.tronco([-a.c + 0.42, a.b - 0.3, a.s], [-a.c + 0.36, a.a + 0.16, a.s], 0.085, { segs: 6 }); }
    }
    // gradini accostati ai muri: si sale lungo il muro
    this.scala(K, 0, 1.5, 1); this.scala(K, 1, 3.5, -1); this.scala(K, 2, -4, 1);
    // sentieri calpestati da una scala all'altra e alle porte
    const via = (pt, w = 1.1) => { const Q = []; for (let i = 0; i + 1 < pt.length; i++) { const [a, b] = [pt[i], pt[i + 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.7)); for (let j = i ? 1 : 0; j <= n; j++) Q.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]); }
      const S = Q.map((p, i) => { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(Q.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; return [-1, -0.5, 0.5, 1].map((e) => { const g = e * w / 2 * (1 + 0.25 * rum(i * 0.5, e, 7)), u = p[0] + nx * g, s = p[1] + nz * g; this.escludi(u, u, s, s); return [-u, this.suolo(u, s) + (Math.abs(e) === 1 ? 0.02 : 0.06), s]; }); });
      K.griglia("battuta", S, (i, j) => [i * 0.27, j * 0.15], { centro: (i, j) => [S[i][j][0], S[i][j][1] - 5, S[i][j][2]], n: () => [0, 1, 0], col: (i, j) => tono(j % 3 ? 0.92 : 0.74, TERRA) }); };
    via([[-13, -3], [-7, -0.5], [-6, 1.5]]); via([[-3.6, 5], [1, 4.6], [6, 6], [9.6, 8], [10, 3.8]]); via([[13.4, -0.2], [15, -0.6], [18.6, -2], [20, -4.4]]); via([[13.6, -0.5], [14.6, -8], [14.8, -20]]); via([[13.6, 1], [14.6, 6], [15, 12]]); via([[23.6, -0.4], [26, 1], [28.2, 7]]); via([[26, 1], [28, -6], [28.2, -13]]);
    const mt = new THREE.TextureLoader().load(`${base}edifici/muro_secco.jpg`); mt.colorSpace = THREE.SRGBColorSpace; mt.wrapS = mt.wrapT = THREE.RepeatWrapping; mt.anisotropy = 4;
    const muro = telefono ? new THREE.MeshLambertMaterial({ map: mt, emissiveMap: mt, vertexColors: true, emissive: new THREE.Color(1, 1, 1).multiplyScalar(AMBIENTE_LAMBERT) }) : new THREE.MeshStandardMaterial({ map: mt, vertexColors: true, roughness: 0.95 });
    muro.onBeforeCompile = (sh) => conFuochi(sh);
    this.aggiungi(K.mat, O.x, 0, O.z, 0, 1, { muro });
  }
  private scala(K, k, s0, verso) {
    const b = this.h(ciglio(k, s0) - 0.6, s0), a = this.suolo(ciglio(k, s0) + 0.5, s0), n = Math.max(3, Math.round((a - b) / 0.2)), p = 0.34, w = 1.15;
    for (let i = 0; i < n; i++) { const s = s0 - verso * (n - 0.5 - i) * p, x = -ciglio(k, s) + 0.2 + w / 2, h = (a - b) * (i + 1) / n; cassa(K, x, b - 0.25, s, w * (0.96 + K.r() * 0.08), h + 0.25, p * 1.03, tono(0.84 + K.r() * 0.14, i % 2 ? TUFO : TUFO_S), (K.r() - 0.5) * 0.03, "pietra"); }
    { const s = s0 + verso * 0.55, x = -ciglio(k, s) + 0.2 + w / 2 - 0.35; cassa(K, x, b - 0.25, s, w + 0.7, a - b + 0.28, 1.0, tono(0.85, TUFO), 0, "pietra"); } // pianerottolo
  }

  // ---------- case ----------
  private case_() {
    const casa = (forma, v, u, s, giro = 0, scala = 1) => { this.aggiungi(casaModello(forma, v, D), O.x - u, this.suolo(u, s), O.z + s, Math.PI / 2 + giro, scala); this.escludi(u - 2.4, u + 2.4, s - 3.2, s + 3.2); };
    // 1. agiata: la terra gira tutto intorno alla casa e segue il terrazzo
    casa("abside", 1, 4.6, -19, 0.08);
    { const K = new Costruttore(97, D), S = { aiuole: [] }, bordo = []; for (let s = -33; s <= -5.5; s += 2.75) bordo.push([-(ciglio(0, s) + 1.0), s]); for (let s = -5.5; s >= -33; s -= 2.75) bordo.push([-(ciglio(1, s) - 1.1), s]);
      recinto(K, bordo, { chiuso: true, h: 1.0, cancelli: [[-1.5, -5.4]], aperto: true });
      for (const [x, z, w, d, r, c] of [[0.6, -24.5, 1.7, 4.6, 0.04, "cavolo"], [-1.9, -25, 1.6, 4.4, 0.02, "cipolla"], [-5.6, -26.4, 1.6, 4.2, -0.05, "fave"], [-8.2, -26, 1.6, 4.6, 0, "rampicanti"], [1.4, -18.2, 1.5, 4.4, 0.05, "bietola"], [0.9, -11.6, 1.6, 4.4, 0.03, "cavolo"], [-7.8, -11.6, 1.6, 4.6, 0, "fave"], [-9.4, -19, 0.9, 5, 0, "erbe"]]) aiuola(K, S, x, z, w, d, r, c);
      albero(K, -8.4, -31, 3.4, 3); albero(K, -1, -30.6, 3.1, 4); albero(K, 2.4, -30.8, 2.8, 3); albero(K, -4.6, -7.6, 3.2, 4);
      pollaio(K, -4.4, -30.4, 0.4); if (D > 0.4) for (const [x, z] of [[-3, -29.2], [-2.6, -30.6], [-3.4, -28.2], [-6, -29]]) gallina(K, x, z, K.r() * 6);
      vaso(K, -1.6, -15.6, 0.9, 2); cesto(K, -1.4, -14.8, 1);
      this.alza(K); this.aggiungi(K.mat); this.escludi(-4, 11, -33, -6); }
    // 2. modesta: metà della terra, di fianco
    casa("colmo", 0, 17.6, -21, -0.06);
    { const u = 16.9, s = -9.6; const m = ortoModello(7.4, 12, "ortaggi", 12, D, [0, -9], (x, z) => this.suolo(u - x, s + z) - this.suolo(u, s)).mat; this.aggiungi(m, O.x - u, this.suolo(u, s), O.z + s); this.escludi(u - 3.6, u + 3.6, s - 6, s + 6); }
    // 3. povera: niente orto, solo lo spiazzo davanti alla porta
    casa("tonda", 2, 17.6, 14, 0.1, 0.9);
    { const K = new Costruttore(23, D); catasta(K, -17.4, 17.6, 0.2, 0.9, 5); panca(K, -14.6, 11.6, 1.5, 1.1); cesto(K, -14.6, 16.4, 1); this.alza(K); this.aggiungi(K.mat); }
    // 4. nella roccia: tre pareti, il tetto s'infila nel taglio
    this.nellaRoccia(8, 5.6, 3.5, 3); this.nellaRoccia(-13, 4.6, 3.2, 8);
    // 5. granaio su pali sul prato com'è: ogni palo cerca la sua terra
    { const u = 19, s = 41, giro = Math.PI / 2, y = Math.max(...[-1.4, 1.4].flatMap((a) => [-1.3, 1.3].map((b) => this.h(u + a, s + b))));
      this.aggiungi(edificioModello("granaio_pali", D, (x, z) => this.h(u - z, s - x) - y), O.x - u, y, O.z + s, giro); this.escludi(u - 3.5, u + 3.5, s - 3.5, s + 3.5); }
  }
  /** appoggia al suolo i pezzi disegnati in piano: ogni punto prende la quota sotto di sé */
  private alza(K) { for (const m of Object.values(K.mat)) for (let i = 0; i < m.p.length; i += 3) m.p[i + 1] += this.suolo(-m.p[i], m.p[i + 2]); }
  private nellaRoccia(s, w, d, seme) {
    const K = new Costruttore(seme, D), c = ciglio(3, s) + 0.1, y = this.h(c - 2, s), alto = 3.05, h = 1.9, col = seme % 2 ? [0.95, 0.9, 0.82] : [0.86, 0.8, 0.72], sale = (f) => alto - 0.1 + (h - alto + 0.05) * f, vecchia = seme % 2 === 0;
    parete(K, -0.3, -w / 2, d, -w / 2, sale, { col }); parete(K, -0.3, w / 2, d, w / 2, sale, { col });
    parete(K, d, -w / 2, d, -0.55, h, { col, vista: 0.3 }); parete(K, d, 0.55, d, w / 2, h, { col, vista: 0.3 });
    K.griglia("buio", [[[d - 0.6, 0, -0.6], [d - 0.6, h, -0.6]], [[d - 0.6, 0, 0.6], [d - 0.6, h, 0.6]]], (i, j) => [i, j], { n: () => [1, 0, 0] });
    for (const z of [-0.55, 0.55]) K.tronco([d + 0.03, -0.2, z], [d + 0.03, h, z], 0.085); K.tronco([d + 0.05, h - 0.08, -0.8], [d + 0.05, h - 0.08, 0.8], 0.08);
    tettoia(K, 0, 0, 0, w + 0.35, d + 0.75, alto, h - 0.05, { vecchia });
    // giunto con la roccia: pietre e argilla sopra la paglia, contro l'acqua che scende
    for (let z = -w / 2 - 0.2; z <= w / 2 + 0.2; z += 0.36) K.dentro(0, alto + 0.12, 0, 0, () => K.sasso(-0.08 + K.r() * 0.16, z, 0.2 + K.r() * 0.08));
    catasta(K, d + 0.5, -w / 2 + 0.7, Math.PI / 2, 0.8, 4); vaso(K, d + 0.5, w / 2 - 0.8, 0.9, 2); vaso(K, d + 0.8, w / 2 - 1.3, 0.7, 0);
    this.aggiungi(K.mat, O.x - c, y, O.z + s); this.escludi(c - d - 1, c, s - w / 2, s + w / 2);
  }
}

/** pulsanti della prova, in basso */
export function pannelloProva(vai: (v: (typeof VISTE)[number]) => void): void {
  const e = document.createElement("div"); e.id = "prova"; e.className = "panel"; e.setAttribute("role", "group"); e.setAttribute("aria-label", "Viste della prova");
  e.style.cssText = "position:fixed;left:80px;right:8px;bottom:max(34px,calc(env(safe-area-inset-bottom) + 26px));z-index:15;display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:5px;max-width:340px";
  for (const v of VISTE) { const b = document.createElement("button"); b.textContent = v.nome; b.style.cssText = "min-height:42px;padding:4px 9px;font-size:13px;white-space:nowrap"; b.onclick = () => vai(v); e.append(b); }
  document.body.append(e);
}
