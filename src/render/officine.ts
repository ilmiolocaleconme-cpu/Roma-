// Produzioni visibili: cave, botteghe e deposito disegnati un passo alla volta, e le merci in viaggio.
// Solo disegno. Quanto è pieno ogni passo, cosa c'è nel piazzale, chi parte, con cosa e dov'è lo dice il nucleo
// (src/core/filiera.ts, trasporti.ts → src/sim/officine.ts): qui non si produce e non si sposta niente.
// Telefono: un pezzo per materiale per edificio, rifatto solo quando un passo cambia di uno scatto (uno per fotogramma);
// oltre VICINO il pezzo unico coi colori nei vertici, oltre LONTANO niente. Fuoco e fumo: una sola chiamata per tutti.
import * as THREE from "three";
import type { OfficinaInfo, TrasportoInfo } from "../sim/officine";
import { PASSI } from "../sim/officine";
import type { AbitantiRenderer } from "./abitanti";
import { AnimaliRenderer, LAVORO } from "./animali";
import type { EdificioDisegno } from "./edifici";
import { cantiereModello, officinaModello, TIPI_NUOVI, trasportoModello } from "./officine_geo";
import type { PoderiRenderer } from "./poderi";
import { fondi, type Modello } from "./poderi_geo";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";
import { impronta, type EdificiDati, type Rotazione } from "../core/edifici";
import datiEdifici from "../../data/edifici/eta_regia.json";

const DATI = datiEdifici as unknown as EdificiDati;
const VICINO = telefono ? 55 : 95, LONTANO = telefono ? 330 : 500, DETT = telefono ? 0.5 : 1;
/** scatti con cui cresce un passo: di più = più fluido, ma il pezzo si rifà più spesso */
const SCATTI = telefono ? 10 : 16;
const NUOVI = new Set(TIPI_NUOVI);

type Sito = { ed: number; tipo: string; info: OfficinaInfo | null; cant: number | null; x: number; y: number; z: number; rot: number; ew: number; ed_: number; chiave: string; fatta: string; gruppo: THREE.Group };
type Carro = { gruppo: THREE.Group; chiave: string };

