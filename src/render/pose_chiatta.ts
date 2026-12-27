// I due gesti dei traghettatori (utente 2026-12-25: si deve vedere che tirano la fune e spingono con un bastone lungo).
// I modelli non hanno queste animazioni: si parte dalla posa "fermo" e si portano le mani dove servono, con due ossa per braccio.
// Misure in metri nel riferimento della figura: +x avanti, +y su, +z a destra. Solo disegno.
import * as THREE from "three";
import { illumina } from "./fuochi_shader";
import { brocca } from "./brocca";

/** valore di `lavoro` nei messaggi: fune o bastone, a destra o a sinistra di chi lavora */
export const GESTO_CHIATTA = { funeDx: 4, funeSx: 5, bastoneDx: 6, bastoneSx: 7, /** la sera, su un tronco accanto al fuoco */ seduto: 8, /** tira la fune del maglio, a tempo coi colpi */ battipalo: 9,
  /** acquaioli: riempie la brocca chinato sulla riva, la carica sul basto, la versa nella cisterna */ riempie: 10, carica: 11, versa: 12 } as const;
/** fune del maglio rispetto a chi la tira: davanti a lui, altezza delle mani, quanto la tira giù */
export const FUNE_MAGLIO = { avanti: 0.42, alta: 1.95, corsa: 0.95 } as const;
/** ritmo del battipalo, uguale per la zattera e per chi tira: numero del colpo e quanto è alto il maglio (0..1) */
export function colpoMaglio(sec: number): { n: number; su: number } {
  const c = sec / 2.4, n = Math.floor(c), f = c - n; // si alza tirando, cade, un attimo fermo
  return { n, su: f < 0.12 ? 0 : f < 0.85 ? liscio((f - 0.12) / 0.73) : 1 - ((f - 0.85) / 0.15) ** 2 };
}
/** corda rispetto a chi la tira: di lato e altezza sul piano */
export const FUNE_LATO = 0.3, FUNE_ALTA = 1.0;
const PRESA = 0.62, GIRO_M = PRESA / 0.6; // m di corda per ogni giro delle mani
const BASTONE_M = 4.8;
/** altezza del bacino di chi è seduto su un tronco */
const SEDUTA = 0.46;

const TAU = Math.PI * 2;
const v = () => new THREE.Vector3(), q = () => new THREE.Quaternion();
const S = v(), E = v(), H = v(), T = v(), D = v(), P = v(), K = v(), A = v(), B = v(), Q = q(), QP = q();
const liscio = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

