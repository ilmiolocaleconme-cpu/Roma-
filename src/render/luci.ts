// Fuochi di notte (richieste utente 2026-12-16 e 2026-12-25): fiamma viva, scintille, fumo che si vede da lontano e luce su
// tutto ciò che sta intorno, persone comprese. Solo disegno: quali fuochi sono accesi e quanta legna bruciano lo decide il
// nucleo ({t:"fuochi"}, chiatte, dispensa delle capanne). La luce sta in fuochi_shader.ts: niente luci vere di Three.js,
// ognuna costerebbe per pixel su tutto lo schermo e farebbe ricompilare i materiali.
// Due sole chiamate di disegno: le fiamme (un quadrato per fuoco che guarda la telecamera, disegnato dallo shader) e i punti
// (fumo, scintille, chiarore). I punti si muovono da soli nello shader: il processore li tocca solo quando cambia un fuoco.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";
import type { EdificioDisegno } from "./edifici";
import { impostaFuochi, MAX_FUOCHI } from "./fuochi_shader";
import { telefono } from "./scena";
import { impronta, type EdificiDati, type Rotazione } from "../core/edifici";
import datiEdifici from "../../data/edifici/eta_regia.json";

/** un fuoco come arriva dal worker: posizione in celle, raggio della luce in metri, acceso o spento */
export interface FuocoDisegno { id: number; tipo: string; x: number; y: number; /** altezza della fiamma da terra (m) */ zM: number; raggioM: number; acceso: boolean }

/** focolare fuori dalla griglia del villaggio, in metri di scena (chiatte) */
export interface FuocoLibero { x: number; y: number; z: number; raggioM: number; /** fuori dalla mappa del villaggio */ fuori: boolean; /** fiaccola su un palo: y è la cima */ fiaccola?: boolean }

type Capanna = EdificioDisegno & { casa?: null | { dispensa?: { legna: number } } };
type Fuoco = { x: number; y: number; z: number; r: number; falo: boolean };

const DATI = datiEdifici as unknown as EdificiDati;
const MAX = 400;
/** il chiarore arriva un po' oltre il raggio utile dato dal nucleo, sfumando [scelta di disegno] */
const SFUMA = 1.6;
const FALO = 0, FIACCOLA = 1, CASA = 2, SCINTILLA = 3, ALONE = 4;
const SBUFFI = telefono ? { falo: 22, fiaccola: 5, casa: 10, scintille: 6 } : { falo: 34, fiaccola: 7, casa: 16, scintille: 12 };

export class LuciRenderer {
  readonly mesh: THREE.InstancedMesh;
  readonly punti: THREE.Points;
  private lista: FuocoDisegno[] = []; private liberi: FuocoLibero[] = []; private capanne: { x: number; y: number; z: number }[] = [];
  private accesi: Fuoco[] = [];
  private chiaveCase = "";
  private camini = 0; private caminiVerso = 0; private tPrima = 0;
  private v4 = Array.from({ length: MAX_FUOCHI }, () => new THREE.Vector4());
  private forza = new Array<number>(MAX_FUOCHI).fill(0);
  private u = { uTempo: { value: 0 }, uVivo: { value: 0 }, uFumo: { value: 0 }, uCamini: { value: 0 }, uLuce: { value: 1 }, uAlto: { value: 450 } };

  constructor(private terrain: TerrainRenderer) {
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    this.mesh = new THREE.InstancedMesh(g, this.materialeFiamma(), MAX);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    this.punti = new THREE.Points(new THREE.BufferGeometry(), this.materialePunti());
    this.punti.frustumCulled = false; this.punti.renderOrder = 3; this.punti.visible = false; this.mesh.add(this.punti);
  }

