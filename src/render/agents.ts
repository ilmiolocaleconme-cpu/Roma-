// Soldati della prova di folla: due chiamate di disegno (InstancedMesh), figure da ~40 triangoli.
// Le posizioni arrivano dal Worker 10 volte al secondo e vengono interpolate a ogni fotogramma.
import * as THREE from "three";

export class AgentsRenderer {
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private prev = new Float32Array(0);
  private cur = new Float32Array(0);
  private tCur = 0;
  private count = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3(1, 1, 1);
  private p = new THREE.Vector3();
  private yaw = new Float32Array(0);
  private up = new THREE.Vector3(0, 1, 0);

  constructor(max = 500) {
    // sagoma minima: tunica (tronco di cono) + testa; due clan, rosso e blu, ben distinti dal terreno verde
    const body = new THREE.CylinderGeometry(0.2, 0.32, 1.3, 6, 1);
    body.translate(0, 0.65, 0);
    const head = new THREE.IcosahedronGeometry(0.17, 0);
    head.translate(0, 1.5, 0);
    this.bodies = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial(), max);
    this.heads = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial({ color: 0xf2c9a0 }), max);
    for (const im of [this.bodies, this.heads]) { im.count = 0; im.frustumCulled = false; this.group.add(im); }
    const a = new THREE.Color(0xd8261c), b = new THREE.Color(0x1f5fd6);
    for (let i = 0; i < max; i++) this.bodies.setColorAt(i, i % 2 ? a : b);
  }

  setSnapshot(data: Float32Array, count: number, now: number) {
    this.prev = this.cur.length === data.length ? this.cur : data;
    this.cur = data; this.tCur = now; this.count = count;
    if (this.yaw.length !== count) this.yaw = new Float32Array(count);
  }

  update(now: number) {
    const n = Math.min(this.count, this.bodies.instanceMatrix.count);
    const t = Math.min(1, (now - this.tCur) / 100);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      this.p.set(
        this.prev[o] + (this.cur[o] - this.prev[o]) * t,
        this.prev[o + 1] + (this.cur[o + 1] - this.prev[o + 1]) * t + 0.1,
        this.prev[o + 2] + (this.cur[o + 2] - this.prev[o + 2]) * t,
      );
      const a = this.cur[o + 3];
      if (!Number.isNaN(a)) this.yaw[i] = a;
      this.q.setFromAxisAngle(this.up, this.yaw[i]);
      this.m.compose(this.p, this.q, this.s);
      this.bodies.setMatrixAt(i, this.m);
      this.heads.setMatrixAt(i, this.m);
    }
    for (const im of [this.bodies, this.heads]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
  }
}
