// Basamenti degli edifici sui pendii: un piano di terra battuta alla quota del pavimento, retto ai bordi da un
// muretto di pietre a secco che scende fino al terreno. Dove il terreno è più alto il muretto resta sotto terra
// e non si vede; dove è più basso compare quanto serve a "fare il livello".
// Due casi: impronta già spianata dal nucleo (fase "spianamento", con giornate di lavoro vere) → il piano è quella quota;
// impronta mai spianata (capanne di partenza) → il pavimento sta appena sotto il punto più alto e il muretto riempie a valle.
// [Ipotesi] tecnica: le capanne del Palatino erano incassate nel tufo (taglio documentato); il muretto a secco a valle
// è una ricostruzione plausibile, non un dato di scavo. Costa 10 triangoli per edificio più le pietre 3D (20 l'una),
// disegnate solo dove il muretto si vede sopra il terreno e solo da vicino.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";
import { telefono } from "./scena";
import { AMBIENTE_LAMBERT } from "./alberi";
import { conFuochi } from "./fuochi_shader";
import { impronta, type EdificiDati, type Rotazione } from "../core/edifici";
import { scalaForme, sostegnoForme, type FormeSostegno } from "./sostegni";
import type { Scala } from "../core/scale";
import type { Sostegno } from "../core/sostegni";
import datiEdifici from "../../data/edifici/eta_regia.json";

type Ed = { id: number; tipo: string; x: number; y: number; rot: number; campate?: number; sostegno?: { tipo: Sostegno; quota: number }; scala?: Scala; cant?: { fase: number; nFasi: number; quota: number } | null };
const DATI = datiEdifici as unknown as EdificiDati;
const MIN_DISLIVELLO = 0.12; // m: sotto, la terra battuta basta e non serve muretto
const SPIANATO_CM = 5; // impronta con meno di 5 cm di differenza = già spianata

/** quota (m) del pavimento di un edificio: la quota dello spiano se l'impronta è spianata, altrimenti appena sotto il punto più alto */
export function quotaPavimento(terrain: TerrainRenderer, tipo: string, x: number, y: number, rot: number, sostegno?: { quota: number }): number | null {
  if (sostegno) return sostegno.quota / 100; // sostegni (core/sostegni.ts): la quota è decisa alla posa e non cambia col terreno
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

type Pezzo = { muro: number[]; uvM: number[]; top: number[]; uvT: number[]; pietre: number[]; legni?: number[]; lastre?: number[] };

/** sasso spaccato: icosaedro schiacciato e ammaccato (20 triangoli), facce piatte come pietra a spacco */
function sasso(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 0).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  const amm = new Map<string, number>(); let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!amm.has(k)) amm.set(k, 0.82 + rnd() * 0.3);   // stesso vertice, stessa ammaccatura: niente buchi
    v.multiplyScalar(amm.get(k)!);
    p.setXYZ(i, v.x, v.y * 0.72, v.z);                   // un po' piatto, come le pietre messe in opera
  }
  g.computeVertexNormals();
  return g;
}
/** gradino: pietra piatta a contorno rotto (7 lati), spigolo consumato, origine sulla faccia di sopra; misura 1×1×1 */
function lastra(): THREE.BufferGeometry {
  const R = [0.52, 0.47, 0.53, 0.44, 0.5, 0.55, 0.46], n = 7, A = [0.15, 1.0, 1.95, 2.75, 3.6, 4.55, 5.4], giro = (k: number, y: number, j: number) => { const a = A[j % n], r = R[j % n] * k, s = Math.pow(Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), -0.75); return [Math.cos(a) * r * s, y + 0.05 * Math.sin(j % n * 2.4), Math.sin(a) * r * s]; };
  const strati: [number, number][] = [[0.8, -1], [1, -0.5], [0.96, -0.12], [0.84, 0]], p: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < 3; s++) { const a = giro(...strati[s], i), b = giro(...strati[s], i + 1), c = giro(...strati[s + 1], i), d = giro(...strati[s + 1], i + 1); p.push(...a, ...c, ...b, ...b, ...c, ...d); }
    p.push(...giro(...strati[3], i), 0, 0.02, 0, ...giro(...strati[3], i + 1));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
}
const PIETRE_MAX = telefono ? 3500 : 8000;
const PIETRE_DIST = telefono ? 90 : 160; // m: oltre, il muretto dipinto basta

