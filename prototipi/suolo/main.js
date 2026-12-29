// Prototipo isolato: geometria = patch reale della v4 (invariata). Confronta texture, normal map e LOD.
// Non modifica quote, collisioni o solver. Parametri: ?v=A|B|C|D  &cam=vicino|panorama
import * as THREE from "three";

const q = new URLSearchParams(location.search);
const VARIANTE = q.get("v") ?? "C", CAMERA = q.get("cam") ?? "vicino";
const info = document.getElementById("info");

// ---- texture procedurali (sostituibili con texture reali CC0) ----
function rumore(seme) { let s = seme >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function valoreRumore(size, oct, seme) {
  const out = new Float32Array(size * size);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const g = Math.max(2, 4 << o), r = rumore(seme + o * 97), grid = new Float32Array((g + 1) * (g + 1)).map(() => r());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * g, fy = (y / size) * g, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const a = grid[iy * (g + 1) + ix], b = grid[iy * (g + 1) + ix + 1], c = grid[(iy + 1) * (g + 1) + ix], d = grid[(iy + 1) * (g + 1) + ix + 1];
      const v = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      out[y * size + x] += v * amp;
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
function texturaColore(size) {
  const h = valoreRumore(size, 5, 11), c = document.createElement("canvas"); c.width = c.height = size;
  const ctx = c.getContext("2d"), img = ctx.createImageData(size, size);
  const sabbia = [196, 170, 124], terra = [128, 104, 72], ghiaia = [150, 140, 128];
  for (let i = 0; i < h.length; i++) {
    const t = h[i], g = valoreRumore(1, 1, 0); void g;
    const a = t < 0.5 ? sabbia : terra, bb = t < 0.7 ? a : ghiaia, k = Math.abs(t - 0.5) * 2;
    img.data[i * 4] = a[0] + (bb[0] - a[0]) * k; img.data[i * 4 + 1] = a[1] + (bb[1] - a[1]) * k; img.data[i * 4 + 2] = a[2] + (bb[2] - a[2]) * k; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return c;
}
function texturaNormale(size) {
  const h = valoreRumore(size, 6, 23), c = document.createElement("canvas"); c.width = c.height = size;
  const ctx = c.getContext("2d"), img = ctx.createImageData(size, size), forza = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const L = h[y * size + ((x - 1 + size) % size)], R = h[y * size + ((x + 1) % size)], U = h[((y - 1 + size) % size) * size + x], D = h[((y + 1) % size) * size + x];
    let nx = (L - R) * forza, ny = (U - D) * forza, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4; img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return c;
}
function texMappa(canvas, ripeti) {
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(ripeti, ripeti);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---- geometria reale: patch v4 ----
const patch = await (await fetch("./patch.json")).json();
const N = patch.n, M = patch.cellaM;
const geo = new THREE.PlaneGeometry(N * M, N * M, N, N);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
  const k = j * (N + 1) + i, quota = patch.altezzeCm[k] / 100 - 70;
  pos.setY(k, quota);
}
geo.computeVertexNormals();

// ---- materiali per variante ----
const cc = texturaColore(512), cn = texturaNormale(512);
const mappaCol = texMappa(cc, 8), mappaNor = texMappa(cn, 8);
const mappaColBassa = texMappa(cc, 8), mappaNorBassa = texMappa(cn, 8);
const piatto = new THREE.MeshStandardMaterial({ color: 0xa9906a, roughness: 1 });
const colore = new THREE.MeshStandardMaterial({ map: mappaCol, roughness: 1 });
const colNor = new THREE.MeshStandardMaterial({ map: mappaCol, normalMap: mappaNor, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1 });
const lod = new THREE.MeshStandardMaterial({ map: mappaColBassa, normalMap: mappaNorBassa, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1 });

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scena = new THREE.Scene(); scena.background = new THREE.Color(0xcfd8e0);
scena.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.2));
const sole = new THREE.DirectionalLight(0xfff1dd, 2.2); sole.position.set(-40, 60, 30); scena.add(sole);

const mesh = new THREE.Mesh(geo, piatto); scena.add(mesh);
const cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 500);
if (CAMERA === "vicino") { cam.position.set(-3, 2.2, 3.5); cam.lookAt(0, 0, 0); }
else { cam.position.set(-48, 38, 48); cam.lookAt(0, 0, 0); }

const varianti = {
  A: () => (mesh.material = piatto),
  B: () => (mesh.material = colore),
  C: () => (mesh.material = colNor),
  D: () => (mesh.material = colNor),
};
varianti[VARIANTE]?.();
// D: LOD — oltre 25 m di distanza si usa la texture ridotta e si spegne la normal map
let lodAttivo = VARIANTE === "D";

const byteTex = (s) => (s * s * 4) * 4 / 3; // RGBA8 con mipmap
const memoria = {
  A: 0,
  B: byteTex(512) / 1e6,
  C: (byteTex(512) * 2) / 1e6,
  D: (byteTex(512) * 2 + byteTex(64) * 2) / 1e6,
};
const t0 = performance.now(); let frame = 0;
function ciclo() {
  if (lodAttivo) {
    const d = cam.position.distanceTo(new THREE.Vector3(0, 0, 0));
    mesh.material = d > 25 ? lod : colNor;
  }
  renderer.render(scena, cam); frame++;
  requestAnimationFrame(ciclo);
}
ciclo();
window.__pronto = true;
window.__stat = () => ({ variante: VARIANTE, cam: CAMERA, fps: frame / ((performance.now() - t0) / 1000), memoriaTexMB: memoria[VARIANTE], triangoli: geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3 });
info.textContent = `variante ${VARIANTE} · camera ${CAMERA} · patch v4 ${N}×${N} celle da ${M} m · memoria texture ${memoria[VARIANTE].toFixed(2)} MB (stima)`;
