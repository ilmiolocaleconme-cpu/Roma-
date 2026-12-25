// Comitive in viaggio sulle strade del territorio: i mercanti di Veio, la carovana dei metalli e una schiera di Veio.
// Le carovane le muove il nucleo (src/core/carovana.ts): qui arriva dov'è e quanto va svelta, e fra un messaggio e l'altro la
// posizione si prolunga. La schiera è ancora SOLO DISEGNO: va e viene sulla strada e non combatte.
// La posizione è in metri sulla strada intera, non dentro una mappa: passando da un riquadro all'altro non succede niente.
import * as THREE from "three";
import type { QualeCarovana } from "../core/carovana";
import { Percorso, smussa, type Territorio } from "../core/territorio";
import { LAVORO, AnimaliRenderer } from "./animali";
import { AbitantiRenderer } from "./abitanti";
import type { TerrainRenderer } from "./terrain";
import type { CarovanaInfo } from "../sim/protocol";
import { avantiChiatta, gruppoDi, mezzoChiatta, inTraversata, CHIATTA_M, postoABordo, passaggiStrade, type Passaggio, type Passo } from "../core/traversata";
import type { Chiatte } from "./chiatte";

export const PASSO_MS = 1.25; // m/s: passo di un asino carico [Probabile]
const OGNI = 0.2;             // s fra due posizioni mandate ai disegni (come il nucleo, 5 volte al secondo)
const VICINO = 2500;          // m: più lontano non si disegna e non si scaricano i modelli

