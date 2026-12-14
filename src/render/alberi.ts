// Alberi e canneti del bosco simulato (src/core/bosco.ts): solo aspetto, nessuna regola qui.
//
// Legge lo stato del bosco (celle da 10 m con fusti per classe di età + alberi piantati nel punto esatto)
// e lo disegna con istanze: una InstancedMesh per specie × fase × livello di dettaglio × parte (legno, foglie).
// Si disegna solo intorno al punto osservato (oltre, il colore del terreno basta); le posizioni degli alberi
// dentro una cella vengono da un hash della cella, quindi restano ferme tra un aggiornamento e l'altro.
// Stagioni: in inverno le foglie delle specie che le perdono si spengono; primavera e autunno cambiano tinta.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";

/** stato del bosco come lo manda il nucleo (stessi array di Bosco, src/core/bosco.ts) */
export interface StatoBosco {
  nx: number; ny: number; cellaM: number;
  specieIds: string[];           // indice -> id specie (dati.specie[i].id)
  specie: Uint8Array;            // 255 = cella vuota
  conta: Uint8Array[];           // piantine, giovani, adulti, vecchi
  ceppi: Uint8Array;
  piantati: { xCm: number; yCm: number; specie: number; fase: string }[];
}

type Mat = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
type Parte = { geo: THREE.BufferGeometry; mat: Mat; foglie: boolean };
const FASI_CLASSE = ["piantina", "giovane", "adulto", "vecchio"];
// quanti fusti al massimo si disegnano per classe in una cella (le piantine fitte diventano poche sagome)
const DISEGNA_MAX = [1, 2, 255, 255];
const RAGGIO = telefono ? 220 : 500;     // metri intorno al punto osservato
const SOGLIE = telefono ? [15, 45] : [35, 110]; // distanza dalla telecamera per LOD1 e LOD2

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class AlberiRenderer {
  readonly group = new THREE.Group();
  private protos = new Map<string, Parte[][]>(); // "quercia_adulto" -> lod -> parti
  private sempreverdi = new Set<string>();
  private fogliame: { mat: Mat; base: THREE.Color; sempre: boolean }[] = [];
  private vento = { value: 0 };
  private istanze = new Map<string, THREE.InstancedMesh[][]>();
  private stato: StatoBosco | null = null;
  private centro = new THREE.Vector2(1e9, 1e9);
  private sporco = true;
  private ultimo = -1e9;
  private ultimaCam = new THREE.Vector3(1e9, 0, 0);
  private ultimaDir = new THREE.Vector2();
  private daRifare = true;
  /** alberi candidati intorno al centro, calcolati una volta quando il centro si sposta (posizione, quota, scala) */
  private candidati: { nome: string; x: number; y: number; z: number; rot: number; scala: number; piccolo: boolean; h: number }[] = [];
  private stagione = -1;
  pronto = false;
  attivo = true;
  triangoli = 0;

  constructor(private terrain: TerrainRenderer) {}

  /** modelli: un file di testo con {specie: glb in base64} e {specie: meta}, servito come le altre risorse */
  async carica(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`alberi non trovati (${res.status})`);
    const pacco = (await res.json()) as { glb: Record<string, string>; meta: Record<string, { sempreverde?: boolean; tipo?: string }> };
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    for (const [specie, b64] of Object.entries(pacco.glb)) {
      const meta = pacco.meta[specie];
      if (meta?.sempreverde || meta?.tipo === "canneto") this.sempreverdi.add(specie);
      const bin = atob(b64); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const g = await loader.parseAsync(buf.buffer, "");
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        // con più materiali il nodo è un gruppo e le mesh figlie hanno il nome della mesh: vale quello del gruppo
        const re = /^(.+)_LOD(\d)_(legno|foglie)/;
        const r = re.exec(o.parent?.name ?? "") || re.exec(o.name); if (!r) return;
        // meshopt: posizioni intere normalizzate con la scala nel nodo; in float prima di applicare la matrice
        const geo = m.geometry.clone();
        for (const at of ["position", "normal"]) {
          const a = geo.getAttribute(at) as THREE.BufferAttribute | undefined; if (!a) continue;
          const f = new Float32Array(a.count * 3);
          for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
          geo.setAttribute(at, new THREE.BufferAttribute(f, 3));
        }
        geo.applyMatrix4(m.matrixWorld);
        const mat = this.materiale(m.material as THREE.MeshStandardMaterial);
        const foglie = r[3] === "foglie";
        if (foglie && !this.fogliame.some((x) => x.mat === mat)) this.preparaFoglie(mat, this.sempreverdi.has(specie));
        if (!this.protos.has(r[1])) this.protos.set(r[1], [[], [], []]);
        this.protos.get(r[1])![+r[2]].push({ geo, mat, foglie });
      });
    }
    this.pronto = true; this.sporco = true;
  }

  private leggeri = new Map<THREE.Material, Mat>();
  /** sul telefono luce semplice (Lambert) invece di PBR: stesso colore e texture, molto meno calcolo per pixel */
  private materiale(m: THREE.MeshStandardMaterial): Mat {
    if (!telefono) return m;
    let l = this.leggeri.get(m);
    if (!l) {
      l = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, side: m.side, alphaTest: m.alphaTest });
      this.leggeri.set(m, l);
    }
    return l;
  }

  private preparaFoglie(m: Mat, sempre: boolean) {
    m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide;
    const vento = this.vento;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uVento = vento;
      sh.vertexShader = "uniform float uVento;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float k = 0.025 * max(position.y, 0.0);
        transformed.x += sin(uVento * 1.7 + wp.x * 0.35 + wp.z * 0.2) * k + sin(uVento * 4.3 + wp.z) * k * 0.3;
        transformed.z += cos(uVento * 1.3 + wp.z * 0.3) * k * 0.6;`);
    };
    this.fogliame.push({ mat: m, base: m.color.clone(), sempre });
  }

  /** nuovo stato dal nucleo (intero): si ridisegna al prossimo update */
  imposta(s: StatoBosco) { this.stato = s; this.sporco = true; }

  /** stagione dal giorno dell'anno (0 = 1 gennaio): 0 primavera, 1 estate, 2 autunno, 3 inverno */
  giorno(g: number) {
    const m = Math.floor(((g % 365) + 365) % 365 / 30.42);
    const st = m >= 2 && m <= 4 ? 0 : m >= 5 && m <= 7 ? 1 : m >= 8 && m <= 10 ? 2 : 3;
    if (st === this.stagione) return;
    this.stagione = st; this.daRifare = true;
    const tinta = [new THREE.Color(1.15, 1.25, 0.95), new THREE.Color(1, 1, 1), new THREE.Color(1.5, 1.05, 0.45), new THREE.Color(0.85, 0.8, 0.6)][st];
    for (const f of this.fogliame) { f.mat.color.copy(f.base).multiply(tinta); f.mat.visible = !(st === 3 && !f.sempre); }
  }

  update(camera: THREE.Camera, target: THREE.Vector3, tSec: number) {
    this.vento.value = tSec;
    this.group.visible = this.attivo;
    if (!this.pronto || !this.stato || !this.attivo) return;
    const mosso = Math.hypot(target.x - this.centro.x, target.z - this.centro.y) > 40;
    if (this.sporco || mosso) { this.centro.set(target.x, target.z); this.raccogli(); this.sporco = false; }
    // i livelli di dettaglio si rifanno solo se la telecamera si è spostata o girata, al massimo 4 volte al secondo
    const cam = camera.position;
    const girata = Math.abs(target.x - cam.x - this.ultimaDir.x) + Math.abs(target.z - cam.z - this.ultimaDir.y);
    if (!this.daRifare && cam.distanceTo(this.ultimaCam) < 3 && girata < 4) return;
    if (tSec - this.ultimo < 0.25) { this.daRifare = true; return; }
    this.daRifare = false; this.ultimo = tSec;
    this.ultimaCam.copy(cam); this.ultimaDir.set(target.x - cam.x, target.z - cam.z);
    this.disponi(cam);
  }

  private parti(nome: string, lod: number): Parte[] { return this.protos.get(nome)![lod]; }

  private istanzeDi(nome: string): THREE.InstancedMesh[][] | null {
    let g = this.istanze.get(nome);
    if (g) return g;
    const pr = this.protos.get(nome); if (!pr) return null;
    const cap = 512;
    g = pr.map((parti, lod) => parti.map((pt) => {
      const im = new THREE.InstancedMesh(pt.geo, pt.mat, cap);
      im.count = 0; im.frustumCulled = false; im.castShadow = lod < (telefono ? 1 : 2); im.receiveShadow = !telefono && lod < 2; // ombre solo vicino (telefono: solo LOD0 le getta)
      this.group.add(im); return im;
    }));
    this.istanze.set(nome, g);
    return g;
  }

  private cresci(nome: string, lod: number, serve: number) {
    const g = this.istanze.get(nome)!;
    for (let k = 0; k < g[lod].length; k++) {
      const im = g[lod][k];
      if (serve <= im.instanceMatrix.count) continue;
      const nuovo = new THREE.InstancedMesh(im.geometry, im.material, Math.max(serve, im.instanceMatrix.count * 2));
      nuovo.count = im.count; nuovo.frustumCulled = false; nuovo.castShadow = im.castShadow; nuovo.receiveShadow = im.receiveShadow;
      (nuovo.instanceMatrix.array as Float32Array).set(im.instanceMatrix.array as Float32Array);
      this.group.remove(im); im.dispose(); this.group.add(nuovo); g[lod][k] = nuovo;
    }
  }

  /** raccoglie gli alberi dentro il raggio (lavoro pesante: quote, acqua, celle), solo quando il centro cambia */
  private raccogli() {
    const s = this.stato!, t = this.terrain, st = t.state;
    this.candidati = [];
    this.daRifare = true;
    const cellaGriglia = (s.cellaM * 100) / st.cellCm; // celle della griglia per cella di bosco
    const metti = (nome: string, gx: number, gy: number, rot: number, scala: number, piccolo = false) => {
      const [x, z] = t.toScene(gx, gy);
      if (Math.hypot(x - this.centro.x, z - this.centro.y) > RAGGIO) return;
      const c = t.cell(gx, gy);
      if (c.w >= 300 && !nome.startsWith("canna") && !nome.startsWith("tifa") && !nome.startsWith("giunco")) return; // niente alberi nell'acqua
      if (!this.istanzeDi(nome)) return;
      this.candidati.push({ nome, x, y: t.heightAt(x, z) - 0.05, z, rot, scala, piccolo, h: hash(gx * 7.1, gy * 3.3) });
    };
    // celle del bosco dentro il raggio
    const [g0x, g0y] = t.toGrid(this.centro.x - RAGGIO, this.centro.y + RAGGIO);
    const [g1x, g1y] = t.toGrid(this.centro.x + RAGGIO, this.centro.y - RAGGIO);
    const cx0 = Math.max(0, Math.floor(g0x / cellaGriglia)), cy0 = Math.max(0, Math.floor(g0y / cellaGriglia));
    const cx1 = Math.min(s.nx - 1, Math.floor(g1x / cellaGriglia)), cy1 = Math.min(s.ny - 1, Math.floor(g1y / cellaGriglia));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const c = cy * s.nx + cx, si = s.specie[c];
      const id = si === 255 ? null : s.specieIds[si];
      let k = 0;
      const punto = () => { const a = hash(c, k * 2), b = hash(c + 91, k * 2 + 1); k++; return [(cx + a) * cellaGriglia, (cy + b) * cellaGriglia, a, b] as const; };
      if (id) for (let classe = 0; classe < 4; classe++) {
        const n = Math.min(s.conta[classe][c], DISEGNA_MAX[classe]);
        const canneto = this.protos.has(`${id}_cespo`);
        if (canneto && classe < 2) continue; // il canneto si disegna dai cespi maturi
        const nome = canneto ? `${id}_cespo` : `${id}_${FASI_CLASSE[classe]}`;
        for (let i = 0; i < n; i++) { const [gx, gy, a, b] = punto(); metti(nome, gx, gy, a * 6.283, 0.85 + b * 0.3, classe < 2 && !canneto); }
      }
      if (id && s.ceppi[c] && !this.protos.has(`${id}_cespo`))
        for (let i = 0; i < Math.min(3, s.ceppi[c]); i++) { const [gx, gy, a] = punto(); metti(`${id}_ceppo`, gx, gy, a * 6.283, 1, true); }
    }
    // alberi piantati: nel punto esatto
    for (const a of s.piantati) {
      const id = s.specieIds[a.specie];
      metti(`${id}_${a.fase}`, (a.xCm / st.cellCm), (a.yCm / st.cellCm), hash(a.xCm, a.yCm) * 6.283, 1);
    }
  }

  private disponi(cam: THREE.Vector3) {
    for (const g of this.istanze.values()) for (const l of g) for (const im of l) im.count = 0;
    this.triangoli = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const fl = Math.hypot(this.centro.x - cam.x, this.centro.y - cam.z) || 1;
    const fx = (this.centro.x - cam.x) / fl, fz = (this.centro.y - cam.z) / fl; // direzione dello sguardo sul piano
    const inverno = this.stagione === 3;
    for (const a of this.candidati) {
      const g = this.istanze.get(a.nome)!;
      const dx = a.x - cam.x, dz = a.z - cam.z;
      if (dx * fx + dz * fz < -30) continue; // dietro la telecamera
      const d = Math.hypot(dx, a.y - cam.y, dz) / Math.max(0.5, a.scala);
      const lod = d < SOGLIE[0] ? 0 : d < SOGLIE[1] ? 1 : 2;
      // molto lontano: solo le chiome (o i rami spogli d'inverno), un albero su due un po' più grande
      const lontano = d > SOGLIE[1] * (telefono ? 1.6 : 2.5);
      if (lontano && (a.piccolo || a.h < 0.5)) continue;
      this.cresci(a.nome, lod, g[lod][0]?.count + 1);
      q.setFromAxisAngle(up, a.rot); sc.setScalar(lontano ? a.scala * 1.25 : a.scala); m4.compose(p.set(a.x, a.y, a.z), q, sc);
      const spoglio = inverno && !this.sempreverdi.has(a.nome.split("_").slice(0, -1).join("_"));
      for (let k = 0; k < g[lod].length; k++) {
        const im = g[lod][k];
        if (lontano && g[lod].length > 1 && this.parti(a.nome, lod)[k].foglie === spoglio) continue;
        im.setMatrixAt(im.count++, m4);
        this.triangoli += (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3;
      }
    }
    for (const g of this.istanze.values()) for (const l of g) for (const im of l) im.instanceMatrix.needsUpdate = true;
  }
}
