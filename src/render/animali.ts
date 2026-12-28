// Animali delle greggi disegnati con le animazioni "cotte" in texture (VAT): all'avvio ogni clip (fermo, passo,
// pascolo) di ogni livello di dettaglio viene campionata sullo scheletro una volta sola, e le posizioni/normali dei
// vertici finiscono in una texture. Poi ogni specie×LOD è UNA InstancedMesh: la scheda grafica legge il fotogramma
// giusto per ogni capo, senza scheletri né mixer sul processore. Centinaia di capi costano 3 chiamate per specie.
// Le posizioni arrivano dal worker (src/sim/greggi_moto.ts, messaggio {t:"greggi"}) circa una volta al secondo e qui
// vengono interpolate fra un messaggio e l'altro (il disegno sta indietro di un intervallo, come nei giochi in rete).
// Limiti noti: cambio di clip senza dissolvenza; cammino in linea retta (deciso dal worker); niente piccoli/adulti.
import { usati } from "./istanze";
import * as THREE from "three";
import { illumina } from "./fuochi_shader";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OmbreTerra } from "./ombre_terra";
import { telefono } from "./scena";
import { soloInScheda } from "./immagini";
import { attesa } from "../prova/leggera";
import { AMBIENTE_LAMBERT } from "./alberi";
import type { TerrainRenderer } from "./terrain";
import type { StatoMotoGreggi } from "../sim/greggi_moto";

/** stesso ordine di SPECIE_MOTO in src/sim/greggi_moto.ts (indice nel campo specie dello stato) */
export const SPECIE_DISEGNO = ["pecora", "capra", "maiale", "bue", "asino", "cavallo", "cane"] as const; // cane = SPECIE_CANE
/** fauna selvatica (seconda istanza del renderer, pacco public/animali/fauna.json): stesso ordine di SPECIE_FAUNA + lupo */
export const FAUNA_DISEGNO = ["capriolo", "cinghiale", "cervo", "lepre", "volpe", "lupo"] as const;
/** 0 fermo, 1 passo, 2 pascolo, 4 trotto (stessi numeri di AZIONE del movimento greggi), 3 tiro (giogo, strascico, basto carico) */
const CLIP = ["fermo", "passo", "pascolo", "tiro", "trotto"] as const;
/** stato degli animali da lavoro (messaggio {t:"animaliLavoro"} del worker) → clip */
export const LAVORO = { va: 0, ara: 1, traina: 2, bastoCarico: 3, bastoVuoto: 4, riposo: 5, /** col basto ma fermo: si carica o si scarica */ bastoFermoCarico: 6, bastoFermoVuoto: 7 } as const;
const CLIP_LAVORO = [1, 3, 3, 3, 1, 0, 0, 0];

/** animali al lavoro: posizioni in celle come le greggi, più posto (id dell'economia) e stato (LAVORO) */
export interface StatoAnimaliLavoro {
  n: number; specie: Uint8Array; x: Float32Array; y: Float32Array; dir: Float32Array; stato: Uint8Array; posto: Int32Array;
}

/** posizioni interpolate fra due messaggi del worker (il disegno sta indietro di un intervallo) */
class Branco {
  n = 0; prevX = new Float32Array(0); prevY = new Float32Array(0); curX = new Float32Array(0); curY = new Float32Array(0);
  dir = new Float32Array(0); rot = new Float32Array(0); sp = new Uint8Array(0); az = new Uint8Array(0);
  private tPrev = 0; private tCur = 0;
  imposta(n: number, x: Float32Array, y: Float32Array, dir: Float32Array, sp: Uint8Array, az: Uint8Array) {
    const ora = performance.now();
    if (n !== this.n) {
      // capi cambiati (nati, morti, macellati, mandati al lavoro): si riparte senza interpolare
      this.n = n; this.prevX = Float32Array.from(x); this.prevY = Float32Array.from(y);
      this.rot = new Float32Array(n).map((_, i) => Math.PI / 2 - dir[i]);
      this.tPrev = ora - 1000;
    } else {
      // si riparte da dove il disegno è ora, così non salta se il messaggio arriva in anticipo o in ritardo
      const a = this.alfa(ora);
      for (let i = 0; i < n; i++) {
        this.prevX[i] += (this.curX[i] - this.prevX[i]) * a; this.prevY[i] += (this.curY[i] - this.prevY[i]) * a;
      }
      this.tPrev = this.tCur;
    }
    this.curX = Float32Array.from(x); this.curY = Float32Array.from(y);
    this.dir = Float32Array.from(dir); this.sp = Uint8Array.from(sp); this.az = Uint8Array.from(az);
    this.tCur = ora;
  }
  alfa(ora: number): number {
    const intervallo = Math.min(3000, Math.max(100, this.tCur - this.tPrev));
    return Math.min(1, Math.max(0, (ora - this.tCur) / intervallo));
  }
  /** posizione in celle e rotazione (si gira verso dove cammina; da fermo tiene la direzione) */
  muovi(i: number, a: number, giro: number): [number, number, number] {
    const gx = this.prevX[i] + (this.curX[i] - this.prevX[i]) * a, gy = this.prevY[i] + (this.curY[i] - this.prevY[i]) * a;
    const dx = this.curX[i] - this.prevX[i], dy = this.curY[i] - this.prevY[i];
    const voluto = dx * dx + dy * dy > 1e-6 ? Math.atan2(dy, dx) : Math.PI / 2 - this.dir[i];
    let diff = voluto - this.rot[i]; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.rot[i] += diff * giro;
    return [gx, gy, this.rot[i]];
  }
}
const FPS = 10;                                   // fotogrammi cotti al secondo (interpolati nella scheda grafica)
const LARGHEZZA = 2048;                           // larghezza della texture delle animazioni
/** la texture delle animazioni è il pezzo più pesante del gioco in memoria: un solo gruppo di 4 interi per vertice e fotogramma
 *  (x, y, z fra -PORTATA e +PORTATA metri, passi di 0,12 mm; nel quarto la normale, 8+8 bit). Dopo il caricamento nella scheda grafica la copia si butta. */
