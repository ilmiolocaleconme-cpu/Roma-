// Web Worker che ospita il nucleo: passo fisso di 10 tick al secondo, indipendente dagli fps.
import { expandBase, Grid, parseBase } from "../core/base";
import { ETA_REGIA } from "../core/era";
import { loadWorld, saveWorld } from "../core/save";
import { TILE, type AcqueData } from "../core/water";
import { PARTI_MESE_BOSCO, World } from "../core/world";
import acqueJson from "../../data/terrain/palatino_acque.json";
import type { EconomiaInfo, FromWorker, StatoBosco, ToWorker } from "./protocol";
import type * as Nav from "./nav";

export const BASE_ID = "palatino_base_v2";
const ACQUE = acqueJson as AcqueData;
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
let lastWater = 0;
let speed = 1;
let waterMsAvg = 0;
let waterMsMax = 0;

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
  const m = { t, size: w.size, cellCm: w.cellCm, height: w.height.slice(), water: w.water.slice(), soil: w.soil.slice(), veg: w.veg.slice(), opera: w.opera.slice() };
  post(m, [m.height.buffer, m.water.buffer, m.soil.buffer, m.veg.buffer, m.opera.buffer]);
}

function flushDirty() {
  const w = world!;
  for (const r of w.takeDirty()) {
    navDirty = true; // la navmesh si ricostruisce alla prossima folla (prova: niente aggiornamento per blocchi)
    const bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1;
    const height = new Int32Array(bw * bh), water = new Uint16Array(bw * bh), veg = new Uint8Array(bw * bh), opera = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      const src = (r.y0 + y) * w.size + r.x0;
      height.set(w.height.subarray(src, src + bw), y * bw);
      water.set(w.water.subarray(src, src + bw), y * bw);
      veg.set(w.veg.subarray(src, src + bw), y * bw);
      opera.set(w.opera.subarray(src, src + bw), y * bw);
    }
    post({ t: "patch", x0: r.x0, y0: r.y0, w: bw, h: bh, height, water, veg, opera }, [height.buffer, water.buffer, veg.buffer, opera.buffer]);
  }
}

/** Invia alla grafica solo l'acqua dei riquadri che si sono mossi (al massimo 2-3 volte al secondo). */
function flushWater() {
  const w = world!;
  for (const t of w.waterSim.takeChangedTiles()) {
    const x0 = (t % w.waterSim.tiles) * TILE, y0 = Math.floor(t / w.waterSim.tiles) * TILE;
    const bw = Math.min(TILE, w.size - x0), bh = Math.min(TILE, w.size - y0);
    const water = new Uint16Array(bw * bh);
    for (let y = 0; y < bh; y++) { const src = (y0 + y) * w.size + x0; water.set(w.water.subarray(src, src + bw), y * bw); }
    post({ t: "water", x0, y0, w: bw, h: bh, water }, [water.buffer]);
  }
}

/** Acqua nella palude del Foro (quadrato di 160 m intorno alla fonte) rispetto al terreno di partenza, in %. */
/** Palude del Foro: ettari della zona allagata (almeno 5 cm d'acqua, Tevere escluso) collegata alla fonte di Giuturna,
 *  entro 400 m dalla fonte. Si conta l'area, non il volume: il numero dice quanta terra è sott'acqua. */
let foroInizio = -1;
function paludeHa(W: Uint16Array): number {
  const w = world!, f = ACQUE.sorgenti[0];
  if (!f) return 0;
  const S = w.size, seen = new Uint8Array(S * S), q = [f.y * S + f.x];
  seen[q[0]] = 1;
  let n = 0;
  while (q.length) {
    const i = q.pop()!; n++;
    const x = i % S, y = (i / S) | 0;
    if (Math.abs(x - f.x) >= 200 || Math.abs(y - f.y) >= 200) continue;
    for (const j of [i - 1, i + 1, i - S, i + S]) if (!seen[j] && W[j] >= 50 && !w.waterSim.river[j]) { seen[j] = 1; q.push(j); }
  }
  return Math.round((n * (w.cellCm / 100) ** 2) / 100) / 100; // ettari, 2 decimali
}
function foroHa(): { ora: number; inizio: number } {
  if (foroInizio < 0) foroInizio = paludeHa(world!.base.water);
  return { ora: paludeHa(world!.water), inizio: foroInizio };
}

