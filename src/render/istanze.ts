// Alla scheda grafica vanno solo i dati usati. Senza intervallo Three.js rispedisce tutto il blocco, posti vuoti compresi:
// sul telefono, muovendo la vista, sono megabyte più volte al secondo e il fotogramma si ferma.
import type * as THREE from "three";

export function usati(a: THREE.BufferAttribute | THREE.InstancedBufferAttribute | null | undefined, n: number) {
  if (!a || n <= 0) return;
  a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true;
}