const PORTATA = 4;
const ottetto = (v: number) => Math.round((v * 0.5 + 0.5) * 255);
export function impacca(d: Uint16Array, o: number, x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  const q = (v: number) => Math.max(0, Math.min(65535, Math.round((v / PORTATA * 0.5 + 0.5) * 65535)));
  d[o] = q(x); d[o + 1] = q(y); d[o + 2] = q(z);
  // normale "a ottaedro": due numeri al posto di tre
  const l = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1; let u = nx / l, v = ny / l;
  if (nz < 0) { const a = u; u = (1 - Math.abs(v)) * (a >= 0 ? 1 : -1); v = (1 - Math.abs(a)) * (v >= 0 ? 1 : -1); }
  d[o + 3] = ottetto(u) * 256 + ottetto(v);
}
const DIST = telefono ? [15, 45, 220] : [30, 90, 450]; // metri: LOD0 sotto, LOD1, LOD2, oltre niente
const OMBRE_LOD = telefono ? 0 : 1;               // gettano ombra solo i LOD fino a questo

/** mantelli per specie: colore che moltiplica quello del modello, con quanto è comune. Le razze dell'VIII secolo a.C. non si conoscono
 *  nei colori: capi misti, maiali setolosi e scuri [Probabile], quote [Ipotesi]. */
const MANTELLI: Record<string, [number, number, number, number][]> = {
  pecora: [[1.04, 1, 0.92, 5], [0.98, 0.88, 0.72, 3], [0.62, 0.56, 0.50, 1.5], [0.36, 0.27, 0.21, 1.5], [0.24, 0.21, 0.20, 0.7]],
  capra: [[0.85, 1.05, 1.15, 3], [1.75, 2.15, 2.35, 2], [3.2, 4.5, 5.6, 1.6], [0.36, 0.48, 0.58, 2], [1.45, 1.45, 1.25, 1.6]],
  maiale: [[0.33, 0.35, 0.33, 4], [0.20, 0.23, 0.24, 3], [0.46, 0.42, 0.35, 2], [0.66, 0.72, 0.68, 0.6]],
  bue: [[1, 1, 1, 3], [1.22, 1.30, 1.42, 2.5], [0.72, 0.62, 0.56, 2], [0.86, 0.76, 0.66, 2]],
  asino: [[1, 1, 1, 4], [0.78, 0.70, 0.64, 2], [0.55, 0.52, 0.52, 1]],
  cavallo: [[1, 1, 1, 3], [0.55, 0.50, 0.50, 1.5], [1.7, 1.45, 1.15, 1.5], [2.3, 2.9, 3.6, 0.8]],
  cane: [[1, 1, 1, 2], [0.5, 0.45, 0.42, 1.5], [1.5, 1.4, 1.25, 1]],
};
/** mezza lunghezza, mezza larghezza e altezza (m) per l'ombra a terra */
const IMPRONTE: Record<string, [number, number, number]> = { pecora: [0.46, 0.22, 0.65], capra: [0.46, 0.19, 0.7], maiale: [0.52, 0.22, 0.6], bue: [0.95, 0.33, 1.3], asino: [0.68, 0.23, 1.05], cavallo: [0.85, 0.27, 1.35], cane: [0.32, 0.12, 0.48],
  capriolo: [0.48, 0.17, 0.75], cinghiale: [0.6, 0.23, 0.8], cervo: [0.8, 0.25, 1.2], lepre: [0.2, 0.09, 0.25], volpe: [0.34, 0.11, 0.38], lupo: [0.52, 0.16, 0.72] };
