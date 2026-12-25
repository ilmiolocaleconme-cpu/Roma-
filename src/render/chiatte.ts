// Chiatte: scafo di tavole che corre lungo una corda tesa fra le due sponde, coi traghettatori che la tirano.
// Ci sono quelle fisse dove una strada incontra un fiume largo (Tevere al vecchio guado, Aniene) e quelle del villaggio.
// Solo disegno: chi passa e quando lo dice il nucleo (carovane) o la posizione di chi porta le merci.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ChiattaInfo } from "../core/chiatte";
import type { Territorio } from "../core/territorio";
import { CHIATTA_M, mezzoChiatta, passaggiStrade, rivaAcqua, type Passaggio, type Punto } from "../core/traversata";
import { telefono } from "./scena";
import { woodTexture } from "./works";

const VICINO = 2500, PIANO = 0.55, CORDA = 1.25; // m: piano della chiatta e corda sopra l'acqua
const PASSO_MS = 0.6, SOSTA_S = 14;               // quando non c'è nessuna carovana va e viene piano
export interface Barcaiolo { x: number; z: number; dir: number; cammina: boolean; passeggero: boolean }
interface Vista extends Passaggio { nave: THREE.Mesh; riva: THREE.Group; u: number; t: number; va: boolean; gente: number; mossa: boolean; occupata: number }

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); return g; };
const palo = (r: number, h: number, x: number, y: number, z: number, sdraiato = false) => { const g = new THREE.CylinderGeometry(r, r * 1.08, h, 7); if (sdraiato) g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };

function scafo(): THREE.BufferGeometry {
  const { lunga: L, larga: W } = CHIATTA_M, p: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) p.push(palo(0.28, L - 0.4, (i / 5 - 0.5) * (W - 0.6), 0.12, 0, true));         // tronchi che galleggiano
  for (let i = 0; i < 22; i++) p.push(box(W, 0.09, L / 22 - 0.03, 0, PIANO - 0.05, ((i + 0.5) / 22 - 0.5) * L)); // tavole
  for (const s of [-1, 1]) { for (const z of [-0.42, 0, 0.42]) p.push(palo(0.06, 1, s * (W / 2 - 0.1), PIANO + 0.45, z * L)); p.push(palo(0.045, L * 0.86, s * (W / 2 - 0.1), PIANO + 0.9, 0, true)); }
  for (const z of [-1, 1]) p.push(box(W * 0.8, 0.07, 1.6, 0, PIANO - 0.12, z * (L / 2 + 0.6)));               // pedane per salire
  const g = mergeGeometries(p.map((q) => q.toNonIndexed()))!; p.forEach((q) => q.dispose()); return g;
}

