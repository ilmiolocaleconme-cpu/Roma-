// Brocca d'impasto bruno, col collo stretto e il cercine di stoffa sotto [Probabile: forme laziali dell'età del ferro].
import * as THREE from "three";
import { illumina } from "./fuochi_shader";

let g: THREE.BufferGeometry | null = null, m: THREE.Material | null = null;
export function brocca(): { geometria: THREE.BufferGeometry; materiale: THREE.Material } {
  if (!g || !m) {
    const p = [[0.0, 0.0], [0.085, 0.0], [0.09, 0.03], [0.07, 0.04], [0.13, 0.13], [0.145, 0.2], [0.11, 0.28], [0.055, 0.32], [0.055, 0.35], [0.08, 0.375], [0.05, 0.37]].map(([x, y]) => new THREE.Vector2(x, y));
    g = new THREE.LatheGeometry(p, 9); const pos = g.getAttribute("position"), col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) col.set(pos.getY(i) < 0.035 ? [0.55, 0.47, 0.34] : [0.36, 0.2, 0.12], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3)); m = illumina(new THREE.MeshLambertMaterial({ vertexColors: true }));
  }
  return { geometria: g, materiale: m };
}
