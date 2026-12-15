// Prova del disegno degli abitanti: src/render/abitanti.ts vero, alimentato da un finto nucleo in questa pagina
// che manda lo stesso messaggio del Worker ("abitanti", 5 volte al secondo). Il tocco sceglie un abitante e i
// pulsanti gli danno ordini diretti (vai, corri, lavora, fermati): nel gioco questi ordini vanno al nucleo.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Scena, telefono } from "../src/render/scena";
import { suolo } from "../src/render/texture";
import { AbitantiRenderer, type MsgAbitanti } from "../src/render/abitanti";

const $ = (id: string) => document.getElementById(id)!;
const canvas = $("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !telefono });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, telefono ? 1 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 3000);
camera.position.set(22, 16, 30);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.5, 0); controls.maxPolarAngle = Math.PI * 0.45; controls.minDistance = 3; controls.maxDistance = 220;
const scena = new Scena(renderer, scene, camera);

const det = suolo();
det.map.repeat.set(60, 60); det.normal.repeat.set(60, 60);
const prato = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: new THREE.Color(0.52, 0.55, 0.31).convertSRGBToLinear().multiplyScalar(1.25), map: det.map, normalMap: det.normal, roughness: 0.95 }));
prato.receiveShadow = true;
scene.add(prato);

// capanne semplici (solo riferimento di scala: ~5 m di diametro), non sono gli edifici del gioco
const paglia = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.45, 0.28).convertSRGBToLinear(), roughness: 1 });
const fango = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.45, 0.35, 0.25).convertSRGBToLinear(), roughness: 1 });
const CAPANNE: [number, number][] = [[-12, -8], [6, -14], [14, 4], [-4, 12], [-18, 8], [20, -10]];
for (const [x, z] of CAPANNE) {
  const muro = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.5, 1.6, 10), fango); muro.position.set(x, 0.8, z);
  const tetto = new THREE.Mesh(new THREE.ConeGeometry(3, 2.6, 10), paglia); tetto.position.set(x, 2.9, z);
  for (const m of [muro, tetto]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
}
// qualche tronco nel bosco di prova (zona dei boscaioli)
for (let i = 0; i < 9; i++) {
  const a = i * 2.4, r = 2 + (i % 3) * 2.6;
  const t = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 6, 7), fango); t.position.set(-34 + Math.cos(a) * r, 3, -26 + Math.sin(a) * r);
  const c = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 0), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.2, 0.32, 0.14).convertSRGBToLinear(), roughness: 1 }));
  c.position.set(t.position.x, 6.5, t.position.z);
  for (const m of [t, c]) { m.castShadow = true; scene.add(m); }
}
// campo da lavorare (riferimento visivo della zona di lavoro del finto nucleo)
const CAMPO = { x: 30, z: 20, r: 12 };
const terra = new THREE.Mesh(new THREE.CircleGeometry(CAMPO.r, 24).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: new THREE.Color(0.36, 0.27, 0.18).convertSRGBToLinear(), roughness: 1 }));
terra.position.set(CAMPO.x, 0.02, CAMPO.z); terra.receiveShadow = true; scene.add(terra);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize); resize();

// ---------- finto nucleo ----------
const NOMI_TIPO = ["Uomo", "Donna", "Anziano", "Bambino"];
const NOMI_MESTIERE = ["", "contadino", "boscaiolo", "pastore", "guerriero della leva"];
const STATI = ["fermo", "cammina", "lavora", "corre", "porta legna", "colpito", "caduto"];
const BOSCO = { x: -34, z: -26, r: 9 }, RADUNO = { x: -30, z: 22 };
type P = { id: number; x: number; z: number; tx: number; tz: number; dir: number; stato: number; tipo: number; fino: number; ordine: "" | "vai" | "corri" | "porta" | "lavora" | "fermo";
  mestiere: number; lavoro: number; finoColpo: number };
