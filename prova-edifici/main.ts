// Prova degli edifici dell'età regia: le famiglie posano le capanne in una zona disegnata a mano
// (posaNelQuartiere del nucleo, le stesse regole del gioco), poi granaio, fosse, legnaia e aia posati "dal giocatore".
// Mostra le impronte sulla griglia da 2 m e le capienze calcolate dal nucleo.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import * as BufferUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { avanza, nuovoCantiere, preventivo, materialiMancanti, MATERIALI, type Materiale, type Preventivo, type StatoCantiere } from "../src/core/edifici";
import { capienze, impronta, posaNelQuartiere, puoPosare, vicinanzeFuoco, type ContestoPosa, type EdificiDati, type Edificio, type Rotazione } from "../src/core/edifici";
import { Rng } from "../src/core/rng";
import datiJson from "../data/edifici/eta_regia.json";
const DATI = datiJson as unknown as EdificiDati;

const NOMI: Record<string, string> = {
  capanna_ovale: "Capanna ovale", capanna_rettangolare: "Capanna rettangolare", capanna_grande: "Capanna grande del capo",
  granaio_pali: "Granaio su pali", fosse_granarie: "Fosse granarie nel tufo", legnaia: "Legnaia coperta", aia: "Aia di battitura",
};
const glbs = import.meta.glob("./asset/props/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const icons = import.meta.glob("./asset/icons/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const idOf = (p: string) => p.split("/").pop()!.replace(/\.(glb|png)$/, "");

const $ = (id: string) => document.getElementById(id)!;
const canvas = $("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
const RES = [1, 1.5, 2].filter((r) => r <= Math.max(1, window.devicePixelRatio || 1));
// ?telefono nell'indirizzo prova le scelte del telefono anche dal PC
const telefono = /Android|iPhone|iPad/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 820 || /[?&]telefono/.test(location.search);
let resIdx = 0;
renderer.setPixelRatio(RES[resIdx]);
renderer.shadowMap.enabled = true;
// telefono (come per gli alberi): ombre PCF semplici e ridisegnate solo quando la vista o la scena cambiano
renderer.shadowMap.type = telefono ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = !telefono;
renderer.localClippingEnabled = true;
// Neutral (Khronos PBR Neutral) al posto di ACES: stesso costo, ma tiene i colori veri dei materiali
// (ACES spinge paglia e argilla verso il verde-grigio e scurisce i mezzitoni)
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 1500);
camera.position.set(38, 34, 48);
Object.assign(window, { __cam: camera, __scena: scene, __renderer: renderer }); // per le misure automatiche
const controls = new OrbitControls(camera, canvas);
controls.target.set(2, 0, 0);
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
sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 260;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const sky = new Sky(); sky.scale.setScalar(2000);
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
  sun.position.copy(dir).multiplyScalar(140);
  sun.color.set(sera ? 0xffa868 : 0xfff1dc); sun.intensity = sera ? 2.2 : 3.0;
  hemi.intensity = sera ? 0.15 : 0.35;
  (scene as any).environmentIntensity = sera ? 0.45 : 0.8;
  renderer.toneMappingExposure = sera ? 1.0 : 0.85;
  const fogCol = sera ? 0xc99a7e : 0xb9c8d2;
  scene.fog = new THREE.Fog(fogCol, 140, 480);
  renderer.shadowMap.needsUpdate = true;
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
const yard = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), new THREE.MeshStandardMaterial({ map: yardTexture(), transparent: true, roughness: 1, depthWrite: false }));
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
        const mat = materialeEdificio(mesh.material as THREE.MeshStandardMaterial);
        parts.push({ geometry: mesh.geometry, material: mat, local: base.clone().multiply(mesh.matrixWorld) });
      });
      lods.push(parts);
    }
    protos[id] = { lods };
  }));
}

/** Sul telefono: Lambert col solo colore cotto (l'occlusione è già dentro la texture), niente normal map né
 *  riflessi dell'ambiente: è la parte che pesa sui pixel. Sul PC il materiale pieno con il rilievo. */
