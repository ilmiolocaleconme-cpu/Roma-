// Interfaccia della fase 0: grafica, telecamera, misure. Nessuna regola di gioco qui:
// tutto ciò che cambia il mondo passa come comando al nucleo nel Web Worker.
import * as THREE from "three";
import { AgentsRenderer } from "./render/agents";
import { OrbitCam } from "./render/camera";
import { TerrainRenderer } from "./render/terrain";
import type { FromWorker, FullState, ToWorker } from "./sim/protocol";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const toastEl = $("toast");
let toastTimer = 0;
function toast(msg: string, ms = 2600) {
  toastEl.textContent = msg; toastEl.style.display = "block";
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (toastEl.style.display = "none"), ms);
}

// ---------- scena ----------
const canvas = $<HTMLCanvasElement>("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
const dpr = window.devicePixelRatio || 1;
const RES = [1, 1.5, 2].filter((r) => r <= Math.max(1, dpr));
let resIdx = Math.min(1, RES.length - 1);
renderer.setPixelRatio(RES[resIdx]);
const scene = new THREE.Scene();
const sky = new THREE.Color(0x9fb3bf);
scene.background = sky;
scene.fog = new THREE.Fog(sky, 1200, 4200);
const camera = new THREE.PerspectiveCamera(50, 1, 2, 6000);
scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x4a3c2a, 0.75));
const sun = new THREE.DirectionalLight(0xfff2dc, 2.3);
sun.position.set(-600, 900, 400);
scene.add(sun);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// ---------- nucleo ----------
const worker = new Worker(new URL("./sim/worker.ts", import.meta.url), { type: "module" });
const send = (m: ToWorker) => worker.postMessage(m);
let terrain: TerrainRenderer | null = null;
let orbit: OrbitCam | null = null;
let coreMem = 0;
let gridSize = 0;
let agents: AgentsRenderer | null = null;
let crowdActive = false;

worker.onmessage = (e: MessageEvent<FromWorker>) => {
  const m = e.data;
  switch (m.t) {
    case "ready": start(m); break;
    case "loaded": terrain?.setState(m); toast("Salvataggio caricato"); break;
    case "patch": terrain?.patch(m.x0, m.y0, m.w, m.h, m.height, m.water, m.veg); break;
    case "status": {
      coreMem = m.memBytes;
      const anno = m.anno < 0 ? `${-m.anno} a.C.` : `${m.anno} d.C.`;
      $("date").textContent = `g. ${m.giorno}, ${anno}${m.paused ? " ⏸" : ""}`;
      $("core").textContent = `${mb(coreMem)} · ${m.stepMs.toFixed(2)} ms/tick`;
      break;
    }
    case "saved": onSaved(m.json); break;
    case "hash": toast(`Impronta dello stato al tick ${m.tick}: ${m.hash}`, 5000); break;
    case "agents":
      if (!agents) { agents = new AgentsRenderer(500); scene.add(agents.group); }
      agents.setSnapshot(m.data, m.count, performance.now());
      break;
    case "crowdInfo": {
      $("crowd").textContent = m.loading ? "carico i percorsi…" : m.count
        ? `${m.count} · ${m.stepMs.toFixed(2)} ms/passo · navmesh ${(m.buildMs / 1000).toFixed(1)} s`
        : "nessuno";
      const badge = $("crowdbadge");
      badge.hidden = !m.loading && !m.count;
      badge.textContent = m.loading ? "Preparo i percorsi dei soldati…" : `Soldati in campo: ${m.count}`;
      crowdActive = !m.loading && m.count > 0;
      break;
    }
    case "error":
      toast(`Errore: ${m.msg}`, 8000);
      if (m.msg.startsWith("Folla")) { const b = $("crowdbadge"); b.hidden = false; b.textContent = `Soldati non disponibili: ${m.msg}`; }
      break;
  }
};
worker.onerror = (e) => toast(`Errore nel nucleo: ${e.message}`, 8000);