const gente: P[] = [];
let seme = 7;
const rnd = () => ((seme = (seme * 16807) % 2147483647) / 2147483647);
let prossimoId = 1;
function aggiungi(n: number) {
  for (let i = 0; i < n; i++) {
    const r = rnd(), tipo = r < 0.4 ? 0 : r < 0.75 ? 1 : r < 0.85 ? 2 : 3;
    const a = rnd() * Math.PI * 2, d = 4 + rnd() * 40;
    const q = rnd(), mestiere = tipo !== 0 ? (tipo === 1 ? 1 : 0) : q < 0.45 ? 1 : q < 0.65 ? 2 : q < 0.8 ? 3 : 4;
    gente.push({ id: prossimoId++, x: Math.cos(a) * d, z: Math.sin(a) * d, tx: 0, tz: 0, dir: rnd() * 6.28, stato: 0, tipo, fino: rnd() * 4, ordine: "",
      mestiere, lavoro: mestiere === 2 ? 3 : Math.floor(rnd() * 3), finoColpo: 0 });
  }
}
aggiungi(120);
let tSim = 0;
function passoNucleo(dt: number) {
  tSim += dt;
  for (const p of gente) {
    const corsa = p.stato === 3;
    if (p.stato === 1 || corsa || p.stato === 4) {
      const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
      const v = (corsa ? 3.3 : p.stato === 4 ? 1.0 : 1.2) * (p.tipo === 3 ? 0.8 : p.tipo === 2 ? 0.8 : 1) * dt; // 12 e 33 cm/tick da data/persone/eta_regia.json
      if (d <= v) {
        p.x = p.tx; p.z = p.tz;
        if (p.ordine === "vai" || p.ordine === "corri" || p.ordine === "porta") { p.stato = 0; p.ordine = "fermo"; }
        else {
          const alCampo = Math.hypot(p.x - CAMPO.x, p.z - CAMPO.z) < CAMPO.r, alBosco = Math.hypot(p.x - BOSCO.x, p.z - BOSCO.z) < BOSCO.r + 2;
          const alRaduno = Math.hypot(p.x - RADUNO.x, p.z - RADUNO.z) < 8;
          p.stato = (alCampo && p.tipo < 2) || (alBosco && p.mestiere === 2) || (alRaduno && p.mestiere === 4) ? 2 : 0;
          p.fino = tSim + 4 + rnd() * 10;
        }
      } else { p.x += (dx / d) * v; p.z += (dz / d) * v; p.dir = Math.atan2(dx, dz); }
      continue;
    }
    if (p.stato === 5 && tSim > p.finoColpo) { p.stato = 0; p.ordine = "fermo"; }
    if (p.ordine) continue; // fermo o lavoro per ordine: resta finché non riceve un altro ordine
    if (tSim < p.fino) continue;
    // vita del villaggio: chi va al campo, chi gira tra le capanne
    const meta = p.mestiere === 2 ? BOSCO : p.mestiere === 4 ? { ...RADUNO, r: 6 } : CAMPO;
    if (rnd() < (p.mestiere >= 2 && p.mestiere !== 3 ? 0.7 : 0.35) && p.tipo < 2) { const a = rnd() * 6.28, r = Math.sqrt(rnd()) * (meta.r - 1); p.tx = meta.x + Math.cos(a) * r; p.tz = meta.z + Math.sin(a) * r; }
    else { const a = rnd() * 6.28, r = 3 + rnd() * 30; p.tx = Math.cos(a) * r; p.tz = Math.sin(a) * r; }
    p.stato = 1;
  }
}
function messaggio(): MsgAbitanti {
  const n = gente.length;
  const m: MsgAbitanti = { t: "abitanti", n, id: new Uint32Array(n), xz: new Float32Array(n * 2), stato: new Uint8Array(n), tipo: new Uint8Array(n), dir: new Float32Array(n),
    mestiere: new Uint8Array(n), lavoro: new Uint8Array(n) };
  gente.forEach((p, i) => { m.id[i] = p.id; m.xz[i * 2] = p.x; m.xz[i * 2 + 1] = p.z; m.stato[i] = p.stato; m.tipo[i] = p.tipo; m.dir[i] = p.dir; m.mestiere![i] = p.mestiere; m.lavoro![i] = p.lavoro; });
  return m;
}

// ---------- disegno ----------
const ab = new AbitantiRenderer(scene, () => 0);
ab.carica(new URL("./persone.json", document.baseURI).href)
  .then(() => { $("wait").style.display = "none"; })
  .catch((e) => { $("wait").textContent = `Errore: ${e.message}`; });

