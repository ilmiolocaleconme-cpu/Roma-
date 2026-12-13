// Pagina di prova degli animali: ogni specie con lo scheletro condiviso QUADRUPEDE_BASE e le sue clip
// (fermo, passo, trotto, pascolo). Gli animali pascolano e si spostano nel recinto della loro specie;
// la velocità di cammino è quella a cui i piedi non scivolano (calcolata da Blender, file .json).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { Scena, telefono } from "../src/render/scena";
import { suolo } from "../src/render/texture";

const glbs = import.meta.glob("./asset/animals/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const metas = import.meta.glob("./asset/animals/*.json", { eager: true, import: "default" }) as Record<string, Meta>;
type Meta = { id: string; altezza_garrese_m: number; clip: Record<string, { durata_s: number; velocita_ms?: number }>; triangoli_lod: number[] };
const NOMI: Record<string, string> = { gallina: "Gallina", gallo: "Gallo", oca: "Oca", anatra: "Anatra", pecora: "Pecora", capra: "Capra", maiale: "Maiale", bue: "Bue", cane: "Cane", cavallo: "Cavallo", asino: "Asino",
  cervo: "Cervo", capriolo: "Capriolo", cinghiale: "Cinghiale", lepre: "Lepre", lupo: "Lupo", volpe: "Volpe", orso: "Orso" };
const ORDINE = ["pecora", "capra", "maiale", "bue", "cane", "cavallo", "asino", "cervo", "capriolo", "cinghiale", "lepre", "lupo", "volpe", "orso", "gallina", "gallo", "oca", "anatra"];
const QUANTI: Record<string, number> = { pecora: 9, capra: 6, maiale: 5, bue: 3, cane: 2, cavallo: 3, asino: 2, cervo: 3, capriolo: 3, cinghiale: 3, lepre: 4, lupo: 3, volpe: 2, orso: 1, gallina: 6, gallo: 1, oca: 4, anatra: 5 };

const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !telefono });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, telefono ? 1 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 6000);
camera.position.set(14, 9, 18);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.5, 0); controls.maxPolarAngle = Math.PI * 0.45; controls.minDistance = 2; controls.maxDistance = 80;
const scena = new Scena(renderer, scene, camera);

// prato
const det = suolo();
det.map.repeat.set(30, 30); det.normal.repeat.set(30, 30);
const prato = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: new THREE.Color(0.52, 0.55, 0.31).convertSRGBToLinear().multiplyScalar(1.25), map: det.map, normalMap: det.normal, roughness: 0.95 }));
prato.receiveShadow = true;
scene.add(prato);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize); resize();

// ---------- animali ----------
type Proto = { scene: THREE.Object3D; clips: THREE.AnimationClip[]; meta: Meta };
const protos: Record<string, Proto> = {};
type Ani = { id: string; obj: THREE.Object3D; mixer: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction>; lods: THREE.Object3D[];
  stato: string; fino: number; meta: Meta; dest: THREE.Vector2; centro: THREE.Vector2; raggio: number; cur: string };
const animali: Ani[] = [];
let lodColori = false;

function decodifica(url: string): ArrayBuffer {
  // i modelli sono incorporati come data URL: la pagina pubblicata non può usare fetch
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

let seme = 11;
const rnd = () => ((seme = (seme * 16807) % 2147483647) / 2147483647);

function crea(id: string, centro: THREE.Vector2, raggio: number) {
  const pr = protos[id];
  const obj = SkeletonUtils.clone(pr.scene);
  const lods: THREE.Object3D[] = [];
  for (let i = 0; i < 3; i++) { const o = obj.getObjectByName(`${id}_LOD${i}`); if (o) lods.push(o); }
  obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(obj);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const c of pr.clips) actions[c.name] = mixer.clipAction(c);
  const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * raggio;
  obj.position.set(centro.x + Math.cos(a) * r, 0, centro.y + Math.sin(a) * r);
  obj.rotation.y = rnd() * Math.PI * 2;
  obj.scale.setScalar(0.92 + rnd() * 0.16); // individui diversi
  scene.add(obj);
  const ani: Ani = { id, obj, mixer, actions, lods, stato: "pascolo", fino: rnd() * 6, meta: pr.meta, dest: new THREE.Vector2(), centro, raggio, cur: "" };
  vai(ani, rnd() < 0.6 ? "pascolo" : "fermo", 0);
  animali.push(ani);
}

// gli uccelli hanno altre clip: beccare al posto del pascolo, passo al posto del trotto
const SOST: Record<string, string> = { pascolo: "beccare", trotto: "passo" };
function vai(a: Ani, clip: string, fade = 0.35) {
  if (!a.actions[clip]) clip = SOST[clip] ?? "fermo";
  if (a.id !== "cane" && a.actions.ali && clip === "fermo" && rnd() < 0.25) clip = "ali";
  if (a.cur === clip) return;
  const nuova = a.actions[clip];
  nuova.setLoop(THREE.LoopRepeat, clip === "ali" ? 6 : Infinity); // le ali sbattono per poco, poi si richiudono
  nuova.reset().play();
  nuova.time = rnd() * nuova.getClip().duration;
  if (a.cur) a.actions[a.cur].crossFadeTo(nuova, fade, false);
  a.cur = clip;
}

const v2 = new THREE.Vector2();
function pensa(a: Ani, t: number, dt: number) {
  if (t > a.fino) {
    const r = rnd();
    if (a.stato === "cammina") { a.stato = r < 0.65 ? "pascolo" : "fermo"; a.fino = t + 4 + rnd() * 8; vai(a, a.stato); }
    else {
      a.stato = "cammina";
      const ang = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * a.raggio;
      a.dest.set(a.centro.x + Math.cos(ang) * rr, a.centro.y + Math.sin(ang) * rr);
      a.fino = t + 30;
      vai(a, a.id === "lupo" || a.id === "cane" ? (r < 0.5 ? "trotto" : "passo") : r < 0.15 ? "trotto" : "passo");
    }
  }
  if (a.stato === "cammina") {
    const vel = (a.meta.clip[a.cur]?.velocita_ms ?? 0.4) * a.obj.scale.x;
    v2.set(a.dest.x - a.obj.position.x, a.dest.y - a.obj.position.z);
    const d = v2.length();
    if (d < 0.3) { a.fino = t; return; }
    const voluto = Math.atan2(v2.x, v2.y) - Math.PI / 2; // il modello guarda verso +X
    let diff = voluto - a.obj.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    a.obj.rotation.y += THREE.MathUtils.clamp(diff, -1.5 * dt, 1.5 * dt);
    const passo = vel * dt * Math.max(0, Math.cos(diff));
    a.obj.position.x += Math.cos(-a.obj.rotation.y) * passo;
    a.obj.position.z += Math.sin(-a.obj.rotation.y) * passo;
  }
}

const tinte = [new THREE.Color(0x4caf50), new THREE.Color(0xffc107), new THREE.Color(0xf44336)];
function aggiornaLod(a: Ani) {
  const d = camera.position.distanceTo(a.obj.position) / a.meta.altezza_garrese_m;
  const l = d < 25 ? 0 : d < 70 ? 1 : 2;
  a.lods.forEach((o, i) => {
    o.visible = i === l;
    if (i === l) {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (!m.userData.base) m.userData.base = m.color.clone();
      m.color.copy(lodColori ? tinte[i] : m.userData.base);
    }
  });
  return l;
}

async function carica() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const [path, url] of Object.entries(glbs)) {
    const id = path.split("/").pop()!.replace(".glb", "");
    const meta = Object.entries(metas).find(([k]) => k.endsWith(`/${id}.json`))?.[1];
    if (!meta) continue;
    const g = await loader.parseAsync(decodifica(url), "");
    protos[id] = { scene: g.scene, clips: g.animations, meta };
  }
  // recinti: ogni specie nel suo spazio, in cerchio
  const specie = ORDINE.filter((id) => protos[id]);
  specie.forEach((id, i) => {
    const a = (i / specie.length) * Math.PI * 2;
    const c = new THREE.Vector2(Math.cos(a) * 19, Math.sin(a) * 19);
    const r = 1.6 + protos[id].meta.altezza_garrese_m * 2.2;
    for (let k = 0; k < (QUANTI[id] ?? 3); k++) crea(id, c, r);
    etichette.push({ id, pos: new THREE.Vector3(c.x, protos[id].meta.altezza_garrese_m * 2.4 + 0.6, c.y) });
  });
  document.getElementById("wait")!.remove();
  const box = document.getElementById("lista")!;
  box.innerHTML = specie.map((id) => `<button data-id="${id}">${NOMI[id]}</button>`).join("");
  box.addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).dataset.id; if (!id) return;
    const et = etichette.find((x) => x.id === id)!;
    controls.target.set(et.pos.x, 0.4, et.pos.z);
    camera.position.set(et.pos.x + 4 * protos[id].meta.altezza_garrese_m + 2, 2 + protos[id].meta.altezza_garrese_m * 2, et.pos.z + 5 * protos[id].meta.altezza_garrese_m + 2);
  });
}
const etichette: { id: string; pos: THREE.Vector3 }[] = [];

// ---------- comandi ----------
let ferma: { id: string; clip: string; t: number } | null = null;
const $ = (id: string) => document.getElementById(id)!;
$("bOmbre").addEventListener("click", (e) => { scena.ombre = !scena.ombre; (e.target as HTMLElement).classList.toggle("on", scena.ombre); });
$("bLod").addEventListener("click", (e) => { lodColori = !lodColori; (e.target as HTMLElement).classList.toggle("on", lodColori); });
$("bSera").addEventListener("click", (e) => { const s = (e.target as HTMLElement).classList.toggle("on"); scena.setSole(s ? 8 : 38, s ? 250 : 215); });
let etVis = true;
$("bNomi").addEventListener("click", (e) => { etVis = !etVis; (e.target as HTMLElement).classList.toggle("on", etVis); });

// solo per i controlli automatici: pagina aperta con #debug, mette un animale fermo in una posa
if (location.hash.includes("debug")) (window as unknown as { __anim: unknown }).__anim = {
  posa(id: string, clip: string, t: number) { ferma = { id, clip, t }; },
  camera, controls, pronto: () => animali.length > 0,
};

const labels = $("nomi");
const clock = new THREE.Clock();
let acc = 0, frames = 0, fpsT = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, clock.getDelta());
  const t = clock.elapsedTime;
  controls.update();
  let tris = [0, 0, 0];
  for (const a of animali) {
    if (ferma) {
      const vis = a.id === ferma.id && a === animali.find((x) => x.id === ferma!.id);
      a.obj.visible = vis;
      if (vis) {
        a.obj.position.set(0, 0, 0); a.obj.rotation.y = 0; a.obj.scale.setScalar(1);
        for (const k in a.actions) a.actions[k].stop();
        const ac = a.actions[ferma.clip]; ac.play(); ac.time = ferma.t * ac.getClip().duration; a.mixer.update(0);
        a.lods.forEach((o, i) => (o.visible = i === 0));
      }
      continue;
    }
    pensa(a, t, dt);
    a.mixer.update(dt);
    tris[aggiornaLod(a)]++;
  }
  scena.update(controls.target, camera.position.distanceTo(controls.target));
  renderer.render(scene, camera);
  // nomi delle specie sopra i recinti
  labels.style.display = etVis && !ferma ? "block" : "none";
  if (etVis && !ferma) labels.innerHTML = etichette.map((e) => {
    const p = e.pos.clone().project(camera);
    if (p.z > 1) return "";
    return `<span style="left:${((p.x + 1) / 2) * 100}%;top:${((1 - p.y) / 2) * 100}%">${NOMI[e.id]}</span>`;
  }).join("");
  frames++; acc += dt;
  if (t - fpsT > 0.5) {
    $("fps").textContent = `${Math.round(frames / acc)} fps · ${renderer.info.render.calls} chiamate · ${renderer.info.render.triangles.toLocaleString("it-IT")} triangoli`;
    $("lod").textContent = `${animali.length} animali · dettaglio vicino ${tris[0]} · medio ${tris[1]} · lontano ${tris[2]}`;
    frames = 0; acc = 0; fpsT = t;
  }
}
carica().then(() => frame());
