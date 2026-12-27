// Luce e aria della scena: cielo fisico, luce ambiente presa dal cielo, sole con ombre che segue
// il punto osservato, nebbia del colore dell'orizzonte, tone mapping. Nessuna regola di gioco qui.
import * as THREE from "three";
import { Piove } from "./piove";
import { FUOCHI_U } from "./fuochi_shader";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { albaTramonto, luce, type GiornoDati } from "../core/giorno";

/** telefono o tablet: schermo piccolo o puntatore a dito */
export const telefono = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 820;

/**
 * Ombre sul telefono: 4 letture sfumate invece delle 17 di PCFShadowMap. Le legge ogni pixel di terreno, quindi contano
 * più del numero di alberi. Va chiamata prima che si compili qualunque materiale.
 */
function ombreLeggere() {
  const C = THREE.ShaderChunk as Record<string, string>, s = C.shadowmap_pars_fragment;
  const a = s.indexOf("#if defined( SHADOWMAP_TYPE_PCF )"), b = s.indexOf("#elif defined( SHADOWMAP_TYPE_PCF_SOFT )");
  if (a < 0 || b < a) return; // versione di three diversa: restano le ombre normali
  C.shadowmap_pars_fragment = s.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF )
      vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
      vec2 uv = shadowCoord.xy - 0.5 * texelSize, f = fract( uv * shadowMapSize );
      uv = ( floor( uv * shadowMapSize ) + 0.5 ) * texelSize;
      shadow = mix(
        mix( texture2DCompare( shadowMap, uv, shadowCoord.z ), texture2DCompare( shadowMap, uv + vec2( texelSize.x, 0.0 ), shadowCoord.z ), f.x ),
        mix( texture2DCompare( shadowMap, uv + vec2( 0.0, texelSize.y ), shadowCoord.z ), texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ), f.x ), f.y );
    ` + s.slice(b);
}

/** quanto rischiara la luna (il sole a picco è 2,6) e sotto che luce del giorno prende il posto del sole [scelta di disegno] */
const LUNA = 1.5, CAMBIO = 0.12;
/** cielo di notte: blu, più chiaro verso l'orizzonte, con stelle e luna piena col suo alone */
const CIELO_NOTTE = /* glsl */ `uniform vec3 uFoschia, uGrigio; uniform float uNotte, uNubi; uniform vec3 uLuna;
vec3 cieloNotte( vec3 d ) {
  vec3 c = mix( vec3( 0.0120, 0.0180, 0.0360 ), vec3( 0.0035, 0.0060, 0.0160 ), smoothstep( 0.0, 0.5, d.y ) );
  vec3 g = floor( d * 130.0 ), f = fract( d * 130.0 ) - 0.5;
  float s = fract( sin( dot( g, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.55 );
  c += vec3( 0.80, 0.88, 1.0 ) * smoothstep( 0.9965, 1.0, s ) * smoothstep( 0.45, 0.10, length( f ) ) * smoothstep( 0.02, 0.25, d.y ) * 0.8;
  float m = dot( d, uLuna );
  c += vec3( 0.95, 0.96, 0.90 ) * smoothstep( 0.99972, 0.99982, m ) * 1.6;
  return c + vec3( 0.30, 0.38, 0.55 ) * ( pow( max( m, 0.0 ), 900.0 ) * 0.30 + pow( max( m, 0.0 ), 40.0 ) * 0.035 );
}
`;

export class Scena {
  readonly sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private sky: Sky;
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private sunDir = new THREE.Vector3();
  /** colore dell'aria lontana, condiviso da nebbia e cielo basso */
  private foschia = new THREE.Color(0.5, 0.6, 0.68);
  private _ombre = true;

  /** da dove viene la luce che fa ombra: il sole, o di notte la luna */
  private luceDir = new THREE.Vector3(0, 1, 0);
  /** verso della luce che fa ombra adesso (sole o luna) */
  get versoLuce(): THREE.Vector3 { return this.luceDir; }
  private lunaDir = new THREE.Vector3(0, 0.7, 0.7);
  private notte = { value: 0 };
  private coloreSole = new THREE.Color();

  private ombraChiave = "";
  private ombraTempo = 0; private ombraDove = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.75;
    renderer.shadowMap.enabled = true;
    if (telefono) ombreLeggere();
    // telefono: mappa delle ombre in cache, si ridisegna solo se la vista si sposta o ogni mezzo secondo (cose che si muovono)
    renderer.shadowMap.autoUpdate = !telefono;
    renderer.shadowMap.type = telefono ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; // morbide costano troppo sul telefono

    scene.fog = new THREE.Fog(0xb4c3cc, 1100, 8500);
    this.sky = new Sky();
    this.sky.scale.setScalar(4000); // la scatola segue la telecamera e resta dentro il piano lontano (6000 m)
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 0.9; // per ultimo fra le cose piene: si calcola solo dove il cielo si vede davvero
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3; u.rayleigh.value = 2; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    // cielo che si vede: meno abbagliante e velato all'orizzonte, dello stesso colore della foschia. La luce ambiente usa il cielo intero.
    this.sky.material.fragmentShader = CIELO_NOTTE + this.sky.material.fragmentShader.replace("gl_FragColor = vec4( retColor, 1.0 );",
      `float alto = normalize( vWorldPosition - cameraPosition ).y;
      vec3 cielo = min( retColor * vec3( 0.50, 0.56, 0.66 ), vec3( 3.0 ) );
      gl_FragColor = vec4( mix( uFoschia * clamp( dot( cielo, vec3( 0.33 ) ) * 1.9, 0.0, 1.0 ), cielo, smoothstep( 0.0, 0.22, alto ) ), 1.0 );
      if ( uNotte > 0.0 ) gl_FragColor.rgb += cieloNotte( normalize( vWorldPosition - cameraPosition ) ) * uNotte;
      if ( uNubi > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, uGrigio * ( 1.0 - 0.18 * smoothstep( 0.0, 0.4, alto ) ), min( 1.0, uNubi * 1.25 ) );`);
    Object.assign(this.sky.material.uniforms, { uNubi: this.nubiU, uGrigio: { value: (this.scene.fog as THREE.Fog).color }, uFoschia: { value: this.foschia }, uNotte: this.notte, uLuna: { value: this.lunaDir } });
    scene.add(this.sky, this.piove.mesh);

    this.hemi = new THREE.HemisphereLight(0xdfe8f0, 0x4a3c2a, 0.35); // per i materiali che non leggono la luce del cielo
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
    this.sun.castShadow = true;
    const sz = telefono ? 1024 : 2048;
    this.sun.shadow.mapSize.set(sz, sz);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.setSole(38, 215);
  }

  /** altezza del sole sull'orizzonte e direzione (gradi, 0 = nord, in senso orario) */
  setSole(elev: number, azim: number) {
    const phi = THREE.MathUtils.degToRad(90 - elev), theta = THREE.MathUtils.degToRad(azim);
    // nord = -z nella scena, est = +x
    this.sunDir.setFromSphericalCoords(1, phi, Math.PI - theta);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    const low = Math.max(0, 1 - elev / 40);
    this.sun.color.copy(this.coloreSole.setRGB(1, 0.94 - 0.2 * low, 0.84 - 0.35 * low));
    this.luceDir.copy(this.sunDir);
    // luce ambiente = il cielo stesso, calcolato una volta (non a ogni fotogramma)
    const solo = new THREE.Scene();
    const s2 = new Sky(); s2.scale.setScalar(1000);
    for (const k of Object.keys(s2.material.uniforms)) s2.material.uniforms[k].value = this.sky.material.uniforms[k].value;
    solo.add(s2);
    this.env?.dispose();
    this.env = this.pmrem.fromScene(solo, 0, 0.1, 2000);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.6;
    s2.geometry.dispose(); s2.material.dispose();
  }

  private elevFatta = NaN;
  /**
   * Giorno e notte (thread casa): il sole sorge a est e tramonta a ovest secondo l'ora della giornata simbolica.
   * La luce ambiente (costosa) si ricalcola solo quando il sole si sposta di 6 gradi; di notte resta una luce fioca da luna.
   */
  /** luce del giorno 0 (notte fonda) .. 1 (pieno giorno): la usano i fuochi per sapere quanto si vedono */
  luceGiorno = 1;
  /** quanto è coperto il cielo, 0..1: ci arriva piano verso `copre`, che segue la pioggia del giorno */
  private nubi = 0; private copre = 0; private nubiU = { value: 0 }; private soleBase = 2.6; private foschiaOra = new THREE.Color(); private piove = new Piove(telefono ? 4500 : 8000);
  pioggia(mm: number) { this.copre = mm > 0 ? Math.min(1, 0.55 + mm / 40) : 0; }
  /** luce del cielo per i materiali semplici del telefono, che non leggono la mappa del cielo */
  readonly ambiente = { value: new THREE.Color(0.45, 0.58, 0.68) };
  cielo(ora: number, giornoAnno: number, D: GiornoDati) {
    const { alba, tramonto } = albaTramonto(giornoAnno, D), l = luce(ora, giornoAnno, D);
    const decl = 23.44 * Math.sin((2 * Math.PI * (284 + giornoAnno + 1)) / 365), max = 90 - D.latitudine + decl;
    const f = (ora - alba) / (tramonto - alba);
    const elev = f > 0 && f < 1 ? Math.max(2, max * Math.sin(Math.PI * f)) : -8;
    const azim = f <= 0 ? 90 : f >= 1 ? 270 : 90 + 180 * f;
    const q = Math.round(elev / 6) * 6;
    if (q !== this.elevFatta) { this.elevFatta = q; this.setSole(q, Math.round(azim / 10) * 10); }
    this.luceGiorno = l;
    const n = 1 - l, luna = l < CAMBIO;
    if (luna) {
      // luna piena: sorge al tramonto, passa alta e cala all'alba; a scatti come il sole, per non rifare le ombre di continuo
      const g = Math.min(1, Math.max(0, (((ora - tramonto + 24) % 24) / (24 - (tramonto - alba)))));
      const e = Math.round(Math.max(24, 52 * Math.sin(Math.PI * g)) / 4) * 4, a = Math.round((90 + 180 * g) / 10) * 10;
      this.lunaDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - e), Math.PI - THREE.MathUtils.degToRad(a));
    }
    if (luna) this.sun.color.setRGB(0.36, 0.58, 1); else this.sun.color.copy(this.coloreSole);
    this.luceDir.copy(luna ? this.lunaDir : this.sunDir);
    // il passaggio fra sole e luna avviene quando tutti e due sono spenti: niente scatto delle ombre
    this.soleBase = luna ? LUNA * (1 - l / CAMBIO) : (2.6 * (l - CAMBIO)) / (1 - CAMBIO);
    this.notte.value = n * n;
    // di notte poca luce azzurra dappertutto: si riconoscono case, gente e strade, e i fuochi restano la cosa più chiara
    this.hemi.intensity = 0.35 * l + 0.85 * n;
    this.hemi.color.setRGB(0.87 * l + 0.24 * n, 0.91 * l + 0.44 * n, 0.94 * l + n);
    this.scene.environmentIntensity = 0.6 * (0.12 + 0.88 * l);
    const g = 0.95 * l * (0.3 + 0.7 * Math.min(1, Math.max(0, elev / 30))); // tarato sul terreno disegnato col cielo intero
    this.ambiente.value.setRGB(0.45 * g + 0.035 * n, 0.58 * g + 0.075 * n, 0.68 * g + 0.21 * n);
    FUOCHI_U.uCielo.value.setRGB(l + 0.09 * n, l + 0.18 * n, l + 0.55 * n); // luce finta del cielo nei materiali semplici del telefono
    const fo = this.foschia; this.foschiaOra.setRGB(fo.r * l + 0.045 * n, fo.g * l + 0.062 * n, fo.b * l + 0.105 * n); // foschia blu, senza brillare
  }

  get ombre() { return this._ombre; }
  set ombre(v: boolean) {
    this._ombre = v;
    this.sun.castShadow = v; // senza ombre la luce resta; i materiali si ricompilano da soli
  }

  /** da chiamare a ogni fotogramma: il cielo segue la telecamera, le ombre coprono ciò che si guarda */
  update(target: THREE.Vector3, dist: number, tempo = 0, dt = 0) {
    this.nubi += (this.copre - this.nubi) * Math.min(1, dt * 0.8); const nu = this.nubiU.value = this.nubi < 0.004 ? 0 : this.nubi;
    this.sun.intensity = this.soleBase * (1 - 0.72 * nu);
    this.renderer.toneMappingExposure = 0.75 * (1 - 0.24 * nu); // boschi e acqua non leggono tutti il sole: si abbassa la luce di tutto
    const gr = (this.foschiaOra.r + this.foschiaOra.g + this.foschiaOra.b) * 0.29, fc = (this.scene.fog as THREE.Fog).color; fc.copy(this.foschiaOra); fc.r += (gr * 0.93 - fc.r) * nu; fc.g += (gr * 0.98 - fc.g) * nu; fc.b += (gr * 1.05 - fc.b) * nu;
    this.piove.update(tempo, nu, this.luceGiorno, dist);
    this.sky.position.copy(this.camera.position);
    // salendo oltre i 3 km la foschia si allontana, sennò coprirebbe la terra sotto (poi subentra carta.ts)
    const f = this.scene.fog as THREE.Fog, k = Math.max(1, dist / 3000); f.near = 1100 * k * (1 - 0.6 * nu); f.far = 8500 * k * (1 - 0.3 * nu);
    // riquadro delle ombre proporzionato alla distanza: dettaglio fine da vicino, colline intere da lontano
    const half = THREE.MathUtils.clamp(dist * 0.9, 40, 1100);
    const c = this.sun.shadow.camera;
    if (c.right !== half) {
      c.left = -half; c.right = half; c.top = half; c.bottom = -half;
      c.near = 1; c.far = half * 2 + 1500;
      c.updateProjectionMatrix();
      this.sun.shadow.normalBias = 0.3 + half / 400;
    }
    // il centro scatta a passi di un texel: le ombre non tremolano quando si sposta la vista
    const texel = (2 * half) / this.sun.shadow.mapSize.x;
    const tx = Math.round(target.x / texel) * texel, tz = Math.round(target.z / texel) * texel;
    this.sun.target.position.set(tx, target.y, tz);
    this.sun.position.set(tx, target.y, tz).addScaledVector(this.luceDir, half + 700);
    if (!this.renderer.shadowMap.autoUpdate) {
      const chiave = `${tx.toFixed(1)},${tz.toFixed(1)},${half},${this.luceDir.x.toFixed(3)},${this.luceDir.y.toFixed(3)}`;
      const ora = performance.now();
      // vista in movimento: al massimo 10 volte al secondo. Fra una e l'altra mappa e matrice restano quelle vecchie insieme, quindi le ombre
      // stanno ferme al loro posto; conta solo che il riquadro copra ancora ciò che si guarda
      const via = Math.hypot(tx - this.ombraDove.x, tz - this.ombraDove.y) > half * 0.25 || half !== this.ombraDove.z;
      if ((chiave !== this.ombraChiave && (ora - this.ombraTempo > 100 || (via && ora - this.ombraTempo > 40))) || ora - this.ombraTempo > 500) {
        this.ombraChiave = chiave; this.ombraDove.set(tx, tz, half); this.ombraTempo = ora; this.renderer.shadowMap.needsUpdate = true;
      }
    }
  }
}
