// Prova grafica: i 10 oggetti dell'età regia in un piccolo cortile, con luce, ombre e occlusione.
// Serve solo a giudicare lo stile e misurare il telefono; non contiene regole di gioco.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";

const NOMI: Record<string, string> = {
  legno_duro_catasta: "Legno duro (catasta)", farro_sacco: "Farro (sacco)", dolio: "Dolio", cesto: "Cesto di farro",
  macina_a_sella: "Macina a sella", lancia: "Lancia", scudo_legno_cuoio: "Scudo di legno e cuoio",
  pecora: "Pecora", bue: "Bue", carro: "Carro",
};
const glbs = import.meta.glob("./asset/props/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const icons = import.meta.glob("./asset/icons/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const idOf = (p: string) => p.split("/").pop()!.replace(/\.(glb|png)$/, "");

const $ = (id: string) => document.getElementById(id)!;
const canvas = $("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
const RES = [1, 1.5, 2].filter((r) => r <= Math.max(1, window.devicePixelRatio || 1));
const telefono = /Android|iPhone|iPad/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 820;
let resIdx = 0;
renderer.setPixelRatio(RES[resIdx]);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 600);
camera.position.set(6.5, 4.2, 5.5);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0.5, 0.5, -2.5);
controls.maxPolarAngle = Math.PI * 0.42;
controls.minDistance = 3; controls.maxDistance = 120;
controls.enableDamping = true;

// ---------- luce: cielo fisico, sole, luce riflessa dall'ambiente, nebbia ----------
const hemi = new THREE.HemisphereLight(0xcfe0f0, 0x5a4a32, 0.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(telefono ? 1024 : 2048, telefono ? 1024 : 2048);
const sc = sun.shadow.camera as THREE.OrthographicCamera;
sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 140;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const sky = new Sky(); sky.scale.setScalar(500);
const su = sky.material.uniforms;
su.turbidity.value = 6; su.rayleigh.value = 1.4; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.85;
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const skyScene = new THREE.Scene(); const skyForEnv = new Sky(); skyForEnv.scale.setScalar(500); skyScene.add(skyForEnv);
let envRT: THREE.WebGLRenderTarget | null = null;
let sera = false;
function setLuce() {
  const elev = sera ? 7 : 38, azim = sera ? 250 : 215;
  const dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azim));
  su.sunPosition.value.copy(dir);
  const eu = skyForEnv.material.uniforms;
  for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG"]) eu[k].value = su[k].value;
  eu.sunPosition.value.copy(dir);
  envRT?.dispose(); envRT = pmrem.fromScene(skyScene as unknown as THREE.Scene, 0.02);
  scene.environment = envRT.texture;
  sun.position.copy(dir).multiplyScalar(60);
  sun.color.set(sera ? 0xffa868 : 0xfff1dc); sun.intensity = sera ? 2.2 : 3.0;
  hemi.intensity = sera ? 0.15 : 0.35;
  (scene as any).environmentIntensity = sera ? 0.45 : 0.8;
  renderer.toneMappingExposure = sera ? 0.75 : 0.62;
  const fogCol = sera ? 0xc99a7e : 0xb9c8d2;
  scene.fog = new THREE.Fog(fogCol, 70, 420);
}
setLuce();