const CIELO_LAMBERT = 0.4; // tarato a occhio sul confronto PC/telefono con il tono Neutral
function materialeEdificio(m: THREE.MeshStandardMaterial): THREE.Material {
  if (!telefono) { const c = m.clone(); if (c.map) c.map.anisotropy = 4; return c; }
  // Lambert non legge la luce del cielo (scene.environment), che in questa scena e nel gioco fa gran parte
  // dell'illuminazione: senza, le capanne vengono quasi nere. La si rende con una luce propria uguale in ogni
  // direzione, presa dalla stessa texture (colore × CIELO_LAMBERT): una moltiplicazione in più, niente calcolo di luce.
  return new THREE.MeshLambertMaterial({ map: m.map, side: m.side, name: m.name, emissiveMap: m.map, emissive: new THREE.Color(CIELO_LAMBERT, CIELO_LAMBERT, CIELO_LAMBERT) });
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
// distanze dei livelli (scelta utente 2026-12-14: telefono 70/150 m); oltre 500 m l'edificio diventa la sua icona
const LOD_DIST = telefono ? [70, 150, 500] : [70, 170, 500];
type Batch = { im: THREE.InstancedMesh; local: THREE.Matrix4 };
const batches: Record<string, Batch[][]> = {};
// icone oltre l'ultimo livello: un punto per edificio con l'icona del tipo, sempre della stessa misura sullo schermo,
// fuori dalla nebbia; una chiamata di disegno per tipo
const iconeLontane: Record<string, THREE.Points> = {};
const texIcone: Record<string, THREE.Texture> = {};
function puntiIcona(id: string, n: number) {
  const url = Object.entries(icons).find(([p]) => idOf(p) === id)?.[1];
  if (!url) return null;
  texIcone[id] ??= new THREE.TextureLoader().load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setDrawRange(0, 0);
  const m = new THREE.PointsMaterial({ map: texIcone[id], size: telefono ? 30 : 36, sizeAttenuation: false, transparent: true, alphaTest: 0.2, fog: false, depthWrite: false });
  const pt = new THREE.Points(g, m); pt.frustumCulled = false; pt.renderOrder = 2;
  scene.add(pt); return pt;
}
function buildBatches() {
  const byId: Record<string, number> = {};
  for (const it of insts) byId[it.id] = (byId[it.id] ?? 0) + 1;
  for (const [id, n] of Object.entries(byId)) {
    // ombre portate solo dal livello vicino, il lontano non riceve nemmeno: le ombre sono il costo più grosso
    batches[id] = protos[id].lods.map((parts, lv) => parts.map((pt) => {
      const im = new THREE.InstancedMesh(pt.geometry, pt.material, n);
      im.castShadow = lv === 0; im.receiveShadow = lv < 2; im.frustumCulled = false; im.count = 0;
      scene.add(im); return { im, local: pt.local };
    }));
    const pt = puntiIcona(id, n); if (pt) iconeLontane[id] = pt;
  }
}
const lodCounts = [0, 0, 0, 0];
const tmpM = new THREE.Matrix4();
function updateBatches() {
  for (const lv of Object.values(batches)) lv.forEach((parts) => parts.forEach((b) => (b.im.count = 0)));
  lodCounts.fill(0);
  const nIcone: Record<string, number> = {};
  const cp = camera.position;
  for (const it of insts) {
    const d = cp.distanceTo(it.pos);
    const lv = d < LOD_DIST[0] ? 0 : d < LOD_DIST[1] ? 1 : d < LOD_DIST[2] ? 2 : 3;
    lodCounts[lv]++;
    if (lv === 3) {
      const pt = iconeLontane[it.id];
      if (pt) { const k = nIcone[it.id] = (nIcone[it.id] ?? 0); (pt.geometry.attributes.position as THREE.BufferAttribute).setXYZ(k, it.pos.x, it.pos.y + 8, it.pos.z); nIcone[it.id] = k + 1; }
      continue;
    }
    const levels = batches[it.id];
    for (const b of levels[Math.min(lv, levels.length - 1)]) b.im.setMatrixAt(b.im.count++, tmpM.multiplyMatrices(it.m, b.local));
  }
  for (const lv of Object.values(batches)) lv.forEach((parts) => parts.forEach((b) => { b.im.instanceMatrix.needsUpdate = true; }));
  for (const [id, pt] of Object.entries(iconeLontane)) { pt.geometry.setDrawRange(0, nIcone[id] ?? 0); pt.geometry.attributes.position.needsUpdate = true; }
  renderer.shadowMap.needsUpdate = true;
}

// ---------- villaggio: griglia da 2 m come nel gioco ----------
const S = 64, CELLA = 2, MEZZO = (S * CELLA) / 2;
const mondo = (cx: number, cy: number) => new THREE.Vector3(cx * CELLA - MEZZO, 0, cy * CELLA - MEZZO);
const linee = new THREE.Group(); scene.add(linee);
let seme = 7;
let moltiVillaggi = false;
const edifici: Edificio[] = [];

/** zona "disegnata a mano": un contorno irregolare, poi le celle col centro dentro (pari-dispari) */
function zonaAMano(rng: Rng): { poligono: [number, number][]; celle: Int32Array } {
  const pts: [number, number][] = [];
  const n = 14;
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n, r = 13 + (rng.int(1000) / 1000) * 6;
    pts.push([Math.round(30 + Math.cos(a) * r * 1.15), Math.round(30 + Math.sin(a) * r * 0.8)]);
  }
  const celle: number[] = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = x + 0.5, py = y + 0.5; let dentro = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
    if (dentro) celle.push(y * S + x);
  }
  return { poligono: pts, celle: Int32Array.from(celle) };
}

