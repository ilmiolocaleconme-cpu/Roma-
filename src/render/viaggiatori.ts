// Comitive in viaggio sulle strade del territorio: i mercanti di Veio, la carovana dei metalli e una schiera di Veio.
// Le carovane le muove il nucleo (src/core/carovana.ts): qui arriva dov'è e quanto va svelta, e fra un messaggio e l'altro la
// posizione si prolunga. La schiera è ancora SOLO DISEGNO: va e viene sulla strada e non combatte.
// La posizione è in metri sulla strada intera, non dentro una mappa: passando da un riquadro all'altro non succede niente.
import * as THREE from "three";
import type { QualeCarovana } from "../core/carovana";
import { Percorso, type Territorio } from "../core/territorio";
import { LAVORO, AnimaliRenderer } from "./animali";
import { AbitantiRenderer } from "./abitanti";
import type { TerrainRenderer } from "./terrain";
import type { CarovanaInfo } from "../sim/protocol";

export const PASSO_MS = 1.25; // m/s: passo di un asino carico [Probabile]
const OGNI = 0.2;             // s fra due posizioni mandate ai disegni (come il nucleo, 5 volte al secondo)
const VICINO = 2500;          // m: più lontano non si disegna e non si scaricano i modelli

interface Membro { dietro: number; lato: number; tipo: number; mestiere: number }
interface Capo { dietro: number; lato: number }
export class Comitiva {
  s = 0; verso = 1; sosta = 0;
  /** in strada adesso: se no non si disegna e non si può seguire */
  attiva = true;
  constructor(readonly chiave: string, readonly nome: string, readonly via: Percorso, readonly gente: Membro[], readonly asini: Capo[], partenza: number) { this.s = partenza * via.lunghezza; }
  readonly pos = { x: 0, z: 0, dir: 0 };
  avanza(m: number, dt: number) {
    if (this.sosta > 0) { this.sosta -= dt; if (this.sosta <= 0) this.verso = -this.verso; }
    else {
      this.s += m * this.verso;
      if (this.s <= 0 || this.s >= this.via.lunghezza) { this.s = Math.min(this.via.lunghezza, Math.max(0, this.s)); this.sosta = 8; } // arrivati: sosta, poi si torna
    }
    this.punto(0, 0, this.pos);
  }
  punto(dietro: number, lato: number, out: { x: number; z: number; dir: number }) {
    this.via.punto(this.s - dietro * this.verso, out);
    if (this.verso < 0) out.dir += Math.PI;
    const d = out.dir; out.x += Math.cos(d) * lato; out.z -= Math.sin(d) * lato;
    return out;
  }
}

/** Una carovana: posizione e merci dal nucleo. La strada parte da Roma (s = 0) e finisce al paese da cui viene (casa). */
export class CarovanaVista extends Comitiva {
  info: CarovanaInfo | null = null;
  senzaFabbro = false;
  constructor(readonly quale: QualeCarovana, /** "Veio", "la Tolfa": con le preposizioni già fatte */ readonly casa: { nome: string; da: string; a: string }, nome: string, via: Percorso, gente: Membro[], asini: Capo[]) { super(quale, nome, via, gente, asini, 1); }
  prossimaGiorno: number | null = null;
  attiva = false;
  private s0 = 0; private v = 0; private t0 = 0;
  imposta(i: CarovanaInfo | null, prossima: number | null, senzaFabbro = false) {
    this.senzaFabbro = senzaFabbro;
    const nuova = !this.info && !!i;
    this.info = i; this.prossimaGiorno = prossima; this.attiva = !!i;
    if (!i) return;
    this.s0 = i.quota * this.via.lunghezza; this.v = i.velQuota * this.via.lunghezza; this.t0 = performance.now();
    this.sosta = i.fase === "sosta" ? 1 : 0; this.verso = i.fase === "ritorno" ? 1 : -1;
    if (nuova) { this.s = this.s0; this.punto(0, 0, this.pos); }
  }
  avanza(_m: number, dt: number) {
    if (!this.attiva) return;
    const L = this.via.lunghezza, dove = Math.min(L, Math.max(0, this.s0 + this.v * Math.min(1, (performance.now() - this.t0) / 1000)));
    this.s += this.v * dt; this.s += (dove - this.s) * (1 - Math.exp(-dt * 5)); // i messaggi arrivano a scatti: si rientra piano
    this.s = Math.min(L, Math.max(0, this.s));
    this.punto(0, 0, this.pos);
  }
  /** quota del tempo normale che serve perché cammini a `volte` il passo d'asino */
  ritmoTempo(volte: number): number | null { return this.info ? Math.min(1, (volte * PASSO_MS) / (this.info.velNormale * this.via.lunghezza)) : null; }
}