  imposta(lista: FuocoDisegno[]) { this.lista = lista; this.disponi(); }
  impostaLiberi(l: FuocoLibero[]) { this.liberi = l; this.disponi(); }
  /** capanne abitate con legna in casa: hanno il focolare acceso, il fumo esce dal tetto */
  impostaCase(lista: Capanna[]) {
    const T = this.terrain, out: { x: number; y: number; z: number }[] = [];
    for (const e of lista) {
      const d = DATI.edifici[e.tipo]; if (e.cant || !d || !e.casa || (e.casa.dispensa && e.casa.dispensa.legna <= 0)) continue;
      const im = impronta(d, e.x, e.y, (e.rot & 3) as Rotazione), [x, z] = T.toScene(im.x0 + (im.w - 1) / 2, im.y0 + (im.h - 1) / 2);
      out.push({ x, y: T.heightAt(x, z) + d.altezzaM * 0.92, z });
    }
    const k = out.map((c) => `${c.x},${c.y.toFixed(1)},${c.z}`).join("|"); if (k === this.chiaveCase) return;
    this.chiaveCase = k; this.capanne = out; this.disponi();
  }
  /** ora della giornata: il focolare si vede fumare quando si cucina e ci si scalda (sera e alba), poco di notte [Ipotesi] */
  momento(m: string) { this.caminiVerso = m === "sera" || m === "alba" ? 1 : m === "notte" ? 0.45 : 0; }

  private disponi() {
    const t = this.terrain, m4 = new THREE.Matrix4(), A: Fuoco[] = this.accesi = [];
    for (const f of this.lista) {
      if (!f.acceso) continue;
      const [x, z] = t.toScene(f.x, f.y), falo = f.tipo !== "fiaccola";
      A.push({ x, y: t.heightAt(x, z) + Math.max(0, f.zM - (falo ? 0.42 : 0.12)), z, r: f.raggioM, falo });
    }
    for (const f of this.liberi) A.push({ x: f.x, y: f.y + (f.fiaccola ? -0.05 : 0.08), z: f.z, r: f.raggioM, falo: !f.fiaccola });
    if (A.length > MAX) A.length = MAX;
    A.forEach((f, i) => { const l = f.falo ? 1.5 : 0.5, h = f.falo ? 1.65 : 0.8; this.mesh.setMatrixAt(i, m4.makeScale(l, h, l).setPosition(f.x, f.y, f.z)); });
    this.mesh.count = A.length; this.mesh.instanceMatrix.needsUpdate = true;

    const pos: number[] = [], par: number[] = [];
    const metti = (x: number, y: number, z: number, tipo: number, n: number) => { for (let i = 0; i < n; i++) { pos.push(x, y, z); par.push(tipo, i / n, ((i * 7919 + Math.abs(Math.round(x * 13 + z * 7))) % 97) / 97); } };
    for (const c of this.capanne) metti(c.x, c.y, c.z, CASA, SBUFFI.casa);
    for (const f of A) {
      metti(f.x, f.y + (f.falo ? 1.0 : 0.5), f.z, f.falo ? FALO : FIACCOLA, f.falo ? SBUFFI.falo : SBUFFI.fiaccola);
      if (f.falo) metti(f.x, f.y + 0.5, f.z, SCINTILLA, SBUFFI.scintille);
      metti(f.x, f.y + (f.falo ? 0.6 : 0.3), f.z, ALONE, 1);
      par[par.length - 1] = f.falo ? 1 : 0.45; // grandezza del chiarore
    }
    this.punti.geometry.dispose(); const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("par", new THREE.Float32BufferAttribute(par, 3)); this.punti.geometry = g;
  }

  /** ogni fotogramma: tremolio e luce dei fuochi più vicini; luceGiorno 0 notte .. 1 giorno; altoPx = altezza della tela in punti */
  update(target: THREE.Vector3, tSec: number, luceGiorno: number, altoPx: number) {
    const u = this.u, dt = Math.min(0.2, Math.max(0, tSec - this.tPrima)); this.tPrima = tSec;
    this.camini += (this.caminiVerso - this.camini) * (1 - Math.exp(-dt / 2.5));
    const liscio = THREE.MathUtils.smoothstep;
    u.uTempo.value = tSec % 3600; u.uLuce.value = luceGiorno; u.uAlto.value = altoPx / 2;
    // il nucleo fa bruciare la legna di notte: la fiamma cala con l'alba, il fumo resta un po' di più
    u.uVivo.value = 1 - liscio(luceGiorno, 0.45, 0.8); u.uFumo.value = 1 - liscio(luceGiorno, 0.75, 1); u.uCamini.value = this.camini;
    this.mesh.visible = u.uVivo.value + u.uFumo.value + this.camini > 0.01;
    this.punti.visible = this.mesh.visible && (this.punti.geometry.getAttribute("position")?.count ?? 0) > 0;
    const vicini = this.accesi.map((f) => ({ f, d: Math.hypot(f.x - target.x, f.z - target.z) })).sort((a, b) => a.d - b.d);
    const n = Math.min(MAX_FUOCHI, vicini.length);
    for (let i = 0; i < n; i++) {
      const { f } = vicini[i], s = f.x * 1.7 + f.z * 2.3;
      this.v4[i].set(f.x + Math.sin(tSec * 5.1 + s) * 0.07, f.y + (f.falo ? 1.0 : 0.45), f.z + Math.cos(tSec * 4.3 + s) * 0.07, f.r * SFUMA);
      this.forza[i] = (f.falo ? 1 : 0.55) * (0.88 + 0.07 * Math.sin(tSec * 7.3 + s) + 0.05 * Math.sin(tSec * 17.9 + s * 2));
    }
    impostaFuochi(this.v4, this.forza, n, THREE.MathUtils.clamp((0.5 - luceGiorno) / 0.45, 0, 1)); // di giorno il bagliore non si vede
  }

