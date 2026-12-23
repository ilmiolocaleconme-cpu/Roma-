// Terra oltre il bordo dell'area di gioco (3×3 km): senza, dall'alto il mondo finisce in un taglio nel vuoto.
// Un anello di terreno parte dalle quote vere del bordo e prosegue con colline inventate [Ipotesi] fino alla foschia.
// Il Tevere continua dritto dove esce dall'area. Solo aspetto: niente di quello che sta qui esiste per la simulazione.
import * as THREE from "three";
import type { TerrainRenderer } from "./terrain";
import { suolo } from "./texture";
import { tintaStagione } from "./vegetazione_colore";

const ANELLI = [1, 1.02, 1.05, 1.1, 1.17, 1.26, 1.38, 1.53, 1.72, 1.95, 2.25, 2.6, 3.05, 3.6, 4.3, 5.2, 6.4];
const LATO = 120; // punti per lato

export class Orizzonte {
  readonly mesh: THREE.Mesh;
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }); // stessa luce del terreno di gioco, sennò si vede il taglio;

  private tinta = new THREE.Vector3(1, 1, 1);

  constructor(terrain: TerrainRenderer, half: number) {
    const n = LATO * 4, pos = new Float32Array(n * ANELLI.length * 3), col = new Float32Array(n * ANELLI.length * 3);
    const S = terrain.state.size, veg = terrain.state.veg;
    let k = 0;
    for (const f of ANELLI) for (let i = 0; i < n; i++, k++) {
      const t = (i % LATO) / LATO * 2 - 1, l = Math.floor(i / LATO);
      const bx = [t, 1, -t, -1][l] * half, bz = [-1, t, 1, -t][l] * half; // giro in senso orario visto dall'alto
      const [gx, gy] = terrain.toGrid(bx * 0.998, bz * 0.998), c = terrain.cell(gx, gy);
      const x = bx * f, z = bz * f, d = half * (f - 1), m = Math.min(1, d / 1500), mm = m * m * (3 - 2 * m);
      const colli = 34 + rumore(x / 900, z / 900) * 62 + rumore(x / 300 + 9, z / 300) * 16;
      const acqua = c.w >= 500;
      const y = acqua ? c.h / 100 + c.w / 1000 : (c.h / 100) * (1 - mm) + colli * mm;
      pos[k * 3] = x; pos[k * 3 + 1] = y - (f === 1 ? 0.3 : 0); pos[k * 3 + 2] = z;
      // bosco e radure a chiazze, che continuano quelle del bordo
      // canali per lo shader: R = quanto è bosco vicino al bordo, G = quanto conta ancora il bordo, B = acqua
      const v = veg[Math.min(S - 1, Math.max(0, gy)) * S + Math.min(S - 1, Math.max(0, gx))] === 3 ? 1 : 0;
      const rgb = [v, 1 - Math.min(1, d / 500), acqua ? 1 : 0];
      col.set(rgb, k * 3);
    }
    const idx: number[] = [];
    for (let a = 0; a < ANELLI.length - 1; a++) for (let i = 0; i < n; i++) {
      const p = a * n + i, q = a * n + ((i + 1) % n), r = p + n, s = q + n;
      idx.push(p, q, r, q, s, r);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const nor = g.attributes.normal; // il verso dei triangoli non conta: la terra guarda sempre in su
    for (let i = 0; i < nor.count; i++) if (nor.getY(i) < 0) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
    this.mat.side = THREE.DoubleSide;
    const grana = suolo().map;
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGrana = { value: grana }; sh.uniforms.uTinta = { value: this.tinta };
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vOriz;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvOriz = position.xz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vOriz;\nuniform sampler2D uGrana;\nuniform vec3 uTinta;")
        // boschi, radure e campi si decidono per pixel in coordinate del mondo: niente strisce a raggiera
        .replace("#include <color_fragment>", `
  float a1 = texture2D(uGrana, mat2(0.8, 0.6, -0.6, 0.8) * vOriz / 5300.0).r, a2 = texture2D(uGrana, mat2(0.28, 0.96, -0.96, 0.28) * vOriz / 1730.0 + 0.3).r, a3 = texture2D(uGrana, mat2(0.92, -0.39, 0.39, 0.92) * vOriz / 410.0 + 0.6).r;
  float fuoriB = smoothstep(0.585, 0.615, a1 * 0.62 + a2 * 0.38 + (a3 - 0.6) * 0.18);
  float bosco = mix(fuoriB, smoothstep(0.35, 0.65, vColor.r + (a3 - 0.6) * 0.8), vColor.g);
  vec3 prato = mix(vec3(0.115, 0.135, 0.04), vec3(0.235, 0.215, 0.085), smoothstep(0.5, 0.7, a2 * 0.5 + a3 * 0.5)) * uTinta;
  vec3 chioma = mix(vec3(0.030, 0.052, 0.012), vec3(0.085, 0.120, 0.026), smoothstep(0.45, 0.75, a3)) * (0.7 + 0.5 * texture2D(uGrana, vOriz / 61.0).r);
  diffuseColor.rgb = mix(mix(prato, chioma, bosco), vec3(0.03, 0.055, 0.06), smoothstep(0.4, 0.6, vColor.b));`)
        // DoubleSide girerebbe la normale delle facce viste da dietro
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);");
    };
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = "orizzonte"; this.mesh.matrixAutoUpdate = false;
  }

  giorno(g: number) { const t = tintaStagione(g); this.tinta.set(t[0], t[1], t[2]); }
}

function h2(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rumore(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), a = x - xi, b = y - yi, u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b);
  const p = h2(xi, yi), q = h2(xi + 1, yi), r = h2(xi, yi + 1), s = h2(xi + 1, yi + 1);
  return p + (q - p) * u + (r - p) * w + (p - q - r + s) * u * w;
}
