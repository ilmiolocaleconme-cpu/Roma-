// Disegno dei ponti di legno (BB-04): pali, traverse, travi, tavole, parapetti, rampe e appoggi di pietra.
// Legge lo stato mandato dal nucleo (PonteInfo) e lo mostra pezzo per pezzo; non decide mai se il ponte regge.
import * as THREE from "three";
import type { PonteInfo } from "../core/ponti";
import type { ZatteraInfo } from "../sim/cantiere_ponte";
import { barcaGeo, PIANI } from "./barche_geo";
import { telefono } from "./scena";
import { stoneTexture, woodTexture } from "./works";

const KG_TRONCO = 420, TRONCHI_MAX = 70, KG_TRAVE = 260; // un tronco disegnato sul piazzale
const ZATTERA = { lunga: 6.5, larga: 4.4 };
/** zattera d'opera: castello con la fune e il maglio che sale e cade */
interface Zattera { gruppo: THREE.Group; maglio: THREE.Mesh; castello: THREE.Group; info: ZatteraInfo; nata: boolean }
const TAVOLA = 0.32; // m: larghezza di una tavola del piano
type Mesh = "tondo" | "tavola" | "pietra";

export class PontiRenderer {
  readonly group = new THREE.Group();
  private veri: Record<Mesh, THREE.InstancedMesh>;
  private prova: Record<Mesh, THREE.InstancedMesh>;
  private segni: THREE.Mesh[];
  private lista: PonteInfo[] = [];
  private q = new THREE.Quaternion(); private m4 = new THREE.Matrix4(); private su = new THREE.Vector3(0, 1, 0);
  private colore = new THREE.Color();

  private zattere = new Map<number, Zattera>(); private matLegno: THREE.Material;
  /** chiamata quando cambiano i posti da tenere liberi da canne e alberi */ onSgombro: (() => void) | null = null; private firmaSgombro = "";

