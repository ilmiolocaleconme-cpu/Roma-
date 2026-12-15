import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { TerrainRenderer } from "./terrain";
import { telefono } from "./scena";
import { AMBIENTE_LAMBERT } from "./alberi";
import { impronta, type EdificiDati, type Materiale, type Rotazione } from "../core/edifici";
import datiEdifici from "../../data/edifici/eta_regia.json";

// Disegno degli edifici nel gioco. Legge solo quello che manda il nucleo (messaggio {t:"edifici"}): niente simulazione qui.
// - Edifici finiti: un InstancedMesh per tipo × livello (vicino/medio/lontano), icona del tipo oltre 500 m.
// - Cantieri: il modello diviso in fasi e passi (<tipo>_F<k>_P<j>) che compaiono nell'ordine vero dei lavori
//   (prima ciò che regge, poi ciò che vi poggia), ogni passo cresce dal basso con un piano di taglio;
//   mucchi fatti dei pezzi davvero presenti sul posto (pali, fasci, sassi), scala a pioli dalle fasi in altezza.
// Telefono: Lambert con la luce del cielo resa come emissione, ombre solo dal livello vicino, livelli a 70/150 m.
// Serve renderer.localClippingEnabled = true (lo mette prepara()).

const DATI = datiEdifici as unknown as EdificiDati;
const MATERIALI: Materiale[] = ["legnoDuro", "legnoTenero", "paglia", "argilla", "pietra"];
const LOD_DIST = telefono ? [70, 150, 500] : [70, 170, 500];
/** biche di covoni sui campi: disegnate solo entro questo raggio (oltre basta il colore del campo) */
const RAGGIO_RACCOLTO = telefono ? 150 : 250;
/** entro questo raggio la bica a nastri di steli (S_bica, ~790 tri), oltre la tenda semplice (S_bica_1, 60 tri) */
const RAGGIO_BICA_FINE = telefono ? 45 : 80;
/** grano in una bica di 6 covoni da ~2,5 kg [Ipotesi], e biche al massimo per cella da 10 m */
const KG_BICA = 15, MAX_BICHE_CELLA = 4;
const STATO_COVONI = 8;

/** campo come lo manda il nucleo ({t:"campi"}): riquadro in celle da 10 m, stati e kg di covoni per cella */
export interface CampoRaccolto {
  x0: number; y0: number; w: number; h: number; cellaM: number;
  stati: Uint8Array; covoniKg: Float32Array;
}

/** stato di un edificio come lo manda il nucleo */
export interface EdificioDisegno {
  id: number; tipo: string; x: number; y: number; rot: number;
  /** null = finito. fase: indice nel preventivo (taglio/spianamento compresi), nFasi: fasi del preventivo,
   *  quota: frazione della fase in corso, kg: materiali sul posto non ancora usati */
  cant: null | { fase: number; nFasi: number; quota: number; kg: Partial<Record<Materiale, number>> };
}

type Parte = { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 };

// Pezzi dei mucchi [Ipotesi, misure del modello]: palo di quercia 3,2 m Ø 18 cm ≈ 60 kg; fascio di verghe 2 m Ø 28 cm ≈ 35 kg;
// fascio di paglia 1,5 m Ø 38 cm ≈ 12 kg; sasso 26×24×20 cm ≈ 30 kg. L'argilla è terra sciolta: un mucchio che si scala.
const PEZZI: Partial<Record<Materiale, { kg: number; d: number; base: number; file: number; passo: number }>> = {
  legnoDuro: { kg: 60, d: 0.18, base: 7, file: 1, passo: 0 },
  legnoTenero: { kg: 35, d: 0.28, base: 5, file: 1, passo: 0 },
  paglia: { kg: 12, d: 0.38, base: 5, file: 2, passo: 1.55 },
  pietra: { kg: 30, d: 0.27, base: 5, file: 3, passo: 0.29 },
};
const hash = (a: number, b: number) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };

type Mucchio = { im: THREE.InstancedMesh | null; mucchio: THREE.Mesh | null; kgPezzo: number; n: number };
interface Sito {
  tipo: string; gruppo: THREE.Group;
  passi: { mesh: THREE.Mesh; fase: number; passo: number; h0: number; h1: number; piano: THREE.Plane }[];
  passiFase: number[]; hMax: number; scala: THREE.Object3D | null; faseScala: number;
  mucchi: Partial<Record<Materiale, Mucchio>>;
}

