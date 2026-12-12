import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { buildNavMesh, CrowdTest, initNav } from "../src/sim/nav";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
export const REGION = { gx0: 685, gy0: 500, cells: 500, step: 2 };

describe("percorsi e folla (Recast)", () => {
  it("costruisce la navmesh e muove 500 persone in modo ripetibile", async () => {
    await initNav();
    const { navMesh, stats } = buildNavMesh(grid.size, grid.cellCm, grid.height, grid.water, REGION);
    console.log("navmesh", stats);
    expect(stats.ok).toBe(true);
    const run = () => {
      const c = new CrowdTest(navMesh!, 500, { x: 370, z: 0 }, 300, 753);
      const t0 = performance.now();
      for (let i = 0; i < 300; i++) c.step(0.1);
      const ms = (performance.now() - t0) / 300;
      const snap = c.snapshot();
      const n = c.agents.length;
      c.destroy();
      return { snap, ms, n };
    };
    const a = run(), b = run();
    console.log("agenti", a.n, "ms per passo", a.ms.toFixed(2));
    expect(a.n).toBeGreaterThan(450);
    expect(Buffer.from(a.snap.buffer).equals(Buffer.from(b.snap.buffer))).toBe(true);
  }, 60_000);
});
