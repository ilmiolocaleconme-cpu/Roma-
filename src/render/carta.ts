// Vista lontanissima: tutto il territorio da Roma a Veio come nella prova dell'Etruria (prova-etruria/, livello "regione").
//
// Non è un'altra mappa: legge gli stessi dati dei riquadri (src/core/territorio.ts), quindi città, fiumi, boschi e campi
// stanno dove li si trova scendendo. Cambia il modo di disegnarli: rilievo accentuato, boschi e capanne ingranditi, fiumi
// e strade larghi quanto basta per vederli. Allontanandosi si sovrappone piano al gioco (nessuno stacco) e poi lo sostituisce:
// il mondo vicino non si disegna più, quindi da quassù il telefono lavora meno. Solo aspetto. Numeri [Ipotesi].
import * as THREE from "three";
import type { Territorio } from "../core/territorio";
import type { EdificiRenderer } from "./edifici";
import type { Impostori } from "./impostor";
import { telefono } from "./scena";
import { rumoreCarta } from "./texture";

/** m di distanza: da qui la carta comincia a vedersi, da qui copre tutto */
export const CARTA_DA = 3100, CARTA_PIENA = 5200;
const PASSO = telefono ? 3 : 2;            // un vertice ogni 3 o 2 quote (90 o 60 m); le ombre dei pendii restano a 30 m
const ALBERI = telefono ? 9000 : 16000;
const RILIEVO = 4;                         // quanto si accentua il rilievo dalla massima altezza
/** asse del Tevere dentro la mappa del Palatino, da nord a sud (misurato sull'acqua del gioco): unisce i due tratti del territorio */
const TEVERE_ROMA = [-1352, -660, -1240, -540, -1118, -420, -996, -300, -662, -180, -418, -60, -332, 60, -258, 180, -300, 300, -366, 420, -474, 540, -576, 660, -722, 780, -838, 900, -956, 1020, -1028, 1140, -1060, 1260, -1074, 1380];
const FOSCHIA = [0.70, 0.765, 0.80];       // colore (sRGB) dove finiscono i dati
const liscio = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

const LUCE = /* glsl */ `
uniform float uAlfa, uGiorno;
vec4 finale(vec3 r) { // stessa resa dei colori della prova dell'Etruria
  r *= 0.56 * mix(vec3(0.16, 0.20, 0.32), vec3(1.0), uGiorno);
  r = (r * (2.51 * r + 0.03)) / (r * (2.43 * r + 0.59) + 0.14);
  return vec4(pow(clamp(r, 0.0, 1.0), vec3(1.0 / 2.2)), uAlfa);
}
vec3 aria() { return vec3(${FOSCHIA.join(",")}) * mix(0.22, 1.0, uGiorno); }`;
const BORDO = /* glsl */ `float bordo(vec2 v) { vec2 z = abs(v - 0.5) * 2.0; return smoothstep(0.99, 0.91, max(z.x, z.y)); }`;

export class Carta {
  readonly scena = new THREE.Scene();
  /** 0 = non si vede, 1 = copre tutto */
  alfa = 0;
  /** di quanto è accentuato il rilievo adesso: serve ai cartelli */
  rilievo = 1;
  private u = {
    uAlfa: { value: 0 }, uGiorno: { value: 1 }, uEs: { value: 1 }, uPx: { value: 10 }, uScala: { value: 1 },
    uPendii: { value: null as THREE.Texture | null }, uTerra: { value: null as THREE.Texture | null }, uRum: { value: null as THREE.Texture | null },
    uOrig: { value: new THREE.Vector2() }, uLato: { value: new THREE.Vector2() },
  };
  private sfondo = new THREE.Color();
  private cielo = new THREE.HemisphereLight(0xdfe8f0, 0x6a5a40, 1.6);
  private sole = new THREE.DirectionalLight(0xfff0d6, 3.2);
  private case_: { im: THREE.InstancedMesh; locale: THREE.Matrix4; posti: { x: number; y: number; z: number; r: number; dx: number; dz: number }[] }[] = [];
  private scalaCase = 0;
  private pronta = false;