async function loadBase() {
  const url = new URL("./terrain/palatino_base.b64.txt", document.baseURI).href;
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`terreno non trovato (${res.status})`);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    $("loadinfo").textContent = `${Math.round(got / 1024)} kB ricevuti`;
  }
  const txt = new Uint8Array(got); let o = 0;
  for (const p of parts) { txt.set(p, o); o += p.length; }
  const bin = atob(new TextDecoder().decode(txt).trim());
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  send({ t: "init", base: buf.buffer, seed: 753 });
}
loadBase().catch((err) => { $("loading").textContent = `Impossibile caricare il terreno: ${err.message}`; });

function start(s: FullState) {
  gridSize = s.size;
  terrain = new TerrainRenderer(s);
  scene.add(terrain.group);
  const half = (s.size * s.cellCm) / 200;
  orbit = new OrbitCam(camera, (x, z) => terrain!.heightAt(x, z), half);
  // inquadra il Palatino: circa 370 m a est e 0 m a nord del centro dell'area
  orbit.target.set(250, 0, 0);
  orbit.dist = 1100;
  $("loading").style.display = "none";
  requestAnimationFrame(frame);
}

// ---------- 120 figure di prova (7.000 triangoli ciascuna, come la misura del proprietario) ----------
let figures: THREE.Group | null = null;
function toggleFigures(on: boolean) {
  if (on && !figures && orbit && terrain) {
    figures = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.5, 60, 60); // 60×58×2 + 120 ≈ 7.080 triangoli
    geo.scale(0.6, 1.8, 0.45);
    const mat = new THREE.MeshLambertMaterial({ color: 0xb07a4a });
    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(geo, mat);
      const x = orbit.target.x + ((i % 12) - 6) * 2.5, z = orbit.target.z + (Math.floor(i / 12) - 5) * 2.5;
      m.position.set(x, terrain.heightAt(x, z) + 0.9, z);
      figures.add(m);
    }
    scene.add(figures);
    toast("Prova di peso: 120 sagome da 7.000 triangoli, non sono soldati", 4000);
  } else if (!on && figures) {
    scene.remove(figures);
    (figures.children[0] as THREE.Mesh).geometry.dispose();
    figures = null;
  }
}

// ---------- misure ----------
const frameTimes: number[] = [];
let lastFrame = performance.now(), lastStats = 0;
function mb(b: number) { return `${(b / 1048576).toFixed(1)} MB`; }
function updateStats(now: number) {
  while (frameTimes.length && frameTimes[0] < now - 5000) frameTimes.shift();
  if (now - lastStats < 500) return;
  lastStats = now;
  const recent = frameTimes.filter((t) => t > now - 1000).length;
  $("fps").textContent = String(recent);
  let worst = 0;
  for (let i = 1; i < frameTimes.length; i++) worst = Math.max(worst, frameTimes[i] - frameTimes[i - 1]);
  $("fpsmin").textContent = worst ? `${Math.round(1000 / worst)} fps` : "–";
  $("ms").textContent = `${(1000 / Math.max(1, recent)).toFixed(1)} ms · ${RES[resIdx]}×`;
  $("tris").textContent = renderer.info.render.triangles.toLocaleString("it-IT");
  $("calls").textContent = String(renderer.info.render.calls);
  const pm = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  $("heap").textContent = pm ? mb(pm.usedJSHeapSize) : "non disponibile";
  $("geo").textContent = terrain ? mb(terrain.geometryBytes) : "–";
}

function frame(now: number) {
  requestAnimationFrame(frame);
  frameTimes.push(now);
  lastFrame = now;
  if (!orbit || !terrain) return;
  if (heldRot) orbit.rotate(heldRot[0], heldRot[1]);
  orbit.apply();
  terrain.update(camera.position);
  agents?.update(now);
  renderer.render(scene, camera);
  updateStats(now);
}
void lastFrame;

