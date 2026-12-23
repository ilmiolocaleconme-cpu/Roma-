// Recinti degli orti di casa: un graticcio basso di pali e rami intrecciati lungo il bordo del lotto, con un varco verso la capanna.
// Un nastro di riquadri verticali che segue il terreno, con una texture disegnata dal codice: una sola chiamata di disegno
// per tutti i recinti, circa 40 triangoli l'uno. Nessuna regola qui: lotto e recinto li decide il nucleo.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";
import { AMBIENTE_LAMBERT } from "./alberi";
import { conFuochi } from "./fuochi_shader";
import { nastroRecinto, type LottoDisegno } from "./recinti_geo";

/** graticcio: pali scuri ogni metro e rami orizzontali intrecciati; trasparente tra un ramo e l'altro */
function texture(): THREE.Texture {
  const c = document.createElement("canvas"); c.width = 128; c.height = 64;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 128, 64);
  for (let r = 0; r < 8; r++) {
    g.strokeStyle = ["#8b6b45", "#765737", "#9a7a52"][r % 3]; g.lineWidth = 6;
    g.beginPath();
    for (let x = 0; x <= 128; x += 4) { const y = 14 + r * 6.6 + Math.sin((x / 32 + r) * Math.PI) * 1.6; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  g.fillStyle = "#54402a";
  for (let x = 12; x < 128; x += 32) g.fillRect(x, 2, 7, 62);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class RecintiOrti {
  readonly mesh: THREE.Mesh;
  private chiave = "";
  triangoli = 0;
  constructor(private terrain: TerrainRenderer) {
    const map = texture();
    const mat = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: new THREE.Color(1, 1, 1).multiplyScalar(AMBIENTE_LAMBERT), alphaTest: 0.4, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => conFuochi(sh);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.mesh.frustumCulled = false; this.mesh.name = "recinti-orti";
  }
  get group() { return this.mesh; }

  imposta(lista: LottoDisegno[]) {
    const T = this.terrain, vivi = lista.filter((e) => e.lotto && e.recinto);
    // si rifà solo se cambiano i lotti o le quote agli angoli
    const chiave = vivi.map((e) => { const [x, y, w, h] = e.lotto!; return `${e.id}:${e.lotto}:${T.cell(x, y).h},${T.cell(x + w - 1, y).h},${T.cell(x, y + h - 1).h},${T.cell(x + w - 1, y + h - 1).h}`; }).join("|");
    if (chiave === this.chiave) return;
    this.chiave = chiave;
    const pos: number[] = [], uv: number[] = [];
    const quota = (gx: number, gy: number) => {
      const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0, h = (a: number, b: number) => T.cell(a, b).h / 100;
      return (h(x0, y0) * (1 - fx) + h(x0 + 1, y0) * fx) * (1 - fy) + (h(x0, y0 + 1) * (1 - fx) + h(x0 + 1, y0 + 1) * fx) * fy;
    };
    for (const e of vivi) nastroRecinto(e, quota, (x, y) => T.toScene(x, y), T.cellMeters, pos, uv);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    this.mesh.geometry.dispose(); this.mesh.geometry = g; this.triangoli = pos.length / 9;
  }
}
