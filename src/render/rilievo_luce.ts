// La forma del colle letta dalle chiome: senza, un bosco in pendenza è una macchia di un colore solo e la collina sparisce.
// Un'immagine piccola (un punto ogni 10 m) dice a ogni albero come è girato il pendio sotto e se sta in una valle o su un crinale;
// chi guarda il sole è più chiaro, chi gli dà le spalle più scuro, chi sta in alto prende più luce. Una lettura per vertice, nessuna per pixel.
import * as THREE from "three";
import { NUVOLE_U } from "./cielo";
import type { TerrainRenderer } from "./terrain";

const N = 300;
export const RILIEVO_U = {
  ...NUVOLE_U,
  uRilievo: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true; return t; })() as THREE.Texture },
  uRilievoLato: { value: 3000 },
  /** direzione della luce sul piano (x, z), lunga quanto è radente: a picco non si vedono i pendii */
  uRilievoSole: { value: new THREE.Vector2() },
};
/** da mettere nel vertex shader: luce del pendio nel punto (metri di scena), circa 0,45..1,45 */
/** alberi veri, tutti vicini: l'ombra delle nuvole è un valore solo (uOmbraQui), non una lettura per vertice */
export const GLSL_RILIEVO = /* glsl */ `
uniform float uRaffica, uOmbraQui;
uniform sampler2D uRilievo; uniform float uRilievoLato; uniform vec2 uRilievoSole;
float luceRilievo(vec3 p) {
  vec2 u = p.xz / uRilievoLato + 0.5; vec4 r = texture2D(uRilievo, clamp(u, 0.0, 1.0));
  float dentro = step(max(abs(u.x - 0.5), abs(u.y - 0.5)), 0.5);
  float l = 1.0 + dot(r.xy * 2.0 - 1.0, uRilievoSole) * 1.5 + (r.z - 0.5) * 1.1;
  return mix(1.0, clamp(l * mix(0.80, 1.10, smoothstep(10.0, 72.0, p.y)), 0.42, 1.45), dentro);
}`;

/** rifà l'immagine dalle quote (all'avvio e dopo un caricamento) */
export function cuociRilievo(t: TerrainRenderer) {
  const s = t.state, S = s.size, k = S / N, H = s.height, d = new Uint8Array(N * N * 4), h = new Float32Array(N * N), m = t.cellMeters * k;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = H[Math.floor((N - 1 - j + 0.5) * k) * S + Math.floor((i + 0.5) * k)] / 100; // j cresce verso sud, come z
  const q = (i: number, j: number) => h[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (q(i + 2, j) - q(i - 2, j)) / (4 * m), dz = (q(i, j + 2) - q(i, j - 2)) / (4 * m), l = Math.hypot(dx, dz, 1), R = 6;
    const conca = (q(i - R, j) + q(i + R, j) + q(i, j - R) + q(i, j + R)) / 4 - h[j * N + i], o = (j * N + i) * 4;
    d[o] = 127.5 - (dx / l) * 127; d[o + 1] = 127.5 - (dz / l) * 127; d[o + 2] = Math.max(40, Math.min(200, 128 - conca * 9)); d[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(d, N, N); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  RILIEVO_U.uRilievo.value.dispose(); RILIEVO_U.uRilievo.value = tex; RILIEVO_U.uRilievoLato.value = S * t.cellMeters;
}
/** segue il sole (o la luna) */
export function soleRilievo(verso: THREE.Vector3) { const v = Math.min(1, 0.55 + (1 - verso.y) * 0.6), l = Math.hypot(verso.x, verso.z) || 1; RILIEVO_U.uRilievoSole.value.set((verso.x / l) * v, (verso.z / l) * v); }
