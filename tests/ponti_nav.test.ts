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
  const R: string[] = [];
  for (const clima of [1.4, 1.8, 2.4, 3.2]) {
    PROVA.clima = clima;
    const { navMesh } = buildNavMesh(S, grid.cellCm, grid.height, grid.water, NAV, 2, [PONTE]);
    const q = new NavMeshQuery(navMesh!);
    const meta: MetaPersona = { id: 1, tipo: 0, posto: 5, lavora: true, celle: Int32Array.from([704 * S + 578]), ingresso: { x: x(612), z: z(717) }, casa: null };
    const p = new Popolo(navMesh!, S, 2, { x: 370, z: 0 }, 10, new Map([[1, { x: x(612), y: 9, z: z(717) }]]));
    p.sincronizza([meta]); const P = (p as any).persone.get(1), f = (v: any) => `${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`;
    R.push(`clima ${clima} parte ${f(P.a.position())} meta ${f(P.a.target())}`);
    const pa = q.computePath(P.a.position(), P.a.target()); R.push("  via " + pa.success + " " + pa.path.map(f).join(" > "));
    const tr: string[] = []; for (let k = 0; k < 850; k++) { p.step(0.1); if (k % 140 === 9) { const a = P.a; tr.push(`${f(a.position())}/v${Math.hypot(a.velocity().x, a.velocity().z).toFixed(1)}/s${a.state?.()}/t${f(a.target())}`); } }
    R.push("  " + tr.join(" ; "));
    const v = (px: number, pz: number, ey: number) => q.findClosestPoint({ x: px, y: 9, z: pz }, { halfExtents: { x: 8, y: ey, z: 8 } });
    for (const [n, px, pz] of [["cima", 370, 0], ["valle", x(650), z(720)], ["foro", x(700), z(740)]] as const) { const c = v(px, pz, 60), o = v(x(578), z(704), 60).point, r = q.computePath(c.point, o); R.push(`  ${n} ${c.success} ${c.polyRef} ${f(c.point)} -> ovest ${r.path.length} ${r.path.length ? f(r.path[r.path.length - 1]) : ""} vuole ${f(o)}`); }
  }
  // quanto cambia il villaggio (nessun ponte coinvolto): strade fra punti della riva est
  for (const clima of [0.4, 0.6, 1, 1.8, 2.4, 3.2]) {
    PROVA.clima = clima; const b = buildNavMesh(S, grid.cellCm, grid.height, grid.water, NAV, 2, [PONTE]), q = new NavMeshQuery(b.navMesh!); let ok = 0, tot = 0, lung = 0;
    for (let i = 0; i < 60; i++) { const g = (px: number, pz: number) => q.findClosestPoint({ x: px, y: 20, z: pz }, { halfExtents: { x: 8, y: 60, z: 8 } }); const a = g(370, 0), c = g(370 + 300 * Math.cos(i * 0.7) * ((i % 5) + 1) / 5, 300 * Math.sin(i * 0.7) * ((i % 5) + 1) / 5); if (!a.polyRef || !c.polyRef) continue; tot++; const v = q.computePath(a.point, c.point).path, u = v[v.length - 1]; if (u && Math.hypot(u.x - c.point.x, u.z - c.point.z) < 1) { ok++; for (let k = 1; k < v.length; k++) lung += Math.hypot(v[k].x - v[k - 1].x, v[k].z - v[k - 1].z); } }
    R.push(`villaggio clima ${clima}: raggiunti ${ok}/${tot} media ${(lung / Math.max(1, ok)).toFixed(0)} m, costruzione ${b.stats.buildMs.toFixed(0)} ms`);
  }
  PROVA.clima = 2.4;
  console.log(R.map((r) => "DIAG " + r).join("\n"));
}, 120_000); });
describe("BB-06: attraversare il ponte", () => {
  it("col ponte si passa, camminando all'altezza del piano; senza no", async () => {
    await initNav();
    const con = cammina([PONTE]), fine = con[con.length - 1];
    expect(Math.hypot(fine.x - x(578), fine.z - z(704))).toBeLessThan(12);
    const mx = (PONTE.ax + PONTE.bx) / 2, mz = (PONTE.az + PONTE.bz) / 2;
    const mezzo = con.reduce((a, b) => (Math.hypot(b.x - mx, b.z - mz) < Math.hypot(a.x - mx, a.z - mz) ? b : a));
    expect(Math.hypot(mezzo.x - mx, mezzo.z - mz)).toBeLessThan(5);
    expect(Math.abs(mezzo.y - PONTE.y)).toBeLessThan(0.6);
    for (let i = 1; i < con.length; i++) expect(Math.hypot(con[i].x - con[i - 1].x, con[i].z - con[i - 1].z)).toBeLessThan(1); // nessun teletrasporto
    expect(cammina([PONTE])).toEqual(con); // ripetibile
    const senza = cammina([]), f2 = senza[senza.length - 1];
    expect(Math.hypot(f2.x - x(578), f2.z - z(704))).toBeGreaterThan(20);
  }, 60_000);
  it("dal villaggio si arriva sulla riva ovest solo col ponte", async () => {
    await initNav();
    const resta = (ponti: PonteNav[]) => {
      const { navMesh } = buildNavMesh(S, grid.cellCm, grid.height, grid.water, NAV, 2, ponti), q = new NavMeshQuery(navMesh!);
      const vicino = (px: number, pz: number) => q.findClosestPoint({ x: px, y: 9, z: pz }, { halfExtents: { x: 8, y: 60, z: 8 } }).point;
      const b = vicino(x(578), z(704)), via = q.computePath(vicino(370, 0), b).path, u = via[via.length - 1];
      return Math.hypot(u.x - b.x, u.z - b.z);
    };
    expect(resta([PONTE])).toBeLessThan(1);
    expect(resta([])).toBeGreaterThan(20);
  }, 60_000);
  it("chi è sul ponte resta fra i parapetti", () => {
    const L = Math.hypot(PONTE.bx - PONTE.ax, PONTE.bz - PONTE.az), ux = (PONTE.bx - PONTE.ax) / L, uz = (PONTE.bz - PONTE.az) / L;
    const p = Float32Array.from([PONTE.ax + ux * 10 - uz * 3.5, PONTE.az + uz * 10 + ux * 3.5, 0, 0]);
    sulPiano(p, [PONTE]);
    expect(Math.abs((p[1] - PONTE.az) * ux - (p[0] - PONTE.ax) * uz)).toBeCloseTo(1.4, 3);
    expect([p[2], p[3]]).toEqual([0, 0]);
  });
});