export class OfficineRenderer {
  readonly group = new THREE.Group();
  onCambio: (() => void) | null = null;
  private siti = new Map<number, Sito>();
  private lista: EdificioDisegno[] = [];
  private info = new Map<number, OfficinaInfo>();
  private celle = new Set<number>();
  private chiaveCelle = "";
  private viaggi_: TrasportoInfo[] = [];
  private carichi = new Map<number, Carro>();
  private bestie: AnimaliRenderer;
  private caricate = false;
  private modelli = new Map<string, THREE.Group>();
  private finiti = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 }[]>();
  private fumo: THREE.Points;
  private tFumo = { value: 0 }; private luceFumo = { value: 1 }; private altoFumo = { value: 450 };
  private chiaveFumo = "";
  private v = new THREE.Vector3();

  constructor(private terrain: TerrainRenderer, private poderi: PoderiRenderer, private gente: AbitantiRenderer, private base: string) {
    this.group.name = "officine";
    this.bestie = new AnimaliRenderer(terrain, ["asino", "bue"]); this.group.add(this.bestie.group);
    this.fumo = new THREE.Points(new THREE.BufferGeometry(), this.materialeFumo()); this.fumo.frustumCulled = false; this.fumo.renderOrder = 3; this.fumo.visible = false; this.group.add(this.fumo);
  }

  /** gli edifici nuovi li disegna tutti qui; quelli vecchi hanno già il loro modello */
  prende(e: EdificioDisegno): boolean { return NUOVI.has(e.tipo); }
  occupata(ix: number, iy: number): boolean { return this.celle.has(iy * 65536 + ix); }

  edifici(lista: EdificioDisegno[]) { this.lista = lista.filter((e) => NUOVI.has(e.tipo) || (!e.cant && PASSI[e.tipo])); this.allinea(); }
  imposta(lista: OfficinaInfo[]) { this.info = new Map(lista.map((o) => [o.ed, o])); this.allinea(); }

  private allinea() {
    const T = this.terrain, vivi = new Set<number>(), celle: number[] = [];
    for (const e of this.lista) {
      const d = DATI.edifici[e.tipo], info = this.info.get(e.id) ?? null; if (!d || (!info && !e.cant)) continue;
      vivi.add(e.id);
      const im = impronta(d, e.x, e.y, (e.rot & 3) as Rotazione), [x, z] = T.toScene(im.x0 + (im.w - 1) / 2, im.y0 + (im.h - 1) / 2);
      let s = this.siti.get(e.id);
      if (!s) { this.siti.set(e.id, s = { ed: e.id, tipo: e.tipo, info, cant: null, x, y: T.heightAt(x, z), z, rot: (-(e.rot & 3) * Math.PI) / 2, ew: d.impronta[0] * 2, ed_: d.impronta[1] * 2, chiave: "", fatta: "", gruppo: new THREE.Group() }); this.group.add(s.gruppo); }
      s.info = info; s.cant = e.cant ? (e.cant.fase + e.cant.quota) / Math.max(1, e.cant.nFasi) : null; s.y = T.heightAt(x, z);
      const quote = [T.cell(im.x0, im.y0).h, T.cell(im.x0 + im.w - 1, im.y0 + im.h - 1).h, T.cell(im.x0 + (im.w >> 1), im.y0 + (im.h >> 1)).h];
      s.chiave = s.cant !== null ? `c${Math.round(s.cant * 8)}:${quote}` : `${info!.scavo ?? 0}:${quote}:${info!.passi.map((p) => `${p.q <= 0.004 ? 0 : 1 + Math.round(p.q * SCATTI)}${p.attivo ? "a" : ""}`)}`;
      // sotto il piazzale non cresce l'erba: quello degli edifici vecchi sta davanti
      const [w, h, dz] = NUOVI.has(e.tipo) ? [s.ew, s.ed_, 0] : [s.ew + 2, 4, s.ed_ / 2 + 1.8], c = Math.cos(s.rot), n = Math.sin(s.rot);
      for (let a = -w / 2; a <= w / 2; a += 1) for (let b = -h / 2; b <= h / 2; b += 1) { const lz = b + dz, [ix, iy] = T.toGrid(x + a * c + lz * n, z - a * n + lz * c); celle.push(iy * 65536 + ix); }
    }
    for (const [id, s] of [...this.siti]) if (!vivi.has(id)) { this.svuota(s.gruppo); this.group.remove(s.gruppo); this.siti.delete(id); }
    const k = [...vivi].join();
    if (k !== this.chiaveCelle) { this.chiaveCelle = k; this.celle = new Set(celle); this.onCambio?.(); }
    this.rifaiFumo();
  }
  private svuota(g: THREE.Group) { for (const m of [...g.children]) { (m as THREE.Mesh).geometry.dispose(); g.remove(m); } }
  private modello(s: Sito, dett: number): Modello {
    const T = this.terrain, c = Math.cos(s.rot), n = Math.sin(s.rot), terra = (x: number, z: number) => T.heightAt(s.x + x * c + z * n, s.z - x * n + z * c) - s.y;
    if (s.cant !== null) return cantiereModello(s.ew, s.ed_, s.cant, dett, terra);
    return officinaModello(s.tipo, s.ed, dett, s.info!.passi.map((p, i) => ({ q: p.q, attivo: p.attivo, pos: PASSI[s.tipo][i].pos })), s.info!.scavo ?? 0, terra);
  }
  private rifai(s: Sito, vicino: boolean) {
    this.svuota(s.gruppo); const M = this.modello(s, vicino ? DETT : 0.42);
    const pezzi: [string, Modello[string]][] = vicino ? Object.entries(M) : [["tinta", fondi(M)]];
    for (const [nome, p] of pezzi) { if (!p.i.length) continue; const m = new THREE.Mesh(this.poderi.geometria(p), this.poderi.materiale(nome)); m.castShadow = vicino; m.receiveShadow = true; s.gruppo.add(m); }
    s.gruppo.position.set(s.x, s.y, s.z); s.gruppo.rotation.y = s.rot; s.gruppo.updateMatrixWorld(true);
  }

  /** modello intero per l'anteprima di posa */
  modelloFinito(tipo: string) {
    if (!NUOVI.has(tipo)) return null;
    let v = this.finiti.get(tipo);
    if (!v) { v = Object.entries(officinaModello(tipo, 1, 0.5, PASSI[tipo].map((p) => ({ q: 0.6, attivo: false, pos: p.pos })), 0, () => 0)).map(([n, p]) => ({ geometry: this.poderi.geometria(p), material: this.poderi.materiale(n), local: new THREE.Matrix4() })); this.finiti.set(tipo, v); }
    return v;
  }

  // ---------- merci in viaggio ----------
  viaggi(lista: TrasportoInfo[]) {
    this.viaggi_ = lista;
    if (lista.some((v) => v.mezzo !== "persona") && !this.caricate) { this.caricate = true; this.bestie.carica(this.base + "animali/animali.json").catch((e) => console.warn("bestie da carico:", e)); }
    const m = this.terrain.cellMeters;
    this.bestie.impostaLavoroLista(lista.filter((v) => v.mezzo !== "persona").map((v) => {
      const tira = v.mezzo === "carro" || v.mezzo === "bue", av = tira ? 2.6 / m : 0; // il bue sta davanti, attaccato al timone
      return { specie: tira ? "bue" : "asino", posto: v.posto, stato: v.bestia && tira ? (v.fermo ? LAVORO.riposo : LAVORO.va) : tira ? LAVORO.traina : v.fermo ? (v.carico ? LAVORO.bastoFermoCarico : LAVORO.bastoFermoVuoto) : v.carico ? LAVORO.bastoCarico : LAVORO.bastoVuoto, x: v.x + v.dx * av, y: v.y + v.dy * av, dir: Math.atan2(v.dx, -v.dy) };
    }));
    const vivi = new Set<number>();
    for (const v of lista) {
      if (v.mezzo === "asino") continue; // il basto carico è già nel modello dell'asino
      const merce = v.carico ? v.merce : "", chiave = `${v.mezzo}:${merce}`; if (v.mezzo === "persona" && !merce) continue;
      vivi.add(v.posto);
      let c = this.carichi.get(v.posto);
      if (c && c.chiave !== chiave) { this.group.remove(c.gruppo); this.carichi.delete(v.posto); c = undefined; }
      if (!c) { const g = this.modelloCarico(v.mezzo, merce).clone(); this.group.add(g); this.carichi.set(v.posto, c = { gruppo: g, chiave }); const [x, z] = this.terrain.toScene(v.x, v.y); g.position.set(x, this.terrain.heightAt(x, z), z); }
    }
    for (const [id, c] of [...this.carichi]) if (!vivi.has(id)) { this.group.remove(c.gruppo); this.carichi.delete(id); }
  }
  private modelloCarico(mezzo: "persona" | "carro" | "bue", merce: string): THREE.Group {
    const k = `${mezzo}:${merce}`; let g = this.modelli.get(k);
    if (!g) { g = new THREE.Group(); for (const [n, p] of Object.entries(trasportoModello(mezzo, merce, DETT))) { const m = new THREE.Mesh(this.poderi.geometria(p), this.poderi.materiale(n)); m.castShadow = true; m.receiveShadow = true; g.add(m); } this.modelli.set(k, g); }
    return g;
  }

  /** dove sono adesso i trasporti (per inquadrarli): mezzo, x, z, verso */
  dove(): [string, number, number, number][] { return this.viaggi_.filter((v) => v.kg > 0 || !v.carico).map((v) => { const [x, z] = this.terrain.toScene(v.x, v.y); return [v.carico ? v.mezzo : `${v.mezzo} vuoto`, x, z, Math.atan2(v.dx, -v.dy)]; }); }

  update(camera: THREE.Camera, dt: number, tempo: number, luce = 1, altoPx = 900) {
    this.luceFumo.value = luce; this.altoFumo.value = altoPx / 2;
    const cp = camera.position; let scelto: Sito | null = null, dMin = Infinity;
    for (const s of this.siti.values()) {
      const d = Math.hypot(cp.x - s.x, cp.y - s.y, cp.z - s.z);
      s.gruppo.visible = d < LONTANO; if (d >= LONTANO) continue;
      const vicino = d < VICINO * (s.fatta.endsWith("v") ? 1.15 : 1), k = s.chiave + (vicino ? "v" : "l");
      if (k !== s.fatta && d < dMin) { dMin = d; scelto = s; }
    }
    if (scelto) { const s = scelto as Sito, vicino = dMin < VICINO * (s.fatta.endsWith("v") ? 1.15 : 1); s.fatta = s.chiave + (vicino ? "v" : "l"); this.rifai(s, vicino); }
    this.tFumo.value = tempo;
    // carichi: a spalla seguono la figura, il carro va piano verso il punto del nucleo
    for (const t of this.viaggi_) {
      const c = this.carichi.get(t.posto); if (!c) continue;
      if (t.mezzo === "persona") {
        if (!this.gente.posizione(t.persona, this.v)) { c.gruppo.visible = false; continue; }
        const y = this.gente.verso(t.persona); c.gruppo.visible = true;
        c.gruppo.position.set(this.v.x - Math.sin(y) * 0.3, this.v.y + 1.02, this.v.z - Math.cos(y) * 0.3); c.gruppo.rotation.y = y - Math.PI / 2;
      } else {
        const [x, z] = this.terrain.toScene(t.x, t.y), a = 1 - Math.exp(-dt * 6), p = c.gruppo.position; if (Math.hypot(x - p.x, z - p.z) > 12) p.set(x, 0, z);
        p.x += (x - p.x) * a; p.z += (z - p.z) * a; p.y = this.terrain.heightAt(p.x, p.z);
        let g = Math.atan2(t.dy, t.dx) - c.gruppo.rotation.y; g = Math.atan2(Math.sin(g), Math.cos(g)); c.gruppo.rotation.y += g * a;
      }
    }
    this.bestie.aggiorna(camera, dt);
  }

  // ---------- fuoco e fumo ----------
  private rifaiFumo() {
    const punti: { x: number; y: number; z: number; t: number }[] = [];
    for (const s of this.siti.values()) s.info?.passi.forEach((p, i) => {
      const d = PASSI[s.tipo][i]; if (!p.attivo || (!d.fuoco && !d.fumo)) return;
      const c = Math.cos(s.rot), n = Math.sin(s.rot), x = s.x + d.pos[0] * c + d.pos[1] * n, z = s.z - d.pos[0] * n + d.pos[1] * c, y = this.terrain.heightAt(x, z);
      if (d.fuoco) punti.push({ x, y: y + (d.fuoco > 0.6 ? 1.1 : 0.12), z, t: 1 });
      punti.push({ x, y: y + (d.fumo ?? 1.3), z, t: 0 });
    });
    const k = punti.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)},${p.t}`).join("|"); if (k === this.chiaveFumo) return; this.chiaveFumo = k;
    const N = telefono ? 16 : 28, pos: number[] = [], par: number[] = [];
    for (const p of punti) for (let i = 0, n = p.t ? 8 : N; i < n; i++) { pos.push(p.x, p.y, p.z); par.push(p.t, i / n, ((i * 7919) % 97) / 97); }
    this.fumo.geometry.dispose(); const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("par", new THREE.Float32BufferAttribute(par, 3)); this.fumo.geometry = g; this.fumo.visible = punti.length > 0;
  }
  private materialeFumo() {
    return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: this.tFumo, luce: this.luceFumo, alto: this.altoFumo },
      vertexShader: `attribute vec3 par; uniform float t; uniform float alto; varying float vA; varying float vF;
