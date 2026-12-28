// Nuvole, stelle, luna e fulmini: solo disegno. Le nuvole stanno nello shader del cielo (si pagano solo dove il cielo si vede);
// la loro ombra a terra è una lettura per vertice, nessuna per pixel. Il fulmine è una figura sola e illumina alzando l'esposizione:
// niente luci né ombre in più.
import * as THREE from "three";

const N = 256;
/** rumore a nuvola che si ripete senza giunture: rosso = nuvole, verde = sfilacci */
export function rumoreNuvole(): Uint8Array {
  const d = new Uint8Array(N * N * 4), h = (x: number, y: number, k: number) => { let v = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1442695041); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
  const f = (x: number, y: number, p: number, k: number) => { const u = (x / N) * p, v = (y / N) * p, a = Math.floor(u), b = Math.floor(v), s = u - a, t = v - b, S = s * s * (3 - 2 * s), T = t * t * (3 - 2 * t), q = (i: number, j: number) => h(((a + i) % p + p) % p, ((b + j) % p + p) % p, k); return (q(0, 0) * (1 - S) + q(1, 0) * S) * (1 - T) + (q(0, 1) * (1 - S) + q(1, 1) * S) * T; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4; let a = 0, b = 0, w = 0.5, s = 0;
    for (let k = 0, p = 4; k < 5; k++, p *= 2, w *= 0.5) { a += (1 - Math.abs(2 * f(x, y, p, k) - 1) * (k > 1 ? 1 : 0.55)) * w; b += f(x, y, p * 2, k + 9) * w; s += w; }
    d[o] = Math.max(0, Math.min(255, ((a / s - 0.5) / 0.45) * 255)); d[o + 1] = (b / s) * 255; d[o + 2] = 0; d[o + 3] = 255;
  }
  return d;
}
/** condivisi da cielo, terreno e alberi */
export const NUVOLE_U = {
  uNubiT: { value: (() => { const t = new THREE.DataTexture(rumoreNuvole(), N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })() as THREE.Texture },
  /** x, y = quanto si sono spostate (ripetizioni); z = soglia della nuvola; w = forza dell'ombra a terra */
  uNubiO: { value: new THREE.Vector4(0, 0, 0.8, 0) },
  /** quanto il vento piega gli alberi: 1 calmo, di più col temporale */
  uRaffica: { value: 1 },
  /** ombra delle nuvole nel punto guardato, per gli alberi vicini */
  uOmbraQui: { value: 1 },
};
/** la stessa ombra di GLSL_OMBRA_NUBI, calcolata qui una volta per fotogramma */
export function ombraQui(x: number, z: number): number {
  const O = NUVOLE_U.uNubiO.value; if (O.w <= 0) return 1; const d = (NUVOLE_U.uNubiT.value.image as { data: Uint8Array }).data, r = (v: number) => Math.floor((v - Math.floor(v)) * N) % N;
  return 1 - O.w * THREE.MathUtils.smoothstep(d[(r(z / 2600 + O.y) * N + r(x / 2600 + O.x)) * 4] / 255, O.z - 0.06, O.z + 0.16);
}
/** ombra delle nuvole in un punto (metri di scena), 1 = sole pieno. Solo nei vertex shader */
export const GLSL_OMBRA_NUBI = /* glsl */ `
uniform sampler2D uNubiT; uniform vec4 uNubiO;
float ombraNubi(vec2 p) { return uNubiO.w <= 0.0 ? 1.0 : 1.0 - uNubiO.w * smoothstep(uNubiO.z - 0.06, uNubiO.z + 0.16, texture2DLodEXT(uNubiT, p / 2600.0 + uNubiO.xy, 1.0).r); }`.replace("texture2DLodEXT", "textureLod");

/** cielo di notte e nuvole, per il fragment shader del cielo */
export const GLSL_CIELO = /* glsl */ `uniform vec3 uFoschia, uGrigio, uLuna, uLunaLato, uNuvLuce, uNuvBuio, uLampoDir; uniform float uNotte, uNubi, uFase, uLampo, uOra; uniform vec4 uNubiO; uniform sampler2D uNubiT; uniform mat3 uVolta;
float caso3( vec3 g ) { return fract( sin( dot( g, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.55 ); }
vec3 cieloNotte( vec3 d ) {
  vec3 c = mix( vec3( 0.0120, 0.0180, 0.0360 ), vec3( 0.0035, 0.0060, 0.0160 ), smoothstep( 0.0, 0.5, d.y ) );
  float velo = smoothstep( 0.02, 0.25, d.y );
  vec3 v = uVolta * d; // la volta gira attorno alla stella polare
  for ( int k = 0; k < 2; k ++ ) { // stelle: poche grandi, molte piccole; ognuna col suo colore e il suo tremolio
    float p = k == 0 ? 60.0 : 150.0; vec3 g = floor( v * p ), f = fract( v * p ) - 0.5; float s = caso3( g + float( k ) * 7.0 );
    float q = smoothstep( k == 0 ? 0.9900 : 0.9780, 1.0, s ), t = caso3( g.zxy + 3.0 );
    c += mix( vec3( 1.0, 0.82, 0.62 ), vec3( 0.70, 0.83, 1.0 ), t ) * q * smoothstep( k == 0 ? 0.17 : 0.40, 0.03, length( f ) ) * velo * ( k == 0 ? 3.2 : 1.5 ) * ( 0.78 + 0.22 * sin( uOra * ( 2.0 + 5.0 * t ) + s * 6000.0 ) );
  }
  float fascia = dot( v, vec3( 0.46, 0.38, 0.80 ) ); // Via Lattea
  c += vec3( 0.042, 0.046, 0.066 ) * exp( - fascia * fascia * 22.0 ) * ( 0.35 + 1.1 * texture2D( uNubiT, v.xy * 0.9 + v.z * 0.3 ).g ) * velo;
  float m = dot( d, uLuna ), chiaro = 0.5 - 0.5 * cos( uFase * 6.28318 );
  if ( m > 0.9990 && uLuna.y > 0.0 ) { // disco: la parte illuminata guarda il sole, il resto si intravede appena
    vec2 l = vec2( dot( d, uLunaLato ), dot( d, cross( uLuna, uLunaLato ) ) ) / 0.0245; float r = dot( l, l );
    if ( r < 1.0 ) {
      float a = uFase * 6.28318, luce = smoothstep( - 0.04, 0.12, dot( vec3( l, sqrt( 1.0 - r ) ), vec3( sin( a ), 0.0, - cos( a ) ) ) ), bordo = smoothstep( 1.0, 0.90, r );
      float mari = smoothstep( 0.40, 0.62, texture2D( uNubiT, l * 0.13 + 0.31 ).g );
      c = mix( c, vec3( 0.95, 0.94, 0.86 ) * ( 1.45 - 0.55 * mari ) * luce + vec3( 0.020, 0.026, 0.040 ), bordo );
    }
  }
  if ( uLuna.y > 0.0 ) c += vec3( 0.30, 0.38, 0.55 ) * chiaro * ( pow( max( m, 0.0 ), 900.0 ) * 0.22 + pow( max( m, 0.0 ), 40.0 ) * 0.035 );
  return c;
}
vec3 conNuvole( vec3 c, vec3 d ) {
  float alto = max( d.y, 0.0 ); if ( alto < 0.012 || uNubiO.z > 0.99 ) return c;
  vec2 p = d.xz / ( alto + 0.14 ) * 0.16; vec4 a = texture2D( uNubiT, p + uNubiO.xy ), b = texture2D( uNubiT, p * 3.1 + uNubiO.xy * 2.3 );
  float n = a.r * 0.72 + b.r * 0.16 + b.g * 0.12, spessa = smoothstep( uNubiO.z - 0.01, uNubiO.z + 0.13, n ), v = spessa * smoothstep( 0.012, 0.13, alto );
  vec3 nuvola = mix( uNuvLuce, uNuvBuio, clamp( ( n - uNubiO.z ) * 2.9 + 0.05 - ( b.r - 0.5 ) * 0.7, 0.0, 1.0 ) );
  nuvola += vec3( 0.62, 0.72, 1.0 ) * uLampo * ( 0.10 + 0.9 * pow( max( dot( d, uLampoDir ), 0.0 ), 9.0 ) ) * ( 0.4 + b.r );
  return mix( c, nuvola, v * 0.94 );
}
`;

/** quanto è forte il lampo a `t` secondi dal colpo: due bagliori, poi buio. Con le animazioni ridotte uno solo, lento e debole */
export function lampo(t: number, calmo = false): number {
  if (t < 0 || t > 1.1) return 0; if (calmo) return 0.25 * Math.sin(Math.min(1, t / 1.1) * Math.PI);
  return Math.min(1, Math.exp(-t * 11) + (t > 0.17 ? 0.6 * Math.exp(-(t - 0.17) * 6) : 0));
}
/** almeno questi secondi fra due lampi: mai tre bagliori al secondo, anche a tempo accelerato */
export const PAUSA_LAMPO = 1.4;

export class Fulmini {
  readonly mesh: THREE.Mesh; private g = new THREE.BufferGeometry(); private u = { uA: { value: 0 } }; private t = 9; private ultimo = -9; private adesso = 0;
  private calmo = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** quanto illumina il lampo adesso, 0..1, e da che parte sta */
  luce = 0; readonly verso = new THREE.Vector3(0, 0.3, 1);
  constructor() {
    this.mesh = new THREE.Mesh(this.g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u, blending: THREE.AdditiveBlending,
      vertexShader: "attribute float lato; varying float vL; void main() { vL = lato; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying float vL; uniform float uA; void main() { float r = 1.0 - abs(vL); gl_FragColor = vec4(mix(vec3(0.35, 0.45, 1.0), vec3(1.0), smoothstep(0.55, 0.75, r)), min(1.0, smoothstep(0.62, 0.78, r) + 0.40 * r * r * r) * uA); }" }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; this.mesh.visible = false;
  }
  /** cade un fulmine in (x, y, z) metri di scena; falso = troppo vicino al precedente, si salta */
  colpo(x: number, y: number, z: number, cam: THREE.Vector3): boolean {
    if (this.adesso - this.ultimo < PAUSA_LAMPO) return false; this.ultimo = this.adesso; this.t = 0;
    const dx = x - cam.x, dz = z - cam.z, d = Math.max(60, Math.hypot(dx, dz)), rx = -dz / d, rz = dx / d, P: number[] = [], L: number[] = [], I: number[] = [];
    this.verso.set(dx / d, 0.35, dz / d).normalize();
    const largo = Math.min(26, 0.8 + d * 0.012), ramo = (px: number, py: number, fino: number, w: number, dev: number, n: number, figli: boolean) => {
      let u = px, v = py; const base = P.length / 3, passo = (fino - py) / n;
      for (let i = 0; i <= n; i++) {
        const k = w * (figli ? 1 : 1 - i / (n + 0.2)), pu = i === n - 1 && figli ? -u : (Math.random() - 0.5) * 52 + dev, q = Math.hypot(pu, passo), nx = -passo / q, ny = pu / q; for (const s of [-1, 0, 1]) { P.push(x + rx * (u + s * k * nx), y + v + s * k * ny, z + rz * (u + s * k * nx)); L.push(s); }
        if (i) { const a = base + (i - 1) * 3; for (const s of [0, 1]) I.push(a + s, a + s + 1, a + s + 3, a + s + 1, a + s + 4, a + s + 3); }
        if (figli && i > 3 && i < n - 3 && Math.random() < 0.28) ramo(u, v, v + passo * (3 + Math.random() * 5), w * 0.5, (Math.random() < 0.5 ? -1 : 1) * 22, 5, false);
        u += pu; v += passo;
      }
    };
    ramo((Math.random() - 0.5) * 160, 950, 0, largo, 0, 22, true);
    this.g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); this.g.setAttribute("lato", new THREE.Float32BufferAttribute(L, 1)); this.g.setIndex(I); return true;
  }
  update(dt: number) {
    this.adesso += dt; this.t += dt; this.luce = lampo(this.t, this.calmo); const a = this.t < 0.5 ? Math.max(this.luce, 0.35 * (1 - this.t / 0.5)) : 0;
    this.mesh.visible = a > 0.01; this.u.uA.value = a;
  }
}
