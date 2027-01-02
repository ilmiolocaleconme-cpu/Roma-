// Abitanti del villaggio: solo disegno. Chi sono, dove vanno e cosa fanno lo decide il nucleo nel Worker,
// che manda il messaggio "abitanti" 5 volte al secondo; qui le posizioni vengono interpolate fotogramma per fotogramma.
//
// Budget del telefono (gioco già a 23-32 fps col bosco): al massimo MAX_ANIMATI figure con scheletro e animazione,
// le più vicine alla telecamera entro DIST_ANIMATI; tutte le altre sono sagome ferme istanziate (LOD2, ~170 triangoli,
// una chiamata di disegno per modello). Il tocco e i comandi stanno in main.ts e nel nucleo, non qui.
import { usati } from "./istanze";
import { GESTO_CHIATTA, PosaChiatta } from "./pose_chiatta";
import * as THREE from "three";
import { illumina } from "./fuochi_shader";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { telefono } from "./scena";
import { soloInScheda } from "./immagini";
import { AMBIENTE_LAMBERT } from "./alberi";
import { OmbreTerra } from "./ombre_terra";
import { brocca } from "./brocca";

/** messaggio del Worker (formato concordato col nucleo) */
export type MsgAbitanti = {
  t: "abitanti"; n: number;
  id: Uint32Array;
  /** x, z in metri di scena, a coppie */
  xz: Float32Array; /** quota sulla scala di casa, NaN = sul terreno */ y?: Float32Array;
  /** 0 fermo, 1 cammina, 2 lavora (campi, scavi, bosco), 3 corre, 4 cammina con un carico (fascio di legna),
   *  5 colpito (una volta), 6 caduto (resta a terra) */
  stato: Uint8Array;
  /** 0 uomo, 1 donna, 2 anziano, 3 bambino */
  tipo: Uint8Array;
  /** verso in radianti attorno all'asse verticale: dir = atan2(vx, vz), 0 = verso +z; NaN quando è fermo (resta il verso di prima) */
  dir: Float32Array;
  /** facoltativo: 0 nessuno, 1 campo, 2 bosco, 3 pascolo, 4 soldato. Sceglie la figura degli uomini adulti
   *  (boscaiolo, pastore, guerriero della leva) e il lavoro di chi non manda `lavoro` */
  mestiere?: Uint8Array;
  /** facoltativo, solo con stato 2: 0 zappa/scavo, 1 semina, 2 mietitura, 3 taglio dell'albero, 4..7 fune e bastone sulla chiatta, 8 seduto al fuoco (pose_chiatta.ts) */
  lavoro?: Uint8Array;
};

const CLIP = ["fermo", "passo", "lavoro", "corsa", "porta", "colpito", "caduta"] as const;
const LAVORI = ["lavoro", "semina", "mietitura", "taglio"] as const;
type NomeClip = (typeof CLIP)[number] | (typeof LAVORI)[number] | "affondo" | "difesa";
const UNA_VOLTA = new Set<string>(["colpito", "caduta"]);
/** se un modello non ha la clip chiesta (ogni ruolo porta solo le sue), quella che la sostituisce */
const RIPIEGO: Record<string, string> = { corsa: "passo", porta: "passo", semina: "lavoro", mietitura: "lavoro", taglio: "lavoro", lavoro: "fermo", colpito: "fermo", caduta: "fermo" };
const MAX_ANIMATI = telefono ? 24 : 40;
const DIST_ANIMATI = 60; // m
const DIST_LOD0 = 25; // m: oltre, la figura animata usa il LOD1 (~720 triangoli)
const PERIODO = 0.2; // s tra due messaggi del nucleo (5 Hz)
const FRONTE = -Math.PI / 2; // nei modelli glTF il davanti è +x
const SCELTA_OGNI = 0.25; // s: ogni quanto si ricalcola chi è animato

