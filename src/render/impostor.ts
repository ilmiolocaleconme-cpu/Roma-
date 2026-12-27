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
const ALTEZZE_GRUPPO = [0.2, 0.7]; // i gruppi stanno lontano: raramente si guardano molto dall'alto
const CELLA = telefono ? 96 : 128; // pixel per fotografia

/** invisibile: conta per le misure ma non si fotografa. posti: più copie dello stesso albero nella stessa fotografia (gruppi di bosco lontani) */
export interface PartiImpostor { geo: THREE.BufferGeometry; mat: THREE.Material; posti?: THREE.Matrix4[]; invisibile?: boolean; /** gruppi: prototipo di cui prendere il colore medio */ come?: string }

/**
 * Livelli attorno al punto guardato: 0 alberi veri e loro fotografie, 1 una fotografia per cella da 10 m,
 * 2 gruppi di 9 alberi, 3 gruppi di 49. Ogni livello finisce a ANELLI[i] e sfuma nel successivo dentro BANDE[i]: ogni
 * pianta ha la sua distanza a caso e si dissolve a puntini, così non si vede un cerchio e niente compare di scatto.
 */
export const ANELLI = telefono ? [175, 700, 2200, 6500] : [390, 1300, 3400, 7600];
export const BANDE = telefono ? [45, 260, 700, 1800] : [80, 400, 900, 1800];
type Istanze = { mesh: THREE.InstancedMesh; aRiga: THREE.InstancedBufferAttribute; aDim: THREE.InstancedBufferAttribute; aLiv: THREE.InstancedBufferAttribute };

const BLOCCO = 24;
export class Posti {
  readonly mesh: THREE.InstancedMesh;
  private liberi: number[] = []; private presi: Uint8Array; private disordine = false;
  constructor(livello: number, private I: Istanze, private dim: (riga: number) => { lato: number; cy: number }) {
    this.mesh = I.mesh; this.mesh.visible = false; (I.aLiv.array as Float32Array).fill(livello); (this.mesh.instanceMatrix.array as Float32Array).fill(0);
    const n = I.aLiv.count / BLOCCO; this.presi = new Uint8Array(n);
    for (let i = n - 1; i >= 0; i--) this.liberi.push(i);
  }
  /** mette le piante di un riquadro; restituisce i blocchi occupati, o null se non c'è posto */
  metti(n: number, mat: Float32Array, righe: Int16Array): number[] | null {
    const q = Math.ceil(n / BLOCCO); if (q > this.liberi.length) return null;
    if (this.disordine) { this.liberi.sort((a, b) => b - a); this.disordine = false; } // prima i blocchi bassi: così le istanze disegnate restano poche
    const { mesh, aRiga, aDim } = this.I, M = mesh.instanceMatrix, blocchi: number[] = [];
    for (let k = 0; k < q; k++) {
      const b = this.liberi.pop()!, o = b * BLOCCO, da = k * BLOCCO, m = Math.min(BLOCCO, n - da); blocchi.push(b); this.presi[b] = 1;
      const A = M.array as Float32Array; A.fill(0, o * 16, (o + BLOCCO) * 16); A.set(mat.subarray(da * 16, (da + m) * 16), o * 16);
      for (let i = 0; i < m; i++) { const r = righe[da + i], d = this.dim(r); aRiga.array[o + i] = r; aDim.array[(o + i) * 2] = d.lato; aDim.array[(o + i) * 2 + 1] = d.cy; }
      for (const a of [M, aRiga, aDim]) { a.addUpdateRange(o * a.itemSize, BLOCCO * a.itemSize); a.needsUpdate = true; }
    }
    this.conta(); return blocchi;
  }
  togli(blocchi: number[]) {
    const M = this.mesh.instanceMatrix;
    for (const b of blocchi) { this.presi[b] = 0; this.liberi.push(b); (M.array as Float32Array).fill(0, b * BLOCCO * 16, (b + 1) * BLOCCO * 16); M.addUpdateRange(b * BLOCCO * 16, BLOCCO * 16); }
    if (blocchi.length) { M.needsUpdate = true; this.disordine = true; this.conta(); }
  }
  private conta() { const i = this.presi.lastIndexOf(1); this.mesh.count = (i + 1) * BLOCCO; this.mesh.visible = i >= 0; }
}

