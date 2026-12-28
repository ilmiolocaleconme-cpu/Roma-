// Erba e canne vicino al punto osservato, lette dallo strato vegetazione della griglia:
// crescono solo dove la simulazione dice prato, macchia o canneto, mai sull'acqua o sulle opere,
// e spariscono da sole dove si scava o si allaga. Solo aspetto: nessuna regola qui.
import { usati } from "./istanze";
import * as THREE from "three";
import { conFuochi } from "./fuochi_shader";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";
import { seccoVerde, tintaPrato, tintaStagione } from "./vegetazione_colore";

const VEG = { prato: 1, macchia: 2, bosco: 3, canneto: 4 };
const RAGGIO = 75; // metri intorno al punto osservato
const DIST_MAX = 260; // oltre questa distanza della telecamera non si vede: non si disegna

/**
 * Ciuffo d'erba dipinto: molti fili sottili e affusolati, scuri alla base e chiari in punta,
 * alcuni con spighe di graminacea e pochi fili secchi. Il colore vero lo dà la tinta per istanza.
 */
function texture(): THREE.CanvasTexture {
  const W = 256, H = 256;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const filo = (x: number, h: number, bend: number, w: number, base: string, punta: string) => {
    const gr = g.createLinearGradient(0, H, 0, H - h);
    gr.addColorStop(0, base); gr.addColorStop(1, punta);
    g.fillStyle = gr;
    const tx = x + bend, ty = H - h, cx = x + bend * 0.25, cy = H - h * 0.55;
    g.beginPath(); g.moveTo(x - w, H);
    g.quadraticCurveTo(cx - w * 0.6, cy, tx, ty);         // lato sinistro fino alla punta
    g.quadraticCurveTo(cx + w * 0.6, cy, x + w, H);       // e giù dall'altro lato
    g.closePath(); g.fill();
    return [tx, ty] as const;
  };
  // fili dietro più scuri, davanti più chiari: il ciuffo ha profondità anche se è piatto
  for (let i = 0; i < 150; i++) {
    const dietro = i < 60;
    const x = 36 + rnd() * 184 + (rnd() - 0.5) * 30, h = (dietro ? 120 : 90) + rnd() * 120;
    const bend = (x - 128) * (0.25 + rnd() * 0.5) + (rnd() - 0.5) * 40;
    const c = rnd();
    const secco = c > 0.9;
    const base = dietro ? "#2c3a18" : "#3c4a20";
    const punta = secco ? "#ad9d6c" : c < 0.45 ? "#76844a" : c < 0.8 ? "#8a9258" : "#9e9c6c";
    const [tx, ty] = filo(x, h, bend, 1.4 + rnd() * 2.2, base, punta);
    if (rnd() < 0.12 && !dietro) {
      // spiga di graminacea: grani in fila lungo la punta
      g.fillStyle = secco ? "#c9b57c" : "#b5ad72";
      for (let k = 0; k < 7; k++) {
        const t = k / 7, px = tx - bend * 0.08 * t, py = ty + 26 * t;
        g.beginPath(); g.ellipse(px + (k % 2 ? 2.2 : -2.2), py, 1.9, 4, (k % 2 ? 0.5 : -0.5), 0, Math.PI * 2); g.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** tre quadrati incrociati a 60°, base a quota 0, alti 1 (scalati per istanza): pieno da ogni lato */
function ciuffo(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1); a.translate(0, 0.5, 0);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  let off = 0;
  for (const q of [a, a.clone().rotateY(Math.PI / 3), a.clone().rotateY((2 * Math.PI) / 3)]) {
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
  private N = telefono ? 6000 : 14000;
  attiva = true;
  private bozza: Float32Array | null = null; private bozzaC: Float32Array | null = null; // semina in preparazione
  /** celle fini dove non cresce l'erba alta (campi lavorati, da campi.ts) */
  escludi: ((ix: number, iy: number) => boolean) | null = null;

  /** erba brucata: altezza dei ciuffi (0..1) nella cella fine (pascoli, da campi.ts) */
  altezza: ((ix: number, iy: number) => number) | null = null;

  constructor(private terrain: TerrainRenderer) {
    // telefono: luce semplice (Lambert) e niente ombre ricevute; l'erba copre mezzo schermo e il costo è tutto per pixel
    const mat = telefono
      ? (() => { const t = texture(); return new THREE.MeshLambertMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(0.35, 0.35, 0.35), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide }); })()
      : new THREE.MeshStandardMaterial({ map: texture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.35 });
    const wind = this.wind;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = wind;
      sh.vertexShader = "uniform float uWind;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(uWind * 1.7 + wp.x * 0.35 + wp.z * 0.2) * 0.12 * position.y;
      transformed.x += sway; transformed.z += sway * 0.5;`);
      // normale verso l'alto anche sul retro: i ciuffi visti da dietro non diventano neri
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);")
        // ombra tra i fili: in basso il ciuffo è scuro come l'erba fitta vera, la punta prende il sole
        .replace("#include <map_fragment>", "#include <map_fragment>\n  diffuseColor.rgb *= mix(0.55, 1.15, smoothstep(0.0, 0.75, vMapUv.y)) * vec3(1.14, 1.0, 0.72);")
        // telefono (Lambert): la luce ambiente finta segue il colore finale del ciuffo (tinta per istanza e ombra alla base)
        .replace("#include <emissivemap_fragment>", telefono ? "#include <emissivemap_fragment>\n  totalEmissiveRadiance = diffuseColor.rgb * 0.35;" : "#include <emissivemap_fragment>");
      conFuochi(sh); // di notte l'erba vicino ai fuochi si accende di arancio
    };
    this.mesh = new THREE.InstancedMesh(ciuffo(), mat, this.N);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = !telefono;
  }

  /** quota del terreno interpolata tra le quattro celle vicine (m) */
  private quota(x: number, z: number): number {
    const alta = this.terrain.sopra?.(x, z); if (alta != null) return alta;
    const s = this.terrain.state, S = s.size, c = this.terrain.cellMeters, half = (S * c) / 2;
    if (this.terrain.oltre && Math.max(Math.abs(x), Math.abs(z)) > half) return this.terrain.heightAt(x, z);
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
    // a pezzi, pochi millisecondi per fotogramma: finché la semina nuova non è pronta resta quella vecchia
    if (this.lavoro) {
      const fine = performance.now() + (telefono ? 2 : 4);
      while (performance.now() < fine) if (this.lavoro.next().done) { this.lavoro = null; break; }
      return;
    }
    const moved = Math.hypot(target.x - this.center.x, target.z - this.center.y) > 15;
    if (!moved && tSec - this.lastScatter < 3) return;
    this.center.set(Math.round(target.x / 5) * 5, Math.round(target.z / 5) * 5);
    this.lastScatter = tSec;
    this.lavoro = this.scatter();
  }
  private lavoro: Generator<void> | null = null;

  /** tinta di stagione (vegetazione_colore.ts); si risemina solo quando cambia davvero */
  private stagione: [number, number, number] = [1, 1, 1];
  giorno(g: number) {
    const t = tintaStagione(g);
    if (Math.abs(t[0] - this.stagione[0]) + Math.abs(t[1] - this.stagione[1]) + Math.abs(t[2] - this.stagione[2]) < 0.03) return;
    this.stagione = t; this.rifai();
  }

  /** risemina subito (per esempio quando cambiano i campi) */
  rifai() { this.lastScatter = -1e9; this.lavoro = null; }

  private *scatter(): Generator<void> {
    const M = (this.bozza ??= new Float32Array(this.N * 16)), C = (this.bozzaC ??= new Float32Array(this.N * 3));
    const s = this.terrain.state;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color(), tp: [number, number, number] = [1, 1, 1];
    // posizioni stabili nel mondo: celle di 1,5 m con un ciuffo ciascuna, scelte da un hash della cella
    const step = telefono ? 1.2 : 0.85;
    const cx = this.center.x, cz = this.center.y;
    let k = 0;
    for (let gz = Math.floor((cz - RAGGIO) / step); gz <= (cz + RAGGIO) / step && k < this.N; gz++) {
      yield;
      for (let gx = Math.floor((cx - RAGGIO) / step); gx <= (cx + RAGGIO) / step && k < this.N; gx++) {
        const h1 = hash(gx, gz), h2 = hash(gz + 77, gx - 31);
        const x = (gx + h1) * step, z = (gz + h2) * step;
        const d = Math.hypot(x - cx, z - cz);
        if (d > RAGGIO) continue;
        if (d > RAGGIO * 0.7 && hash(gx * 3, gz * 5) > (RAGGIO - d) / (RAGGIO * 0.3)) continue; // bordo sfumato
        // ciuffi a macchie: densità che cambia ogni ~8 m (prima di guardare il terreno, che costa di più)
        const fx = x / 8, fz = z / 8, ix0 = Math.floor(fx), iz0 = Math.floor(fz), tx = fx - ix0, tz = fz - iz0;
        const n00 = hash(ix0, iz0 + 500), n10 = hash(ix0 + 1, iz0 + 500), n01 = hash(ix0, iz0 + 501), n11 = hash(ix0 + 1, iz0 + 501);
        const dens = n00 + (n10 - n00) * tx + (n01 - n00) * tz + (n00 - n10 - n01 + n11) * tx * tz;
        if (hash(gx + 9, gz - 4) > dens * 1.5) continue;
        const [ix, iy] = this.terrain.toGrid(x, z);
        const fuori = ix < 0 || iy < 0 || ix >= s.size || iy >= s.size, i = iy * s.size + ix;
        const v = this.terrain.veg(ix, iy);
        if (v === 0 || (!fuori && (s.water[i] >= 50 || s.opera[i] !== 0)) || (this.terrain.oltre && this.terrain.oltre.strada(x, z) < 2.6)) continue;
        if (this.escludi?.(ix, iy)) continue;
        const reed = v === VEG.canneto;
        if (v === VEG.bosco && h1 > 0.35) continue; // sotto il bosco poca erba
        if (v === VEG.macchia && h2 > 0.6) continue;
        const sz = reed ? 1.4 + h2 * 1.1 : (0.32 + h2 * 0.38) * (this.altezza?.(ix, iy) ?? 1);
        q.setFromAxisAngle(up, h1 * Math.PI);
        sc.set(reed ? 0.7 : sz * 1.5, sz, reed ? 0.7 : sz * 1.5);
        m4.compose(p.set(x, this.quota(x, z) - 0.03, z), q, sc);
        m4.toArray(M, k * 16);
        // tinta: stessa macchia secca/verde del terreno sotto (vegetazione_colore.ts) + stagione + poca variazione per ciuffo
        tintaPrato(seccoVerde(ix * this.terrain.cellMeters, iy * this.terrain.cellMeters), tp);
        const st = this.stagione, vr = 0.9 + h1 * 0.2;
        if (reed) col.setRGB(0.8 * st[0], 0.8 * st[1], 0.55 * st[2]);
        else if (v === VEG.macchia) col.setRGB(0.74 * tp[0] * st[0] * vr, 0.86 * tp[1] * st[1] * vr, 0.7 * tp[2] * st[2] * vr);
        else col.setRGB(0.74 * tp[0] * st[0] * vr, 0.76 * tp[1] * st[1] * (0.95 + h2 * 0.1), 0.66 * tp[2] * st[2] * vr);
        col.toArray(C, k * 3);
        k++;
      }
    }
    yield;
    (this.mesh.instanceMatrix.array as Float32Array).set(M.subarray(0, k * 16));
    if (!this.mesh.instanceColor) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 3), 3);
    (this.mesh.instanceColor.array as Float32Array).set(C.subarray(0, k * 3));
    this.mesh.count = k;
    usati(this.mesh.instanceMatrix, k); usati(this.mesh.instanceColor, k);
  }
}

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
