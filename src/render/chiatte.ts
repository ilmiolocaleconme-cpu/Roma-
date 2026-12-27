// Barche che passano il fiume, dalla piroga alla chiatta commerciale (forme in barche_geo.ts). Le chiatte corrono lungo una corda tesa
// fra le due sponde, coi traghettatori che la tirano; le altre si spingono col bastone lungo.
// Ci sono quelle fisse dove una strada incontra un fiume largo (Tevere al vecchio guado, Aniene) e quelle del villaggio.
// Lontano dalle case ogni chiatta ha la capanna dei traghettatori, accanto alla strada e non sopra; vicino bastano i falò e le fiaccole.
// Un focolare per riva, acceso di notte, coi tronchi dove ci si siede prima di dormire (utente 2026-12-25).
// Solo disegno: chi passa e quando lo dice il nucleo (carovane) o la posizione di chi porta le merci.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ChiattaVista } from "../sim/protocol";
import type { Percorso, Territorio } from "../core/territorio";
import { CHIATTA_M, mezzoChiatta, passaggiStrade, rivaAcqua, type Passaggio, type Punto } from "../core/traversata";
import { barcaGeo, PIANI } from "./barche_geo";
import { telefono } from "./scena";
import { woodTexture } from "./works";
import { FUNE_ALTA, FUNE_LATO, GESTO_CHIATTA } from "./pose_chiatta";
import type { FuocoLibero } from "./luci";
import { conFuochi } from "./fuochi_shader";

const VICINO = 2500; // m
const PASSO_MS = 0.6, SOSTA_S = 14, RIENTRO_MS = 3.5; /* la sera dura pochi secondi: l'ultima corsa va svelta come la gente che torna */               // quando non c'è nessuna carovana va e viene piano
export interface Barcaiolo { x: number; z: number; dir: number; passeggero: boolean; /** gesto (pose_chiatta.ts), null = sta fermo */ gesto: number | null; /** persona del villaggio, null = di un altro insediamento */ id: number | null; /** m/s della chiatta */ vel: number }
type Momento = "notte" | "alba" | "giorno" | "rientro" | "sera";
interface Vista extends Passaggio { misura: { lunga: number; larga: number }; tipo: string; fune: boolean; /** barca nuova in cantiere, sulla riva */ cantiere: THREE.Mesh | null; piazzola: THREE.Vector3; corda: THREE.Mesh; nave: THREE.Mesh; riva: THREE.Group; u: number; t: number; va: boolean; gente: number; mossa: boolean; occupata: number;
  /** riva dei traghettatori (0 = a, 1 = b), da che insediamento vengono, chi sono e se oggi ci sono */ casa: 0 | 1; di: string; uomini: number[]; ci: boolean; accesi: boolean; verso: 1 | -1; vel: number;
  /** vicino alle case: niente capanna, falò e fiaccole; capanna = il falò di casa */ vicino: boolean; torce: THREE.Vector3[]; /** rive col fiume alto: capanna e fuochi stanno dietro queste, e non si spostano quando il livello cambia */ alte: { a: Punto; b: Punto; y: number }; /** pezzi di strada vicini alle due rive */ strade: number[][]; /** passano le greggi */ bestie: boolean;
  capanna: THREE.Vector3; fuochi: THREE.Vector3[]; baracca: THREE.Group }
/** dove stanno i tronchi per sedersi, attorno al focolare: angolo; chi ci sta seduto guarda il fuoco */
const SEDILI = [0.9, 2.6, 4.4], SEDILE_M = 1.55;

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); return g; };
const palo = (r: number, h: number, x: number, y: number, z: number, sdraiato = false) => { const g = new THREE.CylinderGeometry(r, r * 1.08, h, 7); if (sdraiato) g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };

/** capanna piccola: parete di graticcio, tetto di paglia, porta verso il fiume (+z) */
function capannaPezzi(): [string, THREE.BufferGeometry][] {
  const muro = new THREE.CylinderGeometry(1.5, 1.55, 1.7, 16, 1, true); muro.translate(0, 0.45, 0); muro.scale(1.3, 1, 1);
  const tetto = new THREE.ConeGeometry(2.25, 1.9, 18, 1, true); tetto.translate(0, 2.05, 0); tetto.scale(1.25, 1, 1);
  const porta = box(0.8, 1.15, 0.12, 0, 0.58, 1.52);
  return [["graticcio", muro], ["paglia", tetto], ["buio", porta]];
}

