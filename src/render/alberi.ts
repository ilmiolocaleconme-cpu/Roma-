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
import { ANELLI, BANDE, Impostori, PASSO, type PartiImpostor } from "./impostor";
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
/** gruppi di bosco: celle da 10 m per lato, alberi per lato nella fotografia, quanto si infittiscono gli alberi radi */
const GRUPPI = [{ liv: 2, celle: 3, lato: 3, radi: 6 }, { liv: 3, celle: 8, lato: 7, radi: 20 }];
/**
 * Il bosco si prepara a riquadri fermi nel mondo, uno alla volta: spostando la vista si calcolano solo quelli nuovi, prima
 * dalla parte verso cui ci si muove; quelli già fatti restano in memoria. lato in celle da 10 m; raggio = fin dove servono
 * adesso; anticipo = quanto oltre si preparano nei momenti liberi; memoria = riquadri tenuti.
 */
const LIVELLI = [
  { liv: 0, lato: 6, raggio: ANELLI[0] + 45, anticipo: 180, memoria: 500 },
  { liv: 1, lato: 16, raggio: ANELLI[1] + 40, anticipo: 800, memoria: 900 },
  { liv: 2, lato: 36, raggio: ANELLI[2] + 60, anticipo: 1300, memoria: 900 },
  { liv: 3, lato: 96, raggio: ANELLI[3] + 100, anticipo: 1800, memoria: 900 },
];
interface Candidato { nome: string; x: number; y: number; z: number; rot: number; scala: number; piccolo: boolean; h: number; tipo: number; sempre: boolean }
/** mat = matrici degli alberi veri (livello 0); dati = piante degli altri livelli, pronte per Impostori */
interface Riquadro { tx: number; ty: number; n: number; mat: Float32Array; dati: Float32Array; y: number; ry: number; cand: Candidato[]; canne: { tipo: number; m: THREE.Matrix4; x: number; z: number }[]; vecchio: boolean; dentro: boolean; uso: number }
interface Livello { liv: number; lato: number; raggio: number; anticipo: number; memoria: number; fatti: Map<string, Riquadro>; vicini: Riquadro[]; coda: { tx: number; ty: number; voto: number }[]; centro: THREE.Vector2; rifai: boolean }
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
  private livelli: Livello[] = LIVELLI.map((l) => ({ ...l, fatti: new Map(), vicini: [], coda: [], centro: new THREE.Vector2(1e9, 1e9), rifai: true }));
  private avviato = false; private daComporre = true; private tComposto = 0; private guarda = new THREE.Vector3(); private composta = new THREE.Vector3(1e9, 0, 0);
  /** fotografie degli alberi vicini, rifatte da disponi() */
  private vicine = new Float32Array(PASSO * 4096); private nVicine = 0;
  private lavoro: { l: Livello; tx: number; ty: number; g: Generator<void, Riquadro> } | null = null;
  private giro = 0;
  private prima = new THREE.Vector2(1e9, 1e9); private tPrima = 0; private corsa = new THREE.Vector2(); // velocità della vista (m/s)
  private oltreDi: unknown = null;
  /** alberi piantati e colture per riquadro del livello 0 */
  private punti = new Map<string, (() => Candidato | null)[]>();
  private ultimo = -1e9;
  private ultimaCam = new THREE.Vector3(1e9, 0, 0);
  private ultimaDir = new THREE.Vector2();
  private daRifare = true;
  /** manca ancora qualcosa di visibile (per i controlli automatici) */
  get occupato() { return this.mancanti > 0; }
  get mancanti() { return this.livelli.reduce((n, l) => n + l.coda.filter((q) => q.voto < 10).length, 0) + (this.lavoro ? 1 : 0); }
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
  constructor(private terrain: TerrainRenderer) { this.group.add(this.impostori.mesh, this.canneti.group); this.group.updateMatrixWorld = () => {}; /* tutto fermo nell'origine: si spostano solo le istanze */ }

  /** prepara le fotografie degli alberi (dopo carica); si rifanno da sole a ogni cambio di stagione */
  cuoci(renderer: THREE.WebGLRenderer, env: THREE.Texture | null) {
    this.renderer = renderer; this.env = env;
    const protos = new Map<string, PartiImpostor[]>();
    for (const [nome, lods] of this.protos) if (/_(giovane|adulto|vecchio)$/.test(nome)) protos.set(nome, lods[1]);
    // gruppi di bosco: stessi modelli, più semplici, tanti in una fotografia sola. Tronchi solo d'inverno: da lontano il bosco è chiome
    for (const S of GRUPPI) for (const [tipo, specie] of [["quercia", ["quercia_adulto", "quercia_vecchio", "olmo_adulto"]], ["leccio", ["leccio_adulto", "leccio_vecchio", "quercia_adulto"]]] as const) {
      const presenti = specie.filter((n) => this.protos.has(n)); if (!presenti.length) continue;
      const posti = new Map<string, THREE.Matrix4[]>(), passo = (S.celle * 10) / S.lato;
      for (let j = 0; j < S.lato; j++) for (let i = 0; i < S.lato; i++) {
        const a = hash(i * 7 + S.lato, j * 13 + 5), b = hash(j * 5 + 1, i * 11 + S.lato), c = hash(i + 40, j + 90);
        const nome = presenti[c < 0.62 ? 0 : c < 0.8 ? presenti.length > 1 ? 1 : 0 : presenti.length - 1], s = 1.45 + 0.5 * b;
        if (!posti.has(nome)) posti.set(nome, []);
        posti.get(nome)!.push(new THREE.Matrix4().compose(new THREE.Vector3((i + 0.15 + 0.7 * a - S.lato / 2) * passo, 0, (j + 0.15 + 0.7 * b - S.lato / 2) * passo),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c * 6.283), new THREE.Vector3(s, s, s)));
      }
      protos.set(`gruppo${S.liv}_${tipo}`, [...posti].flatMap(([n, p]) => this.protos.get(n)![S.liv === 2 ? 1 : 2].map((x) => ({ geo: x.geo, mat: x.mat, posti: p, come: presenti[0], invisibile: !x.foglie && this.stagione !== 3 }))));
    }
    this.impostori.cuoci(renderer, protos, env);
    this.daCuocere = false; this.daRifare = true;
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
    this.pronto = true;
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
        vRilievo = luceRilievo(wp.xyz) * uOmbraQui;
        float k = 0.025 * uRaffica * max(position.y, 0.0);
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

  /** nuovo stato dal nucleo (intero): i riquadri restano a vedersi finché non sono rifatti */
  imposta(s: StatoBosco) {
    this.stato = s; const nuovo = this.oltreDi !== this.terrain.oltre; this.oltreDi = this.terrain.oltre; // cambiato il territorio: si rifà anche fuori
    for (const l of this.livelli) { l.rifai = true; for (const r of l.fatti.values()) if (nuovo || r.dentro || l.liv < 2) r.vecchio = true; }
    this.lavoro = null; this.segnaPunti();
  }

  /** dove finiscono gli alberi disegnati: centro e raggio (m); senza modelli o spenti non finiscono "da nessuna parte" */
  anello(out: THREE.Vector3) { const c = this.impostori.centro; out.set(c.x, c.y, !this.attivo || !this.livelli[1].fatti.size ? 0 : ANELLI[2]); }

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
    const cx = camera.position.x - target.x, cz = camera.position.z - target.z, verso = Math.min(0.5, (ANELLI[1] / 2) / (Math.hypot(cx, cz) || 1));
    this.impostori.vista(camera.position.distanceTo(target)); this.impostori.mira.set(target.x, target.z);
    this.impostori.centro.set(target.x + cx * verso, target.z + cz * verso);
    if (!this.pronto || !this.stato || !this.attivo) return;
    if (this.daCuocere && this.renderer) this.cuoci(this.renderer, this.env);
    this.prepara(tSec, this.mancanti ? (telefono ? 4 : 8) : (telefono ? 1.5 : 4));
    // i livelli di dettaglio si rifanno solo se la telecamera si è spostata o girata, al massimo 4 volte al secondo
    const cam = camera.position;
    const girata = Math.abs(target.x - cam.x - this.ultimaDir.x) + Math.abs(target.z - cam.z - this.ultimaDir.y);
    if (this.daRifare || cam.distanceTo(this.ultimaCam) >= 3 || girata >= 4) {
      if (tSec - this.ultimo < 0.25) this.daRifare = true;
      else {
        this.daRifare = false; this.ultimo = tSec;
        this.ultimaCam.copy(cam); this.ultimaDir.set(target.x - cam.x, target.z - cam.z);
        this.disponi(cam); this.daComporre = true;
      }
    }
    this.componi(camera as THREE.PerspectiveCamera, target, tSec);
  }

  /** la carta copre tutto e il mondo vicino non si disegna: si prepara il bosco dove si scenderà, con più tempo a disposizione */
  anticipa(target: { x: number; z: number }, tSec: number) {
    if (!this.pronto || !this.stato || !this.attivo) return;
    this.impostori.mira.set(target.x, target.z); this.impostori.centro.set(target.x, target.z); this.prepara(tSec, telefono ? 5 : 10);
  }

  /** porta avanti i riquadri per al massimo ms millisecondi: prima quelli che si vedono e mancano */
  private prepara(tSec: number, ms: number) {
    const c = this.impostori.centro, dt = tSec - this.tPrima;
    if (dt > 0.02) {
      const passo = Math.hypot(c.x - this.prima.x, c.y - this.prima.y);
      if (passo > 3000 || dt > 1) this.corsa.set(0, 0); else { const k = Math.min(1, dt * 6); this.corsa.x += ((c.x - this.prima.x) / dt - this.corsa.x) * k; this.corsa.y += ((c.y - this.prima.y) / dt - this.corsa.y) * k; }
      this.prima.copy(c); this.tPrima = tSec;
    }
    this.giro++;
    for (const l of this.livelli) {
      if (l.liv && !this.renderer) continue;
      const q = l.liv ? c : this.impostori.mira;
      if (l.rifai || q.distanceTo(l.centro) > l.lato * 10 * 0.2) this.ordina(l, q);
    }
    const fine = performance.now() + (this.avviato ? ms : 60); this.avviato = true; // solo la primissima volta di più
    do {
      if (!this.lavoro) {
        let m: Livello | null = null;
        for (const l of this.livelli) if (l.coda.length && (!m || l.coda[l.coda.length - 1].voto < m.coda[m.coda.length - 1].voto)) m = l;
        if (!m) break;
        const { tx, ty } = m.coda.pop()!; this.lavoro = { l: m, tx, ty, g: m.liv === 0 ? this.fitto(m, tx, ty) : m.liv === 1 ? this.medio(m, tx, ty) : this.gruppi(m, tx, ty) };
      }
      const e = this.lavoro.g.next(); if (!e.done) continue;
      const { l, tx, ty } = this.lavoro, k = tx + "," + ty, r = e.value, v = l.fatti.get(k); this.lavoro = null;
      r.uso = this.giro; l.fatti.set(k, r);
      if (this.distanza(l, tx, ty, l.centro) < l.raggio) { const i = v ? l.vicini.indexOf(v) : -1; if (i >= 0) l.vicini[i] = r; else l.vicini.push(r); this.mostra(l, r); }
    } while (performance.now() < fine);
  }

  /** distanza fra un punto e il bordo di un riquadro (m) */
  private distanza(l: Livello, tx: number, ty: number, p: THREE.Vector2) {
    const L = l.lato * 10, h = (this.terrain.state.size * this.terrain.state.cellCm) / 200, dx = Math.abs((tx + 0.5) * L - h - p.x) - L / 2, dz = Math.abs(h - (ty + 0.5) * L - p.y) - L / 2;
    return Math.hypot(Math.max(0, dx), Math.max(0, dz));
  }

  private mostra(l: Livello, r: Riquadro) { if (l.liv) this.daComporre = true; if (!l.liv || r.canne.length) this.daRifare = true; }

  /**
   * manda alla scheda grafica solo i riquadri inquadrati, dal più vicino al più lontano. L'inquadratura è un po' più larga
   * di quella vera, così girando la vista fra un aggiornamento e l'altro (al massimo 12 al secondo) non si vedono buchi.
   */
  private componi(camera: THREE.PerspectiveCamera, target: THREE.Vector3, tSec: number) {
    if (!this.renderer) return;
    const cam = camera.position, g = this.guardaOra.subVectors(target, cam).normalize();
    if (!this.daComporre && g.dot(this.guarda) > 0.9993 && cam.distanceTo(this.composta) < Math.max(2, cam.distanceTo(target) * 0.015)) return;
    if (tSec - this.tComposto < 0.08) { this.daComporre = true; return; }
    this.daComporre = false; this.tComposto = tSec; this.guarda.copy(g); this.composta.copy(cam);
    const L = this.larga, rad = Math.PI / 180, v = Math.tan((camera.fov / 2) * rad); camera.updateMatrixWorld();
    const mv = Math.tan(Math.min(80 * rad, Math.atan(v) + 6 * rad)), mo = Math.tan(Math.min(80 * rad, Math.atan(v * camera.aspect) + 7 * rad));
    L.projectionMatrix.makePerspective(-mo, mo, mv, -mv, 1, 12000); this.tronco.setFromProjectionMatrix(this.pv.multiplyMatrices(L.projectionMatrix, camera.matrixWorldInverse));
    const imp = this.impostori, h = (this.terrain.state.size * this.terrain.state.cellCm) / 200, S = this.sfera, lista: { d: number; dati: Float32Array }[] = [];
    for (const l of this.livelli) if (l.liv) for (const r of l.vicini) {
      if (!r.n) continue;
      const M = (l.lato * 10) / 2, x = (r.tx * 2 + 1) * M - h, z = h - (r.ty * 2 + 1) * M, q = l.liv === 1 ? imp.mira : imp.centro;
      // tutto dentro la zona del livello prima, o tutto oltre la sua: non si vede niente
      if (Math.hypot(Math.max(0, Math.abs(x - imp.centro.x) - M), Math.max(0, Math.abs(z - imp.centro.y) - M)) > imp.anelli[l.liv]) continue;
      if (Math.hypot(Math.abs(x - q.x) + M, Math.abs(z - q.y) + M) < imp.anelli[l.liv - 1] - BANDE[l.liv - 1] * 1.3) continue;
      S.center.set(x, r.y, z); S.radius = Math.hypot(M * 1.42, r.ry) + 25;
      if (this.tronco.intersectsSphere(S)) lista.push({ d: Math.hypot(x - cam.x, r.y - cam.y, z - cam.z), dati: r.dati });
    }
    lista.sort((a, b) => a.d - b.d);
    imp.inizia(); imp.aggiungi(this.vicine, this.nVicine); for (const r of lista) imp.aggiungi(r.dati); imp.finisci();
  }
  private guardaOra = new THREE.Vector3(); private larga = new THREE.PerspectiveCamera(); private tronco = new THREE.Frustum(); private pv = new THREE.Matrix4(); private sfera = new THREE.Sphere();

  /** decide quali riquadri si vedono, quali mancano e in che ordine farli (l'ultimo della coda è il primo) */
  private ordina(l: Livello, q: THREE.Vector2) {
    l.centro.copy(q); l.rifai = false; l.coda = []; const vicini: Riquadro[] = [];
    // dove sarà la vista fra poco
    const v = this.corsa, k = Math.min(0.8, (l.raggio * 0.6) / (v.length() || 1)), poi = new THREE.Vector2(q.x + v.x * k, q.y + v.y * k);
    const L = l.lato * 10, h = (this.terrain.state.size * this.terrain.state.cellCm) / 200, R = l.raggio + l.anticipo;
    for (let ty = Math.floor((h - q.y - R) / L); ty <= Math.floor((h - q.y + R) / L); ty++) for (let tx = Math.floor((q.x + h - R) / L); tx <= Math.floor((q.x + h + R) / L); tx++) {
      const d = this.distanza(l, tx, ty, q), dp = this.distanza(l, tx, ty, poi); if (Math.min(d, dp) > R) continue;
      const r = l.fatti.get(tx + "," + ty), qui = d < l.raggio;
      if (r) { r.uso = this.giro; if (qui) vicini.push(r); }
      if (r && !r.vecchio) continue;
      if (this.lavoro && this.lavoro.l === l && this.lavoro.tx === tx && this.lavoro.ty === ty) continue;
      // voto basso = prima: si vede e manca (0-1), sta per vedersi (2-3), da rifare (10), anticipo (20)
      l.coda.push({ tx, ty, voto: (r ? 10 : qui ? 0 : dp < l.raggio ? 2 : 20) + Math.min(d, dp) / R });
    }
    l.coda.sort((a, b) => b.voto - a.voto);
    l.vicini = vicini; this.daComporre = true; if (l.liv < 2) this.daRifare = true;
    if (l.fatti.size > l.memoria) for (const [k2] of [...l.fatti].filter(([, r]) => r.uso < this.giro).sort((a, b) => a[1].uso - b[1].uso).slice(0, l.fatti.size - l.memoria)) l.fatti.delete(k2);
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

  /** bosco fuori dalla mappa di gioco (src/core/territorio.ts), per la cella da 10 m (cx, cy) */
  private fuori(cx: number, cy: number, a: number, b: number, cellaGriglia: number) {
    const T = this.terrain.oltre; if (!T) return null;
    const [x, z] = this.terrain.toScene((cx + a) * cellaGriglia, (cy + b) * cellaGriglia);
    return T.albero(x, z, hash(cx * 31 + 7, cy), hash(cy * 17 + 3, cx));
  }

  private infoNome = new Map<string, { tipo: number; sempre: boolean }>();
  private candidato(nome: string, gx: number, gy: number, rot: number, scala: number, piccolo = false): Candidato | null {
    const t = this.terrain, st = t.state, [x, z] = t.toScene(gx, gy);
    if (this.sgombro?.(x, z)) return null;
    let info = this.infoNome.get(nome);
    if (!info) {
      info = { tipo: TIPI_CANNE.indexOf(nome.replace(/_cespo$/, "") as (typeof TIPI_CANNE)[number]), sempre: this.sempreverdi.has(nome.split("_").slice(0, -1).join("_")) };
      this.infoNome.set(nome, info);
    }
    const c = t.cell(gx, gy);
    if (c.w >= 300 && !nome.startsWith("canna") && !nome.startsWith("tifa") && !nome.startsWith("giunco")) return null; // niente alberi nell'acqua
    if (st.soil[gy < 0 || gx < 0 || gx >= st.size || gy >= st.size ? -1 : Math.floor(gy) * st.size + Math.floor(gx)] === 4 && c.w < 1000) return null; // letto di un ruscello: lì corre l'acqua
    if (!this.istanzeDi(nome)) return null;
    return { nome, x, y: t.heightAt(x, z) - 0.05, z, rot, scala, piccolo, h: hash(gx * 7.1, gy * 3.3), tipo: info.tipo, sempre: info.sempre };
  }

  /** alberi piantati, vigne e oliveti: nel punto esatto, già divisi per riquadro */
  private segnaPunti() {
    const s = this.stato!, st = this.terrain.state, P = this.punti; P.clear();
    const lato = this.livelli[0].lato * s.cellaM * 100;
    const metti = (nome: string, xCm: number, yCm: number, rot: number, scala: number) => {
      const k = Math.floor(xCm / lato) + "," + Math.floor(yCm / lato); if (!P.has(k)) P.set(k, []);
      P.get(k)!.push(() => this.candidato(nome, xCm / st.cellCm, yCm / st.cellCm, rot, scala));
    };
    for (const a of s.piantati) metti(`${s.specieIds[a.specie]}_${a.fase}`, a.xCm, a.yCm, hash(a.xCm, a.yCm) * 6.283, 1);
    // le viti stanno lungo il filare (asse x della griglia): il giogo di canne di ogni vite tocca quello della vicina,
    // quindi si girano solo di mezzo giro (e senza cambiare grandezza)
    if (s.colture) for (const a of s.colture) {
      const h = hash(a.xCm, a.yCm), vite = a.tipo === "vite";
      metti(`${a.tipo}_${a.fase}`, a.xCm, a.yCm, vite ? (h < 0.5 ? 0 : Math.PI) : h * 6.283, vite ? 1 : 0.92 + hash(a.yCm, a.xCm) * 0.16);
    }
  }

  /** riquadro vuoto con posto per max piante e la funzione che ce le mette */
  private vuoto(l: Livello, tx: number, ty: number, max: number) {
    const s = this.stato!, a = tx * l.lato, b = ty * l.lato, t = this.terrain;
    const r: Riquadro = { tx, ty, n: 0, mat: new Float32Array(0), dati: new Float32Array(max * PASSO), y: 0, ry: 0, cand: [], canne: [], vecchio: false, dentro: a + l.lato > 0 && b + l.lato > 0 && a < s.nx && b < s.ny, uso: 0 };
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0); let y0 = 1e9, y1 = -1e9;
    const metti = (riga: number, x: number, z: number, rot: number, scala: number) => {
      if (riga < 0) return;
      const y = t.heightAt(x, z) - 0.05, o = r.n++ * PASSO; y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      r.dati[o] = x; r.dati[o + 1] = y; r.dati[o + 2] = z; r.dati[o + 3] = scala; r.dati[o + 4] = rot; r.dati[o + 5] = riga; r.dati[o + 6] = l.liv;
    };
    const canna = (tipo: number, x: number, z: number, rot: number, scala: number) => { r.canne.push({ tipo, x, z, m: new THREE.Matrix4().compose(p.set(x, t.heightAt(x, z) - 0.05, z), q.setFromAxisAngle(up, rot), sc.setScalar(scala)) }); };
    const fine = () => { r.dati = r.dati.slice(0, r.n * PASSO); if (r.n) { r.y = (y0 + y1) / 2; r.ry = (y1 - y0) / 2; } return r; };
    return { r, metti, canna, fine };
  }

  /** livello 0: tutti gli alberi, le piantine, i ceppi e le canne del riquadro */
  private *fitto(l: Livello, tx: number, ty: number): Generator<void, Riquadro> {
    const s = this.stato!, t = this.terrain, { r } = this.vuoto(l, tx, ty, 0), cellaGriglia = (s.cellaM * 100) / t.state.cellCm;
    const metti = (nome: string, gx: number, gy: number, rot: number, scala: number, piccolo = false) => { const c = this.candidato(nome, gx, gy, rot, scala, piccolo); if (c) r.cand.push(c); };
    for (let cy = ty * l.lato; cy < (ty + 1) * l.lato; cy++) { yield; for (let cx = tx * l.lato; cx < (tx + 1) * l.lato; cx++) {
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
      if (!id) continue;
      let k = 0;
      const punto = () => { const a = hash(c, k * 2), b = hash(c + 91, k * 2 + 1); k++; return [(cx + a) * cellaGriglia, (cy + b) * cellaGriglia, a, b] as const; };
      const canneto = this.protos.has(`${id}_cespo`);
      for (let classe = 0; classe < 4; classe++) {
        const n = Math.min(s.conta[classe][c], DISEGNA_MAX[classe]);
        if (canneto && classe < 2) continue; // il canneto si disegna dai cespi maturi
        const nome = canneto ? `${id}_cespo` : `${id}_${FASI_CLASSE[classe]}`;
        for (let i = 0; i < n; i++) { const [gx, gy, a, b] = punto(); metti(nome, gx, gy, a * 6.283, 0.85 + b * 0.3, classe < 2 && !canneto); }
      }
      if (s.ceppi[c] && !canneto) for (let i = 0; i < Math.min(3, s.ceppi[c]); i++) { const [gx, gy, a] = punto(); metti(`${id}_ceppo`, gx, gy, a * 6.283, 1, true); }
    } }
    for (const f of this.punti.get(tx + "," + ty) ?? []) { const c = f(); if (c) r.cand.push(c); }
    // matrici composte una volta sola: disponi() le copia e basta
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    r.mat = new Float32Array(r.cand.length * 16);
    r.cand.forEach((a, i) => { m4.compose(p.set(a.x, a.y, a.z), q.setFromAxisAngle(up, a.rot), sc.setScalar(a.scala)); r.mat.set(m4.elements, i * 16); });
    return r;
  }

  /**
   * livello 1: una sola fotografia per cella di bosco, della classe più presente tra adulti, vecchi e giovani, un po' più
   * grande perché da lontano le chiome si tocchino; per i canneti un ciuffo largo.
   */
  private *medio(l: Livello, tx: number, ty: number): Generator<void, Riquadro> {
    const s = this.stato!, t = this.terrain, imp = this.impostori, cellaGriglia = (s.cellaM * 100) / t.state.cellCm;
    const { r, metti, canna, fine } = this.vuoto(l, tx, ty, l.lato * l.lato);
    for (let cy = ty * l.lato; cy < (ty + 1) * l.lato; cy++) { yield; for (let cx = tx * l.lato; cx < (tx + 1) * l.lato; cx++) {
      if (cx < 0 || cy < 0 || cx >= s.nx || cy >= s.ny) {
        const a = hash(cx * 7, cy * 13), b = hash(cy * 5, cx * 11), f = this.fuori(cx, cy, a, b, cellaGriglia); if (!f) continue;
        const [x, z] = t.toScene((cx + a) * cellaGriglia, (cy + b) * cellaGriglia); if (this.sgombro?.(x, z)) continue;
        const tipo = (TIPI_CANNE as readonly string[]).indexOf(f.specie);
        if (tipo >= 0) canna(tipo, x, z, a * 6.283, 2.2 * (0.85 + b * 0.3));
        else metti(imp.riga(`${f.specie}_${FASI_CLASSE[f.classe]}`), x, z, a * 6.283, (f.quanti > 1 ? 1.7 : 1.25) * (0.85 + b * 0.3));
        continue;
      }
      const c = cy * s.nx + cx, si = s.specie[c]; if (si === 255) continue;
      const id = s.specieIds[si], a = hash(c, 0), b = hash(c + 91, 1), gx = (cx + a) * cellaGriglia, gy = (cy + b) * cellaGriglia, [x, z] = t.toScene(gx, gy);
      if (this.sgombro?.(x, z)) continue;
      const tipo = (TIPI_CANNE as readonly string[]).indexOf(id);
      if (tipo >= 0) { if (s.conta[2][c] + s.conta[3][c]) canna(tipo, x, z, a * 6.283, 2.2 * (0.85 + b * 0.3)); continue; }
      const classe = s.conta[2][c] ? 2 : s.conta[3][c] ? 3 : s.conta[1][c] ? 1 : -1;
      if (classe < 0 || t.cell(gx, gy).w >= 300) continue; // niente alberi nell'acqua
      metti(imp.riga(`${id}_${FASI_CLASSE[classe]}`), x, z, a * 6.283, 1.7 * (0.85 + b * 0.3));
    } }
    void r; return fine();
  }

  /** livelli 2 e 3: un gruppo per quadrato di celle dove il bosco prevale, un albero solo dove è rado */
  private *gruppi(l: Livello, tx: number, ty: number): Generator<void, Riquadro> {
    const S = GRUPPI[l.liv - 2], s = this.stato!, t = this.terrain, T = t.oltre, imp = this.impostori, K = S.celle, N = l.lato / K, cg = (s.cellaM * 100) / t.state.cellCm;
    const { metti, fine } = this.vuoto(l, tx, ty, N * N), area = T?.area;
    const gruppo = { quercia: imp.riga(`gruppo${S.liv}_quercia`), leccio: imp.riga(`gruppo${S.liv}_leccio`) }, terra = { bosco: 0, coltivo: 0, umido: 0 };
    for (let by = ty * N; by < (ty + 1) * N; by++) { yield; for (let bx = tx * N; bx < (tx + 1) * N; bx++) {
      const a = hash(bx * 7 + S.liv, by * 13), b = hash(by * 5, bx * 11 + S.liv);
      const [x, z] = t.toScene((bx + 0.35 + 0.3 * a) * K * cg, (by + 0.35 + 0.3 * b) * K * cg);
      const cx = bx * K, cy = by * K;
      if (cx + K > 0 && cy + K > 0 && cx < s.nx && cy < s.ny) { // dentro la mappa di gioco: gli alberi veri del bosco simulato, tagli compresi
        let tot = 0, lecci = 0, uno = -1;
        for (let j = Math.max(0, cy); j < Math.min(s.ny, cy + K); j++) for (let i = Math.max(0, cx); i < Math.min(s.nx, cx + K); i++) {
          const c = j * s.nx + i, si = s.specie[c]; if (si === 255 || s.conta[1][c] + s.conta[2][c] + s.conta[3][c] === 0) continue;
          const id = s.specieIds[si]; if ((TIPI_CANNE as readonly string[]).includes(id)) continue;
          tot++; if (id === "leccio") lecci++; if (uno < 0 || hash(c, 3) < 0.4) uno = c;
        }
        if (tot >= K * K * 0.5) metti(lecci * 2 > tot ? gruppo.leccio : gruppo.quercia, x, z, a * 6.283, 0.95 + 0.2 * b);
        else if (uno >= 0) { const [ux, uz] = t.toScene(((uno % s.nx) + a) * cg, (Math.floor(uno / s.nx) + b) * cg); metti(imp.riga(`${s.specieIds[s.specie[uno]]}_adulto`), ux, uz, a * 6.283, 1.5); }
        continue;
      }
      if (!T || !area || x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1) continue;
      T.terra(x, z, terra);
      if (terra.bosco > 0.5 && terra.coltivo <= 0.3) {
        const f = T.albero(x, z, 0.5, b), w = T.acqua(x, z);
        if (f && f.quanti > 1 && (!w || w.d > K * 5) && T.strada(x, z) > K * 3) { metti(f.specie === "leccio" ? gruppo.leccio : gruppo.quercia, x, z, a * 6.283, 0.95 + 0.2 * b); continue; }
      }
      const f = T.albero(x, z, hash(bx + 17, by * 3) / S.radi, b); // rado: più probabile che nella cella piccola, perché qui le celle sono meno
      if (f) metti(imp.riga(`${f.specie}_${FASI_CLASSE[f.classe]}`), x, z, a * 6.283, 1.25 + 0.3 * b);
    } }
    return fine();
  }

  private disponi(cam: THREE.Vector3) {
    for (const g of this.istanze.values()) for (const l of g) for (const im of l) im.count = 0;
    this.triangoli = 0;
    const imp = this.impostori; this.nVicine = 0;
    const can = this.canneti; can.inizia();
    const m4 = new THREE.Matrix4();
    const mira = imp.mira, fl = Math.hypot(mira.x - cam.x, mira.y - cam.z) || 1;
    const fx = (mira.x - cam.x) / fl, fz = (mira.y - cam.z) / fl; // direzione dello sguardo sul piano
    const inverno = this.stagione === 3;
    for (const R of this.livelli[0].vicini) {
    const M = R.mat, cand = R.cand;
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
      if (riga >= 0) {
        if ((this.nVicine + 1) * PASSO > this.vicine.length) { const v = new Float32Array(this.vicine.length * 2); v.set(this.vicine); this.vicine = v; }
        const V = this.vicine, o = this.nVicine++ * PASSO;
        V[o] = a.x; V[o + 1] = a.y; V[o + 2] = a.z; V[o + 3] = a.scala * (lontano ? 1.35 : 1); /* uno su due, ma più largo */ V[o + 4] = a.rot; V[o + 5] = riga; V[o + 6] = 0;
        continue;
      }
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
    }
    for (const g of this.istanze.values()) for (const l of g) for (const im of l)
      this.triangoli += im.count * (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3;
    for (const g of this.istanze.values()) for (const l of g) for (const im of l) { im.visible = im.count > 0; usati(im.instanceMatrix, im.count); }
    // canneti oltre gli alberi veri; il resto dei livelli lontani sta fermo sulla scheda grafica (Posti)
    for (const R of this.livelli[1].vicini) for (const c of R.canne) {
      if ((c.x - cam.x) * fx + (c.z - cam.z) * fz < -30 || Math.hypot(c.x - mira.x, c.z - mira.y) <= ANELLI[0]) continue;
      can.aggiungi(TIPI_CANNE[c.tipo], c.m);
    }
    this.triangoli += imp.n * 2;
    can.finisci(); this.triangoli += can.triangoli;
  }
}
