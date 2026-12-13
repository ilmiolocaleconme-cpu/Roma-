// Grafica del terreno: blocchi da 100x100 celle (200 m) con livelli di dettaglio,
// bordi abbassati per nascondere le fessure tra livelli diversi, acqua statica a parte.
// Legge una copia della griglia; non contiene regole di simulazione.
import * as THREE from "three";
import type { FullState } from "../sim/protocol";

export const CHUNK = 100;
const LOD_STEPS = [1, 2, 4, 10, 20];
const SKIRT_M = 4;

// colori low-poly per suolo e vegetazione
const SOIL_RGB: [number, number, number][] = [
  [0.62, 0.55, 0.42], // tufo
  [0.58, 0.42, 0.3], // argilla
  [0.55, 0.5, 0.36], // alluvionale
  [0.33, 0.3, 0.22], // fango
  [0.72, 0.66, 0.5], // sabbia
];
const VEG_RGB: ([number, number, number] | null)[] = [
  null,
  [0.47, 0.58, 0.3], // prato
  [0.36, 0.47, 0.25], // macchia
  [0.24, 0.36, 0.18], // bosco
  [0.5, 0.55, 0.32], // canneto
];

interface Chunk {
  cx: number; cy: number;
  geos: (THREE.BufferGeometry | null)[];
  water: THREE.BufferGeometry | null; waterLod: number; hasWater: boolean;
  mesh: THREE.Mesh; waterMesh: THREE.Mesh;
  lod: number; minY: number; maxY: number;
}

