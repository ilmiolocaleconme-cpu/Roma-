// Prova di percorsi e folle con Recast/Detour (recast-navigation-js, WebAssembly).
// Vive accanto al nucleo, non dentro: il nucleo resta TypeScript puro e intero.
// Coordinate di scena: x verso est, y in alto, z verso sud, origine al centro dell'area.
import { Crowd, CrowdAgent, init, NavMesh } from "recast-navigation";
import { generateTiledNavMesh } from "recast-navigation/generators";
import { Rng } from "../core/rng";
import { fermata, mescola, lunga, PASSO_SCALA, sullaScala, vicinoA } from "./salita";

export interface NavRegion { gx0: number; gy0: number; cells: number; step: number }

export interface NavStats { buildMs: number; tris: number; tiles: number; ok: boolean; error?: string }

/** Ponte aperto da percorrere (metri di scena): asse da a a b, quota del piano, larghezza, rampe oltre le due rive. */
export interface PonteNav { ax: number; az: number; bx: number; bz: number; y: number; largM: number; rampeM: [number, number] }
/** la striscia dei percorsi è più larga del ponte: Recast toglie un bordo largo una cella; chi cammina resta sul piano (sulPiano) */
const LARGO_NAV_M = 8, OLTRE_RIVA_M = 16;

/** Chi attraversa resta fra i parapetti: sposta di lato i punti (x, z a coppie) che cadono sul ponte. */
export function sulPiano(xz: Float32Array, ponti: PonteNav[]): void {
  for (const p of ponti) {
    const L = Math.hypot(p.bx - p.ax, p.bz - p.az), ux = (p.bx - p.ax) / L, uz = (p.bz - p.az) / L, m = p.largM / 2 - 0.6;
    for (let i = 0; i < xz.length; i += 2) {
      const dx = xz[i] - p.ax, dz = xz[i + 1] - p.az, t = dx * ux + dz * uz, l = dx * -uz + dz * ux;
      if (t < 0 || t > L || Math.abs(l) > LARGO_NAV_M || Math.abs(l) <= m) continue;
      const k = Math.sign(l) * m; xz[i] = p.ax + ux * t - uz * k; xz[i + 1] = p.az + uz * t + ux * k;
    }
  }
}

let ready: Promise<void> | null = null;
export const initNav = () => (ready ??= init());

