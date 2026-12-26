// Ombra a terra di persone e animali: una macchia morbida sotto i piedi, allungata dalla parte opposta al sole.
// Sul telefono le figure non entrano nella mappa delle ombre (costa troppo) e sembravano sospese. Qui è una sola chiamata
// di disegno per tutti, due triangoli a testa, solo entro 90 m. Solo disegno.
import { usati } from "./istanze";
import * as THREE from "three";

const LONTANO = 90;
/** sole: da che parte cade l'ombra (x, z) già moltiplicato per la lunghezza (m d'ombra per m d'altezza), e quanto si vede 0..1. Lo aggiorna main.ts */
export const SOLE_A_TERRA = { x: 0, z: 0, forza: 1 };
/** dir = verso della luce che fa ombra (dal suolo verso il sole o la luna), luce = 0..1 */
export function soleATerra(dir: THREE.Vector3, luce: number) {
  const k = Math.min(1.5, 1 / Math.max(0.2, dir.y / Math.max(1e-3, Math.hypot(dir.x, dir.z)))), l = Math.hypot(dir.x, dir.z) || 1;
  SOLE_A_TERRA.x = (-dir.x / l) * k; SOLE_A_TERRA.z = (-dir.z / l) * k; SOLE_A_TERRA.forza = 0.35 + 0.65 * luce;
}

export class OmbreTerra {
  readonly mesh: THREE.InstancedMesh; private n = 0; private cx = 0; private cz = 0; private m = new THREE.Matrix4();
  constructor(private max: number) {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, uniforms: { uForza: { value: 1 } },
      vertexShader: "varying vec2 vP; varying float vL; void main() { vP = position.xz; vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); vL = 1.0 - smoothstep(55.0, 90.0, -p.z); gl_Position = projectionMatrix * p; }",
      fragmentShader: "varying vec2 vP; varying float vL; uniform float uForza; void main() { float r = 1.0 - smoothstep(0.15, 1.0, length(vP)); gl_FragColor = vec4(0.02, 0.025, 0.045, r * 0.52 * vL * uForza); }",
    });
    this.mesh = new THREE.InstancedMesh(g, mat, max); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 1;
  }
  inizia(camera: THREE.Camera) { this.n = 0; this.cx = camera.position.x; this.cz = camera.position.z; }
  /** lungo, largo = mezze misure dell'impronta (m); dir = verso del corpo; alto = altezza che fa ombra */
  metti(x: number, y: number, z: number, lungo: number, largo: number, dir: number, alto: number) {
    if (this.n >= this.max || Math.abs(x - this.cx) > LONTANO || Math.abs(z - this.cz) > LONTANO) return;
    const S = SOLE_A_TERRA, ox = S.x * alto * 0.36, oz = S.z * alto * 0.36, c = Math.cos(dir), s = Math.sin(dir);
    // ellisse che copre l'impronta girata e si allunga lungo l'ombra: somma delle due forme (matrici simmetriche)
    const a = lungo * lungo * c * c + largo * largo * s * s + ox * ox, b = (lungo * lungo - largo * largo) * c * s + ox * oz, d = lungo * lungo * s * s + largo * largo * c * c + oz * oz;
    const det = Math.sqrt(Math.max(1e-9, a * d - b * b)), t = Math.sqrt(a + d + 2 * det);
    this.m.set((a + det) / t, 0, b / t, x + ox, 0, 1, 0, y + 0.045, b / t, 0, (d + det) / t, z + oz, 0, 0, 0, 1);
    this.mesh.setMatrixAt(this.n++, this.m);
  }
  fine() { this.mesh.count = this.n; usati(this.mesh.instanceMatrix, this.n); (this.mesh.material as THREE.ShaderMaterial).uniforms.uForza.value = SOLE_A_TERRA.forza; }
}
