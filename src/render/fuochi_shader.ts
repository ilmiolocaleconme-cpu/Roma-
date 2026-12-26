// Luce dei fuochi di notte, condivisa da tutto ciò che si disegna vicino alle case: terreno, erba, piante, edifici, ponti,
// persone, animali e alberi (src/render/luci.ts la aggiorna). Niente luci vere di Three.js: un uniform coi fuochi più
// vicini e un'aggiunta calda alla luce del pixel, prima del tono finale come una lampada vera: cala con la distanza e
// dipende da come la superficie guarda la fiamma. Costo: un ciclo di al massimo MAX_FUOCHI per pixel, solo di notte.
// Qui sta anche la luce finta del cielo (emissione dei materiali semplici del telefono): di notte la spegne uCielo.
import * as THREE from "three";

export const MAX_FUOCHI = 16;

/** uniform condivisi: tutti i materiali che li usano vedono gli stessi fuochi */
export const FUOCHI_U = {
  uFuochi: { value: Array.from({ length: MAX_FUOCHI }, () => new THREE.Vector4()) }, // x, y, z della fiamma, raggio (m)
  uFuochiForza: { value: new Array<number>(MAX_FUOCHI).fill(0) }, // tremolio e grandezza
  uFuochiN: { value: 0 },
  uFuochiNotte: { value: 0 }, // 0 di giorno, 1 di notte fonda
  uCielo: { value: new THREE.Color(1, 1, 1) }, // luce finta del cielo: 1 di giorno, poca e azzurra con la luna
};

type Sh = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };

/**
 * Da chiamare dentro onBeforeCompile (dopo le altre sostituzioni): il materiale prende la luce dei fuochi.
 * cielo = l'emissione del materiale è la luce finta del cielo, da spegnere di notte (falso per chi la regola da sé).
 */
export function conFuochi(sh: Sh, cielo = true) {
  Object.assign(sh.uniforms, FUOCHI_U);
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vFuocoP;")
    .replace("#include <project_vertex>", `#ifdef USE_INSTANCING
vFuocoP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vFuocoP = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
#include <project_vertex>`);
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec3 vFuocoP;
#define MAX_FUOCHI ${MAX_FUOCHI}
uniform vec4 uFuochi[MAX_FUOCHI];
uniform float uFuochiForza[MAX_FUOCHI];
uniform int uFuochiN;
uniform float uFuochiNotte;
uniform vec3 uCielo;`)
    .replace("#include <opaque_fragment>", `${cielo ? "outgoingLight -= totalEmissiveRadiance * (1.0 - uCielo);\n" : ""}if (uFuochiN > 0 && uFuochiNotte > 0.01) {
  vec3 nF = inverseTransformDirection(normal, viewMatrix);
  float caldo = 0.0;
  for (int i = 0; i < MAX_FUOCHI; i++) {
    if (i >= uFuochiN) break;
    vec4 f = uFuochi[i];
    vec3 L = f.xyz - vFuocoP; float d2 = dot(L, L), r2 = f.w * f.w;
    if (d2 >= r2) continue;
    float a = 1.0 - d2 / r2;
    // la fiamma è larga: rischiara un po' anche chi è di fianco, il lato opposto resta in ombra
    caldo += uFuochiForza[i] * a * a / (1.0 + 0.10 * d2) * max(0.0, 0.8 * dot(nF, L) * inversesqrt(d2 + 0.01) + 0.2);
  }
  outgoingLight += diffuseColor.rgb * vec3(1.0, 0.44, 0.13) * min(caldo, 1.4) * 4.2 * uFuochiNotte;
}
#include <opaque_fragment>`);
}

/** aggiunge la luce dei fuochi a un materiale, dopo le sostituzioni che ha già */
export function illumina<T extends THREE.Material>(m: T, cielo = true): T {
  if (m.userData.fuochi) return m;
  const prima = m.onBeforeCompile, suo = Object.prototype.hasOwnProperty.call(m, "onBeforeCompile"), chiave = m.customProgramCacheKey, propria = Object.prototype.hasOwnProperty.call(m, "customProgramCacheKey");
  const testo = propria ? "" : suo ? prima.toString() : "";
  m.userData.fuochi = true;
  m.onBeforeCompile = (sh, r) => { if (suo) prima.call(m, sh, r); conFuochi(sh, cielo); };
  m.customProgramCacheKey = () => `fuochi${cielo}|${propria ? chiave.call(m) : testo}`;
  m.needsUpdate = true;
  return m;
}

/** fuochi accesi in metri di scena (x, y, z, raggio) con la loro forza; notte 0..1 */
export function impostaFuochi(lista: THREE.Vector4[], forza: number[], n: number, notte: number) {
  n = Math.min(MAX_FUOCHI, n);
  for (let i = 0; i < n; i++) { FUOCHI_U.uFuochi.value[i].copy(lista[i]); FUOCHI_U.uFuochiForza.value[i] = forza[i]; }
  FUOCHI_U.uFuochiN.value = n; FUOCHI_U.uFuochiNotte.value = notte;
}

/** esegue f con la luce del giorno e senza fuochi (fotografie degli alberi, che valgono per tutta la giornata) */
export function comeDiGiorno(f: () => void) {
  const c = FUOCHI_U.uCielo.value.clone(), n = FUOCHI_U.uFuochiNotte.value;
  FUOCHI_U.uCielo.value.setRGB(1, 1, 1); FUOCHI_U.uFuochiNotte.value = 0;
  try { f(); } finally { FUOCHI_U.uCielo.value.copy(c); FUOCHI_U.uFuochiNotte.value = n; }
}
