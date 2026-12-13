// Interfaccia del banco di prova (fasi 0-1): grafica, telecamera, misure. Nessuna regola di gioco qui:
// tutto ciò che cambia il mondo passa come comando al nucleo nel Web Worker.
import * as THREE from "three";
import { AgentsRenderer } from "./render/agents";
import { OrbitCam } from "./render/camera";
import { TerrainRenderer } from "./render/terrain";
import { WorksRenderer } from "./render/works";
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
let works: WorksRenderer | null = null;
let orbit: OrbitCam | null = null;
let coreMem = 0;
let gridSize = 0;
let agents: AgentsRenderer | null = null;
let crowdActive = false;

worker.onmessage = (e: MessageEvent<FromWorker>) => {
  const m = e.data;
  switch (m.t) {
    case "ready": start(m); break;
    case "loaded": terrain?.setState(m); works?.setState(m); toast("Salvataggio caricato"); break;
    case "patch": terrain?.patch(m.x0, m.y0, m.w, m.h, m.height, m.water, m.veg, m.opera); works?.patch(m.x0, m.y0, m.w, m.h); break;
    case "water": terrain?.waterPatch(m.x0, m.y0, m.w, m.h, m.water); break;
    case "status": {
      coreMem = m.memBytes;
      const anno = m.anno < 0 ? `${-m.anno} a.C.` : `${m.anno} d.C.`;
      $("date").textContent = `g. ${m.giorno}, ${anno}${m.paused ? " ⏸" : ""}`;
      $("core").textContent = `${mb(coreMem)} · ${m.stepMs.toFixed(2)} ms/tick`;
      $("acqua").textContent = `${m.acquaMs.toFixed(1)} ms/tick (max ${m.acquaMax.toFixed(0)}) · ${m.zone} zone · ${m.tratti} tratti`;
      $("foro").textContent = `Palude del Foro: ${m.foro}%`;
      $("tevere").textContent = `${(m.tevereCm / 100).toFixed(2).replace(".", ",")} m${m.speed > 1 ? ` · tempo ×${m.speed}` : ""}`;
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
  works = new WorksRenderer(s, (x, y) => terrain!.toScene(x, y), terrain.cellMeters);
  scene.add(works.group);
  const half = (s.size * s.cellCm) / 200;
  orbit = new OrbitCam(camera, (x, z) => terrain!.heightAt(x, z), half);
  // inquadra il Palatino: circa 370 m a est e 0 m a nord del centro dell'area
  orbit.target.set(250, 0, 0);
  orbit.dist = 1100;
  $("loading").style.display = "none";
  // solo per i controlli automatici: pagina aperta con #debug
  if (location.hash.includes("debug")) (window as unknown as { __roma: unknown }).__roma = { send, orbit, terrain };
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
  works?.update();
  agents?.update(now);
  renderer.render(scene, camera);
  updateStats(now);
}
void lastFrame;

// ---------- input: mouse e dita ----------
type Mode = "guarda" | "scava" | "alza" | "fossato" | "opere" | "soldati";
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

// ---------- fossato: si disegna col dito, poi si conferma ----------
let ditch: [number, number][] = [];
let ditchLine: THREE.Line | null = null;
const DITCH_W = [200, 400, 600], DITCH_D = [100, 150, 200];
let ditchW = 1, ditchD = 1;
/** quote del fondo scelte con le maniglie del profilo (cm); null = automatico dalla profondità */
let bedA: number | null = null, bedB: number | null = null;
/** il prossimo trascinamento allunga il tracciato invece di ricominciare */
let appendNext = false;
/** fine dell'ultimo fossato scavato, per proseguirlo */
let lastDug: { end: [number, number]; bedCm: number } | null = null;
const MAX_SCAVO_CM = 1500;
const clampBed = (b: number, h: number) => Math.max(h - MAX_SCAVO_CM, Math.min(h - 20, Math.round(b)));
const metri = (cm: number) => `${(cm / 100).toLocaleString("it-IT")} m`;
function groundAt(px: number, py: number): [number, number] | null {
  if (!terrain) return null;
  const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(terrain.meshes().filter((m) => m.visible), false)[0];
  if (!hit) return null;
  const [gx, gy] = terrain.toGrid(hit.point.x, hit.point.z);
  return gx < 0 || gy < 0 || gx >= gridSize || gy >= gridSize ? null : [gx, gy];
}
function ditchLength() { let l = 0; for (let k = 1; k < ditch.length; k++) l += Math.hypot(ditch[k][0] - ditch[k - 1][0], ditch[k][1] - ditch[k - 1][1]); return l * 2; }
function drawDitch() {
  if (!terrain) return;
  if (ditchLine) { scene.remove(ditchLine); ditchLine.geometry.dispose(); ditchLine = null; }
  if (ditch.length < 2) return;
  // un vertice ogni 2 m lungo il tracciato, appoggiato sul terreno
  const v: number[] = [];
  for (let k = 1; k < ditch.length; k++) {
    const [ax, ay] = ditch[k - 1], [bx, by] = ditch[k];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay)));
    for (let j = k === 1 ? 0 : 1; j <= n; j++) {
      const [x, z] = terrain.toScene(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n);
      v.push(x, terrain.heightAt(x, z) + 0.8, z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  ditchLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffd23a, depthTest: false }));
  ditchLine.renderOrder = 3;
  scene.add(ditchLine);
}
/** Quote lungo il tracciato e fondo previsto, con la stessa regola del nucleo (world.applyDitch). */
function ditchProfile() {
  const depth = DITCH_D[ditchD];
  const acc = [0];
  for (let k = 1; k < ditch.length; k++) acc.push(acc[k - 1] + Math.round(Math.hypot(ditch[k][0] - ditch[k - 1][0], ditch[k][1] - ditch[k - 1][1])));
  const len = Math.max(1, acc[acc.length - 1]);
  const c0 = terrain!.cell(ditch[0][0], ditch[0][1]), last = ditch[ditch.length - 1], c1 = terrain!.cell(last[0], last[1]);
  const chosen = bedA !== null;
  const bedStart = chosen ? clampBed(bedA!, c0.h) : c0.h - depth;
  const bedEnd = bedB !== null ? clampBed(bedB, c1.h) : clampBed(Math.min(c1.h - depth, bedStart - Math.ceil(len / 5)), c1.h);
  const pts: { d: number; h: number; s: number | null; bed: number }[] = [];
  for (let k = 1; k < ditch.length; k++) {
    const [ax, ay] = ditch[k - 1], [bx, by] = ditch[k];
    const seg = acc[k] - acc[k - 1], n = Math.max(1, seg);
    for (let j = k === 1 ? 0 : 1; j <= n; j++) {
      const c = terrain!.cell(Math.round(ax + ((bx - ax) * j) / n), Math.round(ay + ((by - ay) * j) / n));
      const along = acc[k - 1] + (seg * j) / n;
      pts.push({ d: along * 2, h: c.h / 100, s: c.w >= 50 ? c.h / 100 + c.w / 1000 : null, bed: Math.min(c.h, bedStart + ((bedEnd - bedStart) * along) / len) / 100 });
    }
  }
  return { pts, bedStart: bedStart / 100, bedEnd: bedEnd / 100, bedStartCm: bedStart, bedEndCm: bedEnd, c0, c1, lenM: len * 2, chosen };
}
const num = (m: number) => m.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
function drawProfile() {
  if (!terrain || ditch.length < 2) return;
  const p = ditchProfile();
  const Wd = 520, Hd = 120, pad = 4;
  let lo = Infinity, hi = -Infinity;
  for (const q of p.pts) { lo = Math.min(lo, q.bed, q.h); hi = Math.max(hi, q.h, q.s ?? -Infinity); }
  lo -= 2; hi += 0.5;
  if (dragRange) { lo = Math.min(lo, dragRange.lo); hi = Math.max(hi, dragRange.hi); }
  profRange = { lo, hi, Hd, pad };
  const X = (d: number) => pad + ((Wd - 2 * pad) * d) / Math.max(1, p.lenM);
  const Y = (z: number) => pad + ((Hd - 2 * pad) * (hi - z)) / (hi - lo);
  const line = (f: (q: (typeof p.pts)[number]) => number) => p.pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(f(q)).toFixed(1)}`).join("");
  let water = "";
  let open = false;
  for (const q of p.pts) {
    if (q.s !== null) { water += `${open ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.s).toFixed(1)}`; open = true; } else open = false;
  }
  // linee orizzontali ogni metro (ogni 5 m se il dislivello è grande)
  const step = hi - lo > 25 ? 5 : 1;
  let grid = "";
  for (let z = Math.ceil(lo / step) * step; z <= hi; z += step) grid += `<line x1="0" x2="${Wd}" y1="${Y(z).toFixed(1)}" y2="${Y(z).toFixed(1)}"/>${z % (step * 5) === 0 || step === 5 ? `<text x="2" y="${(Y(z) - 2).toFixed(1)}">${z} m</text>` : ""}`;
  const ground = `${line((q) => q.h)}L${X(p.lenM)},${Hd}L${X(0)},${Hd}Z`;
  const yA = Y(p.bedStart), yB = Y(p.bedEnd), xA = X(0), xB = X(p.lenM);
  const handles = `<g class="h"><circle cx="${xA}" cy="${yA}" r="9"/><circle cx="${xB}" cy="${yB}" r="9"/>`
    + `<text x="${xA + 12}" y="${yA + 4}">${num(p.bedStart)} m</text><text x="${xB - 12}" y="${yB + 4}" text-anchor="end">${num(p.bedEnd)} m</text></g>`;
  $("ditchsvg").innerHTML = `<g class="g">${grid}</g><path class="t" d="${ground}"/><path class="w" d="${water}"/><path class="b" d="${line((q) => q.bed)}"/>${handles}`;
  // spiegazione in parole
  const s0 = p.c0.w >= 50 ? p.c0.h / 100 + p.c0.w / 1000 : null, s1 = p.c1.w >= 50 ? p.c1.h / 100 + p.c1.w / 1000 : null;
  let cut = 0; for (const q of p.pts) cut = Math.max(cut, q.h - q.bed);
  const msgs: string[] = [];
  const slope = Math.round(((p.bedStart - p.bedEnd) * 1000) / p.lenM);
  msgs.push(`Fondo da ${num(p.bedStart)} m a ${num(p.bedEnd)} m (${slope > 0 ? `scende di ${slope}` : slope < 0 ? `sale di ${-slope}` : "piano, 0"} cm ogni 10 m). Scavo più profondo: ${num(cut)} m.`);
  if (slope <= 0) msgs.push("⚠ Il fondo non scende verso l'arrivo: l'acqua andrà verso l'inizio o resterà ferma.");
  if (s0 === null) msgs.push("Inizio su terreno asciutto: il fossato raccoglie solo l'acqua che gli arriva.");
  else if (s0 <= p.bedStart) msgs.push(`⚠ L'acqua all'inizio è a ${num(s0)} m, sotto il fondo: non entrerà. Scegli un fondo più profondo.`);
  else msgs.push(`Prende l'acqua all'inizio (pelo a ${num(s0)} m, ${num(s0 - p.bedStart)} m sopra il fondo).`);
  if (s1 === null) msgs.push("⚠ Finisce su terreno asciutto: l'acqua si fermerà in fondo al fossato.");
  else if (s1 >= (s0 ?? Infinity)) msgs.push(`⚠ All'arrivo l'acqua è a ${num(s1)} m, non più bassa dell'inizio: non scorrerà.`);
  else msgs.push(`Scarica nell'acqua all'arrivo (pelo a ${num(s1)} m).`);
  $("ditchinfo").textContent = msgs.join(" ");
  $("ditchd").textContent = bedA !== null ? "Fondo: a mano" : `Fondo ${metri(DITCH_D[ditchD])}`;
}

