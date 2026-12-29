// Solver e verifica devono dare lo stesso esito sulla stessa geometria. Un'anomalia reale (24 cm)
// nasceva da differenze di 1e-15 m: un tronco che termina sul bordo di uno sotto.
import { describe, expect, it } from "vitest";
import { posaTronco, verificaPosa } from "../src/core/posaTronco";
import { terraCon, sopraTronco, type TroncoPosato } from "../src/core/deposito";

const R = 0.14;
const sotto: TroncoPosato = { id: 1, slot: 0, p: [-2.5, 0.3, 0], q: [2.5, 0.3, 0], R, esito: {} as never };
const terra = terraCon(() => 0, [sotto]);

describe("posa e verifica coincidono", () => {
  // NB: questo caso di bordo non riproduce da solo l'anomalia (passa anche con il solver precedente);
  // la copertura del difetto è nel test sui siti casuali qui sotto, che invece fallisce sul solver precedente.
  it("un tronco che termina sul bordo di uno sotto: stesso esito anche con lunghezza perturbata di 1e-15 m", () => {
    for (const eps of [0, 1e-15, -1e-15, 4e-16]) {
      const A: [number, number] = [-2.5 + eps, -0.6], B: [number, number] = [2.5 + eps, -0.6];
      const e = posaTronco(terra, A, B, R, { cerca: false });
      const v = verificaPosa(terra, e.p, e.q, R, { cerca: false });
      expect(Math.abs(v.distanza - e.distanza)).toBeLessThan(1e-9);
      expect(v.penetrazione).toBeLessThan(1e-9);
    }
  });

  it("il bordo del tronco sotto è netto: fuori dal tronco il terreno è quello di base", () => {
    expect(sopraTronco(sotto, 2.6, 0)).toBe(-Infinity);
    expect(sopraTronco(sotto, 0, 0)).toBeCloseTo(0.3 + R, 9);
  });

  it("su siti casuali: distanza e penetrazione della verifica coincidono con il solver", () => {
    let seme = 5;
    const r = () => ((seme = (Math.imul(seme, 1103515245) + 12345) >>> 0) / 4294967296);
    let n = 0, peggiore = 0;
    for (let k = 0; k < 300; k++) {
      const cx = (r() - 0.5) * 4, cz = (r() - 0.5) * 4, ang = r() * Math.PI;
      const ter = (x: number, z: number) => 0.2 * Math.sin(x * 1.1) + 0.15 * Math.cos(z * 0.9);
      const A: [number, number] = [cx - 1.6 * Math.cos(ang), cz - 1.6 * Math.sin(ang)];
      const B: [number, number] = [cx + 1.6 * Math.cos(ang), cz + 1.6 * Math.sin(ang)];
      const e = posaTronco(ter, A, B, R, { cerca: false });
      const v = verificaPosa(ter, e.p, e.q, R, { cerca: false });
      n++;
      peggiore = Math.max(peggiore, Math.abs(v.distanza - e.distanza), v.penetrazione);
    }
    expect(n).toBe(300);
    expect(peggiore).toBeLessThan(1e-9);
  });
});

describe("terraCon", () => {
  it("un punto fuori da tutti i tronchi vede solo il terreno", () => {
    expect(terra(0, 5)).toBe(0);
  });
});