  constructor(private T: Territorio) {
    this.sole.position.set(-0.72, 0.56, 0.42);
    this.scena.add(this.cielo, this.sole);
  }
  /** la carta copre tutto: il mondo vicino non va disegnato */
  get piena() { return this.alfa >= 1; }

  /** prepara terreno, fiumi e strade (circa un decimo di secondo): si chiama prima che servano */
  prepara() {
    if (this.pronta) return; this.pronta = true;
    this.terreno();
    const F = this.T.dati.fiumi;
    // prima le strade, poi i fiumi; la larghezza minima è in punti dello schermo
    for (const s of this.T.dati.strade) this.nastro(s.p, 4, 2.2, [0.74, 0.62, 0.42], 2);
    const monte = F.find((f) => f.nome === "Tevere"), valle = F.find((f) => f.nome === "Tevere a valle");
    if (monte && valle) this.nastro([...monte.p, ...TEVERE_ROMA, ...valle.p], monte.larghezza, 5.5, [0.16, 0.40, 0.50], 3);
    for (const f of F) if (!(monte && valle) || (f !== monte && f !== valle)) this.nastro(f.p, f.larghezza, f.larghezza > 50 ? 5.5 : f.larghezza > 20 ? 3.6 : 2.2, [0.16, 0.40, 0.50], 3);
  }

