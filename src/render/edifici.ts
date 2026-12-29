import * as THREE from "three";
import { celleDi, toccaRettangolo } from "../core/celleMucchio";
import { conFuochi } from "./fuochi_shader";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { TerrainRenderer } from "./terrain";
import { telefono } from "./scena";
import { usati } from "./istanze";
import { tintaCasa } from "./poderi";
import { quotaPavimento } from "./basamenti";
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
const LOD_DIST = telefono ? [50, 150, 500] : [70, 170, 500];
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
  /** ampliamento a campate (DECISO utente 2026-12-15): campate finite e cantiere di quella in corso (la numero campate+1) */
  campate?: number;
  campataCant?: null | { fase: number; nFasi: number; quota: number; kg: Partial<Record<Materiale, number>> };
  /** solo aie finite (passo 10 dei campi): grano ancora in covoni, grano trebbiato non ancora al granaio, paglia sull'aia */
  aia?: {
    covoniKg: number; granoKg: number; pagliaKg: number; pulaKg?: number;
    /** aiata in lavorazione (grano kg, non contato in covoniKg): 1 stendere, 2 battere, 3 spagliare, 4 ventilare; quota 0..1 della fase */
    aiata?: { kg: number; fase: 1 | 2 | 3 | 4; quota: number } | null;
  };
}

/** di notte pareti e tetti vicini ai fuochi accesi prendono il bagliore arancio (src/render/fuochi_shader.ts, luci.ts) */
/** Ogni edificio un po' diverso: paglia più o meno vecchia, argilla più chiara o più scura, legno più o meno scurito.
 *  Variazione lieve e fissa per edificio (dall'id) e per parte del modello (tetto, muro, pali hanno tinte separate). */