function contesto(occupa: Int32Array): ContestoPosa {
  const h = new Int32Array(S * S);
  for (let i = 0; i < S * S; i++) { const x = i % S, y = (i / S) | 0; h[i] = 3000 + Math.round(40 * Math.sin(x / 6) + 30 * Math.cos(y / 5)); }
  return { size: S, height: h, baseHeight: h, opera: new Uint8Array(S * S), water: new Uint16Array(S * S), veg: new Uint8Array(S * S), edificio: occupa };
}

function contorno(punti: THREE.Vector3[], colore: number, y = 0.06) {
  const g = new THREE.BufferGeometry().setFromPoints(punti.map((p) => p.clone().setY(y)));
  linee.add(new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: colore })));
}

function buildVillage() {
  insts.length = 0; edifici.length = 0; linee.clear();
  const rng = new Rng(seme);
  const occupa = new Int32Array(S * S);
  const c = contesto(occupa);
  const segna = (tipo: string, x: number, y: number, rot: Rotazione, colore: number) => {
    const p = impronta(DATI.edifici[tipo], x, y, rot);
    const ok = puoPosare(DATI, tipo, p, c);
    if (!ok.ok) return false;
    const e: Edificio = { id: edifici.length + 1, tipo, x, y, rot, cantiere: null, stato: 1 };
    edifici.push(e);
    for (const i of ok.celle) occupa[i] = e.id;
    const ctr = mondo(p.x0 + p.w / 2, p.y0 + p.h / 2);
    place(tipo, ctr.x, ctr.z, (rot * Math.PI) / 2);
    contorno([mondo(p.x0, p.y0), mondo(p.x0 + p.w, p.y0), mondo(p.x0 + p.w, p.y0 + p.h), mondo(p.x0, p.y0 + p.h)], colore);
    return true;
  };
  // edifici posati "dal giocatore": esattamente nella cella toccata
  segna("capanna_grande", 30, 30, 0, 0xffd27a);
  segna("granaio_pali", 36, 26, 1, 0x9fd3ff);
  segna("fosse_granarie", 23, 25, 0, 0x9fd3ff);
  segna("legnaia", 24, 35, 0, 0x9fd3ff);
  segna("aia", 50, 31, 0, 0xc6f28a);
  // zona del quartiere disegnata a mano: le famiglie posano le capanne da sole
  const z = zonaAMano(rng);
  contorno(z.poligono.map(([x, y]) => mondo(x, y)), 0xff8a5c, 0.08);
  const posate = posaNelQuartiere(DATI, z.celle, 40, c, rng);
  for (const p of posate) segna(p.tipo, p.x, p.y, p.rot, 0xffffff);
  // prova di carico: lo stesso villaggio ripetuto 3×3 (solo disegno, per misurare il telefono con centinaia di edifici)
  if (moltiVillaggi) {
    const base = insts.slice();
    for (const ox of [-1, 0, 1]) for (const oz of [-1, 0, 1]) {
      if (!ox && !oz) continue;
      const sp = new THREE.Matrix4().makeTranslation(ox * 128, 0, oz * 128);
      for (const it of base) insts.push({ id: it.id, m: sp.clone().multiply(it.m), pos: it.pos.clone().add(new THREE.Vector3(ox * 128, 0, oz * 128)), level: 0 });
    }
  }
  const k = capienze(DATI, edifici);
  const fuoco = vicinanzeFuoco(DATI, edifici).length;
  $("info").innerHTML = `${posate.length} capanne posate dalle famiglie nella zona · ${k.postiFamiglia} famiglie con casa<br>` +
    `granai ${(k.ciboKg / 1000).toFixed(0)} t di cibo (perdite ×${k.moltiplicatorePerditeCibo.toFixed(2)}) · legnaia ${(k.legnaKg / 1000).toFixed(0)} t · aia ${k.trebbiaturaHaStagione} ha a stagione<br>` +
    `coppie troppo vicine per il fuoco: ${fuoco}`;
}

