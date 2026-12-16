// Erba e canne vicino al punto osservato, lette dallo strato vegetazione della griglia:
// crescono solo dove la simulazione dice prato, macchia o canneto, mai sull'acqua o sulle opere,
// e spariscono da sole dove si scava o si allaga. Solo aspetto: nessuna regola qui.
import * as THREE from "three";
import { conFuochi } from "./fuochi_shader";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";

const VEG = { prato: 1, macchia: 2, bosco: 3, canneto: 4 };
const RAGGIO = 75; // metri intorno al punto osservato
const DIST_MAX = 260; // oltre questa distanza della telecamera non si vede: non si disegna

function texture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = 128; cv.height = 128;
  const g = cv.getContext("2d")!;
  let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const x = 10 + rnd() * 108, h = 50 + rnd() * 75, bend = (rnd() - 0.5) * 30;
    const c = rnd(); g.strokeStyle = c < 0.4 ? "#6d7a3a" : c < 0.75 ? "#8c8a4c" : "#a59a5e";
    g.lineWidth = 1.5 + rnd() * 2; g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + bend * 0.3, 128 - h * 0.6, x + bend, 128 - h); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** due quadrati incrociati, base a quota 0, alti 1 (scalati per istanza) */
function ciuffo(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1); a.translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  let off = 0;
  for (const q of [a, b]) {
    pos.push(...(q.attributes.position.array as Float32Array)); uv.push(...(q.attributes.uv.array as Float32Array));
    for (let i = 0; i < q.attributes.position.count; i++) nor.push(0, 1, 0); // luce come il terreno sotto
    idx.push(...Array.from(q.index!.array as Uint16Array, (v) => v + off)); off += q.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  return geo;
}

export class Erba {
  readonly mesh: THREE.InstancedMesh;
  private wind = { value: 0 };
  private center = new THREE.Vector2(1e9, 1e9);
  private lastScatter = -1e9;
  private N = telefono ? 4500 : 9000;
  attiva = true;
  /** celle fini dove non cresce l'erba alta (campi lavorati, da campi.ts) */
  escludi: ((ix: number, iy: number) => boolean) | null = null;

  constructor(private terrain: TerrainRenderer) {
    // telefono: luce semplice (Lambert) e niente ombre ricevute; l'erba copre mezzo schermo e il costo è tutto per pixel
    const mat = telefono
      ? (() => { const t = texture(); return new THREE.MeshLambertMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(0.35, 0.35, 0.35), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide }); })()
      : new THREE.MeshStandardMaterial({ map: texture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
    const wind = this.wind;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = wind;
      sh.vertexShader = "uniform float uWind;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(uWind * 1.7 + wp.x * 0.35 + wp.z * 0.2) * 0.12 * position.y;
      transformed.x += sway; transformed.z += sway * 0.5;`);
      // normale verso l'alto anche sul retro: i ciuffi visti da dietro non diventano neri
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);");
      conFuochi(sh); // di notte l'erba vicino ai fuochi si accende di arancio
    };
    this.mesh = new THREE.InstancedMesh(ciuffo(), mat, this.N);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = !telefono;
  }

  /** quota del terreno interpolata tra le quattro celle vicine (m) */
  private quota(x: number, z: number): number {
    const s = this.terrain.state, S = s.size, c = this.terrain.cellMeters, half = (S * c) / 2;
    const fx = (x + half) / c, fy = (half - z) / c;
    const x0 = Math.max(0, Math.min(S - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(S - 2, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0));
    const H = s.height, i = y0 * S + x0;
    const a = H[i] + (H[i + 1] - H[i]) * tx, b = H[i + S] + (H[i + S + 1] - H[i + S]) * tx;
    return (a + (b - a) * ty) / 100;
  }

  update(target: THREE.Vector3, dist: number, tSec: number) {
    this.wind.value = tSec;
    this.mesh.visible = this.attiva && dist < DIST_MAX;
    if (!this.mesh.visible) return;
    // si risemina quando il punto osservato si sposta o ogni 3 s (scavi, allagamenti)
    const moved = Math.hypot(target.x - this.center.x, target.z - this.center.y) > 15;
    if (!moved && tSec - this.lastScatter < 3) return;
    this.center.set(Math.round(target.x / 5) * 5, Math.round(target.z / 5) * 5);
    this.lastScatter = tSec;
    this.scatter();
  }

  /** risemina subito (per esempio quando cambiano i campi) */
  rifai() { this.lastScatter = -1e9; }

  private scatter() {
    const s = this.terrain.state;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    // posizioni stabili nel mondo: celle di 1,5 m con un ciuffo ciascuna, scelte da un hash della cella
    const step = telefono ? 1.5 : 1.05;
    const cx = this.center.x, cz = this.center.y;
    let k = 0;
    for (let gz = Math.floor((cz - RAGGIO) / step); gz <= (cz + RAGGIO) / step && k < this.N; gz++)
      for (let gx = Math.floor((cx - RAGGIO) / step); gx <= (cx + RAGGIO) / step && k < this.N; gx++) {
        const h1 = hash(gx, gz), h2 = hash(gz + 77, gx - 31);
        const x = (gx + h1) * step, z = (gz + h2) * step;
        const d = Math.hypot(x - cx, z - cz);
        if (d > RAGGIO) continue;
        if (d > RAGGIO * 0.7 && hash(gx * 3, gz * 5) > (RAGGIO - d) / (RAGGIO * 0.3)) continue; // bordo sfumato
        const [ix, iy] = this.terrain.toGrid(x, z);
        if (ix < 0 || iy < 0 || ix >= s.size || iy >= s.size) continue;
        const i = iy * s.size + ix;
        const v = s.veg[i];
        if (v === 0 || s.water[i] >= 50 || s.opera[i] !== 0) continue;
        if (this.escludi?.(ix, iy)) continue;
        // ciuffi a macchie: densità che cambia ogni ~8 m
        const fx = x / 8, fz = z / 8, ix0 = Math.floor(fx), iz0 = Math.floor(fz), tx = fx - ix0, tz = fz - iz0;
        const n00 = hash(ix0, iz0 + 500), n10 = hash(ix0 + 1, iz0 + 500), n01 = hash(ix0, iz0 + 501), n11 = hash(ix0 + 1, iz0 + 501);
        const dens = n00 + (n10 - n00) * tx + (n01 - n00) * tz + (n00 - n10 - n01 + n11) * tx * tz;
        if (hash(gx + 9, gz - 4) > dens * 1.5) continue;
        const reed = v === VEG.canneto;
        if (v === VEG.bosco && h1 > 0.35) continue; // sotto il bosco poca erba
        if (v === VEG.macchia && h2 > 0.6) continue;
        const sz = reed ? 1.4 + h2 * 1.1 : 0.5 + h2 * 0.45;
        q.setFromAxisAngle(up, h1 * Math.PI);
        sc.set(reed ? 0.7 : sz * 2.2, sz, reed ? 0.7 : sz * 2.2);
        m4.compose(p.set(x, this.quota(x, z) - 0.03, z), q, sc);
        this.mesh.setMatrixAt(k, m4);
        // tinte vicine al colore del prato sotto, con poca variazione
        if (reed) col.setRGB(0.8, 0.8, 0.55); else if (v === VEG.macchia) col.setRGB(0.5, 0.58, 0.42); else col.setRGB(0.55 + h1 * 0.12, 0.66 + h2 * 0.1, 0.42);
        this.mesh.setColorAt(k, col);
        k++;
      }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