// ---------- input: mouse e dita ----------
type Mode = "guarda" | "scava" | "alza" | "soldati";
let mode: Mode = "guarda";
const pts = new Map<number, { x: number; y: number }>();
let gesture: { kind: "none" | "pan" | "tool" | "pinch" | "rotate" | "mouserot"; cx: number; cy: number; d: number; lastTool: number } =
  { kind: "none", cx: 0, cy: 0, d: 0, lastTool: 0 };
const raycaster = new THREE.Raycaster();

function centroid() {
  let x = 0, y = 0; for (const p of pts.values()) { x += p.x; y += p.y; }
  return { x: x / pts.size, y: y / pts.size };
}
function spread() {
  const a = [...pts.values()]; return a.length < 2 ? 0 : Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
}
function regroup(mouseButton = 0) {
  const c = centroid();
  const kind = pts.size === 0 ? "none" : pts.size === 1 ? (mouseButton === 2 ? "mouserot" : mode === "guarda" ? "pan" : "tool") : pts.size === 2 ? "pinch" : "rotate";
  gesture = { kind, cx: c.x, cy: c.y, d: spread(), lastTool: gesture.lastTool };
}

function useTool(px: number, py: number) {
  if (!terrain || mode === "guarda") return;
  if (mode === "soldati") {
    const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(terrain.meshes().filter((m) => m.visible), false)[0];
    if (hit) { send({ t: "crowdGo", x: hit.point.x, z: hit.point.z }); toast("Soldati in marcia verso quel punto"); }
    return;
  }
  const now = performance.now();
  if (now - gesture.lastTool < 120) return;
  gesture.lastTool = now;
  const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(terrain.meshes().filter((m) => m.visible), false)[0];
  if (!hit) return;
  const [gx, gy] = terrain.toGrid(hit.point.x, hit.point.z);
  if (gx < 0 || gy < 0 || gx >= gridSize || gy >= gridSize) return;
  send({ t: "cmd", kind: mode, x: gx, y: gy, raggio: 6, cm: 60 });
}

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  regroup(e.pointerType === "mouse" ? e.button : 0);
  if (gesture.kind === "tool") useTool(e.clientX, e.clientY);
});
canvas.addEventListener("pointermove", (e) => {
  const p = pts.get(e.pointerId);
  if (!p || !orbit) return;
  p.x = e.clientX; p.y = e.clientY;
  const c = centroid();
  const dx = c.x - gesture.cx, dy = c.y - gesture.cy;
  switch (gesture.kind) {
    case "pan": orbit.pan(dx, dy, window.innerHeight); break;
    case "tool": useTool(e.clientX, e.clientY); break;
    case "pinch": {
      const d = spread();
      if (gesture.d > 0 && d > 0) orbit.zoom(gesture.d / d);
      orbit.pan(dx, dy, window.innerHeight);
      gesture.d = d;
      break;
    }
    case "rotate": case "mouserot": orbit.rotate(-dx * 0.006, dy * 0.004); break;
  }
  gesture.cx = c.x; gesture.cy = c.y;
});
const up = (e: PointerEvent) => { pts.delete(e.pointerId); regroup(); };
canvas.addEventListener("pointerup", up);
canvas.addEventListener("pointercancel", up);
canvas.addEventListener("wheel", (e) => { e.preventDefault(); orbit?.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });

// ---------- pulsanti ----------
let heldRot: [number, number] | null = null;
function holdButton(id: string, rot: [number, number]) {
  const b = $(id);
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); heldRot = rot; });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => (heldRot = null));
}
holdButton("rotl", [0.025, 0]); holdButton("rotr", [-0.025, 0]);
holdButton("tiltu", [0, 0.015]); holdButton("tiltd", [0, -0.015]);