// ---------- cantieri: il modello diviso per fasi, i mucchi di materiali, l'avanzamento del nucleo ----------
const glbCantieri = import.meta.glob("./asset/cantieri/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const pezzi: Record<string, THREE.Mesh> = {};
async function caricaCantieri() {
  await Promise.all(Object.values(glbCantieri).map(async (url) => {
    const b64 = url.slice(url.indexOf(",") + 1);
    const bin = atob(b64); const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const g = await loader.parseAsync(buf.buffer, "");
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      // il nome del nodo (es. capanna_ovale_F1, M_paglia) è sul genitore se il nodo ha più primitive
      const nome = /_F\d+_P\d+$|^M_|^A_|^U_/.test(mesh.name) ? mesh.name : mesh.parent?.name ?? mesh.name;
      const c = new THREE.Mesh(mesh.geometry, materialeEdificio(mesh.material as THREE.MeshStandardMaterial));
      c.applyMatrix4(mesh.matrixWorld); c.castShadow = true; c.receiveShadow = true;
      c.name = nome; pezzi[nome] = c;
    });
  }));
}

const NOMI_MAT: Record<Materiale, string> = { legnoDuro: "legno duro", legnoTenero: "legno tenero", paglia: "paglia", argilla: "argilla", pietra: "pietra" };
const NOMI_FASE: Record<string, string> = { taglio: "taglio del bosco", spianamento: "spianamento" };
type Sito = {
  tipo: string; gruppo: THREE.Group; prev: Preventivo; stato: StatoCantiere; giorno: number; finito: boolean;
  fasiModello: THREE.Mesh[]; faseDi: number[]; passoDi: number[]; passiFase: number[]; nFasiModello: number; hMax: number; quote: [number, number][]; piani: THREE.Plane[]; mucchi: Partial<Record<Materiale, Mucchio>>; alberi: THREE.InstancedMesh | null; alberiTot: number;
  attesa: Materiale[]; fermo: string[]; scala: THREE.Object3D | null; faseScala: number;
};
const siti: Sito[] = [];
let lavoratori = 4, portatori = 2;
/** calendario della prova: giorno dell'anno (0 = 1 gennaio) */
let calendario = 110;
const costruiti: Record<string, number> = {};
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const FINE_MESE = [31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
const data = (g: number) => { const m = FINE_MESE.findIndex((f) => g < f); return `${g - (m ? FINE_MESE[m - 1] : 0) + 1} ${MESI[m]}`; };
const KG_PORTATORE_GIORNO = 250; // [Ipotesi] kg portati al giorno da una persona da un deposito vicino (a spalla)

function nuovoSito(tipo: string, gx: number, gy: number, inBosco: boolean) {
  const d = DATI.edifici[tipo];
  const p = impronta(d, gx, gy, 0);
  // il preventivo si calcola su una griglia locale (i cantieri stanno fuori dalla griglia del villaggio)
  const q = impronta(d, 10, 10, 0);
  const celle: number[] = [];
  for (let y = q.y0; y < q.y0 + q.h; y++) for (let x = q.x0; x < q.x0 + q.w; x++) celle.push(y * S + x);
  const veg = new Uint8Array(S * S); if (inBosco) for (const i of celle) veg[i] = 3;
  const h = new Int32Array(S * S).fill(3000); h[celle[0]] += 60; // un po' di pendenza: 60 cm da spianare
  const prev = preventivo(DATI, tipo, celle, { height: h, veg }, { costruiti: costruiti[tipo] ?? 0 });
  const gruppo = new THREE.Group();
  const ctr = mondo(p.x0 + p.w / 2, p.y0 + p.h / 2); gruppo.position.copy(ctr); scene.add(gruppo);
  // il modello: per ogni fase dell'edificio i suoi passi in ordine di lavoro (<tipo>_F<k>_P<j>): prima ciò che
  // regge, poi ciò che vi poggia sopra (pali di colmo, trave di colmo, pali del giro, anello, puntoni...).
  // Le fasi di terreno (taglio e spianamento) non hanno modello.
  const fasiModello: THREE.Mesh[] = [], faseDi: number[] = [], passoDi: number[] = [], passiFase: number[] = [];
  let hMax = 0;
  const quote: [number, number][] = [];
  for (let k = 0; pezzi[`${tipo}_F${k}_P0`]; k++) {
    let j = 0;
    for (; pezzi[`${tipo}_F${k}_P${j}`]; j++) {
      const m = pezzi[`${tipo}_F${k}_P${j}`].clone(); m.material = (m.material as THREE.Material).clone();
      m.visible = false; gruppo.add(m); fasiModello.push(m); faseDi.push(k); passoDi.push(j);
      // quota più bassa e più alta del passo: il passo cresce dal suo fondo alla sua cima
      const b = new THREE.Box3().setFromObject(m);
      quote.push([b.min.y, b.max.y]); hMax = Math.max(hMax, b.max.y);
    }
    passiFase.push(j);
  }
  const nFasiModello = passiFase.length;
  const piani = fasiModello.map(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), 0));
  fasiModello.forEach((m, k) => { (m.material as THREE.Material).clippingPlanes = [piani[k]]; (m.material as THREE.Material).clipShadows = true; });
  // scala a pioli appoggiata al muro (lato +Z), dalle prime fasi in altezza fino alla fine
  let scala: THREE.Object3D | null = null;
  const faseScala = prev.fasi.findIndex((f) => /pareti|graticcio|travi|piano/.test(f.nome));
  if (pezzi["A_scala"] && fasiModello.length) {
    // coordinate locali: il gruppo non ha ancora la matrice del mondo aggiornata, quindi il box è nel sistema del gruppo
    const muro = new THREE.Box3();
    fasiModello.forEach((m, i) => { if (faseDi[i] === 0) muro.union(new THREE.Box3().setFromObject(m)); });
    const lean = 0.26;
    const inner = pezzi["A_scala"].clone(); inner.rotation.y = Math.PI / 2;
    const outer = new THREE.Group(); outer.add(inner);
    outer.position.set(0, 0, muro.max.z + 0.95); outer.rotation.x = -lean;
    outer.visible = false; gruppo.add(outer); scala = outer;
  }
  // materiali davanti al cantiere: un mucchio per materiale, fatto dei pezzi davvero presenti
  const mucchi: Partial<Record<Materiale, Mucchio>> = {};
  const usati = MATERIALI.filter((m) => d.materialiKg[m]);
  usati.forEach((mat, i) => {
    const kgMax = (d.materialiKg[mat] ?? 0) + (mat === "paglia" ? prev.pagliaDalTaglioKg : 0);
    const mu = nuovoMucchio(mat, kgMax); if (!mu) return;
    mu.oggetto.position.set(p.w + 1.5, 0, (i - (usati.length - 1) / 2) * 3.8); mu.oggetto.rotation.y = Math.PI / 2;
    gruppo.add(mu.oggetto); mucchi[mat] = mu;
  });
  // alberi del bosco da tagliare: coni semplici, spariscono col taglio
  let alberi: THREE.InstancedMesh | null = null, alberiTot = 0;
  if (inBosco) {
    alberiTot = Math.max(3, Math.round(celle.length * 0.7));
    const geo = new THREE.ConeGeometry(1.1, 4.5, 7); geo.translate(0, 3.1, 0);
    const tronco = new THREE.CylinderGeometry(0.15, 0.2, 1.2, 6); tronco.translate(0, 0.6, 0);
    const { mergeGeometries } = BufferUtils;
    const g = mergeGeometries([geo.toNonIndexed(), tronco.toNonIndexed()]);
    alberi = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x3f5a2a, roughness: 0.95 }), alberiTot);
    alberi.castShadow = true;
    const r = new Rng(gx * 31 + gy); const m4 = new THREE.Matrix4();
    for (let k = 0; k < alberiTot; k++) { m4.makeTranslation((r.int(1000) / 1000 - 0.5) * p.w * 2, 0, (r.int(1000) / 1000 - 0.5) * p.h * 2); alberi.setMatrixAt(k, m4); }
    gruppo.add(alberi);
  }
  const sito: Sito = { tipo, gruppo, prev, stato: nuovoCantiere(), giorno: 0, finito: false, fasiModello, faseDi, passoDi, passiFase, nFasiModello, hMax, quote, piani, mucchi, alberi, alberiTot, attesa: [], fermo: [], scala, faseScala };
  siti.push(sito); mostraSito(sito);
}

