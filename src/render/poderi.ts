// I poderi: le capanne finite, ognuna con un aspetto suo, e l'orto recintato di ogni famiglia con quello che ci cresce davvero.
// Solo aspetto: tipo, posto, lotto e prodotto dell'orto arrivano dal nucleo; rese e scambi restano in src/core/mercato.ts.
// - Case: 6 forme × 3 varianti (poderi_geo.ts), scelte dall'id e quindi fisse per tutta la partita. Un InstancedMesh per materiale.
// - Orti: vicino alla camera un modello diverso per famiglia, adagiato sul terreno; oltre, un solo pezzo coi colori nei vertici per tutti.
// - Cantieri, icone oltre 500 m e modelli della carta restano a edifici.ts.
import * as THREE from "three";
import { AMBIENTE_LAMBERT } from "./alberi";
import type { EdificioDisegno } from "./edifici";
import { conFuochi } from "./fuochi_shader";
import { atlanteFoglie } from "./poderi_foglie";
import { casaModello, fondi, FORME, ortoModello, VARIANTI, type Modello, type Pezzi } from "./poderi_geo";
import { edificioModello, RIFATTI } from "./edifici_geo";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";

/** quello che serve qui di un edificio (EdificioInfo del nucleo) */
export type Podere = EdificioDisegno & { lotto?: [number, number, number, number]; recinto?: boolean; casa?: null | { orto?: { prodotto: string } } };

const CASA_VICINA = telefono ? 60 : 85, CASA_MAX = 500, ORTO_VICINO = telefono ? 45 : 80;
const DETT_CASA = telefono ? 0.5 : 1, DETT_ORTO = telefono ? 0.5 : 0.7, ORTI_MAX = telefono ? 4 : 10;
const TEX: Record<string, [string, string?]> = {
  paglia: ["paglia_col.jpg", "paglia_nor.jpg"], paglia_vecchia: ["paglia_vecchia_col.jpg", "paglia_nor.jpg"], frangia: ["frangia.png"], frangia_vecchia: ["frangia_vecchia.png"],
  argilla: ["argilla_col.jpg", "argilla_nor.jpg"], pietra: ["argilla_col.jpg"], legno: ["legno_col.jpg", "legno_nor.jpg"], vimini: ["vimini_col.jpg"], graticcio: ["graticcio_col.jpg", "graticcio_nor.jpg"], terra: ["terra_battuta.jpg"], battuta: ["terra_battuta.jpg"],
};
const RITAGLIO = new Set(["foglie", "frangia", "frangia_vecchia"]);
const hash = (a: number, b: number) => { let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };

/** forma, variante e lato della porta di una capanna: dall'id, quindi sempre gli stessi */
export function aspetto(tipo: string, id: number): { forma: string; variante: number } | null {
  const F = FORME[tipo]; if (!F) return null;
  const h = hash(id, 1); return { forma: F[h % F.length], variante: (h >>> 8) % VARIANTI };
}

/** cosa cresce nell'orto; "" = ancora niente (capanna in cantiere o senza famiglia): solo il recinto */
const coltura = (e: Podere): string => (e.cant ? "" : e.casa?.orto?.prodotto ?? "");

/** tetti di età diverse: paglia appena rifatta dorata, poi grigia e scura di fumo; muri d'argilla con intonaci diversi [Ipotesi, solo aspetto] */
export const ETA_TETTO = [[1.16, 1.06, 0.84], [1.04, 0.98, 0.88], [0.86, 0.84, 0.82], [0.74, 0.75, 0.77], [0.66, 0.60, 0.54]], INTONACI = [[1, 1, 1], [1.12, 1.10, 1.04], [1.10, 0.92, 0.78], [0.86, 0.84, 0.82], [1.22, 1.20, 1.12]], BIANCO = [1, 1, 1];
type Istanze = { im: THREE.InstancedMesh[]; n: number };
type Orto = { chiave: string; e: Podere; cx: number; cz: number; y: number };

/** colore di una casa o di un edificio, fisso per id: età della paglia, intonaco, luce. nome = materiale (materiale().name) */
export function tintaCasa(nome: string, id: number, out: THREE.Color): THREE.Color {
  const tab = nome.startsWith("paglia") || nome.startsWith("frangia") ? ETA_TETTO : nome === "argilla" ? INTONACI : null;
  const h = hash(id, 3), l = 0.90 + ((h & 255) / 255) * 0.18, c = (((h >>> 8) & 255) / 255 - 0.5) * 0.08, t = tab ? tab[(h >>> 16) % tab.length] : BIANCO;
  return out.setRGB(l * (1 + c) * t[0], l * t[1], l * (1 - c) * t[2]);
}