/** Costruisce la navmesh da una zona della griglia; l'acqua profonda più di 30 cm non è calpestabile. */
export function buildNavMesh(
  size: number, cellCm: number, height: Int32Array, water: Uint16Array, r: NavRegion, cs = 1.0, ponti: PonteNav[] = [],
): { navMesh?: NavMesh; stats: NavStats } {
  const t0 = performance.now();
  const cellM = cellCm / 100, half = (size * cellM) / 2;
  const n = Math.floor(r.cells / r.step) + 1;
  const pos: number[] | Float32Array = ponti.length ? new Array<number>(n * n * 3).fill(0) : new Float32Array(n * n * 3);
  const wet = new Uint8Array(n * n);
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const gx = Math.min(size - 1, r.gx0 + i * r.step), gy = Math.min(size - 1, r.gy0 + j * r.step);
      const idx = gy * size + gx;
      pos[k * 3] = gx * cellM - half; pos[k * 3 + 1] = height[idx] / 100; pos[k * 3 + 2] = half - gy * cellM;
      wet[k] = water[idx] >= 300 ? 1 : 0; // acqua in mm
    }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      if (wet[a] | wet[b] | wet[c] | wet[d]) continue;
      idx.push(a, b, c, b, d, c);
    }
  // ponti aperti: una striscia sopra l'acqua che entra un po' nelle rive (i riquadri di terreno finiscono prima della sponda)
  if (Array.isArray(pos)) for (const p of ponti) {
    const L = Math.hypot(p.bx - p.ax, p.bz - p.az), ux = (p.bx - p.ax) / L, uz = (p.bz - p.az) / L, w = Math.max(p.largM, LARGO_NAV_M) / 2;
    // quota del terreno fra le celle, senza gradini: Recast non sale scalini oltre 60 cm
    const terra = (x: number, z: number) => {
      const fx = Math.max(0, Math.min(size - 1.001, (x + half) / cellM)), fy = Math.max(0, Math.min(size - 1.001, (half - z) / cellM));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, o = j * size + i;
      return ((height[o] * (1 - u) + height[o + 1] * u) * (1 - v) + (height[o + size] * (1 - u) + height[o + size + 1] * u) * v) / 100;
    };
    const da = -Math.max(OLTRE_RIVA_M, p.rampeM[0]), a = L + Math.max(OLTRE_RIVA_M, p.rampeM[1]), passi = Math.ceil((a - da) / 2), LATI = 5;
    const qa = terra(p.ax, p.az), qb = terra(p.bx, p.bz), base = pos.length / 3;
    for (let k = 0; k <= passi; k++) {
      const t = da + ((a - da) * k) / passi;
      for (let l = 0; l < LATI; l++) {
        const s = (l / (LATI - 1) - 0.5) * 2 * w, x = p.ax + ux * t - uz * s, z = p.az + uz * t + ux * s;
        // sul fiume il piano (se la riva è più alta ci si scende piano); oltre la riva la rampa, finché non incontra la terra
        const y = t < 0 ? Math.max(p.y + t / 8, terra(x, z) + 0.05) : t > L ? Math.max(p.y - (t - L) / 8, terra(x, z) + 0.05) : Math.max(p.y, qa - t / 4, qb - (L - t) / 4);
        pos.push(x, y, z);
        if (k && l) { const q = base + k * LATI + l; idx.push(q - LATI - 1, q - LATI, q - 1, q - LATI, q, q - 1); }
      }
    }
  }
  const ch = 0.2;
  const res = generateTiledNavMesh(pos, idx, {
    cs, ch, tileSize: 64,
    walkableSlopeAngle: 40,
    walkableHeight: Math.ceil(1.8 / ch),
    // Con caselle da 2 m questo limite è di fatto una pendenza: 0,4-0,6 m scambia per gradini anche salite dolci e la riva
    // in fondo al ponte resta staccata. Con un ponte si usa 1,8 m; senza ponti resta il valore di sempre (0,4 per arrotondamento).
    // Con i colli veri (versione 83) anche il villaggio senza ponti restava un'isola: a caselle da 2 m il limite vero è la pendenza qui sopra.
    walkableClimb: ponti.length || cs >= 2 ? Math.round(1.8 / ch) : Math.floor(0.6 / ch),
    walkableRadius: Math.max(1, Math.ceil(0.4 / cs)),
    maxEdgeLen: 12, maxSimplificationError: 1.3,
    minRegionArea: 8, mergeRegionArea: 20,
    maxVertsPerPoly: 6, detailSampleDist: 6, detailSampleMaxError: 1,
  });
  const stats: NavStats = { buildMs: performance.now() - t0, tris: idx.length / 3, tiles: 0, ok: res.success };
  if (!res.success) { stats.error = res.error; return { stats }; }
  stats.tiles = res.navMesh.getMaxTiles();
  return { navMesh: res.navMesh, stats };
}

/** Folla di prova: due gruppi che si incrociano, poi ognuno sceglie nuove mete. */
export class CrowdTest {
  readonly crowd: Crowd;
  readonly agents: CrowdAgent[] = [];
  private rng: Rng;
  private center: { x: number; z: number };
  stepMs = 0;