// ---------- mucchi a pezzi: si vede esattamente quanto materiale c'è sul posto ----------
// Pezzi [Ipotesi, misure del modello]: palo di quercia 3,2 m Ø 18 cm ≈ 60 kg; fascio di verghe 2 m Ø 28 cm ≈ 35 kg;
// fascio di paglia 1,5 m Ø 38 cm ≈ 12 kg; sasso 26×24×20 cm ≈ 30 kg. Pila a piramide di 'base' pezzi per fila,
// 'file' file affiancate in lunghezza, poi una pila nuova accanto. L'argilla è terra sciolta: un mucchio che cresce.
const PEZZI: Partial<Record<Materiale, { kg: number; d: number; base: number; file: number; passo: number }>> = {
  legnoDuro: { kg: 60, d: 0.18, base: 7, file: 1, passo: 0 },
  legnoTenero: { kg: 35, d: 0.28, base: 5, file: 1, passo: 0 },
  paglia: { kg: 12, d: 0.38, base: 5, file: 2, passo: 1.55 },
  pietra: { kg: 30, d: 0.27, base: 5, file: 3, passo: 0.29 },
};
type Mucchio = { mat: Materiale; oggetto: THREE.Object3D; im: THREE.InstancedMesh | null; posti: THREE.Matrix4[]; kgPezzo: number; mucchio: THREE.Mesh | null };
function nuovoMucchio(mat: Materiale, kgMax: number): Mucchio | null {
  const P = PEZZI[mat];
  if (!P) {
    const base = pezzi[`M_${mat}`]; if (!base) return null;
    const m = base.clone(); m.visible = false;
    return { mat, oggetto: m, im: null, posti: [], kgPezzo: 0, mucchio: m };
  }
  const pz = pezzi[`U_${mat}`]; if (!pz) return null;
  const n = Math.min(600, Math.ceil(kgMax / P.kg) + 2);
  // posti dal basso verso l'alto, una pila dopo l'altra: si usano gli ultimi per primi (si prende dalla cima)
  const posti: THREE.Matrix4[] = [];
  const r = new Rng(n * 7 + P.base);
  const larga = P.base * P.d + 0.5;
  for (let pila = 0; posti.length < n; pila++) {
    for (let fila = 0; fila < P.base && posti.length < n; fila++) {
      const quanti = P.base - fila;
      for (let j = 0; j < quanti && posti.length < n; j++) {
        for (let q = 0; q < P.file && posti.length < n; q++) {
          const z = pila * larga + P.d / 2 + (j + fila / 2) * P.d;
          const x = (q - (P.file - 1) / 2) * P.passo + (r.int(100) / 100 - 0.5) * 0.08;
          const y = fila * P.d * 0.87;
          const giro = mat === "pietra" ? (r.int(628) / 100) : (r.int(100) / 100 - 0.5) * 0.06;
          posti.push(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(giro)).multiply(pz.matrix));
        }
      }
    }
  }
  const im = new THREE.InstancedMesh(pz.geometry, pz.material, n);
  im.castShadow = true; im.receiveShadow = true; im.count = 0;
  posti.forEach((m4, k) => im.setMatrixAt(k, m4));
  return { mat, oggetto: im, im, posti, kgPezzo: P.kg, mucchio: null };
}
function mostraMucchio(m: Mucchio, kg: number) {
  if (m.mucchio) { m.mucchio.visible = kg > 20; m.mucchio.scale.setScalar(Math.cbrt(Math.max(kg, 1) / 1000)); return; }
  // pezzi interi: un fascio a metà portato non c'è ancora, uno a metà usato è già sul tetto
  m.im!.count = Math.max(0, Math.min(m.posti.length, Math.floor(kg / m.kgPezzo + 1e-6)));
}

