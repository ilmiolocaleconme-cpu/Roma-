// Campi visibili (piano approvato 2026-12-15, passi 5 e 6): la terra di ogni cella da 10 m dei campi cambia con il
// lavoro, e le colture crescono. Solo aspetto: lo stato delle celle lo decide il nucleo (src/core/campo_celle.ts,
// messaggio {t:"campi"}); qui si colora il terreno e si disegnano le piante vicino al punto osservato.
//
// Passo 5, terra per stato: una texture con un texel per cella da 10 m (stato, coltura, verso delle strisce) letta
// dallo shader del terreno: pulito = terra chiara, arato = solchi scuri lungo le strisce dell'aratro, arato due volte
// = solchi incrociati, erpicato = terra fine, seminato e sarchiato = file di piantine che diventano campo verde e
// poi maturo, covoni = paglia, stoppie = paglia più chiara. Costo: una lettura di texture per pixel del terreno.
// Passo 6, colture: ciuffi a quadrati incrociati in file, alti secondo la crescita (dal giorno dell'anno e dalle
// finestre di semina e mietitura dei dati dell'economia), verdi e poi dorati (farro) o bruni (fave).
// Limite: la crescita è uguale per tutto il campo (non si sa in che giorno è stata seminata ogni cella).
import * as THREE from "three";
import { conFuochi } from "./fuochi_shader";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";
import type { CampoCelle } from "../sim/protocol";
import { poligonoInCelle } from "../core/poligono";
import { appezzamento, CIGLIO_M } from "./particelle";
import economia from "../../data/economia/eta_regia.json";

const COLTURE = ["farro", "fave"] as const;
const RAGGIO = telefono ? 60 : 90;          // metri intorno al punto osservato con le piante
const DIST_MAX = telefono ? 140 : 190;      // oltre, solo il colore del terreno
const MAX = telefono ? 6000 : 14000;        // ciuffi al massimo per coltura
const FILA_M = 1.2, PASSO_M = 0.9;          // file e passo dei ciuffi (una pianta disegnata vale un mazzo di piante)
const ALTEZZA_M = { farro: 1.1, fave: 0.85 }; // [Probabile] farro antico alto, fava fino a ~1 m

/** finestre della coltura (giorni dell'anno) dai dati dell'economia: inizio semina e inizio mietitura */
function finestra(c: (typeof COLTURE)[number]): [number, number] {
  const d = (economia as unknown as { lavoro: { colture: Record<string, { semina: number[]; mietitura: number[] }> } }).lavoro.colture[c];
  const s = d.semina[0], m = d.mietitura[0];
  return [s, ((m - s) % 365 + 365) % 365];
}
const FIN = COLTURE.map(finestra);

/** crescita 0..1 della coltura nel giorno dell'anno (0 appena seminata, 1 pronta da mietere) */
export function crescita(coltura: number, giorno: number): number {
  const [s, d] = FIN[coltura] ?? FIN[0];
  return Math.min(1, Math.max(0, ((giorno - s) % 365 + 365) % 365 / d));
}

export class CampiRenderer {
  readonly group = new THREE.Group();
  /** un texel per cella da 10 m: R stato, G coltura, B verso delle strisce (1 = lungo x) */
  readonly tex: THREE.DataTexture;
  private dati: Uint8Array;
  readonly T: number;      // texel per lato
  readonly k: number;      // celle fini per cella da 10 m
  private giornoAnno = 0;
  private piante: THREE.InstancedMesh[] = [];
  private centro = new THREE.Vector2(1e9, 1e9);
  private sporco = true;
  /** chiamato quando cambia lo stato dei campi (per togliere l'erba alta dai campi lavorati) */
  onCambio: (() => void) | null = null;

  constructor(private terrain: TerrainRenderer) {
    const cellM = terrain.cellMeters;
    this.k = Math.max(1, Math.round(10 / cellM));
    this.T = Math.ceil(terrain.state.size / this.k);
    this.dati = new Uint8Array(this.T * this.T * 4);
    this.tex = new THREE.DataTexture(this.dati, this.T, this.T, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    terrain.usaCampi(this.tex, this.T, this.k);
    for (const [i, c] of COLTURE.entries()) {
      const mat = new THREE.MeshLambertMaterial({ map: texturePianta(c), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide });
      mat.onBeforeCompile = (sh) => {
        // normale verso l'alto: le piante prendono la luce come il terreno (niente retro nero)
        sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);");
        conFuochi(sh);
      };
      const m = new THREE.InstancedMesh(ciuffo(), mat, MAX);
      m.count = 0; m.frustumCulled = false; m.receiveShadow = !telefono;
      m.name = `campi_${COLTURE[i]}`;
      this.piante.push(m); this.group.add(m);
    }
  }