export class PosaChiatta {
  private ossa = new Map<string, THREE.Object3D>();
  private prima = new Map<THREE.Object3D, THREE.Quaternion>();
  private bastone: THREE.Mesh | null = null; private giu: { o: THREE.Object3D; p: THREE.Vector3 } | null = null;
  private fase = Math.random();
  private vaso: THREE.Mesh | null = null; private filo: THREE.Mesh | null = null;
  constructor(private obj: THREE.Object3D) { obj.traverse((o) => { if (o.name) this.ossa.set(o.name, o); }); }
  /** rimette le ossa com'erano: va fatto prima di far avanzare l'animazione, che riscrive solo quello che cambia */
  togli() { if (this.giu) { this.giu.o.position.copy(this.giu.p); this.giu = null; } for (const [o, r] of this.prima) o.quaternion.copy(r); this.prima.clear(); if (this.bastone) this.bastone.visible = false; if (this.vaso) this.vaso.visible = false; if (this.filo) this.filo.visible = false; }
  /** la brocca fra le mani: centro, inclinazione in avanti; acqua = filo che cade fino a terra */
  private conBrocca(x: number, y: number, incl: number, acqua: boolean) {
    if (!this.vaso) { const b = brocca(); this.vaso = new THREE.Mesh(b.geometria, b.materiale); this.vaso.frustumCulled = false; this.obj.add(this.vaso);
      this.filo = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 1, 6), new THREE.MeshLambertMaterial({ color: 0x9cc4d6, transparent: true, opacity: 0.75, emissive: 0x27404c })); this.filo.frustumCulled = false; this.obj.add(this.filo); }
    const c = Math.cos(incl), s = Math.sin(incl); this.vaso.visible = true; this.vaso.rotation.z = -incl; this.vaso.position.set(x - s * 0.18, y - c * 0.18, 0);
    this.filo!.visible = acqua; if (acqua) { const bx = x + s * 0.19, by = y + c * 0.19; this.filo!.position.set(bx + 0.04, by / 2, 0); this.filo!.scale.y = Math.max(0.05, by); }
    this.mano("dx", x, y + 0.02, 0.14); this.mano("sx", x, y + 0.02, -0.14);
  }
  private gira(o: THREE.Object3D, giro: THREE.Quaternion) {
    if (!this.prima.has(o)) this.prima.set(o, o.quaternion.clone());
    o.parent!.getWorldQuaternion(QP); o.quaternion.premultiply(Q.copy(QP).invert().multiply(giro).multiply(QP)); o.updateWorldMatrix(false, true);
  }
  private piega(nome: string, rad: number) { const o = this.ossa.get(nome); if (o) this.gira(o, q().setFromAxisAngle(A.set(0, 0, 1).transformDirection(this.obj.matrixWorld), rad)); }
  /** porta il polso in un punto (riferimento della figura), col gomito in basso e in fuori */
  private mano(lato: "dx" | "sx", x: number, y: number, z: number) {
    const b = this.ossa.get(`braccio_${lato}`), a = this.ossa.get(`avambraccio_${lato}`), m = this.ossa.get(`mano_${lato}`); if (!b || !a || !m) return;
    this.obj.localToWorld(T.set(x, y, z)); b.getWorldPosition(S); a.getWorldPosition(E); m.getWorldPosition(H);
    const l1 = S.distanceTo(E), l2 = E.distanceTo(H); D.subVectors(T, S); const d = Math.min(l1 + l2 - 0.005, Math.max(Math.abs(l1 - l2) + 0.01, D.length())); D.normalize();
    P.set(-0.35, -1, lato === "dx" ? 0.45 : -0.45).transformDirection(this.obj.matrixWorld); P.addScaledVector(D, -P.dot(D)).normalize();
    const c = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    K.copy(S).addScaledVector(D, l1 * c).addScaledVector(P, l1 * Math.sqrt(1 - c * c)); T.copy(S).addScaledVector(D, d);
    this.gira(b, q().setFromUnitVectors(A.subVectors(E, S).normalize(), B.subVectors(K, S).normalize()));
    a.getWorldPosition(E); m.getWorldPosition(H);
    this.gira(a, q().setFromUnitVectors(A.subVectors(H, E).normalize(), B.subVectors(T, E).normalize()));
  }
  /** vel = m/s della chiatta: ferma, le mani restano sulla corda */
  metti(gesto: number, vel: number, dt: number) {
    this.obj.updateWorldMatrix(true, true);
    if (gesto === GESTO_CHIATTA.seduto) {
      const o = this.ossa.get("bacino"); if (!o) return;
      this.giu = { o, p: o.position.clone() }; o.getWorldPosition(S); o.position.copy(o.parent!.worldToLocal(S.addScaledVector(B.set(0, 1, 0), this.obj.position.y + SEDUTA - S.y))); o.updateWorldMatrix(false, true);
      this.fase += dt / 5; const r = Math.sin(this.fase * 6.283) * 0.03;
      for (const l of ["dx", "sx"]) { this.piega(`coscia_${l}`, 1.45); this.piega(`gamba_${l}`, -1.35); }
      this.piega("torace", -0.22 + r);
      this.mano("dx", 0.42, SEDUTA + 0.13, 0.13); this.mano("sx", 0.42, SEDUTA + 0.13, -0.13); return;
    }
    if (gesto === GESTO_CHIATTA.battipalo) {
      const t = colpoMaglio(performance.now() / 1000).su, y = FUNE_MAGLIO.alta - FUNE_MAGLIO.corsa * t;
      this.piega("bacino", 0.05 + 0.12 * t); this.piega("torace", -0.02 - 0.3 * t); this.mano("dx", FUNE_MAGLIO.avanti, y, 0.05); this.mano("sx", FUNE_MAGLIO.avanti, y - 0.16, -0.05); return;
    }
    if (gesto >= GESTO_CHIATTA.riempie) {
      this.fase = (this.fase + dt / (gesto === GESTO_CHIATTA.carica ? 3.5 : 4.5)) % 1; const f = this.fase, onda = 0.5 - 0.5 * Math.cos(f * TAU);
      if (gesto === GESTO_CHIATTA.riempie) { // giù fino all'acqua, si aspetta che si riempia, su
        const giu = liscio(Math.min(1, Math.min(f, 1 - f) * 5)); this.piega("bacino", -0.55 * giu); this.piega("torace", -0.5 * giu); for (const l of ["dx", "sx"]) { this.piega(`coscia_${l}`, 0.55 * giu + 0.35 * giu); this.piega(`gamba_${l}`, -0.6 * giu); }
        this.conBrocca(0.5, 0.95 - 0.72 * giu, 0.3 + 0.9 * giu, false);
      } else if (gesto === GESTO_CHIATTA.carica) { this.piega("torace", -0.25 * (1 - onda)); this.conBrocca(0.42, 0.6 + 0.5 * onda, 0.1, false); }
      else { const v = liscio(Math.min(1, Math.min(f, 1 - f) * 4)); this.piega("torace", -0.18 - 0.2 * v); this.conBrocca(0.46, 1.05, 0.15 + 1.6 * v, v > 0.6); }
      return;
    }
    const lato = gesto === GESTO_CHIATTA.funeDx || gesto === GESTO_CHIATTA.bastoneDx ? 1 : -1, va = vel > 0.05;
    if (gesto <= GESTO_CHIATTA.funeSx) {
      if (va) this.fase += Math.min(1.3, vel / GIRO_M) * dt;
      this.piega("bacino", va ? 0.1 : 0.02); this.piega("torace", va ? -0.2 - 0.08 * Math.sin(this.fase * Math.PI * 4) : -0.06);
      for (const [m, k] of [["dx", 0], ["sx", 0.5]] as const) {
        const f = (((this.fase + k) % 1) + 1) % 1, tira = f < 0.6, x = tira ? 0.6 - (PRESA * f) / 0.6 : 0.6 - PRESA + PRESA * liscio((f - 0.6) / 0.4), su = tira ? 0 : Math.sin(((f - 0.6) / 0.4) * Math.PI);
        this.mano(m, x, FUNE_ALTA + 0.03 + su * 0.12, lato * (FUNE_LATO - su * 0.1));
      }
      return;
    }
    if (va) this.fase += dt / 3.2;
    const f = ((this.fase % 1) + 1) % 1, spinge = f < 0.65, k = spinge ? liscio(f / 0.65) : 1 - liscio((f - 0.65) / 0.35), alza = spinge ? 0 : Math.sin(((f - 0.65) / 0.35) * Math.PI);
    this.piega("torace", -0.1 - 0.28 * (spinge ? Math.sin((f / 0.65) * Math.PI) : 0));
    // il piede del bastone resta sul fondo mentre la chiatta va avanti; poi si alza e si ripianta
    const gx = 0.38 - 0.1 * k, gy = 1.16 + alza * 0.18, gz = lato * 0.34, px = 0.3 - 2 * k, py = -3 + alza * 1.1, pz = lato * 0.95;
    A.set(gx - px, gy - py, gz - pz).normalize(); const ax = A.x, ay = A.y, az = A.z;
    if (!this.bastone) { this.bastone = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.034, BASTONE_M, 6), illumina(new THREE.MeshLambertMaterial({ color: 0x8a6b45 }))); this.bastone.frustumCulled = false; this.obj.add(this.bastone); }
    this.bastone.visible = true; this.bastone.quaternion.setFromUnitVectors(B.set(0, 1, 0), A);
    const su = 0.75 - BASTONE_M / 2; this.bastone.position.set(gx + ax * su, gy + ay * su, gz + az * su);
    const alta = lato > 0 ? "sx" : "dx", bassa = lato > 0 ? "dx" : "sx";
    this.mano(bassa, gx - ax * 0.2, gy - ay * 0.2, gz - az * 0.2); this.mano(alta, gx + ax * 0.22, gy + ay * 0.22, gz + az * 0.22);
  }
}
