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
  it("in ogni fase si arriva al posto coi carichi in mano; la zattera carica i pali, li batte uno alla volta e porta le pietre di là", () => {
    const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; for (const f of w.economia!.famiglie) f.esperienza.carpentiere = 100; w.step(); w.economia!.granaio.legna += 90000;
    w.enqueue({ tick: w.tick + 1, kind: "ponte", a: [604, 712], b: [587, 702], tipo: "puntoni" }); w.step(); for (let k = 0; k < 300; k++) w.step();
    const P = w.ponti!, p = P.lista[0], A = assePonte(w, p), pid = P.posto.get(1), ids = elencaAbitanti(w.economia!).filter((a) => a.posto === pid).map((a) => a.id); expect(ids.length).toBeGreaterThan(8);
    const parti = P.parti(p), n = ids.length, casa = { t: -8, l: 0.5 }, loc = (x: number, z: number) => ({ t: (x - A.ax) * A.ux + (z - A.az) * A.uz, l: (z - A.az) * A.ux - (x - A.ax) * A.uz });
    const prima = JSON.stringify(P.lista);
    /** gira `n` messaggi con tutti al lavoro; i conti restano fermi alla fase data, l'opera mostrata la raggiunge */
    const gira = (f0: number, quota: number, giri: number, ogni: (z: ReturnType<CantieriPonte["muovi"]>, d: { t: number; l: number }[], stato: Uint8Array, C: CantieriPonte) => void) => {
      const C = new CantieriPonte(), t0 = w.tick; p.cantiere!.fase = f0; p.cantiere!.giornateFase = 0; C.avanza.visto(w, p); p.cantiere!.giornateFase = P.prev.get(1)!.fasi[f0].giornate * quota; p.pila!.legnoDuro = 5000;
      for (let k = 0; k < giri; k++) {
        (w as unknown as { tick: number }).tick = t0 + k * 2; const s = { n, id: Uint32Array.from(ids), xz: new Float32Array(n * 2), stato: new Uint8Array(n).fill(2), dir: new Float32Array(n), lavoro: new Uint8Array(n) };
        for (let i = 0; i < n; i++) { s.xz[i * 2] = A.ax + A.ux * casa.t - A.uz * casa.l; s.xz[i * 2 + 1] = A.az + A.uz * casa.t + A.ux * casa.l; }
        const z = C.muovi(w, s); expect(s.xz.every(Number.isFinite)).toBe(true); ogni(z, Array.from({ length: n }, (_, i) => loc(s.xz[i * 2], s.xz[i * 2 + 1])), s.stato, C);
      }
      (w as unknown as { tick: number }).tick = t0; return C.avanza;
    };
    for (const tipo of ["tracciato", "zattera", "rive", "travi", "puntoni", "piano", "rampe", "parapetti", "collaudo"]) {
      const f0 = parti.findIndex((q) => q.tipo === tipo && (!("k" in q) || q.k === 2)), visti = new Set<number>(); expect(f0).toBeGreaterThanOrEqual(0); let giro = 0, portati = 0;
      gira(f0, 0.5, 1200, (_z, _d, stato, C) => { if (giro++ > 700) { stato.forEach((v, i) => { if (v === 2) visti.add(i); }); portati = Math.max(portati, C.mani.length); } });
      if (tipo !== "collaudo") expect(visti.size, tipo).toBeGreaterThanOrEqual(Math.floor(n * 0.4));
      if (["rive", "travi", "piano", "parapetti"].includes(tipo)) expect(portati, tipo).toBeGreaterThan(0);
    }
    // i pali: la zattera carica a riva, poi va davanti a ogni palo; niente palo scende se lei non è lì con la gente a bordo
    const fp = parti.findIndex((q) => q.tipo === "pali" && q.k === 2), N = p.progetto.file[2].pali, ordine: number[] = []; let caricati = 0, primoColpo = false, ultimo = -1;
    gira(fp, 0.97, 4000, (zz, dove) => {
      const z = zz[0], l = loc(z.x, z.z); if (!primoColpo) caricati = Math.max(caricati, z.tronchi); if (z.tronchi > 0 && !z.palo && z.aRiva) expect(Math.hypot(l.t - A.riva.t, l.l - A.riva.l)).toBeLessThan(0.5);
      if (!z.palo) return; const x = z.palo.i + z.palo.p; if (x > ultimo + 1e-9 && ultimo >= 0 && z.palo.p > 0) { expect(Math.abs(l.t - (A.fila[2] - 2.5))).toBeLessThan(0.45); expect(dove.filter((d) => Math.abs(d.t - l.t) < 2.3 && Math.abs(d.l - l.l) < 3.3).length).toBeGreaterThan(0); }
      ultimo = Math.max(ultimo, x); if (z.batte) { primoColpo = true; if (ordine[ordine.length - 1] !== z.palo.i) ordine.push(z.palo.i); expect(z.tronchi).toBe(N - 1 - z.palo.i); }
    });
    expect(caricati).toBe(N); expect(ordine).toEqual(Array.from({ length: N }, (_, i) => i));
    // la spalla di là: le pietre passano in zattera
    const fs = parti.findIndex((q) => q.tipo === "spalla"); let sassi = 0, diLa = false; const av = gira(fs, 0.9, 4000, (zz) => { sassi = Math.max(sassi, zz[0].sassi); if (loc(zz[0].x, zz[0].z).t > A.L - 3) diLa = true; });
    expect(sassi).toBe(8); expect(diLa).toBe(true); expect(av.visto(w, p)).toBeGreaterThan(fs + 0.85);
    p.cantiere = JSON.parse(prima)[0].cantiere; p.pila = JSON.parse(prima)[0].pila; expect(JSON.stringify(P.lista)).toBe(prima);
    const h = w.stateHash(); viaggiCantieri(w, new Set()); expect(w.stateHash()).toBe(h);
  }, 60000);
});