function tinta(id: number, parte: number, out: THREE.Color) {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(parte + 7, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  const a = (h & 1023) / 1023, b = ((h >>> 10) & 1023) / 1023;
  const luce = 0.9 + 0.16 * a, caldo = (b - 0.5) * 0.1; // ±5% più caldo o più grigio
  return out.setRGB(luce * (1 + caldo), luce, luce * (1 - caldo * 1.4));
}

const acceso = <T extends THREE.Material>(m: T): T => {
  // sul telefono la luce del cielo è emissione: deve seguire anche lei la tinta dell'edificio, se no le differenze si dimezzano
  m.onBeforeCompile = (sh) => { conFuochi(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif"); };
  return m;
};

/** tipi scaricati appena arriva l'indice: le capanne di partenza ci sono già nel mondo (v44: 40 capanne) */
const PRIMA = ["capanna_ovale", "capanna_rettangolare"];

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

type Pezzo = { kg: number; d: number; base: number; file: number; passo: number };
/** sull'aia: covone steso (kg di GRANO per covone [Ipotesi] ~2,5) e fasci di paglia come nei cantieri */
const PEZZO_COVONE: Pezzo = { kg: 2.5, d: 0.34, base: 8, file: 3, passo: 1.12 };
/** covoni disegnati al massimo su un'aia (kg di grano): due cataste da ~8 m; il resto resta nei numeri */
const KG_COVONI_AIA = 600;
/** mucchio di grano: il modello vale ~200 kg e si scala col volume */
/** aiata del modello (M_aiata) e pula (M_pula): kg di grano e di pula a cui il modello ha scala 1 [Ipotesi] */
const KG_AIATA = 300, KG_PULA = 100;
const KG_MUCCHIO_GRANO = 200; // ~0,25 m³ di farro (~0,75 t/m³ [Ipotesi])
/** mucchio del cantiere. Pezzi interi (im): ogni pezzo si posa sul terreno sotto di lui; `pos`, `quota` e `raggio` servono a riposarli */
type Mucchio = { im: THREE.InstancedMesh | null; mucchio: THREE.Object3D | null; kgPezzo: number; n: number; pos?: Float32Array; quota?: Float32Array; raggio?: number; cercato?: boolean; celle?: Int32Array; versione?: number };
interface Sito {
  tipo: string; gruppo: THREE.Group;
  passi: { mesh: THREE.Mesh; fase: number; passo: number; h0: number; h1: number; piano: THREE.Plane }[];
  passiFase: number[]; hMax: number; scala: THREE.Object3D | null; faseScala: number;
  mucchi: Partial<Record<Materiale, Mucchio>>;
}

/** da questo id in su: capanne fuori dalla mappa di gioco, solo aspetto (src/main.ts, villaggi) */
export const ID_FUORI = 1e6;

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
  /** mucchi sulle aie finite: covoni, grano, paglia */
  private aie = new Map<number, { gruppo: THREE.Group; covoni: Mucchio | null; grano: Mucchio | null; paglia: Mucchio | null;
    aiata: THREE.Object3D | null; matAiata: THREE.MeshLambertMaterial | null; pula: THREE.Object3D | null; colAiata: THREE.Color }>();
  private biche = new Float32Array(0);
  private nBiche = 0;
  private imBiche: (THREE.InstancedMesh | null)[] = [null, null];
  private camBiche = new THREE.Vector3(1e9, 0, 0);
  private matNo = new THREE.MeshBasicMaterial({ color: 0xe25b4a, transparent: true, opacity: 0.45, depthWrite: false });
  triangoli = 0;
  /** edifici finiti disegnati altrove (src/render/poderi.ts): qui restano cantiere, icona e anteprima */
  altrove: ((e: EdificioDisegno) => boolean) | null = null;
  /** edifici fatti dal codice (src/render/officine.ts), senza file: il modello serve qui solo per anteprima e misure */
  /** tipi col modello finito rifatto dal codice, tre livelli di dettaglio: dei file restano i pezzi del cantiere */
  rifatti: ((tipo: string) => Parte[][] | null) | null = null;
  fattiDaCodice: ((tipo: string) => Parte[] | null) | null = null;

  constructor(private terrain: TerrainRenderer) {}

  /** il taglio delle fasi in corso usa piani di ritaglio locali */
  prepara(renderer: THREE.WebGLRenderer) { renderer.localClippingEnabled = true; }

  /**
   * Modelli. Pacco v2 (tools/edifici_pacco.mjs): l'indice { versione: 2, indice: {tipo: url relativo}, mucchi, icone } arriva
   * subito; i modelli di ogni tipo { props, cantiere? } si scaricano solo quando servono (edificio nel mondo, campata,
   * anteprima di posa), le capanne per prime. Resta letto anche il pacco unico di prima { props, cantieri, icone }.
   */
  async carica(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`edifici non trovati (${res.status})`);
    const pacco = (await res.json()) as {
      versione?: number; indice?: Record<string, string>; mucchi?: string;
      props?: Record<string, string>; cantieri?: Record<string, string>; icone: Record<string, string>;
    };
    this.loader = new GLTFLoader(); this.loader.setMeshoptDecoder(MeshoptDecoder);
    if (pacco.indice && pacco.mucchi) {
      this.urlBase = new URL(url, typeof document !== "undefined" ? document.baseURI : undefined).href; this.indice = pacco.indice;
      this.leggiCantiere(await this.leggi(pacco.mucchi));
      for (const t of PRIMA) void this.richiedi(t); // le capanne di partenza servono subito
    } else {
      // pacco unico: tutti i file letti insieme (la decodifica delle texture procede in parallelo)
      const [props, cantieri] = await Promise.all([
        Promise.all(Object.entries(pacco.props ?? {}).map(async ([tipo, b64]) => [tipo, await this.leggi(b64)] as const)),
        Promise.all(Object.values(pacco.cantieri ?? {}).map((b64) => this.leggi(b64))),
      ]);
      for (const [tipo, sc] of props) { this.leggiProps(tipo, sc); this.caricati.add(tipo); }
      for (const sc of cantieri) this.leggiCantiere(sc);
    }
    for (const [tipo, b64] of Object.entries(pacco.icone)) {
      this.urlIcone[tipo] = `data:image/png;base64,${b64}`;
      const t = new THREE.TextureLoader().load(this.urlIcone[tipo]); t.colorSpace = THREE.SRGBColorSpace;
      this.texIcone.set(tipo, t);
    }
    this.pronto = true; this.sporco = true;
  }

  private loader: GLTFLoader | null = null;
  private urlBase = "";
  private indice: Record<string, string> = {};
  /** tipi con i modelli già letti (o senza file: niente da aspettare) */
  private caricati = new Set<string>();
  private inCorso = new Map<string, Promise<void>>();
  private ultimaAnteprima: [string, number, number, number, boolean | null] | null = null;

  private async leggi(b64: string) {
    const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const g = await this.loader!.parseAsync(buf.buffer, ""); g.scene.updateMatrixWorld(true); return g.scene;
  }

  private leggiProps(tipo: string, sc: THREE.Object3D) {
    const lods: Parte[][] = [];
    for (let i = 0; i < 3; i++) {
      const o = sc.getObjectByName(`${tipo}_LOD${i}`); if (!o) continue;
      const parti: Parte[] = [];
      // la matrice del nodo va tenuta: la compressione meshopt ci mette la scala che riporta i vertici alle misure vere
      o.traverse((m) => { const me = m as THREE.Mesh; if (me.isMesh) parti.push({ geometry: me.geometry, material: this.materiale(me.material as THREE.MeshStandardMaterial), local: me.matrixWorld.clone() }); });
      lods.push(parti);
    }
    this.protos.set(tipo, this.rifatti?.(tipo) ?? lods);
  }

  private leggiCantiere(sc: THREE.Object3D) {
    sc.traverse((m) => {
      const me = m as THREE.Mesh; if (!me.isMesh) return;
      // con più primitive il nome del nodo è sul genitore
      const nome = /_F\d+_P\d+$|^M_|^A_|^U_/.test(me.name) ? me.name : me.parent?.name ?? me.name;
      const c = new THREE.Mesh(me.geometry, this.materiale(me.material as THREE.MeshStandardMaterial));
      c.applyMatrix4(me.matrixWorld); c.castShadow = true; c.receiveShadow = true; c.name = nome;
      this.pezzi.set(nome, c);
    });
  }

  /** i modelli del tipo ci sono? Se no li chiede (una volta) e ridisegna quando arrivano. */
  private haModelli(tipo: string): boolean {
    if (this.caricati.has(tipo)) return true;
    const fatto = this.fattiDaCodice?.(tipo); if (fatto) { this.protos.set(tipo, [fatto, fatto, fatto]); this.caricati.add(tipo); return true; }
    void this.richiedi(tipo); return false;
  }

  private richiedi(tipo: string): Promise<void> {
    if (this.caricati.has(tipo)) return Promise.resolve();
    let p = this.inCorso.get(tipo);
    if (p) return p;
    const rel = this.indice[tipo];
    if (!rel || !this.loader) { this.caricati.add(tipo); return Promise.resolve(); }
    p = (async () => {
      try {
        const res = await fetch(new URL(rel, this.urlBase).href);
        if (!res.ok) throw new Error(`${res.status}`);
        const f = (await res.json()) as { props: string; cantiere?: string };
        const [props, cant] = await Promise.all([this.leggi(f.props), f.cantiere ? this.leggi(f.cantiere) : Promise.resolve(null)]);
        this.leggiProps(tipo, props); if (cant) this.leggiCantiere(cant);
      } catch (err) {
        console.warn(`edificio ${tipo} non caricato`, err);
      }
      // anche se è fallito: niente nuove richieste a ogni ridisegno (si disegna senza)
      this.caricati.add(tipo); this.inCorso.delete(tipo); this.sporco = true;
      const a = this.ultimaAnteprima; if (a && a[0] === tipo) this.anteprima(...a);
    })();
    this.inCorso.set(tipo, p);
    return p;
  }

  /** le parti del modello più semplice di un tipo, per chi lo disegna altrove (src/render/carta.ts) */
  async modello(tipo: string): Promise<Parte[]> { await this.richiedi(tipo); return this.protos.get(tipo)?.at(-1) ?? []; }

  /** icone dei tipi (tipo → data URL), per il pannello di posa; vuoto finché carica() non ha finito */
  icone(): Record<string, string> { return { ...this.urlIcone }; }

  /** tipo senza file nel pacco, col modello fatto dal codice (mercato): serve all'anteprima di posa e all'icona; da finito lo disegna `altrove` */
  aggiungi(tipo: string, parti: { geometry: THREE.BufferGeometry; material: THREE.Material }[], icona: string) {
    this.protos.set(tipo, [parti.map((p) => ({ ...p, local: new THREE.Matrix4() }))]); this.caricati.add(tipo); this.urlIcone[tipo] = icona;
    const t = new THREE.TextureLoader().load(icona); t.colorSpace = THREE.SRGBColorSpace; this.texIcone.set(tipo, t); this.sporco = true;
  }

  /** nuovo elenco dal nucleo (intero): si ridisegna al prossimo update */
  imposta(lista: EdificioDisegno[]) { this.lista = lista; this.sporco = true; }

  /**
   * Anteprima della posa: il modello finito trasparente, verde se si può posare, rosso se no (ok = null: non ancora saputo).
   * tipo = null la toglie. x, y: cella toccata (centro dell'impronta), come nel comando al nucleo.
   */
  anteprima(tipo: string | null, x = 0, y = 0, rot = 0, ok: boolean | null = null) {
    this.ultimaAnteprima = tipo ? [tipo, x, y, rot, ok] : null;
    if (!tipo || !this.haModelli(tipo) || !this.protos.has(tipo)) { if (this.fantasma) { this.group.remove(this.fantasma.obj); this.fantasma = null; } return; }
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
        const mt = acceso((base.material as THREE.Material).clone()); mt.side = THREE.DoubleSide; im.material = mt;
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
    acceso(l); this.leggeri.set(m, l); return l;
  }

  /** centro dell'impronta in scena, a quota del terreno, ruotato come l'impronta */
  posa(o: THREE.Object3D, tipo: string, x: number, y: number, rot: number) {
    const p = impronta(DATI.edifici[tipo], x, y, (rot & 3) as Rotazione);
    const [sx, sz] = this.terrain.toScene(p.x0 + (p.w - 1) / 2, p.y0 + (p.h - 1) / 2);
    // pavimento alla quota dello spiano (o appena sotto il punto più alto): sui pendii il basamento di pietre fa il livello
    o.position.set(sx, quotaPavimento(this.terrain, tipo, x, y, rot) ?? this.terrain.heightAt(sx, sz), sz); o.rotation.set(0, (-(rot & 3) * Math.PI) / 2, 0); o.updateMatrixWorld(true);
  }

  /** campata numero k (1 = la prima): dopo la base sul lato +x del modello, centrata a base/2 + (k-0,5)·lunghezza */
  private posaCampata(o: THREE.Object3D, e: EdificioDisegno, k: number) {
    const d = DATI.edifici[e.tipo], c = d.campata!;
    this.posa(o, e.tipo, e.x, e.y, e.rot);
    o.translateX(d.impronta[0] + (k - 0.5) * c.celle * 2); // celle da 2 m: base lunga impronta[0]·2, metà = impronta[0]
    o.updateMatrixWorld(true); // stessa quota della base: la campata poggia sullo stesso basamento
  }

  private ricostruisci() {
    // edifici finiti: capienza delle istanze per tipo
    const conta = new Map<string, number>();
    for (const e of this.lista) if (!e.cant && this.haModelli(e.tipo) && this.protos.has(e.tipo)) {
      conta.set(e.tipo, (conta.get(e.tipo) ?? 0) + 1);
      const tc = `${e.tipo}_campata`;
      if ((e.campate ?? 0) > 0 && this.haModelli(tc) && this.protos.has(tc)) conta.set(tc, (conta.get(tc) ?? 0) + e.campate!);
    }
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
      if (!this.haModelli(e.tipo)) continue; // i pezzi del cantiere arrivano col file del tipo
      let s = this.siti.get(e.id);
      if (!s || s.tipo !== e.tipo) { if (s) this.butta(e.id); const nuovo = this.nuovoSito(e); if (!nuovo) continue; s = nuovo; this.siti.set(e.id, s); }
      this.posa(s.gruppo, e.tipo, e.x, e.y, e.rot);
      this.mostraSito(s, e.cant);
    }
    // campata in costruzione: un cantiere a parte (chiave negativa), sul posto della campata numero campate+1
    for (const e of this.lista) {
      if (e.cant || !e.campataCant || !DATI.edifici[e.tipo]?.campata) continue;
      const id = -e.id - 1; vivi.add(id);
      if (!this.haModelli(`${e.tipo}_campata`)) continue;
      let s = this.siti.get(id);
      if (!s) { const nuovo = this.nuovoSito(e, true); if (!nuovo) continue; s = nuovo; this.siti.set(id, s); }
      this.posaCampata(s.gruppo, e, (e.campate ?? 0) + 1);
      this.mostraSito(s, e.campataCant);
    }
    for (const id of [...this.siti.keys()]) if (!vivi.has(id)) this.butta(id);
    // aie finite: covoni portati dai campi, grano trebbiato, paglia (solo quelli che ci sono davvero)
    const aieVive = new Set<number>();
    for (const e of this.lista) {
      if (e.cant || !e.aia) continue;
      aieVive.add(e.id);
      let a = this.aie.get(e.id);
      if (!a) {
        const gruppo = new THREE.Group(); this.group.add(gruppo);
        // covoni accatastati fuori dal cordolo da un lato, paglia dall'altro, grano al centro dove si batte (aia: raggio ~4,6 m)
        const covoni = this.nuovoMucchio("covone", KG_COVONI_AIA, e.id * 17 + 1), grano = this.nuovoMucchio("grano", 0, 0), paglia = this.nuovoMucchio("paglia", 2400, e.id * 17 + 3);
        if (covoni?.im) { covoni.im.position.set(-6.4, 0, -4.2); gruppo.add(covoni.im); covoni.im.material = this.doppia(covoni.im.material as THREE.Material); }
        if (grano?.mucchio) { grano.mucchio.position.set(0, 0.06, 0); gruppo.add(grano.mucchio); }
        if (paglia?.im) { paglia.im.position.set(6.0, 0, -3.6); gruppo.add(paglia.im); }
        // aiata sparsa sul pavimento (materiale proprio: si scurisce mentre si batte) e pula sottovento fuori dal cordolo
        const aiata = this.scalabile("M_aiata"), pula = this.scalabile("M_pula");
        let matAiata: THREE.MeshLambertMaterial | null = null, colAiata = new THREE.Color(1, 1, 1);
        if (aiata) {
          const me = aiata.children[0] as THREE.Mesh; matAiata = acceso((me.material as THREE.MeshLambertMaterial).clone()); me.material = matAiata; colAiata = matAiata.color.clone();
          aiata.position.set(0, 0.08, 0); gruppo.add(aiata);
        }
        if (pula) { pula.position.set(0.5, 0, 6.2); gruppo.add(pula); }
        a = { gruppo, covoni, grano, paglia, aiata, matAiata, pula, colAiata }; this.aie.set(e.id, a);
      }
      this.posa(a.gruppo, e.tipo, e.x, e.y, e.rot);
      const { covoniKg, granoKg, pagliaKg } = e.aia;
      if (a.covoni?.im) a.covoni.im.count = Math.min(a.covoni.n, Math.floor(covoniKg / PEZZO_COVONE.kg + 1e-6));
      if (a.grano?.mucchio) { a.grano.mucchio.visible = granoKg > 5; a.grano.mucchio.scale.setScalar(Math.cbrt(Math.max(granoKg, 1) / KG_MUCCHIO_GRANO)); }
      if (a.paglia?.im) a.paglia.im.count = Math.min(a.paglia.n, Math.floor(pagliaKg / (PEZZI.paglia?.kg ?? 12) + 1e-6));
      this.mostraAiata(a, e.aia);
    }
    for (const [id, a] of [...this.aie]) if (!aieVive.has(id)) { this.group.remove(a.gruppo); a.covoni?.im?.dispose(); a.paglia?.im?.dispose(); this.aie.delete(id); }
  }

  /**
   * Fasi della battitura sull'aia (richiesta utente): 1 stendere = lo strato di spighe cresce; 2 battere = si abbassa e si scurisce
   * (paglia schiacciata, chicchi usciti); 3 spagliare = lo strato si assottiglia e sparisce mentre la paglia va nel mucchio;
   * 4 ventilare = resta un cumulo di grano e pula al centro che cala, la pula sottovento cresce.
   */
  private mostraAiata(a: NonNullable<ReturnType<typeof this.aie.get>>, s: NonNullable<EdificioDisegno["aia"]>) {
    const t = s.aiata, q = Math.min(1, Math.max(0, t?.quota ?? 0));
    const spessore = t ? Math.min(1.3, Math.max(0.4, t.kg / KG_AIATA)) : 0;
    if (a.aiata) {
      let h = 0, scuro = 0;
      if (t?.fase === 1) h = 0.15 + 0.85 * q;
      else if (t?.fase === 2) { h = 1 - 0.65 * q; scuro = q; }
      else if (t?.fase === 3) { h = 0.12 + 0.23 * (1 - q); scuro = 1; if (q >= 1) h = 0; }
      a.aiata.visible = h > 0.02;
      a.aiata.scale.set(1, Math.max(0.02, h * spessore), 1);
      a.matAiata?.color.copy(a.colAiata).multiplyScalar(1 - 0.45 * scuro);
    }
    // in ventilazione il cumulo al centro è grano + pula ancora misti: si usa il mucchio di grano, più grande all'inizio
    if (t?.fase === 4 && a.grano?.mucchio) {
      const kg = s.granoKg + t.kg * (1 - q) * 1.3;
      a.grano.mucchio.visible = true; a.grano.mucchio.scale.setScalar(Math.cbrt(Math.max(kg, 1) / KG_MUCCHIO_GRANO));
    }
    if (a.pula) {
      const kg = s.pulaKg ?? (t?.fase === 4 ? t.kg * 0.3 * q : 0);
      a.pula.visible = kg > 3; a.pula.scale.setScalar(Math.cbrt(Math.max(kg, 1) / KG_PULA));
    }
  }

  /**
   * Mucchio che si scala (argilla, grano, aiata, pula): la copia del pezzo dentro un gruppo, e si scala il gruppo.
   * Il pezzo ha già una sua scala (con meshopt le posizioni sono quantizzate e la scala del nodo le riporta in metri):
   * scalare il pezzo stesso la cancellerebbe e il mucchio diventerebbe minuscolo.
   */
  private scalabile(nome: string): THREE.Group | null {
    const base = this.pezzi.get(nome); if (!base) return null;
    const g = new THREE.Group(); g.add(base.clone()); g.visible = false; return g;
  }

  /** copia DoubleSide di un materiale (covoni a nastri di steli) */
  private doppie = new Map<THREE.Material, THREE.Material>();
  private doppia(m: THREE.Material): THREE.Material {
    let d = this.doppie.get(m); if (!d) { d = acceso(m.clone()); d.side = THREE.DoubleSide; this.doppie.set(m, d); } return d;
  }

  private butta(id: number) {
    const s = this.siti.get(id); if (!s) return;
    this.group.remove(s.gruppo);
    for (const m of Object.values(s.mucchi)) m?.im?.dispose();
    this.siti.delete(id);
  }

  private nuovoSito(e: EdificioDisegno, campata = false): Sito | null {
    const base = DATI.edifici[e.tipo]; if (!base) return null;
    // campata: pezzi <tipo>_campata_F.., fasi e materiali della campata, mucchi davanti alla campata
    const d = campata ? (base.campata ? { ...base, fasi: base.campata.fasi, materialiKg: base.campata.materialiKg, impronta: [base.campata.celle, base.impronta[1]] as [number, number] } : null) : base;
    if (!d) return null;
    const pref = campata ? `${e.tipo}_campata` : e.tipo;
    const gruppo = new THREE.Group(); this.group.add(gruppo);
    const passi: Sito["passi"] = [], passiFase: number[] = [];
    let hMax = 0;
    for (let k = 0; this.pezzi.has(`${pref}_F${k}_P0`); k++) {
      let j = 0;
      for (; this.pezzi.has(`${pref}_F${k}_P${j}`); j++) {
        const base = this.pezzi.get(`${pref}_F${k}_P${j}`)!;
        const mesh = base.clone(); mesh.material = acceso((base.material as THREE.Material).clone()); // clone() non copia onBeforeCompile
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

  private nuovoMucchio(mat: Materiale | "covone" | "grano", kgMax: number, seme: number): Mucchio | null {
    const P = mat === "covone" ? PEZZO_COVONE : mat === "grano" ? undefined : PEZZI[mat];
    if (!P) {
      const m = this.scalabile(`M_${mat}`); if (!m) return null;
      return { im: null, mucchio: m, kgPezzo: 0, n: 0 };
    }
    const pz = this.pezzi.get(`U_${mat}`); if (!pz) return null;
    const n = Math.min(mat === "covone" ? 900 : 600, Math.ceil(kgMax / P.kg) + 2);
    const im = new THREE.InstancedMesh(pz.geometry, pz.material, n);
    im.castShadow = true; im.receiveShadow = true; im.count = 0;
    // posti dal basso verso l'alto, una pila dopo l'altra: si prende dalla cima dell'ultima
    const larga = P.base * P.d + 0.5, m4 = new THREE.Matrix4(), rot = new THREE.Matrix4();
    const pos = new Float32Array(2 * n), quota = new Float32Array(n);
    let k = 0;
    for (let pila = 0; k < n; pila++)
      for (let fila = 0; fila < P.base && k < n; fila++)
        for (let j = 0; j < P.base - fila && k < n; j++)
          for (let q = 0; q < P.file && k < n; q++, k++) {
            const a = hash(seme, k), b = hash(seme + 7, k);
            const giro = mat === "pietra" ? a * Math.PI * 2 : (a - 0.5) * (mat === "covone" ? 0.3 : 0.06);
            m4.makeTranslation((q - (P.file - 1) / 2) * P.passo + (b - 0.5) * 0.08, fila * P.d * 0.87, pila * larga + P.d / 2 + (j + fila / 2) * P.d)
              .multiply(rot.makeRotationY(giro)).multiply(pz.matrix);
            im.setMatrixAt(k, m4);
            pos[2 * k] = m4.elements[12]; pos[2 * k + 1] = m4.elements[14]; quota[k] = m4.elements[13];
          }
    return { im, mucchio: null, kgPezzo: P.kg, n, pos, quota, raggio: P.d / 2 };
  }

  /** mucchi del cantiere sul terreno vero: ogni pezzo alla quota del terreno sotto di lui, non a quella del pavimento.
   *  Il mucchio cerca il posto migliore con piccoli spostamenti (una volta sola); se il terreno sotto cambia, si riposa. Il terreno non si spiana. */
  private riposaMucchi(s: Sito) {
    const T = this.terrain, gruppo = s.gruppo;
    gruppo.updateMatrixWorld(true);
    const gy = gruppo.getWorldPosition(new THREE.Vector3()).y, v = new THREE.Vector3();
    // quota del terreno nel punto (lx, lz) del gruppo, con un campione per lato del pezzo
    // `raccolti` riceve i punti di scena campionati: servono a sapere da quali celle dipende il mucchio
    const quotaIn = (lx: number, lz: number, r: number, M: THREE.Matrix4 | null, raccolti?: [number, number][]) => {
      let h = -Infinity;
      for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
        v.set(lx + dx, 0, lz + dz); if (M) v.applyMatrix4(M); gruppo.localToWorld(v); h = Math.max(h, T.heightAt(v.x, v.z));
        raccolti?.push([v.x, v.z]);
      }
      return h;
    };
    const { dimensione, cellaM, meta } = T.griglia;
    for (const mat of MATERIALI) {
      const mu = s.mucchi[mat]; if (!mu) continue;
      if (mu.mucchio) { // mucchio di un modello intero: una sola quota, al centro
        const o = mu.mucchio; o.position.y = quotaIn(o.position.x, o.position.z, 0.3, null) - gy; continue;
      }
      const im = mu.im; if (!im || !mu.pos || !mu.quota || mu.raggio === undefined) continue;
      const r = mu.raggio, n = mu.n;
      im.updateMatrix();
      if (!mu.cercato) { // il posto migliore: il pezzo più basso e il più alto sotto il mucchio devono essere i più vicini possibili
        mu.cercato = true;
        const x0 = im.position.x, z0 = im.position.z, base = [...Array(n).keys()].filter((k) => mu.quota![k] < r);
        let migliore = -Infinity, dx0 = 0, dz0 = 0;
        for (const dx of [0, -0.5, 0.5, -1, 1]) for (const dz of [0, -0.5, 0.5, -1, 1]) {
          im.position.set(x0 + dx, 0, z0 + dz); im.updateMatrix();
          let lo = Infinity, hi = -Infinity;
          for (const k of base) { const h = quotaIn(mu.pos[2 * k], mu.pos[2 * k + 1], r, im.matrix); lo = Math.min(lo, h); hi = Math.max(hi, h); }
          const costo = -(hi - lo); // meno dislivello sotto la base, meglio
          if (costo > migliore + 1e-9) { migliore = costo; dx0 = dx; dz0 = dz; }
        }
        im.position.set(x0 + dx0, 0, z0 + dz0); im.updateMatrix();
      }
      // dipendenza per celle: si riposa solo se il terreno è cambiato in una cella da cui il mucchio dipende
      if (mu.celle) {
        const cambi = T.cambiDopo(mu.versione ?? -1);
        if (cambi && cambi.every((c) => !toccaRettangolo(mu.celle!, dimensione, c))) continue;
      }
      const punti: [number, number][] = [];
      const arr = im.instanceMatrix.array as Float32Array;
      for (let k = 0; k < n; k++) {
        const h = quotaIn(mu.pos[2 * k], mu.pos[2 * k + 1], r, im.matrix, punti);
        arr[k * 16 + 13] = mu.quota[k] + (h - gy);
      }
      im.instanceMatrix.needsUpdate = true;
      mu.celle = celleDi(punti, dimensione, cellaM, meta);
      mu.versione = T.versioneTerreno;
    }
  }

  private mostraSito(s: Sito, c: NonNullable<EdificioDisegno["cant"]>) {
    this.riposaMucchi(s);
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
    // mucchi delle aie: solo da vicino (centinaia di covoni)
    for (const a of this.aie.values()) a.gruppo.visible = cp.distanceTo(a.gruppo.position) < LOD_DIST[1];
    const tmp = new THREE.Matrix4(), o = new THREE.Object3D(), col = new THREE.Color();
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
        if (e.id >= ID_FUORI) continue; // capanne degli altri villaggi: niente icona, non sono del giocatore
        const k = conta.get(e.tipo) ?? 0; conta.set(e.tipo, k + 1);
        (f.icone.geometry.attributes.position as THREE.BufferAttribute).setXYZ(k, o.position.x, o.position.y + 8, o.position.z);
        continue;
      }
      if (this.altrove?.(e)) continue;
      let parte = 0;
      for (const b of f.lod[Math.min(lv, f.lod.length - 1)]) {
        b.im.setColorAt(b.im.count, (b.im.material as THREE.Material).userData.casa ? tintaCasa((b.im.material as THREE.Material).name, e.id, col) : tinta(e.id, parte++, col));
        b.im.setMatrixAt(b.im.count++, tmp.multiplyMatrices(o.matrixWorld, b.local));
        tri += (b.im.geometry.index ? b.im.geometry.index.count : b.im.geometry.attributes.position.count) / 3;
      }
      // campate finite: stesso livello di dettaglio dell'edificio (da lontano basta l'icona della base)
      const fc = (e.campate ?? 0) > 0 ? this.finiti.get(`${e.tipo}_campata`) : undefined;
      if (fc) for (let k = 1; k <= e.campate!; k++) {
        this.posaCampata(o, e, k);
        let parte = 0;
        for (const b of fc.lod[Math.min(lv, fc.lod.length - 1)]) {
          if (b.im.count >= fc.cap) break;
          b.im.setColorAt(b.im.count, (b.im.material as THREE.Material).userData.casa ? tintaCasa((b.im.material as THREE.Material).name, e.id, col) : tinta(e.id, parte++, col));
          b.im.setMatrixAt(b.im.count++, tmp.multiplyMatrices(o.matrixWorld, b.local));
          tri += (b.im.geometry.index ? b.im.geometry.index.count : b.im.geometry.attributes.position.count) / 3;
        }
      }
    }
    for (const [tipo, f] of this.finiti) {
      for (const l of f.lod) for (const b of l) { b.im.visible = b.im.count > 0; usati(b.im.instanceMatrix, b.im.count); usati(b.im.instanceColor, b.im.count); }
      f.icone.geometry.setDrawRange(0, conta.get(tipo) ?? 0); f.icone.geometry.attributes.position.needsUpdate = true;
    }
    this.triangoli = tri;
  }
}
