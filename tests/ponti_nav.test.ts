// BB-06: a ponte finito la gente attraversa il Tevere camminando sul piano; senza ponte no.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { NavMeshQuery } from "recast-navigation";
import { PROVA, buildNavMesh, initNav, Popolo, sulPiano, type MetaPersona, type PonteNav } from "../src/sim/nav";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const S = grid.size, x = (c: number) => (c + 0.5) * 2 - S, z = (c: number) => S - (c + 0.5) * 2;
const PONTE: PonteNav = { ax: x(604), az: z(712), bx: x(587), bz: z(702), y: 8.5, largM: 4, rampeM: [0, 6] };
const NAV = { gx0: 0, gy0: 0, cells: 1499, step: 4 };

/** una persona che parte dalla riva est e lavora sulla ovest */
function cammina(ponti: PonteNav[]) {
  const { navMesh, stats } = buildNavMesh(S, grid.cellCm, grid.height, grid.water, NAV, 2, ponti);
  expect(stats.ok).toBe(true);
  const meta: MetaPersona = { id: 1, tipo: 0, posto: 5, lavora: true, celle: Int32Array.from([704 * S + 578]), ingresso: { x: x(612), z: z(717) }, casa: null };
  const partenza = new Map([[1, { x: x(612), y: 9, z: z(717) }]]);
  const p = new Popolo(navMesh!, S, 2, { x: 370, z: 0 }, 10, partenza);
  p.sincronizza([meta]);
  const via: { x: number; z: number; y: number }[] = [];
  for (let k = 0; k < 850; k++) { p.step(0.1); const s = p.istantanea(); via.push({ x: s.xz[0], z: s.xz[1], y: s.y[0] }); } // meno di VIAGGIO_MAX: nessun salto alla meta
  p.destroy();
  return via;
}
describe("diagnosi", () => { it("varianti", async () => {
  await initNav();
  const L = Math.hypot(PONTE.bx - PONTE.ax, PONTE.bz - PONTE.az), ux = (PONTE.bx - PONTE.ax) / L, uz = (PONTE.bz - PONTE.az) / L;
  const righe: string[] = [];
  for (const v of [{ largo: 8, oltre: 16, su: 0.05, clima: 0.6 }, { largo: 8, oltre: 8, su: 0.05, clima: 0.6 }, { largo: 12, oltre: 16, su: 0.05, clima: 0.6 }, { largo: 8, oltre: 16, su: 0.3, clima: 0.6 }, { largo: 12, oltre: 16, su: 0.3, clima: 1.0 }, { largo: 12, oltre: 10, su: 0.05, clima: 1.0 }, { largo: 8, oltre: 16, su: 0.05, clima: 1.0 }]) {
    Object.assign(PROVA, v);
    const { navMesh } = buildNavMesh(S, grid.cellCm, grid.height, grid.water, NAV, 2, [PONTE]), q = new NavMeshQuery(navMesh!);
    const pt = (t: number) => { const r = q.findClosestPoint({ x: PONTE.ax + ux * t, y: 9, z: PONTE.az + uz * t }, { halfExtents: { x: 1, y: 6, z: 1 } }); return r.success && r.polyRef ? r.point.y.toFixed(1) : "--"; };
    const st: string[] = []; for (let t = -24; t <= L + 24; t += 4) st.push(pt(t));
    const da = (x0: number, z0: number) => q.findClosestPoint({ x: x0, y: 9, z: z0 }, { halfExtents: { x: 8, y: 40, z: 8 } }).point;
    const cam = (a: any, b: any) => { const r = q.computePath(a, b); const u = r.path[r.path.length - 1]; return `${r.success} ${r.path.length} fine a ${u ? Math.hypot(u.x - b.x, u.z - b.z).toFixed(1) : "?"}`; };
    const e = da(x(612), z(717)), o = da(x(578), z(704)), m = da((PONTE.ax + PONTE.bx) / 2, (PONTE.az + PONTE.bz) / 2), v0 = da(370, 0);
    righe.push(JSON.stringify(v) + " quote " + st.join(" ") + " | est-mezzo " + cam(e, m) + " | mezzo-ovest " + cam(m, o) + " | est-ovest " + cam(e, o) + " | villaggio-est " + cam(v0, e) + " | villaggio-ovest " + cam(v0, o));
  }
  console.log("DIAG\n" + righe.map((r) => "DIAG " + r).join("\n"));
  Object.assign(PROVA, { largo: 8, oltre: 16, su: 0.05, clima: 0.6 });
}, 120_000); });
describe("BB-06: attraversare il ponte", () => {
  it("col ponte si passa, camminando all'altezza del piano; senza no", async () => {
    await initNav();
    const con = cammina([PONTE]), fine = con[con.length - 1];
    console.log("cammino", con.filter((_, i) => i % 85 === 0).map((p) => `${p.x.toFixed(0)},${p.z.toFixed(0)},${p.y.toFixed(1)}`).join(" "), "rive", PONTE.ax, PONTE.az, PONTE.bx, PONTE.bz, "meta", x(578), z(704));
    expect(Math.hypot(fine.x - x(578), fine.z - z(704))).toBeLessThan(12);
    const mx = (PONTE.ax + PONTE.bx) / 2, mz = (PONTE.az + PONTE.bz) / 2;
    const mezzo = con.reduce((a, b) => (Math.hypot(b.x - mx, b.z - mz) < Math.hypot(a.x - mx, a.z - mz) ? b : a));
    expect(Math.hypot(mezzo.x - mx, mezzo.z - mz)).toBeLessThan(5);
    expect(Math.abs(mezzo.y - PONTE.y)).toBeLessThan(0.6);
    for (let i = 1; i < con.length; i++) expect(Math.hypot(con[i].x - con[i - 1].x, con[i].z - con[i - 1].z)).toBeLessThan(1); // nessun teletrasporto
    const senza = cammina([]), f2 = senza[senza.length - 1];
    expect(Math.hypot(f2.x - x(578), f2.z - z(704))).toBeGreaterThan(20);
  }, 60_000);
  it("chi è sul ponte resta fra i parapetti", () => {
    const L = Math.hypot(PONTE.bx - PONTE.ax, PONTE.bz - PONTE.az), ux = (PONTE.bx - PONTE.ax) / L, uz = (PONTE.bz - PONTE.az) / L;
    const p = Float32Array.from([PONTE.ax + ux * 10 - uz * 3.5, PONTE.az + uz * 10 + ux * 3.5, 0, 0]);
    sulPiano(p, [PONTE]);
    expect(Math.abs((p[1] - PONTE.az) * ux - (p[0] - PONTE.ax) * uz)).toBeCloseTo(1.4, 3);
    expect([p[2], p[3]]).toEqual([0, 0]);
  });
});