  /** acqua = quota dell'acqua (m), o del terreno all'asciutto */
  constructor(private toScene: (gx: number, gy: number) => [number, number], private terra: (x: number, z: number) => number, private acqua: (x: number, z: number) => number = terra) {
    const legno = woodTexture(), pietra = stoneTexture();
    this.matLegno = telefono ? new THREE.MeshLambertMaterial({ map: legno, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ map: legno, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }); (this.matLegno as THREE.MeshLambertMaterial).color.setRGB(1.75, 1.75, 1.7);
    const mk = (geo: THREE.BufferGeometry, color: number, n: number, map: THREE.Texture | null, finto: boolean) => {
      const o = finto ? { color, transparent: true, opacity: 0.8 } : { color, map };
      const m = new THREE.InstancedMesh(geo, telefono || finto ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.9, metalness: 0 }), n);
      if (!finto && map === legno) (m.material as THREE.MeshLambertMaterial).color.setRGB(1.75, 1.75, 1.7); // la trama del legno è scura
      m.count = 0; m.frustumCulled = false; m.castShadow = !finto && !telefono; m.receiveShadow = !finto; if (finto) m.renderOrder = 4; // sopra l'acqua, che è trasparente
      this.group.add(m); return m;
    };
    const tondo = new THREE.CylinderGeometry(0.5, 0.5, 1, telefono ? 6 : 8), cubo = new THREE.BoxGeometry(1, 1, 1);
    this.veri = { tondo: mk(tondo, 0xffffff, 6000, legno, false), tavola: mk(cubo, 0xffffff, 8000, legno, false), pietra: mk(cubo, 0xb5aea2, 400, pietra, false) };
    this.prova = { tondo: mk(tondo, 0xffffff, 1500, null, true), tavola: mk(cubo, 0xffffff, 2000, null, true), pietra: mk(cubo, 0xffffff, 60, null, true) };
    this.segni = [0, 1].map(() => { const s = new THREE.Mesh(new THREE.SphereGeometry(1.1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffd34d, depthTest: false, transparent: true, opacity: 0.9, fog: false, toneMapped: false })); s.visible = false; s.renderOrder = 6; this.group.add(s); return s; });
  }

  imposta(lista: PonteInfo[]) {
    this.lista = lista; this.disegna(this.veri, lista, null);
    const f = lista.map((p) => `${p.a},${p.b},${p.cant ? p.cant.piazza : ""}`).join(";"); if (f !== this.firmaSgombro) { this.firmaSgombro = f; this.onSgombro?.(); }
  }
  /** asse, piazzale e zattera: niente canne né alberi */
  sgombro(x: number, z: number): boolean {
    for (const p of this.lista) {
      const A = this.asse(p), t = (x - A.a[0]) * A.ux + (z - A.a[1]) * A.uz, l = (z - A.a[1]) * A.ux - (x - A.a[0]) * A.uz;
      if (t > -p.rampeCm[0] / 100 - 2 && t < A.L + p.rampeCm[1] / 100 + 2 && Math.abs(l) < p.larghezzaCm / 200 + (p.cant ? 3 : 1.2)) return true;
      if (p.cant) { const [cx, cz] = this.toScene(...p.cant.piazza), lz = ((cz - A.a[1]) * A.ux - (cx - A.a[0]) * A.uz > 0 ? -1 : 1) * l; if (Math.hypot(x - cx, z - cz) < 8.5) return true; if (lz > 0 && lz < p.larghezzaCm / 200 + 8 && t > -9 && t < 12) return true; }
    }
    return false;
  }
  private asse(p: PonteInfo) { const a = this.toScene(...p.a), b = this.toScene(...p.b), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { a, b, L, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L }; }
  /** fin dove si cammina sul piano di un ponte in cantiere (m dalla prima riva); null = non c'è ancora piano */
  private punta(p: PonteInfo, L: number): number | null {
    let t = 0, su: number | null = null; const k = L / (p.lunghezzaCm / 100);
    p.parti.forEach((q, j) => { if (q.tipo !== "piano") return; const c = (p.campateCm[q.k] / 100) * k; if (p.fatto[j] > 0) su = t + c * p.fatto[j]; t += c; });
    return p.smontato ? null : su;
  }
  /** zattere d'opera, dal worker circa 5 volte al secondo */
  opera(lista: ZatteraInfo[]) {
    for (const i of lista) {
      let z = this.zattere.get(i.ponte);
      if (!z) {
        const gruppo = new THREE.Group(), castello = new THREE.Group(), M = (g: THREE.BufferGeometry, x: number, y: number, zz: number) => { const m = new THREE.Mesh(g, this.matLegno); m.position.set(x, y, zz); m.castShadow = !telefono; m.receiveShadow = true; return m; };
        gruppo.add(M(barcaGeo("zattera", ZATTERA), 0, 0, 0)); const pal = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number) => { const u = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0), l = u.length(), m = M(new THREE.CylinderGeometry(r, r, l, 6), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.quaternion.setFromUnitVectors(this.su, u.divideScalar(l)); castello.add(m); };
        // il castello sporge verso la fila di pali (-X del gruppo = indietro lungo l'asse)
        const P = PIANI.zattera ?? 0.3; for (const s of [-0.55, 0.55]) { pal(-1.9, P, s, -2.3, P + 5.2, s * 0.4, 0.09); pal(0.4, P, s * 1.4, -2.2, P + 5, s * 0.4, 0.07); } pal(-2.3, P + 5.2, -0.5, -2.3, P + 5.2, 0.5, 0.09); pal(-0.6, P + 1.9, -0.75, -0.6, P + 1.9, 0.75, 0.05);
        const maglio = M(new THREE.CylinderGeometry(0.24, 0.24, 0.8, 8), -2.3, P + 3, 0); castello.add(maglio); gruppo.add(castello); this.group.add(gruppo); this.zattere.set(i.ponte, z = { gruppo, maglio, castello, info: i, nata: true });
      }
      z.info = i;
    }
    const vive = new Set(lista.map((i) => i.ponte)); for (const [id, z] of [...this.zattere]) if (!vive.has(id)) { this.group.remove(z.gruppo); z.gruppo.traverse((o: THREE.Object3D) => { if (o instanceof THREE.Mesh && o.parent !== z.gruppo) o.geometry.dispose(); }); this.zattere.delete(id); }
  }
  /** ogni fotogramma: la zattera scivola, il maglio batte */
  aggiorna(dt: number, tempo: number) {
    for (const z of this.zattere.values()) {
      const g = z.gruppo.position, a = z.nata || Math.hypot(z.info.x - g.x, z.info.z - g.z) > 25 ? 1 : 1 - Math.exp(-dt * 5); z.nata = false;
      g.x += (z.info.x - g.x) * a; g.z += (z.info.z - g.z) * a; g.y = this.pelo(g.x, g.z) - 0.06 + Math.sin(tempo * 1.3) * 0.025; z.gruppo.rotation.y = z.info.dir;
      const q = z.info.q; z.gruppo.scale.set(1, 1, Math.max(0.15, Math.min(1, q * 1.4))); z.castello.visible = q > 0.7;
      const c = (tempo * 0.45) % 1; z.maglio.position.y = (PIANI.zattera ?? 0.3) + 3 + (z.info.batte ? (c < 0.8 ? (c / 0.8) * 1.6 : 1.6 * (1 - ((c - 0.8) / 0.2) ** 2)) : 0);
    }
  }
  private pelo(x: number, z: number) { return Math.max(this.terra(x, z) + 0.12, this.acqua(x, z)); }
  /** ponte proposto, trasparente: verde se si può costruire, rosso se no; null = niente */
  anteprima(p: PonteInfo | null, ok = true) { this.disegna(this.prova, p ? [p] : [], ok ? 0x7fd06a : 0xe06a4a); }
  /** punti toccati dal giocatore (celle) */
  punti(l: [number, number][]) {
    this.segni.forEach((s, k) => { s.visible = !!l[k]; if (l[k]) { const [x, z] = this.toScene(...l[k]); s.position.set(x, this.terra(x, z) + 1.2, z); } });
  }

  /** quota del piano (m) per chi cammina sul ponte o sulla rampa; -Infinity altrove */
  quota(x: number, z: number): number {
    for (const p of this.lista) {
      const { a, L, ux, uz } = this.asse(p);
      const t = (x - a[0]) * ux + (z - a[1]) * uz, l = Math.abs((z - a[1]) * ux - (x - a[0]) * uz);
      if (!p.aperto) { // in cantiere: si sta sulla zattera, sulla passerella e sul piano già posato
        const Z = this.zattere.get(p.id); if (Z && Z.info.q >= 1) { const g = Z.gruppo.position, tz = (x - g.x) * ux + (z - g.z) * uz, lz = (z - g.z) * ux - (x - g.x) * uz; if (Math.abs(tz) < ZATTERA.larga / 2 && Math.abs(lz) < ZATTERA.lunga / 2) return g.y + (PIANI.zattera ?? 0.3); }
        const punta = this.punta(p, L); if (punta === null || t > punta + 0.1 || t < -p.rampeCm[0] / 100 || l > p.larghezzaCm / 200 + 0.3) continue;
        return p.pianoCm / 100 + Math.min(0, t) / 8;
      }
      if (l > p.larghezzaCm / 200 + 0.3 || t < -p.rampeCm[0] / 100 || t > L + p.rampeCm[1] / 100) continue;
      return p.pianoCm / 100 - (t < 0 ? -t : t > L ? t - L : 0) / 8;
    }
    return -Infinity;
  }

  private disegna(M: Record<Mesh, THREE.InstancedMesh>, lista: PonteInfo[], tinta: number | null) {
    const n: Record<Mesh, number> = { tondo: 0, tavola: 0, pietra: 0 };
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), d = new THREE.Vector3(), sc = new THREE.Vector3(), base = new THREE.Matrix4();
    const metti = (k: Mesh, c: number) => {
      const m = M[k]; if (n[k] >= m.instanceMatrix.count) return;
      m.setMatrixAt(n[k], this.m4); m.setColorAt(n[k]++, this.colore.setHex(tinta ?? c));
    };
    /** tronco fra due punti */
    const tronco = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, dia: number, c = 0xffffff) => {
      p0.set(ax, ay, az); p1.set(bx, by, bz); d.subVectors(p1, p0); const l = d.length(); if (l < 0.02) return;
      this.q.setFromUnitVectors(this.su, d.divideScalar(l)); this.m4.compose(p0.add(p1).multiplyScalar(0.5), this.q, sc.set(dia, l, dia)); metti("tondo", c);
    };
    for (const P of lista) {
      const a = this.toScene(...P.a), b = this.toScene(...P.b), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
      const larg = P.larghezzaCm / 100, y = P.pianoCm / 100, dt = P.travi.diametroCm / 100, dT = 0.3, sp = 0.1;
      const X = (t: number, l: number) => a[0] + ux * t - uz * l, Z = (t: number, l: number) => a[1] + uz * t + ux * l;
      const vario = (i: number) => 0.86 + (((i * 7919) % 97) / 97) * 0.28;
      const toni = (i: number) => { const v = Math.min(255, Math.round(228 * vario(i))); return (v << 16) | (Math.round(v * 0.98) << 8) | Math.round(v * 0.95); };
      /** tavola di traverso al ponte a distanza t, inclinata sulle rampe */
      const tavola = (t: number, yy: number, pend: number, i: number) => {
        base.makeBasis(d.set(ux * Math.cos(pend), Math.sin(pend), uz * Math.cos(pend)).clone(), new THREE.Vector3(-ux * Math.sin(pend), Math.cos(pend), -uz * Math.sin(pend)), new THREE.Vector3(-uz, 0, ux));
        this.q.setFromRotationMatrix(base); this.m4.compose(p0.set(X(t, 0), yy - sp / 2, Z(t, 0)), this.q, sc.set(TAVOLA * 0.93, sp, larg)); metti("tavola", toni(i));
      };
      const blocco = (t: number, l: number, yy: number, i: number) => {
        this.q.setFromAxisAngle(this.su, Math.atan2(-uz, ux) + (((i * 31) % 10) - 5) * 0.03); const s = vario(i);
        this.m4.compose(p0.set(X(t, l), yy, Z(t, l)), this.q, sc.set(0.9 * s, 0.7, 0.8 * s)); metti("pietra", 0xffffff);
      };
      // distanze delle file di pali dalla prima riva
      const fila: number[] = []; { let s = 0; for (const c of P.campateCm) fila.push((s += (c / 100) * (L / (P.lunghezzaCm / 100)))); }
      const inizio = (k: number) => (k ? fila[k - 1] : 0), passoTrave = larg / P.travi.numero;
      const fini = P.parti.some((q) => q.tipo === "traverse"), punta = tinta === null && !P.aperto ? this.punta(P, L) : null;
      const traversa = (k: number, f: number, j: number) => {
        const F = P.file[k], t = fila[k], testa = y - sp - dt - dT, y0 = y - (F.altezzaCm / 100) * 0.62, D = F.diametroCm / 100, l1 = (larg - D) / 2, g = Math.min(1, f * 2);
        tronco(X(t, -larg / 2 - 0.25), testa + dT / 2, Z(t, -larg / 2 - 0.25), X(t, -larg / 2 - 0.25 + (larg + 0.5) * g), testa + dT / 2, Z(t, -larg / 2 - 0.25 + (larg + 0.5) * g), dT, toni(j));
        if (f > 0.5) tronco(X(t + 0.2, -l1), y0, Z(t + 0.2, -l1), X(t + 0.2, l1), testa, Z(t + 0.2, l1), 0.14); // croce di controvento
        if (f >= 0.99) tronco(X(t - 0.2, l1), y0, Z(t - 0.2, l1), X(t - 0.2, -l1), testa, Z(t - 0.2, -l1), 0.14);
      };
      /** travi oblique dagli appoggi a un terzo della campata */
      const puntoni = (k: number, f: number, j: number) => {
        if (!P.puntoni) return; const t0 = inizio(k), t1 = fila[k], terzo = (t1 - t0) / 3, sotto = y - sp - dt, giu = sotto - P.puntoni.scesaCm / 100, dq = P.puntoni.diametroCm / 100, N = P.travi.numero;
        for (let i = 0; i < Math.ceil(f * N * 2); i++) { const l = ((i % N) + 0.5) * passoTrave - larg / 2, da = i < N ? t0 + 0.15 : t1 - 0.15, a = i < N ? t0 + terzo : t1 - terzo; tronco(X(da, l), giu, Z(da, l), X(a, l), sotto, Z(a, l), dq, toni(i + j * 3)); }
        if (f >= 0.99) for (const [t, s] of [[t0 + terzo, 0], [t1 - terzo, 0], [t0 + 0.15, P.puntoni.scesaCm / 100], [t1 - 0.15, P.puntoni.scesaCm / 100]]) { const h = sotto - s - 0.1; tronco(X(t, -larg / 2), h, Z(t, -larg / 2), X(t, larg / 2), h, Z(t, larg / 2), 0.2, toni(j)); }
      };
      const parapetti = (f: number) => {
        const pali = Math.max(2, Math.round(L / 2)), fatti = Math.ceil(f * pali);
        for (const lato of [-1, 1]) {
          const l = lato * (larg / 2 - 0.08);
          for (let i = 0; i < fatti; i++) {
            const t = ((i + 0.5) / pali) * L; tronco(X(t, l), y - 0.1, Z(t, l), X(t, l), y + 1.05, Z(t, l), 0.11);
            if (i) { const u = ((i - 0.5) / pali) * L; for (const h of [0.55, 1]) tronco(X(u, l), y + h, Z(u, l), X(t, l), y + h, Z(t, l), 0.08); }
          }
        }
      };
      const rampe = (f: number) => P.rampeCm.forEach((cm, capo) => {
        const lung = cm / 100, v = capo ? 1 : -1, tot = Math.ceil((lung / TAVOLA) * (fini ? Math.max(0, Math.min(1, f * 2 - capo)) : f)), pend = Math.atan(1 / 8);
        for (let i = 0; i < tot; i++) { const s = (i + 0.5) * TAVOLA; tavola((capo ? L : 0) + v * s, y - s / 8, -v * pend, i); }
        if (tot) for (const l of [-larg / 3, larg / 3]) { const t0 = capo ? L : 0, s = tot * TAVOLA; tronco(X(t0, l), y - 0.22, Z(t0, l), X(t0 + v * s, l), y - 0.22 - s / 8, Z(t0 + v * s, l), 0.2); }
      });
      if (tinta === null && P.cant) this.piazzale(P, { tronco, metti, toni, X, Z, larg, L });
      if (punta !== null && !(P.fatto[P.parti.findIndex((q) => q.tipo === "rampe")] > 0)) { // passerella provvisoria per salire, prima delle rampe
        const lung = P.rampeCm[0] / 100; for (let i = 0; i < lung / 0.24; i++) { const t = i * 0.24; tronco(X(-t, -0.75), y - t / 8 - 0.05, Z(-t, -0.75), X(-t, 0.75), y - t / 8 - 0.05, Z(-t, 0.75), 0.17, toni(i)); }
        for (const l of [-0.45, 0.45]) { tronco(X(0, l), y - 0.14, Z(0, l), X(-lung, l), y - 0.14 - lung / 8, Z(-lung, l), 0.17); for (let t = 2; t < lung; t += 3) tronco(X(-t, l), this.terra(X(-t, l), Z(-t, l)) - 0.2, Z(-t, l), X(-t, l), y - 0.2 - t / 8, Z(-t, l), 0.12); }
      }
      P.parti.forEach((q, j) => {
        const f = P.fatto[j]; if (f <= 0) return;
        switch (q.tipo) {
          case "rive": {
            const tot = Math.ceil(f * 16);
            for (let i = 0; i < tot; i++) { const capo = i >= 8 ? L : 0, l = ((i % 4) / 3 - 0.5) * larg, piano = (i % 8) >> 2; blocco(capo + (capo ? 0.5 : -0.5), l, Math.max(this.terra(X(capo, l), Z(capo, l)) + 0.2, y - 0.75 - piano * 0.6), i); }
            break;
          }
          case "pali": {
            const F = P.file[q.k], t = fila[q.k], giu = y - (F.altezzaCm + F.infissoCm) / 100, testa = y - sp - dt - dT, quanti = f * F.pali, D = F.diametroCm / 100;
            const lat = (i: number) => (i / (F.pali - 1) - 0.5) * (larg - D);
            for (let i = 0; i < Math.ceil(quanti); i++) { // il palo in corso scende un po' alla volta
              const alza = Math.max(0, 1 - (quanti - i)) * (F.infissoCm / 100); tronco(X(t, lat(i)), giu + alza, Z(t, lat(i)), X(t, lat(i)), testa + alza, Z(t, lat(i)), D, toni(i + j * 7));
            }
            if (f >= 1 && !fini) traversa(q.k, 1, j);
            break;
          }
          case "traverse": traversa(q.k, f, j); break;
          case "puntoni": puntoni(q.k, f, j); break;
          case "travi": {
            const t0 = inizio(q.k), t1 = fila[q.k], yy = y - sp - dt / 2;
            for (let i = 0; i < Math.ceil(f * P.travi.numero); i++) { const l = (i + 0.5) * passoTrave - larg / 2; tronco(X(t0 - 0.2, l), yy, Z(t0 - 0.2, l), X(t1 + 0.2, l), yy, Z(t1 + 0.2, l), dt, toni(i + j * 5));
            }
            if (P.puntoni && !fini) puntoni(q.k, f, j);
            break;
          }
          case "piano": {
            const t0 = inizio(q.k), t1 = fila[q.k], tot = Math.round((t1 - t0) / TAVOLA), passo = (t1 - t0) / tot;
            if (P.smontato) { // tavole accatastate accanto alla rampa del villaggio, una catasta per campata
              const t = -1.5 - q.k * (larg + 0.6), l0 = larg / 2 + 1.6;
              for (let i = 0; i < Math.min(tot, 24); i++) { const l = l0 + (i % 4) * TAVOLA, yy = this.terra(X(t, l0), Z(t, l0)) + 0.06 + Math.floor(i / 4) * sp * 1.1; base.makeBasis(new THREE.Vector3(-uz, 0, ux), this.su, new THREE.Vector3(-ux, 0, -uz)); this.q.setFromRotationMatrix(base); this.m4.compose(p0.set(X(t, l), yy, Z(t, l)), this.q, sc.set(TAVOLA * 0.93, sp, larg)); metti("tavola", toni(i + j * 13)); }
              break;
            }
            for (let i = 0; i < Math.ceil(f * tot); i++) tavola(t0 + (i + 0.5) * passo, y, 0, i + j * 13);
            break;
          }
          case "rifiniture": parapetti(f); rampe(f); break;
          case "parapetti": parapetti(f); break;
          case "rampe": rampe(f); break;
        }
      });
    }
    for (const k of Object.keys(n) as Mesh[]) { const m = M[k]; m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  /** Piazzale del cantiere: picchetti e corda, catasta di tronchi, travi squadrate, pietre, cavalletti col tronco in lavorazione. Quanto ce n'è lo dice il nucleo. */
  private piazzale(P: PonteInfo, D: { tronco: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, dia: number, c?: number) => void; metti: (k: Mesh, c: number) => void; toni: (i: number) => number; X: (t: number, l: number) => number; Z: (t: number, l: number) => number; larg: number; L: number }) {
    const C = P.cant!, [cx, cz] = this.toScene(...C.piazza), { ux, uz } = this.asse(P), f = P.fatto[P.parti.findIndex((q) => q.tipo === "tracciato")] ?? 1;
    const x = (t: number, l: number) => cx + ux * t - uz * l, z = (t: number, l: number) => cz + uz * t + ux * l, y = (t: number, l: number) => this.terra(x(t, l), z(t, l)), T = D.tronco;
    // picchetti e corda del piazzale, poi l'asse del ponte sulla riva
    const R = [[-6.5, -5.5], [6.5, -5.5], [6.5, 5.5], [-6.5, 5.5]], n = Math.ceil(f * 8);
    R.forEach(([t, l], i) => { if (i < n) { T(x(t, l), y(t, l) - 0.2, z(t, l), x(t, l), y(t, l) + 0.9, z(t, l), 0.08); const [u, v] = R[(i + 1) % 4]; if (i + 1 < n && i !== 3) T(x(t, l), y(t, l) + 0.7, z(t, l), x(u, v), y(u, v) + 0.7, z(u, v), 0.025, 0xd8c9a0); } });
    if ((P.fatto[P.parti.findIndex((q) => q.tipo === "rampe")] ?? 0) <= 0) for (const l of [-D.larg / 2 - 0.3, D.larg / 2 + 0.3]) for (let i = 0; i < Math.max(0, n - 4); i++) { const t = -i * 2.5, X = D.X(t, l), Z = D.Z(t, l), h = this.terra(X, Z); T(X, h - 0.2, Z, X, h + 0.9, Z, 0.08); if (i) { const X0 = D.X(t + 2.5, l), Z0 = D.Z(t + 2.5, l); T(X, h + 0.7, Z, X0, this.terra(X0, Z0) + 0.7, Z0, 0.025, 0xd8c9a0); } }
    // catasta di tronchi: file a scalare
    let tot = Math.min(TRONCHI_MAX, Math.ceil(C.pila.legnoDuro / KG_TRONCO)), k = 0; const d = 0.34;
    for (let r = 0; tot > 0 && r < 8; r++) for (let i = 0; i < 13 - r && tot > 0; i++, tot--, k++) { const l = -5 + (i + r / 2) * d, h = Math.max(y(-3, l), y(-1, l), y(-5, l)) + d / 2 + r * d * 0.87; T(x(-5.6 + (k % 3) * 0.12, l), h, z(-5.6 + (k % 3) * 0.12, l), x(-0.6 + (k % 4) * 0.1, l), h, z(-0.6 + (k % 4) * 0.1, l), d * 0.94, D.toni(k * 3)); }
    const base = new THREE.Matrix4(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    base.makeBasis(new THREE.Vector3(ux, 0, uz), this.su, new THREE.Vector3(-uz, 0, ux)); this.q.setFromRotationMatrix(base);
    // travi squadrate: quelle arrivate dalla bottega
    for (let i = 0, N = Math.min(24, Math.ceil(C.pila.travi / KG_TRAVE)); i < N; i++) { const l = 1 + (i % 6) * 0.3; this.m4.compose(p.set(x(-3, l), y(-3, l) + 0.14 + Math.floor(i / 6) * 0.27, z(-3, l)), this.q, sc.set(4.8, 0.24, 0.26)); D.metti("tavola", D.toni(i * 5)); }
    // pietre delle spalle
    if (C.pila.pietra > 0) for (let i = 0, N = Math.min(24, Math.ceil(C.pila.pietra / 250)); i < N; i++) { const t = 5.4 - (i % 4) * 0.8, l = 4.6 - Math.floor((i % 12) / 4) * 0.8; this.m4.compose(p.set(x(t, l), y(t, l) + 0.25 + Math.floor(i / 12) * 0.5, z(t, l)), this.q, sc.set(0.7, 0.5, 0.65)); D.metti("pietra", 0xffffff); }
    // cavalletti: si squadra quando c'è legno
    if (f >= 1) for (const l of [-3.2, -0.6, 2]) {
      for (const t of [0.8, 3.4]) { const h = y(t, l); T(x(t, l - 0.35), h - 0.05, z(t, l - 0.35), x(t, l + 0.12), h + 0.75, z(t, l + 0.12), 0.09); T(x(t, l + 0.35), h - 0.05, z(t, l + 0.35), x(t, l - 0.12), h + 0.75, z(t, l - 0.12), 0.09); }
      if (C.pila.legnoDuro > 0) T(x(0.2, l), y(0.8, l) + 0.86, z(0.2, l), x(4, l), y(3.4, l) + 0.86, z(4, l), 0.28, 0xf0dcae);
    }
  }
}
