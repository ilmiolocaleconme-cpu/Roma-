// Luce e aria della scena: cielo fisico, luce ambiente presa dal cielo, sole con ombre che segue
// il punto osservato, nebbia del colore dell'orizzonte, tone mapping. Nessuna regola di gioco qui.
import * as THREE from "three";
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

  private ombraChiave = "";
  private ombraTempo = 0;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.75;
    renderer.shadowMap.enabled = true;
    if (telefono) ombreLeggere();
    // telefono: mappa delle ombre in cache, si ridisegna solo se la vista si sposta o ogni mezzo secondo (cose che si muovono)
    renderer.shadowMap.autoUpdate = !telefono;
    renderer.shadowMap.type = telefono ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; // morbide costano troppo sul telefono

    this.sky = new Sky();
    this.sky.scale.setScalar(4000); // la scatola segue la telecamera e resta dentro il piano lontano (6000 m)
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 0.9; // per ultimo fra le cose piene: si calcola solo dove il cielo si vede davvero
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3; u.rayleigh.value = 2; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    // cielo che si vede: meno abbagliante e velato all'orizzonte, dello stesso colore della foschia. La luce ambiente usa il cielo intero.
    this.sky.material.fragmentShader = "uniform vec3 uFoschia;\n" + this.sky.material.fragmentShader.replace("gl_FragColor = vec4( retColor, 1.0 );",
      `float alto = normalize( vWorldPosition - cameraPosition ).y;
      vec3 cielo = min( retColor * vec3( 0.50, 0.56, 0.66 ), vec3( 3.0 ) );
      gl_FragColor = vec4( mix( uFoschia * clamp( dot( cielo, vec3( 0.33 ) ) * 1.9, 0.0, 1.0 ), cielo, smoothstep( 0.0, 0.22, alto ) ), 1.0 );`);
    this.sky.material.uniforms.uFoschia = { value: this.foschia };
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xdfe8f0, 0x4a3c2a, 0.35); // per i materiali che non leggono la luce del cielo
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
    this.sun.castShadow = true;
    const sz = telefono ? 1024 : 2048;
    this.sun.shadow.mapSize.set(sz, sz);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);

    scene.fog = new THREE.Fog(0xb4c3cc, 1100, 8500);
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
    this.sun.color.setRGB(1, 0.94 - 0.2 * low, 0.84 - 0.35 * low);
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
    this.sun.intensity = 2.6 * l;
    this.hemi.intensity = 0.35 * (0.3 + 0.7 * l);
    this.hemi.color.setRGB(0.55 + 0.32 * l, 0.62 + 0.29 * l, 0.8 + 0.14 * l); // di notte più azzurra
    this.scene.environmentIntensity = 0.6 * (0.12 + 0.88 * l);
    this.ambiente.value.setRGB(0.45, 0.58, 0.68).multiplyScalar((0.05 + 0.95 * l) * (0.3 + 0.7 * Math.min(1, Math.max(0, elev / 30)))); // tarato sul terreno disegnato col cielo intero
    (this.scene.fog as THREE.Fog).color.copy(this.foschia).multiplyScalar(0.04 + 0.96 * l); // di notte la foschia non brilla
  }

  get ombre() { return this._ombre; }
  set ombre(v: boolean) {
    this._ombre = v;
    this.sun.castShadow = v; // senza ombre la luce resta; i materiali si ricompilano da soli
  }

  /** da chiamare a ogni fotogramma: il cielo segue la telecamera, le ombre coprono ciò che si guarda */
  update(target: THREE.Vector3, dist: number) {
    this.sky.position.copy(this.camera.position);
    // salendo oltre i 3 km la foschia si allontana, sennò coprirebbe la terra sotto (poi subentra carta.ts)
    const f = this.scene.fog as THREE.Fog, k = Math.max(1, dist / 3000); f.near = 1100 * k; f.far = 8500 * k;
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
    this.sun.position.set(tx, target.y, tz).addScaledVector(this.sunDir, half + 700);
    if (!this.renderer.shadowMap.autoUpdate) {
      const chiave = `${tx.toFixed(1)},${tz.toFixed(1)},${half},${this.sunDir.x.toFixed(3)},${this.sunDir.y.toFixed(3)}`;
      const ora = performance.now();
      if (chiave !== this.ombraChiave || ora - this.ombraTempo > 500) {
        this.ombraChiave = chiave; this.ombraTempo = ora; this.renderer.shadowMap.needsUpdate = true;
      }
    }
  }
}