  /** stato delle celle dal nucleo */
  imposta(lista: CampoCelle[]) {
    this.dati.fill(0);
    for (const c of lista) {
      const col = Math.max(0, COLTURE.indexOf(c.coltura as (typeof COLTURE)[number]));
      const lungoX = c.w >= c.h ? 255 : 0; // il lavoro va a strisce lungo il lato lungo (campo_celle.ts)
      for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
        const s = c.stati[y * c.w + x]; if (!s) continue;
        const tx = c.x0 + x, ty = c.y0 + y; if (tx < 0 || ty < 0 || tx >= this.T || ty >= this.T) continue;
        const o = (ty * this.T + tx) * 4;
        this.dati[o] = s; this.dati[o + 1] = col; this.dati[o + 2] = lungoX; this.dati[o + 3] = 255;
      }
    }
    this.segnaPascoli();
    this.tex.needsUpdate = true;
    this.sporco = true;
    this.onCambio?.();
  }

  private zonePascolo: { id: number; zona: [number, number][] }[] = [];
  private firmaPascoli = "";
  /** pascoli dal messaggio di stato: erba bassa e calpestata (canale A = 128, solo dove non c'è un campo) */
  pascoli(zone: { id: number; zona: [number, number][] }[]) {
    const f = JSON.stringify(zone); if (f === this.firmaPascoli) return;
    this.firmaPascoli = f; this.zonePascolo = zone;
    for (let o = 3; o < this.dati.length; o += 4) if (this.dati[o] === 128) this.dati[o] = 0;
    this.segnaPascoli(); this.tex.needsUpdate = true; this.onCambio?.();
  }
  private segnaPascoli() {
    const S = this.terrain.state.size, m = this.k >> 1;
    for (const z of this.zonePascolo) if (z.zona.length > 2) for (const i of poligonoInCelle(z.zona, S)) {
      const x = i % S, y = (i / S) | 0; if (x % this.k !== m || y % this.k !== m) continue; // la cella di mezzo decide per i 10 m
      const o = (((y / this.k) | 0) * this.T + ((x / this.k) | 0)) * 4;
      if (!this.dati[o]) this.dati[o + 3] = 128;
    }
  }
  /** la cella fine sta in un pascolo? */
  pascolo(ix: number, iy: number): boolean {
    const tx = Math.floor(ix / this.k), ty = Math.floor(iy / this.k);
    return tx >= 0 && ty >= 0 && tx < this.T && ty < this.T && this.dati[(ty * this.T + tx) * 4 + 3] === 128;
  }

  /** giorno dell'anno (0 = 1 gennaio) dal messaggio di stato */
  giorno(g: number) {
    if (Math.abs(g - this.giornoAnno) >= 1) this.sporco = true;
    this.giornoAnno = g;
    this.terrain.campiCrescita(crescita(0, g), crescita(1, g));
  }

  /** stato della cella fine (ix, iy): 0 fuori dai campi */
  stato(ix: number, iy: number): number {
    const tx = Math.floor(ix / this.k), ty = Math.floor(iy / this.k);
    if (tx < 0 || ty < 0 || tx >= this.T || ty >= this.T) return 0;
    return this.dati[(ty * this.T + tx) * 4];
  }

  update(target: THREE.Vector3, dist: number) {
    const vis = dist < DIST_MAX;
    for (const m of this.piante) m.visible = vis;
    if (!vis) return;
    if (!this.sporco && Math.hypot(target.x - this.centro.x, target.z - this.centro.y) < 12) return;
    this.centro.set(target.x, target.z); this.sporco = false;
    this.semina();
  }

  /** ciuffi sulle celle seminate o sarchiate vicino al centro, in file lungo le strisce */
  private semina() {
    const t = this.terrain, cellM = t.cellMeters, cella = this.k * cellM, S = t.state.size, acqua = t.state.water;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color(), n = [0, 0];
    const [g0x, g0y] = t.toGrid(this.centro.x - RAGGIO, this.centro.y + RAGGIO);
    const [g1x, g1y] = t.toGrid(this.centro.x + RAGGIO, this.centro.y - RAGGIO);
    for (let ty = Math.max(0, Math.floor(g0y / this.k)); ty <= Math.min(this.T - 1, Math.floor(g1y / this.k)); ty++)
      for (let tx = Math.max(0, Math.floor(g0x / this.k)); tx <= Math.min(this.T - 1, Math.floor(g1x / this.k)); tx++) {
        const o = (ty * this.T + tx) * 4, s = this.dati[o];
        if (s !== 6 && s !== 7) continue;
        const ci = this.dati[o + 1], lungoX = this.dati[o + 2] > 127, mesh = this.piante[ci];
        const g = crescita(ci, this.giornoAnno);
        if (g < 0.04) continue; // appena seminato: solo la terra
        const alto = Math.max(0.08, ALTEZZA_M[COLTURE[ci]] * Math.min(1, 0.15 + g * 1.05));
        // colore: verde che matura (farro dorato, fave brune quando seccano); le non sarchiate un po' più spente
        const mat = Math.min(1, Math.max(0, (g - 0.72) / 0.28));
        if (ci === 0) col.setRGB(0.42 + 0.5 * mat, 0.55 + 0.25 * mat, 0.25 + 0.05 * mat); else col.setRGB(0.3 + 0.12 * mat, 0.45 - 0.17 * mat, 0.2 - 0.05 * mat);
        if (s === 6) col.multiplyScalar(0.92);
        for (let a = FILA_M / 2; a < cella; a += FILA_M) for (let b = PASSO_M / 2; b < cella; b += PASSO_M) {
          if (n[ci] >= MAX) break;
          const h1 = hashF(tx * 131 + a * 7, ty * 71 + b * 13), h2 = hashF(ty * 37 + b * 3, tx * 17 + a * 11);
          const lx = (lungoX ? b : a) + (h1 - 0.5) * 0.25, ly = (lungoX ? a : b) + (h2 - 0.5) * 0.25;
          const gx = (tx * this.k) + lx / cellM, gy = (ty * this.k) + ly / cellM;
          const [x, z] = t.toScene(gx, gy);
          const dc = Math.hypot(x - this.centro.x, z - this.centro.y);
          if (dc > RAGGIO) continue;
          // stessi metri dello shader del terreno (dall'angolo nord-ovest): fra un appezzamento e l'altro resta l'erba
          const mx = gx * cellM, my = gy * cellM;
          if (appezzamento(lungoX ? mx : my, lungoX ? my : mx).bordo < CIGLIO_M + 0.25) continue;
          const sfuma = Math.min(1, (RAGGIO - dc) / (RAGGIO * 0.35)); // si abbassano verso il bordo: niente cerchio netto
          const ix = Math.min(S - 1, Math.round(gx)), iy = Math.min(S - 1, Math.round(gy));
          if (acqua[iy * S + ix] >= 50) continue; // cella allagata: niente piante (come l'erba)
          q.setFromAxisAngle(up, h1 * Math.PI);
          const lar = 0.9 + h2 * 0.3;
          sc.set(lar, alto * (0.85 + h1 * 0.3) * sfuma, lar);
          m4.compose(p.set(x, t.heightAt(x, z) - 0.02, z), q, sc);
          mesh.setMatrixAt(n[ci], m4); mesh.setColorAt(n[ci], col); n[ci]++;
        }
      }
    for (const [i, m] of this.piante.entries()) {
      m.count = n[i]; m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  triangoli(): number { return this.piante.reduce((a, m) => a + (m.visible ? m.count * 4 : 0), 0); }
}

/** due quadrati incrociati, base a quota 0, alti 1 */
function ciuffo(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1); a.translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = new THREE.BufferGeometry();
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  let off = 0;
  for (const qd of [a, b]) {
    pos.push(...(qd.attributes.position.array as Float32Array)); uv.push(...(qd.attributes.uv.array as Float32Array));
    for (let i = 0; i < qd.attributes.position.count; i++) nor.push(0, 1, 0);
    idx.push(...Array.from(qd.index!.array as Uint16Array, (v) => v + off)); off += qd.attributes.position.count;
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

/** mazzo di piante disegnato su tela: farro = steli con la spiga, fave = steli dritti con foglie ovali e baccelli */
function texturePianta(c: string): THREE.CanvasTexture {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  let s = c === "farro" ? 11 : 29; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // tinte chiare: il colore vero viene dall'istanza (verde → maturo)
  for (let i = 0; i < (c === "farro" ? 34 : 14); i++) {
    const x = 12 + rnd() * 104, h = 70 + rnd() * 52, piega = (rnd() - 0.5) * 18;
    g.strokeStyle = `rgb(${200 + rnd() * 40},${210 + rnd() * 30},${170 + rnd() * 40})`;
    g.lineWidth = c === "farro" ? 1.6 : 2.6;
    g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + piega * 0.3, 128 - h * 0.6, x + piega, 128 - h); g.stroke();
    if (c === "farro") {
      // spiga: chicchi a lisca di pesce in cima
      g.fillStyle = `rgb(${225 + rnd() * 30},${215 + rnd() * 30},${160 + rnd() * 30})`;
      for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(x + piega + (k % 2 ? 2 : -2), 128 - h + k * 3.2, 1.8, 3, k % 2 ? 0.5 : -0.5, 0, 6.29); g.fill(); }
    } else {
      // foglie ovali a coppie lungo lo stelo e qualche baccello
      for (let k = 1; k < 5; k++) {
        const yy = 128 - h * (k / 5), xx = x + piega * (k / 5) * 0.6;
        g.fillStyle = `rgb(${190 + rnd() * 30},${215 + rnd() * 30},${175 + rnd() * 30})`;
        g.beginPath(); g.ellipse(xx - 6, yy, 6, 3, -0.5, 0, 6.29); g.fill();
        g.beginPath(); g.ellipse(xx + 6, yy, 6, 3, 0.5, 0, 6.29); g.fill();
        if (rnd() < 0.35) { g.fillStyle = "rgb(150,170,120)"; g.beginPath(); g.ellipse(xx + 3, yy + 5, 2, 7, 0.2, 0, 6.29); g.fill(); }
      }
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hashF(a: number, b: number): number {
  let h = Math.imul((a * 1000) | 0, 374761393) ^ Math.imul((b * 1000) | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
