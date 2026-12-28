// Le immagini dei modelli restano decodificate in memoria anche dopo essere passate alla scheda grafica: sul telefono è il doppio del necessario.
import * as THREE from "three";
import { telefono } from "./scena";
const chiudi = (t: THREE.Texture) => { const i = t.image as { close?: () => void } | null; if (i && typeof i.close === "function") i.close(); };
/** sul telefono: butta le immagini che lì non si usano (rilievo e lucentezza: la luce è semplice) e, dopo l'invio alla scheda, la copia dei colori */
export function soloInScheda(scena: THREE.Object3D) {
  if (!telefono) return;
  const visti = new Set<THREE.Material>();
  scena.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (!m || visti.has(m)) return; visti.add(m);
    for (const k of ["normalMap", "roughnessMap", "metalnessMap", "aoMap"] as const) { const t = m[k]; if (t && t !== m.map) chiudi(t); m[k] = null; }
    if (m.map) { const t = m.map; t.onUpdate = () => chiudi(t); }
  });
}