/** figura per tipo e mestiere. Anziani e bambini: il nucleo non manda il sesso, si alterna con l'id [scelta di disegno]. */
function modelloPer(tipo: number, id: number, mestiere = 0): { nome: string; scala: number; attrezzo: boolean } {
  const m = figuraPer(tipo, id, mestiere); m.scala = (tipo === 3 ? 0.80 : 0.955) + ((id * 0.754877) % 1) * (tipo === 3 ? 0.30 : 0.085); return m; // nessuno alto uguale; i bambini hanno età diverse
}
function figuraPer(tipo: number, id: number, mestiere: number): { nome: string; scala: number; attrezzo: boolean } {
  switch (tipo) {
    case 1: return { nome: "donna", scala: 1, attrezzo: true };
    case 2: return { nome: id % 2 ? "anziana" : "anziano", scala: 1, attrezzo: true };
    case 3: return { nome: id % 2 ? "bambina" : "bambino", scala: 1, attrezzo: false };
    default: return { nome: ["contadino", "contadino", "boscaiolo", "pastore", "guerriero_leva"][mestiere] ?? "contadino", scala: 1, attrezzo: true };
  }
}
/** finché il modello giusto non è scaricato si usa uno già pronto dello stesso genere */
const PRIMA = ["contadino", "donna"];

type Meta = { id: string; clip: Record<string, { durata_s: number; velocita_ms?: number; ciclo?: boolean }>;
  /** colore cotto (sRGB) di veste e mantello, per ritingere rispettando il chiaroscuro */
  tinta_base?: { a: number[]; b: number[] | null } };
type Tinte = { tintaA: { value: THREE.Color }; tintaB: { value: THREE.Color } };

// ---------- tinture ----------
// Vesti dell'età regia: lana non tinta (écru, grigio, bruno) e tinture vegetali spente: robbia (rosso), guado (blu),
// reseda (giallo), guado+reseda (verde), mallo di noce (bruno) [Probabile: tinture note in Italia nella prima età del ferro;
// i pesi, cioè quanto è comune ogni colore, sono Ipotesi]. Colori vivi e porpora restano ai ceti alti delle ere dopo.
const TINTE_VESTE: [number, number, number, number][] = [
  [0.78, 0.72, 0.6, 3], [0.6, 0.58, 0.54, 2], [0.45, 0.36, 0.27, 2], [0.36, 0.27, 0.19, 1.5],
  [0.62, 0.32, 0.24, 1.5], [0.38, 0.45, 0.55, 1], [0.72, 0.63, 0.36, 1], [0.45, 0.5, 0.34, 0.8]];
const TINTE_MANTELLO: [number, number, number, number][] = [
  [0.42, 0.34, 0.26, 3], [0.55, 0.52, 0.47, 2], [0.3, 0.24, 0.19, 2], [0.66, 0.6, 0.5, 1.5], [0.48, 0.25, 0.2, 1], [0.32, 0.36, 0.42, 0.8]];
function scegliTinta(tab: [number, number, number, number][], id: number, sale: number, out: THREE.Color) {
  const tot = tab.reduce((a, t) => a + t[3], 0);
  let u = (((Math.imul(id ^ sale, 2654435761) >>> 0) / 4294967296)) * tot;
  let t = tab[0];
  for (const x of tab) { if (u < x[3]) { t = x; break; } u -= x[3]; }
  // piccola variazione individuale: tessuti sbiaditi o più scuri
  const v = 0.9 + 0.2 * ((Math.imul(id + sale, 2246822519) >>> 0) / 4294967296);
  return out.setRGB(t[0] * v, t[1] * v, t[2] * v, THREE.SRGBColorSpace);
}
const luminanza = (c: number[]) => { const l = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return 0.2126 * l.r + 0.7152 * l.g + 0.0722 * l.b; };