export class Impostori {
  readonly mesh: THREE.InstancedMesh;
  private righe = new Map<string, number>();
  private dim: { lato: number; cy: number }[] = [];
  private rt: THREE.WebGLRenderTarget | null = null;
  private aRiga: THREE.InstancedBufferAttribute;
  private aDim: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  private aLiv: THREE.InstancedBufferAttribute;
  /** punto guardato (x, z): attorno a questo finiscono gli alberi veri */
  readonly mira = new THREE.Vector2();
  /** centro degli altri livelli: fra il punto guardato e la telecamera, così il primo piano resta dettagliato. Si muove senza scatti */
  readonly centro = new THREE.Vector2();
  /** colore dei gruppi riportato a quello degli alberi soli: rimpicciolite, le foglie si mescolano al nero e verrebbero scure */
  private guadagno = [0, 1, 2, 3].map(() => new THREE.Vector3(1, 1, 1));
  private cap = telefono ? 16000 : 40000; // solo gli alberi vicini: gli altri livelli hanno i loro posti

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { tAtlas: { value: null }, uRighe: { value: 1 }, uPrimoGruppo: { value: 1e6 }, uLuce: { value: new THREE.Color(1, 1, 1) }, uAnelli: { value: new THREE.Vector4(...ANELLI) }, uBande: { value: new THREE.Vector4(...BANDE) } }]),
      fog: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        attribute float aRiga;
        attribute vec2 aDim; // lato del riquadro e quota del centro (m, a scala 1)
        attribute float aLiv;
        uniform float uPrimoGruppo;
        uniform vec3 uGuadagno[4];
        varying vec3 vGuadagno;
        uniform float uRighe;
        uniform vec2 uCentro, uMira;
        uniform vec4 uAnelli, uBande;
        varying float vVede;
        varying vec2 vUv;
        varying float vTinta;
        varying float vAlto;
        varying float vRilievo;
        // 0 prima del passaggio fra due livelli, 1 dopo; h = caso della pianta
        float passato(float d, float r, float b, float h) { return clamp((d - r + b * (0.25 + 0.75 * h)) / (0.25 * b), 0.0, 1.0); }
        ${GLSL_RILIEVO}
        void main() {
          float dc = distance(instanceMatrix[3].xz, uCentro), dm = distance(instanceMatrix[3].xz, uMira), h = fract(sin(dot(instanceMatrix[3].xz, vec2(0.317, 0.553))) * 917.3);
          int liv = int(aLiv + 0.5);
          vVede = 1.0 - passato(liv == 0 ? dm : dc, uAnelli[liv], uBande[liv], h);
          // il livello nuovo arriva un po' prima che il vecchio se ne vada: meglio due alberi che un buco
          if (liv > 0) vVede *= passato((liv == 1 ? dm : dc) + 0.3 * uBande[liv - 1], uAnelli[liv - 1], uBande[liv - 1], h);
          if (vVede <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          vGuadagno = aRiga > uPrimoGruppo - 0.5 ? uGuadagno[int(aRiga - uPrimoGruppo + 0.5)] : vec3(1.0);
          vRilievo = luceRilievo(instanceMatrix[3].xyz);
          float s = length(instanceMatrix[0].xyz);
          float rot = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
          vAlto = uv.y;
          vTinta = fract(sin(dot(instanceMatrix[3].xz, vec2(0.129, 0.782))) * 437.5);
          vec3 c = (instanceMatrix * vec4(0.0, aDim.y, 0.0, 1.0)).xyz;
          vec3 v = cameraPosition - c;
          float lato = mod(floor((atan(v.x, v.z) - rot) / (2.0 * PI / ${LATI}.0) + 0.5), ${LATI}.0);
          float alto = asin(clamp(normalize(v).y, -1.0, 1.0)) > (liv > 1 ? ${((ALTEZZE_GRUPPO[0] + ALTEZZE_GRUPPO[1]) / 2).toFixed(3)} : ${((ALTEZZE[0] + ALTEZZE[1]) / 2).toFixed(3)}) ? 1.0 : 0.0;
          vec3 destra = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 su = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 p = c + (destra * position.x + su * position.y) * aDim.x * s;
          vUv = vec2((alto * ${LATI}.0 + lato + uv.x) / ${LATI * ALTEZZE.length}.0, (aRiga + uv.y) / uRighe);
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          if (liv > 1) { // un gruppo è largo: la metà bassa del riquadro finirebbe sotto il terreno. Conta come se fosse un po' più vicino
            vec4 q = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + aDim.x * s * 0.45, 1.0);
            gl_Position.z = q.z / q.w * gl_Position.w;
          }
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
        varying float vVede;
        varying vec3 vGuadagno;
        void main() {
          if (vVede < 1.0 && vVede <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
          vec4 t = texture2D(tAtlas, vUv);
          // più la fotografia è piccola sullo schermo, più le foglie si mescolano al vuoto: la soglia scende, sennò restano i tronchi
          float piccola = clamp(log2(max(length(dFdx(vUv * vec2(${(LATI * ALTEZZE.length).toFixed(1)}, uRighe))) , 1e-5) * ${CELLA.toFixed(1)}), 0.0, 3.0) / 3.0;
          if (t.a < mix(0.3, 0.1, piccola)) discard;
          // chiome non tutte uguali; dal basso all'alto prendono più luce; di notte si spengono con il resto
          vec3 col = t.rgb / max(t.a, 0.1) * vGuadagno * mix(vec3(0.76, 0.86, 0.84), vec3(1.06, 1.02, 0.92), vTinta);
          gl_FragColor = vec4(col * mix(0.7, 1.15, smoothstep(0.15, 0.85, vAlto)) * vRilievo * uLuce, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    Object.assign(this.mat.uniforms, RILIEVO_U); // dopo il merge, che copierebbe i valori
    this.mat.uniforms.uCentro = { value: this.centro }; this.mat.uniforms.uMira = { value: this.mira };
    this.mat.uniforms.uGuadagno = { value: this.guadagno };
    const I = this.crea(this.cap);
    this.mesh = I.mesh; this.aRiga = I.aRiga; this.aDim = I.aDim; this.aLiv = I.aLiv;
  }

  private crea(cap: number): Istanze {
    const geo = new THREE.PlaneGeometry(1, 1);
    const at = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n);
    const aRiga = at(1), aDim = at(2), aLiv = at(1);
    geo.setAttribute("aRiga", aRiga); geo.setAttribute("aDim", aDim); geo.setAttribute("aLiv", aLiv);
    const mesh = new THREE.InstancedMesh(geo, this.mat, cap);
    mesh.count = 0; mesh.frustumCulled = false;
    return { mesh, aRiga, aDim, aLiv };
  }
  /** posti fissi per i riquadri di un livello: ogni riquadro occupa blocchi suoi e alla scheda grafica va solo quello che cambia */
  posti(livello: number, cap: number): Posti { return new Posti(livello, this.crea(Math.ceil(cap / BLOCCO) * BLOCCO), (r) => this.dim[r]); }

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
        if (p.invisibile) continue;
        const posti = p.posti ?? [new THREE.Matrix4()];
        const im = new THREE.InstancedMesh(p.geo, p.mat, posti.length); // i materiali delle foglie usano instanceMatrix (vento)
        posti.forEach((m, i) => im.setMatrixAt(i, m)); im.frustumCulled = false; gruppo.add(im);
      }
      // in una fotografia di gruppo ogni foglia è meno di un pixel: con la soglia normale le chiome sparirebbero
      const soglie = new Map<THREE.Material, number>();
      for (const p of protos.get(nome)!) if (p.posti && p.mat.alphaTest > 0 && !soglie.has(p.mat)) { soglie.set(p.mat, p.mat.alphaTest); p.mat.alphaTest = 0.08; }
      scena.add(gruppo);
      box.makeEmpty();
      for (const p of protos.get(nome)!) { p.geo.computeBoundingBox(); for (const m of p.posti ?? [new THREE.Matrix4()]) box.union(p.geo.boundingBox!.clone().applyMatrix4(m)); }
      box.getSize(dimensione); box.getCenter(centro);
      // riquadro quadrato che contiene l'albero da ogni lato e altezza, con un margine contro le sbavature delle mipmap
      const lato = Math.max(Math.hypot(dimensione.x, dimensione.z), dimensione.y) * 1.1;
      cam.left = -lato / 2; cam.right = lato / 2; cam.top = lato / 2; cam.bottom = -lato / 2; cam.updateProjectionMatrix();
      (protos.get(nome)![0]?.posti ? ALTEZZE_GRUPPO : ALTEZZE).forEach((el, a) => {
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
      scena.remove(gruppo); for (const [m, a] of soglie) m.alphaTest = a;
      this.righe.set(nome, r); this.dim.push({ lato, cy: centro.y });
    });
    rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height);
    const gruppi = nomi.filter((n) => protos.get(n)![0]?.come), medio = (nome: string, chioma: boolean) => { // chioma: solo la metà alta, senza i tronchi scuri
      const px = new Uint8Array(rt.width * CELLA * 4), v = [0, 0, 0, 0];
      renderer.readRenderTargetPixels(rt, 0, this.righe.get(nome)! * CELLA, rt.width, CELLA, px);
      for (let i = chioma ? px.length / 2 : 0; i < px.length; i += 4) if (px[i + 3] > 127) { v[0] += px[i]; v[1] += px[i + 1]; v[2] += px[i + 2]; v[3]++; }
      return v.map((x) => x / Math.max(1, v[3]));
    };
    this.mat.uniforms.uPrimoGruppo.value = gruppi.length ? this.righe.get(gruppi[0])! : 1e6;
    gruppi.slice(0, 4).forEach((n, i) => {
      const a = medio(protos.get(n)![0].come!, true), b = medio(n, false), g = [0, 1, 2].map((k) => Math.min(6, Math.max(0.5, (1.2 * a[k]) / Math.max(1, b[k])))); // 1,2: lo shader schiarisce la cima del riquadro, e nel gruppo le chiome stanno a metà
      this.guadagno[i].set(g[0], g[1], g[2]);
    });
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

  aggiungi(riga: number, m: THREE.Matrix4, livello: number) {
    const i = this.mesh.count;
    if (i >= this.cap) return;
    this.mesh.setMatrixAt(i, m);
    this.aRiga.array[i] = riga; this.aLiv.array[i] = livello;
    this.aDim.array[i * 2] = this.dim[riga].lato; this.aDim.array[i * 2 + 1] = this.dim[riga].cy;
    this.mesh.count = i + 1;
  }

  finisci() {
    const n = this.mesh.count; usati(this.mesh.instanceMatrix, n); usati(this.aRiga, n); usati(this.aDim, n); usati(this.aLiv, n);
  }
}