export class EdificiRenderer {
  readonly group = new THREE.Group();
  pronto = false;
  attivo = true;
  private protos = new Map<string, Parte[][]>();
  private pezzi = new Map<string, THREE.Mesh>();
  private texIcone = new Map<string, THREE.Texture>();
  private urlIcone: Record<string, string> = {};
  private lista: EdificioDisegno[] = [];
  private finiti = new Map<string, { lod: { im: THREE.InstancedMesh; local: THREE.Matrix4 }[][]; icone: THREE.Points; cap: number }>();
  private siti = new Map<number, Sito>();
  private sporco = true;
  private ultimaCam = new THREE.Vector3(1e9, 0, 0);
  private fantasma: { tipo: string; obj: THREE.Group; ok: boolean | null } | null = null;
  private matOk = new THREE.MeshBasicMaterial({ color: 0x6fdc6f, transparent: true, opacity: 0.45, depthWrite: false });
  /** biche sui campi: posizioni (x, y, z, rotazione) di tutte, e una InstancedMesh per le sole vicine */
  private biche = new Float32Array(0);
  private nBiche = 0;
  private imBiche: (THREE.InstancedMesh | null)[] = [null, null];
  private camBiche = new THREE.Vector3(1e9, 0, 0);
  private matNo = new THREE.MeshBasicMaterial({ color: 0xe25b4a, transparent: true, opacity: 0.45, depthWrite: false });
  triangoli = 0;

  constructor(private terrain: TerrainRenderer) {}

  /** il taglio delle fasi in corso usa piani di ritaglio locali */
  prepara(renderer: THREE.WebGLRenderer) { renderer.localClippingEnabled = true; }