// ---------- tocco e ordini ----------
let scelto: P | null = null;
let attesa: "" | "vai" | "corri" | "porta" = "";
const giu = { x: 0, y: 0, t: 0 };
canvas.addEventListener("pointerdown", (e) => { giu.x = e.clientX; giu.y = e.clientY; giu.t = performance.now(); });
canvas.addEventListener("pointerup", (e) => {
  if (Math.hypot(e.clientX - giu.x, e.clientY - giu.y) > 8 || performance.now() - giu.t > 500) return; // era un trascinamento
  const nx = (e.clientX / window.innerWidth) * 2 - 1, ny = -(e.clientY / window.innerHeight) * 2 + 1;
  if (attesa && scelto) {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    const hit = ray.intersectObject(prato)[0];
    if (hit) { scelto.tx = hit.point.x; scelto.tz = hit.point.z; scelto.stato = attesa === "corri" ? 3 : attesa === "porta" ? 4 : 1; scelto.ordine = attesa; }
    attesa = ""; aggiornaPannello(); return;
  }
  // scelta sullo schermo: l'abitante il cui petto è più vicino al dito, entro 32 px
  const v = new THREE.Vector3(); let best: P | null = null, bd = 32 * 32;
  for (const p of gente) {
    if (!ab.posizione(p.id, v)) continue;
    v.y += 1.0; v.project(camera); if (v.z > 1) continue;
    const sx = (v.x + 1) / 2 * window.innerWidth, sy = (1 - v.y) / 2 * window.innerHeight;
    const d = (sx - e.clientX) ** 2 + (sy - e.clientY) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  scelto = best; ab.evidenzia(best ? best.id : null); aggiornaPannello();
});
function aggiornaPannello() {
  $("cmd").style.display = scelto ? "flex" : "none";
  if (scelto) $("nome").textContent = `${NOMI_TIPO[scelto.tipo]}${NOMI_MESTIERE[scelto.mestiere] ? " (" + NOMI_MESTIERE[scelto.mestiere] + ")" : ""} n. ${scelto.id} · ${STATI[scelto.stato]}`;
  $("aiuto").textContent = attesa ? "Tocca il punto dove deve andare" : "Tocca un abitante per sceglierlo";
  $("cPorta").classList.toggle("on", attesa === "porta");
  $("cVai").classList.toggle("on", attesa === "vai"); $("cCorri").classList.toggle("on", attesa === "corri");
}
$("cVai").onclick = () => { attesa = attesa === "vai" ? "" : "vai"; aggiornaPannello(); };
$("cCorri").onclick = () => { attesa = attesa === "corri" ? "" : "corri"; aggiornaPannello(); };
$("cPorta").onclick = () => { attesa = attesa === "porta" ? "" : "porta"; aggiornaPannello(); };
$("cLavora").onclick = () => { if (scelto) { scelto.stato = 2; scelto.lavoro = scelto.mestiere === 2 ? 3 : 0; scelto.ordine = "lavora"; } aggiornaPannello(); };
const lavora = (l: number) => () => { if (scelto) { scelto.stato = 2; scelto.lavoro = l; scelto.ordine = "lavora"; } aggiornaPannello(); };
$("cSemina").onclick = lavora(1); $("cMiete").onclick = lavora(2); $("cTaglia").onclick = lavora(3);
$("cColpito").onclick = () => { if (scelto) { scelto.stato = 5; scelto.finoColpo = tSim + 0.7; scelto.ordine = "fermo"; } aggiornaPannello(); };
$("cCade").onclick = () => { if (scelto) { scelto.stato = 6; scelto.ordine = "fermo"; } aggiornaPannello(); };
$("cFermo").onclick = () => { if (scelto) { scelto.stato = 0; scelto.ordine = "fermo"; } aggiornaPannello(); };
$("cChiudi").onclick = () => { if (scelto) scelto.ordine = ""; scelto = null; attesa = ""; ab.evidenzia(null); aggiornaPannello(); };
$("bPiu").onclick = () => aggiungi(100);
$("bOmbre").onclick = (e) => { const b = e.currentTarget as HTMLElement; b.classList.toggle("on"); scena.ombre = b.classList.contains("on"); };

// ---------- ciclo ----------
let prima = performance.now(), accMsg = 0;
const tempi: number[] = [];
let lastHud = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - prima) / 1000); prima = now;
  passoNucleo(dt);
  accMsg += dt;
  if (accMsg >= 0.2) { accMsg -= 0.2; ab.imposta(messaggio()); if (scelto) aggiornaPannello(); }
  controls.update();
  scena.update(controls.target, camera.position.distanceTo(controls.target));
  const t0 = performance.now();
  ab.aggiorna(dt, camera);
  const ms = performance.now() - t0;
  renderer.render(scene, camera);
  tempi.push(now); while (tempi[0] < now - 1000) tempi.shift();
  if (now - lastHud > 500) {
    lastHud = now;
    const c = ab.conteggi();
    $("fps").textContent = `${tempi.length} fps · abitanti ${ms.toFixed(2)} ms · ${renderer.info.render.calls} chiamate · ${Math.round(renderer.info.render.triangles / 1000)}k triangoli`;
    $("conti").textContent = `${c.abitanti} abitanti: ${c.animate} animati, ${c.sagome} sagome`;
  }
}
requestAnimationFrame(frame);

// solo per i controlli automatici: pagina aperta con #debug
if (location.hash.includes("debug")) (window as unknown as { __prova: unknown }).__prova = { ab, gente, camera, controls };
