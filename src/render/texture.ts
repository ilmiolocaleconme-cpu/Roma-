// Texture di dettaglio disegnate dal codice (nessun file esterno): grana del suolo e increspature
// dell'acqua, ciascuna con la sua mappa delle normali. Si ripetono senza cuciture.
import * as THREE from "three";
import { telefono } from "./scena";

/** rumore a valori che si ripete ogni `p` celle */
function tileNoise(n: number, seed: number): (x: number, y: number, p: number) => number {
  const r = new Float32Array(n * n);
  let s = seed >>> 0;
  for (let i = 0; i < r.length; i++) { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0; r[i] = s / 4294967296; }
  return (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) => r[(((b % p) + p) % p) * n + (((a % p) + p) % p)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

function heightField(size: number, octaves: [number, number][], seed: number): Float32Array {
  const nz = tileNoise(256, seed);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const [per, amp] of octaves) v += amp * nz((x / size) * per, (y / size) * per, per);
      h[y * size + x] = v;
    }
  return h;
}

function normalFrom(h: Float32Array, size: number, strength: number): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (a: number, b: number) => h[((b + size) % size) * size + ((a + size) % size)];
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (-dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Grana del suolo: zolle, sassi, ciuffi. Chiara in media (moltiplica i colori del terreno). */
export function suolo(): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  const S = 256;
  const h = heightField(S, [[4, 0.5], [8, 0.27], [16, 0.14], [32, 0.06], [64, 0.03]], 7);
  const sassi = heightField(S, [[48, 1]], 31);
  const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const s = Math.max(0, sassi[i] - 0.8) * 2.5; // pochi sassi, appena più chiari
    h[i] += s * 0.6;
    const v = 0.8 + (h[i] - 0.5) * 0.4 + s * 0.12;
    const c = Math.max(0, Math.min(255, v * 255));
    d[i * 4] = c; d[i * 4 + 1] = c * (0.98 + s * 0.02); d[i * 4 + 2] = c * (0.95 + s * 0.05); d[i * 4 + 3] = 255;
  }
  const map = new THREE.DataTexture(d, S, S);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter; map.anisotropy = telefono ? 1 : 4;
  map.needsUpdate = true;
  return { map, normal: normalFrom(h, S, 1.6) };
}

/** Increspature dell'acqua (solo normali): onde lunghe e piccole. */
export function onde(): THREE.DataTexture {
  const S = 256;
  return normalFrom(heightField(S, [[4, 0.5], [8, 0.3], [16, 0.2], [32, 0.1]], 99), S, 9);
}

/** Quattro rumori indipendenti (0..1, uno per canale) per la vista lontanissima (carta.ts). */
export function rumoreCarta(): THREE.DataTexture {
  const S = 256, d = new Uint8Array(S * S * 4);
  for (let c = 0; c < 4; c++) {
    const h = heightField(S, [[8, 1], [16, 0.56], [32, 0.31], [64, 0.18], [128, 0.1]], 101 + c * 17);
    let mn = 1e9, mx = -1e9; for (const v of h) { if (v < mn) mn = v; if (v > mx) mx = v; }
    for (let i = 0; i < h.length; i++) d[i * 4 + c] = ((h[i] - mn) / (mx - mn)) * 255;
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