/** traduce lo stato del nucleo in quello che si vede */
function mostraSito(s: Sito) {
  const nTerreno = s.prev.fasi.length - s.nFasiModello; // taglio e spianamento vengono prima
  const fase = s.stato.fase, quota = s.finito ? 1 : s.stato.giornateFase / (s.prev.fasi[fase]?.giornate || 1);
  s.fasiModello.forEach((m, k) => {
    const idx = nTerreno + s.faseDi[k];
    // la fase in corso: i suoi passi uno dopo l'altro (parti uguali del lavoro), ognuno cresce dal basso
    const n = s.passiFase[s.faseDi[k]];
    const q = idx < fase || s.finito ? 1 : idx === fase ? Math.min(1, Math.max(0, quota * n - s.passoDi[k])) : 0;
    m.visible = q > 0;
    const [h0, h1] = s.quote[k];
    const h = q >= 1 ? s.hMax + 1 : h0 + 0.03 + q * (h1 - h0);
    s.piani[k].constant = s.gruppo.position.y + h;
  });
  if (s.scala) s.scala.visible = !s.finito && s.faseScala >= 0 && fase >= s.faseScala;
  if (s.alberi) {
    const tagliati = fase > 0 || s.finito ? s.alberiTot : Math.floor(quota * s.alberiTot);
    s.alberi.count = s.alberiTot - tagliati;
  }
  // mucchi: i kg arrivati e non ancora usati (la fase in corso consuma in proporzione al lavoro fatto)
  const f = s.prev.fasi[fase];
  for (const mat of MATERIALI) {
    const m = s.mucchi[mat]; if (!m) continue;
    let kg = s.stato.arrivati[mat] ?? 0;
    if (f && f.materiali[mat]) kg -= f.materiali[mat]! * quota;
    mostraMucchio(m, s.finito ? 0 : kg);
  }
}

