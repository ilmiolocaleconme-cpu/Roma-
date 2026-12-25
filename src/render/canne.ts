// Canneti: canna palustre, tifa e giunco disegnati come ciuffi di carte incrociate con una texture dipinta di
// molti steli (come l'erba), non come steli 3D uno per uno. Gli steli sottili 3D, a risoluzione da telefono,
// diventavano pixel tremolanti e scuri; una carta con 40-60 steli dipinti costa 6 triangoli e resta leggibile.
// Solo aspetto: dove crescono e quanti sono lo decide il bosco simulato (src/core/bosco.ts).
import { conFuochi } from "./fuochi_shader";
import * as THREE from "three";
import { telefono } from "./scena";

type Tipo = "canna_palustre" | "tifa" | "giunco";
/** larghezza e altezza del ciuffo (m), dalle misure dei modelli di build_trees.py */
const MISURE: Record<Tipo, [number, number]> = { canna_palustre: [2.4, 3.3], tifa: [1.6, 2.0], giunco: [1.1, 1.1] };

function rnd(seme: number) { let s = seme; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

/** texture dipinta: steli dal basso, foglie sottili, pennacchi (canna) o spighe a sigaro (tifa) */
function dipingi(tipo: Tipo): THREE.CanvasTexture {
  const W = 256, H = 512;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  const r = rnd(tipo === "canna_palustre" ? 11 : tipo === "tifa" ? 23 : 37);
  const n = tipo === "giunco" ? 90 : tipo === "tifa" ? 45 : 60;
  const verdi = tipo === "giunco" ? ["#3f5a2a", "#4a6630", "#56703a"] : ["#5d7436", "#6f8540", "#82924c", "#8e9654"];
  // dal fondo verso il davanti: gli ultimi steli disegnati sono i più chiari
  for (let i = 0; i < n; i++) {
    const x = 12 + r() * (W - 24);
    const h = H * (tipo === "giunco" ? 0.55 + r() * 0.42 : 0.6 + r() * 0.38);
    const piega = (r() - 0.5) * (tipo === "giunco" ? 14 : 34);
    const top = H - h, cx = x + piega;
    const grad = g.createLinearGradient(0, H, 0, top);
    grad.addColorStop(0, "#2c3a1c"); // piede in ombra
    grad.addColorStop(0.35, verdi[Math.floor(r() * verdi.length)]);
    grad.addColorStop(1, r() < 0.3 ? "#a7a062" : verdi[verdi.length - 1]);
    g.strokeStyle = grad;
    g.lineWidth = tipo === "giunco" ? 1.6 + r() * 1.2 : 2 + r() * 2.2;
    g.beginPath(); g.moveTo(x, H); g.quadraticCurveTo(x + piega * 0.2, top + h * 0.45, cx, top); g.stroke();
    if (tipo !== "giunco") {
      // foglie a nastro che si staccano dallo stelo e ricadono
      const nf = tipo === "tifa" ? 1 : 3;
      for (let f = 0; f < nf; f++) {
        const y0 = H - h * (0.25 + r() * 0.5), dir = r() < 0.5 ? -1 : 1, len = 30 + r() * 55;
        g.lineWidth = tipo === "tifa" ? 3 + r() * 2 : 2 + r() * 1.5;
        g.strokeStyle = verdi[Math.floor(r() * verdi.length)];
        g.beginPath(); g.moveTo(x + piega * 0.1, y0);
        g.quadraticCurveTo(x + dir * len * 0.6, y0 - len * 0.7, x + dir * len, y0 - len * 0.3 + r() * 20); g.stroke();
      }
    }
    if (tipo === "canna_palustre" && r() < 0.45) {
      // pennacchio: ciuffo piumoso bruno-violaceo in cima
      for (let k = 0; k < 26; k++) {
        const a = -Math.PI / 2 + (r() - 0.5) * 1.1, l = 8 + r() * 26;
        g.strokeStyle = ["#7a6250", "#8c7258", "#6a5048", "#a08a6a"][Math.floor(r() * 4)];
        g.lineWidth = 1 + r();
        const y = top + 4 + r() * 30;
        g.beginPath(); g.moveTo(cx, y); g.lineTo(cx + Math.cos(a) * l * 0.5 + (r() - 0.5) * 6, y + Math.sin(a) * l); g.stroke();
      }
    }
    if (tipo === "tifa" && r() < 0.35) {
      // spiga a sigaro marrone scuro poco sotto la punta
      g.fillStyle = "#4a3222";
      const y = top + 14 + r() * 20;
      g.beginPath(); g.ellipse(cx, y + 18, 4.5, 20, 0, 0, Math.PI * 2); g.fill();
    }
    if (tipo === "giunco" && r() < 0.25) {
      g.fillStyle = "#6b5532";
      g.beginPath(); g.ellipse(cx + 3, top + h * 0.12, 3, 6, 0.4, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** tre carte verticali a 60°, base a quota 0; normali verso l'alto: si illuminano come il terreno, non scure di lato */
function ciuffo(larg: number, alt: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3, dx = (Math.cos(a) * larg) / 2, dz = (Math.sin(a) * larg) / 2, o = k * 4;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, alt, dz, -dx, alt, -dz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

export class Canneti {
  readonly group = new THREE.Group();
  private mesh = new Map<Tipo, THREE.InstancedMesh>();
  private vento = { value: 0 };
  private cap = 4096;

  constructor() {
    for (const tipo of Object.keys(MISURE) as Tipo[]) {
      const [w, h] = MISURE[tipo];
      const opz = { map: dipingi(tipo), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide };
      const mat = telefono ? new THREE.MeshLambertMaterial({ ...opz, emissiveMap: opz.map, emissive: new THREE.Color(0.35, 0.35, 0.35) }) // luce del cielo come emissione (Lambert non la legge)
         : new THREE.MeshStandardMaterial({ ...opz, roughness: 0.95, metalness: 0 });
      const vento = this.vento;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uVento = vento;
        sh.vertexShader = "uniform float uVento;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float hy = position.y / ${h.toFixed(2)}; float k = hy * hy * ${(h * 0.07).toFixed(3)};
          transformed.x += sin(uVento * 1.4 + wp.x * 0.3 + wp.z * 0.17) * k;
          transformed.z += cos(uVento * 1.1 + wp.z * 0.25) * k * 0.6;`);
        // normale verso l'alto anche sul retro della carta: altrimenti le carte viste da dietro diventano nere
        sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance *= 1.0 - 0.93 * uFuochiNotte;"); // la luce finta del cielo di notte si spegne
        conFuochi(sh);
      };
      const im = new THREE.InstancedMesh(ciuffo(w, h), mat, this.cap);
      im.count = 0; im.frustumCulled = false; im.receiveShadow = !telefono;
      this.mesh.set(tipo, im); this.group.add(im);
    }
  }

  set tempo(t: number) { this.vento.value = t; }

  /** tipo dal nome del prototipo ("tifa_cespo" -> "tifa"), o null se non è un canneto */
  static tipo(nome: string): Tipo | null {
    const t = nome.replace(/_cespo$/, "") as Tipo;
    return t in MISURE ? t : null;
  }

  inizia() { for (const im of this.mesh.values()) im.count = 0; }

  aggiungi(tipo: Tipo, m: THREE.Matrix4) {
    let im = this.mesh.get(tipo)!;
    if (im.count >= im.instanceMatrix.count) {
      const nuovo = new THREE.InstancedMesh(im.geometry, im.material, im.instanceMatrix.count * 2);
      (nuovo.instanceMatrix.array as Float32Array).set(im.instanceMatrix.array as Float32Array);
      nuovo.count = im.count; nuovo.frustumCulled = false; nuovo.receiveShadow = im.receiveShadow;
      this.group.remove(im); im.dispose(); this.group.add(nuovo); this.mesh.set(tipo, nuovo); im = nuovo;
    }
    im.setMatrixAt(im.count++, m);
  }

  finisci() { for (const im of this.mesh.values()) im.instanceMatrix.needsUpdate = true; }

  get triangoli() { let n = 0; for (const im of this.mesh.values()) n += im.count * 6; return n; }
}