export class Chiatte {
  readonly group = new THREE.Group();
  private fisse: Vista[] = []; private mie: Vista[] = [];
  private geo = scafo(); private legno: THREE.MeshLambertMaterial; private corda = new THREE.MeshLambertMaterial({ color: 0xb79c6c });
  private delta = 0;
  constructor(private terra: (x: number, z: number) => number) {
    this.legno = new THREE.MeshLambertMaterial({ map: woodTexture() }); this.legno.color.setRGB(0.78, 0.86, 0.95);
  }
  private crea(p: Passaggio): Vista {
    const nave = new THREE.Mesh(this.geo, this.legno); nave.castShadow = !telefono; nave.receiveShadow = true;
    const v: Vista = { ...p, nave, riva: new THREE.Group(), u: 1, t: 0, va: false, gente: 0, mossa: false, occupata: -1 };
    // due pali piantati sulle sponde e la corda tesa fra loro, con un po' di pancia
    const m = mezzoChiatta(p.a, p.b, 0), ux = Math.sin(m.dir), uz = Math.cos(m.dir), lx = uz, lz = -ux, W = CHIATTA_M.larga / 2 - 0.25, y0 = p.y + CORDA;
    const capo = (q: Punto, s: number): THREE.Vector3 => { const x = q.x + lx * W + ux * s, z = q.z + lz * W + uz * s, g = Math.max(this.terra(x, z), p.y), t = new THREE.Mesh(palo(0.16, 3, 0, 0, 0), this.legno); t.position.set(x, g + 0.7, z); v.riva.add(t); return new THREE.Vector3(x, g + 1.7, z); };
    const A = capo(p.a, -3), B = capo(p.b, 3), punti = [A]; for (let i = 1; i < 12; i++) { const k = i / 12; punti.push(new THREE.Vector3(A.x + (B.x - A.x) * k, y0 + 0.25 * (2 * k - 1) ** 2, A.z + (B.z - A.z) * k)); } punti.push(B);
    v.riva.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(punti), 40, 0.035, 5), this.corda));
    for (const [q, s] of [[p.a, -1], [p.b, 1]] as const) for (let i = 0; i < 5; i++) { // approdo di tronchi
      const t = new THREE.Mesh(palo(0.14, 4.4, 0, 0, 0, true), this.legno), x = q.x + ux * s * i * 0.55, z = q.z + uz * s * i * 0.55; t.rotation.y = m.dir + Math.PI / 2; t.position.set(x, Math.max(this.terra(x, z), p.y + 0.15) + 0.05, z); v.riva.add(t);
    }
    this.group.add(nave, v.riva); this.posa(v); return v;
  }
  private via(v: Vista) { this.group.remove(v.nave, v.riva); v.riva.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); }
  private posa(v: Vista) { const m = mezzoChiatta(v.a, v.b, v.u); v.nave.position.set(m.x, v.y + (v.chiave[0] === "f" ? this.delta : 0), m.z); v.nave.rotation.y = m.dir; }

  /** dove le strade incontrano un fiume più largo di `oltreM` */
  strade(T: Territorio, oltreM: number) {
    for (const p of passaggiStrade(T, oltreM)) this.fisse.push({ ...this.crea(p), va: true });
  }
  /** chiatte del villaggio (celle già in metri di scena) */
  imposta(lista: ChiattaInfo[], scena: (x: number, y: number) => [number, number], livelloM: number, diLa: number) {
    const chiavi = new Set<string>();
    for (const c of lista) {
      const r = rivaAcqua(scena(...c.a), scena(...c.b), this.terra, livelloM), scafoFatto = c.fatto[1] ?? 1, chiave = `v${c.id}`; chiavi.add(chiave);
      let v = this.mie.find((q) => q.chiave === chiave);
      if (!v || Math.abs(v.y - livelloM) > 0.02) { const u = v?.u ?? 0; if (v) { this.via(v); this.mie = this.mie.filter((q) => q !== v); } v = this.crea({ chiave, ...r, y: livelloM }); v.u = u; this.mie.push(v); this.posa(v); }
      v.nave.visible = scafoFatto > 0.05; v.nave.scale.y = Math.max(0.15, scafoFatto); v.riva.visible = (c.fatto[0] ?? 1) > 0.5;
      v.va = c.finita && !c.ferma; v.gente = v.va ? Math.min(3, diLa) : 0; if (!c.finita) v.u = 0;
    }
    for (const v of this.mie) if (!chiavi.has(v.chiave)) this.via(v);
    this.mie = this.mie.filter((v) => chiavi.has(v.chiave));
  }
  /** il Tevere fuori dalla mappa sale e scende (m) */
  livello(d: number) { if (Math.abs(d - this.delta) > 0.01) { this.delta = d; for (const v of this.fisse) this.posa(v); } }
  /** la chiatta più vicina a un punto (per le carovane) */
  vicina(p: Punto): Passaggio | null { let k: Vista | null = null, d0 = 200; for (const v of [...this.fisse, ...this.mie]) { const d = Math.hypot((v.a.x + v.b.x) / 2 - p.x, (v.a.z + v.b.z) / 2 - p.z); if (d < d0) { d0 = d; k = v; } } return k; }

  /** occupate = chiatte prese da una carovana, con quanto sono avanti (0 = riva a); passanti = chi porta merci in questo momento */
  aggiorna(dt: number, camera: THREE.Camera, occupate: Map<string, number>, passanti: Punto[]) {
    for (const v of [...this.fisse, ...this.mie]) {
      const cx = (v.a.x + v.b.x) / 2, cz = (v.a.z + v.b.z) / 2, vede = Math.hypot(cx - camera.position.x, cz - camera.position.z, camera.position.y) < VICINO;
      v.riva.position.y = 0; if (!vede) { v.nave.position.y = -999; v.riva.position.y = -999; continue; }
      const prima = v.u, L = Math.hypot(v.b.x - v.a.x, v.b.z - v.a.z), lx = (v.b.x - v.a.x) / L, lz = (v.b.z - v.a.z) / L;
      const q = occupate.get(v.chiave), p = v.chiave[0] === "v" ? passanti.find((k) => { const s = (k.x - v.a.x) * lx + (k.z - v.a.z) * lz; return s > 0 && s < L && Math.abs((k.z - v.a.z) * lx - (k.x - v.a.x) * lz) < 4; }) : undefined;
      if (q !== undefined) { v.u = q; v.occupata = 1; }
      else if (p) { const m = CHIATTA_M.lunga / 2; v.u = Math.min(1, Math.max(0, ((p.x - v.a.x) * lx + (p.z - v.a.z) * lz - m) / Math.max(1, L - 2 * m))); v.occupata = 1; }
      else if (v.va) {
        if (v.occupata > 0) { v.occupata = -1; v.t = v.u * (L / PASSO_MS); } // riprende da dov'è
        const T = L / PASSO_MS, giro = 2 * (T + SOSTA_S); v.t = (v.t + dt) % giro;
        v.u = v.t < T ? v.t / T : v.t < T + SOSTA_S ? 1 : v.t < 2 * T + SOSTA_S ? 1 - (v.t - T - SOSTA_S) / T : 0;
      }
      v.mossa = Math.abs(v.u - prima) > 1e-5; this.posa(v);
    }
  }
  /** traghettatori, due per chiatta, e chi passa per andare al lavoro: camminano sul piano tirando la corda */
  gente(): Barcaiolo[] {
    const o: Barcaiolo[] = [];
    for (const v of [...this.fisse, ...this.mie]) {
      if (v.nave.position.y < -500 || !v.nave.visible || v.nave.scale.y < 0.99 || (v.chiave[0] === "v" && !v.va)) continue;
      const m = mezzoChiatta(v.a, v.b, v.u), s = Math.sin(m.dir), c = Math.cos(m.dir), W = CHIATTA_M.larga / 2 - 0.55;
      const metti = (av: number, lato: number, dir: number, cammina: boolean, passeggero: boolean) => o.push({ x: m.x + s * av + c * lato, z: m.z + c * av - s * lato, dir, cammina, passeggero });
      // tirano dalla prua verso la poppa: restano quasi fermi rispetto alla corda
      const giro = (v.u * 40) % 1;
      for (const k of [0, 1]) metti((((giro + k * 0.5) % 1) - 0.5) * -5, W, m.dir + Math.PI, v.mossa, false);
      if (v.occupata < 1) for (let k = 0; k < v.gente; k++) metti(k * 1.4 - 1.4, -0.7 - (k % 2) * 0.8, m.dir, false, true);
    }
    return o;
  }
  /** quota del piano (m) se il punto è su una chiatta o sulla sua pedana */
  quota(x: number, z: number): number {
    for (const v of [...this.fisse, ...this.mie]) {
      const p = v.nave.position; if (p.y < -500 || Math.abs(x - p.x) > 8 || Math.abs(z - p.z) > 8) continue;
      const s = Math.sin(v.nave.rotation.y), c = Math.cos(v.nave.rotation.y), av = (x - p.x) * s + (z - p.z) * c, l = (x - p.x) * c - (z - p.z) * s;
      if (Math.abs(av) < CHIATTA_M.lunga / 2 + 0.8 && Math.abs(l) < CHIATTA_M.larga / 2 + 0.2) return p.y + PIANO;
    }
    return -Infinity;
  }
}
