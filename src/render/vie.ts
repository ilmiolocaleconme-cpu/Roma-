// Strade disegnate sul terreno: due immagini centrate sulla vista (1,5 km fine e 8 km larga) con la distanza dal
// centro strada. Il terreno le legge per pixel, così la strada è continua da un riquadro all'altro e dentro il Palatino.
import * as THREE from "three";
import type { Percorso } from "../core/territorio";

const LATI = [1536, 8192]; // m coperti da ciascuna immagine
const PX = 1024;

export class Vie {
  readonly uniforms = {
    uVieA: { value: null as THREE.Texture | null }, uVieB: { value: null as THREE.Texture | null },
    uVieC: { value: new THREE.Vector4(1e9, 1e9, 1e9, 1e9) }, // centri (x, z) delle due immagini
  };
  private tele: { cv: HTMLCanvasElement; tex: THREE.CanvasTexture; x: number; z: number }[];
  constructor(private strade: Percorso[]) {
    this.tele = LATI.map(() => {
      const cv = document.createElement("canvas"); cv.width = cv.height = PX;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.flipY = false;
      return { cv, tex, x: 1e9, z: 1e9 };
    });
    this.uniforms.uVieA.value = this.tele[0].tex; this.uniforms.uVieB.value = this.tele[1].tex;
  }
  /** una strada nuova: si ridisegna tutto al prossimo giro */
  aggiungi(p: Percorso) { this.strade = [...this.strade, p]; for (const t of this.tele) t.x = t.z = 1e9; }
  update(x: number, z: number) {
    this.tele.forEach((t, k) => {
      const lato = LATI[k], m = lato / PX;
      if (Math.max(Math.abs(x - t.x), Math.abs(z - t.z)) < lato * 0.14) return;
      t.x = Math.round(x / m) * m; t.z = Math.round(z / m) * m;
      const g = t.cv.getContext("2d")!, R = lato / 2 + 60;
      g.fillStyle = "#000"; g.fillRect(0, 0, PX, PX); g.lineCap = g.lineJoin = "round"; g.globalCompositeOperation = "lighten";
      // dal largo e scuro allo stretto e chiaro: il valore dice quanto si è vicini al centro
      const larghi = k ? [[2.4, 100], [1.3, 200]] : [[9, 50], [7, 95], [5.4, 150], [4.2, 205], [3, 255]];
      for (const [w, v] of larghi) {
        g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = k ? w : w / m; g.beginPath();
        for (const s of this.strade) {
          let giu = false;
          for (let i = 0; i < s.n; i++) {
            const px = s.p[i * 2] - t.x, pz = s.p[i * 2 + 1] - t.z;
            if (Math.abs(px) > R || Math.abs(pz) > R) { giu = false; continue; }
            const u = px / m + PX / 2, w2 = pz / m + PX / 2;
            if (giu) g.lineTo(u, w2); else { g.moveTo(u, w2); giu = true; }
          }
        }
        g.stroke();
      }
      g.globalCompositeOperation = "source-over";
      t.tex.needsUpdate = true;
      const c = this.uniforms.uVieC.value; if (k) { c.z = t.x; c.w = t.z; } else { c.x = t.x; c.y = t.z; }
    });
  }
}
export const VIE_LATI = LATI;
