// Prova di percorsi e folle con Recast/Detour (recast-navigation-js, WebAssembly).
// Vive accanto al nucleo, non dentro: il nucleo resta TypeScript puro e intero.
// Coordinate di scena: x verso est, y in alto, z verso sud, origine al centro dell'area.
import { Crowd, CrowdAgent, init, NavMesh } from "recast-navigation";
import { generateTiledNavMesh } from "recast-navigation/generators";
import { Rng } from "../core/rng";

export interface NavRegion { gx0: number; gy0: number; cells: number; step: number }

export interface NavStats { buildMs: number; tris: number; tiles: number; ok: boolean; error?: string }

let ready: Promise<void> | null = null;
export const initNav = () => (ready ??= init());

/** Costruisce la navmesh da una zona della griglia; l'acqua profonda più di 30 cm non è calpestabile. */
export function buildNavMesh(
  size: number, cellCm: number, height: Int32Array, water: Uint16Array, r: NavRegion,
): { navMesh?: NavMesh; stats: NavStats } {
  const t0 = performance.now();
  const cellM = cellCm / 100, half = (size * cellM) / 2;
  const n = Math.floor(r.cells / r.step) + 1;
  const pos = new Float32Array(n * n * 3);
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
  const cs = 1.0, ch = 0.2;
  const res = generateTiledNavMesh(pos, idx, {
    cs, ch, tileSize: 64,
    walkableSlopeAngle: 40,
    walkableHeight: Math.ceil(1.8 / ch),
    walkableClimb: Math.floor(0.6 / ch),
    walkableRadius: Math.ceil(0.4 / cs),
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
