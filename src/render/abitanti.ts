// Abitanti del villaggio: solo disegno. Chi sono, dove vanno e cosa fanno lo decide il nucleo nel Worker,
// che manda il messaggio "abitanti" 5 volte al secondo; qui le posizioni vengono interpolate fotogramma per fotogramma.
//
// Budget del telefono (gioco già a 23-32 fps col bosco): al massimo MAX_ANIMATI figure con scheletro e animazione,
// le più vicine alla telecamera entro DIST_ANIMATI; tutte le altre sono sagome ferme istanziate (LOD2, ~170 triangoli,
// una chiamata di disegno per modello). Il tocco e i comandi stanno in main.ts e nel nucleo, non qui.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { telefono } from "./scena";

/** messaggio del Worker (formato concordato col nucleo) */
export type MsgAbitanti = {
  t: "abitanti"; n: number;
  id: Uint32Array;
  /** x, z in metri di scena, a coppie */
  xz: Float32Array;
  /** 0 fermo, 1 cammina, 2 lavora (campi, scavi), 3 corre, 4 cammina con un carico (fascio di legna) */
  stato: Uint8Array;
  /** 0 uomo, 1 donna, 2 anziano, 3 bambino */
  tipo: Uint8Array;
  /** verso in radianti attorno all'asse verticale: dir = atan2(vx, vz), 0 = verso +z; NaN quando è fermo (resta il verso di prima) */
  dir: Float32Array;
};

const CLIP = ["fermo", "passo", "lavoro", "corsa", "porta"] as const;
const MAX_ANIMATI = telefono ? 24 : 40;
const DIST_ANIMATI = 60; // m
const DIST_LOD0 = 25; // m: oltre, la figura animata usa il LOD1 (~720 triangoli)
const PERIODO = 0.2; // s tra due messaggi del nucleo (5 Hz)
const FRONTE = -Math.PI / 2; // nei modelli glTF il davanti è +x
const SCELTA_OGNI = 0.25; // s: ogni quanto si ricalcola chi è animato

/** Modelli provvisori finché non ci sono anziani e bambini veri [Ipotesi di disegno, non di gioco]:
 *  anziano = contadino un po' più basso, bambino = contadino o donna al 62% senza attrezzo. */
function modelloPer(tipo: number, id: number): { nome: string; scala: number; attrezzo: boolean } {
  switch (tipo) {
    case 1: return { nome: "donna", scala: 1, attrezzo: true };
    case 2: return { nome: "contadino", scala: 0.97, attrezzo: true };
    case 3: return { nome: id % 2 ? "donna" : "contadino", scala: 0.62, attrezzo: false };
    default: return { nome: "contadino", scala: 1, attrezzo: true };
  }
}

type Meta = { id: string; clip: Record<string, { durata_s: number; velocita_ms?: number }> };
type Modello = {
  nome: string; scena: THREE.Object3D; clips: THREE.AnimationClip[]; meta: Meta;
  sagome: THREE.InstancedMesh[]; usate: number;
};
type Figura = {
  modello: string; obj: THREE.Object3D; mixer: THREE.AnimationMixer;
  azioni: Partial<Record<(typeof CLIP)[number], THREE.AnimationAction>>; lod: THREE.Object3D[]; armi: THREE.Object3D[]; carichi: THREE.Object3D[];
  attiva: string; libera: boolean; pari: boolean; fase: number;
};
type Ab = {
  id: number; px: number; pz: number; cx: number; cz: number; yp: number; yc: number;
  x: number; y: number; z: number; yaw: number; vel: number;
  stato: number; tipo: number; fig: Figura | null; visto: number;
};

export class AbitantiRenderer {
  readonly group = new THREE.Group();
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
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private su = new THREE.Vector3(0, 1, 0);
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sfera = new THREE.Sphere(new THREE.Vector3(), 1.2);

