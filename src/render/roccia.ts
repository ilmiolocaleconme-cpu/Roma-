// Roccia grigia (richiesta utente 2026-12-26: «non c'è nulla che richiami rocce o montagne di calcare o pietre, colori tipo grigi»).
// Una regola sola per la mappa di gioco e per il territorio intorno: dove il pendio è forte affiora la pietra, a strati orizzontali,
// con sotto i massi caduti. Dentro Roma è cappellaccio, il tufo grigio del Palatino; fuori calcare più chiaro [Ipotesi: dove e quanto].
// Solo aspetto: nessuna cella cambia uso.
import * as THREE from "three";
import { Territorio } from "../core/territorio";

const h2 = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const rumore = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v;
};
const sfuma = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** quanto si vede la roccia (0..1): pend = dislivello su distanza. Fuori dal Palatino i pendii dei dati sono più dolci e la soglia è più bassa */
export function affiora(pend: number, x: number, z: number, y: number, fuori: boolean): number {
  if (y < 11) return 0;
  const p = pend * (0.75 + 0.5 * rumore(x / 31 + 5, z / 31)); // a chiazze, non una fascia netta
  return fuori ? sfuma(0.17, 0.32, p) : sfuma(0.40, 0.66, p);
}
/** colore della pietra (0..1, prima della correzione): strati, macchie di licheni, venature scure */
export function tintaRoccia(x: number, z: number, y: number, fuori: boolean, out: [number, number, number]): void {
  const strato = 0.84 + 0.26 * h2(Math.floor(y / 1.6 + rumore(x / 40, z / 40) * 2), 11), grana = 0.92 + 0.16 * rumore(x / 5, z / 5), k = strato * grana, c = fuori ? 0.52 : 0.50;
  const lichene = Math.max(0, rumore(x / 17 + 9, z / 17) - 0.62) * 0.35;
  out[0] = (c + 0.012) * k; out[1] = c * k + lichene * 0.10; out[2] = (c - 0.03) * k - lichene * 0.25;
}

const PEZZA = 240, RAGGIO = telefonoRaggio(), MAX = 170; // m per pezza, distanza a cui si vedono, massi per pezza
function telefonoRaggio() { return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 620 : 950; }

/** Massi grigi sulle pareti e ai loro piedi, a pezze attorno alla vista: una pezza nuova per fotogramma al massimo. */
export class Massi {
  readonly group = new THREE.Group();
  private pezze = new Map<string, THREE.InstancedMesh | null>();
  private geo: THREE.BufferGeometry;
  private mat = new THREE.MeshLambertMaterial({ flatShading: true });
  constructor(private quota: (x: number, z: number) => number, private libera: (x: number, z: number) => boolean) {
    const g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute("position") as THREE.BufferAttribute; // squadrato: pietra spaccata, non palla
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.8 + 0.35 * h2(Math.round(x * 50), Math.round(y * 50 + z * 90)); p.setXYZ(i, x * k, Math.max(-0.5, Math.min(0.62, y * k)), z * k); }
    g.computeVertexNormals(); this.geo = g;
  }
  /** il terreno è cambiato in blocco (caricamento): si rifà tutto */
  svuota() { for (const m of this.pezze.values()) if (m) { this.group.remove(m); m.dispose(); } this.pezze.clear(); }
  update(cam: THREE.Vector3) {
    const y = cam.y - this.quota(cam.x, cam.z); let nuova = false; const visti = new Set<string>();
    if (y < 700) {
      const a = Math.floor(cam.x / PEZZA), b = Math.floor(cam.z / PEZZA), n = Math.ceil(RAGGIO / PEZZA);
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
        const px = a + i, pz = b + j; if (Math.hypot((px + 0.5) * PEZZA - cam.x, (pz + 0.5) * PEZZA - cam.z) > RAGGIO + PEZZA / 2) continue;
        const k = `${px},${pz}`; visti.add(k);
        if (!this.pezze.has(k) && !nuova) { nuova = true; const m = this.fai(px, pz); this.pezze.set(k, m); if (m) this.group.add(m); }
      }
    }
    for (const [k, m] of this.pezze) if (m) m.visible = visti.has(k);
    if (this.pezze.size > 160) for (const [k, m] of this.pezze) if (!visti.has(k)) { if (m) { this.group.remove(m); m.dispose(); } this.pezze.delete(k); }
  }
  private fai(px: number, pz: number): THREE.InstancedMesh | null {
    const o = new THREE.Object3D(), mat: number[] = [], col: number[] = [], t: [number, number, number] = [0, 0, 0], P = 8;
    for (let j = 0; j < PEZZA / P && mat.length < MAX * 16; j++) for (let i = 0; i < PEZZA / P && mat.length < MAX * 16; i++) {
      const gx = px * (PEZZA / P) + i, gz = pz * (PEZZA / P) + j, h = h2(gx * 3 + 1, gz * 5 + 2); if (h > 0.55) continue;
      const x = (gx + h2(gx, gz + 77)) * P, z = (gz + h2(gx + 31, gz)) * P, y = this.quota(x, z), fuori = !Territorio.dentro(x, z);
      const pe = Math.hypot(this.quota(x + 5, z) - this.quota(x - 5, z), this.quota(x, z + 5) - this.quota(x, z - 5)) / 10, ro = affiora(pe, x, z, y, fuori);
      if (h > ro * 0.5 + (ro > 0.02 ? 0.05 : 0) || !this.libera(x, z)) continue;
      const q = h2(gx + 9, gz + 4), s = 0.5 + q * q * 2.6;
      o.position.set(x, y + s * 0.12, z); o.rotation.set((h2(gx, gz) - 0.5) * 0.7, q * 6.28, (h2(gz, gx) - 0.5) * 0.7); o.scale.set(s * (1 + q * 0.5), s * 0.85, s); o.updateMatrix(); mat.push(...o.matrix.elements);
      tintaRoccia(x, z, y, fuori, t); for (const v of t) col.push(Math.pow(Math.min(1, Math.max(0, v * 1.12)), 2.2));
    }
    const n = mat.length / 16; if (!n) return null;
    const m = new THREE.InstancedMesh(this.geo, this.mat, n); m.instanceMatrix.array.set(mat); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(col), 3);
    m.computeBoundingSphere(); m.receiveShadow = false; m.castShadow = false; m.name = "massi";
    return m;
  }
}
