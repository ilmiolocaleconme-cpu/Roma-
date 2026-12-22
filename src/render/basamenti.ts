// Basamenti degli edifici sui pendii: un piano di terra battuta alla quota del pavimento, retto ai bordi da un
// muretto di pietre a secco che scende fino al terreno. Dove il terreno è più alto il muretto resta sotto terra
// e non si vede; dove è più basso compare quanto serve a "fare il livello".
// Due casi: impronta già spianata dal nucleo (fase "spianamento", con giornate di lavoro vere) → il piano è quella quota;
// impronta mai spianata (capanne di partenza) → il pavimento sta appena sotto il punto più alto e il muretto riempie a valle.
// [Ipotesi] tecnica: le capanne del Palatino erano incassate nel tufo (taglio documentato); il muretto a secco a valle
// è una ricostruzione plausibile, non un dato di scavo. Costa 10 triangoli per edificio.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";
import { telefono } from "./scena";
import { AMBIENTE_LAMBERT } from "./alberi";
import { conFuochi } from "./fuochi_shader";
import { impronta, type EdificiDati, type Rotazione } from "../core/edifici";
import datiEdifici from "../../data/edifici/eta_regia.json";

type Ed = { id: number; tipo: string; x: number; y: number; rot: number };
const DATI = datiEdifici as unknown as EdificiDati;
const MIN_DISLIVELLO = 0.12; // m: sotto, la terra battuta basta e non serve muretto
const SPIANATO_CM = 5; // impronta con meno di 5 cm di differenza = già spianata

/** quota (m) del pavimento di un edificio: la quota dello spiano se l'impronta è spianata, altrimenti appena sotto il punto più alto */
export function quotaPavimento(terrain: TerrainRenderer, tipo: string, x: number, y: number, rot: number): number | null {
  const d = DATI.edifici[tipo]; if (!d) return null;
  const p = impronta(d, x, y, (rot & 3) as Rotazione);
  let hMin = Infinity, hMax = -Infinity;
  for (let gy = p.y0; gy < p.y0 + p.h; gy++) for (let gx = p.x0; gx < p.x0 + p.w; gx++) { const h = terrain.cell(gx, gy).h; if (h < hMin) hMin = h; if (h > hMax) hMax = h; }
  return hMax - hMin <= SPIANATO_CM ? hMax / 100 : hMax / 100 - 0.06;
}

