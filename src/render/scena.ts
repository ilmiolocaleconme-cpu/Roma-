// Luce e aria della scena: cielo fisico, luce ambiente presa dal cielo, sole con ombre che segue
// il punto osservato, nebbia del colore dell'orizzonte, tone mapping. Nessuna regola di gioco qui.
import * as THREE from "three";
import { Piove } from "./piove";
import { Fulmini, GLSL_CIELO, NUVOLE_U, ombraQui } from "./cielo";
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
  /** dov'è la luna in cielo (anche sotto l'orizzonte), verso ponente lungo la sua strada, fase 0..1 */
  private lunaVera = new THREE.Vector3(0, -1, 0); private lunaLato = new THREE.Vector3(1, 0, 0); private faseU = { value: 0.5 };
  private nuvLuce = new THREE.Color(1, 1, 1); private nuvBuio = new THREE.Color(0.5, 0.5, 0.55); private lampoU = { value: 0 }; private oraU = { value: 0 }; private volta = new THREE.Matrix3();
  readonly fulmini = new Fulmini();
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
    this.sky.material.fragmentShader = GLSL_CIELO + this.sky.material.fragmentShader.replace("void main() {", `void main() {
      vec3 verso = normalize( vWorldPosition - cameraPosition );
      if ( uNubi >= 0.8 || uNotte >= 0.995 ) { // coperto o notte piena: il cielo sereno dietro non si vede, non si calcola
        vec3 c = uNubi >= 0.8 ? vec3( 0.0 ) : cieloNotte( verso ); c = mix( c, uGrigio * ( 1.0 - 0.18 * smoothstep( 0.0, 0.4, verso.y ) ), min( 1.0, uNubi * 1.25 ) );
        gl_FragColor = vec4( conNuvole( c, verso ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        return;
      }`).replace("gl_FragColor = vec4( retColor, 1.0 );",
      `float alto = normalize( vWorldPosition - cameraPosition ).y;
      vec3 cielo = min( retColor * vec3( 0.50, 0.56, 0.66 ), vec3( 3.0 ) ) * ( 1.0 - uNotte );
      gl_FragColor = vec4( mix( uFoschia * clamp( dot( cielo, vec3( 0.33 ) ) * 1.9, 0.0, 1.0 ), cielo, smoothstep( 0.0, 0.22, alto ) ), 1.0 );
      if ( uNotte > 0.0 ) gl_FragColor.rgb += cieloNotte( normalize( vWorldPosition - cameraPosition ) ) * uNotte;
      if ( uNubi > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, uGrigio * ( 1.0 - 0.18 * smoothstep( 0.0, 0.4, alto ) ), min( 1.0, uNubi * 1.25 ) );
      gl_FragColor.rgb = conNuvole( gl_FragColor.rgb, normalize( vWorldPosition - cameraPosition ) );`);
    Object.assign(this.sky.material.uniforms, { uNubi: this.nubiU, uGrigio: { value: (this.scene.fog as THREE.Fog).color }, uFoschia: { value: this.foschia }, uNotte: this.notte, uLuna: { value: this.lunaVera }, uLunaLato: { value: this.lunaLato }, uFase: this.faseU, uNuvLuce: { value: this.nuvLuce }, uNuvBuio: { value: this.nuvBuio }, uLampo: this.lampoU, uLampoDir: { value: this.fulmini.verso }, uOra: this.oraU, uVolta: { value: this.volta }, uNubiO: NUVOLE_U.uNubiO, uNubiT: NUVOLE_U.uNubiT });
    scene.add(this.sky, this.piove.mesh, this.fulmini.mesh);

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

  private hemiBase = 0.35; private ambBase = new THREE.Color(0.45, 0.58, 0.68);
  private elevFatta = NaN; private m4 = new THREE.Matrix4(); private polo = new THREE.Vector3();
  /**
   * Giorno e notte (thread casa): il sole sorge a est e tramonta a ovest secondo l'ora della giornata simbolica.
   * La luce ambiente (costosa) si ricalcola solo quando il sole si sposta di 6 gradi; di notte resta una luce fioca da luna.
   */
  /** luce del giorno 0 (notte fonda) .. 1 (pieno giorno): la usano i fuochi per sapere quanto si vedono */
  luceGiorno = 1;
  /** quanto è coperto il cielo, 0..1: ci arriva piano verso `copre`, che segue la pioggia del giorno */
  private nubi = 0; private copre = 0; private nubiU = { value: 0 }; private soleBase = 2.6; private foschiaOra = new THREE.Color(); private piove = new Piove(telefono ? 4500 : 8000);
  pioggia(mm: number, nuvole = 0, temporale = false) { this.copre = mm > 0 ? Math.min(1, 0.55 + mm / 40) : 0; this.velo = nuvole; this.burrasca = temporale ? 1 : 0; }
  /** quanto è coperto (nuvole che si vedono) e quanto è forte il temporale: arrivano piano */
  private velo = 0; private veloOra = 0; private burrasca = 0; private burrascaOra = 0;
  /** cade un fulmine nel punto (metri di scena) */
  fulmine(x: number, y: number, z: number) { this.fulmini.colpo(x, y, z, this.camera.position); }
  /** luce del cielo per i materiali semplici del telefono, che non leggono la mappa del cielo */
  readonly ambiente = { value: new THREE.Color(0.45, 0.58, 0.68) };
  cielo(ora: number, giornoAnno: number, D: GiornoDati, fase = 0.5) {
    const { alba, tramonto } = albaTramonto(giornoAnno, D), l = luce(ora, giornoAnno, D);
    const decl = 23.44 * Math.sin((2 * Math.PI * (284 + giornoAnno + 1)) / 365), max = 90 - D.latitudine + decl;
    const f = (ora - alba) / (tramonto - alba);
    const elev = f > 0 && f < 1 ? Math.max(2, max * Math.sin(Math.PI * f)) : -8;
    const azim = f <= 0 ? 90 : f >= 1 ? 270 : 90 + 180 * f;
    const q = Math.round(elev / 6) * 6;
    if (q !== this.elevFatta) { this.elevFatta = q; this.setSole(q, Math.round(azim / 10) * 10); }
    this.luceGiorno = l;
    const n = 1 - l, luna = l < CAMBIO;
    // la luna vera: piena sorge al tramonto, nuova sta col sole; al primo quarto passa alta alla sera, all'ultimo verso l'alba
    const strada = (h: number, out: THREE.Vector3) => { const g = (((h - 12 - 24 * fase + 6 + 48) % 24) / 12), d = 23.44 * Math.sin((2 * Math.PI * (284 + giornoAnno + 1)) / 365 + 2 * Math.PI * fase); // 0 sorge, 1 tramonta
      return out.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - (90 - D.latitudine + d) * Math.sin(Math.PI * g)), Math.PI - THREE.MathUtils.degToRad(90 + 180 * g)); };
    strada(ora, this.lunaVera); strada(ora + 0.1, this.lunaLato); this.lunaLato.sub(this.lunaVera).addScaledVector(this.lunaVera, -this.lunaLato.dot(this.lunaVera)).normalize(); this.faseU.value = fase;
    const piena = 0.5 - 0.5 * Math.cos(2 * Math.PI * fase), su = THREE.MathUtils.smoothstep(this.lunaVera.y, 0.2, 0.45);
    // le stelle girano attorno al polo celeste (alto quanto la latitudine, verso nord = -z)
    this.volta.setFromMatrix4(this.m4.makeRotationAxis(this.polo.set(0, Math.sin(THREE.MathUtils.degToRad(D.latitudine)), -Math.cos(THREE.MathUtils.degToRad(D.latitudine))), (ora / 24 + giornoAnno / 365) * 2 * Math.PI));
    if (luna && su > 0) { const p = 24; this.lunaDir.set(Math.round(this.lunaVera.x * p) / p, Math.max(0.4, Math.round(this.lunaVera.y * p) / p), Math.round(this.lunaVera.z * p) / p).normalize(); }
    else if (luna) {
      // senza luna in cielo la luce delle stelle viene dall'alto, come prima: sorge al tramonto, passa alta e cala all'alba; a scatti come il sole, per non rifare le ombre di continuo
      const g = Math.min(1, Math.max(0, (((ora - tramonto + 24) % 24) / (24 - (tramonto - alba)))));
      const e = Math.round(Math.max(24, 52 * Math.sin(Math.PI * g)) / 4) * 4, a = Math.round((90 + 180 * g) / 10) * 10;
      this.lunaDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - e), Math.PI - THREE.MathUtils.degToRad(a));
    }
    if (luna) this.sun.color.setRGB(0.36, 0.58, 1); else this.sun.color.copy(this.coloreSole);
    this.luceDir.copy(luna ? this.lunaDir : this.sunDir);
    // il passaggio fra sole e luna avviene quando tutti e due sono spenti: niente scatto delle ombre
    this.soleBase = luna ? LUNA * (0.45 + 0.55 * su * piena) * (1 - l / CAMBIO) : (2.6 * (l - CAMBIO)) / (1 - CAMBIO);
    this.notte.value = n * n;
    // di notte poca luce azzurra dappertutto: si riconoscono case, gente e strade, e i fuochi restano la cosa più chiara
    this.hemiBase = this.hemi.intensity = 0.35 * l + 0.85 * n;
    this.hemi.color.setRGB(0.87 * l + 0.24 * n, 0.91 * l + 0.44 * n, 0.94 * l + n);
    this.scene.environmentIntensity = 0.6 * (0.12 + 0.88 * l);
    const g = 0.95 * l * (0.3 + 0.7 * Math.min(1, Math.max(0, elev / 30))); // tarato sul terreno disegnato col cielo intero
    this.ambiente.value.setRGB(0.45 * g + 0.035 * n, 0.58 * g + 0.075 * n, 0.68 * g + 0.21 * n); this.ambBase.copy(this.ambiente.value);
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
    this.veloOra += (this.velo - this.veloOra) * Math.min(1, dt * 0.6); this.burrascaOra += (this.burrasca - this.burrascaOra) * Math.min(1, dt * 0.6); const bu = this.burrascaOra, lg = this.luceGiorno;
    this.fulmini.update(dt); const la = this.fulmini.luce; this.lampoU.value = la * (0.55 + 0.1 * (1 - lg)); this.oraU.value = tempo % 3600; NUVOLE_U.uRaffica.value = 1 + 0.5 * nu + 1.6 * bu;
    // nuvole: corrono di più col temporale; l'ombra a terra c'è solo col sole e il cielo a pezzi
    const O = NUVOLE_U.uNubiO.value, v = dt * (0.0016 + 0.0030 * bu), mezzo = this.veloOra < 0.6 ? 1 : Math.max(0, 1 - (this.veloOra - 0.6) * 4);
    O.x = (O.x + v) % 1; O.y = (O.y + v * 0.35) % 1; O.z = this.veloOra < 0.03 ? 1 : 0.86 - 0.62 * this.veloOra; O.w = 0.34 * lg * mezzo * Math.min(1, this.veloOra * 8);
    const qui = ombraQui(target.x, target.z); NUVOLE_U.uOmbraQui.value += (qui - NUVOLE_U.uOmbraQui.value) * Math.min(1, dt * 2);
    const lu = 0.10 + 0.90 * lg, bs = Math.max(0, 1 - Math.abs(this.sunDir.y - 0.12) * 5) * lg; // al tramonto si tingono
    this.nuvLuce.setRGB((1.55 + 0.35 * bs) * lu, (1.55 - 0.45 * bs) * lu, (1.60 - 0.85 * bs) * lu).multiplyScalar(lg < 0.15 ? 0.16 : 1).multiplyScalar(1 - 0.62 * nu - 0.2 * bu); this.nuvBuio.setRGB(0.46 * lu, 0.50 * lu, 0.60 * lu).multiplyScalar(lg < 0.15 ? 0.25 : 1).multiplyScalar(1 - 0.35 * nu - 0.3 * bu);
    this.sun.intensity = this.soleBase * (1 - 0.72 * nu);
    this.renderer.toneMappingExposure = 0.75 * (1 - 0.24 * nu) * (1 - 0.12 * bu) * (1 + la * (0.3 + 0.25 * (1 - lg)));
    // di notte il lampo rischiara la terra: più luce del cielo per un istante, senza luci nuove
    const ln = la * (1 - lg); this.hemi.intensity = this.hemiBase + 2.6 * ln; this.ambiente.value.setRGB(this.ambBase.r + 0.55 * ln, this.ambBase.g + 0.65 * ln, this.ambBase.b + 0.85 * ln); // boschi e acqua non leggono tutti il sole: si abbassa la luce di tutto
    const gr = (this.foschiaOra.r + this.foschiaOra.g + this.foschiaOra.b) * 0.29, fc = (this.scene.fog as THREE.Fog).color; fc.copy(this.foschiaOra); fc.r += (gr * 0.93 - fc.r) * nu; fc.g += (gr * 0.98 - fc.g) * nu; fc.b += (gr * 1.05 - fc.b) * nu;
    this.piove.update(tempo, nu, this.luceGiorno, dist, bu);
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
      // vista in movimento: al massimo 6 volte al secondo. Fra una e l'altra mappa e matrice restano quelle vecchie insieme, quindi le ombre
      // stanno ferme al loro posto; conta solo che il riquadro copra ancora ciò che si guarda
      const via = Math.hypot(tx - this.ombraDove.x, tz - this.ombraDove.y) > half * 0.25 || half !== this.ombraDove.z;
      if ((chiave !== this.ombraChiave && (ora - this.ombraTempo > 160 || (via && ora - this.ombraTempo > 40))) || ora - this.ombraTempo > 500) {
        this.ombraChiave = chiave; this.ombraDove.set(tx, tz, half); this.ombraTempo = ora; this.renderer.shadowMap.needsUpdate = true;
      }
    }
  }
}