export class PoderiRenderer {
  readonly group = new THREE.Group();
  triangoli = 0;
  /** celle da 2 m con un'aiuola sopra: lì l'erba non cresce */
  private lavorate = new Set<number>();
  onCambio: (() => void) | null = null;
  private mat = new Map<string, THREE.Material>();
  private case_: Podere[] = [];
  private orti = new Map<number, Orto>();
  private vicini = new Map<number, { gruppo: THREE.Group; chiave: string; tri: number }>();
  private modelli = new Map<string, { g: THREE.BufferGeometry; m: THREE.Material }[]>();
  private istanze = new Map<string, Istanze>();
  private lontani: THREE.Mesh;
  private chiaveOrti = "";
  /** indici del pezzo unico e tratto di ogni orto, per togliere quelli già disegnati da vicino */
  private indici: number[] = [];
  private tratti = new Map<number, [number, number]>();
  private sporco = true;
  private cam = new THREE.Vector3(1e9, 0, 0);
  private triCase = 0;

  /** posa: mette un oggetto dove edifici.ts mette l'edificio (centro, quota del pavimento, rotazione) */
  constructor(private terrain: TerrainRenderer, private base: string, private posa: (o: THREE.Object3D, e: EdificioDisegno) => void) {
    this.lontani = new THREE.Mesh(new THREE.BufferGeometry(), this.materiale("tinta"));
    this.lontani.frustumCulled = false; this.lontani.receiveShadow = true; this.lontani.name = "orti-lontani";
    this.group.add(this.lontani); this.group.name = "poderi";
  }

  /** questo edificio lo disegna qui (edifici.ts salta il suo modello, non la sua icona) */
  prende(e: EdificioDisegno): boolean { return !e.cant && e.tipo in FORME; }
  coltivata(ix: number, iy: number): boolean { return this.lavorate.has(iy * 65536 + ix); }

  imposta(lista: Podere[]) {
    this.case_ = lista.filter((e) => this.prende(e));
    const T = this.terrain, nuovi = new Map<number, Orto>();
    for (const e of lista) {
      if (!e.lotto || !e.recinto) continue;
      const [x, y, w, h] = e.lotto, prodotto = coltura(e), [cx, cz] = T.toScene(x + (w - 1) / 2, y + (h - 1) / 2);
      const angoli = [T.cell(x, y).h, T.cell(x + w - 1, y).h, T.cell(x, y + h - 1).h, T.cell(x + w - 1, y + h - 1).h];
      nuovi.set(e.id, { chiave: `${e.lotto}:${prodotto}:${angoli}`, e, cx, cz, y: T.heightAt(cx, cz) });
    }
    this.orti = nuovi; this.sporco = true;
    const chiave = [...nuovi].map(([id, o]) => `${id}=${o.chiave}`).join("|");
    if (chiave !== this.chiaveOrti) { this.chiaveOrti = chiave; this.rifaiLontani(); }
  }

  update(camera: THREE.Camera) {
    const cp = camera.position;
    this.preparaOrto(cp);
    if (!this.sporco && cp.distanceToSquared(this.cam) < 1) return;
    this.sporco = false; this.cam.copy(cp);
    this.disponiCase(cp);
    let vicini = 0; for (const v of this.vicini.values()) vicini += v.tri;
    this.triangoli = this.triCase + vicini;
  }