/** veste (maschera R) e mantello (maschera G) ritinti: per figura (uniform) o per sagoma istanziata (attributo) */
function tinteggia(m: THREE.Material, base: Meta["tinta_base"], uni: Tinte | null) {
  const la = base ? luminanza(base.a) : 0.2, lb = base?.b ? luminanza(base.b) : la;
  const ist = !uni;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.refA = { value: Math.max(0.02, la) }; sh.uniforms.refB = { value: Math.max(0.02, lb) };
    if (uni) { sh.uniforms.tintaA = uni.tintaA; sh.uniforms.tintaB = uni.tintaB; }
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
varying float vSu;${ist ? "\nattribute vec3 tintaA; attribute vec3 tintaB; varying vec3 vTA; varying vec3 vTB;" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vSu = clamp(normal.y * 0.5 + 0.5, 0.0, 1.0);${ist ? " vTA = tintaA; vTB = tintaB;" : ""}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float refA; uniform float refB; varying float vSu;${ist ? " varying vec3 vTA; varying vec3 vTB;" : " uniform vec3 tintaA; uniform vec3 tintaB;"}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
{ float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 ta = ${ist ? "vTA" : "tintaA"}; vec3 tb = ${ist ? "vTB" : "tintaB"};
  // che cosa si ritinge è scritto nell'alfa dell'immagine (tools/pittura/persone.py): 1 niente, 0,59 veste, 0,24 mantello
  float al = sampledDiffuseColor.a, mB = 1.0 - smoothstep(0.32, 0.50, al), mA = (1.0 - smoothstep(0.70, 0.88, al)) * (1.0 - mB);
  float tono = 0.84 + 0.24 * fract(dot(tb, vec3(12.99, 78.23, 37.72))); // pelle e capelli: ognuno un po' diverso
  diffuseColor.rgb *= mix(tono, 1.0, max(mA, mB));
  diffuseColor.rgb = mix(diffuseColor.rgb, ta * min(l / refA, 1.8), mA);
  diffuseColor.rgb = mix(diffuseColor.rgb, tb * min(l / refB, 1.8), mB);
  diffuseColor.rgb *= mix(0.72, 1.06, vSu); diffuseColor.a = 1.0; }`)
      // telefono: la luce del cielo segue il colore ritinto della veste
      .replace("#include <emissivemap_fragment>", telefono ? `totalEmissiveRadiance = diffuseColor.rgb * ${AMBIENTE_LAMBERT.toFixed(2)};` : "#include <emissivemap_fragment>");
  };
  m.customProgramCacheKey = () => (ist ? "tinta-istanze" : "tinta-figura");
  illumina(m); // di notte falò e fiaccole rischiarano le persone
}
type Modello = {
  nome: string; scena: THREE.Object3D; clips: THREE.AnimationClip[]; meta: Meta;
  sagome: THREE.InstancedMesh[]; usate: number;
};
type Figura = {
  modello: string; obj: THREE.Object3D; mixer: THREE.AnimationMixer;
  /** gesti della chiatta, creati al primo uso */ posa?: PosaChiatta;
  azioni: Partial<Record<string, THREE.AnimationAction>>; lod: THREE.Object3D[]; armi: THREE.Object3D[]; carichi: THREE.Object3D[];
  attiva: string; libera: boolean; pari: boolean; fase: number; tinte: Tinte;
};
type Ab = {
  id: number; /** quote sulla scala di casa (NaN = sul terreno) */ py: number; cy: number; px: number; pz: number; cx: number; cz: number; yp: number; yc: number;
  x: number; y: number; z: number; yaw: number; vel: number;
  stato: number; tipo: number; mestiere: number; lavoro: number; fig: Figura | null; visto: number;
};

export class AbitantiRenderer {
  readonly group = new THREE.Group();
  readonly ombre = new OmbreTerra(telefono ? 260 : 400);
  private modelli = new Map<string, Modello>();
  private figure: Figura[] = [];
  private ab = new Map<number, Ab>();
  private ordine: Ab[] = [];
  private tempo = 0;
  private tMsg = 0;
  private giro = 0;
  private prossimaScelta = 0;
  private sel: number | null = null;
  private anello: THREE.Mesh;
  private pronto = false;
  private m = new THREE.Matrix4();
  private ca = new THREE.Color();
  private cb = new THREE.Color();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private su = new THREE.Vector3(0, 1, 0);
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  /** brocche sulla testa di chi porta l'acqua: una sola chiamata di disegno */
  private brocche = creaBrocche(); private nBrocche = 0;
  private sfera = new THREE.Sphere(new THREE.Vector3(), 1.2);

  constructor(private scene: THREE.Scene, private quota: (x: number, z: number) => number) {
    scene.add(this.group); this.group.add(this.ombre.mesh, this.brocche);
    // anello sotto l'abitante scelto: si vede da lontano anche quando la figura è piccola
    const g = new THREE.RingGeometry(0.55, 0.8, 24).rotateX(-Math.PI / 2);
    this.anello = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, depthWrite: false }));
    this.anello.renderOrder = 2; this.anello.visible = false;
    this.group.add(this.anello);
  }

  private indice: { meta: Record<string, Meta>; file: Record<string, string> } | null = null;
  private base = "";
  private inArrivo = new Set<string>();
  private loader = (() => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); return l; })();

  /** indice dei modelli (persone.json) e subito i due modelli di base; gli altri si scaricano quando servono */
  async carica(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`persone non trovate (${res.status})`);
    this.indice = await res.json();
    this.base = url.slice(0, url.lastIndexOf("/") + 1);
    await Promise.all(PRIMA.map((n) => this.caricaModello(n)));
    this.pronto = true;
  }

  private async caricaModello(nome: string) {
    if (this.modelli.has(nome) || this.inArrivo.has(nome) || !this.indice?.file[nome]) return;
    this.inArrivo.add(nome);
    try {
      const res = await fetch(this.base + this.indice.file[nome]);
      if (!res.ok) throw new Error(`${nome}: ${res.status}`);
      const b64 = ((await res.json()) as { glb: string }).glb;
      const bin = atob(b64); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const g = await this.loader.parseAsync(buf.buffer, "");
      soloInScheda(g.scene);
      g.scene.updateMatrixWorld(true);
      // la maschera dei vestiti arriva come colore di vertice: non va moltiplicata sul colore
      g.scene.traverse((o) => {
        const mm = o as THREE.Mesh; if (!mm.isMesh) return;
        const c = mm.geometry.getAttribute("color");
        if (c) { mm.geometry.setAttribute("maschera", c); mm.geometry.deleteAttribute("color"); (mm.material as THREE.MeshStandardMaterial).vertexColors = false; }
      });
      if (telefono) g.scene.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) mm.material = leggero(mm.material as THREE.MeshStandardMaterial); });
      g.scene.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh && !mm.geometry.getAttribute("maschera")) illumina(mm.material as THREE.Material); }); // attrezzi e carichi: luce dei fuochi (chi ha la maschera la prende in tinteggia)
      this.modelli.set(nome, { nome, scena: g.scene, clips: g.animations, meta: this.indice.meta[nome], sagome: this.sagome(nome, g.scene, this.indice.meta[nome]), usate: 0 });
      this.prossimaScelta = 0; // chi aspettava questo modello lo prende subito
    } catch (e) {
      console.warn("modello non caricato", e);
    } finally {
      this.inArrivo.delete(nome);
    }
  }

  /** nome del modello da usare adesso per questo abitante (chiede quello giusto se manca) */
  private nomeModello(a: Ab): string | null {
    const n = modelloPer(a.tipo, a.id, a.mestiere).nome;
    if (this.modelli.has(n)) return n;
    void this.caricaModello(n);
    const ripiego = a.tipo === 1 || n === "anziana" || n === "bambina" ? "donna" : "contadino";
    return this.modelli.has(ripiego) ? ripiego : null;
  }

  /** sagome ferme: il LOD2 nella posa di riposo, istanziato */
  private sagome(nome: string, scena: THREE.Object3D, meta: Meta): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    const lod2 = scena.getObjectByName(`${nome}_LOD2`);
    lod2?.traverse((o) => {
      const mm = o as THREE.Mesh; if (!mm.isMesh) return;
      const geo = new THREE.BufferGeometry();
      for (const at of ["position", "normal", "uv", "maschera"]) {
        const a = mm.geometry.getAttribute(at) as THREE.BufferAttribute | undefined; if (!a) continue;
        // meshopt: interi normalizzati; in float prima di applicare la matrice
        const k = a.itemSize, f = new Float32Array(a.count * k);
        for (let i = 0; i < a.count; i++) for (let j = 0; j < k; j++) f[i * k + j] = a.getComponent(i, j);
        geo.setAttribute(at, new THREE.BufferAttribute(f, k));
      }
      if (mm.geometry.index) geo.setIndex(mm.geometry.index.clone());
      const sk = o as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh) {
        // con meshopt la scala della quantizzazione sta nelle matrici inverse delle ossa, non nel nodo:
        // la posa di riposo si ottiene solo applicando le ossa, vertice per vertice (una volta, al caricamento)
        sk.skeleton.update();
        const pos = geo.getAttribute("position") as THREE.BufferAttribute, v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(mm.geometry.getAttribute("position") as THREE.BufferAttribute, i);
          sk.applyBoneTransform(i, v);
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        geo.deleteAttribute("normal"); geo.computeVertexNormals();
      }
      geo.applyMatrix4(mm.matrixWorld);
      let mat = mm.material as THREE.Material;
      if (geo.getAttribute("maschera")) { mat = mat.clone(); tinteggia(mat, meta.tinta_base, null); }
      const im = new THREE.InstancedMesh(geo, mat, 64);
      tinteIstanze(im);
      im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
      this.group.add(im); out.push(im);
    });
    return out;
  }

  /** Posizioni esatte di questo fotogramma (id → dove sta), per chi è su qualcosa che si muove: senza, chi sta sulla chiatta le resta indietro. vel in m/s, se serve ai gesti. */
  precisi: Map<number, { x: number; z: number; dir: number; vel?: number }> | null = null;

  /** nuovo stato dal nucleo */
  imposta(msg: MsgAbitanti) {
    // interpola dall'ultima posizione disegnata: niente salti se il messaggio arriva in ritardo
    this.giro++;
    for (let i = 0; i < msg.n; i++) {
      const id = msg.id[i], x = msg.xz[i * 2], z = msg.xz[i * 2 + 1];
      let a = this.ab.get(id);
      if (!a) {
        const d0 = Number.isFinite(msg.dir[i]) ? msg.dir[i] : ((id * 2654435761) >>> 0) / 4294967296 * 2 * Math.PI; // fermo: NaN dal nucleo
        a = { id, py: NaN, cy: NaN, px: x, pz: z, cx: x, cz: z, yp: d0, yc: d0, x, y: msg.y && !Number.isNaN(msg.y[i]) ? msg.y[i] : this.quota(x, z), z, yaw: d0, vel: 0, stato: 0, tipo: 0, mestiere: 0, lavoro: 0, fig: null, visto: 0 };
        this.ab.set(id, a);
      } else {
        a.vel = Math.hypot(x - a.cx, z - a.cz) / PERIODO;
        if (Math.hypot(x - a.x, z - a.z) > 25) { a.x = x; a.z = z; a.vel = 0; } // salto di un viaggio lungo: compare di là, non attraversa la mappa scivolando
        a.px = a.x; a.pz = a.z; a.yp = a.yaw; a.py = Number.isNaN(a.cy) ? NaN : a.y;
      }
      a.cx = x; a.cz = z; a.cy = msg.y ? msg.y[i] : NaN;
      a.yc = Number.isFinite(msg.dir[i]) ? msg.dir[i] : a.yc;
      a.stato = msg.stato[i]; a.tipo = msg.tipo[i]; a.visto = this.giro;
      a.mestiere = msg.mestiere ? msg.mestiere[i] : 0;
      a.lavoro = msg.lavoro ? msg.lavoro[i] : a.mestiere === 2 ? 3 : 0;
    }
    for (const [id, a] of this.ab) if (a.visto !== this.giro) { this.libera(a); this.ab.delete(id); }
    this.ordine = [...this.ab.values()];
    this.tMsg = this.tempo;
  }

  /** abitante scelto col tocco (o nessuno) */
  evidenzia(id: number | null) { this.sel = id; }

  /** posizione disegnata (interpolata) di un abitante, per seguire con la telecamera o mettere un'etichetta */
  posizione(id: number, out: THREE.Vector3): boolean {
    const a = this.ab.get(id); if (!a) return false;
    out.set(a.x, a.y, a.z); return true;
  }

  /** verso disegnato (radianti attorno all'asse verticale, 0 = +z) */
  verso(id: number): number { return this.ab.get(id)?.yaw ?? 0; }

  aggiorna(dt: number, camera: THREE.Camera) {
    this.tempo += dt;
    if (!this.pronto) return;
    const t = Math.min(1, (this.tempo - this.tMsg) / PERIODO);
    for (const a of this.ordine) {
      a.x = a.px + (a.cx - a.px) * t; a.z = a.pz + (a.cz - a.pz) * t;
      a.yaw = a.yp + angolo(a.yc - a.yp) * Math.min(1, t * 2);
      const e = this.precisi?.get(a.id); if (e) { a.x = e.x; a.z = e.z; a.yaw = e.dir; if (e.vel !== undefined) a.vel = e.vel; }
      // sulla scala di casa la quota la dà il thread dei percorsi; altrove si sta sul terreno
      const suolo = Number.isNaN(a.cy) || Number.isNaN(a.py) ? this.quota(a.x, a.z) : 0;
      a.y = Number.isNaN(a.cy) ? suolo : (Number.isNaN(a.py) ? suolo : a.py) * (1 - t) + a.cy * t;
    }
    if (this.tempo >= this.prossimaScelta) { this.scegli(camera); this.prossimaScelta = this.tempo + SCELTA_OGNI; }

    const cam = camera.position;
    for (const mo of this.modelli.values()) mo.usate = 0;
    this.nBrocche = 0;
    this.ombre.inizia(camera);
    for (const a of this.ordine) {
      const mp = modelloPer(a.tipo, a.id, a.mestiere);
      const nome = this.nomeModello(a);
      this.q.setFromAxisAngle(this.su, a.yaw + FRONTE);
      this.ombre.metti(a.x, a.y, a.z, 0.30 * mp.scala, 0.30 * mp.scala, 0, 1.6 * mp.scala);
      const inTesta = a.lavoro === GESTO_BROCCA && (a.stato === 1 || a.stato === 4);
      if (inTesta && this.nBrocche < MAX_BROCCHE) {
        this.s.setScalar(a.tipo === 3 ? 0.75 : 1); this.v.set(a.x, a.y + (ALTEZZA_TESTA[a.tipo] ?? 1.6) * mp.scala, a.z);
        this.m.compose(this.v, this.q, this.s); this.brocche.setMatrixAt(this.nBrocche++, this.m);
      }
      if (a.fig) {
        const f = a.fig, o = f.obj;
        o.position.set(a.x, a.y, a.z); o.quaternion.copy(this.q); o.scale.setScalar(mp.scala);
        const d = Math.hypot(a.x - cam.x, a.z - cam.z);
        f.lod[0].visible = d < DIST_LOD0; if (f.lod[1]) f.lod[1].visible = d >= DIST_LOD0;
        const chiatta = a.stato === 2 && a.lavoro >= 4, carico = a.stato === 4 && !inTesta; // col fascio in braccio l'attrezzo non si vede
        for (const w of f.armi) w.visible = mp.attrezzo && !carico && !inTesta && !chiatta;
        for (const w of f.carichi) w.visible = carico;
        this.clip(f, a);
        // le figure lontane si aggiornano a fotogrammi alterni: metà del lavoro, differenza invisibile
        const passa = d < 30 ? dt : (f.pari = !f.pari) ? dt * 2 : 0;
        if (passa) {
          f.posa?.togli(); f.mixer.update(passa);
          if (chiatta) (f.posa ??= new PosaChiatta(o)).metti(a.lavoro, a.vel, passa);
        }
        continue;
      }
      const mo = nome ? this.modelli.get(nome) : undefined; if (!mo) continue;
      this.s.setScalar(mp.scala); this.v.set(a.x, a.y - (a.stato === 2 && a.lavoro === GESTO_CHIATTA.seduto ? 0.42 : 0), a.z); // da lontano chi è seduto è solo più basso
      this.m.compose(this.v, this.q, this.s);
      if (mo.sagome.length && mo.usate >= mo.sagome[0].instanceMatrix.count) this.allarga(mo);
      scegliTinta(TINTE_VESTE, a.id, 17, this.ca); scegliTinta(TINTE_MANTELLO, a.id, 91, this.cb);
      for (const im of mo.sagome) {
        im.setMatrixAt(mo.usate, this.m);
        const ta = im.geometry.getAttribute("tintaA") as THREE.InstancedBufferAttribute | undefined;
        const tb = im.geometry.getAttribute("tintaB") as THREE.InstancedBufferAttribute | undefined;
        if (ta && tb) { ta.setXYZ(mo.usate, this.ca.r, this.ca.g, this.ca.b); tb.setXYZ(mo.usate, this.cb.r, this.cb.g, this.cb.b); ta.needsUpdate = tb.needsUpdate = true; }
      }
      mo.usate++;
    }
    for (const mo of this.modelli.values()) for (const im of mo.sagome) { im.count = mo.usate; usati(im.instanceMatrix, mo.usate); }

    this.brocche.count = this.nBrocche; if (this.nBrocche) usati(this.brocche.instanceMatrix, this.nBrocche);
    this.ombre.fine();
    const s = this.sel !== null ? this.ab.get(this.sel) : undefined;
    this.anello.visible = !!s;
    if (s) { this.anello.position.set(s.x, s.y + 0.06, s.z); this.anello.scale.setScalar(s.tipo === 3 ? 0.75 : 1); }
  }

  /** i più vicini alla telecamera, dentro l'inquadratura ed entro DIST_ANIMATI, diventano figure animate */
  private scegli(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const c = camera.position, lim = DIST_ANIMATI * DIST_ANIMATI;
    const cand: { a: Ab; d: number }[] = [];
    for (const a of this.ordine) {
      const d = (a.x - c.x) ** 2 + (a.y - c.y) ** 2 + (a.z - c.z) ** 2;
      this.sfera.center.set(a.x, a.y + 0.8, a.z);
      if (d < lim && this.frustum.intersectsSphere(this.sfera)) cand.push({ a, d });
    }
    cand.sort((p, q) => p.d - q.d);
    // l'abitante scelto col tocco resta animato anche se è fuori dai primi
    const scelti = new Set(cand.slice(0, MAX_ANIMATI).map((x) => x.a));
    const sel = this.sel !== null ? this.ab.get(this.sel) : undefined;
    if (sel && !scelti.has(sel)) { const ultimo = cand[MAX_ANIMATI - 1]?.a; if (ultimo) scelti.delete(ultimo); scelti.add(sel); }
    for (const a of this.ordine) if (a.fig && (!scelti.has(a) || a.fig.modello !== this.nomeModello(a))) this.libera(a);
    for (const a of scelti) if (!a.fig) { const n = this.nomeModello(a); if (n) a.fig = this.prendi(n, a.id); }
  }

  private prendi(nome: string, id: number): Figura | null {
    let f = this.figure.find((x) => x.libera && x.modello === nome);
    if (!f) {
      if (this.figure.length >= MAX_ANIMATI + 4) {
        // il gruppo è pieno di figure dell'altro modello: se ne smonta una libera
        const i = this.figure.findIndex((x) => x.libera);
        if (i < 0) return null;
        const v = this.figure.splice(i, 1)[0];
        this.group.remove(v.obj); v.mixer.stopAllAction(); v.mixer.uncacheRoot(v.obj);
      }
      const mo = this.modelli.get(nome); if (!mo) return null;
      const obj = SkeletonUtils.clone(mo.scena);
      const lod = [0, 1].map((i) => obj.getObjectByName(`${nome}_LOD${i}`)).filter((o): o is THREE.Object3D => !!o);
      const l2 = obj.getObjectByName(`${nome}_LOD2`); if (l2) l2.visible = false;
      const armi: THREE.Object3D[] = [], carichi: THREE.Object3D[] = [];
      obj.traverse((o) => { if (o.name.startsWith("arma_")) armi.push(o); else if (o.name.startsWith("carico_")) carichi.push(o); });
      obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.frustumCulled = false; o.castShadow = !telefono; o.receiveShadow = true; } });
      const mixer = new THREE.AnimationMixer(obj);
      const azioni: Figura["azioni"] = {};
      for (const c of mo.clips) {
        const az = mixer.clipAction(c); azioni[c.name] = az;
        if (UNA_VOLTA.has(c.name)) { az.setLoop(THREE.LoopOnce, 1); az.clampWhenFinished = true; }
      }
      const tinte: Tinte = { tintaA: { value: new THREE.Color() }, tintaB: { value: new THREE.Color() } };
      obj.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (mm.isMesh && mm.geometry.getAttribute("maschera")) { const c = (mm.material as THREE.Material).clone(); tinteggia(c, mo.meta.tinta_base, tinte); mm.material = c; }
      });
      f = { modello: nome, obj, mixer, azioni, lod, armi, carichi, attiva: "", libera: false, pari: false, fase: 0, tinte };
      this.figure.push(f); this.group.add(obj);
    }
    f.libera = false; f.obj.visible = true; f.attiva = "";
    scegliTinta(TINTE_VESTE, id, 17, f.tinte.tintaA.value); scegliTinta(TINTE_MANTELLO, id, 91, f.tinte.tintaB.value);
    f.mixer.stopAllAction();
    // ognuno parte da un punto diverso della clip: venti persone ferme non respirano all'unisono
    f.fase = ((id * 2654435761) >>> 0) / 4294967296;
    return f;
  }

  private libera(a: Ab) {
    if (!a.fig) return;
    a.fig.libera = true; a.fig.obj.visible = false; a.fig = null;
  }

  private clip(f: Figura, a: Ab) {
    let nome: NomeClip = CLIP[a.stato] ?? "fermo";
    if (a.stato === 2) nome = a.lavoro >= 4 ? "fermo" : LAVORI[a.lavoro] ?? "lavoro"; // fune e bastone: pose_chiatta.ts
    if (nome === "lavoro" && f.modello.startsWith("guerriero")) nome = "difesa"; // il soldato "al lavoro" sta in guardia
    if (nome === "porta" && a.lavoro === GESTO_BROCCA) nome = "passo"; // la brocca sta sulla testa: braccia libere
    // un abitante che "cammina" ma è già arrivato (velocità quasi nulla) non muove le gambe sul posto
    if ((nome === "passo" || nome === "corsa" || nome === "porta") && a.vel < 0.15) nome = "fermo";
    let n: string = nome;
    while (!f.azioni[n] && RIPIEGO[n]) n = RIPIEGO[n];
    const az = f.azioni[n] ?? f.azioni.fermo; if (!az) return;
    if (f.attiva !== n) {
      const prima = f.attiva ? f.azioni[f.attiva] : undefined;
      az.reset().play();
      if (!prima && !UNA_VOLTA.has(n)) az.time = f.fase * az.getClip().duration;
      if (prima && prima !== az) prima.crossFadeTo(az, UNA_VOLTA.has(n) ? 0.1 : 0.25, false);
      f.attiva = n;
    }
    // piedi che non scivolano: la clip va alla velocità vera (misurata da Blender, file .json del modello)
    const v0 = this.modelli.get(f.modello)?.meta.clip[n]?.velocita_ms;
    az.timeScale = v0 && a.vel > 0.15 ? THREE.MathUtils.clamp(a.vel / v0, 0.5, 1.8) : 1;
  }

  private allarga(mo: Modello) {
    const n = mo.sagome[0].instanceMatrix.count * 2;
    mo.sagome = mo.sagome.map((im) => {
      const nuovo = new THREE.InstancedMesh(im.geometry, im.material, n);
      tinteIstanze(nuovo);
      for (let i = 0; i < im.instanceMatrix.count; i++) { im.getMatrixAt(i, this.m); nuovo.setMatrixAt(i, this.m); }
      nuovo.frustumCulled = false; nuovo.receiveShadow = true;
      this.group.remove(im); im.dispose(); this.group.add(nuovo);
      return nuovo;
    });
  }

  /** misure per il pannello: quante figure animate e quante sagome */
  conteggi() {
    let animate = 0; for (const f of this.figure) if (!f.libera) animate++;
    return { abitanti: this.ab.size, animate, sagome: this.ab.size - animate };
  }

  dispose() {
    for (const f of this.figure) { f.mixer.stopAllAction(); f.mixer.uncacheRoot(f.obj); }
    this.figure = [];
    this.group.traverse((o) => {
      const mm = o as THREE.Mesh;
      if (mm.isMesh) { mm.geometry.dispose(); const mats = Array.isArray(mm.material) ? mm.material : [mm.material]; mats.forEach((x) => x.dispose()); }
    });
    this.scene.remove(this.group);
    this.ab.clear(); this.ordine = [];
  }
}

/** vedi src/sim/mete.ts */
const GESTO_BROCCA = 20, MAX_BROCCHE = 160;
/** cima della testa per tipo (uomo, donna, anziano, bambino), m: data/persone */
const ALTEZZA_TESTA = [1.64, 1.52, 1.53, 1.19];
function creaBrocche(): THREE.InstancedMesh {
  const { geometria, materiale } = brocca(), im = new THREE.InstancedMesh(geometria, materiale, MAX_BROCCHE); im.count = 0; im.frustumCulled = false; im.receiveShadow = true;
  return im;
}

function angolo(d: number) {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

const leggeri = new Map<THREE.Material, THREE.Material>();
/** sul telefono luce semplice (Lambert) invece di PBR, come gli alberi: la luce del cielo è un'emissione, sennò chi è controluce è nero */
function leggero(m: THREE.MeshStandardMaterial): THREE.Material {
  let l = leggeri.get(m);
  if (!l) { l = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, side: m.side, emissiveMap: m.map, emissive: m.color.clone().multiplyScalar(AMBIENTE_LAMBERT) }); leggeri.set(m, l); }
  return l;
}

/** attributi per sagoma con le due tinte (uno per istanza), dimensionati sul numero di istanze */
function tinteIstanze(im: THREE.InstancedMesh) {
  if (!im.geometry.getAttribute("maschera")) return;
  const n = im.instanceMatrix.count;
  for (const nome of ["tintaA", "tintaB"]) {
    const vecchio = im.geometry.getAttribute(nome) as THREE.InstancedBufferAttribute | undefined;
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    if (vecchio) a.array.set((vecchio.array as Float32Array).subarray(0, Math.min(vecchio.array.length, n * 3)));
    im.geometry.setAttribute(nome, a);
  }
}
