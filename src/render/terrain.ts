// Grafica del terreno: blocchi da 100x100 celle (200 m) con livelli di dettaglio,
// bordi abbassati per nascondere le fessure tra livelli diversi, acqua statica a parte.
// Legge una copia della griglia; non contiene regole di simulazione.
import { type Rettangolo } from "../core/celleMucchio";
import { GLSL_OMBRA_NUBI, NUVOLE_U } from "./cielo";
import * as THREE from "three";
import { conFuochi } from "./fuochi_shader";
import { telefono } from "./scena";
import type { FullState } from "../sim/protocol";
import { onde, suolo } from "./texture";
import type { Territorio } from "../core/territorio";
import { normaleSuperficie, quotaSuperficie } from "../core/superficie";
import { CIGLIO_M, GLSL_APPEZZAMENTO } from "./particelle";
import { VIE_LATI, type Vie } from "./vie";
import { affiora, tintaRoccia } from "./roccia";
import { TEVERE_ROMA } from "./carta";
import { seccoVerde, tintaPrato, tintaStagione } from "./vegetazione_colore";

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
  [0.47, 0.51, 0.28], // prato (erba mediterranea, non da giardino)
  [0.38, 0.43, 0.26], // macchia
  [0.2, 0.235, 0.125], // bosco: sottobosco in ombra, così da lontano il bosco si legge pieno
  [0.56, 0.56, 0.36], // canneto
];

interface Chunk {
  cx: number; cy: number;
  geos: (THREE.BufferGeometry | null)[];
  water: THREE.BufferGeometry | null; waterLod: number; hasWater: boolean;
  /** mm d'acqua cambiati da quando è disegnata (0 = in pari) e da quando aspetta (ms) */ mossa?: number; mossaDa?: number;
  mesh: THREE.Mesh; waterMesh: THREE.Mesh;
  lod: number; minY: number; maxY: number;
}

/** da quanti mm di differenza l'acqua si ridisegna subito */
const ACQUA_VISTA_MM = 30;
const stessaForma = (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => a.getAttribute("position").count === b.getAttribute("position").count && a.index!.count >= b.index!.count && a.index!.array.constructor === b.index!.array.constructor;
/** celle intorno in cui si cerca l'acqua per bagnare la riva */
const RIVA: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [1, -1], [-1, 1]];

/** verso della corrente del Tevere (x, z) nel punto dato: quello del tratto d'asse più vicino */
function correnteTevere(x: number, z: number): [number, number] {
  const P = TEVERE_ROMA; let best = Infinity, k = 0;
  for (let i = 0; i + 3 < P.length; i += 2) { const d = (x - (P[i] + P[i + 2]) / 2) ** 2 + (z - (P[i + 1] + P[i + 3]) / 2) ** 2; if (d < best) { best = d; k = i; } }
  const a = P[k + 2] - P[k], b = P[k + 3] - P[k + 1], l = Math.hypot(a, b) || 1;
  return [a / l, b / l];
}
const tr: [number, number, number] = [0, 0, 0];

