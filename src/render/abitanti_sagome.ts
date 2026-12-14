// Abitanti disegnati come sagome semplici (due chiamate di disegno), in attesa dei modelli animati del thread personaggi
// (src/render/abitanti.ts, stessa interfaccia: imposta, aggiorna, evidenzia, dispose).
// Le persone sono quelle vere del nucleo: niente è disegnato se il nucleo non lo manda.
import * as THREE from "three";
import type { FromWorker } from "../sim/protocol";

type MsgAbitanti = Extract<FromWorker, { t: "abitanti" }>;

const COLORE = [0x8a5a32, 0xc9a24a, 0x8c8c86, 0x6fa0c8]; // uomo, donna, anziano, bambino
const SCALA = [1, 0.93, 0.95, 0.66];

interface Voce { px: number; py: number; pz: number; x: number; y: number; z: number; dir: number; tipo: number; stato: number }

export class AbitantiSagome {
  readonly group = new THREE.Group();
  private corpi: THREE.InstancedMesh;
  private teste: THREE.InstancedMesh;
  private anello: THREE.Mesh;
  /** fascio di legna sulla spalla di chi porta un carico (stato 4) */
  private carichi: THREE.InstancedMesh;
  private voci = new Map<number, Voce>();
  private ordine: number[] = [];
  private tMsg = 0;
  private sel: number | null = null;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private su = new THREE.Vector3(0, 1, 0);
  private c = new THREE.Color();

  constructor(scene: THREE.Scene, private max = 800) {
    const corpo = new THREE.CylinderGeometry(0.18, 0.28, 1.25, 6, 1); corpo.translate(0, 0.62, 0);
    const testa = new THREE.IcosahedronGeometry(0.15, 0); testa.translate(0, 1.42, 0);
    this.corpi = new THREE.InstancedMesh(corpo, new THREE.MeshLambertMaterial(), max);
    this.teste = new THREE.InstancedMesh(testa, new THREE.MeshLambertMaterial({ color: 0xe8c39a }), max);
    const fascio = new THREE.CylinderGeometry(0.09, 0.09, 1.1, 5, 1); fascio.rotateZ(Math.PI / 2); fascio.translate(0, 1.35, -0.12);
    this.carichi = new THREE.InstancedMesh(fascio, new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), max);
    for (const im of [this.corpi, this.teste, this.carichi]) { im.count = 0; im.frustumCulled = false; this.group.add(im); }
    this.corpi.setColorAt(0, this.c.set(COLORE[0]));
    const g = new THREE.RingGeometry(0.45, 0.62, 24); g.rotateX(-Math.PI / 2);
    this.anello = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe14d, depthTest: false, transparent: true, opacity: 0.95 }));
    this.anello.renderOrder = 10; this.anello.visible = false;
    this.group.add(this.anello);
    scene.add(this.group);
  }

  imposta(msg: MsgAbitanti) {
    const ora = performance.now();
    const t = Math.min(1, (ora - this.tMsg) / 200);
    const viste = new Set<number>();
    this.ordine = [];
    for (let i = 0; i < msg.n; i++) {
      const id = msg.id[i]; viste.add(id); this.ordine.push(id);
      const x = msg.xz[i * 2], z = msg.xz[i * 2 + 1], y = msg.y[i];
      let v = this.voci.get(id);
      if (!v) { v = { px: x, py: y, pz: z, x, y, z, dir: 0, tipo: msg.tipo[i], stato: msg.stato[i] }; this.voci.set(id, v); }
      else {
        // riparte dal punto disegnato adesso, così non salta se i messaggi arrivano in ritardo
        v.px = v.px + (v.x - v.px) * t; v.py = v.py + (v.y - v.py) * t; v.pz = v.pz + (v.z - v.pz) * t;
        v.x = x; v.y = y; v.z = z; v.tipo = msg.tipo[i]; v.stato = msg.stato[i];
      }
      if (!Number.isNaN(msg.dir[i])) v.dir = msg.dir[i];
    }
    for (const id of [...this.voci.keys()]) if (!viste.has(id)) this.voci.delete(id);
    this.tMsg = ora;
    const n = Math.min(this.ordine.length, this.max);
    for (let i = 0; i < n; i++) this.corpi.setColorAt(i, this.c.set(COLORE[this.voci.get(this.ordine[i])!.tipo] ?? COLORE[0]));
    if (this.corpi.instanceColor) this.corpi.instanceColor.needsUpdate = true;
  }

  /** posizione disegnata adesso (per il tocco e per seguire la persona scelta) */
  posizione(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const v = this.voci.get(id);
    if (!v) return null;
    const t = Math.min(1, (performance.now() - this.tMsg) / 200);
    return out.set(v.px + (v.x - v.px) * t, v.py + (v.y - v.py) * t, v.pz + (v.z - v.pz) * t);
  }

  /** la persona più vicina al punto dello schermo (pixel), entro `raggio` pixel */
  tocca(sx: number, sy: number, camera: THREE.Camera, w: number, h: number, raggio = 28): number | null {
    let best: number | null = null, bd = raggio * raggio;
    const v3 = new THREE.Vector3();
    for (const id of this.ordine) {
      if (!this.posizione(id, v3)) continue;
      v3.y += 0.9; v3.project(camera);
      if (v3.z > 1) continue;
      const dx = (v3.x * 0.5 + 0.5) * w - sx, dy = (-v3.y * 0.5 + 0.5) * h - sy, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }

  evidenzia(id: number | null) { this.sel = id; }

  aggiorna() {
    const n = Math.min(this.ordine.length, this.max);
    let nc = 0;
    for (let i = 0; i < n; i++) {
      const id = this.ordine[i], v = this.voci.get(id)!;
      this.posizione(id, this.p);
      const k = SCALA[v.tipo] ?? 1;
      this.q.setFromAxisAngle(this.su, v.dir); this.s.set(k, k, k);
      this.m.compose(this.p, this.q, this.s);
      this.corpi.setMatrixAt(i, this.m); this.teste.setMatrixAt(i, this.m);
      if (v.stato === 4) this.carichi.setMatrixAt(nc++, this.m);
    }
    for (const im of [this.corpi, this.teste]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
    this.carichi.count = nc; this.carichi.instanceMatrix.needsUpdate = true;
    const ok = this.sel !== null && this.posizione(this.sel, this.p);
    this.anello.visible = !!ok;
    if (ok) this.anello.position.set(this.p.x, this.p.y + 0.06, this.p.z);
  }

  dispose() {
    this.group.removeFromParent();
    for (const im of [this.corpi, this.teste, this.carichi]) { im.geometry.dispose(); (im.material as THREE.Material).dispose(); }
    this.anello.geometry.dispose(); (this.anello.material as THREE.Material).dispose();
  }
}
