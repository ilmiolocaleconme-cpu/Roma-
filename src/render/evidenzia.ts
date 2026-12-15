// Zona evidenziata (DECISO utente 2026-12-15): dopo la conferma le zone non hanno più la linea tracciata;
// passando il mouse (PC) o toccando (telefono) la superficie si colora di un giallo chiarissimo semitrasparente.
// Solo disegno: le celle arrivano dal nucleo (risposta a "tocca"), qui diventano quadrati appoggiati sul terreno.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";

/** quadrati al massimo: le zone grandi si disegnano a blocchi più larghi (bordo un po' a scalini, mai più di ~24 k triangoli) */
const MAX_QUADRATI = 12000;

export class EvidenziaZona {
  private mesh: THREE.Mesh | null = null;
  private chiave = "";
  private readonly mat = new THREE.MeshBasicMaterial({
    color: 0xfff2a8, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });

  constructor(private scene: THREE.Scene, private terrain: () => TerrainRenderer | null) {}

  /** chiave della zona mostrata ("" = nessuna) */
  get attuale() { return this.chiave; }

  /** mostra le celle (indici della griglia size×size); la stessa chiave non ricostruisce nulla */
  mostra(chiave: string, celle: Int32Array, size: number) {
    if (chiave === this.chiave && this.mesh) { this.mesh.visible = true; return; }
    this.togli();
    const t = this.terrain();
    if (!t || !celle.length) return;
    this.chiave = chiave;
    // riquadro e maschera delle celle
    let x0 = size, y0 = size, x1 = -1, y1 = -1;
    for (let k = 0; k < celle.length; k++) { const c = celle[k], x = c % size, y = (c / size) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const W = x1 - x0 + 1, H = y1 - y0 + 1, m = new Uint8Array(W * H);
    for (let k = 0; k < celle.length; k++) { const c = celle[k]; m[(((c / size) | 0) - y0) * W + (c % size) - x0] = 1; }
    // passo del blocco: 1 cella (2 m) se la zona è piccola, poi 2, 4, ... finché i quadrati restano pochi
    let s = 1;
    while (celle.length / (s * s) > MAX_QUADRATI) s *= 2;
    const v: number[] = [], alto = 0.35;
    const y = (gx: number, gy: number) => { const [sx, sz] = t.toScene(gx, gy); return [sx, t.heightAt(sx, sz) + alto, sz]; };
    for (let by = 0; by < H; by += s) for (let bx = 0; bx < W; bx += s) {
      // il blocco c'è se la sua cella centrale (o, per s = 1, la cella) è nella zona
      const cx = Math.min(W - 1, bx + (s >> 1)), cy = Math.min(H - 1, by + (s >> 1));
      if (!m[cy * W + cx]) continue;
      // angoli del blocco (la cella è centrata sul suo punto: ±0,5)
      const ax = x0 + bx - 0.5, ay = y0 + by - 0.5, bx2 = ax + Math.min(s, W - bx), by2 = ay + Math.min(s, H - by);
      const p00 = y(ax, ay), p10 = y(bx2, ay), p01 = y(ax, by2), p11 = y(bx2, by2);
      v.push(...p00, ...p01, ...p10, ...p10, ...p01, ...p11);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  togli() {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    this.chiave = "";
  }
}