// maniglie: si trascina in verticale il fondo all'inizio (metà sinistra del grafico) o alla fine (metà destra)
let profRange: { lo: number; hi: number; Hd: number; pad: number } | null = null;
let dragRange: { lo: number; hi: number } | null = null;
let dragEnd: "a" | "b" | null = null;
function profDrag(e: PointerEvent) {
  if (!dragEnd || !profRange || !terrain || ditch.length < 2) return;
  const svg = $("ditchsvg").getBoundingClientRect();
  const r = profRange;
  const yv = ((e.clientY - svg.top) / svg.height) * r.Hd;
  const z = r.hi - ((yv - r.pad) * (r.hi - r.lo)) / (r.Hd - 2 * r.pad); // metri
  const cm = Math.round(z * 10) * 10; // passi di 10 cm
  if (mode === "opere") { damTop = cm; drawDam(); return; }
  const p = ditchProfile();
  if (bedA === null || bedB === null) { bedA = p.bedStartCm; bedB = p.bedEndCm; }
  const last = ditch[ditch.length - 1];
  if (dragEnd === "a") bedA = clampBed(cm, terrain.cell(ditch[0][0], ditch[0][1]).h);
  else bedB = clampBed(cm, terrain.cell(last[0], last[1]).h);
  drawProfile();
}
$("ditchsvg").addEventListener("pointerdown", (e) => {
  if (!profRange) return;
  const svg = $("ditchsvg").getBoundingClientRect();
  dragEnd = e.clientX - svg.left < svg.width / 2 ? "a" : "b";
  dragRange = { lo: profRange.lo, hi: profRange.hi };
  $("ditchsvg").setPointerCapture(e.pointerId);
  profDrag(e);
});
$("ditchsvg").addEventListener("pointermove", profDrag);
for (const ev of ["pointerup", "pointercancel"]) $("ditchsvg").addEventListener(ev, () => { dragEnd = null; dragRange = null; if (mode === "opere") drawDam(); else drawProfile(); });