function economiaInfo(w: World): EconomiaInfo | null {
  const e = w.economia;
  if (!e) return null;
  let uomini = 0, donne = 0, anziani = 0, bambini = 0, kcal = 0;
  for (const f of e.famiglie) { uomini += f.uomini; donne += f.donne; anziani += f.anziani; bambini += f.bambini; kcal += e.kcalFamiglia(f); }
  const s = e.scorteTotali(), D = e.dati;
  const kcalScorte = s.farro * D.kcalKg.farro + s.fave * D.kcalKg.fave;
  const u = w.ultimoEsito;
  return {
    passo: e.passo, giorniPasso: e.giorniPasso().giorni,
    fuoco: w.fuoco && w.bosco ? { accese: w.fuoco.inCorso(), fuoriZonaHa: (w.ultimoIncendio.fuoriZona * w.bosco.dati.cellaM ** 2) / 10000 } : null,
    popolazione: uomini + donne + anziani + bambini, famiglie: e.famiglie.length, adulti: uomini + donne, occupati: u?.lavoro.occupati ?? 0,
    uomini, donne, anziani, bambini, scorte: s, granaio: { ...e.granaio },
    giorniDiCibo: kcal > 0 ? Math.floor(kcalScorte / kcal) : 0,
    posti: e.posti.map((p) => ({ id: p.id, tipo: p.tipo, coltura: p.coltura, ettari: p.ettari, voluti: p.lavoratoriVoluti, priorita: p.priorita,
      aratoHa: Math.round(p.aratoHa * 10) / 10, seminatoHa: Math.round(p.seminatoHa * 10) / 10, sarchiatoHa: Math.round(p.sarchiatoHa * 10) / 10,
      raccoltoHa: Math.round(p.raccoltoHa * 10) / 10, covoniKg: p.covoniKg, distanzaM: p.distanzaM, zona: p.zona ? p.zona.map(([x, y]) => [x, y] as [number, number]) : undefined,
      resa: p.tipo === "bosco" ? e.legnaPerGiorno(p) / D.lavoro.bosco.legnaKgPerGiornoLavoro : e.fattoreCammino(p),
      disbosca: !!p.disbosca, debbio: !!p.debbio, legnaRestaKg: p.tipo === "bosco" && p.zona && w.bosco ? Math.round(w.legnaNellaZona(p)) : null })),
    ultimo: u ? { copertura: u.copertura, freddo: u.freddo, nati: u.nati, morti: u.morti, mortiFame: u.mortiFame, mortiFreddo: u.mortiFreddo,
      seminatoHa: u.lavoro.seminatoHa, raccoltoKg: u.lavoro.raccoltoKg, persoHa: u.lavoro.persoHa, legnaKg: u.lavoro.legnaKg, sementeMancante: u.lavoro.sementeMancante,
      aratoHa: u.lavoro.aratoHa, sarchiatoHa: u.lavoro.sarchiatoHa, trebbiatoKg: u.lavoro.trebbiatoKg, persoCovoniKg: u.lavoro.persoCovoniKg,
      perditeKg: u.perditeKg.farro + u.perditeKg.fave, fuoriCapienzaKg: u.fuoriCapienzaKg, camminoGiorni: Math.round(u.lavoro.camminoGiorni), boscoVuoto: u.lavoro.boscoVuoto } : null,
  };
}

/** il bosco cambia solo con il lavoro (passi di economia) e a fine mese: si manda solo allora */
let boscoFirma = "";
function sendBosco(forza = false) {
  const b = world?.bosco;
  if (!world || !b) return;
  const firma = `${world.economia?.passo ?? 0}:${world.boscoMese}:${world.boscoParte}`;
  if (!forza && (firma === boscoFirma || world.boscoParte < PARTI_MESE_BOSCO)) return;
  boscoFirma = firma;
  const stato: StatoBosco = { nx: b.nx, ny: b.ny, cellaM: b.dati.cellaM, specieIds: b.dati.specie.map((s) => s.id),
    specie: b.specie.slice(), conta: b.conta.map((c) => c.slice()), ceppi: b.ceppi.slice(),
    piantati: b.piantati.filter((a) => !a.tagliato).map((a) => ({ xCm: a.xCm, yCm: a.yCm, specie: a.specie, fase: b.fasePiantato(a) })) };
  post({ t: "bosco", stato }, [stato.specie.buffer, ...stato.conta.map((c) => c.buffer), stato.ceppi.buffer]);
}