  /** la fiamma: lingue di rumore che salgono, bianche-gialle in basso e rosse in punta; si somma a ciò che c'è dietro */
  private materialeFiamma() {
    return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: /* glsl */ `varying vec2 vUv; varying float vSeme; varying float vPiccola;
void main() {
  vUv = vec2(uv.x * 2.0 - 1.0, uv.y);
  vec3 c = instanceMatrix[3].xyz; float l = instanceMatrix[0].x, h = instanceMatrix[1].y;
  vSeme = fract(c.x * 0.37 + c.z * 0.71) * 40.0; vPiccola = step(l, 1.0);
  vec3 v = cameraPosition - c, destra = normalize(vec3(v.z, 0.0, -v.x) + vec3(1e-4, 0.0, 0.0));
  vec3 su = normalize(vec3(0.0, 1.0, 0.0) + 0.45 * vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1])); // dall'alto non si schiaccia
  gl_Position = projectionMatrix * viewMatrix * vec4(c + destra * position.x * l + su * position.y * h, 1.0);
}`,
      fragmentShader: /* glsl */ `uniform float uTempo; uniform float uVivo; varying vec2 vUv; varying float vSeme; varying float vPiccola;
float caso(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float rumore(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(caso(i), caso(i + vec2(1.0, 0.0)), f.x), mix(caso(i + vec2(0.0, 1.0)), caso(i + 1.0), f.x), f.y); }
void main() {
  if (uVivo < 0.01) discard;
  float y = vUv.y / max(0.25, uVivo), t = mod(uTempo, 600.0) * 2.3;
  if (y > 1.0) discard;
  vec2 q = vec2(vUv.x * 2.1 + vSeme, y * 2.4 - t);
  float n = rumore(q) * 0.62 + rumore(q * 2.3 + vec2(3.1, -t * 0.7)) * 0.38;
  float x = vUv.x + (n - 0.5) * 1.1 * y + sin(t * 0.9 + vSeme) * 0.10 * y;
  float largo = mix(0.62, 0.40, vPiccola) * pow(max(0.0, 1.0 - y), 0.65) * smoothstep(-0.12, 0.16, y);
  float corpo = 1.0 - smoothstep(largo * 0.25, largo + 0.02, abs(x));
  corpo *= smoothstep(y * 0.9 - 0.02, y * 0.9 + 0.34, n + 0.12); // la cima si stacca in lingue
  float cuore = corpo * (1.02 - y) * (0.55 + 0.75 * n);
  vec3 col = mix(vec3(0.75, 0.10, 0.01), vec3(1.0, 0.45, 0.06), smoothstep(0.10, 0.45, cuore));
  col = mix(col, vec3(1.0, 0.86, 0.42), smoothstep(0.45, 0.95, cuore));
  gl_FragColor = vec4(col * corpo * (0.75 + 0.25 * n), 1.0);
}` });
  }

  /** fumo, scintille e chiarore, tutti in una chiamata: colore già moltiplicato, alfa zero = si somma */
  private materialePunti() {
    return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: this.u,
      vertexShader: /* glsl */ `attribute vec3 par; uniform float uTempo; uniform float uVivo; uniform float uFumo; uniform float uCamini; uniform float uLuce; uniform float uAlto;
varying vec4 vCol; varying float vModo; varying float vGiro;
void main() {
  float k = par.x, a = par.z * 6.283; vec3 p = position; float mis = 1.0, minimo = 0.0; vCol = vec4(0.0); vModo = 0.0; vGiro = a;
  float vento = 0.75 + 0.35 * sin(uTempo * 0.11);
  if (k < ${CASA}.5) {
    bool falo = k < 0.5, casa = k > 1.5;
    float alto = falo ? 26.0 : casa ? 13.0 : 4.0, q = fract(par.y + uTempo * (falo ? 0.055 : casa ? 0.06 : 0.16));
    // sale dritto finché è caldo, poi il vento lo piega; si allarga e si scioglie
    p += vec3(q * q * alto * 0.55 * vento + sin(q * 8.0 + a + uTempo * 0.3) * 0.25 * (1.0 + q * alto * 0.12), alto * q * (1.15 - 0.15 * q), q * q * alto * 0.2 + cos(q * 6.0 + a) * 0.25 * (1.0 + q * alto * 0.12));
    mis = falo ? 1.5 + q * 7.5 : casa ? 1.3 + q * 4.6 : 0.4 + q * 1.4; minimo = 2.2;
    float forza = falo ? 0.66 * uFumo : casa ? 0.60 * uCamini : 0.30 * uFumo;
    float alfa = smoothstep(0.0, 0.08, q) * (1.0 - q) * (1.0 - 0.45 * q) * forza;
    vec3 cielo = mix(vec3(0.40, 0.46, 0.58), vec3(0.74, 0.73, 0.71), smoothstep(0.0, 0.7, uLuce)); // luna o giorno
    vec3 brace = vec3(0.75, 0.30, 0.09) * (casa ? 0.0 : exp(-q * (falo ? 9.0 : 5.0))) * uVivo * (1.0 - 0.7 * uLuce); // rischiarato da sotto
    vCol = vec4((cielo + brace) * alfa, alfa);
  } else if (k < ${SCINTILLA}.5) {
    float q = fract(par.y + uTempo * (0.35 + 0.25 * par.z));
    p += vec3(sin(a + q * 9.0) * (0.25 + q * 0.6), q * (2.2 + 1.8 * par.z), cos(a * 1.7 + q * 7.0) * (0.25 + q * 0.6));
    mis = 0.07; vCol = vec4(vec3(1.0, 0.55 - 0.3 * q, 0.12) * (1.0 - q) * uVivo, 0.0); vModo = 1.0;
  } else {
    float tr = 0.9 + 0.1 * sin(uTempo * 7.3 + p.x * 1.7 + p.z * 2.3);
    mis = 7.0 * par.z; minimo = 9.0 * sqrt(par.z); vModo = 2.0;
    vCol = vec4(vec3(1.0, 0.46, 0.13) * 0.30 * tr * uVivo * (1.0 - uLuce), 0.0);
  }
  vec4 m = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m;
  float px = projectionMatrix[1][1] * mis * uAlto / max(0.1, -m.z);
  if (vModo > 1.5) vCol.rgb *= 1.0 + 1.8 * clamp((minimo * 2.5 - px) / (minimo * 2.5), 0.0, 1.0); // da lontano resta un punto vivo
  else if (vModo < 0.5) vCol *= smoothstep(1.0, 9.0, -m.z); // non copre la vista se ci si passa dentro
  gl_PointSize = max(px, minimo); if (vCol.r + vCol.a < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // spento: niente pixel
}`,
      fragmentShader: /* glsl */ `varying vec4 vCol; varying float vModo; varying float vGiro;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0; float r = length(c); if (r > 1.0) discard;
  float k = 1.0 - r;
  if (vModo < 0.5) { float g = atan(c.y, c.x) + vGiro; k = smoothstep(0.0, 0.75, k + 0.13 * sin(g * 3.0) * r + 0.08 * sin(g * 5.0 + vGiro * 3.0) * r) * (1.0 - r * r); } // sbuffo irregolare
  else if (vModo > 1.5) k = k * k * (0.35 + 0.65 * k);
  gl_FragColor = vCol * k;
}` });
  }
}