  constructor(navMesh: NavMesh, count: number, center: { x: number; z: number }, private spread: number, seed: number) {
    this.crowd = new Crowd(navMesh, { maxAgents: Math.max(1, count), maxAgentRadius: 0.5 });
    this.rng = new Rng(seed);
    this.center = center;
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const p = this.snap(center.x + side * spread * 0.5 + this.jitter(8), center.z + this.jitter(spread * 0.6));
      if (!p) continue;
      const a = this.crowd.addAgent(p, {
        radius: 0.4, height: 1.7, maxAcceleration: 6, maxSpeed: 1.3 + (this.rng.int(40) / 100),
        collisionQueryRange: 3, pathOptimizationRange: 12, separationWeight: 2,
      });
      this.agents.push(a);
      const t = this.snap(center.x - side * spread * 0.5 + this.jitter(8), center.z + this.jitter(spread * 0.6));
      if (t) a.requestMoveTarget(t);
    }
  }

  private jitter(r: number) { return (this.rng.int(2001) - 1000) / 1000 * r; }

  private snap(x: number, z: number) {
    const q = this.crowd.navMeshQuery.findClosestPoint({ x, y: 50, z }, { halfExtents: { x: 8, y: 80, z: 8 } });
    return q.success && q.polyRef ? q.point : null;
  }

  /** Manda tutti verso un punto (comando di gruppo). */
  moveAll(x: number, z: number) {
    for (const a of this.agents) {
      const t = this.snap(x + this.jitter(12), z + this.jitter(12));
      if (t) a.requestMoveTarget(t);
    }
  }

  step(dt: number) {
    const t0 = performance.now();
    this.crowd.update(dt);
    // chi è arrivato sceglie una nuova meta, con il generatore deterministico
    for (const a of this.agents) {
      const p = a.position(), t = a.target();
      if (Math.hypot(p.x - t.x, p.z - t.z) < 1.5) {
        const nt = this.snap(this.center.x + this.jitter(this.spread), this.center.z + this.jitter(this.spread));
        if (nt) a.requestMoveTarget(nt);
      }
    }
    this.stepMs = this.stepMs * 0.9 + (performance.now() - t0) * 0.1;
  }

  /** Posizioni e direzione di marcia: [x, y, z, angolo] per agente. */
  snapshot(): Float32Array {
    const out = new Float32Array(this.agents.length * 4);
    this.agents.forEach((a, i) => {
      const p = a.position(), v = a.velocity();
      out[i * 4] = p.x; out[i * 4 + 1] = p.y; out[i * 4 + 2] = p.z;
      out[i * 4 + 3] = Math.hypot(v.x, v.z) > 0.05 ? Math.atan2(v.x, v.z) : NaN;
    });
    return out;
  }

  destroy() { this.crowd.destroy(); }
}

/** Dove deve stare una persona: il nucleo dice il posto, qui si sceglie il punto (celle della zona o intorno al villaggio). */
export interface MetaPersona { id: number; tipo: number; posto: number; lavora: boolean; celle: Int32Array | null;
  /** taglio con trasporto: dopo un po' di lavoro porta un carico di legna al villaggio e torna (il costo dei viaggi è già nel nucleo) */
  porta?: boolean;
  /** capanna della famiglia (metri di scena): ci si torna la sera e ci si dorme (thread casa, giorno e notte) */
  casa?: { x: number; z: number; /** scala di casa: x, y, z dal piede fin dentro la porta */ via?: number[] } | null;
  /** posto oltre il fiume: da dove si entra sul ponte (metri di scena); la strada fino lì non si mostra */
  ingresso?: { x: number; z: number } | null;
  /** ripara la capanna della famiglia: lavora lì intorno */
  ripara?: boolean;
  /** più luoghi nello stesso posto (campo 0, aia 1): se cambia, la persona si sposta */
  luogo?: number;
  /** giornata di mercato: prende la merce in `da` e la porta in `a` (metri di scena), più volte; tra un viaggio e l'altro sta al mercato */
  merce?: { da: { x: number; z: number }; a: { x: number; z: number } };
  /** figura e gesto per il disegno (render/abitanti.ts) */
  mestiere?: number; gesto?: number }

const STATO_FERMO = 0, STATO_CAMMINA = 1, STATO_LAVORA = 2, STATO_PORTA = 4;
/** spostamenti di lavoro nella zona prima di portare un carico */
const LAVORI_PER_CARICO = 3;
/** chi porta un fascio va più piano (m/s): velocità della clip "porta" del thread personaggi */
const VELOCITA_CARICO = 1.0;
/** Una giornata simbolica dura circa 3 minuti: a piedi si fanno sì e no 100 m, ma i campi stanno anche a 2 km.
 *  Oltre LONTANO_M il viaggio non si mostra tutto: si vede partire o arrivare chi è a VISIBILE_M dalla meta.
 *  È solo disegno: il cammino vero è già tolto dalle ore di lavoro nel nucleo (fattoreCammino). */