const proietta = (t: number[], x: number, z: number): [number, number] => { const dx = t[2] - t[0], dz = t[3] - t[1], k = Math.min(1, Math.max(0, ((x - t[0]) * dx + (z - t[1]) * dz) / (dx * dx + dz * dz || 1))); return [t[0] + dx * k, t[1] + dz * k]; };
const lontano = (t: number[], x: number, z: number) => { const [a, b] = proietta(t, x, z); return Math.hypot(x - a, z - b); };

export class Chiatte {
  readonly group = new THREE.Group();
  private fisse: Vista[] = []; private mie: Vista[] = [];
  private legno: THREE.MeshLambertMaterial; private corda = new THREE.MeshLambertMaterial({ color: 0xb79c6c });
  private delta = 0; private momento_: Momento = "giorno"; private piena = false;
  private pezzi = capannaPezzi(); private mat: Record<string, THREE.Material>; private pietra = new THREE.MeshLambertMaterial({ color: 0x8d877c }); private brace = new THREE.MeshLambertMaterial({ color: 0x3a2a20 }); private tronco = new THREE.MeshLambertMaterial({ color: 0x5b4632 }); private taglio = new THREE.MeshLambertMaterial({ color: 0xb48c5a, side: THREE.DoubleSide });
  /** cambia quando si accendono o si spengono i focolari */
  onFuochi: ((f: FuocoLibero[]) => void) | null = null; private firma = "";
  constructor(private terra: (x: number, z: number) => number, base = "./") {
    const tex = (f: string, n: number) => { const t = new THREE.TextureLoader().load(`${base}poderi/${f}`); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(n, 1); return t; };
    this.mat = { graticcio: new THREE.MeshLambertMaterial({ map: tex("graticcio_col.jpg", 5), side: THREE.DoubleSide }), paglia: new THREE.MeshLambertMaterial({ map: tex("paglia_col.jpg", 6), side: THREE.DoubleSide }), buio: new THREE.MeshLambertMaterial({ color: 0x1b1410 }) };
    for (const m of [...Object.values(this.mat), this.pietra, this.brace, this.tronco, this.taglio, this.corda]) m.onBeforeCompile = (sh) => conFuochi(sh); // di notte prendono la luce del focolare
    this.legno = new THREE.MeshLambertMaterial({ map: woodTexture() }); this.legno.onBeforeCompile = (sh) => conFuochi(sh); this.legno.color.setRGB(0.78, 0.86, 0.95);
  }
  private vie: Percorso[] = [];
  /** una strada nuova: capanna e fuochi che ci starebbero sopra si spostano */
  strada(p: Percorso) {
    this.vie.push(p); let k = false;
    for (const v of [...this.fisse, ...this.mie]) if (this.tratti((v.a.x + v.b.x) / 2, (v.a.z + v.b.z) / 2, 120, [p]).length) { this.smonta(v.baracca); v.baracca.clear(); this.campo(v); k = true; }
    if (k) { this.firma = ""; this.aggiornaFuochi(); this.onRive?.(); }
  }
  /** pezzi di strada entro r metri da un punto */
  private tratti(x: number, z: number, r: number, vie = this.vie): number[][] {
    const o: number[][] = []; for (const s of vie) for (let i = 1; i < s.n; i++) { const q = [s.p[i * 2 - 2], s.p[i * 2 - 1], s.p[i * 2], s.p[i * 2 + 1]]; if (lontano(q, x, z) < r) o.push(q); }
    return o;
  }
  /** Posto asciutto e in piano dietro una riva, accanto alla strada e mai sopra: `via` = metri dal mezzo della strada, `raggio` = quanto è grande la cosa. */
  private accanto(q: Punto, fx: number, fz: number, y: number, dietro: number, via: number, raggio: number, strade: number[][], occupati: [THREE.Vector3, number][], vicinoA?: THREE.Vector3): THREE.Vector3 {
    let best = new THREE.Vector3(q.x, y, q.z), voto = Infinity;
    for (let d = dietro; d <= dietro + 20; d += 1.5) for (let l = -18; l <= 18; l += 1.5) {
      const x = q.x + fx * d + fz * l, z = q.z + fz * d - fx * l, h = [[0, 0], [raggio, 0], [-raggio, 0], [0, raggio], [0, -raggio]].map(([i, j]) => this.terra(x + i, z + j)), giu = Math.min(...h);
      const s = Math.min(...strade.map((t) => lontano(t, x, z)));
      const v = (giu < y + 0.4 ? 60 + (y - giu) * 10 : 0) + (Math.max(...h) - giu) * 5 + (s < via ? 300 + (via - s) * 20 : (s - via) * 0.7) + d * 0.3 + occupati.reduce((t, [o, r]) => t + (Math.hypot(x - o.x, z - o.z) < r + raggio ? 300 : 0), 0) + (vicinoA ? Math.hypot(x - vicinoA.x, z - vicinoA.z) * 0.8 : 0);
      if (v < voto) { voto = v; best = new THREE.Vector3(x, this.terra(x, z), z); }
    }
    return best;
  }
  private campo(v: Vista) {
    const m = mezzoChiatta(v.alte.a, v.alte.b, 0), ux = Math.sin(m.dir), uz = Math.cos(m.dir), g = v.baracca, y = v.alte.y;
    const rive = [[v.alte.a, -ux, -uz], [v.alte.b, ux, uz]] as const, [c, fx, fz] = rive[v.casa], [o, ox, oz] = rive[1 - v.casa];
    // la strada arriva all'approdo in asse; dietro gira, ed è quella disegnata
    const strade = [...this.tratti(c.x, c.z, 60), [c.x, c.z, c.x + fx * 14, c.z + fz * 14]], diLa = [...this.tratti(o.x, o.z, 60), [o.x, o.z, o.x + ox * 14, o.z + oz * 14]];
    v.strade = [...strade, ...diLa];
    if (v.vicino) v.capanna = this.accanto(c, fx, fz, y, 5, 5, 2, strade, []);
    else {
      v.capanna = this.accanto(c, fx, fz, y, 9, 7.5, 2.6, strade, []);
      // la porta guarda la strada
      let k = strade[0], d0 = Infinity; for (const t of strade) { const d = lontano(t, v.capanna.x, v.capanna.z); if (d < d0) { d0 = d; k = t; } }
      const [px, pz] = proietta(k, v.capanna.x, v.capanna.z), casa = new THREE.Group();
      for (const [n, geo] of this.pezzi) { const k = new THREE.Mesh(geo, this.mat[n]); k.castShadow = !telefono; k.receiveShadow = true; casa.add(k); }
      casa.name = "capanna"; casa.position.copy(v.capanna); casa.rotation.y = Math.atan2(px - v.capanna.x, pz - v.capanna.z); g.add(casa);
    }
    const f0 = v.vicino ? v.capanna : this.accanto(c, fx, fz, y, 4, 4.5, 2, strade, [[v.capanna, 2.4]], v.capanna);
    v.fuochi = [f0, this.accanto(o, ox, oz, y, 5, 4.5, 2, diLa, [])];
    v.piazzola = this.accanto(c, fx, fz, y, 6, 7, 4, strade, [[v.capanna, 4], [f0, 3]]);
    for (const [quale, f] of v.fuochi.entries()) { // cerchio di sassi e tre ceppi
      const p: THREE.BufferGeometry[] = []; for (let i = 0; i < 9; i++) { const s = new THREE.DodecahedronGeometry(0.17 + (i % 3) * 0.03); s.translate(Math.cos((i / 9) * 6.283) * 0.62, 0.07, Math.sin((i / 9) * 6.283) * 0.62); p.push(s); }
      const sassi = new THREE.Mesh(mergeGeometries(p)!, this.pietra); sassi.position.copy(f); g.add(sassi);
      const l = [0, 1, 2].map((i) => { const c = new THREE.CylinderGeometry(0.06, 0.07, 0.85, 6); c.rotateZ(1.25); c.translate(0.12, 0.16, 0); c.rotateY(i * 2.1); return c; });
      const ceppi = new THREE.Mesh(mergeGeometries(l)!, this.brace); ceppi.position.copy(f); g.add(ceppi);
      // tronchi per sedersi: tre dove stanno i traghettatori, due di là
      for (const [i, a] of SEDILI.slice(0, quale ? 2 : 3).entries()) {
        const x = f.x + Math.cos(a) * SEDILE_M, z = f.z + Math.sin(a) * SEDILE_M, r = 0.19 + (i % 2) * 0.02, t = new THREE.Group();
        const corpo = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, 0.95 + i * 0.12, 9, 1, true), this.tronco), teste = new THREE.Mesh(mergeGeometries([1, -1].map((s) => { const c = new THREE.CircleGeometry(r * (s > 0 ? 1 : 1.06), 9); c.rotateX((-s * Math.PI) / 2); c.translate(0, (s * (0.95 + i * 0.12)) / 2, 0); return c; }))!, this.taglio);
        t.add(corpo, teste); for (const k of [corpo, teste]) { k.castShadow = !telefono; k.receiveShadow = true; }
        t.position.set(x, this.terra(x, z) + r * 0.85, z); t.rotation.set(Math.PI / 2, 0, a + (i - 1) * 0.12); g.add(t); // sdraiato, di traverso al fuoco
      }
    }
    v.torce = [];
    if (v.vicino) for (const [q, a, b] of [[c, fx, fz], [o, ox, oz]] as const) for (const s of [1, -1]) {
      const x = q.x + a * 3.5 + b * 3 * s, z = q.z + b * 3.5 - a * 3 * s, h = Math.max(this.terra(x, z), y), t = new THREE.Mesh(mergeGeometries([palo(0.05, 2.3, 0, 0.95, 0), palo(0.085, 0.32, 0, 2.05, 0)])!, this.brace);
      t.position.set(x, h, z); t.castShadow = !telefono; g.add(t); v.torce.push(new THREE.Vector3(x, h + 2.1, z));
    }
  }
  private crea(p: Passaggio, casa: 0 | 1, di: string, vicino: boolean, tipo = "chiatta", misura = CHIATTA_M, fune = true, alte: Vista["alte"] = p): Vista {
    const nave = new THREE.Mesh(barcaGeo(tipo, misura), this.legno); nave.castShadow = !telefono; nave.receiveShadow = true;
    const v: Vista = { ...p, tipo, misura, fune, cantiere: null, piazzola: new THREE.Vector3(), corda: new THREE.Mesh(), nave, riva: new THREE.Group(), u: 1, t: 0, va: false, gente: 0, mossa: false, occupata: -1, casa, di, uomini: [], ci: false, accesi: false, verso: 1, vel: 0, vicino, torce: [], alte, strade: [], bestie: false, capanna: new THREE.Vector3(), fuochi: [], baracca: new THREE.Group() };
    this.campo(v);
    // due pali piantati sulle sponde e la corda tesa fra loro, con un po' di pancia
    const m = mezzoChiatta(p.a, p.b, 0, misura.lunga), ux = Math.sin(m.dir), uz = Math.cos(m.dir), lx = uz, lz = -ux, W = misura.larga / 2 - 0.25, y0 = p.y + PIANI[tipo] + FUNE_ALTA;
    const capo = (q: Punto, s: number): THREE.Vector3 => { const x = q.x + lx * W + ux * s, z = q.z + lz * W + uz * s, g = Math.max(this.terra(x, z), p.y), t = new THREE.Mesh(palo(0.16, 3, 0, 0, 0), this.legno); t.position.set(x, g + 0.7, z); v.riva.add(t); return new THREE.Vector3(x, g + 1.7, z); };
    if (fune) { const A = capo(p.a, -3), B = capo(p.b, 3), punti = [A]; for (let i = 1; i < 12; i++) { const k = i / 12; punti.push(new THREE.Vector3(A.x + (B.x - A.x) * k, y0 + 0.06 * (2 * k - 1) ** 2, A.z + (B.z - A.z) * k)); } punti.push(B);
    v.corda = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(punti), 40, 0.035, 5), this.corda); v.riva.add(v.corda); }
    for (const [q, s] of [[p.a, -1], [p.b, 1]] as const) for (let i = 0; i < 5; i++) { // approdo di tronchi
      const t = new THREE.Mesh(palo(0.14, 4.4, 0, 0, 0, true), this.legno), x = q.x + ux * s * i * 0.55, z = q.z + uz * s * i * 0.55; t.rotation.y = m.dir + Math.PI / 2; t.position.set(x, Math.max(this.terra(x, z), p.y + 0.15) + 0.05, z); v.riva.add(t);
    }
    this.group.add(nave, v.riva, v.baracca); this.posa(v); queueMicrotask(() => this.onRive?.()); return v;
  }
  private via(v: Vista) { this.group.remove(v.nave, v.riva, v.baracca); if (v.cantiere) this.group.remove(v.cantiere); this.smonta(v.riva); this.smonta(v.baracca); }
  private smonta(g: THREE.Group) { const mie = new Set(this.pezzi.map((q) => q[1])); g.traverse((o) => { if (o instanceof THREE.Mesh && !mie.has(o.geometry)) o.geometry.dispose(); }); }
  private posa(v: Vista) { const m = mezzoChiatta(v.a, v.b, v.u, v.misura.lunga); v.nave.position.set(m.x, v.y + (v.chiave[0] === "f" ? this.delta : 0), m.z); v.nave.rotation.y = m.dir; }

  /** dove le strade incontrano un fiume più largo di `oltreM`. Regola (utente 2026-12-25): ogni chiatta è dell'insediamento più vicino, e i suoi uomini stanno su quella riva */
  strade(T: Territorio, oltreM: number, vicinoM: number) {
    this.vie.push(...T.strade); for (const v of this.mie) { this.smonta(v.baracca); v.baracca.clear(); this.campo(v); }
    const casaM = (q: Punto) => T.dati.case.reduce((m, k) => Math.min(m, Math.hypot(k[0] - q.x, k[1] - q.z)), Infinity);
    const luoghi = [{ nome: "Roma", x: 0, z: 0 }, ...T.dati.citta];
    for (const p of passaggiStrade(T, oltreM)) {
      const d = (q: Punto, c: Punto) => Math.hypot(q.x - c.x, q.z - c.z), m = { x: (p.a.x + p.b.x) / 2, z: (p.a.z + p.b.z) / 2 }, c = luoghi.reduce((k, l) => (d(m, l) < d(m, k) ? l : k));
      const casa = d(p.a, c) <= d(p.b, c) ? 0 : 1; this.fisse.push(this.crea(p, casa, c.nome, casaM(casa ? p.b : p.a) <= vicinoM));
    }
    this.aggiornaFuochi();
  }
  /** ora della giornata e piena: di notte si dorme nella capanna, con la piena si torna a casa */
  giornata(m: string, piena: boolean) { this.momento_ = m as Momento; this.piena = piena; this.aggiornaFuochi(); }
  /** cambia quando nasce o sparisce una chiatta: il bosco va ridisegnato senza canne sugli approdi */
  onRive: (() => void) | null = null;
  /** approdi, capanna e focolari: niente canne né alberi */
  sgombro(x: number, z: number): boolean {
    for (const v of [...this.fisse, ...this.mie]) {
      const L = Math.hypot(v.b.x - v.a.x, v.b.z - v.a.z), ux = (v.b.x - v.a.x) / L, uz = (v.b.z - v.a.z) / L, s = (x - v.a.x) * ux + (z - v.a.z) * uz, l = Math.abs((z - v.a.z) * ux - (x - v.a.x) * uz);
      if (l > 26 || s < -36 || s > L + 36) continue;
      if (s >= 0 && s <= L) { if (l < 5) return true; continue; }
      const dietro = s < 0 ? -s : s - L, casa = (s < 0) === (v.casa === 0), fuoco = v.fuochi[casa ? 0 : 1]; if (!fuoco) continue;
      if ((dietro < 16 && l < 4) || v.strade.some((t) => lontano(t, x, z) < 3.4)) return true; // sentiero dell'approdo e strada
      if (casa && Math.hypot(x - v.piazzola.x, z - v.piazzola.z) < 6) return true; // dove si costruisce la barca nuova
      if (Math.hypot(x - fuoco.x, z - fuoco.z) < (casa ? 5.5 : 4.5) || (casa && Math.hypot(x - v.capanna.x, z - v.capanna.z) < 5)) return true;
    }
    return false;
  }
  private aggiornaFuochi() {
    for (const v of this.fisse) { v.ci = !this.piena; v.accesi = v.ci; v.va = v.ci; }
    const buio = this.buio, f = [...this.fisse, ...this.mie].flatMap((v) => (buio && v.accesi && v.ci ? [...v.fuochi.map((p) => ({ x: p.x, y: p.y, z: p.z, raggioM: 12, fuori: v.chiave[0] === "f" })), ...v.torce.map((p) => ({ x: p.x, y: p.y, z: p.z, raggioM: 6, fuori: v.chiave[0] === "f", fiaccola: true }))] : []));
    const firma = f.map((p) => `${p.x | 0},${p.z | 0}`).join(); if (firma !== this.firma) { this.firma = firma; this.onFuochi?.(f); }
  }
  /** la gente torna a casa: ultima corsa, poi ci si siede al fuoco */
  private get finita() { return this.buio || this.momento_ === "rientro"; }
  private get buio() { return this.momento_ === "sera" || this.momento_ === "notte"; }
  /** la chiatta sotto il dito (traghettatori, capanna o scafo) */
  tocca(sx: number, sy: number, camera: THREE.Camera): { di: string; id: number | null; ci: boolean; dorme: boolean } | null {
    const p = new THREE.Vector3(), vicino = (x: number, y: number, z: number, px: number) => { p.set(x, y, z).project(camera); return p.z < 1 && Math.hypot((p.x * 0.5 + 0.5) * innerWidth - sx, (0.5 - p.y * 0.5) * innerHeight - sy) < px; };
    for (const v of [...this.fisse, ...this.mie]) {
      const n = v.nave.position; if (n.y < -500 || Math.hypot(n.x - camera.position.x, n.y - camera.position.y, n.z - camera.position.z) > 500) continue;
      const dati = (id: number | null) => ({ di: v.di, id, ci: v.ci, dorme: this.momento_ === "notte" });
      for (const g of this.uominiDi(v)) if (vicino(g.x, (g.gesto === GESTO_CHIATTA.seduto ? this.terra(g.x, g.z) : n.y + PIANI[v.tipo]) + 0.9, g.z, 30)) return dati(g.id);
      if (vicino(v.capanna.x, v.capanna.y + 1.2, v.capanna.z, 34) || (v.chiave[0] === "f" && vicino(n.x, n.y + PIANI[v.tipo], n.z, 40))) return dati(v.uomini[0] ?? null);
    }
    return null;
  }
  /** chiatte del villaggio (celle già in metri di scena) */
  imposta(lista: ChiattaVista[], scena: (x: number, y: number) => [number, number], livelloM: number, diLa: number, altoM = livelloM) {
    const chiavi = new Set<string>();
    for (const c of lista) {
      const r = rivaAcqua(scena(...c.a), scena(...c.b), this.terra, livelloM), scafoFatto = c.fatto[1] ?? 1, chiave = `v${c.id}`; chiavi.add(chiave);
      let v = this.mie.find((q) => q.chiave === chiave);
      if (!v || Math.abs(v.y - livelloM) > 0.02 || v.tipo !== c.tipo) { const u = v?.u ?? 0; if (v) { this.via(v); this.mie = this.mie.filter((q) => q !== v); } v = this.crea({ chiave, ...r, y: livelloM }, 0, "Roma", c.vicino, c.tipo, c.misura, c.fune, { ...rivaAcqua(scena(...c.a), scena(...c.b), this.terra, Math.max(livelloM, altoM)), y: Math.max(livelloM, altoM) }); v.u = u; this.mie.push(v); this.posa(v); }
      v.nave.visible = scafoFatto > 0.05; v.nave.scale.y = Math.max(0.15, scafoFatto); v.riva.visible = (c.fatto[0] ?? 1) > 0.5; v.corda.visible = (c.fatto[2] ?? 1) > 0.99;
      this.inCantiere(v, c.nuova);
      v.va = c.finita && !c.ferma; v.gente = v.va ? Math.min(3, c.persone, diLa) : 0; if (!c.finita) v.u = 0;
      v.uomini = c.uomini; v.ci = v.va; v.accesi = c.accesi; const capanna = c.fatto[3] ?? 1; v.baracca.visible = capanna > 0.05; const casa = v.baracca.getObjectByName("capanna"); if (casa) casa.scale.y = Math.max(0.15, capanna);
    }
    for (const v of this.mie) if (!chiavi.has(v.chiave)) this.via(v);
    this.mie = this.mie.filter((v) => chiavi.has(v.chiave)); this.aggiornaFuochi();
  }
  /** la barca nuova cresce all'asciutto, accanto all'approdo, mentre la vecchia traghetta */
  private inCantiere(v: Vista, n: { tipo: string; misura: { lunga: number; larga: number }; fatto: number } | null) {
    if (v.cantiere && (!n || v.cantiere.name !== n.tipo)) { this.group.remove(v.cantiere); v.cantiere = null; }
    if (!n) return;
    if (!v.cantiere) { const k = v.cantiere = new THREE.Mesh(barcaGeo(n.tipo, n.misura), this.legno); k.name = n.tipo; k.castShadow = !telefono; k.receiveShadow = true; k.position.copy(v.piazzola); k.position.y += 0.35; k.rotation.y = v.nave.rotation.y + Math.PI / 2; this.group.add(k); }
    v.cantiere.scale.set(1, Math.max(0.12, n.fatto), 1);
  }
  /** il Tevere fuori dalla mappa sale e scende (m) */
  livello(d: number) { if (Math.abs(d - this.delta) > 0.01) { this.delta = d; for (const v of this.fisse) this.posa(v); } }
  /** la chiatta più vicina a un punto (per le carovane) */
  vicina(p: Punto): Passaggio | null { let k: Vista | null = null, d0 = 200; for (const v of [...this.fisse, ...this.mie]) { const d = Math.hypot((v.a.x + v.b.x) / 2 - p.x, (v.a.z + v.b.z) / 2 - p.z); if (d < d0) { d0 = d; k = v; } } return k; }

  /** occupate = chiatte prese da una carovana, con quanto sono avanti (0 = riva a); passanti = chi porta merci in questo momento */
  /** barche che passano le greggi adesso: quanto sono avanti (lo dice chi disegna gli animali) */
  greggi = new Map<string, number>();
  /** punto della barca in metri di scena: avanti (verso b) e di lato; null = non è in vista */
  aBordo(chiave: string, avanti: number, lato: number): Punto | null {
    const v = this.mie.find((q) => q.chiave === chiave); if (!v || v.nave.position.y < -500) return null;
    const m = mezzoChiatta(v.a, v.b, v.u, v.misura.lunga), s = Math.sin(m.dir), c = Math.cos(m.dir), k = v.verso; return { x: m.x + s * avanti * k + c * lato, z: m.z + c * avanti * k - s * lato };
  }
  aggiorna(dt: number, camera: THREE.Camera, occupate: Map<string, number>, passanti: Punto[]) {
    for (const v of [...this.fisse, ...this.mie]) {
      const cx = (v.a.x + v.b.x) / 2, cz = (v.a.z + v.b.z) / 2, vede = Math.hypot(cx - camera.position.x, cz - camera.position.z, camera.position.y) < VICINO;
      v.riva.position.y = v.baracca.position.y = vede ? 0 : -1e5; if (!vede) { v.nave.position.y = -1e5; continue; } // così in fondo la telecamera le scarta: a -999 m si disegnavano ancora
      const prima = v.u, L = Math.hypot(v.b.x - v.a.x, v.b.z - v.a.z), lx = (v.b.x - v.a.x) / L, lz = (v.b.z - v.a.z) / L;
      const g = occupate.has(v.chiave) ? undefined : this.greggi.get(v.chiave), q = occupate.get(v.chiave); v.bestie = g !== undefined;
      const p = v.chiave[0] === "v" ? passanti.find((k) => { const s = (k.x - v.a.x) * lx + (k.z - v.a.z) * lz; return s > 0 && s < L && Math.abs((k.z - v.a.z) * lx - (k.x - v.a.x) * lz) < 4; }) : undefined;
      if (q !== undefined) { v.u += Math.min(dt * 1.2, Math.max(-dt * 1.2, q - v.u)); v.occupata = 1; } // se era dall'altra parte torna svelta
      else if (g !== undefined) { v.u += Math.min(dt * 6, Math.max(-dt * 6, g - v.u)); v.occupata = 1; }
      else if (p) { const m = v.misura.lunga / 2; v.u = Math.min(1, Math.max(0, ((p.x - v.a.x) * lx + (p.z - v.a.z) * lz - m) / Math.max(1, L - 2 * m))); v.occupata = 1; }
      else if (this.finita || !v.ci) { const k = (dt * (this.finita ? RIENTRO_MS : PASSO_MS)) / L; v.u += Math.min(k, Math.max(-k, v.casa - v.u)) * (v.nave.visible && v.uomini.length + (v.chiave[0] === "f" ? 1 : 0) ? 1 : 0); v.occupata = 1; } // ultima corsa verso la loro riva
      else if (v.va) {
        if (v.occupata > 0) { v.occupata = -1; v.t = v.u * (L / PASSO_MS); } // riprende da dov'è
        const T = L / PASSO_MS, giro = 2 * (T + SOSTA_S); v.t = (v.t + dt) % giro;
        v.u = v.t < T ? v.t / T : v.t < T + SOSTA_S ? 1 : v.t < 2 * T + SOSTA_S ? 1 - (v.t - T - SOSTA_S) / T : 0;
      }
      v.mossa = Math.abs(v.u - prima) > 1e-6; if (dt > 0) v.vel += ((Math.abs(v.u - prima) * L) / dt - v.vel) * Math.min(1, dt * 8); if (v.mossa) v.verso = v.u > prima ? 1 : -1; this.posa(v);
    }
  }
  /** I due traghettatori: uno tira la corda, l'altro spinge col bastone lungo. La sera siedono sui tronchi accanto al fuoco, di notte dormono (nella capanna, o a casa se è vicina), con la piena sono a casa. */
  private uominiDi(v: Vista): Barcaiolo[] {
    const lavora = v.mossa || v.bestie || !this.finita; // di sera finiscono la corsa e poi scendono
    if (!v.ci && !v.mossa && !v.bestie) return [];
    const id = (k: number) => v.uomini[k] ?? null, n = v.chiave[0] === "v" ? Math.min(2, v.uomini.length) : 2;
    if (!lavora) {
      if (this.momento_ === "notte") return [];
      const f = v.fuochi[0]; return [0, 1].slice(0, n).map((k) => { const g = SEDILI[k], x = f.x + Math.cos(g) * SEDILE_M, z = f.z + Math.sin(g) * SEDILE_M; return { x, z, dir: Math.atan2(f.x - x, f.z - z), passeggero: false, gesto: GESTO_CHIATTA.seduto, id: id(k), vel: 0 }; });
    }
    const m = mezzoChiatta(v.a, v.b, v.u, v.misura.lunga), s = Math.sin(m.dir), c = Math.cos(m.dir), { lunga, larga } = v.misura, W = larga / 2 - 0.25 - FUNE_LATO, d = v.verso, dir = m.dir + (d < 0 ? Math.PI : 0);
    const metti = (av: number, lato: number, gesto: number, k: number): Barcaiolo => ({ x: m.x + s * av + c * lato, z: m.z + c * av - s * lato, dir, passeggero: false, gesto, id: id(k), vel: v.vel });
    const dx = d > 0 ? GESTO_CHIATTA.bastoneDx : GESTO_CHIATTA.bastoneSx, sx = d > 0 ? GESTO_CHIATTA.bastoneSx : GESTO_CHIATTA.bastoneDx, poppa = metti(-d * (lunga / 2 - 1.1), v.tipo === "piroga" ? 0 : -(larga / 2 - 0.5), dx, 0);
    // senza corda: uno spinge da poppa; se sono in due, l'altro da prua sull'altro lato
    if (!v.fune) return [poppa, metti(d * (lunga / 2 - 1.3), larga / 2 - 0.5, sx, 1)].slice(0, n);
    // la corda è sempre dallo stesso lato della chiatta: a sinistra di chi va da a verso b, a destra al ritorno
    return [metti(d * 1.6, W, d > 0 ? GESTO_CHIATTA.funeSx : GESTO_CHIATTA.funeDx, 0), { ...poppa, id: id(1) }].slice(0, n);
  }
  /** traghettatori e chi passa per andare al lavoro */
  gente(): Barcaiolo[] {
    const o: Barcaiolo[] = [];
    for (const v of [...this.fisse, ...this.mie]) {
      if (v.nave.position.y < -500 || !v.nave.visible || v.nave.scale.y < 0.99) continue;
      o.push(...this.uominiDi(v));
      if (v.occupata < 1 && v.va && !this.finita) { const m = mezzoChiatta(v.a, v.b, v.u, v.misura.lunga), s = Math.sin(m.dir), c = Math.cos(m.dir); for (let k = 0; k < v.gente; k++) { const av = k * 1.4 - 1.4, l = v.misura.larga > 2 ? -0.5 + (k % 2) * 0.8 : 0; o.push({ x: m.x + s * av + c * l, z: m.z + c * av - s * l, dir: m.dir, passeggero: true, gesto: null, id: null, vel: 0 }); } }
    }
    return o;
  }
  /** quota del piano (m) se il punto è su una chiatta o sulla sua pedana */
  quota(x: number, z: number): number {
    for (const v of [...this.fisse, ...this.mie]) {
      const p = v.nave.position; if (p.y < -500 || Math.abs(x - p.x) > 8 || Math.abs(z - p.z) > 8) continue;
      const s = Math.sin(v.nave.rotation.y), c = Math.cos(v.nave.rotation.y), av = (x - p.x) * s + (z - p.z) * c, l = (x - p.x) * c - (z - p.z) * s;
      if (Math.abs(av) < v.misura.lunga / 2 + 0.8 && Math.abs(l) < v.misura.larga / 2 + 0.2) return p.y + PIANI[v.tipo];
    }
    return -Infinity;
  }
}
