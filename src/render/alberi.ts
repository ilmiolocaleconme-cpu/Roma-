// Alberi e canneti del bosco simulato (src/core/bosco.ts): solo aspetto, nessuna regola qui.
//
// Legge lo stato del bosco (celle da 10 m con fusti per classe di età + alberi piantati nel punto esatto)
// e lo disegna con istanze: una InstancedMesh per specie × fase × livello di dettaglio × parte (legno, foglie).
// Si disegna solo intorno al punto osservato (oltre, il colore del terreno basta); le posizioni degli alberi
// dentro una cella vengono da un hash della cella, quindi restano ferme tra un aggiornamento e l'altro.
// Stagioni: in inverno le foglie delle specie che le perdono si spengono; primavera e autunno cambiano tinta.
import { GLSL_RILIEVO, RILIEVO_U } from "./rilievo_luce";
import * as THREE from "three";
import { illumina } from "./fuochi_shader";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { usati } from "./istanze";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";
import { Impostori } from "./impostor";
import { Canneti } from "./canne";

/** stato del bosco come lo manda il nucleo (stessi array di Bosco, src/core/bosco.ts) */
export interface StatoBosco {
  nx: number; ny: number; cellaM: number;
  specieIds: string[];           // indice -> id specie (dati.specie[i].id)
  specie: Uint8Array;            // 255 = cella vuota
  conta: Uint8Array[];           // piantine, giovani, adulti, vecchi
  ceppi: Uint8Array;
  piantati: { xCm: number; yCm: number; specie: number; fase: string }[];
  /** vigne e oliveti (src/core/colture.ts, perDisegno): modello "<tipo>_<fase>" nel punto esatto, in filari */
  colture?: { tipo: string; fase: string; xCm: number; yCm: number }[];
}

