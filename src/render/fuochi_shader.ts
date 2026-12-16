// Bagliore dei fuochi di notte, condiviso da terreno, erba e piante dei campi (src/render/luci.ts lo aggiorna).
// Niente luci vere: un uniform con i fuochi più vicini e un'aggiunta calda al colore finale, che cala col quadrato
// della distanza fino al raggio della luce. Costo: un ciclo di al massimo MAX_FUOCHI per pixel, solo di notte.
import * as THREE from "three";

export const MAX_FUOCHI = 16;

/** uniform condivisi: tutti i materiali che li usano vedono gli stessi fuochi */
export const FUOCHI_U = {
  uFuochi: { value: Array.from({ length: MAX_FUOCHI }, () => new THREE.Vector4()) }, // x, z, raggio (m), forza
  uFuochiN: { value: 0 },
  uFuochiNotte: { value: 0 }, // 0 di giorno, 1 di notte fonda
};

/** da chiamare dentro onBeforeCompile (dopo le altre sostituzioni): il materiale prende la luce dei fuochi */
export function conFuochi(sh: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }) {
  Object.assign(sh.uniforms, FUOCHI_U);
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vFuocoXZ;")
    .replace("#include <project_vertex>", `#ifdef USE_INSTANCING
vFuocoXZ = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz;
#else
vFuocoXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
#endif
#include <project_vertex>`);
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec2 vFuocoXZ;
#define MAX_FUOCHI ${MAX_FUOCHI}
uniform vec4 uFuochi[MAX_FUOCHI];
uniform int uFuochiN;
uniform float uFuochiNotte;`)
    .replace("#include <dithering_fragment>", `#include <dithering_fragment>
if (uFuochiN > 0 && uFuochiNotte > 0.01) {
  float glow = 0.0;
  for (int i = 0; i < MAX_FUOCHI; i++) {
    if (i >= uFuochiN) break;
    vec4 f = uFuochi[i];
    float a = 1.0 - smoothstep(0.0, f.z, distance(vFuocoXZ, f.xy));
    glow += a * a * f.w;
  }
  gl_FragColor.rgb += diffuseColor.rgb * vec3(1.0, 0.52, 0.2) * min(glow, 2.0) * 1.4 * uFuochiNotte;
}`);
}

/** fuochi accesi in metri di scena (x, z, raggio, forza); notte 0..1 */
export function impostaFuochi(lista: THREE.Vector4[], notte: number) {
  const n = Math.min(MAX_FUOCHI, lista.length);
  for (let i = 0; i < n; i++) FUOCHI_U.uFuochi.value[i].copy(lista[i]);
  FUOCHI_U.uFuochiN.value = n; FUOCHI_U.uFuochiNotte.value = notte;
}