for (const b of document.querySelectorAll<HTMLButtonElement>("#modes button")) {
  b.addEventListener("click", () => {
    mode = b.dataset.mode as Mode;
    for (const o of document.querySelectorAll("#modes button")) o.setAttribute("aria-pressed", String(o === b));
    if (mode === "soldati") {
      if (!crowdActive && crowdIdx === 0) setCrowd(1);
      toast("Tocca il terreno: i soldati ci vanno scansandosi. Due dita muovono la telecamera", 4000);
    }
    else if (mode !== "guarda") toast("Tocca o trascina con un dito per modificare; due dita muovono la telecamera");
  });
}
let paused = false;
$("pause").addEventListener("click", () => {
  paused = !paused; send({ t: "pause", paused });
  $("pause").setAttribute("aria-pressed", String(paused));
});
$("figs").addEventListener("click", () => {
  const on = $("figs").getAttribute("aria-pressed") !== "true";
  $("figs").setAttribute("aria-pressed", String(on)); toggleFigures(on);
});
$("res").addEventListener("click", () => {
  resIdx = (resIdx + 1) % RES.length; renderer.setPixelRatio(RES[resIdx]); resize();
  toast(`Risoluzione ${RES[resIdx]}× (schermo ${dpr}×)`);
});
$("hash").addEventListener("click", () => send({ t: "hash" }));
const CROWD_STEPS = [0, 100, 250, 500];
let crowdIdx = 0;
function setCrowd(idx: number) {
  crowdIdx = idx % CROWD_STEPS.length;
  const n = CROWD_STEPS[crowdIdx];
  $("crowdbtn").textContent = `Soldati: ${n || "nessuno"}`;
  send({ t: "crowd", count: n });
  if (n && orbit) { orbit.target.set(370, 0, 0); orbit.dist = 75; orbit.pitch = 0.55; }
}
$("crowdbtn").addEventListener("click", () => setCrowd(crowdIdx + 1));
for (const b of document.querySelectorAll("#menu button")) b.addEventListener("click", () => {
  $("menu").hidden = true; $("menubtn").setAttribute("aria-expanded", "false");
});
$("menubtn").addEventListener("click", () => {
  const m = $("menu"); m.hidden = !m.hidden;
  $("menubtn").setAttribute("aria-expanded", String(!m.hidden));
});
$("stathide").addEventListener("click", () => {
  const hide = $("stathide").getAttribute("aria-pressed") !== "true";
  $("stathide").setAttribute("aria-pressed", String(hide));
  $("stats").style.display = hide ? "none" : "";
});

// ---------- salvataggi ----------
const QUICK_KEY = "roma.fase0.salvataggioRapido";
let saveTarget: "file" | "quick" = "file";
$("save").addEventListener("click", () => { saveTarget = "file"; send({ t: "save" }); });
$("qsave").addEventListener("click", () => { saveTarget = "quick"; send({ t: "save" }); });
$("load").addEventListener("click", () => $<HTMLInputElement>("file").click());
$("qload").addEventListener("click", () => {
  let json: string | null = null;
  try { json = localStorage.getItem(QUICK_KEY); } catch { /* memoria del browser non disponibile */ }
  if (json) send({ t: "load", json }); else toast("Nessun salvataggio rapido su questo dispositivo");
});
$<HTMLInputElement>("file").addEventListener("change", async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) send({ t: "load", json: await f.text() });
  (e.target as HTMLInputElement).value = "";
});

interface Downloads { save(r: { filename: string; data: string }): Promise<unknown> }
async function onSaved(json: string) {
  const kb = `${(json.length / 1024).toFixed(1)} kB`;
  if (saveTarget === "quick") {
    try { localStorage.setItem(QUICK_KEY, json); toast(`Salvato su questo dispositivo (${kb})`); }
    catch { toast("Questo browser non permette il salvataggio rapido: usa Salva file"); }
    return;
  }
  const name = `roma-fase0-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  const host = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (host?.use) {
    try {
      const d = (await host.use("downloads")) as Downloads | null;
      if (d) { await d.save({ filename: name, data: json }); toast(`File salvato (${kb})`); return; }
    } catch (err) {
      const code = (err as { code?: string }).code;
      toast(code === "declined" ? "Salvataggio annullato" : `Il file non si può salvare qui (${code ?? "errore"}): usa Salva rapido`, 5000);
      return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`File salvato (${kb})`);
}