type Mat = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
type Parte = { geo: THREE.BufferGeometry; mat: Mat; foglie: boolean };
const TIPI_CANNE = ["canna_palustre", "tifa", "giunco"] as const;
const FASI_CLASSE = ["piantina", "giovane", "adulto", "vecchio"];
// quanti fusti al massimo si disegnano per classe in una cella (le piantine fitte diventano poche sagome)
const DISEGNA_MAX = [1, 2, 255, 255];
const RAGGIO = telefono ? 220 : 450;     // metri intorno al punto osservato con tutti gli alberi
const RAGGIO_LONTANO = telefono ? 900 : 1600; // oltre RAGGIO e fino a qui: un albero (o un ciuffo di canne) per cella, come fotografia
const SOGLIE = telefono ? [15, 45] : [35, 110];
export const AMBIENTE_LAMBERT = 0.35; // quota di luce del cielo resa come emissione nei materiali Lambert (telefono)
const CANNETO_MAX = telefono ? 450 : 800; // metri oltre i quali i canneti non si disegnano // distanza dalla telecamera per LOD1 e LOD2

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
  /** anello lontano: matrici già pronte (16 numeri ciascuna), riga dell'impostor o tipo di canneto (-1-tipo) */
  private lontani = { n: 0, mat: new Float32Array(0), riga: new Int16Array(0), x: new Float32Array(0), z: new Float32Array(0) };
  private centroLontano = new THREE.Vector2(1e9, 1e9);
  private lontaniSporchi = true;
  private lavoroVicino: Generator<void> | null = null;
  private lavoroLontano: Generator<void> | null = null;
  private candidati: { nome: string; x: number; y: number; z: number; rot: number; scala: number; piccolo: boolean; h: number; canneto: boolean; tipo: number; sempre: boolean }[] = [];
  /** matrici dei candidati vicini, già composte (16 numeri ciascuna, stesso ordine di candidati) */
  private matCand = new Float32Array(0);
  private stagione = -1;
  pronto = false;
  attivo = true;
  triangoli = 0;

  /** alberi lontani: un rettangolo con la fotografia dell'albero (src/render/impostor.ts) */
  readonly impostori = new Impostori();
  private renderer: THREE.WebGLRenderer | null = null;
  private env: THREE.Texture | null = null;
  private daCuocere = false;

  /** canne, tifa e giunchi: ciuffi di carte dipinte (src/render/canne.ts) */
  readonly canneti = new Canneti();

  /** punti da lasciare senza alberi né canne (approdi e capanne delle chiatte), in metri di scena */
  sgombro: ((x: number, z: number) => boolean) | null = null;
  constructor(private terrain: TerrainRenderer) { this.group.add(this.impostori.mesh, this.canneti.group); }

  /** prepara le fotografie degli alberi (dopo carica); si rifanno da sole a ogni cambio di stagione */
  cuoci(renderer: THREE.WebGLRenderer, env: THREE.Texture | null) {
    this.renderer = renderer; this.env = env;
    const protos = new Map<string, Parte[]>();
    for (const [nome, lods] of this.protos) if (/_(giovane|adulto|vecchio)$/.test(nome)) protos.set(nome, lods[1]);
    this.impostori.cuoci(renderer, protos, env);
    this.daCuocere = false; this.daRifare = true; this.lontaniSporchi = true;
  }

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
        // bordi ritagliati (foglie, canne): sfumati con l'antialiasing invece di pixel che tremolano
        if (mat.alphaTest > 0) mat.alphaToCoverage = true;
        const foglie = r[3] === "foglie";
        if (foglie && !this.fogliame.some((x) => x.mat === mat)) this.preparaFoglie(mat, this.sempreverdi.has(specie));
        illumina(mat); // tronchi: le foglie l'hanno già presa sopra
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
      // Lambert non legge la luce del cielo (scene.environment, gran parte della luce in scena.ts): la si rende con
      // un'emissione pari alla texture attenuata, altrimenti sul telefono gli alberi vengono quasi neri
      l = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, side: m.side, alphaTest: m.alphaTest,
        emissiveMap: m.map, emissive: m.color.clone().multiplyScalar(AMBIENTE_LAMBERT) });
      this.leggeri.set(m, l);
    }
    return l;
  }

  private preparaFoglie(m: Mat, sempre: boolean) {
    if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) { const f = m as THREE.MeshStandardMaterial; f.roughness = 1; f.metalness = 0; f.envMapIntensity = 0.12; } // foglie opache: il cielo riflesso le faceva azzurre
    m.alphaTest = 0.4; m.alphaToCoverage = true; m.transparent = false; m.side = THREE.DoubleSide;
    const vento = this.vento;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uVento = vento; Object.assign(sh.uniforms, RILIEVO_U);
      sh.vertexShader = "uniform float uVento;\nvarying float vRilievo;\n" + GLSL_RILIEVO + "\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vRilievo = luceRilievo(wp.xyz);
        float k = 0.025 * max(position.y, 0.0);
        transformed.x += sin(uVento * 1.7 + wp.x * 0.35 + wp.z * 0.2) * k + sin(uVento * 4.3 + wp.z) * k * 0.3;
        transformed.z += cos(uVento * 1.3 + wp.z * 0.3) * k * 0.6;`);
      // le foglie prendono la luce come una chioma, non come tante lastre: normale quasi verso l'alto, niente retro nero
      // tinta più calda: le chiome del Lazio tirano all'oliva, non al verde azzurro della texture
      sh.fragmentShader = "varying float vRilievo;\n" + sh.fragmentShader.replace("#include <map_fragment>",
        "#include <map_fragment>\n  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.85) * vec3(1.18, 1.0, 0.62) * vRilievo;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vRilievo;")
        .replace("#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\n  normal = normalize(vNormal * 0.45 + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * 0.85);");
    };
    illumina(m);
    this.fogliame.push({ mat: m, base: m.color.clone(), sempre });
  }

  /** crea subito tutte le istanze (vuote), così i materiali si compilano una volta al caricamento e non a metà partita */
  preparaTutte() { for (const nome of this.protos.keys()) this.istanzeDi(nome); }

  /** nuovo stato dal nucleo (intero): si ridisegna al prossimo update */
  imposta(s: StatoBosco) { this.stato = s; this.sporco = true; }

  /** dove finiscono gli alberi disegnati: centro e raggio (m); senza modelli o spenti non finiscono "da nessuna parte" */
  anello(out: THREE.Vector3) { out.set(this.centroLontano.x, this.centroLontano.y, this.attivo && this.lontani.n ? RAGGIO_LONTANO : 0); }

  /** stagione dal giorno dell'anno (0 = 1 gennaio): 0 primavera, 1 estate, 2 autunno, 3 inverno */
  giorno(g: number) {
    const m = Math.floor(((g % 365) + 365) % 365 / 30.42);
    const st = m >= 2 && m <= 4 ? 0 : m >= 5 && m <= 7 ? 1 : m >= 8 && m <= 10 ? 2 : 3;
    if (st === this.stagione) return;
    this.stagione = st; this.daRifare = true; this.daCuocere = true;
    const tinta = [new THREE.Color(1.15, 1.25, 0.95), new THREE.Color(1, 1, 1), new THREE.Color(1.5, 1.05, 0.45), new THREE.Color(0.85, 0.8, 0.6)][st];
    for (const f of this.fogliame) { f.mat.color.copy(f.base).multiply(tinta); if ((f.mat as THREE.MeshLambertMaterial).isMeshLambertMaterial) (f.mat as THREE.MeshLambertMaterial).emissive.copy(f.mat.color).multiplyScalar(AMBIENTE_LAMBERT); f.mat.visible = !(st === 3 && !f.sempre); }
  }

  update(camera: THREE.Camera, target: THREE.Vector3, tSec: number) {
    this.vento.value = tSec; this.canneti.tempo = tSec;
    this.group.visible = this.attivo;
    if (!this.pronto || !this.stato || !this.attivo) return;
    if (this.daCuocere && this.renderer) this.cuoci(this.renderer, this.env);
    const mosso = Math.hypot(target.x - this.centro.x, target.z - this.centro.y) > 40;
    if (this.sporco) this.lontaniSporchi = true;
    // raccolta a pezzi (pochi ms per fotogramma): spostando la vista non si blocca tutto per decine di millisecondi
    // una raccolta cominciata si finisce: ripartendo a ogni spostamento, con la vista veloce non finiva mai e costava sempre
    if (this.sporco || (mosso && !this.lavoroVicino)) {
      this.centro.set(target.x, target.z); this.sporco = false;
      this.lavoroVicino = this.raccogliPassi();
      if (!this.candidati.length) { this.raccogli(); this.lavoroVicino = null; } // la prima volta tutto subito
    }
    if (this.renderer && (this.lontaniSporchi || (!this.lavoroLontano && Math.hypot(target.x - this.centroLontano.x, target.z - this.centroLontano.y) > 150))) {
      this.centroLontano.set(target.x, target.z); this.lontaniSporchi = false;
      this.lavoroLontano = this.lontaniPassi();
    }
    const fine = performance.now() + (telefono ? 3 : 5);
    for (const quale of ["lavoroVicino", "lavoroLontano"] as const) {
      const g = this[quale];
      while (g && performance.now() < fine) if (g.next().done) { this[quale] = null; break; }
    }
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
  /** bosco fuori dalla mappa di gioco (src/core/territorio.ts), per la cella da 10 m (cx, cy) */
  private fuori(cx: number, cy: number, a: number, b: number, cellaGriglia: number) {
    const T = this.terrain.oltre; if (!T) return null;
    const [x, z] = this.terrain.toScene((cx + a) * cellaGriglia, (cy + b) * cellaGriglia);
    return T.albero(x, z, hash(cx * 31 + 7, cy), hash(cy * 17 + 3, cx));
  }

  private raccogli() { for (const _ of this.raccogliPassi()) { /* tutto subito */ } }

  /** come raccogli(), a pezzi: si ferma a ogni fila di celle, così il lavoro si spalma su più fotogrammi */
  private *raccogliPassi(): Generator<void> {
    const s = this.stato!, t = this.terrain, st = t.state;
    const candidati: typeof this.candidati = [];
    const cellaGriglia = (s.cellaM * 100) / st.cellCm; // celle della griglia per cella di bosco
    const infoNome = new Map<string, { tipo: number; sempre: boolean }>();
    const metti = (nome: string, gx: number, gy: number, rot: number, scala: number, piccolo = false) => {
      const [x, z] = t.toScene(gx, gy);
      if (Math.hypot(x - this.centro.x, z - this.centro.y) > RAGGIO || this.sgombro?.(x, z)) return;
      const c = t.cell(gx, gy);
      if (c.w >= 300 && !nome.startsWith("canna") && !nome.startsWith("tifa") && !nome.startsWith("giunco")) return; // niente alberi nell'acqua
      if (st.soil[gy < 0 || gx < 0 || gx >= st.size || gy >= st.size ? -1 : Math.floor(gy) * st.size + Math.floor(gx)] === 4 && c.w < 1000) return; // letto di un ruscello: lì corre l'acqua
      if (!this.istanzeDi(nome)) return;
      let info = infoNome.get(nome);
      if (!info) {
        info = { tipo: TIPI_CANNE.indexOf(nome.replace(/_cespo$/, "") as (typeof TIPI_CANNE)[number]), sempre: this.sempreverdi.has(nome.split("_").slice(0, -1).join("_")) };
        infoNome.set(nome, info);
      }
      candidati.push({ nome, x, y: t.heightAt(x, z) - 0.05, z, rot, scala, piccolo, h: hash(gx * 7.1, gy * 3.3), canneto: info.tipo >= 0, tipo: info.tipo, sempre: info.sempre });
    };
    // celle del bosco dentro il raggio
    const [g0x, g0y] = t.toGrid(this.centro.x - RAGGIO, this.centro.y + RAGGIO);
    const [g1x, g1y] = t.toGrid(this.centro.x + RAGGIO, this.centro.y - RAGGIO);
    const fin = (v: number, n: number) => (t.oltre ? v : Math.min(n, Math.max(0, v))); // col territorio il bosco continua oltre il bordo
    const cx0 = fin(Math.floor(g0x / cellaGriglia), s.nx - 1), cy0 = fin(Math.floor(g0y / cellaGriglia), s.ny - 1);
    const cx1 = fin(Math.floor(g1x / cellaGriglia), s.nx - 1), cy1 = fin(Math.floor(g1y / cellaGriglia), s.ny - 1);
    for (let cy = cy0; cy <= cy1; cy++) { yield; for (let cx = cx0; cx <= cx1; cx++) {
      if (cx < 0 || cy < 0 || cx >= s.nx || cy >= s.ny) {
        for (let q = 0; q < 3; q++) {
          const a = hash(cx * 7 + q, cy * 13), b = hash(cy * 5 + q, cx * 11), f = this.fuori(cx, cy, a, b, cellaGriglia);
          if (!f || q >= f.quanti) break;
          const cespo = this.protos.has(`${f.specie}_cespo`);
          metti(cespo ? `${f.specie}_cespo` : `${f.specie}_${FASI_CLASSE[f.classe]}`, (cx + a) * cellaGriglia, (cy + b) * cellaGriglia, a * 6.283, 0.85 + b * 0.3);
        }
        continue;
      }
      const c = cy * s.nx + cx, si = s.specie[c];
      if (t.oltre && si !== 255) { const [vx, vz] = t.toScene((cx + 0.5) * cellaGriglia, (cy + 0.5) * cellaGriglia); if (t.oltre.strada(vx, vz) < 7) continue; } // la strada resta sgombra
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
    }
    // alberi piantati: nel punto esatto
    for (const a of s.piantati) {
      const id = s.specieIds[a.specie];
      metti(`${id}_${a.fase}`, (a.xCm / st.cellCm), (a.yCm / st.cellCm), hash(a.xCm, a.yCm) * 6.283, 1);
    }
    // vigne e oliveti nel punto esatto. Le viti stanno lungo il filare (asse x della griglia): il giogo di canne di
    // ogni vite tocca quello della vicina, quindi si girano solo di mezzo giro (e senza cambiare grandezza)
    if (s.colture) for (const a of s.colture) {
      const h = hash(a.xCm, a.yCm), vite = a.tipo === "vite";
      metti(`${a.tipo}_${a.fase}`, a.xCm / st.cellCm, a.yCm / st.cellCm, vite ? (h < 0.5 ? 0 : Math.PI) : h * 6.283, vite ? 1 : 0.92 + hash(a.yCm, a.xCm) * 0.16);
    }
    // matrici composte una volta sola: disponi() le copia e basta
    yield;
    const n = candidati.length;
    const mat = new Float32Array(n * 16);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    candidati.forEach((a, i) => {
      q.setFromAxisAngle(up, a.rot); sc.setScalar(a.scala); m4.compose(p.set(a.x, a.y, a.z), q, sc);
      mat.set(m4.elements, i * 16);
    });
    this.candidati = candidati; this.matCand = mat; this.daRifare = true;
  }

  /**
   * anello lontano (da RAGGIO a RAGGIO_LONTANO): una sola fotografia per cella di bosco, della classe più presente
   * tra adulti, vecchi e giovani, un po' più grande; per i canneti un ciuffo largo. Così il bosco non finisce con un
   * cerchio netto quando ci si allontana, e costa 2 triangoli (alberi) o 6 (canne) per cella.
   */

  private *lontaniPassi(): Generator<void> {
    const s = this.stato!, t = this.terrain, st = t.state, imp = this.impostori;
    const cellaGriglia = (s.cellaM * 100) / st.cellCm;
    const [g0x, g0y] = t.toGrid(this.centroLontano.x - RAGGIO_LONTANO, this.centroLontano.y + RAGGIO_LONTANO);
    const [g1x, g1y] = t.toGrid(this.centroLontano.x + RAGGIO_LONTANO, this.centroLontano.y - RAGGIO_LONTANO);
    const fin = (v: number, n: number) => (t.oltre ? v : Math.min(n, Math.max(0, v)));
    const cx0 = fin(Math.floor(g0x / cellaGriglia), s.nx - 1), cy0 = fin(Math.floor(g0y / cellaGriglia), s.ny - 1);
    const cx1 = fin(Math.floor(g1x / cellaGriglia), s.nx - 1), cy1 = fin(Math.floor(g1y / cellaGriglia), s.ny - 1);
    const max = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    const L = { n: 0, mat: new Float32Array(max * 16), riga: new Int16Array(max), x: new Float32Array(max), z: new Float32Array(max) };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const tipi = ["canna_palustre", "tifa", "giunco"];
    for (let cy = cy0; cy <= cy1; cy++) { yield; for (let cx = cx0; cx <= cx1; cx++) {
      if (cx < 0 || cy < 0 || cx >= s.nx || cy >= s.ny) {
        const a = hash(cx * 7, cy * 13), b = hash(cy * 5, cx * 11), gx = (cx + a) * cellaGriglia, gy = (cy + b) * cellaGriglia, [x, z] = t.toScene(gx, gy);
        if (Math.hypot(x - this.centroLontano.x, z - this.centroLontano.y) > RAGGIO_LONTANO || this.sgombro?.(x, z)) continue;
        const f = this.fuori(cx, cy, a, b, cellaGriglia); if (!f) continue;
        const tipo = tipi.indexOf(f.specie), riga = tipo >= 0 ? -1 - tipo : imp.riga(`${f.specie}_${FASI_CLASSE[f.classe]}`);
        if (tipo < 0 && riga < 0) continue;
        q.setFromAxisAngle(up, a * 6.283); sc.setScalar((tipo >= 0 ? 2.2 : f.quanti > 1 ? 1.7 : 1.25) * (0.85 + b * 0.3));
        m4.compose(p.set(x, t.heightAt(x, z) - 0.05, z), q, sc);
        L.mat.set(m4.elements, L.n * 16); L.riga[L.n] = riga; L.x[L.n] = x; L.z[L.n] = z; L.n++;
        continue;
      }
      const c = cy * s.nx + cx, si = s.specie[c];
      if (si === 255) continue;
      const id = s.specieIds[si];
      const a = hash(c, 0), b = hash(c + 91, 1);
      const gx = (cx + a) * cellaGriglia, gy = (cy + b) * cellaGriglia;
      const [x, z] = t.toScene(gx, gy);
      if (Math.hypot(x - this.centroLontano.x, z - this.centroLontano.y) > RAGGIO_LONTANO || this.sgombro?.(x, z)) continue;
      let riga: number, scala: number;
      const tipo = tipi.indexOf(id);
      if (tipo >= 0) {
        if (s.conta[2][c] + s.conta[3][c] === 0) continue;
        riga = -1 - tipo; scala = 2.2;
      } else {
        const classe = s.conta[2][c] ? 2 : s.conta[3][c] ? 3 : s.conta[1][c] ? 1 : -1;
        if (classe < 0) continue;
        riga = imp.riga(`${id}_${FASI_CLASSE[classe]}`); scala = 1.7; // una fotografia per cella: più larga, così da lontano le chiome si toccano e il bosco è pieno
        if (riga < 0) continue;
        if (t.cell(gx, gy).w >= 300) continue; // niente alberi nell'acqua
      }
      q.setFromAxisAngle(up, a * 6.283); sc.setScalar(scala * (0.85 + b * 0.3));
      m4.compose(p.set(x, t.heightAt(x, z) - 0.05, z), q, sc);
      L.mat.set(m4.elements, L.n * 16); L.riga[L.n] = riga; L.x[L.n] = x; L.z[L.n] = z; L.n++;
    } }
    this.lontani = L; this.daRifare = true;
  }

  private disponi(cam: THREE.Vector3) {
    for (const g of this.istanze.values()) for (const l of g) for (const im of l) im.count = 0;
    this.triangoli = 0;
    const imp = this.impostori; imp.inizia();
    const can = this.canneti; can.inizia();
    const m4 = new THREE.Matrix4();
    const fl = Math.hypot(this.centro.x - cam.x, this.centro.y - cam.z) || 1;
    const fx = (this.centro.x - cam.x) / fl, fz = (this.centro.y - cam.z) / fl; // direzione dello sguardo sul piano
    const inverno = this.stagione === 3;
    const M = this.matCand, cand = this.candidati;
    for (let i = 0; i < cand.length; i++) {
      const a = cand[i];
      const dx = a.x - cam.x, dz = a.z - cam.z;
      if (dx * fx + dz * fz < -30) continue; // dietro la telecamera
      const d = Math.hypot(dx, a.y - cam.y, dz) / Math.max(0.5, a.scala);
      // canneti: ciuffi da 6 triangoli, si vedono anche da lontano; diradati con la distanza ma più larghi, così la fascia resta piena
      if (a.tipo >= 0) {
        if (d > CANNETO_MAX) continue;
        const quota = d < 120 ? 1 : d < 250 ? 0.5 : 0.25;
        if (a.h >= quota) continue;
        m4.fromArray(M, i * 16);
        if (quota < 1) { const f = quota === 0.5 ? 1.35 : 1.7; const e = m4.elements; for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[j] *= f; }
        can.aggiungi(TIPI_CANNE[a.tipo], m4); continue;
      }
      const lod = d < SOGLIE[0] ? 0 : d < SOGLIE[1] ? 1 : 2;
      // molto lontano: un albero su due (l'anello lontano completa il resto)
      const lontano = d > SOGLIE[1] * (telefono ? 1.6 : 2.5);
      if (lontano && (a.piccolo || a.h < 0.5)) continue;
      // oltre il dettaglio intermedio: fotografia dell'albero, se la specie e la fase ne hanno una
      const riga = lod === 2 && this.renderer ? imp.riga(a.nome) : -1;
      if (riga >= 0) { m4.fromArray(M, i * 16); if (lontano) { const e = m4.elements; for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[j] *= 1.35; } /* uno su due, ma più largo */ imp.aggiungi(riga, m4); this.triangoli += 2; continue; }
      let g = this.istanze.get(a.nome)!;
      if (g[lod][0] && g[lod][0].count >= g[lod][0].instanceMatrix.count) { this.cresci(a.nome, lod, g[lod][0].count + 1); g = this.istanze.get(a.nome)!; }
      const spoglio = inverno && !a.sempre;
      const parti = this.parti(a.nome, lod);
      for (let k = 0; k < g[lod].length; k++) {
        const im = g[lod][k];
        if (lontano && g[lod].length > 1 && parti[k].foglie === spoglio) continue;
        const arr = im.instanceMatrix.array as Float32Array, o = im.count++ * 16, src = i * 16;
        for (let j = 0; j < 16; j++) arr[o + j] = M[src + j];
      }
    }
    for (const g of this.istanze.values()) for (const l of g) for (const im of l)
      this.triangoli += im.count * (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3;
    for (const g of this.istanze.values()) for (const l of g) for (const im of l) { im.visible = im.count > 0; usati(im.instanceMatrix, im.count); }
    // anello lontano: matrici già pronte, si scartano solo quelle dietro la telecamera
    const L = this.lontani;
    if (this.renderer) for (let i = 0; i < L.n; i++) {
      if ((L.x[i] - cam.x) * fx + (L.z[i] - cam.z) * fz < -30) continue;
      const ex = L.x[i] - this.centro.x, ez = L.z[i] - this.centro.y;
      if (ex * ex + ez * ez <= RAGGIO * RAGGIO) continue; // lì ci sono già gli alberi veri
      m4.fromArray(L.mat, i * 16);
      const r = L.riga[i];
      if (r >= 0) { imp.aggiungi(r, m4); this.triangoli += 2; } else can.aggiungi(TIPI_CANNE[-1 - r], m4);
    }
    imp.finisci(); can.finisci(); this.triangoli += can.triangoli;
  }
}
