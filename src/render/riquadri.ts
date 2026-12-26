// Il mondo oltre la mappa del Palatino, a riquadri di 3×3 km che combaciano con essa.
//
// Ogni riquadro si divide in quattro, e ogni quarto ancora in quattro, dove la telecamera è vicina: sotto gli occhi un
// punto ogni 3 m, all'orizzonte uno ogni 94 m. I pezzi più fini si preparano prima che servano, un po' per fotogramma, e
// finché non sono pronti resta quello più grosso: seguendo una strada non c'è mai un buco né un'attesa. Quelli rimasti
// lontani si buttano. Usa lo stesso materiale del terreno di gioco (terrain.ts): è un mondo solo, con una luce sola.
// Solo aspetto: qui fuori non c'è simulazione.
import * as THREE from "three";
import { LATO_RIQUADRO, Territorio, type Terra } from "../core/territorio";
import { affiora, tintaRoccia } from "./roccia";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";
import { seccoVerde, tintaPrato } from "./vegetazione_colore";

const N = 32;                        // quadretti per lato di un pezzo
const LIVELLI = telefono ? 5 : 6;    // 3000 m → 188 m (telefono) o 94 m
const VICINANZA = telefono ? 1.0 : 1.35; // un pezzo si divide se la telecamera è più vicina di lato × questo
const VISTA = 9000;                  // m: oltre è tutto foschia
const MS = telefono ? 3 : 5;         // tempo per fotogramma dedicato a preparare pezzi nuovi

interface Pezzo { x0: number; z0: number; lato: number; liv: number; mesh: THREE.Mesh | null; figli: Pezzo[] | null; visto: number; yMin: number; yMax: number }

export class Riquadri {
  readonly group = new THREE.Group();
  /** specchi d'acqua dei fiumi: seguono il livello del Tevere della simulazione */
  readonly fiumi = new THREE.Group();
  private radici = new Map<string, Pezzo>();
  private indice: THREE.BufferAttribute;
  private lavoro: { p: Pezzo; g: Generator<void> } | null = null;
  private giro = 0;
  private acqua: THREE.Material;
  private scavi: THREE.InstancedMesh[] = [];
  pezzi = 0; triangoli = 0; inAttesa = 0;