function tessitura(url: string, colore = true) {
  const t = new THREE.TextureLoader().load(url);
  if (colore) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

type Pezzo = { muro: number[]; uvM: number[]; top: number[]; uvT: number[] };

export class BasamentiRenderer {
  readonly mesh: THREE.Mesh;
  private chiavi = new Map<number, string>();
  private pezzi = new Map<number, Pezzo>();
  triangoli = 0;

  constructor(private terrain: TerrainRenderer, base = "") {
    const muro = tessitura(`${base}edifici/muro_secco.jpg`), nor = tessitura(`${base}edifici/muro_secco_nor.jpg`, false), terra = tessitura(`${base}edifici/terra_battuta.jpg`);
    const amb = new THREE.Color(1, 1, 1).multiplyScalar(AMBIENTE_LAMBERT);
    const mats: THREE.Material[] = telefono
      ? [new THREE.MeshLambertMaterial({ map: muro, emissiveMap: muro, emissive: amb, side: THREE.DoubleSide }), new THREE.MeshLambertMaterial({ map: terra, emissiveMap: terra, emissive: amb })]
      : [new THREE.MeshStandardMaterial({ map: muro, normalMap: nor, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.95, side: THREE.DoubleSide }),
         new THREE.MeshStandardMaterial({ map: terra, roughness: 1 })];
    // il piano sta 3 cm sopra il terreno spianato e vince sempre sul terreno senza tremolare
    for (const m of mats) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.onBeforeCompile = (sh) => conFuochi(sh); }
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mats);
    this.mesh.receiveShadow = true; this.mesh.castShadow = !telefono; this.mesh.frustumCulled = false;
  }
  get group() { return this.mesh; }

  /** quota (m) del terreno in un punto della griglia, interpolata come la superficie disegnata */
  private quota(gx: number, gy: number) {
    const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    const h = (a: number, b: number) => this.terrain.cell(a, b).h / 100;
    return (h(x0, y0) * (1 - fx) + h(x0 + 1, y0) * fx) * (1 - fy) + (h(x0, y0 + 1) * (1 - fx) + h(x0 + 1, y0 + 1) * fx) * fy;
  }

  imposta(lista: Ed[]) {
    let cambiato = false; const vivi = new Set<number>();
    for (const e of lista) {
      const d = DATI.edifici[e.tipo]; if (!d) continue;
      vivi.add(e.id);
      const p = impronta(d, e.x, e.y, (e.rot & 3) as Rotazione);
      // si ricalcola solo se cambiano l'edificio o le quote dell'impronta e del giro intorno
      let chiave = `${e.tipo}|${p.x0},${p.y0},${p.w},${p.h}|`;
      for (let gy = p.y0 - 1; gy <= p.y0 + p.h; gy++) for (let gx = p.x0 - 1; gx <= p.x0 + p.w; gx++) chiave += this.terrain.cell(gx, gy).h + ",";
      if (this.chiavi.get(e.id) === chiave) continue;
      this.chiavi.set(e.id, chiave); cambiato = true;
      const b = this.calcola(e, p);
      if (b) this.pezzi.set(e.id, b); else this.pezzi.delete(e.id);
    }
    for (const id of [...this.chiavi.keys()]) if (!vivi.has(id)) { this.chiavi.delete(id); this.pezzi.delete(id); cambiato = true; }
    if (cambiato) this.ricostruisci();
  }

  private calcola(e: Ed, p: { x0: number; y0: number; w: number; h: number }): Pezzo | null {
    const T = this.terrain, q = quotaPavimento(T, e.tipo, e.x, e.y, e.rot);
    if (q === null) return null;
    const piano = q + 0.03;
    // bordo dell'impronta: le celle sono centrate sui vertici della griglia, il bordo sta mezza cella fuori
    const gx0 = p.x0 - 0.5, gx1 = p.x0 + p.w - 0.5, gy0 = p.y0 - 0.5, gy1 = p.y0 + p.h - 0.5;
    const giro: [number, number][] = [[gx0, gy0], [gx1, gy0], [gx1, gy1], [gx0, gy1]];
    let basso = Infinity;
    for (let k = 0; k < 4; k++) {
      const [ax, ay] = giro[k], [bx, by] = giro[(k + 1) % 4], n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
      for (let i = 0; i <= n; i++) basso = Math.min(basso, this.quota(ax + (bx - ax) * i / n, ay + (by - ay) * i / n));
    }
    if (piano - basso < MIN_DISLIVELLO) return null;
    const fondo = basso - 0.25, scarpa = 0.15 * Math.min(1, (piano - fondo) / 1.2); // al piede il muretto è più largo
    const muro: number[] = [], uvM: number[] = [], top: number[] = [], uvT: number[] = [];
    const [cx, cz] = T.toScene((gx0 + gx1) / 2, (gy0 + gy1) / 2);
    const fuori = (x: number, z: number): [number, number] => {
      const dx = Math.sign(x - cx), dz = Math.sign(z - cz); return [x + dx * scarpa, z + dz * scarpa];
    };
    const sc = giro.map(([gx, gy]) => T.toScene(gx, gy));
    // verso: le facce devono guardare fuori; con toScene (z = -gy) il giro è orario visto da sopra
    let giroU = 0;
    for (let k = 0; k < 4; k++) {
      const [a0x, a0z] = sc[k], [b0x, b0z] = sc[(k + 1) % 4];
      const [a1x, a1z] = fuori(a0x, a0z), [b1x, b1z] = fuori(b0x, b0z);
      const L = Math.hypot(b0x - a0x, b0z - a0z);
      muro.push(a0x, piano, a0z, b1x, fondo, b1z, a1x, fondo, a1z, a0x, piano, a0z, b0x, piano, b0z, b1x, fondo, b1z);
      const u0 = giroU / 2.6, u1 = (giroU + L) / 2.6, v1 = (piano - fondo) / 2.6; // un riquadro di texture = 2,6 m: pietre da 20-40 cm
      uvM.push(u0, v1, u1, 0, u0, 0, u0, v1, u1, v1, u1, 0);
      giroU += L;
    }
    const [[p0x, p0z], [p1x, p1z], [p2x, p2z], [p3x, p3z]] = sc;
    top.push(p0x, piano, p0z, p1x, piano, p1z, p2x, piano, p2z, p0x, piano, p0z, p2x, piano, p2z, p3x, piano, p3z);
    for (const [x, z] of [[p0x, p0z], [p1x, p1z], [p2x, p2z], [p0x, p0z], [p2x, p2z], [p3x, p3z]]) uvT.push(x / 2.5, z / 2.5);
    return { muro, uvM, top, uvT };
  }

  private ricostruisci() {
    const pos: number[] = [], uv: number[] = [];
    for (const b of this.pezzi.values()) { pos.push(...b.muro); uv.push(...b.uvM); }
    const nMuro = pos.length / 3;
    for (const b of this.pezzi.values()) { pos.push(...b.top); uv.push(...b.uvT); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    g.addGroup(0, nMuro, 0); g.addGroup(nMuro, pos.length / 3 - nMuro, 1);
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
    this.triangoli = pos.length / 9;
  }

  update(_cam: THREE.Vector3) { /* niente per fotogramma: si ricostruisce solo quando cambiano edifici o terreno */ }
}