function loop() {
  const w = world;
  if (!w) return;
  const now = performance.now();
  const tickMs = 1000 / (w.era.tickPerSecondo * speed);
  if (!paused) {
    acc += now - last;
    let n = 0;
    const max = 5 * speed;
    while (acc >= tickMs && n < max) {
      const t0 = performance.now();
      w.step();
      waterMsAvg = waterMsAvg * 0.95 + w.waterSim.tickMs * 0.05;
      if (w.waterSim.tickMs > waterMsMax) waterMsMax = w.waterSim.tickMs;
      if (crowd) {
        crowd.step(1 / w.era.tickPerSecondo);
        const data = crowd.snapshot();
        post({ t: "agents", data, count: crowd.agents.length }, [data.buffer]);
      }
      stepMsAvg = stepMsAvg * 0.95 + (performance.now() - t0) * 0.05;
      acc -= tickMs; n++;
    }
    if (acc > tickMs * max) acc = 0; // non recuperare all'infinito dopo una pausa del browser
  }
  last = now;
  flushDirty();
  sendBosco();
  if (now - lastWater > 400) { lastWater = now; flushWater(); }
  if (now - lastStatus > 500) {
    lastStatus = now;
    const c = w.calendar();
    if (crowd) sendCrowdInfo();
    post({ t: "status", tick: w.tick, anno: c.anno, giorno: c.giorno, stepMs: stepMsAvg, memBytes: w.memoryBytes() * 2, paused,
      acquaMs: waterMsAvg, acquaMax: waterMsMax, zone: w.waterSim.lastActive, tratti: w.waterSim.canali.length, tevereCm: w.waterSim.riverLevel, speed, foro: foroHa(), acquaPersaM3: Math.round((w.waterSim.persaMm * (w.cellCm / 100) ** 2) / 1000), economia: economiaInfo(w) });
    waterMsMax = 0;
  }
}

ctx.onmessage = (e) => {
  const m = e.data;
  try {
    switch (m.t) {
      case "init": {
        grid = expandBase(parseBase(m.base), FINE_CELL_CM);
        world = new World(grid, ETA_REGIA, m.seed, ACQUE);
        world.waterSim.takeChangedTiles();
        sendFull("ready");
        sendBosco(true);
        last = performance.now();
        if (!timer) timer = setInterval(loop, 25);
        break;
      }
      case "cmd":
        if (!world) return;
        world.enqueue({ tick: world.tick + 1, kind: m.kind, x: m.x | 0, y: m.y | 0, raggio: m.raggio | 0, cm: m.cm | 0 });
        if (paused) { world.step(); flushDirty(); }
        break;
      case "fossato": {
        if (!world) return;
        const punti = (Array.isArray(m.punti) ? m.punti : []).slice(0, 256)
          .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .map((p) => [p[0] | 0, p[1] | 0] as [number, number]);
        if (punti.length < 2) { post({ t: "error", msg: "Il fossato ha bisogno di almeno due punti" }); return; }
        world.enqueue({ tick: world.tick + 1, kind: "fossato", punti, larghezzaCm: m.larghezzaCm | 0, profonditaCm: m.profonditaCm | 0,
          ...(Number.isFinite(m.fondoInizioCm) && Number.isFinite(m.fondoFineCm) ? { fondoInizioCm: Math.round(m.fondoInizioCm!), fondoFineCm: Math.round(m.fondoFineCm!) } : {}) });
        if (paused) { world.step(); flushDirty(); }
        break;
      }
      case "opera": {
        if (!world) return;
        const punti = (Array.isArray(m.punti) ? m.punti : []).slice(0, 256)
          .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .map((p) => [p[0] | 0, p[1] | 0] as [number, number]);
        if (punti.length < 2) { post({ t: "error", msg: "L'opera ha bisogno di almeno due punti" }); return; }
        world.enqueue({ tick: world.tick + 1, kind: "opera", punti, tipo: m.tipo, altezzaCm: m.altezzaCm | 0,
          ...(Number.isFinite(m.cimaCm) ? { cimaCm: Math.round(m.cimaCm!) } : {}),
          ...(Number.isFinite(m.boccaCm) ? { boccaCm: Math.round(m.boccaCm!) } : {}) });
        if (paused) { world.step(); flushDirty(); }
        break;
      }
      case "paratoia":
        if (!world) return;
        world.enqueue({ tick: world.tick + 1, kind: "paratoia", x: m.x | 0, y: m.y | 0 });
        if (paused) { world.step(); flushDirty(); }
        break;
      case "lavoro":
        if (!world || !m.op || typeof m.op !== "object") return;
        world.enqueue({ tick: world.tick + 1, kind: "lavoro", op: m.op });
        if (paused) world.step();
        break;
      case "speed": speed = m.x === 5 ? 5 : 1; acc = 0; break;
      case "pause": paused = m.paused; last = performance.now(); acc = 0; break;
      case "save": {
        if (!world) return;
        const json = JSON.stringify(saveWorld(world, BASE_ID));
        post({ t: "saved", json, bytes: json.length });
        break;
      }
      case "load": {
        if (!grid) return;
        world = loadWorld(JSON.parse(m.json), grid, ETA_REGIA, BASE_ID, ACQUE);
        world.takeDirty();
        world.waterSim.takeChangedTiles();
        navDirty = true;
        sendFull("loaded");
        sendBosco(true);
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
