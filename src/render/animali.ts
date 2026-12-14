// Animali delle greggi disegnati con le animazioni "cotte" in texture (VAT): all'avvio ogni clip (fermo, passo,
// pascolo) di ogni livello di dettaglio viene campionata sullo scheletro una volta sola, e le posizioni/normali dei
// vertici finiscono in una texture. Poi ogni specie×LOD è UNA InstancedMesh: la scheda grafica legge il fotogramma
// giusto per ogni capo, senza scheletri né mixer sul processore. Centinaia di capi costano 3 chiamate per specie.
// Le posizioni arrivano dal worker (src/sim/greggi_moto.ts, messaggio {t:"greggi"}) circa una volta al secondo e qui
// vengono interpolate fra un messaggio e l'altro (il disegno sta indietro di un intervallo, come nei giochi in rete).
// Limiti noti: cambio di clip senza dissolvenza; cammino in linea retta (deciso dal worker); niente piccoli/adulti.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { telefono } from "./scena";
import { AMBIENTE_LAMBERT } from "./alberi";
import type { TerrainRenderer } from "./terrain";
import type { StatoMotoGreggi } from "../sim/greggi_moto";

/** stesso ordine di SPECIE_MOTO in src/sim/greggi_moto.ts (indice nel campo specie dello stato) */
export const SPECIE_DISEGNO = ["pecora", "capra", "maiale", "bue"] as const;
/** stesso ordine di AZIONE: 0 fermo, 1 passo, 2 pascolo */
const CLIP = ["fermo", "passo", "pascolo"] as const;
const FPS = 10;                                   // fotogrammi cotti al secondo (interpolati nella scheda grafica)
const LARGHEZZA = 2048;                           // larghezza della texture delle animazioni
const DIST = telefono ? [15, 45, 220] : [30, 90, 450]; // metri: LOD0 sotto, LOD1, LOD2, oltre niente
const OMBRE_LOD = telefono ? 0 : 1;               // gettano ombra solo i LOD fino a questo

interface Lod { mesh: THREE.InstancedMesh; ani: THREE.InstancedBufferAttribute; n: number }
interface Specie { lod: Lod[]; clip: { inizio: number; n: number }[]; velPasso: number; geo: THREE.BufferGeometry[]; mat: THREE.Material[]; dep: THREE.Material[] }

const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), su = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3();

export class AnimaliRenderer {
  readonly group = new THREE.Group();
  /** velocità del gioco (×1, ×5): le zampe vanno a tempo con lo spostamento */
  ritmo = 1;
  private specie: (Specie | null)[] = SPECIE_DISEGNO.map(() => null);
  private uniforms = { uTempo: { value: 0 } };
  // ultimi due stati arrivati, per interpolare
  private prevX = new Float32Array(0); private prevY = new Float32Array(0);
  private curX = new Float32Array(0); private curY = new Float32Array(0);
  private dir = new Float32Array(0); private rot = new Float32Array(0);
  private az = new Uint8Array(0); private sp = new Uint8Array(0);
  private n = 0; private tPrev = 0; private tCur = 0;
  private pronto = false;

  constructor(private terrain: TerrainRenderer) {}

  /** nuovo stato dal worker */
  imposta(s: StatoMotoGreggi) {
    const ora = performance.now();
    if (s.n !== this.n) {
      // gregge cambiato (nati, morti, macellati): si riparte senza interpolare
      this.n = s.n;
      this.prevX = Float32Array.from(s.x); this.prevY = Float32Array.from(s.y);
      this.rot = new Float32Array(s.n).map((_, i) => Math.PI / 2 - s.dir[i]);
      this.tPrev = ora - 1000;
    } else {
      // si riparte da dove il disegno è ora, così non salta se il messaggio arriva in anticipo o in ritardo
      const a = this.alfa(ora);
      for (let i = 0; i < s.n; i++) {
        this.prevX[i] = this.prevX[i] + (this.curX[i] - this.prevX[i]) * a;
        this.prevY[i] = this.prevY[i] + (this.curY[i] - this.prevY[i]) * a;
      }
      this.tPrev = this.tCur;
    }
    this.curX = Float32Array.from(s.x); this.curY = Float32Array.from(s.y);
    this.dir = Float32Array.from(s.dir); this.az = Uint8Array.from(s.azione); this.sp = Uint8Array.from(s.specie);
    this.tCur = ora;
  }

  private alfa(ora: number): number {
    const intervallo = Math.min(3000, Math.max(100, this.tCur - this.tPrev));
    return Math.min(1, Math.max(0, (ora - this.tCur) / intervallo));
  }

