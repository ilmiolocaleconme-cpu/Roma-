import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ETA_REGIA } from "../src/core/era";
import { faseLuna, fulminiDelGiorno, nuvoleDelGiorno, pioggiaDelGiorno, TEMPORALE_MM } from "../src/core/pioggia";
import { lampo, PAUSA_LAMPO, rumoreNuvole } from "../src/render/cielo";
import { GIU, OrbitCam, SU } from "../src/render/camera";

const P = ETA_REGIA.acqua.pioggia!, T = ETA_REGIA.tickPerGiorno, A = ETA_REGIA.giorniPerAnno, giorni = Array.from({ length: 3650 }, (_, d) => d);
describe("cielo e temporali", () => {
  it("temporali rari, fulmini solo lì, in ordine e mai fitti", () => {
    const t = giorni.filter((g) => pioggiaDelGiorno(P, 1, g, A) >= TEMPORALE_MM); expect(t.length / 10).toBeGreaterThan(8); expect(t.length / 10).toBeLessThan(30);
    for (const g of giorni) {
      const f = fulminiDelGiorno(P, 1, g, A, T); if (pioggiaDelGiorno(P, 1, g, A) < TEMPORALE_MM) { expect(f.length).toBe(0); continue; }
      expect(f.length).toBeGreaterThanOrEqual(3); f.forEach((x, k) => { expect(x.t).toBeLessThan(T); if (k) expect(x.t - f[k - 1].t).toBeGreaterThanOrEqual(16); }); expect(fulminiDelGiorno(P, 1, g, A, T)).toEqual(f);
    }
  });
  it("nuvole: coperto quando piove, quasi sereno lontano dalla pioggia", () => {
    for (const g of giorni) { const n = nuvoleDelGiorno(P, 1, g, A), mm = pioggiaDelGiorno(P, 1, g, A); expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); if (mm) expect(n).toBeGreaterThan(75); else expect(n).toBeLessThan(76); }
    expect(giorni.filter((g) => nuvoleDelGiorno(P, 1, g, A) < 30).length).toBeGreaterThan(1200);
  });
  it("la luna fa un giro in 29 giorni e mezzo", () => { for (const g of [0, 50, 400]) { expect(faseLuna(g)).toBeGreaterThanOrEqual(0); expect(faseLuna(g)).toBeLessThan(1); expect(Math.abs(faseLuna(g + 29.53) - faseLuna(g)) % 1).toBeLessThan(1e-6); } });
  it("un lampo ha al massimo due bagliori e fra due lampi c'è pausa: meno di tre al secondo", () => {
    for (const calmo of [false, true]) { let picchi = 0; for (let k = 1; k < 220; k++) { const a = lampo((k - 1) / 200, calmo), b = lampo(k / 200, calmo), c = lampo((k + 1) / 200, calmo); if (b > a + 0.02 && b >= c) picchi++; expect(b).toBeLessThanOrEqual(1); } expect(picchi + 1).toBeLessThanOrEqual(2); }
    expect(2 / PAUSA_LAMPO).toBeLessThan(3); expect(lampo(0.5, true)).toBeLessThan(0.3);
  });
  it("le nuvole si ripetono senza giunture", () => { const d = rumoreNuvole(), N = 256; let s = 0, c = 0; for (let y = 0; y < N; y++) { s += Math.abs(d[y * N * 4] - d[(y * N + N - 1) * 4]); c += Math.abs(d[(y * N + 100) * 4] - d[(y * N + 101) * 4]); } expect(s).toBeLessThan(c * 2); });
  it("si può alzare lo sguardo al cielo senza spostare la telecamera", () => {
    const cam = new THREE.PerspectiveCamera(50, 1, 1, 9000), o = new OrbitCam(cam, () => 0, 1000), v = new THREE.Vector3(); o.dist = 100; o.pitch = GIU; o.apply(); const p = cam.position.clone(); expect(cam.getWorldDirection(v).y).toBeLessThan(0);
    o.rotate(0, -5); expect(o.pitch).toBe(SU); o.apply(); expect(cam.position.distanceTo(p)).toBeLessThan(1e-6); cam.updateMatrixWorld(); expect(cam.getWorldDirection(v).y).toBeGreaterThan(0.7);
    expect(o.guardaCielo()).toBe(false); o.passo(9); expect(o.pitch).toBeGreaterThan(GIU); expect(o.guardaCielo()).toBe(true); o.passo(9); expect(o.pitch).toBeLessThan(-0.3);
  });
});