function giornoDiLavoro(s: Sito) {
  if (s.finito) return;
  // i portatori portano prima ciò che serve alla fase in corso, poi il resto
  const manca = materialiMancanti(s.prev, s.stato);
  const fase = s.prev.fasi[s.stato.fase];
  const ordine = MATERIALI.filter((m) => manca[m]).sort((a, b) => Number(!fase?.materiali[b]) - Number(!fase?.materiali[a]) || 0);
  let capacita = portatori * KG_PORTATORE_GIORNO;
  const portati: Partial<Record<Materiale, number>> = {};
  for (const m of ordine) { if (capacita <= 0) break; const q = Math.min(capacita, manca[m]!); portati[m] = q; capacita -= q; }
  const r = avanza(s.prev, s.stato, lavoratori, portati, { giorno: calendario, giorni: 1 });
  s.stato = r.stato; s.attesa = r.attesaMateriali; s.fermo = r.fermo; s.giorno++;
  if (r.finito && !s.finito) costruiti[s.tipo] = (costruiti[s.tipo] ?? 0) + 1;
  s.finito = r.finito;
  mostraSito(s);
}

function testoCantieri() {
  return siti.map((s) => {
    const f = s.prev.fasi[s.stato.fase];
    const nome = DATI.edifici[s.tipo].nome;
    if (s.finito) return `<b>${nome}</b>: finito in ${s.giorno} giorni`;
    const fatto = s.prev.fasi.slice(0, s.stato.fase).reduce((a, x) => a + x.giornate, 0) + s.stato.giornateFase;
    const att = s.fermo.includes("asciugatura") ? ` · l'argilla asciuga (${s.stato.asciuga ?? 0} g)`
      : s.fermo.includes("stagione") ? " · fermo per il gelo"
      : s.attesa.length ? ` · aspetta ${s.attesa.map((m) => NOMI_MAT[m]).join(", ")}` : "";
    return `<b>${nome}</b>: ${NOMI_FASE[f.nome] ?? f.nome} · ${Math.round((100 * fatto) / s.prev.giornateTotali)}% · giorno ${s.giorno}${att}`;
  }).join("<br>") + `<br><i>${data(calendario)}</i>` +
    (siti.some((s) => s.prev.riduzioneEsperienza > 0) ? ` · esperienza: ${siti.map((s) => `${DATI.edifici[s.tipo].nome.split(" ")[0].toLowerCase()} −${Math.round(s.prev.riduzioneEsperienza * 100)}%`).join(", ")}` : "");
}

let corre = false, ultimoGiorno = 0;
function aggiornaCantieri(now: number) {
  if (!corre || now - ultimoGiorno < 600) return;
  ultimoGiorno = now;
  siti.forEach(giornoDiLavoro);
  renderer.shadowMap.needsUpdate = true; // il cantiere è cresciuto: l'ombra cambia
  calendario = (calendario + 1) % 365;
  $("cantieri").innerHTML = testoCantieri();
  if (siti.every((s) => s.finito)) { corre = false; tog("bVia", false); $("bVia").textContent = "Ricomincia"; }
}