interface Membro { dietro: number; lato: number; tipo: number; mestiere: number }
interface Capo { dietro: number; lato: number }
export class Comitiva {
  s = 0; verso = 1; sosta = 0;
  /** in strada adesso: se no non si disegna e non si può seguire */
  attiva = true;
  constructor(readonly chiave: string, readonly nome: string, public via: Percorso, readonly gente: Membro[], readonly asini: Capo[], partenza: number) { this.s = partenza * via.lunghezza; }
  readonly pos = { x: 0, z: 0, dir: 0 };
  avanza(m: number, dt: number) {
    if (this.sosta > 0) { this.sosta -= dt; if (this.sosta <= 0) this.verso = -this.verso; }
    else {
      this.s += m * this.verso;
      if (this.s <= 0 || this.s >= this.via.lunghezza) { this.s = Math.min(this.via.lunghezza, Math.max(0, this.s)); this.sosta = 8; } // arrivati: sosta, poi si torna
    }
    this.punto(0, 0, this.pos);
  }
  /** dove sta un membro: uomini e bestie si contano a parte. "fermo" = aspetta o sta sulla chiatta */
  membro(m: { dietro: number; lato: number }, _i: number, _asino: boolean, out: { x: number; z: number; dir: number }): boolean { this.punto(m.dietro, m.lato, out); return true; }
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
  private t0 = 0; private passatoPrima = false;
  /** strada e fiume: metri di strada delle due rive (s1 dalla parte di Roma), null = si passa sul ponte senza fermarsi */
  fiume: { s1: number; s2: number; p: Passaggio } | null = null;
  /** strade già pronte per passaggio (chiave tipo+id) */
  percorsi = new Map<string, { via: Percorso; fiume: { s1: number; s2: number; p: Passaggio } | null }>();
  /** fila intera, dal primo all'ultimo (m) */
  get fila() { return Math.max(...this.gente.map((g) => g.dietro), ...this.asini.map((a) => a.dietro)); }
  /** metri di strada per una quota del nucleo: prima e dopo il fiume si cammina, con la fila già tutta di là quando si riparte */
  private metri(q: number, passato: boolean): number {
    const L = this.via.lunghezza, F = this.fiume, i = this.info; if (!F || !i) return q * L;
    const qf = i.passaggio.quotaFiume, h = this.fila, roma = (i.fase === "andata") === passato; // dalla parte di Roma?
    if (i.fase === "sosta") return 0;
    const s1 = i.fase === "andata" ? F.s1 - h : F.s1, s2 = i.fase === "andata" ? F.s2 : F.s2 + h;
    return roma ? Math.min(1, q / qf) * s1 : s2 + Math.max(0, (q - qf) / (1 - qf)) * (L - s2);
  }
  /** corse fatte finora, null = non è sul fiume */
  corse(): number | null {
    const t = this.info?.traversata; if (!t || !this.fiume) return null;
    return Math.min(2 * t.gruppi - 1 - 1e-6, t.corsa + t.t + t.vel * Math.min(1, (performance.now() - this.t0) / 1000));
  }
  private passo_(): Passo {
    const F = this.fiume!, v = this.verso, da = v < 0 ? F.p.b : F.p.a, a = v < 0 ? F.p.a : F.p.b;
    return { via: this.via, sDa: v < 0 ? F.s2 : F.s1, sA: v < 0 ? F.s1 : F.s2, verso: v, da, a, fila: this.fila, lunga: F.p.misura?.lunga };
  }
  membro(m: Membro | Capo, i: number, asino: boolean, out: { x: number; z: number; dir: number }): boolean {
    const x = this.corse(); if (x === null) { this.punto(m.dietro, m.lato, out); return true; }
    const n = this.info!.traversata!.gruppi, tutti = asino ? this.asini : this.gente, g = gruppoDi(i, tutti.length, n), primo = tutti.findIndex((_, k) => gruppoDi(k, tutti.length, n) === g), k = i - primo;
    // sulla chiatta: bestie in mezzo, una accanto all'altra; uomini davanti e dietro
    const posto = postoABordo(k, asino ? tutti.filter((_, j) => gruppoDi(j, tutti.length, n) === g).length : 0, asino, this.fiume!.p.misura ?? CHIATTA_M);
    return inTraversata(this.passo_(), x, g, m, posto, out) === "cammina";
  }
  imposta(i: CarovanaInfo | null, prossima: number | null, senzaFabbro = false) {
    this.senzaFabbro = senzaFabbro;
    const nuova = !this.info && !!i;
    this.info = i; this.prossimaGiorno = prossima; this.attiva = !!i;
    if (!i) return;
    const k = i.passaggio.tipo + i.passaggio.id + (i.passaggio.barca ?? ""), pr = this.percorsi.get(k) ?? this.prepara?.(this, i) ?? null;
    if (pr) { this.percorsi.set(k, pr); if (this.via !== pr.via) { this.via = pr.via; } this.fiume = i.passaggio.tipo === "ponte" ? null : pr.fiume; }
    this.t0 = performance.now();
    this.sosta = i.fase === "sosta" ? 1 : 0; this.verso = i.fase === "ritorno" ? 1 : -1;
    const passato = i.fase === "andata" ? i.quota < i.passaggio.quotaFiume - 1e-9 : i.quota > i.passaggio.quotaFiume + 1e-9;
    if (nuova || (passato && !this.passatoPrima)) { this.s = this.metri(i.quota, passato); this.punto(0, 0, this.pos); } // di là si riparte con la fila già in ordine
    this.passatoPrima = passato && !i.traversata;
  }
  avanza(_m: number, dt: number) {
    const i = this.info; if (!this.attiva || !i) return;
    const x = this.corse(), L = this.via.lunghezza;
    if (x !== null) { // sul fiume si guarda la chiatta
      const P = this.passo_(), m = mezzoChiatta(P.da, P.a, avantiChiatta(x), P.lunga); this.pos.x = m.x; this.pos.z = m.z; this.pos.dir = m.dir; this.s = P.sDa; return;
    }
    const q = (t: number) => this.metri(Math.min(1, Math.max(0, i.quota + i.velQuota * t)), this.passatoPrima), t = Math.min(1, (performance.now() - this.t0) / 1000);
    this.s += q(t) - q(Math.max(0, t - dt)); this.s += (q(t) - this.s) * (1 - Math.exp(-dt * 5)); // i messaggi arrivano a scatti: si rientra piano
    this.s = Math.min(L, Math.max(0, this.s));
    this.punto(0, 0, this.pos);
  }
  /** quota del tempo normale che serve perché cammini a `volte` il passo d'asino */
  ritmoTempo(volte: number): number | null {
    const i = this.info; if (!i) return null;
    if (i.traversata?.aspetta) return 1; // fermi sulla riva fino all'alba: il tempo corre
    if (i.traversata) return Math.min(1, 1 / ((volte >= 40 ? 6 : 15) * i.traversata.velNormale)); // sul fiume una corsa si vede in 15 s (6 s a 40×)
    return Math.min(1, (volte * PASSO_MS) / (i.velNormale * this.via.lunghezza));
  }
  /** cerca la strada quando la carovana parte da un passaggio nuovo (Viaggiatori) */
  prepara: ((c: CarovanaVista, i: CarovanaInfo) => { via: Percorso; fiume: { s1: number; s2: number; p: Passaggio } | null } | null) | null = null;
}