  // ---------- orti ----------
  private modelloOrto(id: number, o: Orto, dett: number) {
    const [, , w, h] = o.e.lotto!, m = this.terrain.cellMeters, T = this.terrain, [hx, hz] = T.toScene(o.e.x, o.e.y);
    return ortoModello(w * m, h * m, coltura(o.e), id, dett, [hx - o.cx, hz - o.cz], (x, z) => T.heightAt(o.cx + x, o.cz + z) - o.y);
  }
  private rifaiLontani() {
    const tutto: Pezzi = { p: [], n: [], u: [], c: [], i: [] }; this.lavorate.clear(); this.tratti.clear();
    for (const [id, o] of this.orti) {
      const { mat, aiuole } = this.modelloOrto(id, o, 0.2);
      const da = tutto.i.length; fondi(mat, tutto, o.cx, o.y, o.cz); this.tratti.set(id, [da, tutto.i.length]);
      for (const [ax, az, w, d] of aiuole) for (let x = ax - w / 2; x <= ax + w / 2; x += 1) for (let z = az - d / 2; z <= az + d / 2; z += 0.5) { const [ix, iy] = this.terrain.toGrid(o.cx + x, o.cz + z); this.lavorate.add(iy * 65536 + ix); }
    }
    this.lontani.geometry.dispose(); this.lontani.geometry = this.geometria(tutto);
    this.indici = tutto.i; this.togliVicini(); this.onCambio?.();
  }
  private togliVicini() {
    const g = this.lontani.geometry, n = g.getAttribute("position").count, i = this.vicini.size ? [...this.tratti].flatMap(([id, [a, b]]) => (this.vicini.has(id) ? [] : this.indici.slice(a, b))) : this.indici;
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(i, 1) : new THREE.Uint16BufferAttribute(i, 1));
  }
  /** un orto vicino alla volta, per non fermare il gioco; quelli lontani si buttano */
  private preparaOrto(cp: THREE.Vector3) {
    let scelto: [number, Orto] | null = null, dMin = ORTO_VICINO; const ordine: [number, number][] = [];
    for (const [id, o] of this.orti) {
      const d = Math.hypot(cp.x - o.cx, cp.y - o.y, cp.z - o.cz); if (d < ORTO_VICINO * 1.25) ordine.push([d, id]);
    }
    ordine.sort((a, b) => a[0] - b[0]);
    const tieni = new Set(ordine.slice(0, ORTI_MAX).map((v) => v[1]));
    for (const [id, v] of [...this.vicini]) if (!tieni.has(id) || v.chiave !== this.orti.get(id)?.chiave) this.butta(id, v.gruppo);
    for (const [d, id] of ordine) if (tieni.has(id) && !this.vicini.has(id) && d < dMin) { dMin = d; scelto = [id, this.orti.get(id)!]; }
    if (!scelto) return;
    const [id, o] = scelto, gruppo = new THREE.Group(); let tri = 0;
    for (const [nome, p] of Object.entries(this.modelloOrto(id, o, DETT_ORTO).mat)) {
      const me = new THREE.Mesh(this.geometria(p), this.materiale(nome)); me.castShadow = true; me.receiveShadow = true; gruppo.add(me); tri += p.i.length / 3;
    }
    gruppo.position.set(o.cx, o.y, o.cz); this.group.add(gruppo); this.vicini.set(id, { gruppo, chiave: o.chiave, tri }); this.togliVicini(); this.sporco = true;
  }
  private butta(id: number, g: THREE.Group) { this.group.remove(g); g.traverse((m) => (m as THREE.Mesh).geometry?.dispose()); this.vicini.delete(id); this.togliVicini(); this.sporco = true; }

  // ---------- case ----------
  private modello(forma: string, variante: number, vicino: boolean) {
    const k = `${forma}:${variante}:${vicino ? 0 : 1}`; let v = this.modelli.get(k); if (v) return v;
    const M = casaModello(forma, variante, vicino ? DETT_CASA : 0.2); v = [];
    if (vicino) for (const [nome, p] of Object.entries(M)) v.push({ g: this.geometria(p), m: this.materiale(nome) });
    else { // da lontano: paglia con la sua texture, tutto il resto in un pezzo solo
      const resto: Modello = {}; for (const [nome, p] of Object.entries(M)) if (nome.startsWith("paglia")) v.push({ g: this.geometria(p), m: this.materiale(nome) }); else resto[nome] = p;
      v.push({ g: this.geometria(fondi(resto)), m: this.materiale("tinta") });
    }
    this.modelli.set(k, v); return v;
  }
  private disponiCase(cp: THREE.Vector3) {
    const o = new THREE.Object3D(), gira = new THREE.Matrix4().makeRotationY(Math.PI), col = new THREE.Color(), per = new Map<string, { a: { forma: string; variante: number }; vicino: boolean; m: THREE.Matrix4[]; id: number[] }>();
    for (const e of this.case_) {
      this.posa(o, e); const d = cp.distanceTo(o.position); if (d >= CASA_MAX) continue;
      const a = aspetto(e.tipo, e.id)!, vicino = d < CASA_VICINA, k = `${a.forma}:${a.variante}:${vicino ? 0 : 1}`;
      let v = per.get(k); if (!v) per.set(k, v = { a, vicino, m: [], id: [] });
      const m = o.matrixWorld.clone(); if (this.portaDietro(e, m)) m.multiply(gira);
      v.m.push(m); v.id.push(e.id);
    }
    this.triCase = 0;
    for (const [k, s] of this.istanze) if (!per.has(k)) for (const im of s.im) im.count = 0;
    for (const [k, v] of per) {
      const parti = this.modello(v.a.forma, v.a.variante, v.vicino); let s = this.istanze.get(k);
      if (!s || s.n < v.m.length) {
        if (s) for (const im of s.im) { this.group.remove(im); im.dispose(); }
        const n = Math.max(4, Math.ceil(v.m.length * 1.5));
        s = { n, im: parti.map((p) => { const im = new THREE.InstancedMesh(p.g, p.m, n); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; this.group.add(im); return im; }) };
        this.istanze.set(k, s);
      }
      for (const im of s.im) {
        const nome = (im.material as THREE.Material).name;
        v.m.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, tintaCasa(nome, v.id[i], col)); });
        im.count = v.m.length; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
        this.triCase += (im.geometry.index!.count / 3) * im.count;
      }
    }
  }
  /** la porta guarda dalla parte opposta all'orto, così il portico non finisce contro il recinto; se l'orto è di fianco decide l'id */
  private portaDietro(e: Podere, m: THREE.Matrix4): boolean {
    const o = this.orti.get(e.id), v = m.elements; if (!o) return (hash(e.id, 5) & 1) === 1;
    const s = (o.cx - v[12]) * v[8] + (o.cz - v[14]) * v[10]; // orto lungo l'asse +Z della casa
    return Math.abs(s) > 6 ? s > 0 : (hash(e.id, 5) & 1) === 1;
  }

  // ---------- THREE ----------
  /** magazzini, stalle e botteghe rifatti dal codice (edifici_geo.ts), nei tre livelli di dettaglio di edifici.ts; null = resta il modello */
  edificio(tipo: string) {
    if (!RIFATTI.includes(tipo)) return null;
    const parti = (d: number, unisci: RegExp | null) => {
      const M = edificioModello(tipo, d)!, resto: Modello = {}, v: { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 }[] = [], uno = (n: string, p: Pezzi) => v.push({ geometry: this.geometria(p), material: this.materiale(n), local: new THREE.Matrix4() });
      for (const [n, p] of Object.entries(M)) if (!unisci || unisci.test(n)) uno(n, p); else resto[n] = p;
      if (unisci) uno("tinta", fondi(resto)); return v;
    };
    // più lontano, meno pezzi separati: ogni pezzo è una chiamata alla grafica
    return [parti(telefono ? 0.5 : 0.8, telefono ? /^(paglia|frangia|argilla|graticcio|legno|battuta)/ : null), parti(0.41, /^(paglia|argilla)/), parti(0.2, /^paglia/)];
  }
  geometria(p: Pezzi): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), c = new Float32Array(p.c.length); for (let i = 0; i < c.length; i++) c[i] = Math.pow(Math.min(1, p.c[i]), 2.2); // i vertici sono in luce lineare
    g.setAttribute("position", new THREE.Float32BufferAttribute(p.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(p.n, 3));
    g.setAttribute("color", new THREE.BufferAttribute(c, 3)); if (p.u.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(p.u, 2));
    g.setIndex(p.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(p.i, 1) : new THREE.Uint16BufferAttribute(p.i, 1)); return g;
  }
  private tessitura(nome: string, colore: boolean): THREE.Texture {
    const t = new THREE.TextureLoader().load(`${this.base}poderi/${nome}`); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    if (colore) t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  materiale(nome: string): THREE.Material {
    let m = this.mat.get(nome); if (m) return m;
    let map: THREE.Texture | null = null, nor: THREE.Texture | null = null; const f = TEX[nome];
    if (nome === "foglie") { const a = atlanteFoglie(); map = new THREE.DataTexture(new Uint8Array(a.data.buffer), a.width, a.height); map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter; map.needsUpdate = true; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; }
    else if (f) { map = this.tessitura(f[0], true); if (!telefono && f[1]) nor = this.tessitura(f[1], false); }
    const ritaglio = RITAGLIO.has(nome), side = ritaglio || nome === "vimini" || nome === "graticcio" ? THREE.DoubleSide : THREE.FrontSide, color = nome === "buio" ? 0x1a130d : 0xffffff;
    if (telefono) m = new THREE.MeshLambertMaterial({ map, color, vertexColors: true, side, alphaTest: ritaglio ? 0.42 : 0, emissive: new THREE.Color(1, 1, 1).multiplyScalar(nome === "buio" ? 0 : AMBIENTE_LAMBERT), emissiveMap: map });
    else m = new THREE.MeshStandardMaterial({ map, normalMap: nor, color, vertexColors: true, side, alphaTest: ritaglio ? 0.42 : 0, roughness: 0.95, metalness: 0 });
    if (nome === "battuta") for (const c of telefono ? [(m as THREE.MeshLambertMaterial).color, (m as THREE.MeshLambertMaterial).emissive] : [(m as THREE.MeshStandardMaterial).color]) c.multiply(new THREE.Color(2.0, 2.2, 2.4)); // cortili e pavimenti: terra asciutta e calpestata, come sui basamenti
    m.name = nome; m.userData.casa = true;
    m.onBeforeCompile = (sh) => { conFuochi(sh);
      // il piede dei muri è più scuro: umido, schizzi e ombra. Si vede che la casa poggia a terra
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vPiede;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPiede = position.y;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vPiede;").replace("#include <map_fragment>", "#include <map_fragment>\n" + (ritaglio || nome === "terra" || nome === "battuta" ? "" : "diffuseColor.rgb *= mix(0.58, 1.0, smoothstep(-0.05, 0.75, vPiede));")); // l'emissione (luce del cielo sul telefono) segue il colore dei vertici
      sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif"); };
    this.mat.set(nome, m); return m;
  }
}