  private terreno() {
    const { x0, z0, passo, nx, nz, copertura: c } = this.T.dati, { H, B, C, U } = this.T.griglie;
    // pendenze (metri per metro) e conche, un punto ogni 30 m
    const pen = new Uint8Array(nx * nz * 4), at = (i: number, j: number) => H[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))] / 10;
    for (let j = 0, o = 0; j < nz; j++) for (let i = 0; i < nx; i++, o += 4) {
      pen[o] = 127.5 + Math.max(-1, Math.min(1, (at(i + 1, j) - at(i - 1, j)) / (2 * passo) * 2)) * 127.5;
      pen[o + 1] = 127.5 + Math.max(-1, Math.min(1, (at(i, j + 1) - at(i, j - 1)) / (2 * passo) * 2)) * 127.5;
      pen[o + 2] = Math.max(0, Math.min(255, 200 - ((at(i - 5, j) + at(i + 5, j) + at(i, j - 5) + at(i, j + 5)) / 4 - at(i, j)) * 9));
      pen[o + 3] = Math.max(0, Math.min(255, at(i, j)));
    }
    const ter = new Uint8Array(c.nx * c.nz * 4);
    for (let k = 0; k < c.nx * c.nz; k++) { ter[k * 4] = B[k]; ter[k * 4 + 1] = C[k]; ter[k * 4 + 2] = U[k]; ter[k * 4 + 3] = 255; }
    const tex = (d: Uint8Array, w: number, h: number) => {
      const t = new THREE.DataTexture(d, w, h); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
    };
    this.u.uPendii.value = tex(pen, nx, nz); this.u.uTerra.value = tex(ter, c.nx, c.nz); this.u.uRum.value = rumoreCarta();
    this.u.uOrig.value.set(x0, z0); this.u.uLato.value.set((nx - 1) * passo, (nz - 1) * passo);

    const w = Math.floor((nx - 1) / PASSO) + 1, h = Math.floor((nz - 1) / PASSO) + 1, pos = new Float32Array(w * h * 3), idx = new Uint32Array((w - 1) * (h - 1) * 6);
    for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++) { pos[o++] = x0 + i * PASSO * passo; pos[o++] = at(i * PASSO, j * PASSO); pos[o++] = z0 + j * PASSO * passo; }
    for (let j = 0, o = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++, o += 6) { const a = j * w + i; idx.set([a, a + w, a + 1, a + 1, a + w, a + w + 1], o); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true,
      vertexShader: /* glsl */ `
uniform float uEs; uniform vec2 uOrig, uLato; varying vec2 vP, vUv;
void main() { vP = position.xz; vUv = (position.xz - uOrig) / uLato; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y * uEs, position.z, 1.0); }`,
      fragmentShader: /* glsl */ `
uniform sampler2D uPendii, uTerra, uRum; uniform float uEs; varying vec2 vP, vUv;
${LUCE}
${BORDO}
void main() {
  vec4 q = texture2D(uPendii, vUv); vec3 M = texture2D(uTerra, vUv).xyz;
  vec4 a = texture2D(uRum, vP / 2900.0), b = texture2D(uRum, vP / 790.0), c = texture2D(uRum, vP / 230.0), e = texture2D(uRum, vP / 10700.0);
  vec2 s = (q.xy * 255.0 - 127.5) / 255.0;
  vec3 n = normalize(vec3(-s.x * uEs + (b.r - b.b) * 0.16, 1.0, -s.y * uEs + (b.g - b.a) * 0.16));
  // prati: dal secco al verde, con chiazze di terra
  vec3 k = mix(vec3(0.40, 0.36, 0.155), vec3(0.235, 0.28, 0.095), smoothstep(0.35, 0.65, e.r * 0.6 + a.g * 0.4));
  k = mix(k, vec3(0.42, 0.31, 0.15), smoothstep(0.5, 0.72, a.b) * 0.5);
  // piane umide lungo i fiumi
  k = mix(k, vec3(0.15, 0.23, 0.10) * mix(0.8, 1.2, c.g), smoothstep(0.35, 0.8, M.z + (b.a - 0.5) * 0.3) * 0.75);
  k = mix(k, vec3(0.07, 0.105, 0.035) * mix(0.7, 1.35, c.r), smoothstep(0.42, 0.62, M.x + (b.r - 0.5) * 0.5) * 0.86);
  // campi a scacchi storti: grano, legumi, terra arata, maggese
  vec2 g = vec2(vP.x * 0.86 + vP.y * 0.5, -vP.x * 0.5 + vP.y * 0.86) / vec2(150.0, 105.0); g.x += fract(floor(g.y) * 0.38); vec2 f = fract(g);
  float r = fract(sin(dot(mod(floor(g), 512.0), vec2(12.9, 78.2))) * 437.5);
  vec3 t = r < 0.4 ? vec3(0.58, 0.42, 0.15) : r < 0.6 ? vec3(0.22, 0.27, 0.06) : r < 0.78 ? vec3(0.24, 0.14, 0.075) : vec3(0.36, 0.32, 0.13);
  t *= smoothstep(0.0, 0.09, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y))) * 0.5 + 0.5;
  k = mix(k, t, smoothstep(0.22, 0.5, M.y + (b.g - 0.5) * 0.3));
  k *= (0.86 + 0.28 * c.g) * mix(0.62, 1.08, q.z);
  float l = max(dot(n, normalize(vec3(-0.72, 0.56, 0.42))), 0.0);
  vec4 o = finale(k * (vec3(3.0, 2.55, 1.95) * l + vec3(0.42, 0.50, 0.62) * 0.95));
  gl_FragColor = vec4(mix(aria(), o.rgb, bordo(vUv + (b.rg - 0.5) * 0.04)), uAlfa);
}`,
    }));
    m.frustumCulled = false; m.renderOrder = 1; this.scena.add(m);
  }

  /** fiume o strada: largo almeno `px` punti dello schermo */
  private nastro(p: number[], larg: number, px: number, col: number[], ordine: number) {
    const n = p.length / 2, pos = new Float32Array(n * 6), lato = new Float32Array(n * 6), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1, y = this.T.rilievo(p[i * 2], p[i * 2 + 1]);
      for (const s of [0, 1]) { const o = i * 6 + s * 3, v = s * 2 - 1; pos.set([p[i * 2], y, p[i * 2 + 1]], o); lato.set([-dz / l * v, v, dx / l * v], o); }
      if (i) { const q = i * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aLato", new THREE.BufferAttribute(lato, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...this.u, uLarga: { value: new THREE.Vector2(larg, px) }, uCol: { value: new THREE.Vector3(...col) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
attribute vec3 aLato; uniform float uEs, uPx; uniform vec2 uLarga, uOrig, uLato; varying float v; varying vec2 vUv;
void main() { v = aLato.y; float r = max(uLarga.x, uLarga.y * uPx) * 0.5; vUv = (position.xz - uOrig) / uLato;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x + aLato.x * r, position.y * uEs, position.z + aLato.z * r, 1.0);
  gl_Position.z -= 0.004 * gl_Position.w; }`, // appena davanti al terreno, che qui ha meno punti del tracciato
      fragmentShader: /* glsl */ `
uniform vec3 uCol; varying float v; varying vec2 vUv; uniform float uAlfa, uGiorno;
${BORDO}
void main() { gl_FragColor = vec4(uCol * mix(0.25, 1.0, uGiorno), uAlfa * smoothstep(1.0, 0.55, abs(v)) * bordo(vUv)); }`,
    }));
    m.frustumCulled = false; m.renderOrder = ordine; this.scena.add(m);
  }

  /** alberi dei boschi: le stesse fotografie che il gioco usa da lontano, ingrandite */
  alberi(imp: Impostori) {
    const tipi = ["quercia_adulto", "leccio_adulto", "olmo_adulto"].map((n) => imp.foto(n)).filter((f) => f !== null);
    if (!tipi.length) return;
    const d = this.T.dati, W = (d.nx - 1) * d.passo, Z = (d.nz - 1) * d.passo, pos: number[] = [], dati: number[] = [], t = { bosco: 0, coltivo: 0, umido: 0 };
    let s = 753; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < ALBERI * 6 && pos.length < ALBERI * 3; i++) {
      const x = d.x0 + (0.06 + rnd() * 0.88) * W, z = d.z0 + (0.05 + rnd() * 0.9) * Z, q = rnd(), k = rnd();
      this.T.terra(x, z, t); if (t.bosco < 0.6) continue;
      const a = this.T.acqua(x, z); if (a && a.d < 90) continue;
      if (d.citta.some((c) => Math.hypot(c.x - x, c.z - z) < 900) || Math.hypot(x - 370, z) < 900) continue; // le città restano leggibili
      const f = tipi[Math.floor(q * tipi.length)];
      pos.push(x, this.T.rilievo(x, z), z); dati.push(f.riga, f.lato, f.cy, 0.8 + k * 0.5);
    }
    const g = new THREE.InstancedBufferGeometry(), p = new THREE.PlaneGeometry(1, 1); g.index = p.index; g.setAttribute("position", p.getAttribute("position")); g.setAttribute("uv", p.getAttribute("uv"));
    g.setAttribute("aPos", new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)); g.setAttribute("aDati", new THREE.InstancedBufferAttribute(new Float32Array(dati), 4));
    g.instanceCount = pos.length / 3;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...this.u, ...imp.atlante }, transparent: true,
      vertexShader: /* glsl */ `
attribute vec3 aPos; attribute vec4 aDati; uniform float uEs, uScala, uRighe; varying vec2 vUv; varying float vA, vT;
void main() { float s = aDati.w * uScala; vec3 c = vec3(aPos.x, aPos.y * uEs + aDati.z * s * 0.8, aPos.z);
  vec3 dx = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), su = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vA = uv.y; vT = fract(sin(dot(aPos.xz, vec2(0.129, 0.782))) * 437.5); float lato = floor(vT * 7.99);
  vUv = vec2((${imp.colonnaAlta}.0 + lato + uv.x) / ${imp.colonne}.0, (aDati.x + uv.y) / uRighe);
  gl_Position = projectionMatrix * viewMatrix * vec4(c + (dx * position.x + su * position.y) * aDati.y * s, 1.0); gl_Position.z -= 0.002 * gl_Position.w; }`,
      fragmentShader: /* glsl */ `
