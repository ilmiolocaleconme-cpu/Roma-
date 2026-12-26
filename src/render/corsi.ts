// Acqua dei fiumi fuori dalla mappa di gioco: a tratti di circa 900 m, ognuno con due finezze.
// Da lontano un nastro semplice; da vicino una maglia che conosce il fondale, così la riva sfuma e si vede la sabbia sotto,
// e la corrente (territorio.ts), così l'acqua corre nelle strettoie, rallenta negli slarghi e schiuma dove il letto è ripido.
// Dove un fiume entra in un altro, o in mare, il suo nastro svanisce dentro l'acqua che lo riceve: niente tagli di blu.
// Solo aspetto: livelli e velocità li decide il nucleo.
import * as THREE from "three";
import { Percorso, type Fiume, type Territorio } from "../core/territorio";
import { telefono } from "./scena";

const TRATTO = 900, VICINO = telefono ? 650 : 1000, LISTE = telefono ? 9 : 13; // m, m, punti di traverso
const liscio = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
interface Tratto { f: number; s0: number; s1: number; x: number; z: number; r: number; lontano: THREE.Mesh; fine: THREE.Mesh | null; visto: number }

export class Corsi {
  /** un gruppo per fiume, nello stesso ordine di territorio.dati.fiumi: chi alza il livello muove il gruppo */
  readonly group = new THREE.Group();
  private vie: Percorso[]; private tratti: Tratto[] = []; private giro = 0; private lavoro: { t: Tratto; g: Generator<void> } | null = null;
  constructor(private T: Territorio, private mat: THREE.Material) {
    this.vie = T.dati.fiumi.map((f) => new Percorso(f.nome, f.p));
    T.dati.fiumi.forEach((f, k) => {
      const g = new THREE.Group(); g.name = "fiume"; this.group.add(g); const L = this.vie[k].lunghezza, n = Math.max(1, Math.round(L / TRATTO)), o = { x: 0, z: 0, dir: 0 };
      for (let i = 0; i < n; i++) {
        const s0 = (L * i) / n, s1 = (L * (i + 1)) / n; this.vie[k].punto((s0 + s1) / 2, o);
        const m = this.mesh(null); for (const _ of this.maglia(f, k, s0, s1, f.larghezza > 20 ? 45 : 22, 3, false, m)); m.visible = true; g.add(m);
        this.tratti.push({ f: k, s0, s1, x: o.x, z: o.z, r: (s1 - s0) / 2, lontano: m, fine: null, visto: 0 });
      }
    });
  }
  private mesh(g: THREE.BufferGeometry | null) { const m = new THREE.Mesh(g ?? new THREE.BufferGeometry(), this.mat); m.renderOrder = 1; m.receiveShadow = !telefono; m.matrixAutoUpdate = true; return m; }

  update(cam: THREE.Vector3) {
    this.giro++; let meglio: Tratto | null = null, dm = 1e9;
    for (const t of this.tratti) {
      const d = Math.max(0, Math.hypot(t.x - cam.x, t.z - cam.z) - t.r), v = d < VICINO && cam.y < 900;
      if (v) { t.visto = this.giro; if (!t.fine && d < dm) { dm = d; meglio = t; } }
      const usa = v && !!t.fine && t.fine.userData.pronta; t.lontano.visible = !usa; if (t.fine) t.fine.visible = usa;
      if (t.fine && this.giro - t.visto > 900 && this.lavoro?.t !== t) { this.group.children[t.f].remove(t.fine); t.fine.geometry.dispose(); t.fine = null; }
    }
    if (!this.lavoro && meglio) {
      const t = meglio as Tratto, f = this.T.dati.fiumi[t.f], m = this.mesh(null); m.visible = false; t.fine = m; this.group.children[t.f].add(m);
      this.lavoro = { t, g: this.maglia(f, t.f, t.s0, t.s1, f.larghezza > 20 ? (telefono ? 9 : 6) : (telefono ? 5 : 3.5), LISTE, true, m) };
    }
    const fine = performance.now() + (telefono ? 1.5 : 3);
    while (this.lavoro && performance.now() < fine) if (this.lavoro.g.next().done) { this.lavoro.t.fine!.userData.pronta = true; this.lavoro = null; }
  }