const LONTANO_M = 80, VISIBILE_M = 30;
/** passi di folla dopo i quali chi non è arrivato (terreno rotto, acqua) viene messo alla meta */
const VIAGGIO_MAX = 900;

/** hash intero deterministico (id, contatore) → 0..2^32-1, per scegliere i punti senza toccare il generatore del nucleo */

interface Persona { a: CrowdAgent; meta: MetaPersona; conta: number; attesa: number; arrivato: boolean; chiave: string;
  /** 0 lavora, 1 porta il carico al villaggio, 2 torna alla zona, 3 va a prendere la merce, 4 la porta */ carico: number; lavori: number; velocita: number;
  /** sera/notte: già partito per casa */ casaFatta?: boolean;
  /** è arrivato almeno una volta sul posto di lavoro (prima cammina o aspetta, non lavora) */ sulPosto: boolean;
  /** passi dall'ultima partenza */ viaggio: number;
  /** metri fatti sulla scala di casa (0 = a terra) e verso: chi è sulla scala non segue la folla */ su: number; sale: boolean }

/** Folla degli abitanti: ognuno va nel posto che gli dà il nucleo e lì si muove piano tra punti della zona.
 *  Le posizioni non entrano nel salvataggio: al caricamento ognuno riparte dal suo posto. */
export class Popolo {
  readonly crowd: Crowd;
  private persone = new Map<number, Persona>();
  stepMs = 0;
  /** sera e notte: chi ha una casa ci torna; di notte chi è arrivato è dentro (non si disegna) */
  private aCasa = false;
  private notte = false;

  /** momento della giornata dal nucleo (World.momentoDelGiorno): al cambio tra giorno e sera tutti ripartono */
  momento(m: "notte" | "alba" | "giorno" | "rientro" | "sera") {
    const casa = m === "rientro" || m === "sera" || m === "notte";
    const buio = m === "notte" && !this.notte;
    this.notte = m === "notte";
    if (casa === this.aCasa) {
      // è notte: chi era ancora lontano è rientrato
      if (buio) for (const p of this.persone.values()) if (p.meta.casa && !(p.casaFatta && p.arrivato)) {
        const s = this.snap(p.meta.casa.x, p.meta.casa.z, 15);
        if (s) { p.a.teleport(s); p.a.resetMoveTarget(); p.casaFatta = true; p.arrivato = true; p.attesa = 300; if (p.meta.casa.via) { p.su = lunga(p.meta.casa.via); p.sale = true; } }
      }
      return;
    }
    this.aCasa = casa;
    for (const p of this.persone.values()) {
      if (p.carico === 1 || p.carico === 4) p.a.updateParameters({ maxSpeed: p.velocita });
      p.carico = 0; p.attesa = mescola(p.meta.id, 3) % 120; // non partono tutti nello stesso istante
      p.arrivato = true; p.casaFatta = false; p.sulPosto = false;
    }
  }

  constructor(navMesh: NavMesh, private size: number, private cellM: number, private villaggio: { x: number; z: number }, readonly max = 800,
    /** posizioni da cui ripartire (navmesh ricostruita): nessuno si teletrasporta */
    private partenze: Map<number, { x: number; y: number; z: number }> | null = null) {
    this.crowd = new Crowd(navMesh, { maxAgents: max, maxAgentRadius: 0.5 });
  }

  get count() { return this.persone.size; }

  private snap(x: number, z: number, raggio = 8) {
    const q = this.crowd.navMeshQuery.findClosestPoint({ x, y: 50, z }, { halfExtents: { x: raggio, y: 120, z: raggio } });
    return q.success && q.polyRef ? q.point : null;
  }

