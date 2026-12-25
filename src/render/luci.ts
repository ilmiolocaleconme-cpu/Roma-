// Fuochi che illuminano di notte (richiesta utente 2026-12-16: "focolai o punti per illuminare un po' i villaggi").
// Solo disegno: quali fuochi sono accesi, quanto illuminano e quanta legna bruciano lo decide il nucleo (thread
// villaggio) e arriva col messaggio {t:"fuochi"}. Qui: la fiamma (due quadrati incrociati che tremolano, in
// fusione additiva, un solo InstancedMesh) e il bagliore caldo sul terreno (uniform dello shader del terreno, i 16
// fuochi più vicini alla telecamera). Niente luci vere di Three.js: ogni PointLight in più ricompila i materiali e
// costa per pixel su tutto lo schermo, troppo per il telefono.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";
import { impostaFuochi, MAX_FUOCHI } from "./fuochi_shader";

/** un fuoco come arriva dal worker: posizione in celle, raggio della luce in metri, acceso o spento */
export interface FuocoDisegno { id: number; tipo: string; x: number; y: number; /** altezza della fiamma da terra (m) */ zM: number; raggioM: number; acceso: boolean }

/** focolare fuori dalla griglia del villaggio, in metri di scena (chiatte); fuori = il terreno lì non ha il bagliore: si disegna un alone */
export interface FuocoLibero { x: number; y: number; z: number; raggioM: number; fuori: boolean; /** fiaccola su un palo: y è la cima */ fiaccola?: boolean }

const MAX = 400, MAX_ALONI = 16;

export class LuciRenderer {
  readonly mesh: THREE.InstancedMesh;
  readonly aloni: THREE.InstancedMesh;
  private lista: FuocoDisegno[] = []; private liberi: FuocoLibero[] = [];
  private tempo = { value: 0 };
  private v4 = Array.from({ length: MAX_FUOCHI }, () => new THREE.Vector4());

  constructor(private terrain: TerrainRenderer) {
    const tempo = this.tempo;
    const mat = new THREE.MeshBasicMaterial({ map: texturaFiamma(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTempo = tempo;
      // tremolio: ogni fiamma ha la sua fase (dalla posizione), si allunga e ondeggia in cima
      sh.vertexShader = "uniform float uTempo;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 c0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float fase = c0.x * 1.7 + c0.z * 2.3;
      float h = position.y;
      transformed.y *= 0.85 + 0.25 * sin(uTempo * 9.0 + fase) * h;
      transformed.x += sin(uTempo * 6.0 + fase * 1.3) * 0.08 * h;`);
    };
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    const g2 = g.clone().rotateY(Math.PI / 2);
    const geo = mergeDue(g, g2);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    const gA = new THREE.PlaneGeometry(2, 2); gA.rotateX(-Math.PI / 2);
    this.aloni = new THREE.InstancedMesh(gA, new THREE.MeshBasicMaterial({ map: texturaAlone(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 }), MAX_ALONI);
    this.aloni.count = 0; this.aloni.frustumCulled = false; this.aloni.renderOrder = 1; this.mesh.add(this.aloni);
  }

  imposta(lista: FuocoDisegno[]) { this.lista = lista; this.disponi(); }
  impostaLiberi(l: FuocoLibero[]) { this.liberi = l; this.disponi(); }

  private disponi() {
    const t = this.terrain, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0;
    for (const f of this.lista) {
      if (!f.acceso || n >= MAX) continue;
      const [x, z] = t.toScene(f.x, f.y), falo = f.tipo !== "fiaccola";
      // la fiamma parte poco sotto il punto della luce (zM): falò largo e alto, fiaccola piccola in cima al palo
      const alto = falo ? 1.3 : 0.5, largo = falo ? 1.0 : 0.3;
      m4.compose(p.set(x, t.heightAt(x, z) + Math.max(0, f.zM - alto * 0.35), z), q, s.set(largo, alto, largo));
      this.mesh.setMatrixAt(n++, m4);
    }
    let a = 0;
    for (const f of this.liberi) {
      if (n < MAX) this.mesh.setMatrixAt(n++, f.fiaccola ? m4.compose(p.set(f.x, f.y, f.z), q, s.set(0.3, 0.5, 0.3)) : m4.compose(p.set(f.x, f.y + 0.12, f.z), q, s.set(1, 1.3, 1)));
      if (f.fuori && a < MAX_ALONI) this.aloni.setMatrixAt(a++, m4.compose(p.set(f.x, f.y + 0.2, f.z), q, s.set(f.raggioM * 0.6, 1, f.raggioM * 0.6)));
    }
    this.aloni.count = a; this.aloni.instanceMatrix.needsUpdate = true;
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** ogni fotogramma: tremolio e bagliore dei fuochi più vicini; luceGiorno 0 notte .. 1 giorno */
  update(target: THREE.Vector3, tSec: number, luceGiorno: number) {
    this.tempo.value = tSec;
    const t = this.terrain, accesi: { d: number; x: number; z: number; r: number }[] = [];
    for (const f of this.lista) {
      if (!f.acceso) continue;
      const [x, z] = t.toScene(f.x, f.y);
      accesi.push({ d: Math.hypot(x - target.x, z - target.z), x, z, r: f.raggioM });
    }
    for (const f of this.liberi) if (!f.fuori) accesi.push({ d: Math.hypot(f.x - target.x, f.z - target.z), x: f.x, z: f.z, r: f.raggioM });
    accesi.sort((a, b) => a.d - b.d);
    const n = Math.min(MAX_FUOCHI, accesi.length);
    for (let i = 0; i < n; i++) {
      const a = accesi[i], tremola = 0.9 + 0.1 * Math.sin(tSec * 7 + a.x * 1.7 + a.z * 2.3);
      this.v4[i].set(a.x, a.z, a.r, tremola);
    }
    // di giorno il bagliore non si vede: si accende al tramonto
    const notte = THREE.MathUtils.clamp((0.45 - luceGiorno) / 0.4, 0, 1);
    (this.aloni.material as THREE.MeshBasicMaterial).opacity = notte * 0.55;
    impostaFuochi(this.v4.slice(0, n), notte);
  }
}

function texturaAlone(): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = cv.height = 64; const g = cv.getContext("2d")!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,150,60,0.9)"); r.addColorStop(0.4, "rgba(220,100,30,0.35)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function mergeDue(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), na = a.attributes.position.count;
  const cat = (k: string) => { const x = a.attributes[k].array as Float32Array, y = b.attributes[k].array as Float32Array; const o = new Float32Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  g.setAttribute("position", new THREE.BufferAttribute(cat("position"), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(cat("uv"), 2));
  g.setIndex([...Array.from(a.index!.array), ...Array.from(b.index!.array, (v) => v + na)]);
  return g;
}

/** fiamma su tela: lingue gialle al centro, arancio ai bordi, sfumate verso l'alto */
function texturaFiamma(): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = 64; cv.height = 128;
  const g = cv.getContext("2d")!;
  for (const [w, col] of [[30, "rgba(200,60,10,0.55)"], [20, "rgba(255,140,30,0.7)"], [10, "rgba(255,230,140,0.9)"]] as const) {
    const gr = g.createLinearGradient(0, 128, 0, 0);
    gr.addColorStop(0, col); gr.addColorStop(0.6, col.replace(/[\d.]+\)$/, "0.25)")); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(32 - w, 128); g.quadraticCurveTo(32 - w * 0.9, 60, 32, 8); g.quadraticCurveTo(32 + w * 0.9, 60, 32 + w, 128); g.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