const DITCH_LEGEND = '<span class="lt">terreno</span><span class="lw">acqua</span><span class="lb">fondo del fossato: trascina i pallini gialli in su o in giù</span>';
function showDitchBar(show: boolean) {
  $("ditchbar").hidden = !show;
  $("ditchprof").hidden = !show;
  if (show) { $("ditchnext").hidden = true; $("ditchlegend").innerHTML = DITCH_LEGEND; }
  if (show) drawProfile();
  $("ditchlen").textContent = `${Math.round(ditchLength())} m`;
  $("ditchw").textContent = `Largo ${metri(DITCH_W[ditchW])}`;
  $("ditchd").textContent = bedA !== null ? "Fondo: a mano" : `Fondo ${metri(DITCH_D[ditchD])}`;
}
// ---------- opere: argine, palizzata, muro, paratoia ----------
let tapStart: { x: number; y: number } | null = null;
const WORK_T = [
  { tipo: "argine", nome: "Argine di terra" }, { tipo: "palizzata", nome: "Palizzata" },
  { tipo: "muro", nome: "Muro in pietra" }, { tipo: "paratoia", nome: "Paratoia" }, { tipo: "diga", nome: "Diga" },
  { tipo: "chiavica", nome: "Bocca con botola" },
] as const;
/** quota della cima della diga scelta con la maniglia (cm); null = la sponda più bassa */
let damTop: number | null = null;
const MAX_DIGA_CM = 1000;
function damProfile() {
  const acc = [0];
  for (let k = 1; k < ditch.length; k++) acc.push(acc[k - 1] + Math.hypot(ditch[k][0] - ditch[k - 1][0], ditch[k][1] - ditch[k - 1][1]));
  const pts: { d: number; h: number; s: number | null }[] = [];
  for (let k = 1; k < ditch.length; k++) {
    const [ax, ay] = ditch[k - 1], [bx, by] = ditch[k];
    const n = Math.max(1, Math.round(acc[k] - acc[k - 1]));
    for (let j = k === 1 ? 0 : 1; j <= n; j++) {
      const c = terrain!.cell(Math.round(ax + ((bx - ax) * j) / n), Math.round(ay + ((by - ay) * j) / n));
      pts.push({ d: (acc[k - 1] + ((acc[k] - acc[k - 1]) * j) / n) * 2, h: c.h, s: c.w >= 50 ? c.h + c.w / 10 : null });
    }
  }
  const lo = Math.min(...pts.map((q) => q.h));
  const def = Math.min(pts[0].h, pts[pts.length - 1].h);
  const top = Math.max(lo + 50, Math.min(lo + MAX_DIGA_CM, Math.round(damTop ?? def)));
  return { pts, lo, top, lenM: acc[acc.length - 1] * 2 };
}
function drawDam() {
  if (!terrain || ditch.length < 2) return;
  const p = damProfile();
  const Wd = 520, Hd = 120, pad = 4;
  let lo = p.lo / 100 - 1, hi = Math.max(p.top / 100, ...p.pts.map((q) => q.h / 100)) + 1;
  if (dragRange) { lo = Math.min(lo, dragRange.lo); hi = Math.max(hi, dragRange.hi); }
  hi = Math.max(hi, p.lo / 100 + MAX_DIGA_CM / 100 * 0.5);
  profRange = { lo, hi, Hd, pad };
  const X = (d: number) => pad + ((Wd - 2 * pad) * d) / Math.max(1, p.lenM);
  const Y = (z: number) => pad + ((Hd - 2 * pad) * (hi - z)) / (hi - lo);
  const ground = p.pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.h / 100).toFixed(1)}`).join("") + `L${X(p.lenM)},${Hd}L${X(0)},${Hd}Z`;
  let water = "", open = false;
  for (const q of p.pts) { if (q.s !== null) { water += `${open ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.s / 100).toFixed(1)}`; open = true; } else open = false; }
  const yT = Y(p.top / 100);
  // corpo della diga: dove il terreno è sotto la cima
  const body = p.pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(Math.max(q.h, p.top) / 100).toFixed(1)}`).join("")
    + [...p.pts].reverse().map((q) => `L${X(q.d).toFixed(1)},${Y(q.h / 100).toFixed(1)}`).join("") + "Z";
  $("ditchsvg").innerHTML = `<path class="t" d="${ground}"/><path class="d" d="${body}"/><path class="w" d="${water}"/>`
    + `<line class="c" x1="0" x2="${Wd}" y1="${yT}" y2="${yT}"/><g class="h"><circle cx="${Wd / 2}" cy="${yT}" r="9"/><text x="${Wd / 2 + 14}" y="${yT - 6}">cima ${num(p.top / 100)} m</text></g>`;
  $("ditchlegend").innerHTML = '<span class="lt">terreno</span><span class="lw">acqua</span><span class="ld">diga: trascina il pallino giallo per la quota della cima</span>';
  const hmax = (p.top - p.lo) / 100;
  const sopra = p.pts.filter((q) => q.h >= p.top).length;
  $("ditchinfo").textContent = `Cima orizzontale a ${num(p.top / 100)} m: alta ${num(hmax)} m nel punto più basso. Trattiene l'acqua fino a quella quota.`
    + (sopra === 0 ? " ⚠ Le estremità non toccano terreno più alto della cima: l'acqua può girarle intorno." : "");
}
const WORK_H = [100, 200, 300];
let workT = 0, workH = 1;
function gateNear(gx: number, gy: number): boolean {
  if (!terrain) return false;
  const st = terrain.state, S = st.size;
  for (let y = Math.max(0, gy - 4); y <= Math.min(S - 1, gy + 4); y++)
    for (let x = Math.max(0, gx - 4); x <= Math.min(S - 1, gx + 4); x++) { const o = st.opera[y * S + x]; if (o === 4 || o === 5 || (o >= 7 && o <= 12)) return true; }
  return false;
}
function showWorkBar(show: boolean) {
  $("workbar").hidden = !show;
  const diga = WORK_T[workT].tipo === "diga";
  $("workh").hidden = diga;
  if (show && diga) { $("ditchprof").hidden = false; drawDam(); }
  else if (mode === "opere") $("ditchprof").hidden = true;
  $("worklen").textContent = `${Math.round(ditchLength())} m`;
  $("workt").textContent = WORK_T[workT].nome;
  const bocca = WORK_T[workT].tipo === "chiavica";
  $("workh").textContent = bocca ? `Bocca ${metri(WORK_H[workH])}` : `Alto ${metri(WORK_H[workH])}`;
  $("workhint").hidden = !bocca;
}
$("workt").addEventListener("click", () => { workT = (workT + 1) % WORK_T.length; showWorkBar(true); });
$("workh").addEventListener("click", () => { workH = (workH + 1) % WORK_H.length; showWorkBar(true); });
$("workno").addEventListener("click", () => clearDitch());
$("workok").addEventListener("click", () => {
  if (ditch.length < 2) return;
  const t = WORK_T[workT];
  send({ t: "opera", punti: ditch, tipo: t.tipo, altezzaCm: WORK_H[workH], ...(t.tipo === "diga" ? { cimaCm: damProfile().top } : {}),
    ...(t.tipo === "chiavica" ? { boccaCm: WORK_H[workH] } : {}) });
  toast(t.tipo === "paratoia" ? "Paratoia costruita, chiusa. Toccala per aprirla"
    : t.tipo === "chiavica" ? "Bocca costruita con la botola chiusa. Tocca la botola per aprirla o chiuderla"
    : `${t.nome} di ${Math.round(ditchLength())} m costruito`, 4000);
  clearDitch();
});