  /** punto n-esimo per una persona: una cella della zona del posto, oppure vicino al villaggio */
  private punto(m: MetaPersona, n: number): { x: number; z: number } {
    const h = mescola(m.id, n), half = (this.size * this.cellM) / 2;
    if (this.aCasa && m.casa?.via) return { x: m.casa.via[0], z: m.casa.via[2] }; // al piede della scala
    if (this.aCasa && m.casa) {
      // davanti alla capanna, entro pochi metri
      const r = 2 + 3 * (((h >>> 8) & 0xff) / 255), ang = ((h & 0xff) / 256) * Math.PI * 2;
      return { x: m.casa.x + Math.cos(ang) * r, z: m.casa.z + Math.sin(ang) * r };
    }
    if (m.ripara && m.casa) {
      const ang = ((h & 0xff) / 256) * Math.PI * 2;
      return { x: m.casa.x + Math.cos(ang) * 4, z: m.casa.z + Math.sin(ang) * 4 };
    }
    if (m.posto > 0 && m.celle && m.celle.length) {
      const c = m.celle[h % m.celle.length];
      return { x: (c % this.size + 0.5) * this.cellM - half, z: half - (Math.floor(c / this.size) + 0.5) * this.cellM };
    }
    // villaggio: adulti fino a 60 m, anziani e bambini più vicini al centro
    const r = (m.tipo >= 2 ? 35 : 60) * Math.sqrt(((h >>> 8) & 0xffff) / 0xffff), ang = ((h & 0xff) / 256) * Math.PI * 2;
    return { x: this.villaggio.x + Math.cos(ang) * r, z: this.villaggio.z + Math.sin(ang) * r };
  }

  /** porta la legna alla catasta del villaggio (un punto a nord del centro, pochi metri di scarto) */
  private allaCatasta(p: Persona) {
    const h = mescola(p.meta.id, p.conta++), q = p.a.position(), dx = this.villaggio.x - q.x, dz = this.villaggio.z - 25 - q.z, d = Math.hypot(dx, dz);
    // catasta lontana: si vede partire col fascio verso il villaggio, poi torna
    const s = d > LONTANO_M ? this.snap(q.x + (dx / d) * VISIBILE_M, q.z + (dz / d) * VISIBILE_M, 15) : this.snap(this.villaggio.x + ((h & 0xff) / 25.5 - 5), this.villaggio.z - 25 + (((h >>> 8) & 0xff) / 25.5 - 5), 15);
    if (s) this.parti(p, s); else p.carico = 0;
  }

  /** mercato: 3 = va a mani vuote dove c'è la merce, 4 = la porta a destinazione; false = non ci si arriva */
  private versoMerce(p: Persona, carico: 3 | 4): boolean {
    const M = p.meta.merce!, t = carico === 3 ? M.da : M.a, h = mescola(p.meta.id, p.conta++), s = this.snap(t.x + ((h & 0xff) / 128 - 1) * 1.5, t.z + (((h >>> 8) & 0xff) / 128 - 1) * 1.5, 12);
    if (!s) return false;
    p.carico = carico; p.a.updateParameters({ maxSpeed: carico === 4 ? Math.min(p.velocita, VELOCITA_CARICO) : p.velocita }); this.parti(p, s); return true;
  }

  private parti(p: Persona, s: { x: number; y: number; z: number }) { p.a.requestMoveTarget(s); p.arrivato = false; p.viaggio = 0; }

  /** nuova meta; `vicino`: fra alcuni punti sceglie il più vicino (chi lavora si sposta poco alla volta nella zona) */
  private vai(p: Persona, vicino: boolean) {
    const q = p.a.position();
    let best: { x: number; y: number; z: number } | null = null, bd = Infinity;
    for (let k = 0; k < (vicino ? 16 : 6); k++) {
      const t = this.punto(p.meta, p.conta++);
      const s = this.snap(t.x, t.z) ?? this.snap(t.x, t.z, 30);
      if (!s) continue;
      const d = Math.hypot(s.x - q.x, s.z - q.z);
      if (d < bd) { best = s; bd = d; }
      if (!vicino) break;
    }
    if (!best) return;
    // di giorno, meta lontana: si salta la parte di strada che nessuna giornata lascerebbe finire
    const ponte = !this.aCasa && !p.sulPosto && p.meta.ingresso && bd > LONTANO_M ? this.snap(p.meta.ingresso.x, p.meta.ingresso.z, 12) : null;
    if (ponte) p.a.teleport(ponte); // va oltre il fiume: lo si vede attraversare il ponte
    else if (!this.aCasa && bd > LONTANO_M)
      p.a.teleport(this.snap(best.x + ((q.x - best.x) / bd) * VISIBILE_M, best.z + ((q.z - best.z) / bd) * VISIBILE_M, 15) ?? best);
    this.parti(p, best);
  }

