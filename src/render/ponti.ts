// Disegno dei ponti di legno (BB-04): pali, traverse, travi, tavole, parapetti, rampe e appoggi di pietra.
// Legge lo stato mandato dal nucleo (PonteInfo) e lo mostra pezzo per pezzo; non decide mai se il ponte regge.
import * as THREE from "three";
import { illumina } from "./fuochi_shader";
import { partiPonte, type PonteInfo } from "../core/ponti";
import { telefono } from "./scena";
import { stoneTexture, woodTexture } from "./works";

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

  constructor(private toScene: (gx: number, gy: number) => [number, number], private terra: (x: number, z: number) => number) {
    const legno = woodTexture(), pietra = stoneTexture();
    const mk = (geo: THREE.BufferGeometry, color: number, n: number, map: THREE.Texture | null, finto: boolean) => {
      const o = finto ? { color, transparent: true, opacity: 0.8 } : { color, map };
      const m = new THREE.InstancedMesh(geo, telefono || finto ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.9, metalness: 0 }), n);
      if (!finto && map === legno) (m.material as THREE.MeshLambertMaterial).color.setRGB(1.75, 1.75, 1.7); // la trama del legno è scura
      if (!finto) illumina(m.material as THREE.Material);
      m.count = 0; m.frustumCulled = false; m.castShadow = !finto && !telefono; m.receiveShadow = !finto; if (finto) m.renderOrder = 4; // sopra l'acqua, che è trasparente
      this.group.add(m); return m;
    };
    const tondo = new THREE.CylinderGeometry(0.5, 0.5, 1, telefono ? 6 : 8), cubo = new THREE.BoxGeometry(1, 1, 1);
    this.veri = { tondo: mk(tondo, 0xffffff, 6000, legno, false), tavola: mk(cubo, 0xffffff, 8000, legno, false), pietra: mk(cubo, 0xb5aea2, 400, pietra, false) };
    this.prova = { tondo: mk(tondo, 0xffffff, 1500, null, true), tavola: mk(cubo, 0xffffff, 2000, null, true), pietra: mk(cubo, 0xffffff, 60, null, true) };
    this.segni = [0, 1].map(() => { const s = new THREE.Mesh(new THREE.SphereGeometry(1.1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffd34d, depthTest: false, transparent: true, opacity: 0.9, fog: false, toneMapped: false })); s.visible = false; s.renderOrder = 6; this.group.add(s); return s; });
  }

  imposta(lista: PonteInfo[]) { this.lista = lista; this.disegna(this.veri, lista, null); }
  /** ponte proposto, trasparente: verde se si può costruire, rosso se no; null = niente */
  anteprima(p: PonteInfo | null, ok = true) { this.disegna(this.prova, p ? [p] : [], ok ? 0x7fd06a : 0xe06a4a); }
  /** punti toccati dal giocatore (celle) */
  punti(l: [number, number][]) {
    this.segni.forEach((s, k) => { s.visible = !!l[k]; if (l[k]) { const [x, z] = this.toScene(...l[k]); s.position.set(x, this.terra(x, z) + 1.2, z); } });
  }

  /** quota del piano (m) per chi cammina sul ponte o sulla rampa; -Infinity altrove */
  quota(x: number, z: number): number {
    for (const p of this.lista) {
      if (!p.aperto) continue;
      const a = this.toScene(...p.a), b = this.toScene(...p.b), L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
      const t = (x - a[0]) * ux + (z - a[1]) * uz, l = Math.abs((z - a[1]) * ux - (x - a[0]) * uz);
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
      partiPonte(P.campateCm.length).forEach((q, j) => {
        const f = P.fatto[j]; if (f <= 0) return;
        switch (q.tipo) {
          case "rive": {
            const tot = Math.ceil(f * 16);
            for (let i = 0; i < tot; i++) { const capo = i % 2 ? L : 0, l = (((i >> 1) % 4) / 3 - 0.5) * larg, piano = i >> 3; blocco(capo + (capo ? 0.5 : -0.5), l, Math.max(this.terra(X(capo, l), Z(capo, l)) + 0.2, y - 0.75 - piano * 0.6), i); }
            break;
          }
          case "pali": {
            const F = P.file[q.k], t = fila[q.k], giu = y - (F.altezzaCm + F.infissoCm) / 100, testa = y - sp - dt - dT, quanti = f * F.pali, D = F.diametroCm / 100;
            const lat = (i: number) => (i / (F.pali - 1) - 0.5) * (larg - D);
            for (let i = 0; i < Math.ceil(quanti); i++) { // il palo in corso scende un po' alla volta
              const alza = Math.max(0, 1 - (quanti - i)) * (F.infissoCm / 100); tronco(X(t, lat(i)), giu + alza, Z(t, lat(i)), X(t, lat(i)), testa + alza, Z(t, lat(i)), D, toni(i + j * 7));
            }
            if (f >= 1) {
              tronco(X(t, -larg / 2 - 0.25), testa + dT / 2, Z(t, -larg / 2 - 0.25), X(t, larg / 2 + 0.25), testa + dT / 2, Z(t, larg / 2 + 0.25), dT, toni(j));
              const y0 = y - F.altezzaCm / 100 * 0.62, l0 = lat(0), l1 = lat(F.pali - 1); // croce di controvento
              tronco(X(t + 0.2, l0), y0, Z(t + 0.2, l0), X(t + 0.2, l1), testa, Z(t + 0.2, l1), 0.14); tronco(X(t - 0.2, l1), y0, Z(t - 0.2, l1), X(t - 0.2, l0), testa, Z(t - 0.2, l0), 0.14);
            }
            break;
          }
          case "travi": {
            const t0 = inizio(q.k), t1 = fila[q.k], yy = y - sp - dt / 2;
            for (let i = 0; i < Math.ceil(f * P.travi.numero); i++) { const l = (i + 0.5) * passoTrave - larg / 2; tronco(X(t0 - 0.2, l), yy, Z(t0 - 0.2, l), X(t1 + 0.2, l), yy, Z(t1 + 0.2, l), dt, toni(i + j * 5));
              if (P.puntoni) { // travi oblique dagli appoggi a un terzo della campata
                const terzo = (t1 - t0) / 3, giu = y - sp - dt - P.puntoni.scesaCm / 100, su = yy - dt / 2, dq = P.puntoni.diametroCm / 100;
                tronco(X(t0 + 0.15, l), giu, Z(t0 + 0.15, l), X(t0 + terzo, l), su, Z(t0 + terzo, l), dq, toni(i + j * 3)); tronco(X(t1 - 0.15, l), giu, Z(t1 - 0.15, l), X(t1 - terzo, l), su, Z(t1 - terzo, l), dq, toni(i + j * 9));
              } }
            if (P.puntoni && f >= 1) for (const [t, giu] of [[t0 + (t1 - t0) / 3, 0], [t1 - (t1 - t0) / 3, 0], [t0 + 0.15, P.puntoni.scesaCm / 100], [t1 - 0.15, P.puntoni.scesaCm / 100]]) { const h = y - sp - dt - giu - 0.1; tronco(X(t, -larg / 2), h, Z(t, -larg / 2), X(t, larg / 2), h, Z(t, larg / 2), 0.2, toni(j)); }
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
          case "rifiniture": {
            const pali = Math.max(2, Math.round(L / 2)), fatti = Math.ceil(f * pali);
            for (const lato of [-1, 1]) {
              const l = lato * (larg / 2 - 0.08);
              for (let i = 0; i < fatti; i++) {
                const t = ((i + 0.5) / pali) * L; tronco(X(t, l), y - 0.1, Z(t, l), X(t, l), y + 1.05, Z(t, l), 0.11);
                if (i) { const u = ((i - 0.5) / pali) * L; for (const h of [0.55, 1]) tronco(X(u, l), y + h, Z(u, l), X(t, l), y + h, Z(t, l), 0.08); }
              }
            }
            P.rampeCm.forEach((cm, capo) => {
              const lung = cm / 100, v = capo ? 1 : -1, tot = Math.ceil((lung / TAVOLA) * f), pend = Math.atan(1 / 8);
              for (let i = 0; i < tot; i++) { const s = (i + 0.5) * TAVOLA; tavola((capo ? L : 0) + v * s, y - s / 8, -v * pend, i); }
              if (tot) for (const l of [-larg / 3, larg / 3]) { const t0 = capo ? L : 0, s = tot * TAVOLA; tronco(X(t0, l), y - 0.22, Z(t0, l), X(t0 + v * s, l), y - 0.22 - s / 8, Z(t0 + v * s, l), 0.2); }
            });
          }
        }
      });
    }
    for (const k of Object.keys(n) as Mesh[]) { const m = M[k]; m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
}