export class Viaggiatori {
  readonly carovana: CarovanaVista;
  /** dalle miniere della Tolfa; manca se il territorio largo non è stato caricato */
  readonly metalli: CarovanaVista | null;
  readonly comitive: Comitiva[];
  /** gente degli altri villaggi: va avanti e indietro fra due capanne, solo per non vederli vuoti */
  private villici: { cx: number; cz: number; ax: number; az: number; bx: number; bz: number; l: number; t: number; tipo: number }[] = [];
  private ora = 0;
  private gente: AbitantiRenderer; private bestie: AnimaliRenderer;
  private t = 0; private caricati = false; private vuoto = true;
  constructor(scene: THREE.Scene, terrain: TerrainRenderer, T: Territorio, private base: string) {
    this.gente = new AbitantiRenderer(scene, (x, z) => terrain.heightAt(x, z));
    this.bestie = new AnimaliRenderer(terrain, ["asino"]); scene.add(this.bestie.group);
    const fila = (n: number, passo: number, da: number) => Array.from({ length: n }, (_, i) => ({ dietro: da + i * passo, lato: ((i * 37) % 7) / 7 * 0.8 - 0.4 }));
    const mercanti = [[-2.5, 0.3, 0], [3.6, 1.1, 0], [8.4, -1.1, 0], [13.2, 1.1, 1], [18, -1.1, 0], [23.4, 0.4, 2], [25, -0.8, 0]].map(([dietro, lato, tipo]) => ({ dietro, lato, tipo, mestiere: 0 }));
    const soldati = Array.from({ length: 48 }, (_, i) => ({ dietro: Math.floor(i / 3) * 2 + (i % 5) * 0.12, lato: (i % 3 - 1) * 1.05, tipo: 0, mestiere: 4 }));
    this.popola(T);
    this.carovana = new CarovanaVista("veio", { nome: "Veio", da: "Da Veio", a: "a Veio" }, "Mercanti di Veio", T.strade[0], mercanti, fila(5, 4.8, 1));
    // il metallo pesa: più asini, e tre uomini armati di scorta in testa e in coda
    const miniere = T.dati.strade.find((s) => s.nome.startsWith("Via delle miniere"));
    const portatori = Array.from({ length: 12 }, (_, i) => ({ dietro: i * 3.3 - 2, lato: i % 2 ? 1.1 : -1.1, tipo: i % 5 === 4 ? 1 : 0, mestiere: i < 2 || i === 11 ? 4 : 0 }));
    this.metalli = miniere ? new CarovanaVista("metalli", { nome: "la Tolfa", da: "Dalla Tolfa", a: "alla Tolfa" }, "Carovana dei metalli", new Percorso("Via dei metalli", [...T.dati.strade[0].p, ...miniere.p]), portatori, fila(8, 4.6, 2)) : null;
    this.comitive = [
      this.carovana, ...(this.metalli ? [this.metalli] : []),
      new Comitiva("schiera", "Schiera di Veio", T.strade[2], soldati, fila(3, 4, 37), 0.1),
    ];
  }
  private popola(T: Territorio) {
    const cas = T.dati.case;
    for (const c of T.dati.citta) {
      const q = cas.filter((k) => Math.hypot(k[0] - c.x, k[1] - c.z) < 700); if (q.length < 2) continue;
      for (let i = 0; i < Math.min(45, q.length); i++) {
        const a = q[(i * 7) % q.length], b = q.filter((k) => k !== a).sort((u, v) => Math.hypot(u[0] - a[0], u[1] - a[1]) - Math.hypot(v[0] - a[0], v[1] - a[1]))[i % 3] ?? a;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, m = Math.min(7, l * 0.4), o = ((i * 5) % 7) - 3;
        // si fermano davanti alle capanne, non dentro
        this.villici.push({ cx: c.x, cz: c.z, ax: a[0] + ux * m - uz * o, az: a[1] + uz * m + ux * o, bx: b[0] - ux * m - uz * o, bz: b[1] - uz * m + ux * o, l: Math.max(1, l - 2 * m), t: i * 9.7, tipo: [0, 1, 1, 0, 3, 2][i % 6] });
      }
    }
  }
  private carica() {
    if (this.caricati) return; this.caricati = true;
    this.gente.carica(this.base + "persone/persone.json").catch((e) => console.warn("viaggiatori:", e));
    this.bestie.carica(this.base + "animali/animali.json").catch((e) => console.warn("viaggiatori:", e));
  }
  /** ritmo = quante volte più svelti del passo vero (solo mentre li si segue); 0 = fermi */
  aggiorna(dt: number, camera: THREE.PerspectiveCamera, ritmo: number) {
    for (const c of this.comitive) c.avanza(PASSO_MS * ritmo * dt, dt * Math.min(1, ritmo));
    const vicine = this.comitive.filter((c) => c.attiva && Math.hypot(c.pos.x - camera.position.x, c.pos.z - camera.position.z) < VICINO);
    const paese = this.villici.filter((v) => Math.hypot(v.cx - camera.position.x, v.cz - camera.position.z) < 1300);
    const qualcuno = vicine.length + paese.length > 0;
    if (qualcuno) this.carica();
    this.t += dt; this.ora += dt * Math.min(1, ritmo);
    if (this.t >= OGNI && this.caricati && (qualcuno || !this.vuoto)) { this.t = 0; this.vuoto = !qualcuno; this.manda(vicine, paese, ritmo); }
    this.gente.aggiorna(dt, camera);
    this.bestie.ritmo = Math.min(1.8, Math.max(0.01, ritmo)); this.bestie.aggiorna(camera, dt);
  }
  private manda(cs: Comitiva[], paese: Viaggiatori["villici"], ritmo: number) {
    const n = cs.reduce((a, c) => a + c.gente.length, paese.length), o = { x: 0, z: 0, dir: 0 };
    const m = { t: "abitanti" as const, n, id: new Uint32Array(n), xz: new Float32Array(n * 2), stato: new Uint8Array(n), tipo: new Uint8Array(n), dir: new Float32Array(n), mestiere: new Uint8Array(n), lavoro: new Uint8Array(n) };
    const asini: { specie: string; posto: number; stato: number; x: number; y: number; dir: number }[] = [];
    let k = 0;
    cs.forEach((c, ic) => {
      const cammina = c.sosta <= 0 && ritmo > 0;
      c.gente.forEach((g, i) => {
        c.punto(g.dietro, g.lato, o);
        m.id[k] = this.comitive.indexOf(c) * 1000 + i + 1; m.xz[k * 2] = o.x; m.xz[k * 2 + 1] = o.z; m.dir[k] = o.dir; m.stato[k] = cammina ? 1 : 0; m.tipo[k] = g.tipo; m.mestiere[k] = g.mestiere; k++;
      });
      for (const a of c.asini) { c.punto(a.dietro, a.lato, o); const [x, y] = this.griglia(o.x, o.z); asini.push({ specie: "asino", posto: -1 - ic, stato: cammina ? LAVORO.bastoCarico : LAVORO.riposo, x, y, dir: o.dir }); }
    });
    for (const v of paese) {
      const giro = 2 * (v.l / 1.1 + 14), u = (this.ora + v.t) % giro, meta = giro / 2, q = u % meta, a = Math.min(1, Math.max(0, (q - 14) / (meta - 14))), torna = u >= meta, f = torna ? 1 - a : a;
      m.id[k] = 5000 + this.villici.indexOf(v); m.xz[k * 2] = v.ax + (v.bx - v.ax) * f; m.xz[k * 2 + 1] = v.az + (v.bz - v.az) * f;
      m.dir[k] = Math.atan2(v.bx - v.ax, v.bz - v.az) + (torna ? Math.PI : 0); m.stato[k] = q > 14 && ritmo > 0 ? 1 : 0; m.tipo[k] = v.tipo; k++;
    }
    this.gente.imposta(m); this.bestie.impostaLavoroLista(asini);
  }
  /** la carovana sotto il dito (persone o asini, entro 34 px) */
  toccaCarovana(sx: number, sy: number, camera: THREE.Camera, quota: (x: number, z: number) => number): CarovanaVista | null {
    return [this.carovana, this.metalli].find((c) => c && this.toccata(c, sx, sy, camera, quota)) ?? null;
  }
  private toccata(c: CarovanaVista, sx: number, sy: number, camera: THREE.Camera, quota: (x: number, z: number) => number): boolean {
    if (!c.attiva || Math.hypot(c.pos.x - camera.position.x, c.pos.z - camera.position.z) > VICINO) return false;
    const o = { x: 0, z: 0, dir: 0 }, v = new THREE.Vector3();
    return [...c.gente, ...c.asini].some((m) => {
      c.punto(m.dietro, m.lato, o); v.set(o.x, quota(o.x, o.z) + 0.9, o.z).project(camera);
      return v.z < 1 && Math.hypot((v.x * 0.5 + 0.5) * innerWidth - sx, (0.5 - v.y * 0.5) * innerHeight - sy) < 34;
    });
  }
  private griglia(x: number, z: number): [number, number] { return [(x + 1500) / 2, (1500 - z) / 2]; }
}