const mantello = new THREE.Color();
function scegliMantello(nome: string, seme: number, sale: number): THREE.Color {
  const t = MANTELLI[nome], h = (Math.imul(Math.round(seme * 16) + 1 + sale * 977, 2654435761) >>> 0) / 4294967296, v = 0.92 + ((h * 97) % 1) * 0.16;
  if (!t) return mantello.setRGB(v, v, v);
  let u = h * t.reduce((a, q) => a + q[3], 0), s = t[0]; for (const q of t) { if (u < q[3]) { s = q; break; } u -= q[3]; }
  return mantello.setRGB(s[0] * v, s[1] * v, s[2] * v);
}

interface Lod { mesh: THREE.InstancedMesh; ani: THREE.InstancedBufferAttribute; n: number }
interface Specie { lod: Lod[]; clip: { inizio: number; n: number }[]; velPasso: number; geo: THREE.BufferGeometry[]; mat: THREE.Material[]; dep: THREE.Material[] }

const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), su = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3();

export class AnimaliRenderer {
  readonly group = new THREE.Group();
  private ombre = new OmbreTerra(telefono ? 160 : 300);
  /** velocità del gioco (×1, ×5): le zampe vanno a tempo con lo spostamento */
  ritmo = 1;
  private specie: (Specie | null)[];
  private uniforms = { uTempo: { value: 0 } };
  private greggi = new Branco();
  private lavoro = new Branco();
  private lavoroPosto = new Int32Array(0);
  private attrezzi: Attrezzi;
  private pronto = false;

  /** nomi: le specie di questo renderer (greggi e lavoro, oppure fauna selvatica), nell'ordine degli indici del worker */
  /** quota su cui poggiano, se non è solo il terreno (ponti e chiatte) */
  suolo: ((x: number, z: number) => number) | null = null;
  constructor(private terrain: TerrainRenderer, readonly nomi: readonly string[] = SPECIE_DISEGNO) {
    this.attrezzi = new Attrezzi(this.group); this.group.add(this.ombre.mesh);
    this.specie = nomi.map(() => null);
  }

  /** nuovo stato delle greggi dal worker */
  imposta(s: StatoMotoGreggi) {
    const ora = performance.now(), a = this.greggi.alfa(ora), prima = this.barche, uguali = s.n === this.greggi.n;
    this.greggi.imposta(s.n, s.x, s.y, s.dir, s.specie, s.azione);
    // chi era a bordo riparte da dove si vedeva, non dal mezzo della barca
    if (uguali && this.bordo) for (let i = 0; i < s.n; i++) if (this.bordo[i] && this.visti[i * 2]) { this.greggi.prevX[i] = this.visti[i * 2]; this.greggi.prevY[i] = this.visti[i * 2 + 1]; }
    this.barche = (s.barche ?? []).map((b) => { const q = prima.find((k) => k.chiave === b.chiave); return { chiave: b.chiave, da: q ? q.da + (q.a - q.da) * a : b.u, a: b.u }; });
    this.saliti = uguali ? this.bordo : null; this.bordo = s.bordo ?? null; this.posto = s.posto ?? null; if (this.visti.length !== s.n * 2) this.visti = new Float32Array(s.n * 2);
  }
  private barche: { chiave: string; da: number; a: number }[] = []; private bordo: Uint8Array | null = null; private saliti: Uint8Array | null = null; private posto: Float32Array | null = null; private visti = new Float32Array(0);
  /** barche che passano le greggi in questo fotogramma, per Chiatte.greggi */
  traghetti(): Map<string, number> { const a = this.greggi.alfa(performance.now()); return new Map(this.barche.map((b) => [b.chiave, b.da + (b.a - b.da) * a])); }
  /** cella di un punto della barca disegnata (avanti e di lato, in metri) */
  aBordo: ((chiave: string, avanti: number, lato: number) => [number, number] | null) | null = null;