uniform sampler2D tAtlas; varying vec2 vUv; varying float vA, vT;
${LUCE}
void main() { vec4 t = texture2D(tAtlas, vUv); if (t.a < 0.08) discard; // soglia bassa: rimpicciolite, le foglie si mescolano al vuoto e resterebbero solo i tronchi
  gl_FragColor = finale(t.rgb / max(t.a, 0.1) * mix(vec3(0.8, 0.9, 0.8), vec3(1.15, 1.08, 0.9), vT) * mix(0.75, 1.9, smoothstep(0.15, 0.85, vA))); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 4; this.scena.add(m);
  }

  /** un mucchietto di capanne ingrandite per ogni città, coi modelli del gioco */
  async citta(ed: EdificiRenderer) {
    const tipi = ["capanna_ovale", "capanna_rettangolare", "capanna_grande"], C = [{ nome: "Roma", x: 370, z: 0 }, ...this.T.dati.citta];
    const posti: (typeof this.case_)[number]["posti"][] = [[], [], []];
    for (const c of C) {
      const n = c.nome === "Veio" ? 9 : c.nome === "Roma" ? 6 : 3;
      for (let i = 0; i < n; i++) { const a = i * 2.4, d = 9.5 * Math.sqrt(i); posti[i % 3].push({ x: c.x, z: c.z, y: this.T.rilievo(c.x, c.z), r: a * 1.7, dx: Math.cos(a) * d, dz: Math.sin(a) * d }); }
    }
    for (let k = 0; k < 3; k++) for (const p of await ed.modello(tipi[k])) {
      const o = p.material as THREE.MeshStandardMaterial, mat = new THREE.MeshLambertMaterial({ map: o.map ?? null, color: o.color, alphaTest: o.alphaTest, side: THREE.DoubleSide, transparent: true, fog: false });
      const im = new THREE.InstancedMesh(p.geometry, mat, posti[k].length); im.frustumCulled = false; im.renderOrder = 5;
      this.scena.add(im); this.case_.push({ im, locale: p.local, posti: posti[k] });
    }
    this.scalaCase = 0;
  }

  /** dist = distanza della vista; luce 0..1; altezzaPx = altezza dello schermo in punti */
  update(dist: number, fov: number, luce: number, altezzaPx: number) {
    this.alfa = liscio(CARTA_DA, CARTA_PIENA, dist);
    if (this.alfa <= 0) return;
    this.prepara();
    this.rilievo = 1 + (RILIEVO - 1) * liscio(CARTA_DA, 16000, dist);
    const u = this.u, S = Math.min(1, dist / 28000);
    u.uAlfa.value = this.alfa; u.uGiorno.value = 0.3 + 0.7 * luce; u.uEs.value = this.rilievo; // di notte resta leggibile
    u.uPx.value = 2 * dist * Math.tan(THREE.MathUtils.degToRad(fov / 2)) / altezzaPx;
    u.uScala.value = 1 + 8 * S;
    this.sfondo.setRGB(FOSCHIA[0], FOSCHIA[1], FOSCHIA[2], THREE.SRGBColorSpace);
    const b = 0.22 + 0.78 * u.uGiorno.value; this.sfondo.setRGB(FOSCHIA[0] * b, FOSCHIA[1] * b, FOSCHIA[2] * b, THREE.SRGBColorSpace);
    this.scena.background = this.piena ? this.sfondo : null; // finché è trasparente sotto c'è il gioco
    this.cielo.intensity = 3.2 * u.uGiorno.value; this.sole.intensity = 4.5 * u.uGiorno.value;
    const sc = 1 + 42 * S;
    for (const c of this.case_) (c.im.material as THREE.Material).opacity = this.alfa;
    if (Math.abs(sc - this.scalaCase) > sc * 0.01) {
      this.scalaCase = sc; const o = new THREE.Object3D(), m = new THREE.Matrix4();
      for (const c of this.case_) {
        c.posti.forEach((p, i) => { o.position.set(p.x + p.dx * sc, p.y * this.rilievo, p.z + p.dz * sc); o.rotation.set(0, p.r, 0); o.scale.setScalar(sc); o.updateMatrix(); c.im.setMatrixAt(i, m.multiplyMatrices(o.matrix, c.locale)); });
        c.im.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** disegna la carta: da sola se copre tutto, altrimenti sopra il gioco appena disegnato */
  disegna(r: THREE.WebGLRenderer, cam: THREE.Camera) {
    if (this.piena) { r.render(this.scena, cam); return; }
    const a = r.autoClear; r.autoClear = false; r.clearDepth(); r.render(this.scena, cam); r.autoClear = a;
  }
}
