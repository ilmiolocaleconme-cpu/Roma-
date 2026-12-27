// Staccionate intorno ai pascoli: il gregge si legge da ogni altezza. Solo aspetto [Ipotesi]: non fermano nessuno, la zona
// del pascolo e i capi li decide il nucleo. Mancano dove il giro passa in acqua, nel bosco o su un'opera, e c'è un varco
// verso il villaggio. Non è la linea tolta il 2026-12-15 (quella segnava ogni zona dopo la conferma): è un oggetto.
import * as THREE from "three";
import { illumina } from "./fuochi_shader";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";

export interface PascoloDisegno { id: number; zona: [number, number][] }
const PASSO_M = 2.4, VISTA_M = telefono ? 800 : 1500, VARCO_M = 5, MAX = 6000, DETTAGLIO_M = telefono ? 110 : 250;

/** taglia gli angoli due volte (Chaikin): i pascoli di partenza hanno il contorno a denti di sega, una staccionata no */
export function smussa(z: [number, number][]): [number, number][] {
  let p = z;
  for (let r = 0; r < 2; r++) p = p.flatMap(([ax, ay], i): [number, number][] => {
    const [bx, by] = p[(i + 1) % p.length];
    return [[ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]];
  });
  return p;
}

/** pannelli lungo il giro della zona (celle): centro, direzione e lunghezza, senza quelli scartati da `ok` */
export function pannelli(zona: [number, number][], cellaM: number, casa: [number, number], ok: (x: number, y: number) => boolean) {
  const out: { x: number; y: number; dx: number; dy: number; m: number }[] = [];
  for (let i = 0; i < zona.length; i++) {
    const [ax, ay] = zona[i], [bx, by] = zona[(i + 1) % zona.length], m = Math.hypot(bx - ax, by - ay) * cellaM;
    if (m < 0.5) continue;
    const n = Math.max(1, Math.round(m / PASSO_M));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      if (ok(x, y)) out.push({ x, y, dx: (bx - ax) / n, dy: (by - ay) / n, m: m / n });
    }
  }
  if (!out.length) return out;
  const v = out.reduce((a, b) => (Math.hypot(b.x - casa[0], b.y - casa[1]) < Math.hypot(a.x - casa[0], a.y - casa[1]) ? b : a));
  return out.filter((p) => Math.hypot(p.x - v.x, p.y - v.y) * cellaM > VARCO_M / 2);
}

export class RecintiRenderer {
  readonly mesh = new THREE.Group();
  /** da vicino pali e pertiche tondi; più in là gli stessi con meno facce */
  private vicine: THREE.InstancedMesh; private lontane: THREE.InstancedMesh;
  private firma = "";
  private zone: PascoloDisegno[] = [];
  private centro = new THREE.Vector3(1e9, 0, 0);
  private tutti: { m: THREE.Matrix4; x: number; z: number }[] = [];

  constructor(private terrain: TerrainRenderer, private casa: [number, number]) {
    const mat = illumina(new THREE.MeshLambertMaterial({ color: 0x6f5638, emissive: 0x1a140d }));
    const fai = (facce: number, aperti: boolean) => { const m = new THREE.InstancedMesh(pannello(facce, aperti), mat, MAX); m.count = 0; m.frustumCulled = false; m.castShadow = !telefono; this.mesh.add(m); return m; };
    this.vicine = fai(5, false); this.lontane = fai(3, true); this.mesh.name = "recinti";
  }

  imposta(zone: PascoloDisegno[]) {
    const f = JSON.stringify(zone); if (f === this.firma) return;
    this.firma = f; this.zone = zone; this.rifai();
  }

  private rifai() {
    const t = this.terrain, s = t.state, S = s.size, c = t.cellMeters;
    const ok = (x: number, y: number) => {
      const ix = Math.round(x), iy = Math.round(y); if (ix < 0 || iy < 0 || ix >= S || iy >= S) return false;
      const i = iy * S + ix; return s.water[i] < 50 && s.opera[i] === 0 && s.veg[i] !== 3 && s.veg[i] !== 4;
    };
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
    this.tutti = [];
    for (const z of this.zone) for (const a of pannelli(smussa(z.zona), c, this.casa, ok)) {
      const [x, zz] = t.toScene(a.x, a.y), [x0, z0] = t.toScene(a.x - a.dx / 2, a.y - a.dy / 2), [x1, z1] = t.toScene(a.x + a.dx / 2, a.y + a.dy / 2);
      const h0 = t.heightAt(x0, z0), h1 = t.heightAt(x1, z1);
      e.set(0, Math.atan2(-(z1 - z0), x1 - x0), Math.atan2(h1 - h0, a.m), "YXZ"); q.setFromEuler(e);
      this.tutti.push({ m: new THREE.Matrix4().compose(p.set(x, (h0 + h1) / 2, zz), q, sc.set(a.m / PASSO_M, 1, 1)), x, z: zz });
    }
    this.centro.set(1e9, 0, 0);
  }

  update(cam: THREE.Vector3) {
    if (Math.hypot(cam.x - this.centro.x, cam.z - this.centro.z) < 40) return;
    this.centro.copy(cam); let n = 0, l = 0;
    for (const a of this.tutti) {
      const d = Math.hypot(a.x - cam.x, a.z - cam.z); if (d >= VISTA_M) continue;
      if (Math.hypot(d, cam.y - a.m.elements[13]) < DETTAGLIO_M + 40) { if (n < MAX) this.vicine.setMatrixAt(n++, a.m); } else if (l < MAX) this.lontane.setMatrixAt(l++, a.m);
    }
    for (const [m, k] of [[this.vicine, n], [this.lontane, l]] as const) { m.count = k; m.visible = k > 0; m.instanceMatrix.needsUpdate = true; }
  }
}

/** due pali e tre pertiche un po' storte, lungo x, base a quota 0 */
function pannello(facce: number, aperti: boolean): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const trave = (a: number[], b: number[], r: number) => {
    const g = new THREE.CylinderGeometry(r * 0.85, r, 1, facce, 1, aperti), A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    g.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), new THREE.Vector3(1, d.length(), 1)));
    const o = pos.length / 3; pos.push(...(g.attributes.position.array as Float32Array)); nor.push(...(g.attributes.normal.array as Float32Array));
    idx.push(...Array.from(g.index!.array, (v) => v + o)); g.dispose();
  };
  trave([-1.2, -0.4, 0], [-1.18, 1.25, 0.03], 0.065); trave([0.02, -0.4, 0], [-0.02, 1.1, -0.02], 0.05);
  trave([-1.3, 0.42, 0.07], [1.32, 0.5, 0.06], 0.04); trave([-1.32, 0.76, -0.06], [1.3, 0.71, -0.05], 0.036); trave([-1.28, 1.02, 0.06], [1.32, 1.05, 0.07], 0.04);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
