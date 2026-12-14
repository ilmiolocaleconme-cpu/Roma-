// Pagina di prova degli alberi: due viste.
// "crescita": per ogni specie le cinque fasi (piantina, giovane, adulto, vecchio, ceppo) in fila, a grandezza vera.
// "bosco": un bosco misto sui colli, alberi di riva e canneti lungo un fosso, con istanze e livelli di dettaglio,
// per misurare fps e triangoli. Le foglie sono un nodo a parte: in inverno spariscono per le specie che le perdono.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Scena, telefono } from "../src/render/scena";
import { suolo } from "../src/render/texture";

const glbs = import.meta.glob("./asset/trees/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const metas = import.meta.glob("./asset/trees/*.json", { eager: true, import: "default" }) as Record<string, Meta>;
type Meta = { id: string; nome: string; tipo: string; sempreverde?: boolean; fasi: { fase: string; altezza_m: number; triangoli_lod: number[] }[] };
const ALBERI = ["quercia", "leccio", "olmo", "pioppo", "salice", "ontano", "fico", "corniolo"];
const CANNE = ["canna_palustre", "tifa", "giunco"];
const FASI = ["piantina", "giovane", "adulto", "vecchio", "ceppo"];
const NOMEFASE: Record<string, string> = { piantina: "piantina", giovane: "giovane", adulto: "adulto", vecchio: "vecchio", ceppo: "ceppo" };

const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !telefono });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, telefono ? 1 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 8000);
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.47; controls.minDistance = 2; controls.maxDistance = 600;
const scena = new Scena(renderer, scene, camera);

const det = suolo();
det.map.repeat.set(120, 120); det.normal.repeat.set(120, 120);
const prato = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.53, 0.3).convertSRGBToLinear().multiplyScalar(1.25), map: det.map, normalMap: det.normal, roughness: 0.95 }));
prato.receiveShadow = true;
scene.add(prato);
// fosso d'acqua per le canne e gli alberi di riva
const acqua = new THREE.Mesh(new THREE.PlaneGeometry(14, 400).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.24, 0.24).convertSRGBToLinear(), roughness: 0.15, metalness: 0.1 }));
acqua.position.set(-60, 0.03, 0); scene.add(acqua);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize); resize();

function decodifica(url: string): ArrayBuffer {
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

// ---------- materiali: foglie a soglia, vento, stagione ----------
const vento = { uniform: { value: 0 }, forza: { value: 1 } };
const fogliame: { mat: THREE.MeshStandardMaterial; base: THREE.Color; sempre: boolean }[] = [];
function preparaFoglie(m: THREE.MeshStandardMaterial, sempre: boolean) {
  m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTempo = vento.uniform; sh.uniforms.uForza = vento.forza;
    sh.vertexShader = "uniform float uTempo; uniform float uForza;\n" + sh.vertexShader.replace("#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wp = (instanceMatrix * vec4(position, 1.0)).xyz;
      #else
        vec3 wp = position;
      #endif
      float h = max(position.y, 0.0);
      float k = uForza * 0.025 * h;
      transformed.x += sin(uTempo * 1.7 + wp.x * 0.35 + wp.z * 0.2) * k + sin(uTempo * 4.3 + wp.z) * k * 0.3;
      transformed.z += cos(uTempo * 1.3 + wp.z * 0.3) * k * 0.6;`);
  };
  fogliame.push({ mat: m, base: m.color.clone(), sempre });
}

// ---------- caricamento ----------
type Parte = { geo: THREE.BufferGeometry; mat: THREE.Material; foglie: boolean };
type Proto = { lods: Parte[][]; altezza: number; tri: number[] };
const protos: Record<string, Proto> = {};
const metaDi: Record<string, Meta> = {};
for (const [p, m] of Object.entries(metas)) metaDi[m.id] = m;

async function carica() {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  // un file per specie con tutte le fasi: i nodi si chiamano <specie>_<fase>_LOD<n>_<legno|foglie>
  for (const [path, url] of Object.entries(glbs)) {
    const specie = path.split("/").pop()!.replace(".glb", "");
    const meta = metaDi[specie];
    const g = await loader.parseAsync(decodifica(url), "");
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      // con più materiali il nodo diventa un gruppo e le mesh figlie prendono il nome della mesh, non del nodo:
      // vale il nome del gruppo
      const re = /^(.+)_LOD(\d)_(legno|foglie)/;
      const r = re.exec(o.parent?.name ?? "") || re.exec(o.name);
      if (!r) return;
      const nome = r[1];
      // la quantizzazione meshopt salva le posizioni come interi normalizzati in [-1, 1] e mette la scala nel nodo:
      // si passa a float prima di applicare la matrice, altrimenti i valori vengono tagliati a [-1, 1]
      const geo = m.geometry.clone();
      for (const at of ["position", "normal"]) {
        const a = geo.getAttribute(at) as THREE.BufferAttribute | undefined; if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
        geo.setAttribute(at, new THREE.BufferAttribute(f, 3));
      }
      geo.applyMatrix4(m.matrixWorld);
      const mat = m.material as THREE.MeshStandardMaterial;
      if (r[3] === "foglie" && !fogliame.some((x) => x.mat === mat)) preparaFoglie(mat, !!meta?.sempreverde || meta?.tipo === "canneto");
      if (!protos[nome]) {
        const fase = meta?.fasi.find((x) => nome.endsWith("_" + x.fase));
        protos[nome] = { lods: [[], [], []], altezza: fase?.altezza_m ?? 1, tri: fase?.triangoli_lod ?? [0, 0, 0] };
      }
      protos[nome].lods[+r[2]].push({ geo, mat, foglie: r[3] === "foglie" });
    });
  }
}

// ---------- istanze con livelli di dettaglio ----------
type Albero = { proto: string; pos: THREE.Vector3; rot: number; sc: number; etichetta?: string };
let alberi: Albero[] = [];
const gruppi: Record<string, THREE.InstancedMesh[][]> = {}; // proto -> lod -> parti
const radice = new THREE.Group(); scene.add(radice);
const SOGLIE = telefono ? [35, 110] : [60, 180];

function costruisciIstanze() {
  radice.clear();
  for (const k of Object.keys(gruppi)) delete gruppi[k];
  const conta: Record<string, number> = {};
  for (const a of alberi) conta[a.proto] = (conta[a.proto] ?? 0) + 1;
  for (const [p, n] of Object.entries(conta)) {
    const pr = protos[p]; if (!pr) continue;
    gruppi[p] = pr.lods.map((parti) => parti.map((pt) => {
      const im = new THREE.InstancedMesh(pt.geo, pt.mat, n);
      im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false;
      radice.add(im); return im;
    }));
  }
}

const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), asse = new THREE.Vector3(0, 1, 0);
let triangoli = 0;
function aggiornaLod() {
  for (const g of Object.values(gruppi)) for (const l of g) for (const im of l) im.count = 0;
  triangoli = 0;
  const cam = camera.position;
  for (const a of alberi) {
    const g = gruppi[a.proto]; if (!g) continue;
    const d = a.pos.distanceTo(cam) / Math.max(0.4, a.sc);
    const l = d < SOGLIE[0] ? 0 : d < SOGLIE[1] ? 1 : 2;
    q.setFromAxisAngle(asse, a.rot); sc.setScalar(a.sc); mtx.compose(a.pos, q, sc);
    for (const im of g[l]) { im.setMatrixAt(im.count++, mtx); triangoli += (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3; }
  }
  for (const g of Object.values(gruppi)) for (const l of g) for (const im of l) im.instanceMatrix.needsUpdate = true;
}

// ---------- viste ----------
let seme = 7;
const rnd = () => ((seme = (seme * 16807) % 2147483647) / 2147483647);
let vista: "crescita" | "bosco" = "crescita";

function vistaCrescita() {
  alberi = [];
  let x = 0;
  ALBERI.forEach((s, j) => {
    const z = -j * 24;
    FASI.forEach((f, i) => {
      const p = `${s}_${f}`; if (!protos[p]) return;
      alberi.push({ proto: p, pos: new THREE.Vector3(i * 18, 0, z), rot: 0.6, sc: 1, etichetta: i === 2 ? `${metaDi[s]?.nome ?? s}` : undefined });
    });
    x = Math.max(x, FASI.length * 18);
  });
  CANNE.forEach((s, i) => alberi.push({ proto: `${s}_cespo`, pos: new THREE.Vector3(i * 8, 0, 24), rot: 0, sc: 1, etichetta: metaDi[s]?.nome ?? s }));
  controls.target.set(36, 0, -84); camera.position.set(36, 125, 40);
}

function vistaBosco() {
  alberi = [];
  // bosco misto sul colle (est): querce e lecci adulti e vecchi, giovani e piantine sotto
  const colle = ["quercia", "quercia", "leccio", "leccio", "olmo", "corniolo", "fico"];
  for (let i = 0; i < (telefono ? 420 : 700); i++) {
    const x = 10 + rnd() * 240, z = -150 + rnd() * 300;
    const s = colle[Math.floor(rnd() * colle.length)];
    const r = rnd(); const f = r < 0.12 ? "piantina" : r < 0.35 ? "giovane" : r < 0.88 ? "adulto" : "vecchio";
    alberi.push({ proto: `${s}_${f}`, pos: new THREE.Vector3(x, 0, z), rot: rnd() * 6.28, sc: 0.85 + rnd() * 0.3 });
  }
  for (let i = 0; i < 25; i++) alberi.push({ proto: `${colle[i % 3]}_ceppo`, pos: new THREE.Vector3(-5 + rnd() * 12, 0, -150 + rnd() * 300), rot: rnd() * 6.28, sc: 1 });
  // riva: salici, pioppi, ontani a 8-30 m dall'acqua
  const riva = ["salice", "pioppo", "ontano", "salice"];
  for (let i = 0; i < 160; i++) {
    const lato = rnd() < 0.5 ? -1 : 1;
    const x = -60 + lato * (13 + rnd() * 20), z = -190 + rnd() * 380;
    const r = rnd(); const f = r < 0.15 ? "giovane" : r < 0.9 ? "adulto" : "vecchio";
    alberi.push({ proto: `${riva[Math.floor(rnd() * riva.length)]}_${f}`, pos: new THREE.Vector3(x, 0, z), rot: rnd() * 6.28, sc: 0.85 + rnd() * 0.3 });
  }
  // canneto: fascia fitta e continua su entrambe le rive (tifa nell'acqua bassa, canna sulla riva, giunco fuori)
  const passo = telefono ? 2.2 : 1.6;
  for (let z = -195; z < 195; z += passo) for (const lato of [-1, 1]) {
    const j = () => (rnd() - 0.5) * passo;
    alberi.push({ proto: "tifa_cespo", pos: new THREE.Vector3(-60 + lato * (5.6 + rnd()), 0, z + j()), rot: rnd() * 6.28, sc: 0.85 + rnd() * 0.3 });
    for (const off of [7.6, 9.8]) alberi.push({ proto: "canna_palustre_cespo", pos: new THREE.Vector3(-60 + lato * (off + (rnd() - 0.5) * 1.2), 0, z + j()), rot: rnd() * 6.28, sc: 0.85 + rnd() * 0.3 });
    if (rnd() < 0.5) alberi.push({ proto: "giunco_cespo", pos: new THREE.Vector3(-60 + lato * (11.5 + rnd() * 2), 0, z + j()), rot: rnd() * 6.28, sc: 0.8 + rnd() * 0.4 });
  }
  controls.target.set(-20, 6, 0); camera.position.set(-140, 45, 110);
}

function cambiaVista() {
  if (vista === "crescita") vistaCrescita(); else vistaBosco();
  costruisciIstanze(); aggiornaLod(); etichette();
  (document.getElementById("bVista") as HTMLButtonElement).textContent = `Vista: ${vista}`;
  info();
}

function info() {
  const specie = new Set(alberi.map((a) => a.proto.split("_").slice(0, -1).join("_"))).size;
  document.getElementById("info")!.textContent = `${alberi.length} piante · ${specie} specie · stagione: ${STAGIONI[stagione]}`;
}

// ---------- stagioni ----------
const STAGIONI = ["primavera", "estate", "autunno", "inverno"];
let stagione = 1;
const TINTA = [new THREE.Color(1.15, 1.25, 0.95), new THREE.Color(1, 1, 1), new THREE.Color(1.5, 1.05, 0.45), new THREE.Color(0.85, 0.8, 0.6)];
function applicaStagione() {
  for (const f of fogliame) {
    f.mat.color.copy(f.base).multiply(TINTA[stagione]);
    const spoglio = stagione === 3 && !f.sempre;
    f.mat.visible = !spoglio;
  }
  (document.getElementById("bStag") as HTMLButtonElement).textContent = STAGIONI[stagione][0].toUpperCase() + STAGIONI[stagione].slice(1);
  info();
}

// ---------- etichette ----------
const nomiDiv = document.getElementById("nomi")!;
let mostraNomi = true;
const v = new THREE.Vector3();
function etichette() {
  if (!mostraNomi) { nomiDiv.innerHTML = ""; return; }
  const out: string[] = [];
  const add = (txt: string, p: THREE.Vector3) => {
    v.copy(p).project(camera); if (v.z > 1) return;
    out.push(`<span style="left:${((v.x + 1) / 2) * 100}%;top:${((1 - v.y) / 2) * 100}%">${txt}</span>`);
  };
  if (vista === "crescita") {
    for (const a of alberi) if (a.etichetta) add(a.etichetta, v.set(a.pos.x, (protos[a.proto]?.altezza ?? 2) + 1.5, a.pos.z).clone());
    FASI.forEach((f, i) => add(NOMEFASE[f], new THREE.Vector3(i * 18, 0, 14)));
  }
  nomiDiv.innerHTML = out.join("");
}

// ---------- pulsanti ----------
const btn = (id: string, fn: (b: HTMLButtonElement) => void) => { const b = document.getElementById(id) as HTMLButtonElement; b.onclick = () => fn(b); };
btn("bVista", () => { vista = vista === "crescita" ? "bosco" : "crescita"; cambiaVista(); });
btn("bStag", () => { stagione = (stagione + 1) % 4; applicaStagione(); });
btn("bVento", (b) => { vento.forza.value = vento.forza.value ? 0 : 1; b.classList.toggle("on", !!vento.forza.value); });
btn("bOmbre", (b) => { scena.ombre = !scena.ombre; b.classList.toggle("on", scena.ombre); });
btn("bNomi", (b) => { mostraNomi = !mostraNomi; b.classList.toggle("on", mostraNomi); etichette(); });

// ---------- ciclo ----------
let fermo = false; // #debug: i controlli automatici disegnano solo i fotogrammi che guardano
const fpsEl = document.getElementById("fps")!;
let n = 0, t0 = performance.now(), ultimoLod = 0;
const clock = new THREE.Clock();
function frame() {
  if (!fermo) requestAnimationFrame(frame);
  const t = clock.getElapsedTime();
  vento.uniform.value = t;
  controls.update();
  if (t - ultimoLod > 0.25) { aggiornaLod(); etichette(); ultimoLod = t; }
  scena.update(controls.target, camera.position.distanceTo(controls.target));
  renderer.render(scene, camera);
  n++;
  const now = performance.now();
  if (now - t0 > 1000) {
    fpsEl.textContent = `${Math.round((n * 1000) / (now - t0))} fps · ${renderer.info.render.calls} chiamate · ${Math.round(triangoli / 1000)}k triangoli`;
    n = 0; t0 = now;
  }
}

carica().then(() => {
  document.getElementById("wait")!.remove();
  cambiaVista(); applicaStagione();
  if (location.hash === "#debug") {
    fermo = true;
    (window as any).__alberi = { camera, controls, scena, imposta: (vv: "crescita" | "bosco", st: number) => { vista = vv; stagione = st; cambiaVista(); applicaStagione(); }, disegna: () => { aggiornaLod(); frame(); }, pronto: true,
      stato: () => ({ protos: Object.fromEntries(Object.entries(protos).map(([k, p]) => [k, p.lods.map((l) => l.length)])), gruppi: Object.keys(gruppi).length, alberi: alberi.length }) };
  }
  frame();
});