  constructor(private terrain: TerrainRenderer, private T: Territorio) {
    const g = N + 1, idx: number[] = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * g + i, b = a + 1, c = a + g, d = c + 1; idx.push(a, c, b, b, c, d); }
    // grembiule: il contorno ripetuto più in basso chiude le fessure fra pezzi di finezza diversa
    const giro = contorno(g), base = g * g;
    giro.forEach((a, t) => { const u = (t + 1) % giro.length, b = giro[u], sa = base + t, sb = base + u; idx.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa); });
    this.indice = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    this.group.add(this.fiumi);
    // stessa acqua del gioco, ma non dentro la mappa del Palatino: lì c'è già quella vera
    this.acqua = terrain.materialeAcqua.clone();
    this.acqua.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vFuori;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFuori = abs(position.xz);");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vFuori;").replace("#include <map_fragment>", `if (max(vFuori.x, vFuori.y) < ${(LATO_RIQUADRO / 2).toFixed(1)}) discard;`);
    };
    for (const f of T.dati.fiumi) this.fiumi.add(this.nastro(f.p, f.y, f.larghezza, f.q));
    this.mare(); this.sassi();
  }

  /** mare, stagni e lago: specchi piatti a pezzi di 1,5 km, solo dove c'è acqua. La spiaggia li taglia */
  private mare() {
    const T = this.T, A = T.area, L = 1500, pos: Record<string, { p: number[]; y: number }> = {};
    if (!T.lago) return;
    for (let x = A.x0; x < A.x1; x += L) for (let z = A.z0; z < A.z1; z += L) {
      let y = NaN; for (let a = 0; a <= 4 && Number.isNaN(y); a++) for (let b = 0; b <= 4; b++) { const s = T.riva(x + a * L / 4, z + b * L / 4); if (s && s.d < 40) { y = s.y; break; } }
      if (!Number.isNaN(y)) { const k = `${Math.floor(x / 12000)},${Math.floor(z / 12000)},${y}`; (pos[k] ??= { p: [], y }).p.push(x, z); } // un oggetto ogni 12 km: gli altri si scartano
    }
    for (const { p, y } of Object.values(pos)) {
      const P: number[] = [], N: number[] = [], C: number[] = [], U: number[] = [], I: number[] = [];
      for (let i = 0; i < p.length; i += 2) {
        const o = P.length / 3;
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const x = p[i] + a * L, z = p[i + 1] + b * L, s = T.riva(x, z), largo = s ? Math.min(1, Math.max(0, -s.d / 900)) : 0;
          P.push(x, y, z); N.push(0, 1, 0); U.push(x / 24, z / 24); C.push(0.035 - 0.02 * largo, 0.10 - 0.045 * largo, 0.115 - 0.02 * largo);
        }
        I.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
      const g = new THREE.BufferGeometry();
      for (const [nome, d, k] of [["position", P, 3], ["normal", N, 3], ["color", C, 3], ["uv", U, 2]] as const) g.setAttribute(nome, new THREE.Float32BufferAttribute(d, k));
      g.setIndex(I); const m = new THREE.Mesh(g, this.acqua); m.renderOrder = 1; m.receiveShadow = !telefono; m.name = "mare"; this.group.add(m);
    }
  }

  /** blocchi di roccia e minerale intorno agli scavi [Ipotesi]; da lontano non si disegnano */
  private sassi() {
    const geo = new THREE.IcosahedronGeometry(1, 0), mat = new THREE.MeshLambertMaterial({ flatShading: true }), o = new THREE.Object3D(), c = new THREE.Color();
    this.T.miniere.forEach((m, k) => {
      const n = 150, im = new THREE.InstancedMesh(geo, mat, n);
      for (let i = 0; i < n; i++) {
        const a = i * 2.39996 + k, d = 8 + Math.sqrt(i / n) * 92, x = m.x + Math.cos(a) * d, z = m.z + Math.sin(a) * d, s = 0.35 + ((i * 37) % 11) / 11 * (i % 9 ? 0.8 : 2.2);
        o.position.set(x, this.T.quota(x, z) + s * 0.25, z); o.rotation.set(i, i * 1.7, 0); o.scale.set(s * 1.2, s * 0.8, s); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
        im.setColorAt(i, i % 3 ? c.setRGB(0.36, 0.32, 0.27) : m.tipo === "ferro" ? c.setRGB(0.36, 0.15, 0.07) : c.setRGB(0.12, 0.30, 0.22));
      }
      im.computeBoundingSphere(); im.castShadow = !telefono; im.receiveShadow = !telefono; this.scavi.push(im); this.group.add(im);
    });
  }

  /** livello del Tevere rispetto a quello di partenza (m) */
  livello(dy: number) {
    this.T.dati.fiumi.forEach((f, i) => {
      const m = this.fiumi.children[i];
      if (f.nome === "Tevere alla foce") m.scale.y = Math.max(0.1, 1 + dy / f.y[0]); // la piena si spegne arrivando al mare
      else if (f.nome.startsWith("Tevere")) m.position.y = dy;
    });
  }

  update(cam: THREE.Vector3) {
    this.giro++;
    for (const s of this.scavi) s.visible = cam.distanceTo(s.boundingSphere!.center) < 1600;
    const r0 = Math.floor((cam.x - VISTA) / LATO_RIQUADRO + 0.5), r1 = Math.floor((cam.x + VISTA) / LATO_RIQUADRO + 0.5);
    const s0 = Math.floor((cam.z - VISTA) / LATO_RIQUADRO + 0.5), s1 = Math.floor((cam.z + VISTA) / LATO_RIQUADRO + 0.5);
    let meglio: Pezzo | null = null, urgenza = -1; this.inAttesa = 0; this.pezzi = 0;
    const chiedi = (p: Pezzo, d: number) => { this.inAttesa++; const u = (p.liv === 0 ? 1e6 : 0) + p.lato / Math.max(20, d); if (u > urgenza) { urgenza = u; meglio = p; } };
    const visita = (p: Pezzo) => {
      p.visto = this.giro;
      const d = this.distanza(cam, p);
      if (!p.mesh) chiedi(p, d);
      let divide = p.liv < LIVELLI - 1 && d < p.lato * VICINANZA && !!p.mesh;
      if (divide) {
        if (!p.figli) { const m = p.lato / 2; p.figli = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => ({ x0: p.x0 + a * m, z0: p.z0 + b * m, lato: m, liv: p.liv + 1, mesh: null, figli: null, visto: 0, yMin: p.yMin, yMax: p.yMax })); }
        for (const f of p.figli) if (!f.mesh) { f.visto = this.giro; chiedi(f, this.distanza(cam, f)); divide = false; }
      }
      if (p.mesh) { p.mesh.visible = !divide; if (!divide) this.pezzi++; }
      if (divide) for (const f of p.figli!) visita(f);
      else if (p.figli) for (const f of p.figli) this.nascondi(f);
    };
    for (let r = r0; r <= r1; r++) for (let s = s0; s <= s1; s++) {
      if (r === 0 && s === 0) continue; // il Palatino lo disegna terrain.ts
      const k = `${r},${s}`; let p = this.radici.get(k);
      if (!p) { p = { x0: (r - 0.5) * LATO_RIQUADRO, z0: (s - 0.5) * LATO_RIQUADRO, lato: LATO_RIQUADRO, liv: 0, mesh: null, figli: null, visto: 0, yMin: 0, yMax: 200 }; this.radici.set(k, p); }
      if (this.distanza(cam, p) > VISTA) { this.nascondi(p); continue; }
      visita(p);
    }
    if (this.giro % 60 === 0) for (const [k, p] of this.radici) if (this.pota(p)) this.radici.delete(k);
    // un pezzo alla volta, a righe: pochi millisecondi per fotogramma
    const fine = performance.now() + (this.radici.size && this.giro < 40 ? 25 : MS);
    do {
      if (!this.lavoro) { const m = meglio as Pezzo | null; if (!m || m.mesh) break; this.lavoro = { p: m, g: this.costruisci(m) }; meglio = null; }
      if (this.lavoro.g.next().done) this.lavoro = null;
    } while (performance.now() < fine);
  }

  private distanza(c: THREE.Vector3, p: Pezzo): number {
    const dx = Math.max(p.x0 - c.x, 0, c.x - p.x0 - p.lato), dz = Math.max(p.z0 - c.z, 0, c.z - p.z0 - p.lato), dy = Math.max(0, c.y - p.yMax);
    return Math.hypot(dx, dz, dy);
  }
  private nascondi(p: Pezzo) { if (p.mesh) p.mesh.visible = false; if (p.figli) for (const f of p.figli) this.nascondi(f); }
  /** butta i pezzi non usati da qualche secondo; vero se è rimasto vuoto */
  private pota(p: Pezzo): boolean {
    if (p.figli && p.figli.map((f) => this.pota(f)).every(Boolean)) p.figli = null;
    if (p.figli || this.giro - p.visto < 240 || this.lavoro?.p === p) return false;
    if (p.mesh) { this.group.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh = null; }
    return true;
  }

  private *costruisci(p: Pezzo): Generator<void> {
    const T = this.T, g = N + 1, passo = p.lato / N, G = g + 2, nc = 4 * N, tot = g * g + nc;
    const alt = new Float32Array(G * G);
    for (let j = 0; j < G; j++) { for (let i = 0; i < G; i++) alt[j * G + i] = T.quota(p.x0 + (i - 1) * passo, p.z0 + (j - 1) * passo, passo > 8 ? passo : 0); if (j % 4 === 3) yield; }
    const pos = new Float32Array(tot * 3), nor = new Float32Array(tot * 3), col = new Float32Array(tot * 3), uv = new Float32Array(tot * 2);
    const prato = new Float32Array(tot), bosco = new Float32Array(tot), colt = new Float32Array(tot);
    const t: Terra = { bosco: 0, coltivo: 0, umido: 0 }, tp: [number, number, number] = [1, 1, 1], tr: [number, number, number] = [0, 0, 0];
    let k = 0, mn = 1e9, mx = -1e9;
    for (let j = 0; j < g; j++) {
      for (let i = 0; i < g; i++, k++) {
        const x = p.x0 + i * passo, z = p.z0 + j * passo, q = (j + 1) * G + i + 1, y = alt[q];
        if (y < mn) mn = y; if (y > mx) mx = y;
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z; uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
        const dx = (alt[q + 1] - alt[q - 1]) / (2 * passo), dz = (alt[q + G] - alt[q - G]) / (2 * passo), l = Math.hypot(dx, 1, dz);
        nor[k * 3] = -dx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -dz / l;
        T.terra(x, z, t);
        const a = T.acqua(x, z), riva = a ? 1 - Math.min(1, Math.max(0, a.d / 30)) : 0;
        // stessi colori della griglia di gioco: tufo o terra di fiume, sopra prato o sottobosco
        const f = Math.min(1, t.umido * 1.2 + riva), b = t.bosco;
        let r = 0.62 - 0.07 * f, v = 0.55 - 0.05 * f, bl = 0.42 - 0.06 * f;
        r = r * 0.3 + (0.47 + (0.2 - 0.47) * b) * 0.7; v = v * 0.3 + (0.51 + (0.235 - 0.51) * b) * 0.7; bl = bl * 0.3 + (0.28 + (0.125 - 0.28) * b) * 0.7;
        tintaPrato(seccoVerde(x + LATO_RIQUADRO / 2, LATO_RIQUADRO / 2 - z), tp);
        r *= 1 + (tp[0] - 1) * (1 - b); v *= 1 + (tp[1] - 1) * (1 - b); bl *= 1 + (tp[2] - 1) * (1 - b);
        let p1 = 1 - b;
        const ro = affiora(Math.hypot(dx, dz), x, z, y, true) * (1 - t.coltivo); // pietra grigia sui pendii
        if (ro > 0) { tintaRoccia(x, z, y, true, tr); r += (tr[0] - r) * ro; v += (tr[1] - v) * ro; bl += (tr[2] - bl) * ro; p1 = p1 * (1 - ro) - ro; }
        if (a && a.larg > 20 && a.d < 2.5) { const s = a.d < 0 ? 0.7 : 1; r = 0.6 * s; v = 0.54 * s; bl = 0.4 * s; p1 = 0; } // greto
        else if (a && a.d < 5) { const q = 1 - Math.max(0, a.d) / 5; r += (0.38 - r) * q; v += (0.34 - v) * q; bl += (0.24 - bl) * q; p1 = Math.max(0, p1) * (1 - q); } // letto di un affluente: terra umida, sfumata nel prato
        const s = T.riva(x, z), mi = T.miniera(x, z);
        if (s && s.d < 70 && y < s.y + 3) { // spiaggia, poi fondale
          const q = 1 - Math.min(1, Math.max(0, (s.d - 25) / 45)), u = s.d < 2 ? 0.72 : 1; r += (0.74 * u - r) * q; v += (0.66 * u - v) * q; bl += (0.48 * u - bl) * q; p1 = Math.max(0, p1) * (1 - q);
        }
        if (mi) { // terra battuta e detriti; ocra dove c'è ferro, venature verdi dove c'è rame, più scuro nelle fosse
          const g = T.scavato(mi, x, z), n = Math.abs(Math.sin(x * 0.21 + Math.sin(z * 0.13) * 2.2) * Math.sin(z * 0.17 + 1.3)), q = Math.min(1, Math.abs(g) / 3) * 0.6 + n * 0.3, u = 1 + Math.max(-0.35, Math.min(0.12, g * 0.05));
          const m = mi.tipo === "ferro" ? [0.56, 0.33, 0.17] : [0.40, 0.47, 0.35];
          r = (0.58 + (m[0] - 0.58) * q) * u; v = (0.50 + (m[1] - 0.50) * q) * u; bl = (0.38 + (m[2] - 0.38) * q) * u; p1 = 0.12;
        }
        const chiaro = Math.min(1, Math.max(0, (y - 10) / 60)) * 0.12;
        col[k * 3] = lin(r + chiaro); col[k * 3 + 1] = lin(v + chiaro); col[k * 3 + 2] = lin(bl + chiaro * 0.7);
        prato[k] = p1; bosco[k] = b * (1 - ro); colt[k] = t.coltivo;
      }
      if (j % 4 === 3) yield;
    }
    const giu = 8 + passo * 1.2;
    for (const s of contorno(g)) {
      pos.copyWithin(k * 3, s * 3, s * 3 + 3); pos[k * 3 + 1] -= giu; nor.copyWithin(k * 3, s * 3, s * 3 + 3); col.copyWithin(k * 3, s * 3, s * 3 + 3); uv.copyWithin(k * 2, s * 2, s * 2 + 2);
      prato[k] = prato[s]; bosco[k] = bosco[s]; colt[k] = colt[s]; k++;
    }
    const geo = new THREE.BufferGeometry();
    for (const [nome, dati, n] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["uv", uv, 2], ["aPrato", prato, 1], ["aBosco", bosco, 1], ["aColtivo", colt, 1]] as const) geo.setAttribute(nome, new THREE.BufferAttribute(dati, n));
    geo.setIndex(this.indice);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(p.x0, mn - giu, p.z0), new THREE.Vector3(p.x0 + p.lato, mx, p.z0 + p.lato));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    p.yMin = mn; p.yMax = mx;
    const m = new THREE.Mesh(geo, this.terrain.materiale);
    m.matrixAutoUpdate = false; m.renderOrder = 0.5; m.receiveShadow = true; m.castShadow = !telefono && p.liv >= 3; m.visible = false;
    p.mesh = m; this.group.add(m);
  }

  /** l'acqua di un fiume: un nastro lungo il tracciato, appena più largo dell'alveo (la riva lo taglia) */
  private nastro(p: number[], y: number[], larg: number, q?: number[]): THREE.Mesh {
    const n = y.length, piena = larg / 2, oltre = (larg > 50 ? 14 : larg > 20 ? 3 : 0.5), pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1, r = piena * (q ? q[i] : 1) + oltre;
      for (const s of [-1, 0, 1]) {
        const x = p[i * 2] - (dz / l) * r * s, z = p[i * 2 + 1] + (dx / l) * r * s, c = s ? 0.3 : 0;
        pos.push(x, y[i], z); nor.push(0, 1, 0); uv.push(x / 24, z / 24); col.push(0.03 + 0.04 * c, 0.06 + 0.05 * c, 0.065 + 0.025 * c);
      }
      if (i) { const k = i * 3; for (const s of [0, 1]) idx.push(k - 3 + s, k - 2 + s, k + s, k - 2 + s, k + 1 + s, k + s); }
    }
    const g = new THREE.BufferGeometry();
    for (const [nome, d, k] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["uv", uv, 2]] as const) g.setAttribute(nome, new THREE.Float32BufferAttribute(d, k));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, this.acqua); m.renderOrder = 1; m.receiveShadow = !telefono; m.name = "fiume";
    return m;
  }

  /** nuovo bordo del Palatino (scavi vicino al confine): si rifanno i pezzi che lo toccano */
  rifaiBordo() {
    const via = (p: Pezzo) => {
      const m = LATO_RIQUADRO / 2 + 260;
      if (p.x0 > m || p.z0 > m || p.x0 + p.lato < -m || p.z0 + p.lato < -m) return;
      if (p.figli) { p.figli.forEach(via); }
      if (p.mesh) { this.group.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh = null; }
    };
    this.lavoro = null; for (const p of this.radici.values()) via(p);
  }
}

function contorno(g: number): number[] {
  const o: number[] = [];
  for (let i = 0; i < g; i++) o.push(i);
  for (let j = 1; j < g; j++) o.push(j * g + g - 1);
  for (let i = g - 2; i >= 0; i--) o.push((g - 1) * g + i);
  for (let j = g - 2; j >= 1; j--) o.push(j * g);
  return o;
}
const lin = (c: number) => Math.pow(Math.min(1, Math.max(0, c)), 2.2); // come terrain.ts: al confine i colori coincidono