const sfumaRiva = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const rumoreRiva = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = sfumaRiva(0, 1, x - i), v = sfumaRiva(0, 1, y - j); return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v; };
export class TerrainRenderer {
  readonly group = new THREE.Group();
  /** tinta di stagione del prato (vegetazione_colore.ts), aggiornata da giorno() */
  private stagioneU = { value: new THREE.Vector3(1, 1, 1) };
  /** foto d'erba del prato: grigio medio finché non è caricata */
  private pratoU: { value: THREE.Texture } = { value: (() => { const t = new THREE.DataTexture(new Uint8Array([219, 219, 219, 255]), 1, 1); t.needsUpdate = true; return t; })() };
  private chunks: Chunk[] = [];
  private n: number; // blocchi per lato
  private indexCache = new Map<number, THREE.BufferAttribute>();
  private mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  private waterMat: THREE.MeshStandardMaterial;
  private cellM: number;
  private half: number;
  geometryBytes = 0;
  /** il mondo fuori dalla mappa di gioco (src/core/territorio.ts): quote, acqua e piante oltre il bordo */
  oltre: Territorio | null = null;
  private vieU: Vie["uniforms"] = { uVieA: { value: null }, uVieB: { value: null }, uVieC: { value: new THREE.Vector4(1e9, 1e9, 1e9, 1e9) } };
  readonly contour = { value: 0 };
  /** oltre l'anello degli alberi disegnati (centro x, z e raggio) il bosco è colore di chioma sul terreno, non terra nuda */
  readonly chiome = { value: new THREE.Vector3(0, 0, 1e9) };
  /** campi visibili (src/render/campi.ts): un texel per cella da 10 m con lo stato del lavoro */
  private campiU = {
    uCampi: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) as THREE.Texture },
    uCampiInfo: { value: new THREE.Vector4(1, 1, 0, 0) }, // T, k, half, cellM
    uCampiOn: { value: 0 },
    uCampiCresce: { value: new THREE.Vector2(0, 0) }, // crescita 0..1 di farro e fave nel giorno corrente
  };

  /** ambiente: luce del cielo per il materiale del telefono (scena.ts) */
  constructor(private s: FullState, ambiente: { value: THREE.Color } = { value: new THREE.Color(0.4, 0.44, 0.5) }) {
    this.cellM = s.cellCm / 100; this.misuraRiva();
    this.half = (s.size * this.cellM) / 2;
    this.n = Math.ceil(s.size / CHUNK);
    // colori dalla griglia (suolo, vegetazione, opere) moltiplicati per una grana di dettaglio ripetuta ogni 6 m
    const det = suolo();
    if (typeof document !== "undefined")
      new THREE.TextureLoader().load(new URL("./terreno/prato.jpg", document.baseURI).href, (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = telefono ? 1 : 4;
        this.pratoU.value = t;
      });
    // telefono: il terreno copre quasi tutto lo schermo, quindi luce semplice, senza rilievo finto né cielo riflesso
    this.mat = telefono ? new THREE.MeshLambertMaterial({ vertexColors: true, map: det.map })
      : new THREE.MeshStandardMaterial({ vertexColors: true, map: det.map, normalMap: det.normal, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.95, metalness: 0 });
    // curve di livello: una linea ogni metro, più marcata ogni 5 m (si accendono e spengono)
    const contour = this.contour;
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uContour = contour; sh.uniforms.uAmbiente = ambiente;
      sh.uniforms.uStagione = this.stagioneU;
      sh.uniforms.uPrato = this.pratoU;
      sh.uniforms.uChiome = this.chiome;
      Object.assign(sh.uniforms, this.campiU, this.vieU, { uNubiT: NUVOLE_U.uNubiT, uNubiO: NUVOLE_U.uNubiO });
      // la grana si legge a due scale (6 m e ~35 m) per non far vedere la ripetizione
      // e svanisce con la distanza (oltre ~200 m conta solo il colore della griglia)
      sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `
// le letture di texture si fanno solo dove si vedono: lontano la grana vale la sua media
float lontanoM = length(vViewPosition), gFade = smoothstep(60.0, 220.0, lontanoM);
vec4 gA = vec4(0.6, 0.6, 0.58, 1.0), gB = gA;
if (gFade < 1.0) gA = texture2D(map, vMapUv);
if (lontanoM < 700.0) gB = texture2D(map, vMapUv * 0.171 + vec2(0.37, 0.61));
// terra e sabbia da vicino: grana fine, altrimenti il suolo nudo sembra sfocato
if (lontanoM < 90.0 && vPrato < 0.95) {
  float fine_ = texture2D(map, mat2(0.6, 0.8, -0.8, 0.6) * vMapUv * 6.7).r * 0.6 + texture2D(map, vMapUv * 17.0 + 0.3).g * 0.4;
  gA.rgb *= mix(1.0, 0.62 + 0.64 * fine_, (1.0 - smoothstep(35.0, 90.0, lontanoM)) * (1.0 - vPrato));
}
diffuseColor.rgb *= mix(vec3(1.0), uStagione, vPrato);   // prato verde in primavera, paglia d'estate
// prato: foto di erba vera (CC0, public/terreno/prato.jpg) letta a due scale e girata, al posto della grana generica
if (lontanoM < 160.0 && vPrato > 0.02) {
  vec3 pA = texture2D(uPrato, vMapUv * 3.1).rgb;
  vec3 pB = texture2D(uPrato, mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 1.27 + vec2(0.21, 0.73)).rgb;
  gA.rgb = mix(gA.rgb, (pA * 0.6 + pB * 0.4) * 0.93, vPrato * (1.0 - smoothstep(40.0, 160.0, lontanoM)));
}
// prato a chiazze di pochi metri: ciuffi più fitti e scuri, radure più secche e chiare (si vede anche da lontano)
if (vPrato > 0.02) {
  float m1 = texture2D(map, vMapUv * 0.63 + vec2(0.13, 0.41)).r, m2 = lontanoM < 400.0 ? texture2D(map, vMapUv * 2.3 + vec2(0.57, 0.09)).r : 0.6;
  float ch = smoothstep(0.62, 0.95, m1 * 0.65 + m2 * 0.35);        // 0 fitto, 1 secco
  vec3 chiazza = mix(vec3(0.8, 0.86, 0.74), vec3(1.2, 1.1, 0.92), ch);
  diffuseColor.rgb *= mix(vec3(1.0), chiazza, vPrato);
  // chiazze grandi (60 e 220 m): il prato visto dall'alto non è una tinta sola ma verde fresco, paglia e terra magra
  float g1 = texture2D(map, mat2(0.6, 0.8, -0.8, 0.6) * vMapUv * 0.083 + vec2(0.31, 0.77)).r, g2 = texture2D(map, mat2(0.92, -0.39, 0.39, 0.92) * vMapUv * 0.023 + vec2(0.83, 0.19)).r;
  float gr = smoothstep(0.50, 0.70, g1 * 0.5 + g2 * 0.5 + (m1 - 0.6) * 0.3); // la grana in luce lineare sta intorno a 0,6
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.74, 0.74, 0.62), vec3(1.50, 1.08, 1.0), gr), vPrato);
}
if (vRoccia > 0.02) { // pietra: strati in piano, crepe e blocchi (aPrato negativo = quanta roccia)
  float s1 = texture2D(map, vec2((vCampoXZ.x + vCampoXZ.y) * 0.006, vQuota * 0.11)).r, s2 = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vCampoXZ / 38.0).r;
  float s3 = lontanoM < 500.0 ? texture2D(map, vec2((vCampoXZ.x - vCampoXZ.y) * 0.05, vQuota * 0.45)).g : 0.6;
  float pietra = s1 * 0.4 + s2 * 0.3 + s3 * 0.3;
  diffuseColor.rgb *= mix(1.0, mix(0.42, 1.38, smoothstep(0.46, 0.74, pietra)), min(1.0, vRoccia * 1.6));
}
vec3 pratoNudo = diffuseColor.rgb;
diffuseColor.rgb *= mix(gA.rgb * (0.72 + 0.4 * gB.r), vec3(0.8), gFade);
{
  float oltre = smoothstep(uChiome.z * 0.25, max(uChiome.z, 1.0), distance(vCampoXZ, uChiome.xy)) * smoothstep(0.35, 0.65, vBosco);
  if (oltre > 0.0) {
    float c1 = texture2D(map, mat2(0.92, -0.39, 0.39, 0.92) * vCampoXZ / 210.0).r, c2 = texture2D(map, vCampoXZ / 47.0).r;
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.130, 0.190, 0.045), vec3(0.420, 0.480, 0.115), smoothstep(0.48, 0.70, c1 * 0.4 + c2 * 0.6)) * mix(vec3(1.0), uStagione, 0.5), oltre);
  }
}
if (uCampiOn > 0.5) {
  vec2 gm = vec2(vCampoXZ.x + uCampiInfo.z, uCampiInfo.z - vCampoXZ.y);   // metri dall'angolo nord-ovest
  vec2 tc = floor(gm / (uCampiInfo.w * uCampiInfo.y));
  vec4 cc = min(tc.x, tc.y) < 0.0 || max(tc.x, tc.y) >= uCampiInfo.x ? vec4(0.0) : texture2D(uCampi, (tc + 0.5) / uCampiInfo.x); // fuori dalla mappa niente campi veri
  float st = floor(cc.r * 255.0 + 0.5);
  if (st < 2.0 && cc.a > 0.3 && cc.a < 0.7) {
    // pascolo: erba brucata, più chiara e uniforme, con la terra calpestata che affiora a chiazze
    // due reticoli girati e di passo diverso: la ripetizione della texture non si vede
    float p1 = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * gm / 143.0).r, p2 = texture2D(map, mat2(0.28, -0.96, 0.96, 0.28) * gm / 37.0 + 0.4).r;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.02, 1.16, 0.86), vPrato);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.19, 0.105) * (0.8 + 0.35 * gA.g), smoothstep(0.64, 0.72, p1 * 0.55 + p2 * 0.45) * 0.7 * vPrato);
  }
  if (st >= 2.0) {
    float grana = mix(0.72 + 0.4 * gB.r, 0.92, gFade) * (0.85 + 0.3 * gA.g);
    float tra = cc.b > 0.5 ? gm.y : gm.x;      // di traverso alle strisce del lavoro
    float lungo = cc.b > 0.5 ? gm.x : gm.y;
    // solchi: spariscono da lontano invece di sfarfallare
    float fw = max(fwidth(tra), 1e-4), vis = 1.0 - smoothstep(0.12, 0.35, fw);
    float solco = (0.5 + 0.5 * sin(tra * 6.2832 / 0.6)) * vis;
    float solco2 = (0.5 + 0.5 * sin(lungo * 6.2832 / 0.6)) * vis;
    vec3 terra = vec3(0.4, 0.31, 0.21), col = terra;
    float cop = 1.0;
    if (st < 2.5) { col = mix(diffuseColor.rgb, vec3(0.47, 0.4, 0.29) * grana, 0.7); cop = 0.0; }   // pulito: erba tolta, terra chiara
    else if (st < 3.5) col = terra * (0.78 + 0.32 * solco);                                         // arato
    else if (st < 4.5) col = terra * (0.74 + 0.18 * solco + 0.18 * solco2);                          // arato due volte, incrociato
    else if (st < 5.5) col = terra * 1.06;                                                            // erpicato: terra fine
    else if (st < 7.5) {                                                                              // seminato, sarchiato
      float g = cc.g > 0.5 / 255.0 ? uCampiCresce.y : uCampiCresce.x;
      float matura = smoothstep(0.72, 1.0, g);
      vec3 verde = cc.g > 0.5 / 255.0 ? mix(vec3(0.24, 0.36, 0.15), vec3(0.36, 0.28, 0.16), matura)
                                         : mix(vec3(0.3, 0.42, 0.17), vec3(0.78, 0.66, 0.36), matura);
      float fila = 0.5 + 0.5 * cos(tra * 6.2832 / 1.2);
      float copre = smoothstep(0.03, 0.55, g);                     // file di piantine che si chiudono in un campo
      float f = mix(smoothstep(1.0 - copre, 1.0, fila) * vis, copre, smoothstep(0.35, 0.8, g));
      col = mix(terra * 1.04, verde, clamp(f + (1.0 - vis) * copre, 0.0, 1.0));
      if (st < 6.5) col *= 0.96;                                    // non sarchiato: un po' più spento
    }
    else if (st < 8.5) col = vec3(0.66, 0.56, 0.33) * (0.9 + 0.1 * solco);                           // covoni: paglia mietuta
    else col = mix(vec3(0.58, 0.5, 0.32), terra, 0.25) * (0.88 + 0.14 * solco);                       // stoppie
    // appezzamenti: ogni striscia ha la sua tinta e una fascia d'erba intorno (src/render/particelle.ts)
    vec2 ap = appezzamento(lungo, tra);
    col *= mix(vec3(0.84, 0.90, 0.80), vec3(1.32, 1.18, 1.10), ap.y);
    // bordo del campo: dove la cella accanto non è lavorata si entra nell'erba; gli scalini da 10 m diventano diagonali
    float lc = uCampiInfo.w * uCampiInfo.y; vec2 f = (gm / lc - tc) * lc; vec2 lato = sign(f - lc * 0.5);
    vec2 vic = min(f, lc - f), px = vec2(1.0 / uCampiInfo.x, 0.0);
    bool fx = texture2D(uCampi, (tc + 0.5) * px.x + lato.x * px.xy).r * 255.0 < 1.5, fy = texture2D(uCampi, (tc + 0.5) * px.x + lato.y * px.yx).r * 255.0 < 1.5;
    float fuori = fx && fy ? (vic.x + vic.y - lc * 0.5) * 0.7071 : fx ? vic.x : fy ? vic.y : 99.0;
    float ir = (gB.r - 0.6) * 4.0 + (gA.r - 0.6) * 1.2, dolce = max(fwidth(tra) + fwidth(lungo), 0.25);
    float dentro = smoothstep(${CIGLIO_M.toFixed(2)} - dolce, ${CIGLIO_M.toFixed(2)} + dolce, min(ap.x, fuori - 0.4) + ir * 0.35);
    if (cop > 0.5) col *= grana;
    diffuseColor.rgb = mix(pratoNudo * mix(gA.rgb * (0.72 + 0.4 * gB.r), vec3(0.8), gFade) * vec3(0.78, 0.86, 0.72), col, dentro);
  }
}
if (vColtivo > 0.05) {
  // campi degli altri villaggi, fuori dalla mappa di gioco: solo aspetto. Blocchi di strisce girati ognuno a modo suo.
  vec2 w = vCampoXZ + 22.0 * sin(vCampoXZ.yx / 131.0), blocco = floor(w / 330.0), fb = fract(w / 330.0);
  float caso = fract(sin(dot(blocco, vec2(12.9, 78.2))) * 437.5), an = caso * 3.1416;
  vec2 r = mat2(cos(an), sin(an), -sin(an), cos(an)) * vCampoXZ;
  vec2 ap = appezzamento(r.x, r.y);
  float tipo = fract(ap.y * 7.31 + caso), c = smoothstep(0.20 + 0.32 * fract(ap.y * 3.7 + caso), 0.30 + 0.34 * fract(ap.y * 3.7 + caso), vColtivo);
  float fw = max(fwidth(r.y), 1e-4), vis = 1.0 - smoothstep(0.12, 0.35, fw), solco = (0.5 + 0.5 * sin(r.y * 6.2832 / 0.6)) * vis;
  float cr = tipo < 0.62 ? uCampiCresce.x : uCampiCresce.y, mat_ = smoothstep(0.72, 1.0, cr);
  vec3 terra = vec3(0.4, 0.31, 0.21), verde = tipo < 0.62 ? mix(vec3(0.3, 0.42, 0.17), vec3(0.78, 0.66, 0.36), mat_) : mix(vec3(0.24, 0.36, 0.15), vec3(0.36, 0.28, 0.16), mat_);
  vec3 col = tipo > 0.80 ? terra * (0.80 + 0.30 * solco) : mix(terra * 1.04, verde, smoothstep(0.03, 0.6, cr) * (0.82 + 0.18 * solco));
  col *= mix(vec3(0.84, 0.90, 0.80), vec3(1.32, 1.18, 1.10), ap.y) * mix(0.72 + 0.4 * gB.r, 0.92, gFade) * (0.85 + 0.3 * gA.g);
  float lato = min(min(fb.x, 1.0 - fb.x), min(fb.y, 1.0 - fb.y)) * 330.0, dolce = max(fwidth(r.x) + fwidth(r.y), 0.25);
  float dentro = smoothstep(${CIGLIO_M.toFixed(2)} - dolce, ${CIGLIO_M.toFixed(2)} + dolce, min(ap.x, lato - 1.5) + ((gB.r - 0.6) * 4.0 + (gA.r - 0.6) * 1.2) * 0.35);
  dentro = mix(dentro, 1.0, smoothstep(1.2, 4.0, dolce) * 0.8); // da lontano i cigli non diventano una rete di linee
  diffuseColor.rgb = mix(diffuseColor.rgb, col, c * dentro);
}
{
  // strada battuta: terra chiara al centro, carreggiate più nude, bordi mangiati dall'erba
  vec2 a = abs(vCampoXZ - uVieC.xy) / ${VIE_LATI[0].toFixed(1)}, b = abs(vCampoXZ - uVieC.zw) / ${VIE_LATI[1].toFixed(1)};
  float v = 0.0;
  if (max(a.x, a.y) < 0.49) v = texture2D(uVieA, (vCampoXZ - uVieC.xy) / ${VIE_LATI[0].toFixed(1)} + 0.5).r;
  else if (max(b.x, b.y) < 0.49) v = texture2D(uVieB, (vCampoXZ - uVieC.zw) / ${VIE_LATI[1].toFixed(1)} + 0.5).r;
  if (v > 0.02) {
    float bordoV = smoothstep(0.32, 0.62, v + (gA.r - 0.6) * 0.9 + (gB.r - 0.6) * 0.7);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.385, 0.255) * (0.78 + 0.4 * gA.g) * mix(0.84, 1.06, smoothstep(0.55, 0.95, v)), bordoV * 0.92);
  }
}
diffuseColor.rgb *= vNubi; // ombra delle nuvole`).replace("#include <normal_fragment_maps>",
        THREE.ShaderChunk.normal_fragment_maps.replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * (1.0 - gFade);"));
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", GLSL_OMBRA_NUBI + "\nvarying float vNubi;\n#include <common>\nvarying float vQuota;\nvarying vec2 vCampoXZ;\nattribute float aPrato;\nvarying float vPrato;\nvarying float vRoccia;\nattribute float aBosco;\nvarying float vBosco;\nattribute float aColtivo;\nvarying float vColtivo;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvQuota = (modelMatrix * vec4(transformed, 1.0)).y;\nvCampoXZ = (modelMatrix * vec4(transformed, 1.0)).xz;\nvNubi = ombraNubi(vCampoXZ);\nvPrato = max(aPrato, 0.0);\nvRoccia = max(-aPrato, 0.0);\nvBosco = aBosco;\nvColtivo = aColtivo;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vNubi;\nvarying float vQuota;\nvarying float vPrato;\nvarying float vRoccia;\nvarying float vBosco;\nvarying float vColtivo;\nuniform vec3 uAmbiente;\nuniform sampler2D uVieA;\nuniform sampler2D uVieB;\nuniform vec4 uVieC;\nuniform vec3 uChiome;\nuniform vec3 uStagione;\nuniform sampler2D uPrato;\nuniform float uContour;\nvarying vec2 vCampoXZ;\nuniform sampler2D uCampi;\nuniform vec4 uCampiInfo;\nuniform float uCampiOn;\nuniform vec2 uCampiCresce;" + GLSL_APPEZZAMENTO)
        .replace("#include <dithering_fragment>", `#include <dithering_fragment>
if (uContour > 0.5) {
  float f = vQuota;
  float d = abs(fract(f - 0.5) - 0.5) / max(fwidth(f), 1e-4);
  float line = 1.0 - min(d, 1.0);
  float major = abs(mod(floor(f + 0.5), 5.0)) < 0.5 ? 1.0 : 0.0;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.12, 0.08, 0.04), line * (0.3 + 0.45 * major));
}`);
      if (telefono) sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance = (diffuseColor.rgb + 0.075) * uAmbiente;");
      conFuochi(sh, !telefono); // luce dei falò e delle fiaccole di notte (src/render/luci.ts)
    };
    // acqua: superficie liscia che riflette il cielo, increspature che scorrono; il colore dice la profondità reale
    const wn = onde();
    this.waterMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.86, depthWrite: false, roughness: 0.08, metalness: 0, normalMap: wn, normalScale: new THREE.Vector2(0.28, 0.28), envMapIntensity: 1.1 });
    // riva: dove l'acqua è bassa si vede il fondo, e sul bordo corre un filo di schiuma che ondeggia
    this.waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uOra = this.oraU; sh.uniforms.uFango = this.fangoU;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aFondo;\nvarying float vFondo;\nattribute vec3 aCorr;\nvarying vec3 vCorr;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFondo = aFondo;\nvCorr = aCorr;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vFondo;\nvarying vec3 vCorr;\nuniform float uOra;\nuniform float uFango;").replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replaceAll("texture2D( normalMap, vNormalMapUv ).xyz", "mix(texture2D(normalMap, corrA).xyz, texture2D(normalMap, corrB).xyz, corrM)")).replace("#include <color_fragment>", `#include <color_fragment>
  // l'acqua corre a valle: le increspature viaggiano con la corrente, in due tempi sovrapposti per non stirarsi
  vec2 corr = length(vCorr.xy) > 0.01 ? vCorr.xy : vec2(0.10, 0.06); float corrT = fract(uOra * 0.25), corrU = fract(corrT + 0.5), corrM = abs(1.0 - 2.0 * corrT);
  vec2 corrA = vNormalMapUv - corr * corrT / 6.0, corrB = vNormalMapUv + 0.41 - corr * corrU / 6.0;
  float onda = texture2D(normalMap, vNormalMapUv * 2.7).r - 0.5, fondo = max(0.0, vFondo);
  diffuseColor.a = mix(0.42, 0.93, smoothstep(0.02, 1.3, fondo));
  float rotta = smoothstep(0.42, 0.60, texture2D(normalMap, vNormalMapUv * 0.9 + 0.37).g); // a tratti, non un nastro continuo
  float schiuma = (1.0 - smoothstep(0.0, 0.075, fondo + onda * 0.16)) * (0.12 + 0.50 * rotta);
  schiuma = max(schiuma, smoothstep(0.03, 0.14, vCorr.z) * (0.30 + 0.55 * mix(texture2D(normalMap, corrA * 3.0).r, texture2D(normalMap, corrB * 3.0).r, corrM))); // bianca dove salta da una pozza all'altra
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.225, 0.045), uFango * 0.9); // limo dopo le piogge
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.44, 0.38), schiuma);
  diffuseColor.a = max(diffuseColor.a * smoothstep(-0.02, 0.10, fondo), schiuma);`);
    };
    for (let cy = 0; cy < this.n; cy++)
      for (let cx = 0; cx < this.n; cx++) {
        const mesh = new THREE.Mesh(undefined, this.mat);
        const waterMesh = new THREE.Mesh(undefined, this.waterMat);
        waterMesh.renderOrder = 1;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.renderOrder = 0.5; // dopo alberi, case e gente: sotto le chiome il terreno non si calcola
        waterMesh.receiveShadow = !telefono; // telefono: acqua senza ombre (risparmio per pixel)
        mesh.matrixAutoUpdate = waterMesh.matrixAutoUpdate = false;
        mesh.visible = waterMesh.visible = false;
        mesh.userData.chunk = waterMesh.userData.chunk = this.chunks.length;
        const c: Chunk = { cx, cy, geos: LOD_STEPS.map(() => null), water: null, waterLod: -1, hasWater: false, mesh, waterMesh, lod: -1, minY: 0, maxY: 0 };
        this.scanChunk(c);
        this.chunks.push(c);
        this.group.add(mesh, waterMesh);
      }
    this.group.updateMatrixWorld = () => {}; // centinaia di pezzi che non si muovono mai
  }

  /** distanza dal Tevere in metri (fino a 60), un punto ogni 10 m: per disegnare spiagge e sponde */
  private dRiva = new Float32Array(0); private nRiva = 0;
  private misuraRiva() {
    const S = this.s.size, k = 5, n = Math.floor(S / k), D = new Float32Array(n * n).fill(60), W = this.s.water;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (W[(j * k + 2) * S + i * k + 2] >= 1500) D[j * n + i] = 0;
    for (let g = 0; g < 2; g++) for (let q = 0; q < n * n; q++) {
      const c = g ? n * n - 1 - q : q, i = c % n, j = (c / n) | 0, o = g ? 1 : -1; let v = D[c];
      if (i + o >= 0 && i + o < n) v = Math.min(v, D[c + o] + 10);
      if (j + o >= 0 && j + o < n) { v = Math.min(v, D[c + o * n] + 10); for (const a of [-1, 1]) if (i + a >= 0 && i + a < n) v = Math.min(v, D[c + o * n + a] + 14); }
      D[c] = v;
    }
    this.dRiva = D; this.nRiva = n;
  }
  private rivaA(gx: number, gy: number): number {
    const n = this.nRiva; if (!n) return 60; const x = Math.min(n - 1.001, Math.max(0, gx / 5 - 0.5)), y = Math.min(n - 1.001, Math.max(0, gy / 5 - 0.5)), i = x | 0, j = y | 0, t = x - i, u = y - j, D = this.dRiva, k = j * n + i;
    return (D[k] * (1 - t) + D[k + 1] * t) * (1 - u) + (D[k + n] * (1 - t) + D[k + n + 1] * t) * u;
  }

  setState(s: FullState) {
    this.s = s; this.misuraRiva();
    for (const c of this.chunks) this.invalidate(c);
  }

  /** Applica una zona cambiata dal nucleo e ricostruisce i blocchi toccati. */
  /** registro dei rettangoli modificati: i mucchi e le navi dicono quali hanno cambiato terreno (senza controllare tutto) */
  private cambiN = 0;
  private cambiLog: ({ n: number } & Rettangolo)[] = [];
  /** geometria della griglia: lato in celle, lato di una cella (m), metà del lato (m) */
  get griglia(): { dimensione: number; cellaM: number; meta: number } { return { dimensione: this.s.size, cellaM: this.cellM, meta: this.half }; }
  /** numero dell'ultimo cambio (0 = nessuno) */
  get versioneTerreno(): number { return this.cambiN; }
  /** rettangoli cambiati dopo la versione `da`; null se il registro non arriva fin lì (allora tutto è da rifare) */
  cambiDopo(da: number): Rettangolo[] | null {
    if (da >= this.cambiN) return [];
    if (this.cambiLog.length === 0 || this.cambiLog[0].n > da + 1) return null;
    return this.cambiLog.filter((c) => c.n > da);
  }
  private registraCambio(r: Rettangolo) {
    this.cambiLog.push({ n: ++this.cambiN, ...r });
    if (this.cambiLog.length > 512) this.cambiLog.splice(0, this.cambiLog.length - 512);
  }

  patch(x0: number, y0: number, w: number, h: number, height: Int32Array, water: Uint16Array, veg: Uint8Array, opera: Uint8Array, soil: Uint8Array) {
    this.registraCambio({ x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 });
    const S = this.s.size;
    for (let y = 0; y < h; y++) {
      const dst = (y0 + y) * S + x0;
      this.s.height.set(height.subarray(y * w, y * w + w), dst);
      this.s.water.set(water.subarray(y * w, y * w + w), dst);
      this.s.veg.set(veg.subarray(y * w, y * w + w), dst);
      this.s.opera.set(opera.subarray(y * w, y * w + w), dst); this.s.soil.set(soil.subarray(y * w, y * w + w), dst);
    }
    const c0 = Math.max(0, Math.floor((x0 - 1) / CHUNK)), c1 = Math.min(this.n - 1, Math.floor((x0 + w) / CHUNK));
    const r0 = Math.max(0, Math.floor((y0 - 1) / CHUNK)), r1 = Math.min(this.n - 1, Math.floor((y0 + h) / CHUNK));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) this.invalidate(this.chunks[cy * this.n + cx]);
  }

  /** Solo l'acqua è cambiata: si rifà la superficie dell'acqua dei blocchi toccati, non il terreno. */
  waterPatch(x0: number, y0: number, w: number, h: number, water: Uint16Array) {
    // quanto si è mossa: i ritocchi di pochi millimetri non si vedono, chi si bagna o si asciuga sì
    const S = this.s.size, W = this.s.water; let mm = 0;
    for (let y = 0; y < h; y++) for (let x = 0, k = (y0 + y) * S + x0; x < w; x++, k++) { const a = W[k], b = water[y * w + x]; if (a === b) continue; const d = Math.abs(a - b) + ((a >= 50) !== (b >= 50) ? ACQUA_VISTA_MM : 0); if (d > mm) mm = d; W[k] = b; }
    if (!mm) return;
    const c0 = Math.max(0, Math.floor((x0 - 1) / CHUNK)), c1 = Math.min(this.n - 1, Math.floor((x0 + w) / CHUNK));
    const r0 = Math.max(0, Math.floor((y0 - 1) / CHUNK)), r1 = Math.min(this.n - 1, Math.floor((y0 + h) / CHUNK));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const c = this.chunks[cy * this.n + cx];
      if (!c.mossa) c.mossaDa = performance.now();
      c.mossa = (c.mossa ?? 0) + mm; // si rifà in update, uno per volta; intanto resta quella di prima
    }
  }

  private invalidate(c: Chunk) {
    c.mossa = 0;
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
  /** collega la texture dei campi (un texel per cella da k celle fini, T per lato) */
  usaCampi(tex: THREE.Texture, T: number, k: number) {
    this.campiU.uCampi.value = tex;
    this.campiU.uCampiInfo.value.set(T, k, this.half, this.cellM);
    this.campiU.uCampiOn.value = 1;
  }
  /** crescita 0..1 di farro e fave nel giorno corrente (calcolata da campi.ts) */
  campiCrescita(farro: number, fave: number) { this.campiU.uCampiCresce.value.set(farro, fave); }
  get cellMeters(): number { return this.cellM; }
  toScene(gx: number, gy: number): [number, number] { return [gx * this.cellM - this.half, this.half - gy * this.cellM]; }
  toGrid(x: number, z: number): [number, number] { return [Math.round((x + this.half) / this.cellM), Math.round((this.half - z) / this.cellM)]; }

  /** quota del terreno (cm) e acqua (mm) di una cella della griglia */
  cell(gx: number, gy: number): { h: number; w: number } {
    const S = this.s.size;
    if (this.oltre && (gx < 0 || gy < 0 || gx >= S || gy >= S)) {
      const [x, z] = this.toScene(gx, gy);
      return { h: Math.round(this.oltre.quota(x, z) * 100), w: Math.round(this.oltre.profondita(x, z) * 1000) };
    }
    const i = Math.min(S - 1, Math.max(0, gy | 0)) * S + Math.min(S - 1, Math.max(0, gx | 0));
    return { h: this.s.height[i], w: this.s.water[i] };
  }

  /** vegetazione di una cella, dentro o fuori dalla mappa (stessi numeri della griglia) */
  veg(gx: number, gy: number): number {
    const S = this.s.size;
    if (gx >= 0 && gy >= 0 && gx < S && gy < S) return this.s.veg[gy * S + gx];
    if (!this.oltre) return 0;
    const [x, z] = this.toScene(gx, gy); return this.oltre.vegetazione(x, z);
  }
  get materiale(): THREE.Material { return this.mat; }
  private fango = 0; private fangoVisto = 0; private fangoU = { value: 0 };
  /** quanto è torbida l'acqua che scorre, 0..1 (World.torbida) */
  torbida(t: number) { this.fango = t; }
  get materialeAcqua(): THREE.Material { return this.waterMat; }
  /** strade da disegnare sul terreno (src/render/vie.ts); va dato prima del primo disegno */
  usaVie(v: Vie) { for (const k of ["uVieA", "uVieB", "uVieC"] as const) this.vieU[k].value = v.uniforms[k].value as never; }

  /** quota aggiornata (m) della superficie disegnata da vicino: gli stessi triangoli di `build` (src/core/superficie.ts) */
  heightAt(x: number, z: number): number {
    if (this.fuori(x, z)) return this.oltre!.quota(x, z);
    return quotaSuperficie(this.s, (x + this.half) / this.cellM, (this.half - z) / this.cellM);
  }
  /** normale della superficie disegnata (assi della scena, lunga 1): dice pendenza e verso del terreno sotto un oggetto */
  normalAt(x: number, z: number): [number, number, number] {
    if (!this.fuori(x, z)) return normaleSuperficie(this.s, (x + this.half) / this.cellM, (this.half - z) / this.cellM);
    const T = this.oltre!, dx = (T.quota(x + 1, z) - T.quota(x - 1, z)) / 2, dz = (T.quota(x, z + 1) - T.quota(x, z - 1)) / 2, l = Math.sqrt(dx * dx + 1 + dz * dz);
    return [-dx / l, 1 / l, -dz / l];
  }
  /** oltre la mappa di gioco, dove comincia il territorio */
  private fuori(x: number, z: number): boolean { return !!this.oltre && (x < -this.half || z > this.half || x > this.half || z < -this.half); }

  private oraU = { value: 0 };
  /** fa correre le increspature con la corrente (solo aspetto; il livello viene dalla simulazione) */
  animate(tSec: number) {
    this.oraU.value = tSec % 4000;
    if (this.fango !== this.fangoVisto) { // dopo le piogge l'acqua diventa bruna, poi schiarisce: cambia piano
      this.fangoVisto = Math.abs(this.fango - this.fangoVisto) < 0.004 ? this.fango : this.fangoVisto + (this.fango - this.fangoVisto) * 0.02;
      const f = (this.fangoU.value = this.fangoVisto); this.waterMat.roughness = 0.08 + 0.34 * f; // il limo spegne il riflesso del cielo
    }
    this.waterMat.normalMap!.offset.set(tSec * 0.006, tSec * 0.003); // i fiumi fuori dalla mappa leggono solo questo
  }

  /** Sceglie il dettaglio di ogni blocco secondo la distanza; costruisce al massimo `budget` geometrie per fotogramma. */
  private camPrima = new THREE.Vector3(); private daPreparare = 0; private attesa = 0;
  /** finezza secondo la distanza. Cambia solo passando il confine di un 10%: avanti e indietro sulla stessa riga il pezzo non si rifà di continuo */
  private finezza(d: number, ora: number): number {
    const F = telefono ? [180, 480, 1000, 1900] : [250, 600, 1200, 2200], L = (x: number) => { const i = F.findIndex((v) => x < v); return i < 0 ? 4 : i; };
    const w = L(d); if (ora < 0 || w === ora) return w;
    return w > ora ? Math.max(ora, L(d / 1.1)) : Math.min(ora, L(d * 1.1));
  }
  update(cam: THREE.Vector3, budget = telefono ? 1 : 3) {
    // acqua cambiata: un riquadro per fotogramma, prima i vicini; quelli lontani aspettano di più
    const ora = performance.now(); let acqua: Chunk | null = null, voto = 0, acque = telefono ? 1 : 4;
    for (const c of this.chunks) if (c.mossa) {
      const [x, z] = this.toScene(c.cx * CHUNK + CHUNK / 2, c.cy * CHUNK + CHUNK / 2), d = Math.hypot(cam.x - x, cam.z - z), attesa = ora - (c.mossaDa ?? 0);
      if (attesa < (c.mossa >= ACQUA_VISTA_MM ? (d < 400 ? 600 : 1500) : 6000)) continue;
      const v = (attesa + 1) / (d + 100); if (v > voto) { voto = v; acqua = c; }
    }
    if (acqua) { acqua.mossa = 0; this.scanChunk(acqua); acqua.waterLod = -1; }
    for (const c of this.chunks) {
      const [x, z] = this.toScene(c.cx * CHUNK + CHUNK / 2, c.cy * CHUNK + CHUNK / 2);
      const dy = Math.max(0, cam.y - c.maxY);
      const d = Math.hypot(cam.x - x, cam.z - z, dy) - (CHUNK * this.cellM) / 2;
      if (this.oltre && d > 9000) { c.mesh.visible = c.waterMesh.visible = false; c.lod = -1; continue; } // lontano, seguendo una strada: è tutto foschia
      const want = this.finezza(d, c.lod);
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
        if (!c.water || (c.waterLod !== wl && acque > 0)) { // cambi di finezza a pochi per volta: tutti insieme facevano uno scatto
          acque--;
          const v = c.water, n = this.buildWater(c, LOD_STEPS[wl]); c.waterLod = wl;
          if (v && stessaForma(v, n)) { // stessa griglia: si riscrivono i numeri nella memoria video che c'è già
            for (const k of ["position", "color", "aFondo", "aCorr"]) { const a = v.getAttribute(k) as THREE.BufferAttribute; (a.array as Float32Array).set(n.getAttribute(k).array as Float32Array); a.needsUpdate = true; }
            v.index!.array.set(n.index!.array); v.index!.needsUpdate = true; v.setDrawRange(0, n.index!.count); v.boundingBox = n.boundingBox; v.boundingSphere = n.boundingSphere; this.geometryBytes -= bytesOf(n);
          } else { if (v) { this.geometryBytes -= bytesOf(v); v.dispose(); } c.water = n; }
          c.waterMesh.geometry = c.water!;
        }
        c.waterMesh.visible = true;
      } else c.waterMesh.visible = false;
      // libera i livelli molto più fini dell'attuale per contenere la memoria; quelli più grossi pesano poco e restano pronti
      for (let i = 0; i < c.geos.length; i++) {
        const g = c.geos[i];
        if (g && i < use - (i ? 2 : 1)) { this.geometryBytes -= bytesOf(g); g.dispose(); c.geos[i] = null; }
      }
    }
    // vista ferma e niente da rifare: si preparano le finezze vicine, un pezzo ogni tanto. Muovendosi sono già pronte
    const ferma = cam.distanceToSquared(this.camPrima) < 0.25; this.camPrima.copy(cam);
    if (!ferma || budget <= 0 || ++this.attesa < (telefono ? 4 : 1)) return;
    this.attesa = 0;
    for (let k = 0; k < this.chunks.length; k++) {
      const c = this.chunks[this.daPreparare = (this.daPreparare + 1) % this.chunks.length]; if (c.lod < 1) continue;
      const i = !c.geos[2] ? 2 : !c.geos[3] ? 3 : !c.geos[4] ? 4 : !c.geos[1] && c.lod <= 2 ? 1 : -1;
      if (i > 0) { c.geos[i] = this.build(c, LOD_STEPS[i]); return; }
    }
  }

  /** giorno dell'anno (0 = 1 gennaio): il prato cambia colore con le stagioni */
  giorno(g: number) { const t = tintaStagione(g); this.stagioneU.value.set(t[0], t[1], t[2]); }

  meshes(): THREE.Object3D[] { return this.chunks.map((c) => c.mesh); }

  private build(c: Chunk, step: number): THREE.BufferGeometry {
    const S = this.s.size, H = this.s.height, W = this.s.water, So = this.s.soil, V = this.s.veg;
    const g = CHUNK / step + 1;
    const vcount = g * g + 4 * g;
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), col = new Float32Array(vcount * 3), uv = new Float32Array(vcount * 2);
    const bosco = new Float32Array(vcount); // quanto il vertice è bosco (0..1)
    const prato = new Float32Array(vcount); // quanto il vertice è erba: riceve la tinta di stagione nello shader
    const tp: [number, number, number] = [1, 1, 1];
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
        uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
        const s = Math.max(1, step);
        const dx = (hAt(gx + s, gy) - hAt(gx - s, gy)) / (2 * s * this.cellM);
        const dzN = (hAt(gx, gy + s) - hAt(gx, gy - s)) / (2 * s * this.cellM); // verso nord = -z
        const nx = -dx, ny = 1, nz = dzN; const l = Math.hypot(nx, ny, nz);
        nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
        let [r, gg, b] = SOIL_RGB[So[idx]] ?? SOIL_RGB[0];
        // la vegetazione sta in celle da 10 m: il colore è la media di quattro punti intorno, spostati a caso di qualche
        // metro, così il margine del bosco è frastagliato e sfumato e non a scalini
        let vr = 0, vg = 0, vb = 0;
        for (let q = 0; q < 4; q++) {
          const a = h2(gx + q * 517, gy - q * 91) * 6.283, d = 1.5 + h2(gy + q * 37, gx + 11) * 4;
          const iv = V[cl(gy + Math.round(Math.sin(a) * d)) * S + cl(gx + Math.round(Math.cos(a) * d))], v = VEG_RGB[iv];
          if (iv === 3) bosco[k] += 0.25;
          vr += v ? v[0] * 0.7 + r * 0.3 : r; vg += v ? v[1] * 0.7 + gg * 0.3 : gg; vb += v ? v[2] * 0.7 + b * 0.3 : b;
        }
        r = vr / 4; gg = vg / 4; b = vb / 4;
        const vv = V[idx];
        if (vv === 1 || vv === 2 || vv === 4) {
          // macchie di prato più secco o più verde, uguali a quelle dell'erba sopra (vegetazione_colore.ts)
          tintaPrato(seccoVerde((gx0 + i * step) * this.cellM, (gy0 + j * step) * this.cellM), tp);
          r *= tp[0]; gg *= tp[1]; b *= tp[2];
          prato[k] = vv === 1 ? 1 : 0.6;
        }
        if (W[idx] >= 50) { r *= 0.7; gg *= 0.75; b *= 0.7; prato[k] = 0; }
        else if (step <= 2) { // riva bagnata: la terra a due celle dall'acqua è più scura
          let vicina = 0; for (const [a, o] of RIVA) if (W[cl(gy + o) * S + cl(gx + a)] >= 50) vicina = Math.max(vicina, Math.abs(a) + Math.abs(o) < 2 ? 1 : 0.5);
          if (vicina) { const s = 1 - 0.38 * vicina; r *= s; gg *= s; b *= s * 1.03; prato[k] *= 1 - 0.6 * vicina; }
        }
        const op = this.s.opera[idx];
        if (op === 1) { r = 0.62; gg = 0.5; b = 0.33; } // argine: terra battuta
        else if (op === 6) { r = 0.55; gg = 0.46; b = 0.3; } // diga: terra compattata
        else if (op === 2 || op === 4 || op === 5 || op === 7 || op === 8 || op === 11 || op === 12) { r = 0.36; gg = 0.25; b = 0.15; } // legno
        else if (op === 3 || op === 9 || op === 10) { r = 0.55; gg = 0.53; b = 0.49; } // pietra
        else if (op === 15) { r = 0.33; gg = 0.27; b = 0.2; } // canaletto: fondo scavato, terra bagnata
        else if (op === 13 || op === 14) { r = 0.62; gg = 0.5; b = 0.33; } // uscita della bocca: terra dell'argine
        if (op !== 0) prato[k] = 0;
        else if (W[idx] < 50) {
          // fianco ripido: tufo a strati orizzontali al posto dell'erba, così il colle si legge anche da lontano
          const dr = this.rivaA(gx, gy);
          if (dr < 50 && y < 10) { // rive del Tevere: spiagge a tratti, altrove terra tagliata e poi erba
            const px = gx * this.cellM, pz = gy * this.cellM, m = rumoreRiva(px / 165, pz / 165), B = 5 + 46 * Math.max(0, m - 0.42) * 1.7 + (rumoreRiva(px / 23 + 7, pz / 23) - 0.5) * 9, sab = 1 - sfumaRiva(B * 0.6, B + 2, dr), tg = m < 0.4 ? 1 - sfumaRiva(3, 9, dr) : 0;
            if (sab > 0 && !tg) { r += (0.74 - r) * sab; gg += (0.66 - gg) * sab; b += (0.48 - b) * sab; prato[k] *= 1 - sab; } else if (tg) { r += (0.40 - r) * tg; gg += (0.29 - gg) * tg; b += (0.19 - b) * tg; prato[k] *= 1 - tg; }
          }
          const rx = gx * this.cellM - this.half, rz = this.half - gy * this.cellM, ro = affiora(Math.hypot(dx, dzN), rx, rz, y, false);
          if (ro > 0) {
            tintaRoccia(rx, rz, y, false, tr);
            r += (tr[0] - r) * ro; gg += (tr[1] - gg) * ro; b += (tr[2] - b) * ro; prato[k] = prato[k] * (1 - ro) - ro; bosco[k] *= 1 - ro;
          }
          // valli più scure e crinali più chiari: dice la forma anche dove il sole batte piatto
          const conca = (hAt(gx - 9, gy) + hAt(gx + 9, gy) + hAt(gx, gy - 9) + hAt(gx, gy + 9)) / 4 - y, om = 1 - Math.max(-0.14, Math.min(0.26, conca * 0.075));
          r *= om; gg *= om; b *= om;
        }
        const t = Math.min(1, Math.max(0, (y - 10) / 60)) * 0.12; // le alture un po' più chiare
        // i colori sono scritti in sRGB: il materiale li vuole lineari
        col[k * 3] = lin(r + t); col[k * 3 + 1] = lin(gg + t); col[k * 3 + 2] = lin(b + t * 0.7);
      }
    // bordi abbassati: copia dei vertici di contorno SKIRT_M metri più in basso
    const border: number[] = [];
    for (let i = 0; i < g; i++) border.push(i); // sud
    for (let j = 1; j < g; j++) border.push(j * g + g - 1); // est
    for (let i = g - 2; i >= 0; i--) border.push((g - 1) * g + i); // nord
    for (let j = g - 2; j >= 1; j--) border.push(j * g); // ovest
    for (const src of border) {
      pos[k * 3] = pos[src * 3]; pos[k * 3 + 1] = pos[src * 3 + 1] - SKIRT_M; pos[k * 3 + 2] = pos[src * 3 + 2];
      nor.set(nor.subarray(src * 3, src * 3 + 3), k * 3); col.set(col.subarray(src * 3, src * 3 + 3), k * 3); prato[k] = prato[src]; bosco[k] = bosco[src];
      uv.set(uv.subarray(src * 2, src * 2 + 2), k * 2);
      k++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor.subarray(0, k * 3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col.subarray(0, k * 3), 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv.subarray(0, k * 2), 2));
    geo.setAttribute("aPrato", new THREE.BufferAttribute(prato.subarray(0, k), 1));
    geo.setAttribute("aBosco", new THREE.BufferAttribute(bosco.subarray(0, k), 1));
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
    const pos = new Float32Array(g * g * 3), nor = new Float32Array(g * g * 3), col = new Float32Array(g * g * 3), uv = new Float32Array(g * g * 2);
    const wet = new Uint8Array(g * g), lvl = new Float32Array(g * g), gnd = new Float32Array(g * g);
    const gx0 = c.cx * CHUNK, gy0 = c.cy * CHUNK;
    const cl = (v: number) => (v < 0 ? 0 : v > S - 1 ? S - 1 : v);
    for (let j = 0, k = 0; j < g; j++)
      for (let i = 0; i < g; i++, k++) {
        const idx = cl(gy0 + j * step) * S + cl(gx0 + i * step);
        const w = W[idx];
        const [x, z] = this.toScene(gx0 + i * step, gy0 + j * step);
        wet[k] = w >= 50 ? 1 : 0; // acqua in mm
        gnd[k] = H[idx] / 100;
        lvl[k] = gnd[k] + w / 1000; // pelo dell'acqua reale della simulazione
        pos[k * 3] = x; pos[k * 3 + 2] = z;
        uv[k * 2] = x / 24; uv[k * 2 + 1] = z / 24;
        nor[k * 3 + 1] = 1;
        const deep = Math.min(1, w / 2500); // colori in spazio lineare: acqua torbida di fiume, più scura dove è profonda
        col[k * 3] = 0.115 - 0.103 * deep; col[k * 3 + 1] = 0.140 - 0.082 * deep; col[k * 3 + 2] = 0.088 - 0.022 * deep;
      }
    // Riva: i vertici asciutti fino a due passi dall'acqua prendono il pelo dei vicini bagnati, ma restano
    // sotto il loro terreno. La superficie taglia così la sponda alla quota reale dell'acqua (riva continua,
    // non a gradini) e non copre mai terra asciutta.
    const ring = new Uint8Array(g * g); // 0 bagnato, 1 e 2 riva, 3 lontano
    for (let k = 0; k < g * g; k++) ring[k] = wet[k] ? 0 : 3;
    for (let r = 1; r <= 2; r++)
      for (let j = 0, k = 0; j < g; j++)
        for (let i = 0; i < g; i++, k++) {
          if (ring[k] !== 3) continue;
          let sum = 0, n = 0;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= g || jj >= g) continue;
            const kk = jj * g + ii;
            if (ring[kk] < r) { sum += lvl[kk]; n++; }
          }
          if (n) { ring[k] = r; lvl[k] = sum / n; }
        }
    for (let k = 0; k < g * g; k++) pos[k * 3 + 1] = ring[k] === 0 ? lvl[k] : ring[k] < 3 ? Math.min(lvl[k], gnd[k] - 0.05) : gnd[k] - 0.6;
    const fondo = new Float32Array(g * g); for (let k = 0; k < g * g; k++) fondo[k] = pos[k * 3 + 1] - gnd[k]; // m d'acqua; sotto zero dove è asciutto
    // corrente: a valle lungo la pendenza del pelo dell'acqua; nel Tevere, che è in piano, lungo il suo asse. z = quanto salta
    const corr = new Float32Array(g * g * 3), mPasso = step * this.cellM;
    for (let j = 0, k = 0; j < g; j++) for (let i = 0; i < g; i++, k++) {
      if (ring[k] > 1) continue;
      const q = (a: number, b: number) => { const n = Math.min(g - 1, Math.max(0, j + b)) * g + Math.min(g - 1, Math.max(0, i + a)); return ring[n] <= 1 ? lvl[n] : lvl[k]; };
      const px = (q(-1, 0) - q(1, 0)) / (2 * mPasso), pz = (q(0, 1) - q(0, -1)) / (2 * mPasso), l = Math.hypot(px, pz); // verso nord = -z
      if (l > 0.0015) { const v = Math.min(1.6, 0.5 + l * 12) / l; corr[k * 3] = px * v; corr[k * 3 + 1] = pz * v; corr[k * 3 + 2] = l; }
      else if (W[cl(gy0 + j * step) * S + cl(gx0 + i * step)] > 1200) { const [a, b] = correnteTevere(pos[k * 3], pos[k * 3 + 2]); corr[k * 3] = a; corr[k * 3 + 1] = b; }
    }
    const idx: number[] = [];
    for (let j = 0; j < g - 1; j++)
      for (let i = 0; i < g - 1; i++) {
        const a = j * g + i, b = a + 1, cc = a + g, d = cc + 1;
        if (Math.min(ring[a], ring[b], ring[cc], ring[d]) <= 1) idx.push(a, b, cc, b, d, cc);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setAttribute("aCorr", new THREE.BufferAttribute(corr, 3));
    geo.setAttribute("aFondo", new THREE.BufferAttribute(fondo, 1));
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

function h2(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function lin(c: number): number { return Math.pow(Math.min(1, c), 2.2); }

function bytesOf(g: THREE.BufferGeometry): number {
  let b = 0;
  for (const k in g.attributes) b += (g.attributes[k].array as ArrayLike<number> & { byteLength: number }).byteLength;
  return b;
}