  constructor(private scene: THREE.Scene, private quota: (x: number, z: number) => number) {
    scene.add(this.group);
    // anello sotto l'abitante scelto: si vede da lontano anche quando la figura è piccola
    const g = new THREE.RingGeometry(0.55, 0.8, 24).rotateX(-Math.PI / 2);
    this.anello = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, depthWrite: false }));
    this.anello.renderOrder = 2; this.anello.visible = false;
    this.group.add(this.anello);
  }

  /** modelli: file di testo {glb: {nome: base64}, meta: {nome: {...}}} (le pagine non servono .glb) */
  async carica(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`persone non trovate (${res.status})`);
    const pacco = (await res.json()) as { glb: Record<string, string>; meta: Record<string, Meta> };
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    for (const [nome, b64] of Object.entries(pacco.glb)) {
      const bin = atob(b64); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const g = await loader.parseAsync(buf.buffer, "");
      g.scene.updateMatrixWorld(true);
      if (telefono) g.scene.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) mm.material = leggero(mm.material as THREE.MeshStandardMaterial); });
      this.modelli.set(nome, { nome, scena: g.scene, clips: g.animations, meta: pacco.meta[nome], sagome: this.sagome(nome, g.scene), usate: 0 });
    }
    this.pronto = true;
  }

  /** sagome ferme: il LOD2 nella posa di riposo, istanziato */
  private sagome(nome: string, scena: THREE.Object3D): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    const lod2 = scena.getObjectByName(`${nome}_LOD2`);
    lod2?.traverse((o) => {
      const mm = o as THREE.Mesh; if (!mm.isMesh) return;
      const geo = new THREE.BufferGeometry();
      for (const at of ["position", "normal", "uv"]) {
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
      const im = new THREE.InstancedMesh(geo, mm.material as THREE.Material, 64);
      im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
      this.group.add(im); out.push(im);
    });
    return out;
  }

  /** nuovo stato dal nucleo */
  imposta(msg: MsgAbitanti) {
    // interpola dall'ultima posizione disegnata: niente salti se il messaggio arriva in ritardo
    this.giro++;
    for (let i = 0; i < msg.n; i++) {
      const id = msg.id[i], x = msg.xz[i * 2], z = msg.xz[i * 2 + 1];
      let a = this.ab.get(id);
      if (!a) {
        const d0 = Number.isFinite(msg.dir[i]) ? msg.dir[i] : ((id * 2654435761) >>> 0) / 4294967296 * 2 * Math.PI; // fermo: NaN dal nucleo
        a = { id, px: x, pz: z, cx: x, cz: z, yp: d0, yc: d0, x, y: 0, z, yaw: d0, vel: 0, stato: 0, tipo: 0, fig: null, visto: 0 };
        this.ab.set(id, a);
      } else {
        a.vel = Math.hypot(x - a.cx, z - a.cz) / PERIODO;
        a.px = a.x; a.pz = a.z; a.yp = a.yaw;
      }
      a.cx = x; a.cz = z;
      a.yc = Number.isFinite(msg.dir[i]) ? msg.dir[i] : a.yc;
      a.stato = msg.stato[i]; a.tipo = msg.tipo[i]; a.visto = this.giro;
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

  aggiorna(dt: number, camera: THREE.Camera) {
    this.tempo += dt;
    if (!this.pronto) return;
    const t = Math.min(1, (this.tempo - this.tMsg) / PERIODO);
    for (const a of this.ordine) {
      a.x = a.px + (a.cx - a.px) * t; a.z = a.pz + (a.cz - a.pz) * t;
      a.yaw = a.yp + angolo(a.yc - a.yp) * Math.min(1, t * 2);
      a.y = this.quota(a.x, a.z);
    }
    if (this.tempo >= this.prossimaScelta) { this.scegli(camera); this.prossimaScelta = this.tempo + SCELTA_OGNI; }

    const cam = camera.position;
    for (const mo of this.modelli.values()) mo.usate = 0;
    for (const a of this.ordine) {
      const mp = modelloPer(a.tipo, a.id);
      this.q.setFromAxisAngle(this.su, a.yaw + FRONTE);
      if (a.fig) {
        const f = a.fig, o = f.obj;
        o.position.set(a.x, a.y, a.z); o.quaternion.copy(this.q); o.scale.setScalar(mp.scala);
        const d = Math.hypot(a.x - cam.x, a.z - cam.z);
        f.lod[0].visible = d < DIST_LOD0; if (f.lod[1]) f.lod[1].visible = d >= DIST_LOD0;
        const carico = a.stato === 4; // col fascio in braccio l'attrezzo non si vede
        for (const w of f.armi) w.visible = mp.attrezzo && !carico;
        for (const w of f.carichi) w.visible = carico;
        this.clip(f, a);
        // le figure lontane si aggiornano a fotogrammi alterni: metà del lavoro, differenza invisibile
        if (d < 30) f.mixer.update(dt);
        else { f.pari = !f.pari; if (f.pari) f.mixer.update(dt * 2); }
        continue;
      }
      const mo = this.modelli.get(mp.nome); if (!mo) continue;
      this.s.setScalar(mp.scala); this.v.set(a.x, a.y, a.z);
      this.m.compose(this.v, this.q, this.s);
      if (mo.sagome.length && mo.usate >= mo.sagome[0].instanceMatrix.count) this.allarga(mo);
      for (const im of mo.sagome) im.setMatrixAt(mo.usate, this.m);
      mo.usate++;
    }
    for (const mo of this.modelli.values()) for (const im of mo.sagome) { im.count = mo.usate; im.instanceMatrix.needsUpdate = true; }

    const s = this.sel !== null ? this.ab.get(this.sel) : undefined;
    this.anello.visible = !!s;
    if (s) { this.anello.position.set(s.x, s.y + 0.06, s.z); this.anello.scale.setScalar(modelloPer(s.tipo, s.id).scala); }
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
    for (const a of this.ordine) if (a.fig && (!scelti.has(a) || a.fig.modello !== modelloPer(a.tipo, a.id).nome)) this.libera(a);
    for (const a of scelti) if (!a.fig) a.fig = this.prendi(modelloPer(a.tipo, a.id).nome, a.id);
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
      for (const c of mo.clips) if ((CLIP as readonly string[]).includes(c.name)) azioni[c.name as (typeof CLIP)[number]] = mixer.clipAction(c);
      f = { modello: nome, obj, mixer, azioni, lod, armi, carichi, attiva: "", libera: false, pari: false, fase: 0 };
      this.figure.push(f); this.group.add(obj);
    }
    f.libera = false; f.obj.visible = true; f.attiva = "";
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
    let nome: (typeof CLIP)[number] = CLIP[a.stato] ?? "fermo";
    // un abitante che "cammina" ma è già arrivato (velocità quasi nulla) non muove le gambe sul posto
    if ((nome === "passo" || nome === "corsa" || nome === "porta") && a.vel < 0.15) nome = "fermo";
    const az = f.azioni[nome] ?? f.azioni.fermo; if (!az) return;
    if (f.attiva !== nome) {
      const prima = f.attiva ? f.azioni[f.attiva as (typeof CLIP)[number]] : undefined;
      az.reset().play();
      if (!prima) az.time = f.fase * az.getClip().duration;
      if (prima && prima !== az) prima.crossFadeTo(az, 0.25, false);
      f.attiva = nome;
    }
    // piedi che non scivolano: la clip va alla velocità vera (misurata da Blender, file .json del modello)
    const v0 = this.modelli.get(f.modello)?.meta.clip[nome]?.velocita_ms;
    az.timeScale = v0 && a.vel > 0.15 ? THREE.MathUtils.clamp(a.vel / v0, 0.5, 1.8) : 1;
  }

  private allarga(mo: Modello) {
    const n = mo.sagome[0].instanceMatrix.count * 2;
    mo.sagome = mo.sagome.map((im) => {
      const nuovo = new THREE.InstancedMesh(im.geometry, im.material, n);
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

function angolo(d: number) {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

const leggeri = new Map<THREE.Material, THREE.Material>();
/** sul telefono luce semplice (Lambert) invece di PBR, come gli alberi */
function leggero(m: THREE.MeshStandardMaterial): THREE.Material {
  let l = leggeri.get(m);
  if (!l) { l = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, side: m.side }); leggeri.set(m, l); }
  return l;
}