  /** modelli: un file di testo { props: {tipo: glb base64}, cantieri: {tipo|mucchi: glb base64}, icone: {tipo: png base64} } */
  async carica(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`edifici non trovati (${res.status})`);
    const pacco = (await res.json()) as { props: Record<string, string>; cantieri: Record<string, string>; icone: Record<string, string> };
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const leggi = async (b64: string) => {
      const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const g = await loader.parseAsync(buf.buffer, ""); g.scene.updateMatrixWorld(true); return g.scene;
    };
    // tutti i file letti insieme (non uno dopo l'altro): la decodifica delle texture procede in parallelo
    const [props, cantieri] = await Promise.all([
      Promise.all(Object.entries(pacco.props).map(async ([tipo, b64]) => [tipo, await leggi(b64)] as const)),
      Promise.all(Object.values(pacco.cantieri).map((b64) => leggi(b64))),
    ]);
    for (const [tipo, sc] of props) {
      const lods: Parte[][] = [];
      for (let i = 0; i < 3; i++) {
        const o = sc.getObjectByName(`${tipo}_LOD${i}`); if (!o) continue;
        const parti: Parte[] = [];
        // la matrice del nodo va tenuta: la compressione meshopt ci mette la scala che riporta i vertici alle misure vere
        o.traverse((m) => { const me = m as THREE.Mesh; if (me.isMesh) parti.push({ geometry: me.geometry, material: this.materiale(me.material as THREE.MeshStandardMaterial), local: me.matrixWorld.clone() }); });
        lods.push(parti);
      }
      this.protos.set(tipo, lods);
    }
    for (const sc of cantieri) {
      sc.traverse((m) => {
        const me = m as THREE.Mesh; if (!me.isMesh) return;
        // con più primitive il nome del nodo è sul genitore
        const nome = /_F\d+_P\d+$|^M_|^A_|^U_/.test(me.name) ? me.name : me.parent?.name ?? me.name;
        const c = new THREE.Mesh(me.geometry, this.materiale(me.material as THREE.MeshStandardMaterial));
        c.applyMatrix4(me.matrixWorld); c.castShadow = true; c.receiveShadow = true; c.name = nome;
        this.pezzi.set(nome, c);
      });
    }
    for (const [tipo, b64] of Object.entries(pacco.icone)) {
      this.urlIcone[tipo] = `data:image/png;base64,${b64}`;
      const t = new THREE.TextureLoader().load(this.urlIcone[tipo]); t.colorSpace = THREE.SRGBColorSpace;
      this.texIcone.set(tipo, t);
    }
    this.pronto = true; this.sporco = true;
  }

  /** icone dei tipi (tipo → data URL), per il pannello di posa; vuoto finché carica() non ha finito */
  icone(): Record<string, string> { return { ...this.urlIcone }; }

  /** nuovo elenco dal nucleo (intero): si ridisegna al prossimo update */
  imposta(lista: EdificioDisegno[]) { this.lista = lista; this.sporco = true; }

  /**
   * Anteprima della posa: il modello finito trasparente, verde se si può posare, rosso se no (ok = null: non ancora saputo).
   * tipo = null la toglie. x, y: cella toccata (centro dell'impronta), come nel comando al nucleo.
   */
  anteprima(tipo: string | null, x = 0, y = 0, rot = 0, ok: boolean | null = null) {
    if (!tipo || !this.protos.has(tipo)) { if (this.fantasma) { this.group.remove(this.fantasma.obj); this.fantasma = null; } return; }
    if (!this.fantasma || this.fantasma.tipo !== tipo) {
      if (this.fantasma) this.group.remove(this.fantasma.obj);
      const obj = new THREE.Group();
      for (const p of this.protos.get(tipo)![1] ?? this.protos.get(tipo)![0]) { const m = new THREE.Mesh(p.geometry, this.matOk); m.applyMatrix4(p.local); obj.add(m); }
      this.group.add(obj); this.fantasma = { tipo, obj, ok: null };
    }
    const f = this.fantasma;
    this.posa(f.obj, tipo, x, y, rot);
    if (f.ok !== ok) { f.ok = ok; f.obj.traverse((m) => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).material = ok === false ? this.matNo : this.matOk; }); }
  }

  /**
   * Covoni sui campi (piano campi visibili, passo 9): una bica di 6 covoni ogni ~15 kg di grano sulle celle con stato 8,
   * fino a 4 per cella, in punti fissi dentro la cella (stesso campo → stesse posizioni a ogni giornata).
   * Va chiamata col messaggio {t:"campi"} del nucleo; le biche si disegnano solo vicino alla camera.
   */
  raccolto(campi: CampoRaccolto[]) {
    let n = 0;
    for (const c of campi) for (let i = 0; i < c.w * c.h; i++) if (c.stati[i] === STATO_COVONI && c.covoniKg[i] > 0) n += Math.min(MAX_BICHE_CELLA, Math.ceil(c.covoniKg[i] / KG_BICA));
    if (this.biche.length < n * 4) this.biche = new Float32Array(Math.ceil(n * 1.5) * 4 + 16);
    let k = 0;
    for (const c of campi) {
      const fini = c.cellaM / (this.terrain.toScene(1, 0)[0] - this.terrain.toScene(0, 0)[0]); // celle da 2 m per lato della cella del campo
      for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
        const q = j * c.w + i;
        if (c.stati[q] !== STATO_COVONI || !(c.covoniKg[q] > 0)) continue;
        const nb = Math.min(MAX_BICHE_CELLA, Math.ceil(c.covoniKg[q] / KG_BICA));
        const gx = (c.x0 + i) * fini, gy = (c.y0 + j) * fini;
        for (let b = 0; b < nb; b++) {
          // punti fissi: quattro quarti della cella, scostati da un hash della cella
          let h = Math.imul((c.x0 + i) * 73856093 ^ (c.y0 + j) * 19349663 ^ b * 83492791, 2654435761) >>> 0;
          const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return h / 4294967296; };
          const fx = gx + fini * (0.25 + 0.5 * (b & 1)) + (r() - 0.5) * fini * 0.3;
          const fy = gy + fini * (0.25 + 0.5 * (b >> 1)) + (r() - 0.5) * fini * 0.3;
          const [sx, sz] = this.terrain.toScene(fx, fy);
          this.biche[k * 4] = sx; this.biche[k * 4 + 1] = this.terrain.heightAt(sx, sz); this.biche[k * 4 + 2] = sz; this.biche[k * 4 + 3] = r() * Math.PI * 2;
          k++;
        }
      }
    }
    this.nBiche = k; this.camBiche.set(1e9, 0, 0);
  }

  update(camera: THREE.Camera) {
    this.group.visible = this.attivo;
    if (!this.pronto || !this.attivo) return;
    if (camera.position.distanceToSquared(this.camBiche) > 64) { this.camBiche.copy(camera.position); this.disponiBiche(camera.position); }
    if (this.sporco) { this.ricostruisci(); this.sporco = false; this.disponi(camera.position); this.ultimaCam.copy(camera.position); return; }
    if (camera.position.distanceToSquared(this.ultimaCam) > 0.25) { this.ultimaCam.copy(camera.position); this.disponi(camera.position); }
  }

  // ---------- interni ----------

  private disponiBiche(cp: THREE.Vector3) {
    const fine = this.pezzi.get("S_bica"), lont = this.pezzi.get("S_bica_1") ?? fine;
    if (!fine || !lont) return;
    const R2 = (RAGGIO_RACCOLTO + 20) ** 2, F2 = RAGGIO_BICA_FINE ** 2;
    const sel: number[][] = [[], []];
    for (let k = 0; k < this.nBiche; k++) {
      const dx = this.biche[k * 4] - cp.x, dz = this.biche[k * 4 + 2] - cp.z, d2 = dx * dx + dz * dz;
      if (d2 < R2) sel[d2 < F2 ? 0 : 1].push(k);
    }
    const o = new THREE.Object3D();
    [fine, lont].forEach((base, l) => {
      let im = this.imBiche[l];
      if (!im || im.instanceMatrix.count < sel[l].length) {
        if (im) { this.group.remove(im); im.dispose(); }
        im = this.imBiche[l] = new THREE.InstancedMesh(base.geometry, base.material, Math.ceil(sel[l].length * 1.5) + 8);
        // nastri di steli a due facce: senza DoubleSide metà covone sparisce
        const mt = (base.material as THREE.Material).clone(); mt.side = THREE.DoubleSide; im.material = mt;
        im.castShadow = !telefono && l === 0; im.receiveShadow = true; im.frustumCulled = false;
        this.group.add(im);
      }
      base.updateMatrix();
      im.count = 0;
      for (const k of sel[l]) {
        o.position.set(this.biche[k * 4], this.biche[k * 4 + 1], this.biche[k * 4 + 2]); o.rotation.set(0, this.biche[k * 4 + 3], 0);
        o.updateMatrix(); im.setMatrixAt(im.count++, o.matrix.clone().multiply(base.matrix));
      }
      im.instanceMatrix.needsUpdate = true;
    });
  }

  /** telefono: Lambert col solo colore cotto (l'occlusione è già nella texture) + luce del cielo come emissione */
  private leggeri = new Map<THREE.Material, THREE.Material>();
  private materiale(m: THREE.MeshStandardMaterial): THREE.Material {
    let l = this.leggeri.get(m);
    if (l) return l;
    if (!telefono) { const c = m.clone(); if (c.map) c.map.anisotropy = 4; l = c; }
    else l = new THREE.MeshLambertMaterial({ map: m.map, side: m.side, emissiveMap: m.map, emissive: new THREE.Color(1, 1, 1).multiplyScalar(AMBIENTE_LAMBERT) });
    this.leggeri.set(m, l); return l;
  }

  /** centro dell'impronta in scena, a quota del terreno, ruotato come l'impronta */
  private posa(o: THREE.Object3D, tipo: string, x: number, y: number, rot: number) {
    const p = impronta(DATI.edifici[tipo], x, y, (rot & 3) as Rotazione);
    const [sx, sz] = this.terrain.toScene(p.x0 + (p.w - 1) / 2, p.y0 + (p.h - 1) / 2);
    o.position.set(sx, this.terrain.heightAt(sx, sz), sz); o.rotation.set(0, (-(rot & 3) * Math.PI) / 2, 0); o.updateMatrixWorld(true);
  }

  private ricostruisci() {
    // edifici finiti: capienza delle istanze per tipo
    const conta = new Map<string, number>();
    for (const e of this.lista) if (!e.cant && this.protos.has(e.tipo)) conta.set(e.tipo, (conta.get(e.tipo) ?? 0) + 1);
    for (const [tipo, n] of conta) {
      const f = this.finiti.get(tipo);
      if (f && f.cap >= n) continue;
      if (f) { for (const l of f.lod) for (const b of l) { this.group.remove(b.im); b.im.dispose(); } this.group.remove(f.icone); f.icone.geometry.dispose(); }
      const cap = Math.max(8, n * 2);
      const lod = this.protos.get(tipo)!.map((parti, lv) => parti.map((pt) => {
        const im = new THREE.InstancedMesh(pt.geometry, pt.material, cap);
        im.castShadow = lv === 0; im.receiveShadow = lv < 2; im.frustumCulled = false; im.count = 0;
        this.group.add(im); return { im, local: pt.local };
      }));
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(cap * 3), 3)); g.setDrawRange(0, 0);
      const icone = new THREE.Points(g, new THREE.PointsMaterial({ map: this.texIcone.get(tipo) ?? null, size: telefono ? 30 : 36, sizeAttenuation: false, transparent: true, alphaTest: 0.2, fog: false, depthWrite: false }));
      icone.frustumCulled = false; icone.renderOrder = 2; this.group.add(icone);
      this.finiti.set(tipo, { lod, icone, cap });
    }
    // cantieri: si crea il gruppo la prima volta, poi si aggiorna; quelli finiti o tolti si buttano
    const vivi = new Set<number>();
    for (const e of this.lista) {
      if (!e.cant) continue;
      vivi.add(e.id);
      let s = this.siti.get(e.id);
      if (!s || s.tipo !== e.tipo) { if (s) this.butta(e.id); const nuovo = this.nuovoSito(e); if (!nuovo) continue; s = nuovo; this.siti.set(e.id, s); }
      this.posa(s.gruppo, e.tipo, e.x, e.y, e.rot);
      this.mostraSito(s, e.cant);
    }
    for (const id of [...this.siti.keys()]) if (!vivi.has(id)) this.butta(id);
  }

  private butta(id: number) {
    const s = this.siti.get(id); if (!s) return;
    this.group.remove(s.gruppo);
    for (const m of Object.values(s.mucchi)) m?.im?.dispose();
    this.siti.delete(id);
  }

  private nuovoSito(e: EdificioDisegno): Sito | null {
    const d = DATI.edifici[e.tipo]; if (!d) return null;
    const gruppo = new THREE.Group(); this.group.add(gruppo);
    const passi: Sito["passi"] = [], passiFase: number[] = [];
    let hMax = 0;
    for (let k = 0; this.pezzi.has(`${e.tipo}_F${k}_P0`); k++) {
      let j = 0;
      for (; this.pezzi.has(`${e.tipo}_F${k}_P${j}`); j++) {
        const base = this.pezzi.get(`${e.tipo}_F${k}_P${j}`)!;
        const mesh = base.clone(); mesh.material = (base.material as THREE.Material).clone();
        const piano = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
        (mesh.material as THREE.Material).clippingPlanes = [piano]; (mesh.material as THREE.Material).clipShadows = true;
        mesh.visible = false; gruppo.add(mesh);
        const b = new THREE.Box3().setFromObject(mesh); // coordinate del gruppo (non ancora posato)
        passi.push({ mesh, fase: k, passo: j, h0: b.min.y, h1: b.max.y, piano }); hMax = Math.max(hMax, b.max.y);
      }
      passiFase.push(j);
    }
    // scala a pioli appoggiata al muro (lato +Z), dalla prima fase in altezza alla fine
    let scala: THREE.Object3D | null = null;
    const faseScala = d.fasi.findIndex((f) => /pareti|graticcio|travi|piano/.test(f.nome));
    const sp = this.pezzi.get("A_scala");
    if (sp && passi.length) {
      const muro = new THREE.Box3(); passi.forEach((p) => { if (p.fase === 0) muro.union(new THREE.Box3().setFromObject(p.mesh)); });
      const inner = sp.clone(); inner.rotation.y = Math.PI / 2;
      scala = new THREE.Group(); scala.add(inner); scala.position.set(0, 0, muro.max.z + 0.95); scala.rotation.x = -0.26;
      scala.visible = false; gruppo.add(scala);
    }
    // mucchi davanti al cantiere, uno per materiale, fatti di pezzi
    const p = impronta(d, 0, 0, 0);
    const mucchi: Sito["mucchi"] = {};
    const usati = MATERIALI.filter((m) => d.materialiKg[m]);
    usati.forEach((mat, i) => {
      const mu = this.nuovoMucchio(mat, (d.materialiKg[mat] ?? 0) * 1.5 + (mat === "paglia" ? 2000 : 0), e.id * 31 + i); if (!mu) return;
      const o = (mu.im ?? mu.mucchio)!;
      o.position.set(p.w + 1.5, 0, (i - (usati.length - 1) / 2) * 3.8); o.rotation.y = Math.PI / 2;
      gruppo.add(o); mucchi[mat] = mu;
    });
    return { tipo: e.tipo, gruppo, passi, passiFase, hMax, scala, faseScala, mucchi };
  }

  private nuovoMucchio(mat: Materiale, kgMax: number, seme: number): Mucchio | null {
    const P = PEZZI[mat];
    if (!P) {
      const base = this.pezzi.get(`M_${mat}`); if (!base) return null;
      const m = base.clone(); m.visible = false;
      return { im: null, mucchio: m, kgPezzo: 0, n: 0 };
    }
    const pz = this.pezzi.get(`U_${mat}`); if (!pz) return null;
    const n = Math.min(600, Math.ceil(kgMax / P.kg) + 2);
    const im = new THREE.InstancedMesh(pz.geometry, pz.material, n);
    im.castShadow = true; im.receiveShadow = true; im.count = 0;
    // posti dal basso verso l'alto, una pila dopo l'altra: si prende dalla cima dell'ultima
    const larga = P.base * P.d + 0.5, m4 = new THREE.Matrix4(), rot = new THREE.Matrix4();
    let k = 0;
    for (let pila = 0; k < n; pila++)
      for (let fila = 0; fila < P.base && k < n; fila++)
        for (let j = 0; j < P.base - fila && k < n; j++)
          for (let q = 0; q < P.file && k < n; q++, k++) {
            const a = hash(seme, k), b = hash(seme + 7, k);
            const giro = mat === "pietra" ? a * Math.PI * 2 : (a - 0.5) * 0.06;
            m4.makeTranslation((q - (P.file - 1) / 2) * P.passo + (b - 0.5) * 0.08, fila * P.d * 0.87, pila * larga + P.d / 2 + (j + fila / 2) * P.d)
              .multiply(rot.makeRotationY(giro)).multiply(pz.matrix);
            im.setMatrixAt(k, m4);
          }
    return { im, mucchio: null, kgPezzo: P.kg, n };
  }

  private mostraSito(s: Sito, c: NonNullable<EdificioDisegno["cant"]>) {
    const nTerreno = c.nFasi - s.passiFase.length; // taglio e spianamento vengono prima e non hanno modello
    for (const p of s.passi) {
      const idx = nTerreno + p.fase;
      // la fase in corso: i suoi passi uno dopo l'altro (parti uguali del lavoro), ognuno cresce dal basso
      const n = s.passiFase[p.fase];
      const q = idx < c.fase ? 1 : idx === c.fase ? Math.min(1, Math.max(0, c.quota * n - p.passo)) : 0;
      p.mesh.visible = q > 0;
      p.piano.constant = s.gruppo.position.y + (q >= 1 ? s.hMax + 1 : p.h0 + 0.03 + q * (p.h1 - p.h0));
    }
    if (s.scala) s.scala.visible = s.faseScala >= 0 && c.fase >= nTerreno + s.faseScala;
    for (const mat of MATERIALI) {
      const m = s.mucchi[mat]; if (!m) continue;
      const kg = c.kg[mat] ?? 0;
      if (m.mucchio) { m.mucchio.visible = kg > 20; m.mucchio.scale.setScalar(Math.cbrt(Math.max(kg, 1) / 1000)); }
      // pezzi interi: un fascio portato a metà non c'è ancora, uno usato a metà è già sul tetto
      else m.im!.count = Math.max(0, Math.min(m.n, Math.floor(kg / m.kgPezzo + 1e-6)));
    }
  }

  /** livelli di dettaglio degli edifici finiti; solo quando la camera si sposta */
  private disponi(cp: THREE.Vector3) {
    const tmp = new THREE.Matrix4(), o = new THREE.Object3D();
    const conta = new Map<string, number>();
    for (const f of this.finiti.values()) { for (const l of f.lod) for (const b of l) b.im.count = 0; }
    let tri = 0;
    for (const e of this.lista) {
      if (e.cant) continue;
      const f = this.finiti.get(e.tipo); if (!f) continue;
      this.posa(o, e.tipo, e.x, e.y, e.rot);
      const d = cp.distanceTo(o.position);
      const lv = d < LOD_DIST[0] ? 0 : d < LOD_DIST[1] ? 1 : d < LOD_DIST[2] ? 2 : 3;
      if (lv === 3) {
        const k = conta.get(e.tipo) ?? 0; conta.set(e.tipo, k + 1);
        (f.icone.geometry.attributes.position as THREE.BufferAttribute).setXYZ(k, o.position.x, o.position.y + 8, o.position.z);
        continue;
      }
      for (const b of f.lod[Math.min(lv, f.lod.length - 1)]) {
        b.im.setMatrixAt(b.im.count++, tmp.multiplyMatrices(o.matrixWorld, b.local));
        tri += (b.im.geometry.index ? b.im.geometry.index.count : b.im.geometry.attributes.position.count) / 3;
      }
    }
    for (const [tipo, f] of this.finiti) {
      for (const l of f.lod) for (const b of l) b.im.instanceMatrix.needsUpdate = true;
      f.icone.geometry.setDrawRange(0, conta.get(tipo) ?? 0); f.icone.geometry.attributes.position.needsUpdate = true;
    }
    this.triangoli = tri;
  }
}