  /** allinea la folla all'elenco del nucleo: aggiunge, toglie e rimanda chi ha cambiato posto */
  sincronizza(metas: MetaPersona[]) {
    const visti = new Set<number>();
    for (const m of metas) {
      visti.add(m.id);
      const chiave = `${m.posto}:${m.luogo ?? 0}:${m.ripara ? 1 : 0}`;
      let p = this.persone.get(m.id);
      if (!p) {
        if (this.persone.size >= this.max) continue;
        // nuove persone (inizio partita, caricamento, nascite): partono già dove devono stare
        const da = this.partenze?.get(m.id);
        let s = da ? this.snap(da.x, da.z, 20) : null;
        for (let k = 0; k < 6 && !s; k++) { const t = this.punto(m, 1000 + k); s = this.snap(t.x, t.z, 20); }
        s ??= this.snap(this.villaggio.x, this.villaggio.z, 60);
        if (!s) continue;
        const v = mescola(m.id, 77) % 30;
        const a = this.crowd.addAgent(s, { radius: m.tipo === 3 ? 0.25 : 0.32, height: m.tipo === 3 ? 1.1 : 1.65, maxAcceleration: 4,
          maxSpeed: (m.tipo >= 2 ? 0.9 : 1.25) + v / 100, collisionQueryRange: 2.5, pathOptimizationRange: 12, separationWeight: 1.5 });
        p = { a, meta: m, conta: 0, attesa: mescola(m.id, 5) % 200, arrivato: true, chiave, sulPosto: !da && !this.aCasa, viaggio: 0, su: 0, sale: false, carico: 0, lavori: mescola(m.id, 9) % LAVORI_PER_CARICO, velocita: (m.tipo >= 2 ? 0.9 : 1.25) + v / 100 };
        this.persone.set(m.id, p);
        if (da) { p.attesa = 0; this.vai(p, false); }
        continue;
      }
      const cambio = p.chiave !== chiave;
      p.meta = m;
      if (cambio && p.su > 0) { p.chiave = chiave; p.attesa = 0; p.arrivato = true; p.sulPosto = false; p.carico = 0; } // prima scende la scala, poi va
      else if (cambio) { p.chiave = chiave; p.attesa = 0; p.sulPosto = false; if (p.carico === 1 || p.carico === 4) p.a.updateParameters({ maxSpeed: p.velocita }); p.carico = 0; if (!(m.merce && !this.aCasa && this.versoMerce(p, 3))) this.vai(p, false); }
    }
    for (const [id, p] of this.persone) if (!visti.has(id)) { this.crowd.removeAgent(p.a); this.persone.delete(id); }
  }

  step(dt: number) {
    const t0 = performance.now();
    this.crowd.update(dt);
    for (const p of this.persone.values()) {
      const via = p.meta.casa?.via;
      if (p.su > 0 && (!this.aCasa || !via)) { p.sale = false; p.su = via ? Math.max(0, p.su - dt * PASSO_SCALA) : 0; continue; } // scende, e solo dopo riparte
      if (via && this.aCasa && p.casaFatta && p.arrivato && (p.su > 0 || vicinoA(p.a.position(), via))) { p.sale = true; p.su = Math.min(fermata(p.meta.id, via), p.su + dt * PASSO_SCALA); }
      if (!p.arrivato) {
        const q = p.a.position(), t = p.a.target();
        const bloccato = ++p.viaggio > VIAGGIO_MAX && !this.aCasa;
        if (bloccato) p.a.teleport(t);
        if (bloccato || Math.hypot(q.x - t.x, q.z - t.z) < 1.2) {
          p.arrivato = true; if (!this.aCasa && p.carico !== 1 && p.carico !== 3) p.sulPosto = true; p.attesa = p.meta.lavora && !this.aCasa ? 120 + (mescola(p.meta.id, p.conta) % 200) : 60 + (mescola(p.meta.id, p.conta) % 600);
          if (p.carico === 1) p.attesa = 30; // scarica alla catasta
          else if (p.carico >= 3) p.attesa = p.carico === 3 ? 25 : 40 + (mescola(p.meta.id, p.conta) % 60); // carica, o posa la merce sul banco
          else if (p.carico === 2) p.carico = 0;
        }
      } else if (--p.attesa <= 0) {
        if (p.carico === 1) { p.carico = 2; p.a.updateParameters({ maxSpeed: p.velocita }); this.vai(p, false); }
        else if (p.carico === 3 && p.meta.merce) { if (!this.versoMerce(p, 4)) p.carico = 0; }
        else if (p.carico >= 3) { p.carico = 0; p.a.updateParameters({ maxSpeed: p.velocita }); this.vai(p, true); } // consegnato: resta un po' al mercato
        else if (this.aCasa && p.meta.casa && p.casaFatta) p.attesa = 300; // già a casa: resta lì
        else if (this.aCasa && p.meta.casa) { p.casaFatta = true; this.vai(p, false); }
        else if (p.meta.porta && p.meta.lavora && ++p.lavori >= LAVORI_PER_CARICO) { p.lavori = 0; p.carico = 1; p.a.updateParameters({ maxSpeed: Math.min(p.velocita, VELOCITA_CARICO) }); this.allaCatasta(p); }
        else if (!this.aCasa && p.meta.merce && ++p.lavori >= 2 && this.versoMerce(p, 3)) p.lavori = 0;
        else this.vai(p, true);
      }
    }
    this.stepMs = this.stepMs * 0.9 + (performance.now() - t0) * 0.1;
  }