function clearDitch() { ditch = []; appendNext = false; drawDitch(); showDitchBar(false); showWorkBar(false); $("ditchnext").hidden = true; }
function ditchPoint(px: number, py: number, first: boolean) {
  const g = groundAt(px, py);
  if (!g) return;
  if (first) {
    if (appendNext && ditch.length >= 1) { appendNext = false; bedB = null; showDitchBar(false); $("ditchprof").hidden = true; }
    else { ditch = [g]; bedA = bedB = null; damTop = null; showDitchBar(false); showWorkBar(false); return; }
  }
  const l = ditch[ditch.length - 1];
  if (!l || Math.hypot(g[0] - l[0], g[1] - l[1]) < 4 || ditch.length >= 256) return; // un punto ogni 8 m
  ditch.push(g);
  drawDitch();
}

function useTool(px: number, py: number) {
  if (!terrain || mode === "guarda") return;
  if (mode === "fossato" || mode === "opere") { ditchPoint(px, py, false); return; }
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
  if (gesture.kind === "tool") {
    if (mode === "fossato" || mode === "opere") { tapStart = { x: e.clientX, y: e.clientY }; ditchPoint(e.clientX, e.clientY, true); }
    else useTool(e.clientX, e.clientY);
  }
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
const up = (e: PointerEvent) => {
  const wasTool = gesture.kind === "tool";
  pts.delete(e.pointerId); regroup();
  if (wasTool && mode === "fossato") {
    if (ditch.length >= 2) showDitchBar(true);
    else { clearDitch(); toast("Trascina il dito lungo il percorso del fossato"); }
  }
  if (wasTool && mode === "opere") {
    if (ditch.length >= 2) showWorkBar(true);
    else {
      // tocco breve: apre o chiude la paratoia lì vicino
      const g = tapStart ? groundAt(tapStart.x, tapStart.y) : null;
      clearDitch();
      if (g && gateNear(g[0], g[1])) { send({ t: "paratoia", x: g[0], y: g[1] }); toast("Apro o chiudo la paratoia o la botola"); }
      else toast("Trascina il dito lungo l'opera; tocca una paratoia o una botola per aprirla o chiuderla");
    }
  }
};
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
    clearDitch();
    if (mode === "opere") toast("Trascina un dito per tracciare argine, palizzata, muro o paratoia; poi scegli tipo e altezza. Tocca una paratoia per aprirla o chiuderla", 6000);
    if ((mode === "fossato" || mode === "opere") && terrain && terrain.contour.value < 0.5) { terrain.contour.value = 1; $("contour").setAttribute("aria-pressed", "true"); }
    if (mode === "fossato") toast("Trascina un dito dal punto più alto al più basso; poi scegli larghezza e profondità e premi Scava. Due dita muovono la telecamera", 6000);
    else if (mode === "soldati") {
      if (!crowdActive && crowdIdx === 0) setCrowd(1);
      toast("Tocca il terreno: i soldati ci vanno scansandosi. Due dita muovono la telecamera", 4000);
    }
    else if (mode === "scava" || mode === "alza") toast("Tocca o trascina con un dito per modificare; due dita muovono la telecamera");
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
$("ditchw").addEventListener("click", () => { ditchW = (ditchW + 1) % DITCH_W.length; showDitchBar(true); });
$("ditchd").addEventListener("click", () => { ditchD = (ditchD + 1) % DITCH_D.length; bedA = bedB = null; showDitchBar(true); });
$("ditchno").addEventListener("click", clearDitch);
$("ditchmore").addEventListener("click", () => {
  appendNext = true;
  $("ditchprof").hidden = true; $("ditchbar").hidden = true; // lascia libero lo schermo per tracciare
  toast("Trascina di nuovo: il tracciato riparte dal suo ultimo punto", 3500);
});
$("ditchnext").addEventListener("click", () => {
  if (!lastDug) return;
  ditch = [lastDug.end]; bedA = lastDug.bedCm; bedB = null; appendNext = true;
  $("ditchnext").hidden = true;
  toast("Trascina dalla fine del fossato: il nuovo tratto parte alla stessa quota del fondo", 4000);
});
$("contour").addEventListener("click", () => {
  if (!terrain) return;
  const on = terrain.contour.value < 0.5;
  terrain.contour.value = on ? 1 : 0;
  $("contour").setAttribute("aria-pressed", String(on));
});
$("ditchok").addEventListener("click", () => {
  if (ditch.length < 2) return;
  const pr = ditchProfile();
  send({ t: "fossato", punti: ditch, larghezzaCm: DITCH_W[ditchW], profonditaCm: DITCH_D[ditchD],
    ...(bedA !== null || bedB !== null ? { fondoInizioCm: pr.bedStartCm, fondoFineCm: pr.bedEndCm } : {}) });
  lastDug = { end: ditch[ditch.length - 1], bedCm: pr.bedEndCm };
  toast(`Fossato di ${Math.round(ditchLength())} m scavato. "Prosegui" lo allunga dalla sua fine`, 4000);
  clearDitch();
  $("ditchnext").hidden = false;
});
$("foroBtn").addEventListener("click", () => {
  if (!orbit || !terrain) return;
  const [x, z] = terrain.toScene(874, 883); // fonte di Giuturna, nel Foro
  orbit.target.set(x - 250, 0, z + 120); orbit.dist = 1000; orbit.pitch = 1.15; // Foro, Velabro e Tevere insieme
});
let speed = 1;
$("speed").addEventListener("click", () => {
  speed = speed === 1 ? 5 : 1;
  send({ t: "speed", x: speed });
  $("speed").textContent = `Velocità ${speed}×`;
  $("speed").setAttribute("aria-pressed", String(speed > 1));
});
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
const QUICK_KEY = "roma.fase1.salvataggioRapido";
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
  const name = `roma-fase1-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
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