  /** s0..s1 = tratto (m dalla sorgente) */
  private *maglia(f: Fiume, k: number, s0: number, s1: number, passo: number, liste: number, fondale: boolean, m: THREE.Mesh): Generator<void> {
    const T = this.T, via = this.vie[k], larga = f.larghezza > 20 && !f.foce, a0 = larga && s0 === 0 ? -30 : s0, a1 = larga && s1 >= via.lunghezza - 1e-6 ? s1 + 30 : s1, n = Math.max(2, Math.ceil((s1 - s0) / passo) + 1), N = n * liste, grande = f.larghezza > 20;
    const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), col = new Float32Array(N * 4), uv = new Float32Array(N * 2), fon = new Float32Array(N), cor = new Float32Array(N * 3), idx: number[] = [];
    const o = { x: 0, z: 0, dir: 0 }, a = { x: 0, z: 0, dir: 0 }, b = { x: 0, z: 0, dir: 0 }, L = via.lunghezza; let i0 = 0, v = 0;
    for (let i = 0; i < n; i++) {
      const s = a0 + ((a1 - a0) * i) / (n - 1), e = L - s; via.punto(s, o); via.punto(s - passo * 2, a); via.punto(s + passo * 2, b);
      while (i0 < via.n - 2 && via.s[i0 + 1] <= s) i0++;
      const t = Math.min(1, Math.max(0, (s - via.s[i0]) / Math.max(1e-6, via.s[i0 + 1] - via.s[i0]))), tra = (A: number[] | undefined, z: number) => (A ? A[i0] + (A[i0 + 1] - A[i0]) * t : z);
      const y = tra(f.y, 0), q = tra(f.q, 1), vel = tra(f.v, 0.8), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, extra = s < 0 ? s : s > L ? s - L : 0;
      o.x += ux * extra; o.z += uz * extra; // un po' oltre i capi: due tratti dello stesso fiume ad angolo non lasciano un cuneo asciutto
      const pend = Math.max(0, (f.y[Math.max(0, i0 - 1)] - f.y[Math.min(f.y.length - 1, i0 + 2)]) / Math.max(1, via.s[Math.min(via.n - 1, i0 + 2)] - via.s[Math.max(0, i0 - 1)]));
      const mezzo = (f.larghezza / 2) * q, r = fondale ? mezzo * 1.22 + (grande ? 16 : 5) : mezzo + (grande ? 12 : 0.5);
      const foce = f.foce ? liscio(f.foce * 0.12, f.foce * 0.5 + 1, e) : 1; // dentro il fiume che riceve si spegne
      for (let c = 0; c < liste; c++, v++) {
        const w = (c / (liste - 1)) * 2 - 1, x = o.x - uz * r * w, z = o.z + ux * r * w;
        let fo = Math.max(0.1, f.profondita * (1 - w * w)), sp = 1;
        if (fondale) fo = y - T.quota(x, z);
        if (e < 2500 && !f.foce) { const m0 = T.riva(x, z); if (m0) sp = liscio(-140, 10, m0.d); }
        const giu = Math.min(1, Math.max(0, fo) / 2.5), rap = liscio(1.2, 2.6, vel);
        pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nor[v * 3 + 1] = 1; uv[v * 2] = x / 24; uv[v * 2 + 1] = z / 24; fon[v] = fondale ? fo : Math.max(0.5, fo);
        // stessi colori dell'acqua di gioco: torbida e chiara dove è bassa, scura nel filone
        col[v * 4] = 0.115 - 0.103 * giu; col[v * 4 + 1] = 0.140 - 0.082 * giu; col[v * 4 + 2] = 0.088 - 0.022 * giu; col[v * 4 + 3] = foce * sp * (fondale ? 1 - liscio(0.84, 1, Math.abs(w)) : 1); // il bordo del nastro non è mai una riga
        const at = Math.max(0.2, 1 - w * w * 0.8); cor[v * 3] = ux * vel * at; cor[v * 3 + 1] = uz * vel * at;
        cor[v * 3 + 2] = (0.02 + pend * 0.9) * rap * (1.15 - w * w * 0.5); // rapide: dove è veloce e ripido l'acqua si rompe
        if (i && c) { const p = v - liste; idx.push(p - 1, p, v - 1, p, v, v - 1); }
      }
      if (fondale) yield;
    }
    const g = new THREE.BufferGeometry();
    for (const [nome, d, d0] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 4], ["uv", uv, 2], ["aFondo", fon, 1], ["aCorr", cor, 3]] as const) g.setAttribute(nome, new THREE.BufferAttribute(d, d0));
    g.setIndex(idx); g.computeBoundingSphere(); m.geometry.dispose(); m.geometry = g;
  }
}