  /** stato per il disegno (thread personaggi): id, posizione, stato, tipo, direzione (NaN = fermo) */
  istantanea() {
    // di notte chi è arrivato alla sua capanna è dentro: non si disegna
    const dentro = (p: Persona) => this.notte && !!p.meta.casa && !!p.casaFatta && p.arrivato;
    let n = 0;
    for (const p of this.persone.values()) if (!dentro(p)) n++;
    const id = new Uint32Array(n), xz = new Float32Array(n * 2), y = new Float32Array(n), stato = new Uint8Array(n), tipo = new Uint8Array(n), dir = new Float32Array(n), mestiere = new Uint8Array(n), lavoro = new Uint8Array(n), /** 1 = sulla scala di casa: vale y, non il terreno */ su = new Uint8Array(n);
    let i = 0;
    for (const p of this.persone.values()) {
      if (dentro(p)) continue;
      const via = p.meta.casa?.via, s = p.su > 0 && via ? sullaScala(via, p.su, p.meta.id) : null;
      if (s) {
        const va = !p.sale || p.su < fermata(p.meta.id, via!) - 0.01;
        id[i] = p.meta.id; xz[i * 2] = s.x; xz[i * 2 + 1] = s.z; y[i] = s.y; su[i] = 1; tipo[i] = p.meta.tipo; mestiere[i] = p.meta.mestiere ?? 0; stato[i] = va ? STATO_CAMMINA : STATO_FERMO;
        dir[i] = va ? s.dir + (p.sale ? 0 : Math.PI) : NaN; i++; continue;
      }
      const q = p.a.position(), v = p.a.velocity(), vel = Math.hypot(v.x, v.z);
      id[i] = p.meta.id; xz[i * 2] = q.x; xz[i * 2 + 1] = q.z; y[i] = q.y; tipo[i] = p.meta.tipo; mestiere[i] = p.meta.mestiere ?? 0; lavoro[i] = p.meta.gesto ?? 0;
      stato[i] = vel > 0.15 ? (p.carico === 1 || p.carico === 4 ? STATO_PORTA : STATO_CAMMINA) : p.arrivato && p.sulPosto && p.meta.lavora && p.carico === 0 ? STATO_LAVORA : STATO_FERMO;
      dir[i] = vel > 0.05 ? Math.atan2(v.x, v.z) : NaN;
      i++;
    }
    return { n, id, xz, y, stato, tipo, dir, mestiere, lavoro, su };
  }

  /** posizioni attuali per ricreare la folla dopo una nuova navmesh */
  posizioni(): Map<number, { x: number; y: number; z: number }> {
    const m = new Map<number, { x: number; y: number; z: number }>();
    for (const [id, p] of this.persone) m.set(id, p.a.position());
    return m;
  }

  destroy() { this.crowd.destroy(); }
}
