// Chi lavora al ponte arriva davvero al suo posto: piazzale, punta del ponte, zattera d'opera. E guardarlo non cambia i conti.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { elencaAbitanti } from "../src/core/abitanti";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { World } from "../src/core/world";
import { assePonte, CantieriPonte, viaggiCantieri } from "../src/sim/cantiere_ponte";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);

describe("gente al cantiere del ponte", () => {
  it("in ogni fase tutti raggiungono il posto; sulla zattera in quattro, e solo quella sta oltre la punta del ponte", () => {
    const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; for (const f of w.economia!.famiglie) f.esperienza.carpentiere = 100; w.step(); w.economia!.granaio.legna += 90000;
    w.enqueue({ tick: w.tick + 1, kind: "ponte", a: [604, 712], b: [587, 702], tipo: "puntoni" }); w.step(); for (let k = 0; k < 300; k++) w.step();
    const P = w.ponti!, p = P.lista[0], A = assePonte(w, p), pid = P.posto.get(1), ids = elencaAbitanti(w.economia!).filter((a) => a.posto === pid).map((a) => a.id); expect(ids.length).toBeGreaterThan(8);
    const parti = P.parti(p), n = ids.length, casa = { t: -8, l: 0.5 }, loc = (x: number, z: number) => ({ t: (x - A.ax) * A.ux + (z - A.az) * A.uz, l: (z - A.az) * A.ux - (x - A.ax) * A.uz });
    const prima = JSON.stringify(P.lista);
    for (const tipo of ["tracciato", "zattera", "pali", "traverse", "travi", "puntoni", "piano", "rampe", "parapetti", "collaudo"]) {
      const C = new CantieriPonte(), f0 = parti.findIndex((q) => q.tipo === tipo && (!("k" in q) || q.k === 2)); expect(f0).toBeGreaterThanOrEqual(0);
      p.cantiere!.fase = f0; p.cantiere!.giornateFase = P.prev.get(1)!.fasi[f0].giornate * 0.5; p.pila!.legnoDuro = 5000;
      let s: Parameters<CantieriPonte["muovi"]>[1] = null as never, z: ReturnType<CantieriPonte["muovi"]> = []; const t0 = w.tick, visti = new Set<number>();
      for (let k = 0; k < 900; k++) {
        (w as unknown as { tick: number }).tick = t0 + k * 2; s = { n, id: Uint32Array.from(ids), xz: new Float32Array(n * 2), stato: new Uint8Array(n).fill(2), dir: new Float32Array(n), lavoro: new Uint8Array(n) };
        for (let i = 0; i < n; i++) { s.xz[i * 2] = A.ax + A.ux * casa.t - A.uz * casa.l; s.xz[i * 2 + 1] = A.az + A.uz * casa.t + A.ux * casa.l; } z = C.muovi(w, s);
        if (k > 600) s.stato.forEach((v, i) => { if (v === 2) visti.add(i); });
      }
      (w as unknown as { tick: number }).tick = t0;
      const dove = Array.from({ length: n }, (_, i) => loc(s.xz[i * 2], s.xz[i * 2 + 1])), fuori = Array.from(s.stato).filter((v) => v === 1 || v === 4).length;
      if (tipo !== "collaudo") expect(visti.size, tipo).toBeGreaterThanOrEqual(Math.floor(n * 0.5));
      const q = parti[f0]; if (tipo === "pali" || tipo === "traverse") {
        expect(z[0].aRiva, tipo).toBe(false); expect(z[0].batte).toBe(tipo === "pali"); const zl = loc(z[0].x, z[0].z), aBordo = dove.filter((d) => Math.abs(d.t - zl.t) < 2 && Math.abs(d.l - zl.l) < 3).length; expect(aBordo).toBe(4);
        const punta = "k" in q && q.k ? A.fila[q.k - 1] : 0; expect(dove.filter((d) => d.t > punta + 0.1)).toHaveLength(4);
      }
      if (tipo === "parapetti") { expect(z).toHaveLength(0); expect(Math.max(...dove.map((d) => d.t))).toBeLessThan(A.L); }
      expect(fuori).toBeLessThan(n); expect(s.xz.every(Number.isFinite)).toBe(true);
    }
    p.cantiere = JSON.parse(prima)[0].cantiere; p.pila = JSON.parse(prima)[0].pila; expect(JSON.stringify(P.lista)).toBe(prima);
    const h = w.stateHash(); viaggiCantieri(w, new Set()); expect(w.stateHash()).toBe(h);
  }, 60000);
});