  /** messaggio {t:"animaliLavoro", lista} del worker (src/sim/animali_lavoro_moto.ts): specie per nome o per indice */
  /** celle esatte di questo fotogramma, nell'ordine dell'ultima lista mandata (null = quelle dei messaggi) */
  precisi: [number, number][] | null = null;
  impostaLavoroLista(lista: { specie: string | number; posto: number; stato: number; x: number; y: number; dir: number }[]) {
    const n = lista.length;
    const s: StatoAnimaliLavoro = { n, specie: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), dir: new Float32Array(n), stato: new Uint8Array(n), posto: new Int32Array(n) };
    lista.forEach((a, i) => {
      s.specie[i] = typeof a.specie === "number" ? a.specie : Math.max(0, this.nomi.indexOf(a.specie as string));
      s.x[i] = a.x; s.y[i] = a.y; s.dir[i] = a.dir; s.stato[i] = a.stato; s.posto[i] = a.posto;
    });
    this.impostaLavoro(s);
  }

  /** nuovo stato degli animali al lavoro dal worker (escono dal gregge e seguono il loro posto) */
  impostaLavoro(s: StatoAnimaliLavoro) {
    this.lavoro.imposta(s.n, s.x, s.y, s.dir, s.specie, s.stato);
    this.lavoroPosto = Int32Array.from(s.posto);
  }

  /** modelli: {glb: {specie: base64}, meta: {specie: {clip: {passo: {velocita_ms}}}}} come per gli alberi */
  async carica(url: string) {
    await attesa;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`animali non trovati (${res.status})`);
    const pacco = (await res.json()) as { glb: Record<string, string>; meta: Record<string, { clip: Record<string, { velocita_ms?: number }> }> };
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    for (const [k, nome] of this.nomi.entries()) {
      const b64 = pacco.glb[nome]; if (!b64) continue;
      const bin = atob(b64); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      // una specie che non si carica non deve fermare le altre
      try {
        const g = await loader.parseAsync(buf.buffer, "");
        soloInScheda(g.scene);
        this.specie[k] = this.cuoci(g.scene, g.animations, nome, pacco.meta[nome]?.clip.passo?.velocita_ms ?? 0.25);
      } catch (err) { console.error(`animale ${nome} non caricato:`, err); }
    }
    this.pronto = true;
  }

  /** campiona le clip di ogni LOD e prepara le InstancedMesh */
  private cuoci(scene: THREE.Object3D, clips: THREE.AnimationClip[], nome: string, velPasso: number): Specie {
    const mixer = new THREE.AnimationMixer(scene);
    const out: Specie = { lod: [], clip: [], velPasso, geo: [], mat: [], dep: [] };
    let inizio = 0;
    for (const c of CLIP) {
      const clip = clips.find((x) => x.name === c);
      if (!clip) { out.clip.push(out.clip[0]); continue; } // gesto che la specie non ha: gli stessi fotogrammi di "fermo", non una copia
      const n = Math.max(2, Math.round(clip.duration * FPS));
      out.clip.push({ inizio, n }); inizio += n;
    }
    const fotogrammi = inizio;
    for (let l = 0; l < 3; l++) {
      const sm = scene.getObjectByName(`${nome}_LOD${l}`) as THREE.SkinnedMesh | undefined;
      if (!sm?.isSkinnedMesh) continue;
      const geoSrc = sm.geometry, nv = geoSrc.getAttribute("position").count;
      const P = geoSrc.getAttribute("position"), N = geoSrc.getAttribute("normal");
      const J = geoSrc.getAttribute("skinIndex"), W = geoSrc.getAttribute("skinWeight");
      const texel = fotogrammi * nv, alt = Math.ceil(texel / LARGHEZZA);
      const dati = new Uint16Array(LARGHEZZA * alt * 4);
      const skin = new THREE.Matrix4(), tot = new THREE.Matrix4(), nm = new THREE.Matrix3(), bm = new THREE.Matrix4();
      const v = new THREE.Vector3(), nn = new THREE.Vector3();
      for (const [ci, c] of CLIP.entries()) {
        const clip = clips.find((x) => x.name === c); if (!clip) continue;
        mixer.stopAllAction();
        const act = mixer.clipAction(clip); act.reset().play();
        const { inizio: f0, n } = out.clip[ci];
        for (let f = 0; f < n; f++) {
          mixer.setTime((f / n) * clip.duration);
          scene.updateMatrixWorld(true);
          sm.skeleton.update();
          const B = sm.skeleton.boneMatrices!;
          for (let i = 0; i < nv; i++) {
            // matrice della pelle: somma pesata delle ossa, poi bind e posizione del nodo (come lo shader di three)
            skin.elements.fill(0);
            for (let k = 0; k < 4; k++) {
              const w = W.getComponent(i, k); if (w === 0) continue;
              bm.fromArray(B, J.getComponent(i, k) * 16);
              for (let e = 0; e < 16; e++) skin.elements[e] += bm.elements[e] * w;
            }
            tot.multiplyMatrices(sm.bindMatrixInverse, skin).multiply(sm.bindMatrix).premultiply(sm.matrixWorld);
            v.fromBufferAttribute(P, i).applyMatrix4(tot);
            nn.fromBufferAttribute(N, i).applyMatrix3(nm.getNormalMatrix(tot)).normalize();
            impacca(dati, ((f0 + f) * nv + i) * 4, v.x, v.y, v.z, nn.x, nn.y, nn.z);
          }
        }
      }
      const tex = new THREE.DataTexture(dati, LARGHEZZA, alt, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
      tex.needsUpdate = true;
      tex.onUpdate = () => { (tex.image as { data: unknown }).data = null; }; // ora sta nella scheda grafica
      // geometria: solo uv + indice del vertice (posizione e normale vengono dalla texture)
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); // segnaposto, non letto
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      const uv = geoSrc.getAttribute("uv");
      if (uv) { const u = new Float32Array(nv * 2); for (let i = 0; i < nv; i++) { u[i * 2] = uv.getX(i); u[i * 2 + 1] = uv.getY(i); } geo.setAttribute("uv", new THREE.BufferAttribute(u, 2)); }
      geo.setAttribute("aVid", new THREE.BufferAttribute(Float32Array.from({ length: nv }, (_, i) => i), 1));
      if (geoSrc.index) geo.setIndex(geoSrc.index.clone());
      const mat = this.materiale(sm.material as THREE.MeshStandardMaterial, tex, nv);
      const dep = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      this.vat(dep, tex, nv);
      out.geo.push(geo); out.mat.push(mat); out.dep.push(dep);
      out.lod.push(this.nuovaLod(geo, mat, dep, l, 64));
    }
    mixer.stopAllAction();
    return out;
  }

  private nuovaLod(geo: THREE.BufferGeometry, mat: THREE.Material, dep: THREE.Material, l: number, cap: number): Lod {
    const ani = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    ani.setUsage(THREE.DynamicDrawUsage);
    const g = geo.clone(); g.setAttribute("aAni", ani);
    const mesh = new THREE.InstancedMesh(g, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.customDepthMaterial = dep;
    mesh.castShadow = l <= OMBRE_LOD; mesh.receiveShadow = !telefono;
    mesh.frustumCulled = false; mesh.count = 0;
    this.group.add(mesh);
    return { mesh, ani, n: 0 };
  }

  private materiale(m: THREE.MeshStandardMaterial, tex: THREE.DataTexture, nv: number): THREE.Material {
    let mat: THREE.Material;
    if (telefono) {
      // come gli alberi: Lambert non legge la luce del cielo, la si rende con un'emissione attenuata
      mat = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, emissiveMap: m.map, emissive: m.color.clone().multiplyScalar(AMBIENTE_LAMBERT) });
    } else {
      mat = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, color: m.color, roughness: m.roughness, metalness: 0 });
    }
    this.vat(mat, tex, nv);
    return illumina(mat);
  }

  /** sostituisce posizione e normale con quelle lette dalla texture delle animazioni */
  private vat(mat: THREE.Material, tex: THREE.DataTexture, nv: number) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTempo = this.uniforms.uTempo;
      sh.uniforms.uVat = { value: tex };
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>
uniform float uTempo; uniform highp usampler2D uVat;
attribute float aVid; attribute vec4 aAni; // fotogramma iniziale, n fotogrammi, fotogrammi al secondo, fase
uvec4 vatLeggi(float f) { int idx = int(f) * ${nv} + int(aVid); return texelFetch(uVat, ivec2(idx % ${LARGHEZZA}, idx / ${LARGHEZZA}), 0); }
vec3 vatPos(uvec4 t) { return (vec3(t.xyz) / 65535.0 * 2.0 - 1.0) * ${PORTATA.toFixed(1)}; }
vec3 vatNor(uvec4 t) {
  vec2 e = vec2(float(t.w >> 8u), float(t.w & 255u)) / 255.0 * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float g = max(-n.z, 0.0);
  n.xy += vec2(n.x >= 0.0 ? -g : g, n.y >= 0.0 ? -g : g); return normalize(n);
}
vec3 vatP, vatN;
void vatMix() {
  float ff = mod(uTempo * aAni.z + aAni.w, aAni.y);
  float f0 = floor(ff), f1 = f0 + 1.0; if (f1 >= aAni.y) f1 = 0.0;
  uvec4 a = vatLeggi(aAni.x + f0), b = vatLeggi(aAni.x + f1);
  vatP = mix(vatPos(a), vatPos(b), ff - f0); vatN = normalize(mix(vatNor(a), vatNor(b), ff - f0));
}`)
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vatN;")
        .replace("void main() {", "void main() {\nvatMix();")
        .replace("#include <begin_vertex>", "vec3 transformed = vatP;\nvSu = clamp(vatN.y * 0.5 + 0.5, 0.0, 1.0);")
        .replace("#include <common>", "#include <common>\nvarying float vSu;");
      // pancia e zampe in ombra, dorso in luce: il corpo si legge anche sul telefono, dove la luce è semplice
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vSu;")
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= mix(0.60, 1.08, vSu);")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif\ntotalEmissiveRadiance *= mix(0.45, 1.10, vSu);");
    };
    mat.customProgramCacheKey = () => `vat${nv}`;
  }

  /** posti delle greggi (x, z a coppie, in metri di scena); null finché i modelli non sono pronti */
  posti(): number[] | null {
    if (!this.pronto) return null;
    const b = this.greggi, p: number[] = []; for (let i = 0; i < b.n; i++) p.push(...this.terrain.toScene(b.curX[i], b.curY[i]));
    return p;
  }

  /** a ogni fotogramma: posizioni interpolate, LOD per distanza, clip per azione, attrezzi */
  aggiorna(camera: THREE.Camera, dt: number) {
    this.uniforms.uTempo.value += dt;
    if (!this.pronto) return;
    const ora = performance.now();
    // capienza: si allargano le InstancedMesh se i capi di una specie sono troppi
    const conta = new Int32Array(this.nomi.length);
    for (const b of [this.greggi, this.lavoro]) for (let i = 0; i < b.n; i++) conta[b.sp[i]]++;
    for (const [k, s] of this.specie.entries()) {
      if (!s) continue;
      for (const [l, lod] of s.lod.entries()) {
        lod.n = 0;
        if (lod.mesh.instanceMatrix.count < conta[k]) {
          this.group.remove(lod.mesh); lod.mesh.dispose();
          s.lod[l] = this.nuovaLod(s.geo[l], s.mat[l], s.dep[l], l, Math.ceil(conta[k] * 1.5));
        }
      }
    }
    const giro = Math.min(1, dt * 3);
    this.attrezzi.inizia(); this.ombre.inizia(camera);
    // greggi
    const B = this.greggi, a = B.alfa(ora);
    for (let i = 0; i < B.n; i++) {
      let [gx, gy, rot] = B.muovi(i, a, giro); const k = this.bordo?.[i] ?? 0;
      if (k && this.posto) { // fermo sul ponte della barca, a ogni fotogramma; nel primo messaggio ci sale da riva
        const q = this.aBordo?.(this.barche[k - 1].chiave, this.posto[i * 2], this.posto[i * 2 + 1]), t = this.saliti?.[i] ? 1 : a;
        if (q) { gx = B.prevX[i] + (q[0] - B.prevX[i]) * t; gy = B.prevY[i] + (q[1] - B.prevY[i]) * t; }
        this.visti[i * 2] = gx; this.visti[i * 2 + 1] = gy;
      }
      this.disegna(camera, B.sp[i], gx, gy, rot, B.az[i], i, 0.92 + ((i * 0.6180339) % 1) * 0.16);
    }
    // al lavoro: i buoi che arano vanno a coppie sotto lo stesso giogo (il secondo si mette accanto al primo)
    const L = this.lavoro, al = L.alfa(ora), bue = this.nomi.indexOf("bue"), asino = this.nomi.indexOf("asino");
    let compagno = -1;
    for (let i = 0; i < L.n; i++) {
      let [gx, gy, rot] = L.muovi(i, al, giro); if (this.precisi?.length === L.n) [gx, gy] = this.precisi[i];
      const st = L.az[i], sp = L.sp[i];
      if (st === LAVORO.ara && sp === bue) {
        if (compagno >= 0 && this.lavoroPosto[compagno] === this.lavoroPosto[i]) {
          // secondo della coppia: 1,3 m a destra del primo, stessa direzione
          const r0 = L.rot[compagno], d = 1.3 / this.terrain.cellMeters;
          const [cx, cy] = L.muovi(compagno, al, 0);
          gx = cx + Math.sin(r0) * d; gy = cy - Math.cos(r0) * d; rot = r0; L.rot[i] = r0;
          this.attrezzi.giogo(this.terrain, cx, cy, gx, gy, r0);
          compagno = -1;
        } else compagno = i;
      }
      const clip = CLIP_LAVORO[st] ?? 0;
      this.disegna(camera, sp, gx, gy, rot, clip, i + 7919, 1);
      if (st === LAVORO.traina && sp === bue) this.attrezzi.tronco(this.terrain, gx, gy, rot);
      if ((st === LAVORO.bastoCarico || st === LAVORO.bastoVuoto || st >= LAVORO.bastoFermoCarico) && sp === asino) this.attrezzi.basto(this.terrain, this.suolo, gx, gy, rot, st === LAVORO.bastoCarico || st === LAVORO.bastoFermoCarico);
    }
    this.attrezzi.finisci(); this.ombre.fine();
    for (const s of this.specie) if (s) for (const lod of s.lod) {
      lod.mesh.count = lod.n;
      if (lod.n) { lod.mesh.instanceMatrix.needsUpdate = true; lod.mesh.instanceColor!.needsUpdate = true; lod.ani.needsUpdate = true; }
    }
  }

  private disegna(camera: THREE.Camera, spi: number, gx: number, gy: number, rot: number, clip: number, seme: number, taglia: number) {
    const s = this.specie[spi]; if (!s) return;
    const [x, z] = this.terrain.toScene(gx, gy);
    const y = this.suolo ? this.suolo(x, z) : this.terrain.heightAt(x, z);
    const d = Math.hypot(x - camera.position.x, z - camera.position.z, y - camera.position.y);
    const l = d < DIST[0] ? 0 : d < DIST[1] ? 1 : d < DIST[2] ? 2 : -1;
    if (l < 0 || !s.lod[l]) return;
    const lod = s.lod[l], j = lod.n++;
    pos.set(x, y, z); q.setFromAxisAngle(su, rot); sc.setScalar(taglia);
    mx.compose(pos, q, sc); lod.mesh.setMatrixAt(j, mx);
    const nome = this.nomi[spi], im = IMPRONTE[nome]; lod.mesh.setColorAt(j, scegliMantello(nome, seme, spi));
    if (im && d < 90) this.ombre.metti(x, y, z, im[0] * taglia, im[1] * taglia, -rot, im[2] * taglia);
    const c = s.clip[clip] ?? s.clip[0];
    const fps = clip === 1 || clip === 3 || clip === 4 ? FPS * this.ritmo / taglia : FPS;
    lod.ani.setXYZW(j, c.inizio, c.n, fps, ((seme * 0.7548776) % 1) * c.n);
  }

  triangoli(): number {
    let t = 0;
    for (const s of this.specie) if (s) for (const lod of s.lod) {
      const g = lod.mesh.geometry; t += lod.n * (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    }
    return t + this.attrezzi.triangoli();
  }
}

/**
 * Attrezzi degli animali da lavoro, fatti in codice come le opere (legno e corda, niente modelli esterni):
 * giogo con aratro a chiodo (coppia di buoi), tronco a strascico (un bue), basto con due sacche (asino).
 * Sono pezzi rigidi messi nella posizione dell'animale: il sobbalzo del passo non li muove (limite noto, piccolo).
 * Misure [Ipotesi], prese sui modelli: bue garrese 1,3 m, asino 1,02 m.
 */
class Attrezzi {
  private parti: { mesh: THREE.InstancedMesh; n: number }[] = [];
  private iGiogo: number; private iBure: number; private iAratro: number; private iTronco: number; private iCorda: number;
  private iBasto: number; private iSacche: number;
  constructor(group: THREE.Group) {
    const legno = illumina(new THREE.MeshLambertMaterial({ color: 0x7a5a3a })), scuro = illumina(new THREE.MeshLambertMaterial({ color: 0x5a4028 }));
    const corteccia = illumina(new THREE.MeshLambertMaterial({ color: 0x5d4a36 })), corda = illumina(new THREE.MeshLambertMaterial({ color: 0xa08a60 }));
    const sacco = illumina(new THREE.MeshLambertMaterial({ color: 0xb8a27a })), feltro = illumina(new THREE.MeshLambertMaterial({ color: 0x6b3b2a }));
    const add = (g: THREE.BufferGeometry, m: THREE.Material, ombra = true) => {
      const mesh = new THREE.InstancedMesh(g, m, 64); mesh.count = 0; mesh.frustumCulled = false;
      mesh.castShadow = ombra && !telefono; mesh.receiveShadow = !telefono;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(mesh);
      this.parti.push({ mesh, n: 0 }); return this.parti.length - 1;
    };
    // giogo: trave lunga 1 (si scala alla distanza fra i buoi), con due archetti che scendono sul collo
    const giogo = new THREE.BoxGeometry(0.14, 0.12, 1).translate(0, 0, 0);
    const arco = new THREE.TorusGeometry(0.2, 0.025, 4, 8, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI);
    this.iGiogo = add(mergiGeo([giogo, arco.clone().translate(0, -0.05, -0.33), arco.clone().translate(0, -0.05, 0.33)]), legno);
    // bure (timone) lunga 1 lungo -x, poi l'aratro a chiodo: ceppo che entra in terra e stiva (manico)
    this.iBure = add(new THREE.CylinderGeometry(0.045, 0.055, 1, 6).rotateZ(Math.PI / 2).translate(-0.5, 0, 0), legno);
    const ceppo = new THREE.BoxGeometry(0.7, 0.1, 0.12).translate(-0.1, 0.02, 0);
    const vomere = new THREE.ConeGeometry(0.06, 0.25, 4).rotateZ(Math.PI / 2).translate(0.32, 0.0, 0);
    const stiva = new THREE.CylinderGeometry(0.03, 0.035, 1.0, 5).rotateZ(0.5).translate(-0.6, 0.45, 0); // manico inclinato indietro
    const maniglia = new THREE.CylinderGeometry(0.025, 0.025, 0.3, 5).rotateX(Math.PI / 2).translate(-0.84, 0.88, 0);
    this.iAratro = add(mergiGeo([ceppo, vomere, stiva, maniglia]), scuro);
    // tronco di 4 m, diametro 35 cm, a terra dietro il bue; corda dal petto al capo del tronco
    this.iTronco = add(new THREE.CylinderGeometry(0.16, 0.19, 4, 9).rotateZ(Math.PI / 2), corteccia);
    this.iCorda = add(new THREE.CylinderGeometry(0.018, 0.018, 1, 4).rotateZ(Math.PI / 2).translate(-0.5, 0, 0), corda, false);
    // basto: telaio a cavalletto sul dorso, panno sotto, due sacche ai fianchi (piene o vuote)
    const panno = new THREE.BoxGeometry(0.62, 0.03, 0.62).translate(0, 0, 0);
    const cav = new THREE.BoxGeometry(0.05, 0.1, 0.42).translate(0.2, 0.05, 0);
    this.iBasto = add(mergiGeo([panno.toNonIndexed(), cav.toNonIndexed(), cav.clone().translate(-0.4, 0, 0).toNonIndexed()]), feltro);
    const s1 = new THREE.SphereGeometry(1, 7, 5).scale(0.26, 0.22, 0.12);
    this.iSacche = add(mergiGeo([s1.clone().translate(0, 0, 0.27), s1.clone().translate(0, 0, -0.27)]), sacco);
  }

  inizia() { for (const p of this.parti) p.n = 0; }
  finisci() {
    for (const p of this.parti) { p.mesh.count = p.n; usati(p.mesh.instanceMatrix, p.n); }
  }
  triangoli(): number {
    let t = 0;
    for (const p of this.parti) { const g = p.mesh.geometry; t += p.n * (g.index ? g.index.count : g.getAttribute("position").count) / 3; }
    return t;
  }

  private metti(k: number, x: number, y: number, z: number, rot: number, sx = 1, sy = 1, sz = 1, inclina = 0) {
    const p = this.parti[k];
    if (p.n >= p.mesh.instanceMatrix.count) return; // oltre 64 per tipo non si disegnano (non succede in età regia)
    q.setFromEuler(new THREE.Euler(0, rot, inclina, "YZX"));
    pos.set(x, y, z); sc.set(sx, sy, sz); mx.compose(pos, q, sc); p.mesh.setMatrixAt(p.n++, mx);
  }

  /** giogo sopra il collo di due buoi (celle a,b), bure fino all'aratro 3,2 m dietro */
  giogo(T: TerrainRenderer, ax: number, ay: number, bx: number, by: number, rot: number) {
    const [x1, z1] = T.toScene(ax, ay), [x2, z2] = T.toScene(bx, by);
    const fx = Math.cos(rot), fz = -Math.sin(rot); // avanti in scena (il modello guarda +X)
    const mx_ = (x1 + x2) / 2 + fx * 0.55, mz = (z1 + z2) / 2 + fz * 0.55;
    const suolo = T.heightAt(mx_, mz), largo = Math.hypot(x2 - x1, z2 - z1);
    this.metti(this.iGiogo, mx_, suolo + 1.12, mz, rot, 1, 1, largo + 0.5);
    // bure: dal giogo scende verso l'aratro
    const lung = 3.2, ax_ = mx_ - fx * lung, az = mz - fz * lung, sa = T.heightAt(ax_, az);
    const dy = suolo + 1.05 - (sa + 0.15), inc = Math.atan2(dy, lung);
    this.metti(this.iBure, mx_, suolo + 1.05, mz, rot, Math.hypot(lung, dy), 1, 1, inc); // inclinata: la punta dietro scende all'aratro
    this.metti(this.iAratro, ax_, sa + 0.05, az, rot);
  }

  /** tronco a strascico dietro un bue */
  tronco(T: TerrainRenderer, gx: number, gy: number, rot: number) {
    const [x, z] = T.toScene(gx, gy), fx = Math.cos(rot), fz = -Math.sin(rot);
    const tx = x - fx * 3.6, tz = z - fz * 3.6, st = T.heightAt(tx, tz), sb = T.heightAt(x, z);
    this.metti(this.iTronco, tx, st + 0.17, tz, rot);
    // corda dal petto (0,5 m avanti, 0,9 m su) al capo del tronco (1,6 m dietro)
    const px = x + fx * 0.5, pz = z + fz * 0.5, py = sb + 0.9;
    const qx = x - fx * 1.6, qz = z - fz * 1.6, qy = T.heightAt(qx, qz) + 0.2;
    const lung = Math.hypot(px - qx, pz - qz), inc = Math.atan2(py - qy, lung);
    this.metti(this.iCorda, px, py, pz, rot, Math.hypot(lung, py - qy), 1, 1, inc);
  }

  /** basto sul dorso dell'asino; le sacche piene sono gonfie, vuote afflosciate */
  basto(T: TerrainRenderer, suolo: ((x: number, z: number) => number) | null, gx: number, gy: number, rot: number, pieno: boolean) {
    const [x, z] = T.toScene(gx, gy), y = suolo ? suolo(x, z) : T.heightAt(x, z);
    this.metti(this.iBasto, x + Math.cos(rot) * 0.02, y + 0.98, z - Math.sin(rot) * 0.02, rot);
    if (pieno) this.metti(this.iSacche, x, y + 0.74, z, rot);
    else this.metti(this.iSacche, x, y + 0.84, z, rot, 0.8, 0.45, 0.7);
  }
}

/** unisce geometrie semplici (tutte non indicizzate o tutte indicizzate) in una */
function mergiGeo(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const g0 of gs) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...(g.getAttribute("position").array as Float32Array)); nor.push(...(g.getAttribute("normal").array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
