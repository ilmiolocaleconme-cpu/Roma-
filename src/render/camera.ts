// Telecamera orbitale: punto osservato sul terreno, rotazione, inclinazione e distanza.
import * as THREE from "three";

export class OrbitCam {
  target = new THREE.Vector3(0, 0, 0);
  yaw = 2.6; // radianti: direzione di sguardo (sin yaw, cos yaw) sul piano x-z
  pitch = 0.75; // 0 = orizzontale
  dist = 700;
  constructor(public cam: THREE.PerspectiveCamera, private ground: (x: number, z: number) => number, private half: number) {}

  pan(dxPx: number, dyPx: number, viewH: number) {
    const k = (2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2))) / viewH;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw); // avanti sul piano
    const rx = -fz, rz = fx; // destra dello schermo
    const kv = k / Math.max(0.35, Math.sin(this.pitch)); // in verticale il terreno è scorciato
    // il terreno segue il dito: la telecamera si sposta al contrario
    this.target.x += -dxPx * k * rx + dyPx * kv * fx;
    this.target.z += -dxPx * k * rz + dyPx * kv * fz;
    this.clamp();
  }
  zoom(f: number) { this.dist = THREE.MathUtils.clamp(this.dist * f, 15, 3500); }
  rotate(dYaw: number, dPitch: number) {
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, 0.15, 1.45);
  }
  private clamp() {
    this.target.x = THREE.MathUtils.clamp(this.target.x, -this.half, this.half);
    this.target.z = THREE.MathUtils.clamp(this.target.z, -this.half, this.half);
  }
  apply() {
    this.target.y = this.ground(this.target.x, this.target.z);
    const c = Math.cos(this.pitch);
    const p = new THREE.Vector3(
      this.target.x - Math.sin(this.yaw) * c * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z - Math.cos(this.yaw) * c * this.dist,
    );
    const floor = this.ground(p.x, p.z) + 3;
    if (p.y < floor) p.y = floor;
    this.cam.position.copy(p);
    this.cam.lookAt(this.target);
  }
}
