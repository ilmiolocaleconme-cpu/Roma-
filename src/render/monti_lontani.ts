// I monti all'orizzonte: da Roma si vedono davvero i Colli Albani, i monti Tiburtini e Lucretili, il Soratte, i Sabatini.
// Stanno oltre i 9 km che il gioco disegna, quindi qui sono solo profili: altezza apparente giusta, colore che si perde nella foschia.
// Posizioni e cime vere, arrotondate [Probabile]; la forma dei crinali è inventata [Ipotesi]. Una sola maglia, ferma finché non ci si sposta.
import * as THREE from "three";

/** nome, x (m a est), z (m a sud), cima (m), mezza larghezza (m) */
const CIME: [string, number, number, number, number][] = [
  ["Monte Cavo", 19300, 15400, 949, 5200], ["Maschio delle Faete", 21000, 14200, 956, 4200], ["Tuscolo", 18500, 10100, 670, 3600], ["Artemisio", 25500, 17600, 925, 6000],
  ["Monte Gennaro", 26700, -18200, 1271, 5200], ["Lucretili", 31000, -20500, 1330, 8000], ["Monti Tiburtini", 27500, -7000, 760, 6000], ["Prenestini", 34500, 1500, 1218, 7500], ["Lepini", 42000, 30000, 1400, 11000],
  ["Soratte", 1600, -39600, 705, 2300], ["Sabini", 22000, -36000, 1100, 9000], ["Rocca Romana", -14500, -27800, 612, 4800], ["Tolfa", -47000, -29000, 616, 9000], ["Cimini", -27000, -56000, 1053, 9000],
];
const RAGGIO = 8700, N = 360, MIN = 7600;
const h1 = (a: number) => { let h = Math.imul(a | 0, 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const rum = (x: number) => { const i = Math.floor(x), t = x - i, u = t * t * (3 - 2 * t); return h1(i) * (1 - u) + h1(i + 1) * u; };

export class MontiLontani {
  readonly mesh: THREE.Mesh; private da = new THREE.Vector3(1e9, 0, 0); private pos: Float32Array; private col: Float32Array; private mat: THREE.MeshBasicMaterial;
  constructor() {
    // tre file di crinali: la più lontana dietro, più chiara
    const idx: number[] = []; this.pos = new Float32Array(3 * N * 2 * 3); this.col = new Float32Array(3 * N * 2 * 4);
    for (let f = 0; f < 3; f++) for (let i = 0; i < N; i++) { const a = (f * N + i) * 2, b = (f * N + ((i + 1) % N)) * 2; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(this.col, 4)); g.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.name = "monti lontani"; this.mesh.frustumCulled = false; this.mesh.renderOrder = -1;
  }
  /** nebbia = colore della foschia in questo momento: i monti ne sono un'ombra più scura */
  update(cam: THREE.Vector3, nebbia: THREE.Color) {
    this.mat.color.copy(nebbia); this.mesh.position.set(cam.x, 0, cam.z);
    if (Math.hypot(cam.x - this.da.x, cam.z - this.da.z) < 250 && Math.abs(cam.y - this.da.y) < 120) return;
    this.da.copy(cam); const alt = new Float32Array(3 * N), P = this.pos, C = this.col;
    for (const [, x, z, cima, largo] of CIME) {
      const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz); if (d < MIN) continue; // lì il terreno vero è già disegnato
      const f = d < 24000 ? 0 : d < 34000 ? 1 : 2, a0 = Math.atan2(dz, dx), semi = Math.atan2(largo, d), n = Math.ceil((semi / (Math.PI * 2)) * N * 1.6);
      const c0 = Math.round((a0 / (Math.PI * 2)) * N);
      for (let k = -n; k <= n; k++) {
        const i = (((c0 + k) % N) + N) % N, da = ((c0 + k) / N) * Math.PI * 2 - a0, t = Math.abs(da) / (semi * 1.5); if (t >= 1) continue;
        const forma = Math.pow(1 - t, 1.25) * (0.80 + 0.28 * rum(i * 0.31 + x) + 0.12 * rum(i * 0.9 + z)), h = cima * forma;
        alt[f * N + i] = Math.max(alt[f * N + i], cam.y + ((h - cam.y) * RAGGIO) / d - (d / 1000) ** 2 * 0.067 * (RAGGIO / d)); // curvatura della terra
      }
    }
    for (let f = 0; f < 3; f++) for (let i = 0; i < N; i++) {
      const k = (f * N + i) * 2, a = (i / N) * Math.PI * 2, r = RAGGIO + f * 60, h = alt[f * N + i], su = h > 25 ? 1 : 0, tono = 0.56 + f * 0.11;
      for (const [o, y] of [[0, -60], [1, Math.max(h, -60)]]) {
        const v = k + o; P[v * 3] = Math.cos(a) * r; P[v * 3 + 1] = y; P[v * 3 + 2] = Math.sin(a) * r;
        C[v * 4] = tono * 0.92; C[v * 4 + 1] = tono * 0.98; C[v * 4 + 2] = tono * 1.06; C[v * 4 + 3] = su * (o ? 0.85 : 0.5);
      }
    }
    for (const n of ["position", "color"]) (this.mesh.geometry.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
  }
}
