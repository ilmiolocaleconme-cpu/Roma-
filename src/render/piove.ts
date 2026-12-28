// La pioggia che si vede: strisce sottili in una scatola che segue la telecamera, mosse tutte dallo shader (una chiamata, niente conti per goccia).
import * as THREE from "three";

export class Piove {
  readonly mesh: THREE.LineSegments; private preso = false;
  private u = { uT: { value: 0 }, uForza: { value: 0 }, uLato: { value: 60 }, uTinta: { value: new THREE.Color() }, uGiu: { value: new THREE.Vector3(2.2, -13, 0.8) }, uCoda: { value: 0.055 } };
  constructor(n: number) {
    const p = new Float32Array(n * 6), c = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const a = Math.random(), b = Math.random(), d = Math.random(); for (let k = 0; k < 2; k++) { p.set([a, b, d], i * 6 + k * 3); c[i * 2 + k] = k; } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("coda", new THREE.BufferAttribute(c, 1));
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: /* glsl */ `attribute float coda; uniform float uT, uLato, uCoda; uniform vec3 uGiu; varying float vA;
void main() {
  float v = 0.8 + 0.4 * fract(position.x * 37.0); // gocce più e meno veloci
  vec3 scatola = vec3(uLato, uLato * 0.8, uLato), giu = uGiu;
  vec3 q = mod(position * scatola + giu * v * uT - cameraPosition, scatola) - scatola * 0.5;
  float d = length(q); vA = (1.0 - smoothstep(0.25, 0.5, d / uLato)) * smoothstep(1.5, 5.0, d) * (1.0 - coda * 0.8);
  gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + q - giu * (uCoda * coda * uLato / 60.0), 1.0);
}`,
      fragmentShader: /* glsl */ `uniform float uForza; uniform vec3 uTinta; varying float vA;
void main() { gl_FragColor = vec4(uTinta, vA * uForza); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; this.mesh.visible = false;
  }
  /** nubi 0..1, dist = distanza della vista: da molto in alto la pioggia non si vede più, resta il cielo coperto */
  update(t: number, nubi: number, luce: number, dist: number, burrasca = 0) {
    const f = nubi * (1 - THREE.MathUtils.smoothstep(dist, 1200, 2600)); this.mesh.visible = f > 0.02; if (!this.mesh.visible) return;
    this.u.uT.value = t % 3600; this.u.uForza.value = (0.62 + 0.3 * burrasca) * f;
    // stesso numero di gocce: col temporale sono più lunghe e oblique. Il verso cambia solo a pioggia ferma: cambiarlo in corsa farebbe saltare le gocce
    if (f < 0.06 || !this.preso) { this.preso = true; this.u.uGiu.value.set(burrasca > 0.05 ? 6.5 : 2.2, burrasca > 0.05 ? -15 : -13, burrasca > 0.05 ? 2.4 : 0.8); }
    this.u.uCoda.value = 0.055 + 0.03 * burrasca; this.u.uLato.value = THREE.MathUtils.clamp(dist * 0.35, 50, 160);
    const l = 0.16 + 0.62 * luce; this.u.uTinta.value.setRGB(l * 0.92, l * 0.97, l * 1.05);
  }
}