export class BasamentiRenderer {
  readonly mesh: THREE.Mesh;
  /** pietre vere in 3D sulla faccia del muretto e sul ciglio del piano (una InstancedMesh per tutti) */
  readonly pietre: THREE.InstancedMesh;
  /** pali, travi e tronchi dei sostegni: un cilindro solo a istanze */
  /** gradini di pietra delle scale */
  readonly lastre: THREE.InstancedMesh;
  readonly legni: THREE.InstancedMesh; private prova: Ed | null = null; private ultimi: Ed[] = [];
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
    const mp = telefono
      ? new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: amb, flatShading: true })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, envMapIntensity: 0.55 });
    mp.onBeforeCompile = (sh) => {
      // Lambert: la luce ambiente finta (emissive) va moltiplicata per il colore della pietra, altrimenti tutte sembrano bianche
      if (telefono) sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance *= diffuseColor.rgb;");
      conFuochi(sh);
    };
    this.pietre = new THREE.InstancedMesh(sasso(), mp, PIETRE_MAX);
    // il colore per istanza deve esistere prima della prima compilazione dello shader, altrimenti viene ignorato
    this.pietre.setColorAt(0, new THREE.Color(1, 1, 1));
    this.pietre.count = 0; this.pietre.frustumCulled = false;
    this.pietre.castShadow = !telefono; this.pietre.receiveShadow = !telefono;
    this.mesh.add(this.pietre);
    this.lastre = new THREE.InstancedMesh(lastra(), mp, 64); this.lastre.setColorAt(0, new THREE.Color(1, 1, 1)); this.lastre.count = 0; this.lastre.frustumCulled = false; this.lastre.castShadow = this.lastre.receiveShadow = !telefono; this.mesh.add(this.lastre);
    const ml = telefono ? new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: amb }) : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    ml.onBeforeCompile = mp.onBeforeCompile;
    const cil = new THREE.CylinderGeometry(0.46, 0.5, 1, telefono ? 6 : 8); cil.rotateX(Math.PI / 2); // lungo Z
    this.legni = new THREE.InstancedMesh(cil, ml, 64); this.legni.setColorAt(0, new THREE.Color(1, 1, 1)); this.legni.count = 0; this.legni.frustumCulled = false; this.legni.castShadow = this.legni.receiveShadow = !telefono; this.mesh.add(this.legni);
  }
  get group() { return this.mesh; }

  /** quota (m) del terreno in un punto della griglia, interpolata come la superficie disegnata */
  private quota(gx: number, gy: number) {
    const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    const h = (a: number, b: number) => this.terrain.cell(a, b).h / 100;
    return (h(x0, y0) * (1 - fx) + h(x0 + 1, y0) * fx) * (1 - fy) + (h(x0, y0 + 1) * (1 - fx) + h(x0 + 1, y0 + 1) * fx) * fy;
  }

  /** celle sotto un edificio o un cantiere: lì l'erba non cresce (src/render/erba.ts) */
  private celle = new Set<number>(); private chiaveCelle = ""; onCambio: (() => void) | null = null;
  coperta(ix: number, iy: number): boolean { return this.celle.has(iy * 65536 + ix); }

  /** sostegno dell'edificio che si sta per posare: si vede prima di costruire */
  anteprima(e: Omit<Ed, "id"> | null) {
    const p = e ? { ...e, id: -7 } : null; if (JSON.stringify(p) === JSON.stringify(this.prova)) return;
    this.prova = p; this.imposta(this.ultimi);
  }
  imposta(veri: Ed[]) {
    this.ultimi = veri; const lista = this.prova ? [...veri, this.prova] : veri;
    let cambiato = false; const vivi = new Set<number>();
    const chi = lista.filter((e) => DATI.edifici[e.tipo] && !DATI.edifici[e.tipo].funzione.banchi), k = chi.map((e) => `${e.id},${e.x},${e.y},${e.rot},${e.campate ?? 0}`).join(";");
    if (k !== this.chiaveCelle) {
      this.chiaveCelle = k; this.celle.clear();
      for (const e of chi) { const q = impronta(DATI.edifici[e.tipo], e.x, e.y, (e.rot & 3) as Rotazione, e.campate ?? 0); for (let y = q.y0; y < q.y0 + q.h; y++) for (let x = q.x0; x < q.x0 + q.w; x++) this.celle.add(y * 65536 + x); }
      this.onCambio?.();
    }
    for (const e of lista) {
      const d = DATI.edifici[e.tipo]; if (!d || d.funzione.banchi) continue; // i banchi del mercato seguono il terreno, niente terrazza
      vivi.add(e.id);
      const p = impronta(d, e.x, e.y, (e.rot & 3) as Rotazione);
      // si ricalcola solo se cambiano l'edificio o le quote dell'impronta e del giro intorno
      let chiave = `${e.tipo}|${e.sostegno?.tipo},${e.sostegno?.quota},${e.campate ?? 0},${e.sostegno ? this.fatto(e) : 1},${e.scala ? [e.scala.tipo, e.scala.cima, e.scala.piede, e.scala.quotaPiede] : ""}|${p.x0},${p.y0},${p.w},${p.h}|`;
      for (let gy = p.y0 - 1; gy <= p.y0 + p.h; gy++) for (let gx = p.x0 - 1; gx <= p.x0 + p.w; gx++) chiave += this.terrain.cell(gx, gy).h + ",";
      if (this.chiavi.get(e.id) === chiave) continue;
      this.chiavi.set(e.id, chiave); cambiato = true;
      const im = impronta(d, e.x, e.y, (e.rot & 3) as Rotazione, e.campate ?? 0);
      const b = !e.sostegno ? this.calcola(e, p) : this.conSostegno(e, im);
      if (b) this.pezzi.set(e.id, b); else this.pezzi.delete(e.id);
    }
    for (const id of [...this.chiavi.keys()]) if (!vivi.has(id)) { this.chiavi.delete(id); this.pezzi.delete(id); cambiato = true; }
    if (cambiato) this.ricostruisci();
  }

  /** quanto del sostegno è già in opera (0..1, a decimi): è l'ultima fase prima di quelle dell'edificio */
  private fatto(e: Ed): number {
    if (!e.cant) return 1; const k = e.cant.nFasi - DATI.edifici[e.tipo].fasi.length - 1;
    return e.cant.fase > k ? 1 : e.cant.fase < k ? 0 : Math.floor(e.cant.quota * 10) / 10;
  }
  /** edificio col suo sostegno: niente terrazza generale, solo ciò che regge davvero */
  private conSostegno(e: Ed, p: { x0: number; y0: number; w: number; h: number }): Pezzo | null {
    const T = this.terrain, f: FormeSostegno = sostegnoForme(e.sostegno!.tipo, e.sostegno!.quota / 100, p, (gx, gy) => this.quota(gx, gy), (gx, gy) => T.toScene(gx, gy), e.id);
    const top: number[] = [], uvT: number[] = [];
    const k = this.fatto(e), parte = (a: number[]) => (k >= 1 ? a : a.slice(0, Math.floor(a.length / 8 * k) * 8));
    if (f.piano && k >= 1) { const [[ax, az], [bx, bz], [cx, cz], [dx, dz]] = f.piano, y = e.sostegno!.quota / 100 + 0.03; for (const [x, z] of [[ax, az], [bx, bz], [cx, cz], [ax, az], [cx, cz], [dx, dz]]) { top.push(x, y, z); uvT.push(x / 2.5, z / 2.5); } }
    const s = e.scala && k >= 1 ? scalaForme(e.scala, (gx, gy) => this.quota(gx, gy), (gx, gy) => T.toScene(gx, gy), e.id) : null;
    return { muro: [], uvM: [], top, uvT, pietre: [...parte(f.pietre), ...(s?.pietre ?? [])], legni: [...parte(f.legni), ...(s?.legni ?? [])], lastre: s?.lastre };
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
    // pietre: corsi sfalsati dove il muretto si vede sopra il terreno, più una fila di cigli grandi tutto intorno al piano
    const pietre: number[] = []; // per pietra: x, y, z, angolo, larghezza, altezza, profondità, tono
    let seme = (e.id * 2654435761) >>> 0;
    const rnd = () => { seme = (Math.imul(seme ^ (seme >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return seme / 4294967296; };
    const altM = piano - fondo;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = sc[k], [bx, bz] = sc[(k + 1) % 4], [gax, gay] = giro[k], [gbx, gby] = giro[(k + 1) % 4];
      const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      let nx = uz, nz = -ux; // normale: si gira se punta verso il centro del basamento
      if (((ax + bx) / 2 - cx) * nx + ((az + bz) / 2 - cz) * nz < 0) { nx = -nx; nz = -nz; }
      const ang = Math.atan2(-uz, ux);
      // ciglio: pietre grandi e piatte appena dentro il bordo, si vedono anche dove il terreno è in piano
      for (let d = 0.2; d < L - 0.1; d += 0.42 + rnd() * 0.1)
        pietre.push(ax + ux * d - nx * 0.1, piano - 0.02, az + uz * d - nz * 0.1, ang + (rnd() - 0.5) * 0.5, 0.42 + rnd() * 0.14, 0.13 + rnd() * 0.05, 0.34 + rnd() * 0.1, rnd());
      // faccia del muretto: dall'alto fino a poco sotto il terreno del punto, a corsi sfalsati
      for (let corso = 0, y = piano - 0.15; y > fondo; corso++, y -= 0.2 + rnd() * 0.04) {
        for (let d = (corso % 2) * 0.24 + 0.05; d < L; d += 0.42 + rnd() * 0.12) {
          const t = d / L, terra = this.quota(gax + (gbx - gax) * t + nx * 0.3, gay + (gby - gay) * t - nz * 0.3); // terreno appena fuori (griglia: y = -z)
          if (y < terra - 0.12) continue; // sotto terra: non si vede
          const fuoriM = scarpa * (piano - y) / altM + 0.03;
          pietre.push(ax + ux * d + nx * fuoriM, y, az + uz * d + nz * fuoriM, ang + (rnd() - 0.5) * 0.2, 0.44 + rnd() * 0.18, 0.2 + rnd() * 0.07, 0.3 + rnd() * 0.08, rnd());
        }
      }
    }
    const [[p0x, p0z], [p1x, p1z], [p2x, p2z], [p3x, p3z]] = sc;
    top.push(p0x, piano, p0z, p1x, piano, p1z, p2x, piano, p2z, p0x, piano, p0z, p2x, piano, p2z, p3x, piano, p3z);
    for (const [x, z] of [[p0x, p0z], [p1x, p1z], [p2x, p2z], [p0x, p0z], [p2x, p2z], [p3x, p3z]]) uvT.push(x / 2.5, z / 2.5);
    return { muro, uvM, top, uvT, pietre };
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
    // pietre: tufo e calcare locali, grigio caldo con poca variazione per sasso
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    let n = 0;
    for (const b of this.pezzi.values())
      for (let i = 0; i < b.pietre.length && n < PIETRE_MAX; i += 8, n++) {
        const P = b.pietre, tono = P[i + 7];
        e.set((tono - 0.5) * 0.25, P[i + 3], (tono * 7 % 1 - 0.5) * 0.25);
        m.compose(v.set(P[i], P[i + 1], P[i + 2]), q.setFromEuler(e), sc.set(P[i + 4], P[i + 5], P[i + 6]));
        this.pietre.setMatrixAt(n, m);
        // tufo giallastro e grigio del Palatino, mai bianco: alcune pietre più scure (umide, muschio)
        const l = 0.36 + tono * 0.22, grigio = (tono * 13) % 1;
        this.pietre.setColorAt(n, grigio < 0.35 ? c.setRGB(l * 0.98, l * 0.96, l * 0.9, THREE.SRGBColorSpace) : c.setRGB(l * 1.1, l * 0.97, l * 0.74, THREE.SRGBColorSpace));
      }
    this.pietre.count = n;
    this.pietre.instanceMatrix.needsUpdate = true;
    if (this.pietre.instanceColor) this.pietre.instanceColor.needsUpdate = true;
    this.triangoli += n * 20;
    let nt = 0; for (const b of this.pezzi.values()) nt += (b.lastre?.length ?? 0) / 8;
    if (nt > this.lastre.instanceMatrix.count) { this.lastre.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(nt * 32), 16); this.lastre.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nt * 6), 3); }
    let j = 0; for (const b of this.pezzi.values()) for (let i = 0; i < (b.lastre?.length ?? 0); i += 8, j++) {
      const P = b.lastre!, t = P[i + 7], l = 0.42 + t * 0.2; e.set((t - 0.5) * 0.07, P[i + 3], ((t * 7) % 1 - 0.5) * 0.07);
      this.lastre.setMatrixAt(j, m.compose(v.set(P[i], P[i + 1], P[i + 2]), q.setFromEuler(e), sc.set(P[i + 4], P[i + 5], P[i + 6])));
      this.lastre.setColorAt(j, (t * 13) % 1 < 0.35 ? c.setRGB(l * 0.98, l * 0.96, l * 0.9, THREE.SRGBColorSpace) : c.setRGB(l * 1.08, l * 0.97, l * 0.77, THREE.SRGBColorSpace));
    }
    this.lastre.count = j; this.lastre.instanceMatrix.needsUpdate = true; if (this.lastre.instanceColor) this.lastre.instanceColor.needsUpdate = true; this.triangoli += j * 49;
    let nl = 0; for (const b of this.pezzi.values()) nl += (b.legni?.length ?? 0) / 8;
    if (nl > this.legni.instanceMatrix.count) { // più posto: si rifanno le matrici, geometria e materiale restano
      const cap = nl * 2; this.legni.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16); this.legni.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    }
    let k = 0; const o = new THREE.Object3D();
    for (const b of this.pezzi.values()) for (let i = 0; i < (b.legni?.length ?? 0); i += 8, k++) {
      const [ax, ay, az, bx, by, bz, d, tono] = b.legni!.slice(i, i + 8);
      o.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); o.scale.set(d, d, Math.hypot(bx - ax, by - ay, bz - az)); o.up.set(0, Math.abs(by - ay) > 0.9 * o.scale.z ? 0 : 1, Math.abs(by - ay) > 0.9 * o.scale.z ? 1 : 0); o.lookAt(bx, by, bz); o.updateMatrix();
      this.legni.setMatrixAt(k, o.matrix); const l = 0.75 + tono * 0.4; this.legni.setColorAt(k, c.setRGB(0.56 * l, 0.45 * l, 0.32 * l, THREE.SRGBColorSpace));
    }
    this.legni.count = k; this.legni.instanceMatrix.needsUpdate = true; if (this.legni.instanceColor) this.legni.instanceColor.needsUpdate = true; this.triangoli += k * (telefono ? 24 : 32);
  }

  /** per fotogramma solo un confronto: lontano dal villaggio le pietre 3D si spengono e resta il muretto dipinto */
  update(cam: THREE.Vector3) {
    if (this.pietre.count === 0) return;
    // distanza dalla pietra più vicina approssimata col centro dei basamenti (aggiornato a ogni ricostruzione)
    this.lastre.visible = this.pietre.visible = this.vicino(cam) < PIETRE_DIST;
  }
  private vicino(cam: THREE.Vector3) {
    let d = Infinity;
    for (const b of this.pezzi.values()) { const P = b.pietre; if (P.length) d = Math.min(d, Math.hypot(P[0] - cam.x, P[1] - cam.y, P[2] - cam.z)); }
    return d;
  }
}