void main() { float f = par.x, q = fract(par.y + t * (f > 0.5 ? 1.1 : 0.07)), a = par.z * 6.283; vec3 p = position; vF = f;
  if (f > 0.5) { p += vec3(cos(a) * 0.16 * (1.0 - q), q * 0.75, sin(a) * 0.16 * (1.0 - q)); vA = 1.0 - q; }
  else { p += vec3(q * q * 8.0 + sin(q * 9.0 + a) * (0.18 + q * 0.5), q * 15.0, q * q * 2.8 + cos(q * 7.0 + a) * (0.18 + q * 0.5)); vA = smoothstep(0.0, 0.08, q) * (1.0 - q) * 0.46; } // colonna alta 15 m: si vede anche dalle altezze di sopra
  vec4 m = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m;
  gl_PointSize = projectionMatrix[1][1] * (f > 0.5 ? 0.34 * (1.0 - 0.5 * q) : 0.5 + q * 4.2) * alto / -m.z; if (f < 0.5) gl_PointSize = max(gl_PointSize, 2.0); }`,
      fragmentShader: `uniform float luce; varying float vA; varying float vF; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float k = smoothstep(1.0, 0.0, r);
  gl_FragColor = vF > 0.5 ? vec4(1.0, 0.45 + 0.4 * vA, 0.12, k * vA) : vec4(mix(vec3(0.02, 0.026, 0.045), vec3(0.72, 0.7, 0.67), luce), k * vA);
  #include <colorspace_fragment>
}` });
  }
}
