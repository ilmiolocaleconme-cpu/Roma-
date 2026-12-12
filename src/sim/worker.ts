// Web Worker che ospita il nucleo: passo fisso di 10 tick al secondo, indipendente dagli fps.
import { expandBase, Grid, parseBase } from "../core/base";
import { ETA_REGIA } from "../core/era";
import { loadWorld, saveWorld } from "../core/save";
import { World } from "../core/world";
import type { FromWorker, ToWorker } from "./protocol";
import type * as Nav from "./nav";

export const BASE_ID = "palatino_base_v1";
const FINE_CELL_CM = 200;

const ctx = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };

let grid: Grid | null = null;
let world: World | null = null;
let paused = false;
let last = 0;
let acc = 0;
let stepMsAvg = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let lastStatus = 0;

// ---- prova di folla (Recast), caricata solo quando serve ----
// zona di 1 km intorno al Palatino, campionata ogni 4 m
const NAV_REGION = { gx0: 685, gy0: 500, cells: 500, step: 2 };
let nav: typeof Nav | null = null;
let navMesh: import("recast-navigation").NavMesh | null = null;
let navStats = { buildMs: 0, tris: 0, tiles: 0 };
let navDirty = false;
let crowd: Nav.CrowdTest | null = null;

async function setCrowd(count: number) {
  if (!world) return;
  if (crowd) { crowd.destroy(); crowd = null; }
  if (count <= 0) { post({ t: "agents", data: new Float32Array(0), count: 0 }); sendCrowdInfo(); return; }
  post({ t: "crowdInfo", count, buildMs: 0, tris: 0, tiles: 0, stepMs: 0, loading: true });
  nav ??= await import("./nav");
  await nav.initNav();
  if (!navMesh || navDirty) {
    navMesh?.destroy();
    const r = nav.buildNavMesh(world.size, world.cellCm, world.height, world.water, NAV_REGION);
    if (!r.navMesh) throw new Error(`navmesh non costruita: ${r.stats.error}`);
    navMesh = r.navMesh; navStats = r.stats; navDirty = false;
  }
  crowd = new nav.CrowdTest(navMesh, count, { x: 370, z: 0 }, 80, 753);
  sendCrowdInfo();
}
function sendCrowdInfo() {
  post({ t: "crowdInfo", count: crowd?.agents.length ?? 0, ...navStats, stepMs: crowd?.stepMs ?? 0 });
}

function post(m: FromWorker, tr: Transferable[] = []) { ctx.postMessage(m, tr); }

function sendFull(t: "ready" | "loaded") {
  const w = world!;
  const m = { t, size: w.size, cellCm: w.cellCm, height: w.height.slice(), water: w.water.slice(), soil: w.soil.slice(), veg: w.veg.slice() };
  post(m, [m.height.buffer, m.water.buffer, m.soil.buffer, m.veg.buffer]);
}

function flushDirty() {
  const w = world!;
  for (const r of w.takeDirty()) {
    navDirty = true; // la navmesh si ricostruisce alla prossima folla (prova: niente aggiornamento per blocchi)
    const bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1;
    const height = new Int32Array(bw * bh), water = new Uint16Array(bw * bh), veg = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      const src = (r.y0 + y) * w.size + r.x0;
      height.set(w.height.subarray(src, src + bw), y * bw);
      water.set(w.water.subarray(src, src + bw), y * bw);
      veg.set(w.veg.subarray(src, src + bw), y * bw);
    }
    post({ t: "patch", x0: r.x0, y0: r.y0, w: bw, h: bh, height, water, veg }, [height.buffer, water.buffer, veg.buffer]);
  }
}

function loop() {
  const w = world;
  if (!w) return;
  const now = performance.now();
  const tickMs = 1000 / w.era.tickPerSecondo;
  if (!paused) {
    acc += now - last;
    let n = 0;
    while (acc >= tickMs && n < 5) {
      const t0 = performance.now();
      w.step();
      if (crowd) {
        crowd.step(1 / w.era.tickPerSecondo);
        const data = crowd.snapshot();
        post({ t: "agents", data, count: crowd.agents.length }, [data.buffer]);
      }
      stepMsAvg = stepMsAvg * 0.95 + (performance.now() - t0) * 0.05;
      acc -= tickMs; n++;
    }
    if (acc > tickMs * 5) acc = 0; // non recuperare all'infinito dopo una pausa del browser
  }
  last = now;
  flushDirty();
  if (now - lastStatus > 500) {
    lastStatus = now;
    const c = w.calendar();
    if (crowd) sendCrowdInfo();
    post({ t: "status", tick: w.tick, anno: c.anno, giorno: c.giorno, stepMs: stepMsAvg, memBytes: w.memoryBytes() * 2, paused });
  }
}

ctx.onmessage = (e) => {
  const m = e.data;
  try {
    switch (m.t) {
      case "init": {
        grid = expandBase(parseBase(m.base), FINE_CELL_CM);
        world = new World(grid, ETA_REGIA, m.seed);
        sendFull("ready");
        last = performance.now();
        if (!timer) timer = setInterval(loop, 25);
        break;
      }
      case "cmd":
        if (!world) return;
        world.enqueue({ tick: world.tick + 1, kind: m.kind, x: m.x | 0, y: m.y | 0, raggio: m.raggio | 0, cm: m.cm | 0 });
        if (paused) { world.step(); flushDirty(); }
        break;
      case "pause": paused = m.paused; last = performance.now(); acc = 0; break;
      case "save": {
        if (!world) return;
        const json = JSON.stringify(saveWorld(world, BASE_ID));
        post({ t: "saved", json, bytes: json.length });
        break;
      }
      case "load": {
        if (!grid) return;
        world = loadWorld(JSON.parse(m.json), grid, ETA_REGIA, BASE_ID);
        world.takeDirty();
        navDirty = true;
        sendFull("loaded");
        break;
      }
      case "crowd":
        setCrowd(m.count).catch((err) => post({ t: "error", msg: `Folla: ${err instanceof Error ? err.message : String(err)}` }));
        break;
      case "crowdGo":
        crowd?.moveAll(m.x, m.z);
        break;
      case "hash":
        if (world) post({ t: "hash", hash: world.stateHash(), tick: world.tick });
        break;
    }
  } catch (err) {
    post({ t: "error", msg: err instanceof Error ? err.message : String(err) });
  }
};