const idBarca = (b: { id: number | null }, j: number) => (b.id !== null ? 100_000 + b.id : 9000 + j);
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
  constructor(scene: THREE.Scene, terrain: TerrainRenderer, private T: Territorio, private base: string, private chiatte: Chiatte, private oltreM: number, quota: (x: number, z: number) => number, private scena: (c: [number, number]) => [number, number], private nuovaVia: (p: Percorso) => void) {
    this.gente = new AbitantiRenderer(scene, quota);
    this.bestie = new AnimaliRenderer(terrain, ["asino"]); scene.add(this.bestie.group); this.bestie.suolo = quota;
    const fila = (n: number, passo: number, da: number) => Array.from({ length: n }, (_, i) => ({ dietro: da + i * passo, lato: ((i * 37) % 7) / 7 * 0.8 - 0.4 }));
    const mercanti = [[-2.5, 0.3, 0], [3.6, 1.1, 0], [8.4, -1.1, 0], [13.2, 1.1, 1], [18, -1.1, 0], [23.4, 0.4, 2], [25, -0.8, 0]].map(([dietro, lato, tipo]) => ({ dietro, lato, tipo, mestiere: 0 }));
    const soldati = Array.from({ length: 48 }, (_, i) => ({ dietro: Math.floor(i / 3) * 2 + (i % 5) * 0.12, lato: (i % 3 - 1) * 1.05, tipo: 0, mestiere: 4 }));
    this.popola(T);
    this.carovana = new CarovanaVista("veio", { nome: "Veio", da: "Da Veio", a: "a Veio" }, "Mercanti di Veio", T.strade[0], mercanti, fila(5, 4.8, 1));
    // il metallo pesa: più asini, e tre uomini armati di scorta in testa e in coda
    const miniere = T.dati.strade.find((s) => s.nome.startsWith("Via delle miniere"));
    const portatori = Array.from({ length: 12 }, (_, i) => ({ dietro: i * 3.3 - 2, lato: i % 2 ? 1.1 : -1.1, tipo: i % 5 === 4 ? 1 : 0, mestiere: i < 2 || i === 11 ? 4 : 0 }));
    this.metalli = miniere ? new CarovanaVista("metalli", { nome: "la Tolfa", da: "Dalla Tolfa", a: "alla Tolfa" }, "Carovana dei metalli", new Percorso("Via dei metalli", [...T.dati.strade[0].p, ...miniere.p]), portatori, fila(8, 4.6, 2)) : null;
    this.carovana.prepara = (c, i) => this.strada(c, i, []); if (this.metalli) this.metalli.prepara = (c, i) => this.strada(c, i, miniere!.p);
    this.comitive = [
      this.carovana, ...(this.metalli ? [this.metalli] : []),
      new Comitiva("schiera", "Schiera di Veio", T.strade[2], soldati, fila(3, 4, 37), 0.1),
    ];
  }
  /** strada della carovana: quella di Veio con la sua chiatta, o quella che passa dal ponte o dalla chiatta del villaggio */
  private strada(c: CarovanaVista, i: CarovanaInfo, resto: number[]): ReturnType<NonNullable<CarovanaVista["prepara"]>> {
    const T = this.T, vecchia = T.strade[0], F = passaggiStrade(T, this.oltreM).find((f) => f.via === 0), P = i.passaggio; if (!F) return null;
    if (P.tipo === "veio" || !P.via) return { via: new Percorso(c.via.nome, [...vecchia.p, ...resto]), fiume: { s1: F.s0, s2: F.s1, p: F } };
    const q = P.via.qua.map(this.scena), l = P.via.la.map(this.scena), fuori = l[l.length - 1];
    let k = 0; while (k < vecchia.n && vecchia.s[k] < F.s1 + 500) k++; // si rientra sulla via di Veio poco dopo il vecchio guado
    const mezzo = T.stradaLibera({ x: fuori[0], z: fuori[1] }, { x: vecchia.p[k * 2], z: vecchia.p[k * 2 + 1] }, this.oltreM, (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 1500);
    if (!mezzo) { console.warn("carovane: niente strada dalla riva ovest, si resta sulla via vecchia"); return { via: new Percorso(c.via.nome, [...vecchia.p, ...resto]), fiume: { s1: F.s0, s2: F.s1, p: F } }; }
    const su = smussa(q.flat()), giu = smussa([...l.flat(), ...mezzo]), a = new Percorso("", su).lunghezza, b = a + Math.hypot(giu[0] - su[su.length - 2], giu[1] - su[su.length - 1]);
    const via = new Percorso(c.via.nome, [...su, ...giu, ...vecchia.p.slice(k * 2), ...resto]);
    if (c.quale === "veio" || !this.disegnate.has(P.tipo + P.id)) { this.nuovaVia(new Percorso("Via del ponte", [...su, ...giu, vecchia.p[k * 2], vecchia.p[k * 2 + 1]])); this.disegnate.add(P.tipo + P.id); }
    const p = P.tipo === "chiatta" ? this.chiatte.vicina({ x: (su[su.length - 2] + giu[0]) / 2, z: (su[su.length - 1] + giu[1]) / 2 }) : null;
    return { via, fiume: p && { s1: a, s2: b, p } };
  }
  private disegnate = new Set<string>();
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
  aggiorna(dt: number, camera: THREE.PerspectiveCamera, ritmo: number, passanti: { x: number; z: number }[] = []) {
    for (const c of this.comitive) c.avanza(PASSO_MS * ritmo * dt, dt * Math.min(1, ritmo));
    const occupate = new Map<string, number>();
    for (const c of [this.carovana, this.metalli]) { const x = c?.attiva ? c.corse() : null; if (c && x !== null && !c.info!.traversata!.aspetta && !occupate.has(c.fiume!.p.chiave)) { const u = avantiChiatta(x); occupate.set(c.fiume!.p.chiave, c.verso < 0 ? 1 - u : u); } }
    this.chiatte.aggiorna(ritmo > 0 ? dt : 0, camera, occupate, passanti);
    const barca = this.chiatte.gente();
    const vicine = this.comitive.filter((c) => c.attiva && Math.hypot(c.pos.x - camera.position.x, c.pos.z - camera.position.z) < VICINO);
    const paese = this.villici.filter((v) => Math.hypot(v.cx - camera.position.x, v.cz - camera.position.z) < 1300);
    const qualcuno = vicine.length + paese.length + barca.length > 0;
    if (qualcuno) this.carica();
    this.t += dt; this.ora += dt * Math.min(1, ritmo);
    if (this.t >= OGNI && this.caricati && (qualcuno || !this.vuoto)) { this.t = 0; this.vuoto = !qualcuno; this.manda(vicine, paese, barca, ritmo); }
    this.aggancia(vicine, barca); this.gente.aggiorna(dt, camera);
    this.bestie.ritmo = Math.min(1.8, Math.max(0.01, ritmo)); this.bestie.aggiorna(camera, dt);
  }
  /** carovane e traghettatori si dispongono a ogni fotogramma: i messaggi, 5 al secondo, lascerebbero tutti indietro rispetto alla chiatta */
  private aggancia(cs: Comitiva[], barca: ReturnType<Chiatte["gente"]>) {
    const g: NonNullable<AbitantiRenderer["precisi"]> = new Map(), b: [number, number][] = [], o = { x: 0, z: 0, dir: 0 };
    for (const c of cs) {
      c.gente.forEach((m, i) => { c.membro(m, i, false, o); g.set(this.idDi(c, i), { x: o.x, z: o.z, dir: o.dir }); });
      c.asini.forEach((a, j) => { c.membro(a, j, true, o); b.push(this.griglia(o.x, o.z)); });
    }
    barca.forEach((p, j) => g.set(idBarca(p, j), { x: p.x, z: p.z, dir: p.dir, vel: p.vel }));
    this.gente.precisi = g; this.bestie.precisi = b;
  }
  private idDi(c: Comitiva, i: number) { return this.comitive.indexOf(c) * 1000 + i + 1; }
  private manda(cs: Comitiva[], paese: Viaggiatori["villici"], barca: ReturnType<Chiatte["gente"]>, ritmo: number) {
    const n = cs.reduce((a, c) => a + c.gente.length, paese.length + barca.length), o = { x: 0, z: 0, dir: 0 };
    const m = { t: "abitanti" as const, n, id: new Uint32Array(n), xz: new Float32Array(n * 2), stato: new Uint8Array(n), tipo: new Uint8Array(n), dir: new Float32Array(n), mestiere: new Uint8Array(n), lavoro: new Uint8Array(n) };
    const asini: { specie: string; posto: number; stato: number; x: number; y: number; dir: number }[] = [];
    let k = 0;
    cs.forEach((c, ic) => {
      const cammina = c.sosta <= 0 && ritmo > 0;
      c.gente.forEach((g, i) => {
        const va = c.membro(g, i, false, o) && cammina;
        m.id[k] = this.idDi(c, i); m.xz[k * 2] = o.x; m.xz[k * 2 + 1] = o.z; m.dir[k] = o.dir; m.stato[k] = va ? 1 : 0; m.tipo[k] = g.tipo; m.mestiere[k] = g.mestiere; k++;
      });
      for (const [j, a] of c.asini.entries()) { const va = c.membro(a, j, true, o) && cammina; const [x, y] = this.griglia(o.x, o.z); asini.push({ specie: "asino", posto: -1 - ic, stato: va ? LAVORO.bastoCarico : LAVORO.riposo, x, y, dir: o.dir }); }
    });
    for (const v of paese) {
      const giro = 2 * (v.l / 1.1 + 14), u = (this.ora + v.t) % giro, meta = giro / 2, q = u % meta, a = Math.min(1, Math.max(0, (q - 14) / (meta - 14))), torna = u >= meta, f = torna ? 1 - a : a;
      m.id[k] = 5000 + this.villici.indexOf(v); m.xz[k * 2] = v.ax + (v.bx - v.ax) * f; m.xz[k * 2 + 1] = v.az + (v.bz - v.az) * f;
      m.dir[k] = Math.atan2(v.bx - v.ax, v.bz - v.az) + (torna ? Math.PI : 0); m.stato[k] = q > 14 && ritmo > 0 ? 1 : 0; m.tipo[k] = v.tipo; k++;
    }
    barca.forEach((b, j) => { m.id[k] = idBarca(b, j); m.xz[k * 2] = b.x; m.xz[k * 2 + 1] = b.z; m.dir[k] = b.dir; m.stato[k] = b.gesto !== null ? 2 : 0; m.lavoro[k] = b.gesto ?? 0; m.tipo[k] = b.passeggero && j % 3 === 2 ? 1 : 0; k++; });
    this.gente.imposta(m); this.bestie.impostaLavoroLista(asini);
  }
  /** la carovana sotto il dito (persone o asini, entro 34 px) */
  toccaCarovana(sx: number, sy: number, camera: THREE.Camera, quota: (x: number, z: number) => number): CarovanaVista | null {
    return [this.carovana, this.metalli].find((c) => c && this.toccata(c, sx, sy, camera, quota)) ?? null;
  }
  private toccata(c: CarovanaVista, sx: number, sy: number, camera: THREE.Camera, quota: (x: number, z: number) => number): boolean {
    if (!c.attiva || Math.hypot(c.pos.x - camera.position.x, c.pos.z - camera.position.z) > VICINO) return false;
    const o = { x: 0, z: 0, dir: 0 }, v = new THREE.Vector3();
    return [...c.gente.map((m, i) => [m, i, false] as const), ...c.asini.map((m, i) => [m, i, true] as const)].some(([m, i, asino]) => {
      c.membro(m, i, asino, o); v.set(o.x, quota(o.x, o.z) + 0.9, o.z).project(camera);
      return v.z < 1 && Math.hypot((v.x * 0.5 + 0.5) * innerWidth - sx, (0.5 - v.y * 0.5) * innerHeight - sy) < 34;
    });
  }
  private griglia(x: number, z: number): [number, number] { return [(x + 1500) / 2, (1500 - z) / 2]; }
}