  /** modelli: {glb: {specie: base64}, meta: {specie: {clip: {passo: {velocita_ms}}}}} come per gli alberi */
  async carica(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`animali non trovati (${res.status})`);
    const pacco = (await res.json()) as { glb: Record<string, string>; meta: Record<string, { clip: Record<string, { velocita_ms?: number }> }> };
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    for (const [k, nome] of SPECIE_DISEGNO.entries()) {
      const b64 = pacco.glb[nome]; if (!b64) continue;
      const bin = atob(b64); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const g = await loader.parseAsync(buf.buffer, "");
      this.specie[k] = this.cuoci(g.scene, g.animations, nome, pacco.meta[nome]?.clip.passo?.velocita_ms ?? 0.25);
    }
    this.pronto = true;
  }

  /** campiona le clip di ogni LOD e prepara le InstancedMesh */
  private cuoci(scene: THREE.Object3D, clips: THREE.AnimationClip[], nome: string, velPasso: number): Specie {
    const mixer = new THREE.AnimationMixer(scene);
    const out: Specie = { lod: [], clip: [], velPasso, geo: [], mat: [], dep: [] };
    let inizio = 0;
    for (const c of CLIP) {
      const clip = clips.find((x) => x.name === c) ?? clips.find((x) => x.name === "fermo")!;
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
      const texel = fotogrammi * nv * 2, alt = Math.ceil(texel / LARGHEZZA);
      const dati = new Uint16Array(LARGHEZZA * alt * 4);
      const skin = new THREE.Matrix4(), tot = new THREE.Matrix4(), nm = new THREE.Matrix3(), bm = new THREE.Matrix4();
      const v = new THREE.Vector3(), nn = new THREE.Vector3();
      for (const [ci, c] of CLIP.entries()) {
        const clip = clips.find((x) => x.name === c) ?? clips.find((x) => x.name === "fermo")!;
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
            const o = ((f0 + f) * nv + i) * 2 * 4;
            dati[o] = THREE.DataUtils.toHalfFloat(v.x); dati[o + 1] = THREE.DataUtils.toHalfFloat(v.y); dati[o + 2] = THREE.DataUtils.toHalfFloat(v.z);
            dati[o + 4] = THREE.DataUtils.toHalfFloat(nn.x); dati[o + 5] = THREE.DataUtils.toHalfFloat(nn.y); dati[o + 6] = THREE.DataUtils.toHalfFloat(nn.z);
          }
        }
      }
      const tex = new THREE.DataTexture(dati, LARGHEZZA, alt, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.needsUpdate = true;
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
    return mat;
  }

  /** sostituisce posizione e normale con quelle lette dalla texture delle animazioni */
  private vat(mat: THREE.Material, tex: THREE.DataTexture, nv: number) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTempo = this.uniforms.uTempo;
      sh.uniforms.uVat = { value: tex };
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>
uniform float uTempo; uniform highp sampler2D uVat;
attribute float aVid; attribute vec4 aAni; // fotogramma iniziale, n fotogrammi, fotogrammi al secondo, fase
vec3 vatLeggi(float f, int k) {
  int idx = (int(f) * ${nv} + int(aVid)) * 2 + k;
  return texelFetch(uVat, ivec2(idx % ${LARGHEZZA}, idx / ${LARGHEZZA}), 0).xyz;
}
vec3 vatMix(int k) {
  float ff = mod(uTempo * aAni.z + aAni.w, aAni.y);
  float f0 = floor(ff), f1 = f0 + 1.0; if (f1 >= aAni.y) f1 = 0.0;
  return mix(vatLeggi(aAni.x + f0, k), vatLeggi(aAni.x + f1, k), ff - f0);
}`)
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(vatMix(1));")
        .replace("#include <begin_vertex>", "vec3 transformed = vatMix(0);");
    };
    mat.customProgramCacheKey = () => `vat${nv}`;
  }

  /** a ogni fotogramma: posizioni interpolate, LOD per distanza, clip per azione */
  aggiorna(camera: THREE.Camera, dt: number) {
    this.uniforms.uTempo.value += dt;
    if (!this.pronto) return;
    const ora = performance.now(), a = this.alfa(ora);
    // capienza: si allargano le InstancedMesh se i capi di una specie sono troppi
    const conta = new Int32Array(SPECIE_DISEGNO.length);
    for (let i = 0; i < this.n; i++) conta[this.sp[i]]++;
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
    const cx = camera.position.x, cz = camera.position.z, cy = camera.position.y;
    const giro = Math.min(1, dt * 3);
    for (let i = 0; i < this.n; i++) {
      const s = this.specie[this.sp[i]]; if (!s) continue;
      const gx = this.prevX[i] + (this.curX[i] - this.prevX[i]) * a, gy = this.prevY[i] + (this.curY[i] - this.prevY[i]) * a;
      const [x, z] = this.terrain.toScene(gx, gy);
      const y = this.terrain.heightAt(x, z);
      const d = Math.hypot(x - cx, z - cz, y - cy);
      const l = d < DIST[0] ? 0 : d < DIST[1] ? 1 : d < DIST[2] ? 2 : -1;
      // si gira verso dove cammina (dal movimento), da fermo tiene l'ultima direzione
      const dx = this.curX[i] - this.prevX[i], dy = this.curY[i] - this.prevY[i];
      const voluto = dx * dx + dy * dy > 1e-6 ? Math.atan2(dy, dx) : Math.PI / 2 - this.dir[i];
      let diff = voluto - this.rot[i]; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.rot[i] += diff * giro;
      if (l < 0 || !s.lod[l]) continue;
      const lod = s.lod[l], j = lod.n++;
      const var_ = 0.92 + ((i * 0.6180339) % 1) * 0.16; // piccole differenze di taglia fra i capi
      pos.set(x, y, z); q.setFromAxisAngle(su, this.rot[i]); sc.setScalar(var_);
      mx.compose(pos, q, sc); lod.mesh.setMatrixAt(j, mx);
      const c = s.clip[this.az[i]] ?? s.clip[0];
      const fps = this.az[i] === 1 ? FPS * this.ritmo / var_ : FPS;
      lod.ani.setXYZW(j, c.inizio, c.n, fps, ((i * 0.7548776) % 1) * c.n);
    }
    for (const s of this.specie) if (s) for (const lod of s.lod) {
      lod.mesh.count = lod.n;
      if (lod.n) { lod.mesh.instanceMatrix.needsUpdate = true; lod.ani.needsUpdate = true; }
    }
  }

  triangoli(): number {
    let t = 0;
    for (const s of this.specie) if (s) for (const lod of s.lod) {
      const g = lod.mesh.geometry; t += lod.n * (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    }
    return t;
  }
}