// ---------- terreno: texture dipinta a mano in un canvas (erba secca, terra battuta del cortile) ----------
// rumore di valore a più ottave, deterministico (stesso aspetto a ogni avvio)
function hash2(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (a: number, b: number) => hash2(((a % period) + period) % period, ((b % period) + period) % period, seed);
  return (w(xi, yi) * (1 - u) + w(xi + 1, yi) * u) * (1 - v) + (w(xi, yi + 1) * (1 - u) + w(xi + 1, yi + 1) * u) * v;
}
function groundTextures(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const n = 512, cv = document.createElement("canvas"); cv.width = cv.height = n;
  const nv = document.createElement("canvas"); nv.width = nv.height = n;
  const g = cv.getContext("2d")!, gn = nv.getContext("2d")!;
  const img = g.createImageData(n, n), nimg = gn.createImageData(n, n);
  const H = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let h = 0, amp = 0.5, f = 4;
    for (let o = 0; o < 6; o++) { h += vnoise((x / n) * f, (y / n) * f, f, o) * amp; amp *= 0.5; f *= 2; }
    H[y * n + x] = h;
  }
  const pal = [[78, 86, 44], [104, 110, 56], [138, 132, 74], [118, 98, 64]];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const h = H[y * n + x], d = vnoise((x / n) * 8, (y / n) * 8, 8, 9), k = vnoise((x / n) * 64, (y / n) * 64, 64, 11);
    const t = Math.min(0.999, Math.max(0, h * 1.6 - 0.3));
    const a = pal[Math.floor(t * 3)], b = pal[Math.floor(t * 3) + 1], f = t * 3 - Math.floor(t * 3);
    let r = a[0] + (b[0] - a[0]) * f, gg = a[1] + (b[1] - a[1]) * f, bb = a[2] + (b[2] - a[2]) * f;
    const dirt = d > 0.68 ? (d - 0.68) * 2.2 : 0;
    r = r * (1 - dirt) + 120 * dirt; gg = gg * (1 - dirt) + 100 * dirt; bb = bb * (1 - dirt) + 70 * dirt;
    const sh = 0.82 + k * 0.3;
    const i = (y * n + x) * 4;
    img.data[i] = r * sh; img.data[i + 1] = gg * sh; img.data[i + 2] = bb * sh; img.data[i + 3] = 255;
    const hx = H[y * n + ((x + 1) % n)] - H[y * n + ((x + n - 1) % n)], hy = H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x];
    const nx = -hx * 6, ny = -hy * 6, inv = 1 / Math.hypot(nx, ny, 1);
    nimg.data[i] = (nx * inv * 0.5 + 0.5) * 255; nimg.data[i + 1] = (ny * inv * 0.5 + 0.5) * 255; nimg.data[i + 2] = (inv * 0.5 + 0.5) * 255; nimg.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); gn.putImageData(nimg, 0, 0);
  const map = new THREE.CanvasTexture(cv), normal = new THREE.CanvasTexture(nv);
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.anisotropy = 8; }
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normal };
}
function yardTexture(): THREE.CanvasTexture {
  const n = 512, cv = document.createElement("canvas"); cv.width = cv.height = n;
  const g = cv.getContext("2d")!;
  const grd = g.createRadialGradient(n / 2, n / 2, n * 0.15, n / 2, n / 2, n * 0.5);
  grd.addColorStop(0, "rgba(128,104,72,1)"); grd.addColorStop(0.75, "rgba(122,100,66,.85)"); grd.addColorStop(1, "rgba(122,100,66,0)");
  g.fillStyle = grd; g.fillRect(0, 0, n, n);
  let s = 3; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 6000; i++) {
    const x = rnd() * n, y = rnd() * n, d = Math.hypot(x - n / 2, y - n / 2) / (n / 2);
    if (d > 0.9) continue;
    g.fillStyle = rnd() < 0.5 ? "rgba(90,72,50,.35)" : "rgba(160,140,105,.3)";
    g.fillRect(x, y, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const gt = groundTextures();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: gt.map, normalMap: gt.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const yard = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshStandardMaterial({ map: yardTexture(), transparent: true, roughness: 1, depthWrite: false }));
yard.rotation.x = -Math.PI / 2; yard.position.y = 0.01; yard.receiveShadow = true; scene.add(yard);

// ---------- erba: ciuffi a piani incrociati, tutti in una sola chiamata, mossi dal vento ----------
const windUniform = { value: 0 };
function grass() {
  const cv = document.createElement("canvas"); cv.width = 128; cv.height = 128;
  const g = cv.getContext("2d")!;
  let s2 = 5; const rnd = () => ((s2 = (s2 * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const x = 10 + rnd() * 108, h = 50 + rnd() * 75, bend = (rnd() - 0.5) * 30;
    const c = rnd(); g.strokeStyle = c < 0.4 ? "#6d7a3a" : c < 0.75 ? "#8c8a4c" : "#a59a5e";
    g.lineWidth = 1.5 + rnd() * 2; g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + bend * 0.3, 128 - h * 0.6, x + bend, 128 - h); g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const quad = new THREE.PlaneGeometry(0.7, 0.45); quad.translate(0, 0.225, 0);
  const q2 = quad.clone().rotateY(Math.PI / 2);
  const geo = new THREE.BufferGeometry();
  const merged = [quad, q2];
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  let off = 0;
  for (const q of merged) {
    pos.push(...(q.attributes.position.array as Float32Array)); uv.push(...(q.attributes.uv.array as Float32Array));
    for (let i = 0; i < q.attributes.position.count; i++) nor.push(0, 1, 0);
    idx.push(...Array.from(q.index!.array as Uint16Array, (v) => v + off)); off += q.attributes.position.count;
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windUniform;
    sh.vertexShader = "uniform float uWind;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(uWind * 1.7 + wp.x * 0.35 + wp.z * 0.2) * 0.08 * position.y / 0.45;
      transformed.x += sway; transformed.z += sway * 0.5;`);
  };
  const N = telefono ? 4500 : 9000;
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
  let k = 0, s3 = 21; const r2 = () => ((s3 = (s3 * 16807) % 2147483647) / 2147483647);
  while (k < N) {
    const x = (r2() - 0.5) * 120, z = (r2() - 0.5) * 120;
    if (Math.hypot(x, z) < 12.5 && r2() < 0.97) continue;
    if (vnoise(x * 0.08 + 50, z * 0.08 + 50, 1e6, 3) < 0.35) continue;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r2() * Math.PI);
    const sz = 0.6 + r2() * 0.9; sc3.set(sz, sz * (0.7 + r2() * 0.6), sz);
    m4.compose(p3.set(x, 0, z), q, sc3); mesh.setMatrixAt(k++, m4);
  }
  mesh.receiveShadow = true;
  scene.add(mesh);
}

// ---------- oggetti ----------
type Part = { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 };
type Proto = { lods: Part[][] };
const protos: Record<string, Proto> = {};
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const lodTint = [new THREE.Color(0x4caf50), new THREE.Color(0xffc107), new THREE.Color(0xf44336)];

async function loadAll() {
  await Promise.all(Object.entries(glbs).map(async ([path, url]) => {
    // i modelli sono incorporati come data URL: li decodifico senza fetch, che la pagina pubblicata non permette
    const b64 = url.slice(url.indexOf(",") + 1);
    const bin = atob(b64); const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const g = await loader.parseAsync(buf.buffer, "");
    const id = idOf(path);
    g.scene.updateMatrixWorld(true);
    const lods: Part[][] = [];
    for (let i = 0; i < 3; i++) {
      const o = g.scene.getObjectByName(`${id}_LOD${i}`);
      if (!o) continue;
      // la trasformazione del nodo va tenuta: la compressione (quantizzazione) ci mette la scala e lo spostamento
      // che riportano i vertici alle misure vere; toglierla affondava gli oggetti di metà altezza
      const base = new THREE.Matrix4();
      const parts: Part[] = [];
      o.traverse((m) => {
        if (!(m as THREE.Mesh).isMesh) return;
        const mesh = m as THREE.Mesh;
        const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
        if (mat.map) mat.map.anisotropy = 4;
        parts.push({ geometry: mesh.geometry, material: mat, local: base.clone().multiply(mesh.matrixWorld) });
      });
      lods.push(parts);
    }
    protos[id] = { lods };
  }));
}

type Inst = { id: string; m: THREE.Matrix4; pos: THREE.Vector3; level: number };
const insts: Inst[] = [];
function place(id: string, x: number, z: number, rotY = 0, scale = 1, extra?: (o: THREE.Object3D) => void) {
  if (!protos[id]) return;
  const o = new THREE.Object3D(); o.position.set(x, 0, z); o.rotation.y = rotY; o.scale.setScalar(scale);
  extra?.(o); o.updateMatrix();
  insts.push({ id, m: o.matrix.clone(), pos: o.position.clone(), level: 0 });
}
// un InstancedMesh per prototipo e livello: oggetti uguali = una sola chiamata di disegno
const LOD_DIST = [30, 80];
type Batch = { im: THREE.InstancedMesh; local: THREE.Matrix4 };
const batches: Record<string, Batch[][]> = {};
function buildBatches() {
  const byId: Record<string, number> = {};
  for (const it of insts) byId[it.id] = (byId[it.id] ?? 0) + 1;
  for (const [id, n] of Object.entries(byId)) {
    batches[id] = protos[id].lods.map((parts) => parts.map((pt) => {
      const im = new THREE.InstancedMesh(pt.geometry, pt.material, n);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
      scene.add(im); return { im, local: pt.local };
    }));
  }
}
const lodCounts = [0, 0, 0];
const tmpM = new THREE.Matrix4();
function updateBatches() {
  for (const lv of Object.values(batches)) lv.forEach((parts) => parts.forEach((b) => (b.im.count = 0)));
  lodCounts.fill(0);
  const cp = camera.position;
  for (const it of insts) {
    const d = cp.distanceTo(it.pos);
    const lv = d < LOD_DIST[0] ? 0 : d < LOD_DIST[1] ? 1 : 2;
    const levels = batches[it.id];
    for (const b of levels[Math.min(lv, levels.length - 1)]) b.im.setMatrixAt(b.im.count++, tmpM.multiplyMatrices(it.m, b.local));
    lodCounts[lv]++;
  }
  for (const lv of Object.values(batches)) lv.forEach((parts) => parts.forEach((b) => { b.im.instanceMatrix.needsUpdate = true; }));
}

function buildYard() {
  // magazzino all'aperto: cataste, sacchi, doli, cesti; macina e attrezzi vicino alla capanna; animali nel recinto
  place("legno_duro_catasta", -6, -5, 0.1); place("legno_duro_catasta", -6, -2.8, -0.05); place("legno_duro_catasta", -3.6, -5.2, 1.6);
  for (let i = 0; i < 6; i++) place("farro_sacco", -1 + (i % 3) * 0.62, -5.5 + Math.floor(i / 3) * 0.6, i * 0.7);
  for (let i = 0; i < 4; i++) place("dolio", 2.2 + i * 0.95, -5.6, i);
  place("dolio", 2.6, -4.5, 2); place("dolio", 3.6, -4.6, 4);
  place("cesto", 1.2, -3.6, 0); place("cesto", 0.4, -3.4, 1); place("cesto", -0.3, -3.8, 2);
  place("macina_a_sella", 0.5, -1.0, 0.4);
  place("lancia", 6.2, -2.8, 0, 1, (o) => { o.rotation.z = 0.18; o.position.y = 0.05; });
  place("scudo_legno_cuoio", 6.0, -2.2, -1.2);
  place("carro", 1.5, 2.8, -0.6);
  place("bue", 4.6, 3.4, -0.6);
  const pec: [number, number, number][] = [[-5, 4, 0.3], [-6.2, 5.2, 1.9], [-4.1, 5.6, -0.8], [-7, 3.6, 2.6], [-5.5, 6.8, 0.9], [-3.6, 4.1, -2.2], [-6.6, 6.4, 3.4]];
  pec.forEach(([x, z, r]) => place("pecora", x, z, r));
  // gregge e cataste lontani: servono a vedere i livelli di dettaglio
  for (let i = 0; i < 40; i++) place("pecora", -30 - (i % 8) * 2.2, -20 + Math.floor(i / 8) * 2.5, i);
  for (let i = 0; i < 12; i++) place("legno_duro_catasta", 25 + (i % 4) * 3, -25 + Math.floor(i / 4) * 2.6, 0);
}

// ---------- recinto e capanna semplici, solo come contesto ----------
function context() {
  const wood = new THREE.MeshStandardMaterial({ color: 0x5e4630, roughness: 0.9 });
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6), wood, 40);
  let k = 0; const m = new THREE.Matrix4();
  for (let i = 0; i <= 9; i++) for (const [x0, z0, dx, dz] of [[-8.5, 2.5, 0.55, 0], [-8.5, 8, 0.55, 0], [-8.5, 2.5, 0, 0.61], [-3.5, 2.5, 0, 0.61]] as const) {
    if (k >= 40) break; m.makeTranslation(x0 + dx * i, 0.55, z0 + dz * i); posts.setMatrixAt(k++, m);
  }
  posts.castShadow = true; scene.add(posts);
  const hut = new THREE.Group();
  const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep: [number, number]) => {
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; draw(cv.getContext("2d")!);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; return t;
  };
  let s4 = 13; const r4 = () => ((s4 = (s4 * 16807) % 2147483647) / 2147483647);
  const daub = canvasTex(256, 128, (g) => {
    g.fillStyle = "#8f7454"; g.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 2500; i++) { g.fillStyle = r4() < 0.5 ? "rgba(110,86,60,.5)" : "rgba(160,135,100,.45)"; g.fillRect(r4() * 256, r4() * 128, 2 + r4() * 6, 1 + r4() * 3); }
    g.strokeStyle = "rgba(70,52,36,.55)"; g.lineWidth = 3;
    for (let x = 8; x < 256; x += 32) { g.beginPath(); g.moveTo(x + r4() * 4, 0); g.lineTo(x + r4() * 4, 128); g.stroke(); }
    g.fillStyle = "rgba(60,45,30,.6)"; g.fillRect(0, 118, 256, 10);
  }, [4, 1]);
  const thatch = canvasTex(256, 256, (g) => {
    g.fillStyle = "#9c8450"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4200; i++) {
      const x = r4() * 256, y = r4() * 256, l = 8 + r4() * 26; const c = r4();
      g.strokeStyle = c < 0.35 ? "rgba(120,98,56,.7)" : c < 0.7 ? "rgba(178,156,100,.6)" : "rgba(84,68,40,.6)";
      g.lineWidth = 1 + r4(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r4() - 0.5) * 3, y + l); g.stroke();
    }
    for (let y = 0; y < 256; y += 42) { g.fillStyle = "rgba(60,48,28,.35)"; g.fillRect(0, y, 256, 4); }
  }, [6, 2]);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.7, 1.8, 28, 1, true), new THREE.MeshStandardMaterial({ map: daub, roughness: 1, side: THREE.DoubleSide }));
  wall.position.y = 0.9;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.8, 28, 4, true), new THREE.MeshStandardMaterial({ map: thatch, roughness: 1, side: THREE.DoubleSide }));
  roof.position.y = 3.05;
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.45), new THREE.MeshStandardMaterial({ color: 0x1c140e, roughness: 1 }));
  door.position.set(0, 0.73, 2.71);
  const porch = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.12), new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }));
  porch.position.set(0, 1.5, 2.72);
  [wall, roof, door, porch].forEach((o) => { o.castShadow = true; o.receiveShadow = true; hut.add(o); });
  hut.position.set(-1, 0, -10); scene.add(hut);
}

// ---------- post-processing: occlusione ambientale ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.2, samples: telefono ? 8 : 12 });
composer.addPass(gtao);
composer.addPass(new OutputPass());
let aoOn = true;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  composer.setPixelRatio(RES[resIdx]);
  // occlusione a metà risoluzione: costa un quarto e si vede quasi uguale
  gtao.setSize(Math.round((w * RES[resIdx]) / 2), Math.round((h * RES[resIdx]) / 2));
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);

// ---------- pulsanti ----------
const tog = (id: string, on: boolean) => $(id).classList.toggle("on", on);
$("bOmbre").onclick = () => { sun.castShadow = !sun.castShadow; tog("bOmbre", sun.castShadow); };
$("bAO").onclick = () => { aoOn = !aoOn; gtao.enabled = aoOn; tog("bAO", aoOn); };
$("bSera").onclick = () => { sera = !sera; setLuce(); tog("bSera", sera); };
let lodColors = false;
$("bLod").onclick = () => {
  lodColors = !lodColors; tog("bLod", lodColors);
  for (const lv of Object.values(batches)) lv.forEach((parts, i) => parts.forEach(({ im }) => {
    const mat = im.material as THREE.MeshStandardMaterial;
    mat.emissive.copy(lodColors ? lodTint[i] : new THREE.Color(0)); mat.emissiveIntensity = lodColors ? 0.45 : 0;
  }));
};
$("bIcone").onclick = () => { const el = $("icone"); const on = el.style.display !== "block"; el.style.display = on ? "block" : "none"; tog("bIcone", on); };
$("bRes").onclick = () => { resIdx = (resIdx + 1) % RES.length; renderer.setPixelRatio(RES[resIdx]); resize(); };
$("icone").innerHTML = Object.entries(icons).sort().map(([p, url]) =>
  `<div class="it"><img src="${url}" alt=""/><span>${NOMI[idOf(p)] ?? idOf(p)}</span></div>`).join("");

// ---------- misure ----------
let frames = 0, last = performance.now(), worst = 0, prev = performance.now();
function measure() {
  const now = performance.now(); worst = Math.max(worst, now - prev); prev = now; frames++;
  if (now - last > 1000) {
    const fps = (frames * 1000) / (now - last);
    $("fps").textContent = `${fps.toFixed(0)} fps · peggior frame ${worst.toFixed(0)} ms · risoluzione ×${RES[resIdx]}`;
    const i = renderer.info.render;
    $("gpu").textContent = `${i.calls} draw call · ${(i.triangles / 1000).toFixed(0)}k triangoli`;
    $("lod").textContent = `LOD vicino ${lodCounts[0]} · medio ${lodCounts[1]} · lontano ${lodCounts[2]} · ${insts.length} oggetti`;
    frames = 0; last = now; worst = 0;
  }
}

let lodTick = 0;
function loop() {
  requestAnimationFrame(loop);
  controls.update();
  windUniform.value = performance.now() / 1000;
  if (++lodTick % 6 === 0) updateBatches();
  renderer.info.autoReset = false; renderer.info.reset();
  if (aoOn) composer.render(); else renderer.render(scene, camera);
  measure();
}

(async () => {
  await loadAll();
  context(); grass(); buildYard(); buildBatches(); updateBatches(); resize();
  $("wait").remove();
  loop();
})();
