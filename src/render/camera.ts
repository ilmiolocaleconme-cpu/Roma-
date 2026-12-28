// Telecamera orbitale: punto osservato sul terreno, rotazione, inclinazione e distanza.
import * as THREE from "three";
/** sotto GIU la telecamera non scende più: è lo sguardo che si alza verso il cielo, fino a SU */
export const GIU = 0.12, SU = -0.95;
import { ALTEZZE, DIST_MAX, DIST_MIN, inclinazione, type Altezza } from "./altezze";

/** dove spostare la vista mentre cambia altezza; dist al posto di quella dell'altezza */
export interface Mossa { x: number; z: number; yaw: number; dist?: number }

export class OrbitCam {
  target = new THREE.Vector3(0, 0, 0);
  yaw = 2.6; // radianti: direzione di sguardo (sin yaw, cos yaw) sul piano x-z
  pitch = 0.75; // 0 = orizzontale
  dist = 700;
  /** l'inclinazione segue la distanza finché il giocatore non la cambia a mano */
  private seguiDistanza = true;
  private volo: { t: number; d0: number; d1: number; p0: number; p1: number; m: Mossa | null; x0: number; z0: number; y0: number } | null = null;
  constructor(public cam: THREE.PerspectiveCamera, private ground: (x: number, z: number) => number, half: number) { this.limiti = { x0: -half, x1: half, z0: -half, z1: half }; }
  /** fin dove si può spostare la vista (m di scena) */
  limiti: { x0: number; x1: number; z0: number; z1: number };

  pan(dxPx: number, dyPx: number, viewH: number) {
    if (this.volo) this.volo.m = null; // il dito comanda
    const k = (2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2))) / viewH;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw); // avanti sul piano
    const rx = -fz, rz = fx; // destra dello schermo
    const kv = k / Math.max(0.35, Math.sin(this.pitch)); // in verticale il terreno è scorciato
    // il terreno segue il dito: la telecamera si sposta al contrario
    this.target.x += -dxPx * k * rx + dyPx * kv * fx;
    this.target.z += -dxPx * k * rz + dyPx * kv * fz;
    this.clamp();
  }
  zoom(f: number) {
    this.volo = null;
    const prima = inclinazione(this.dist);
    this.dist = THREE.MathUtils.clamp(this.dist * f, DIST_MIN, DIST_MAX);
    if (this.seguiDistanza) this.pitch = THREE.MathUtils.clamp(this.pitch + inclinazione(this.dist) - prima, GIU, 1.45);
  }
  /** va a una delle altezze sopra il punto osservato (o a quello di m), in poco più di un secondo */
  vai(a: Altezza, m: Mossa | null = null) {
    this.seguiDistanza = true;
    this.volo = { t: 0, d0: this.dist, d1: ALTEZZE[a].dist, p0: this.pitch, p1: ALTEZZE[a].pitch, m, x0: this.target.x, z0: this.target.z, y0: this.yaw };
    if (m?.dist) this.volo.d1 = m.dist;
  }
  /** inclinazione d'arrivo del volo in corso */
  mira(p: number) { if (this.volo) { this.volo.p1 = p; this.seguiDistanza = false; } }
  /** alza lo sguardo al cielo da dove si è (più in basso, se si era alti); se lo si guardava già, torna giù */
  guardaCielo(): boolean {
    const su = this.pitch >= -0.1; this.vai("vicino"); const v = this.volo!; this.seguiDistanza = !su; v.d1 = Math.min(this.dist, 120); v.p1 = su ? -0.42 : inclinazione(v.d1); return su;
  }
  /** dove porterà il volo in corso (null se non si vola) */
  get arrivo(): { x: number; z: number; dist: number } | null { const v = this.volo; return v ? { x: v.m?.x ?? this.target.x, z: v.m?.z ?? this.target.z, dist: v.d1 } : null; }
  /** fa avanzare il volo (dt in secondi) */
  passo(dt: number) {
    const v = this.volo; if (!v) return;
    v.t = Math.min(1, v.t + dt / (v.m ? 1.9 : 1.3));
    const e = v.t * v.t * (3 - 2 * v.t);
    this.dist = v.d0 * Math.pow(v.d1 / v.d0, e); // in proporzione: la velocità sembra costante
    this.pitch = v.p0 + (v.p1 - v.p0) * e;
    if (v.m) {
      // lo spostamento segue la distanza: da vicino quasi fermi, il tragitto si fa dall'alto
      const k = Math.abs(v.d1 - v.d0) > 1 ? (this.dist - v.d0) / (v.d1 - v.d0) : e, giro = Math.atan2(Math.sin(v.m.yaw - v.y0), Math.cos(v.m.yaw - v.y0));
      this.target.x = v.x0 + (v.m.x - v.x0) * k; this.target.z = v.z0 + (v.m.z - v.z0) * k; this.yaw = v.y0 + giro * e; this.clamp();
    }
    if (v.t >= 1) this.volo = null;
  }
  rotate(dYaw: number, dPitch: number) {
    if (this.volo) this.volo.m = null;
    this.yaw += dYaw;
    if (Math.abs(dPitch) > 1e-3) { this.seguiDistanza = false; this.volo = null; }
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, this.dist > 3000 ? GIU : SU, 1.45);
  }
  private clamp() {
    this.target.x = THREE.MathUtils.clamp(this.target.x, this.limiti.x0, this.limiti.x1);
    this.target.z = THREE.MathUtils.clamp(this.target.z, this.limiti.z0, this.limiti.z1);
  }
  apply() {
    this.target.y = this.ground(this.target.x, this.target.z);
    const giu = Math.max(GIU, this.pitch), c = Math.cos(giu);
    const p = new THREE.Vector3(
      this.target.x - Math.sin(this.yaw) * c * this.dist,
      this.target.y + Math.sin(giu) * this.dist,
      this.target.z - Math.cos(this.yaw) * c * this.dist,
    );
    const floor = this.ground(p.x, p.z) + Math.min(3, 1.5 + this.dist * 0.02);
    if (p.y < floor) p.y = floor;
    // piano vicino proporzionato: da vicino non taglia persone e fili d'erba, da lontano le superfici non sfarfallano
    const near = this.dist > 4000 ? 4 + (this.dist - 4000) * 0.05 : THREE.MathUtils.clamp(this.dist * 0.02, 0.4, 4), far = Math.max(14000, this.dist * 4);
    if (Math.abs(near - this.cam.near) > near * 0.1 || Math.abs(far - this.cam.far) > far * 0.1) { this.cam.near = near; this.cam.far = far; this.cam.updateProjectionMatrix(); }
    this.cam.position.copy(p);
    this.cam.lookAt(this.target); if (this.pitch < GIU) this.cam.rotateX(GIU - this.pitch);
  }
}