function preparaCantieri() {
  calendario = +($("inizio") as HTMLSelectElement).value;
  for (const s of siti) scene.remove(s.gruppo);
  siti.length = 0;
  nuovoSito("capanna_ovale", 12, 74, true);
  nuovoSito("capanna_grande", 21, 74, false);
  nuovoSito("granaio_pali", 30, 74, false);
  nuovoSito("legnaia", 37, 74, true);
  $("cantieri").innerHTML = testoCantieri();
}

// ---------- post-processing: occlusione ambientale ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.2, samples: telefono ? 8 : 12 });
composer.addPass(gtao);
composer.addPass(new OutputPass());
// occlusione a schermo spenta sul telefono: negli edifici è già cotta nella texture
let aoOn = !telefono;
gtao.enabled = aoOn;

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
$("bOmbre").onclick = () => { sun.castShadow = !sun.castShadow; tog("bOmbre", sun.castShadow); renderer.shadowMap.needsUpdate = true; };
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
$("bCantiere").onclick = () => {
  const on = $("pannello").style.display !== "block";
  $("pannello").style.display = on ? "block" : "none"; tog("bCantiere", on);
  if (on) { controls.target.copy(mondo(20, 74)); camera.position.copy(mondo(20, 74)).add(new THREE.Vector3(5, 13, 22)); }
  else { controls.target.set(2, 0, 0); camera.position.set(38, 34, 48); }
};
$("inizio").onchange = () => { if (!corre) { preparaCantieri(); $("bVia").textContent = "Via"; } };
$("bVia").onclick = () => {
  if (siti.every((s) => s.finito)) preparaCantieri();
  corre = !corre; tog("bVia", corre); $("bVia").textContent = corre ? "Pausa" : "Via";
};
$("lav").oninput = () => { lavoratori = +($("lav") as HTMLInputElement).value; $("lavN").textContent = String(lavoratori); };
$("por").oninput = () => { portatori = +($("por") as HTMLInputElement).value; $("porN").textContent = String(portatori); };
$("bNuovo").onclick = () => { seme++; rifaiVillaggio(); };
function rifaiVillaggio() {
  buildVillage();
  for (const lv of Object.values(batches)) lv.forEach((parts) => parts.forEach((b) => { scene.remove(b.im); b.im.dispose(); }));
  for (const k of Object.keys(batches)) delete batches[k];
  for (const [k, pt] of Object.entries(iconeLontane)) { scene.remove(pt); pt.geometry.dispose(); (pt.material as THREE.Material).dispose(); delete iconeLontane[k]; }
  buildBatches(); updateBatches();
}
$("bMolti").onclick = () => {
  moltiVillaggi = !moltiVillaggi; tog("bMolti", moltiVillaggi);
  controls.maxDistance = moltiVillaggi ? 800 : 120; // fino a 800 m per vedere le icone oltre i 500
  rifaiVillaggio();
};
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
    $("lod").textContent = `LOD vicino ${lodCounts[0]} · medio ${lodCounts[1]} · lontano ${lodCounts[2]} · icone ${lodCounts[3]} · ${insts.length} edifici · ${telefono ? "modo telefono" : "modo PC"}`;
    frames = 0; last = now; worst = 0;
  }
}

let lodTick = 0;
const ultimaCam = new THREE.Vector3(1e9, 0, 0);
function loop() {
  requestAnimationFrame(loop);
  controls.update();
  windUniform.value = performance.now() / 1000;
  // i livelli si ricalcolano solo quando la camera si muove (prima: 10 volte al secondo anche da ferma)
  if (++lodTick % 6 === 0 && (camera.position.distanceToSquared(ultimaCam) > 0.25)) { ultimaCam.copy(camera.position); updateBatches(); }
  aggiornaCantieri(performance.now());
  renderer.info.autoReset = false; renderer.info.reset();
  if (aoOn) composer.render(); else renderer.render(scene, camera);
  measure();
}

(async () => {
  await loadAll();
  await caricaCantieri();
  grass(); buildVillage(); preparaCantieri(); buildBatches(); updateBatches(); resize();
  $("wait").remove();
  tog("bAO", aoOn);
  loop();
})();
