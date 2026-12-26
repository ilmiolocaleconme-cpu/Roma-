// Impostor degli alberi lontani: ogni specie × fase viene "fotografata" all'avvio (e a ogni cambio di stagione)
// da 8 lati e 2 altezze in un'unica texture; da lontano ogni albero è un solo rettangolo rivolto alla telecamera
// che mostra la foto presa dal lato più vicino a quello da cui lo si guarda. 2 triangoli invece di 30-130, e
// l'aspetto è quello dell'albero vero (non una sagoma semplificata). Solo aspetto: nessuna regola qui.
import { GLSL_RILIEVO, RILIEVO_U } from "./rilievo_luce";
import { usati } from "./istanze";
import * as THREE from "three";
import { comeDiGiorno } from "./fuochi_shader";
import { telefono } from "./scena";

const LATI = 8;          // fotografie intorno all'albero
const ALTEZZE = [0.17, 0.87]; // elevazione della fotografia (radianti): quasi di lato, e dall'alto come la vista strategica
const CELLA = telefono ? 96 : 128; // pixel per fotografia

export interface PartiImpostor { geo: THREE.BufferGeometry; mat: THREE.Material }

export class Impostori {
  readonly mesh: THREE.InstancedMesh;
  private righe = new Map<string, number>();
  private dim: { lato: number; cy: number }[] = [];
  private rt: THREE.WebGLRenderTarget | null = null;
  private aRiga: THREE.InstancedBufferAttribute;
  private aDim: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  private cap = 40000; // anello lontano incluso: fino a una fotografia per cella da 10 m

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.aRiga = new THREE.InstancedBufferAttribute(new Float32Array(this.cap), 1);
    this.aDim = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 2), 2);
    geo.setAttribute("aRiga", this.aRiga); geo.setAttribute("aDim", this.aDim);
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { tAtlas: { value: null }, uRighe: { value: 1 }, uLuce: { value: new THREE.Color(1, 1, 1) } }]),
      fog: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        attribute float aRiga;
        attribute vec2 aDim; // lato del riquadro e quota del centro (m, a scala 1)
        uniform float uRighe;
        varying vec2 vUv;
        varying float vTinta;
        varying float vAlto;
        varying float vRilievo;
        ${GLSL_RILIEVO}
        void main() {
          vRilievo = luceRilievo(instanceMatrix[3].xyz);
          float s = length(instanceMatrix[0].xyz);
          float rot = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
          vAlto = uv.y;
          vTinta = fract(sin(dot(instanceMatrix[3].xz, vec2(0.129, 0.782))) * 437.5);
          vec3 c = (instanceMatrix * vec4(0.0, aDim.y, 0.0, 1.0)).xyz;
          vec3 v = cameraPosition - c;
          float lato = mod(floor((atan(v.x, v.z) - rot) / (2.0 * PI / ${LATI}.0) + 0.5), ${LATI}.0);
          float alto = asin(clamp(normalize(v).y, -1.0, 1.0)) > ${((ALTEZZE[0] + ALTEZZE[1]) / 2).toFixed(3)} ? 1.0 : 0.0;
          vec3 destra = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 su = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 p = c + (destra * position.x + su * position.y) * aDim.x * s;
          vUv = vec2((alto * ${LATI}.0 + lato + uv.x) / ${LATI * ALTEZZE.length}.0, (aRiga + uv.y) / uRighe);
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform sampler2D tAtlas;
        uniform vec3 uLuce;
        uniform float uRighe;
        varying vec2 vUv;
        varying float vTinta;
        varying float vAlto;
        varying float vRilievo;
        void main() {
          vec4 t = texture2D(tAtlas, vUv);
          // più la fotografia è piccola sullo schermo, più le foglie si mescolano al vuoto: la soglia scende, sennò restano i tronchi
          float piccola = clamp(log2(max(length(dFdx(vUv * vec2(${(LATI * ALTEZZE.length).toFixed(1)}, uRighe))) , 1e-5) * ${CELLA.toFixed(1)}), 0.0, 3.0) / 3.0;
          if (t.a < mix(0.3, 0.1, piccola)) discard;
          // chiome non tutte uguali; dal basso all'alto prendono più luce; di notte si spengono con il resto
          vec3 col = t.rgb / max(t.a, 0.1) * mix(vec3(0.76, 0.86, 0.84), vec3(1.06, 1.02, 0.92), vTinta);
          gl_FragColor = vec4(col * mix(0.7, 1.15, smoothstep(0.15, 0.85, vAlto)) * vRilievo * uLuce, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    Object.assign(this.mat.uniforms, RILIEVO_U); // dopo il merge, che copierebbe i valori
    this.mesh = new THREE.InstancedMesh(geo, this.mat, this.cap);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
  }

  /** riga dell'atlante per un prototipo, o -1 se non ha impostor */
  riga(nome: string): number { return this.righe.get(nome) ?? -1; }

  /**
   * fotografa ogni prototipo (parti del dettaglio intermedio) nell'atlante. Va rifatto quando cambia la stagione:
   * colori e foglie presenti sono quelli dei materiali in quel momento.
   */
  cuoci(renderer: THREE.WebGLRenderer, protos: Map<string, PartiImpostor[]>, env: THREE.Texture | null) { comeDiGiorno(() => this.fotografa(renderer, protos, env)); }
  private fotografa(renderer: THREE.WebGLRenderer, protos: Map<string, PartiImpostor[]>, env: THREE.Texture | null) {
    const nomi = [...protos.keys()];
    const colonne = LATI * ALTEZZE.length;
    if (!this.rt || this.rt.height !== nomi.length * CELLA) {
      this.rt?.dispose();
      this.rt = new THREE.WebGLRenderTarget(colonne * CELLA, nomi.length * CELLA, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    }
    const scena = new THREE.Scene();
    scena.environment = env; scena.environmentIntensity = 0.35; // poco: se si fotografa all'alba il cielo è scuro e le chiome verrebbero nere
    scena.add(new THREE.HemisphereLight(0xeef2e6, 0x6a5c40, 1.7));
    const sole = new THREE.DirectionalLight(0xfff0d6, 2.4);
    scena.add(sole, sole.target);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const prima = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, colore: renderer.getClearColor(new THREE.Color()), alfa: renderer.getClearAlpha(), ombre: renderer.shadowMap.enabled };
    const rt = this.rt;
    rt.viewport.set(0, 0, rt.width, rt.height); rt.scissor.set(0, 0, rt.width, rt.height); rt.scissorTest = false;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.autoClear = false; renderer.shadowMap.enabled = false;
    rt.scissorTest = true; // con un bersaglio la finestra di disegno è quella del bersaglio, non quella del renderer
    const box = new THREE.Box3(), dimensione = new THREE.Vector3(), centro = new THREE.Vector3();
    this.righe.clear(); this.dim = [];
    nomi.forEach((nome, r) => {
      const gruppo = new THREE.Group();
      for (const p of protos.get(nome)!) {
        const im = new THREE.InstancedMesh(p.geo, p.mat, 1); // i materiali delle foglie usano instanceMatrix (vento)
        im.setMatrixAt(0, new THREE.Matrix4()); im.frustumCulled = false; gruppo.add(im);
      }
      scena.add(gruppo);
      box.makeEmpty();
      for (const p of protos.get(nome)!) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); }
      box.getSize(dimensione); box.getCenter(centro);
      // riquadro quadrato che contiene l'albero da ogni lato e altezza, con un margine contro le sbavature delle mipmap
      const lato = Math.max(Math.hypot(dimensione.x, dimensione.z), dimensione.y) * 1.1;
      cam.left = -lato / 2; cam.right = lato / 2; cam.top = lato / 2; cam.bottom = -lato / 2; cam.updateProjectionMatrix();
      ALTEZZE.forEach((el, a) => {
        for (let k = 0; k < LATI; k++) {
          const fi = (k * 2 * Math.PI) / LATI;
          const dir = new THREE.Vector3(Math.sin(fi) * Math.cos(el), Math.sin(el), Math.cos(fi) * Math.cos(el));
          cam.position.copy(centro).addScaledVector(dir, 100); cam.lookAt(centro);
          sole.position.copy(centro).addScaledVector(dir, 50).add(new THREE.Vector3(0, 60, 0)); sole.target.position.copy(centro);
          const x = (a * LATI + k) * CELLA, y = r * CELLA;
          rt.viewport.set(x, y, CELLA, CELLA); rt.scissor.set(x, y, CELLA, CELLA);
          renderer.setRenderTarget(rt);
          renderer.render(scena, cam);
        }
      });
      scena.remove(gruppo);
      this.righe.set(nome, r); this.dim.push({ lato, cy: centro.y });
    });
    rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height);
    renderer.setRenderTarget(prima.rt);
    renderer.autoClear = prima.auto; renderer.setClearColor(prima.colore, prima.alfa); renderer.shadowMap.enabled = prima.ombre;
    this.mat.uniforms.tAtlas.value = this.rt.texture;
    this.mat.uniforms.uRighe.value = nomi.length;
  }

  /** per chi usa le stesse fotografie altrove (src/render/carta.ts): riga, lato e centro del riquadro di un prototipo */
  foto(nome: string): { riga: number; lato: number; cy: number } | null { const r = this.riga(nome); return r < 0 ? null : { riga: r, ...this.dim[r] }; }
  get atlante() { return { tAtlas: this.mat.uniforms.tAtlas, uRighe: this.mat.uniforms.uRighe }; }
  readonly colonne = LATI * ALTEZZE.length;
  /** prima colonna delle fotografie prese dall'alto */
  readonly colonnaAlta = LATI;

  /** luce del giorno 0..1 (scena.ts): le fotografie sono di giorno, di notte si scuriscono */
  luce(l: number) { const n = 1 - l; (this.mat.uniforms.uLuce.value as THREE.Color).setRGB(l + 0.12 * n, l + 0.20 * n, l + 0.62 * n); } // con la luna restano sagome azzurre

  inizia() { this.mesh.count = 0; }

  aggiungi(riga: number, m: THREE.Matrix4) {
    const i = this.mesh.count;
    if (i >= this.cap) return;
    this.mesh.setMatrixAt(i, m);
    this.aRiga.array[i] = riga;
    this.aDim.array[i * 2] = this.dim[riga].lato; this.aDim.array[i * 2 + 1] = this.dim[riga].cy;
    this.mesh.count = i + 1;
  }

  finisci() {
    const n = this.mesh.count; usati(this.mesh.instanceMatrix, n); usati(this.aRiga, n); usati(this.aDim, n);
  }
}