export class TerrainRenderer {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];
  private n: number; // blocchi per lato
  private indexCache = new Map<number, THREE.BufferAttribute>();
  private mat: THREE.MeshLambertMaterial;
  private waterMat: THREE.MeshLambertMaterial;
  private cellM: number;
  private half: number;
  geometryBytes = 0;
  readonly contour = { value: 0 };

  constructor(private s: FullState) {
    this.cellM = s.cellCm / 100;
    this.half = (s.size * this.cellM) / 2;
    this.n = Math.ceil(s.size / CHUNK);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // curve di livello: una linea ogni metro, più marcata ogni 5 m (si accendono e spengono)
    const contour = this.contour;
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uContour = contour;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vQuota;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvQuota = (modelMatrix * vec4(transformed, 1.0)).y;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vQuota;\nuniform float uContour;")
        .replace("#include <dithering_fragment>", `#include <dithering_fragment>
if (uContour > 0.5) {
  float f = vQuota;
  float d = abs(fract(f - 0.5) - 0.5) / max(fwidth(f), 1e-4);
  float line = 1.0 - min(d, 1.0);
  float major = abs(mod(floor(f + 0.5), 5.0)) < 0.5 ? 1.0 : 0.0;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.12, 0.08, 0.04), line * (0.3 + 0.45 * major));
}`);
    };
    this.waterMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.82, depthWrite: false });
    for (let cy = 0; cy < this.n; cy++)
      for (let cx = 0; cx < this.n; cx++) {
        const mesh = new THREE.Mesh(undefined, this.mat);
        const waterMesh = new THREE.Mesh(undefined, this.waterMat);
        waterMesh.renderOrder = 1;
        mesh.matrixAutoUpdate = waterMesh.matrixAutoUpdate = false;
        mesh.visible = waterMesh.visible = false;
        mesh.userData.chunk = waterMesh.userData.chunk = this.chunks.length;
        const c: Chunk = { cx, cy, geos: LOD_STEPS.map(() => null), water: null, waterLod: -1, hasWater: false, mesh, waterMesh, lod: -1, minY: 0, maxY: 0 };
        this.scanChunk(c);
        this.chunks.push(c);
        this.group.add(mesh, waterMesh);
      }
  }

  setState(s: FullState) {
    this.s = s;
    for (const c of this.chunks) this.invalidate(c);
  }

  /** Applica una zona cambiata dal nucleo e ricostruisce i blocchi toccati. */
  patch(x0: number, y0: number, w: number, h: number, height: Int32Array, water: Uint16Array, veg: Uint8Array, opera: Uint8Array) {
    const S = this.s.size;
    for (let y = 0; y < h; y++) {
      const dst = (y0 + y) * S + x0;
      this.s.height.set(height.subarray(y * w, y * w + w), dst);
      this.s.water.set(water.subarray(y * w, y * w + w), dst);
      this.s.veg.set(veg.subarray(y * w, y * w + w), dst);
      this.s.opera.set(opera.subarray(y * w, y * w + w), dst);
    }
    const c0 = Math.max(0, Math.floor((x0 - 1) / CHUNK)), c1 = Math.min(this.n - 1, Math.floor((x0 + w) / CHUNK));
    const r0 = Math.max(0, Math.floor((y0 - 1) / CHUNK)), r1 = Math.min(this.n - 1, Math.floor((y0 + h) / CHUNK));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) this.invalidate(this.chunks[cy * this.n + cx]);
  }

  /** Solo l'acqua è cambiata: si rifà la superficie dell'acqua dei blocchi toccati, non il terreno. */
  waterPatch(x0: number, y0: number, w: number, h: number, water: Uint16Array) {
    const S = this.s.size;
    for (let y = 0; y < h; y++) this.s.water.set(water.subarray(y * w, y * w + w), (y0 + y) * S + x0);
    const c0 = Math.max(0, Math.floor((x0 - 1) / CHUNK)), c1 = Math.min(this.n - 1, Math.floor((x0 + w) / CHUNK));
    const r0 = Math.max(0, Math.floor((y0 - 1) / CHUNK)), r1 = Math.min(this.n - 1, Math.floor((y0 + h) / CHUNK));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const c = this.chunks[cy * this.n + cx];
      if (c.water) { this.geometryBytes -= bytesOf(c.water); c.water.dispose(); c.water = null; }
      this.scanChunk(c);
    }
  }

  private invalidate(c: Chunk) {
    for (let i = 0; i < c.geos.length; i++) { const g = c.geos[i]; if (g) { this.geometryBytes -= bytesOf(g); g.dispose(); c.geos[i] = null; } }
    if (c.water) { this.geometryBytes -= bytesOf(c.water); c.water.dispose(); c.water = null; }
    c.lod = -1;
    this.scanChunk(c);
  }

  private scanChunk(c: Chunk) {
    const S = this.s.size;
    let mn = Infinity, mx = -Infinity, wet = false;
    for (let y = c.cy * CHUNK; y <= Math.min(S - 1, c.cy * CHUNK + CHUNK); y++)
      for (let x = c.cx * CHUNK; x <= Math.min(S - 1, c.cx * CHUNK + CHUNK); x++) {
        const i = y * S + x;
        const top = this.s.height[i] + this.s.water[i] / 10;
        if (top > mx) mx = top;
        if (this.s.height[i] < mn) mn = this.s.height[i];
        if (this.s.water[i] >= 50) wet = true;
      }
    c.minY = mn / 100 - SKIRT_M; c.maxY = mx / 100; c.hasWater = wet;
  }

  /** Coordinate di scena del vertice di griglia (gx, gy). y cresce verso nord, z verso sud. */
  get state(): FullState { return this.s; }
  get cellMeters(): number { return this.cellM; }
  toScene(gx: number, gy: number): [number, number] { return [gx * this.cellM - this.half, this.half - gy * this.cellM]; }
  toGrid(x: number, z: number): [number, number] { return [Math.round((x + this.half) / this.cellM), Math.round((this.half - z) / this.cellM)]; }

  /** quota del terreno (cm) e acqua (mm) di una cella della griglia */
  cell(gx: number, gy: number): { h: number; w: number } {
    const S = this.s.size;
    const i = Math.min(S - 1, Math.max(0, gy | 0)) * S + Math.min(S - 1, Math.max(0, gx | 0));
    return { h: this.s.height[i], w: this.s.water[i] };
  }

  heightAt(x: number, z: number): number {
    const S = this.s.size;
    const gx = Math.min(S - 1, Math.max(0, Math.round((x + this.half) / this.cellM)));
    const gy = Math.min(S - 1, Math.max(0, Math.round((this.half - z) / this.cellM)));
    return this.s.height[gy * S + gx] / 100;
  }

  /** Sceglie il dettaglio di ogni blocco secondo la distanza; costruisce al massimo `budget` geometrie per fotogramma. */
  update(cam: THREE.Vector3, budget = 3) {
    for (const c of this.chunks) {
      const [x, z] = this.toScene(c.cx * CHUNK + CHUNK / 2, c.cy * CHUNK + CHUNK / 2);
      const dy = Math.max(0, cam.y - c.maxY);
      const d = Math.hypot(cam.x - x, cam.z - z, dy) - (CHUNK * this.cellM) / 2;
      const want = d < 250 ? 0 : d < 600 ? 1 : d < 1200 ? 2 : d < 2200 ? 3 : 4;
      let use = want;
      if (!c.geos[want]) {
        if (budget > 0) { c.geos[want] = this.build(c, LOD_STEPS[want]); budget--; }
        else { use = c.geos.findIndex((g) => g); if (use < 0) { use = want; c.geos[want] = this.build(c, LOD_STEPS[want]); } }
      }
      if (use !== c.lod) {
        c.lod = use;
        c.mesh.geometry = c.geos[use]!;
        c.mesh.visible = true;
      }
      if (c.hasWater) {
        const wl = Math.max(use, 1);
        if (!c.water || c.waterLod !== wl) {
          if (c.water) { this.geometryBytes -= bytesOf(c.water); c.water.dispose(); }
          c.water = this.buildWater(c, LOD_STEPS[wl]); c.waterLod = wl;
          c.waterMesh.geometry = c.water;
        }
        c.waterMesh.visible = true;
      } else c.waterMesh.visible = false;
      // libera i livelli lontani dall'attuale per contenere la memoria
      for (let i = 0; i < c.geos.length; i++) {
        const g = c.geos[i];
        if (g && Math.abs(i - use) > 1) { this.geometryBytes -= bytesOf(g); g.dispose(); c.geos[i] = null; }
      }
    }
  }

  meshes(): THREE.Object3D[] { return this.chunks.map((c) => c.mesh); }

  private build(c: Chunk, step: number): THREE.BufferGeometry {
    const S = this.s.size, H = this.s.height, W = this.s.water, So = this.s.soil, V = this.s.veg;
    const g = CHUNK / step + 1;
    const vcount = g * g + 4 * g;
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), col = new Float32Array(vcount * 3);
    const gx0 = c.cx * CHUNK, gy0 = c.cy * CHUNK;
    const cl = (v: number) => (v < 0 ? 0 : v > S - 1 ? S - 1 : v);
    const hAt = (x: number, y: number) => H[cl(y) * S + cl(x)] / 100;
    let k = 0;
    for (let j = 0; j < g; j++)
      for (let i = 0; i < g; i++, k++) {
        const gx = cl(gx0 + i * step), gy = cl(gy0 + j * step);
        const idx = gy * S + gx;
        const [x, z] = this.toScene(gx0 + i * step, gy0 + j * step);
        const y = H[idx] / 100;
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        const s = Math.max(1, step);
        const dx = (hAt(gx + s, gy) - hAt(gx - s, gy)) / (2 * s * this.cellM);
        const dzN = (hAt(gx, gy + s) - hAt(gx, gy - s)) / (2 * s * this.cellM); // verso nord = -z
        const nx = -dx, ny = 1, nz = dzN; const l = Math.hypot(nx, ny, nz);
        nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
        let [r, gg, b] = SOIL_RGB[So[idx]] ?? SOIL_RGB[0];
        const v = VEG_RGB[V[idx]];
        if (v) { r = r * 0.25 + v[0] * 0.75; gg = gg * 0.25 + v[1] * 0.75; b = b * 0.25 + v[2] * 0.75; }
        if (W[idx] >= 50) { r *= 0.7; gg *= 0.75; b *= 0.7; }
        const op = this.s.opera[idx];
        if (op === 1) { r = 0.62; gg = 0.5; b = 0.33; } // argine: terra battuta
        else if (op === 6) { r = 0.55; gg = 0.46; b = 0.3; } // diga: terra compattata
        else if (op === 2 || op === 4 || op === 5 || op === 7 || op === 8 || op === 11 || op === 12) { r = 0.36; gg = 0.25; b = 0.15; } // legno
        else if (op === 3 || op === 9 || op === 10) { r = 0.55; gg = 0.53; b = 0.49; } // pietra
        else if (op === 15) { r = 0.33; gg = 0.27; b = 0.2; } // canaletto: fondo scavato, terra bagnata
        else if (op === 13 || op === 14) { r = 0.62; gg = 0.5; b = 0.33; } // uscita della bocca: terra dell'argine
        const t = Math.min(1, Math.max(0, (y - 10) / 60)) * 0.12; // le alture un po' più chiare
        col[k * 3] = r + t; col[k * 3 + 1] = gg + t; col[k * 3 + 2] = b + t * 0.7;
      }
    // bordi abbassati: copia dei vertici di contorno SKIRT_M metri più in basso
    const border: number[] = [];
    for (let i = 0; i < g; i++) border.push(i); // sud
    for (let j = 1; j < g; j++) border.push(j * g + g - 1); // est
    for (let i = g - 2; i >= 0; i--) border.push((g - 1) * g + i); // nord
    for (let j = g - 2; j >= 1; j--) border.push(j * g); // ovest
    for (const src of border) {
      pos[k * 3] = pos[src * 3]; pos[k * 3 + 1] = pos[src * 3 + 1] - SKIRT_M; pos[k * 3 + 2] = pos[src * 3 + 2];
      nor.set(nor.subarray(src * 3, src * 3 + 3), k * 3); col.set(col.subarray(src * 3, src * 3 + 3), k * 3);
      k++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor.subarray(0, k * 3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col.subarray(0, k * 3), 3));
    geo.setIndex(this.indexFor(g, border.length));
    this.setBounds(geo, c);
    this.geometryBytes += bytesOf(geo);
    return geo;
  }

  private indexFor(g: number, nb: number): THREE.BufferAttribute {
    const key = g * 100000 + nb;
    const hit = this.indexCache.get(key);
    if (hit) return hit;
    const idx: number[] = [];
    for (let j = 0; j < g - 1; j++)
      for (let i = 0; i < g - 1; i++) {
        const a = j * g + i, b = a + 1, c = a + g, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    // bordo chiuso ad anello, triangoli su entrambe le facce
    const base = g * g;
    const ring: number[] = [];
    for (let i = 0; i < g; i++) ring.push(i);
    for (let j = 1; j < g; j++) ring.push(j * g + g - 1);
    for (let i = g - 2; i >= 0; i--) ring.push((g - 1) * g + i);
    for (let j = g - 2; j >= 1; j--) ring.push(j * g);
    for (let t = 0; t < nb; t++) {
      const a = ring[t], b = ring[(t + 1) % nb], sa = base + t, sb = base + ((t + 1) % nb);
      idx.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa);
    }
    const attr = new THREE.BufferAttribute(base + nb < 65536 ? new Uint16Array(idx) : new Uint32Array(idx), 1);
    this.indexCache.set(key, attr);
    return attr;
  }

  private buildWater(c: Chunk, step: number): THREE.BufferGeometry {
    const S = this.s.size, H = this.s.height, W = this.s.water;
    const g = CHUNK / step + 1;
    const pos = new Float32Array(g * g * 3), nor = new Float32Array(g * g * 3), col = new Float32Array(g * g * 3);
    const wet = new Uint8Array(g * g);
    const gx0 = c.cx * CHUNK, gy0 = c.cy * CHUNK;
    const cl = (v: number) => (v < 0 ? 0 : v > S - 1 ? S - 1 : v);
    for (let j = 0, k = 0; j < g; j++)
      for (let i = 0; i < g; i++, k++) {
        const idx = cl(gy0 + j * step) * S + cl(gx0 + i * step);
        const w = W[idx];
        const [x, z] = this.toScene(gx0 + i * step, gy0 + j * step);
        wet[k] = w >= 50 ? 1 : 0; // acqua in mm
        pos[k * 3] = x; pos[k * 3 + 1] = w >= 50 ? H[idx] / 100 + w / 1000 : H[idx] / 100 - 0.6; pos[k * 3 + 2] = z;
        nor[k * 3 + 1] = 1;
        const deep = Math.min(1, w / 1500);
        col[k * 3] = 0.36 - 0.18 * deep; col[k * 3 + 1] = 0.45 - 0.08 * deep; col[k * 3 + 2] = 0.38 + 0.2 * deep;
      }
    const idx: number[] = [];
    for (let j = 0; j < g - 1; j++)
      for (let i = 0; i < g - 1; i++) {
        const a = j * g + i, b = a + 1, cc = a + g, d = cc + 1;
        if (wet[a] | wet[b] | wet[cc] | wet[d]) idx.push(a, b, cc, b, d, cc);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    this.setBounds(geo, c);
    this.geometryBytes += bytesOf(geo);
    return geo;
  }

  private setBounds(geo: THREE.BufferGeometry, c: Chunk) {
    const [x0, z0] = this.toScene(c.cx * CHUNK, c.cy * CHUNK);
    const [x1, z1] = this.toScene(c.cx * CHUNK + CHUNK, c.cy * CHUNK + CHUNK);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(Math.min(x0, x1), c.minY, Math.min(z0, z1)), new THREE.Vector3(Math.max(x0, x1), c.maxY + 1, Math.max(z0, z1)));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
  }
}

function bytesOf(g: THREE.BufferGeometry): number {
  let b = 0;
  for (const k in g.attributes) b += (g.attributes[k].array as ArrayLike<number> & { byteLength: number }).byteLength;
  return b;
}
