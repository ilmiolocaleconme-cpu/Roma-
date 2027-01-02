import { describe, expect, it } from "vitest";
import dati from "../data/edifici/eta_regia.json";
import { impronta, mestiereFase, type EdificiDati, type Rotazione } from "../src/core/edifici";
import { filaDi, pianoRupe } from "../src/core/rupe";
import { scalaPer } from "../src/core/scale";

const D = dati as unknown as EdificiDati, K = D.cantiere.sostegni!, S = 40, SC = D.edifici.casa_scavata, AD = D.edifici.capanna_roccia;
/** il terreno sale verso il dietro del modello per la rotazione data */
const monte = (cm: number, rot: number, tufo = true) => { const d = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot]; return { size: S, height: Int32Array.from({ length: S * S }, (_, i) => 5000 + ((i % S) * d[0] + Math.floor(i / S) * d[1]) * cm), tufo: () => tufo }; };

describe("case nella roccia", () => {
  it("si taglia solo dove il tufo è ripido e la casa ha il monte dietro", () => {
    for (const rot of [0, 1, 2, 3] as Rotazione[]) {
      const im = impronta(SC, 20, 20, rot), p = pianoRupe(K, SC.rupe!, im, rot, monte(130, rot));
      if (typeof p === "string") throw new Error(p);
      expect(p.parete).toBeGreaterThanOrEqual(300); expect(p.resaPietraKg).toBeGreaterThan(0);
      for (const [i, q] of p.terreno) { expect(q).toBe(p.quota); expect(q).toBeLessThan(monte(130, rot).height[i]); }
      expect(typeof pianoRupe(K, SC.rupe!, im, ((rot + 2) & 3) as Rotazione, monte(130, rot))).toBe("string"); // al contrario no
    }
    const im = impronta(SC, 20, 20, 0);
    expect(pianoRupe(K, SC.rupe!, im, 0, monte(130, 0, false))).toContain("tufo");
    expect(pianoRupe(K, SC.rupe!, im, 0, monte(30, 0))).toContain("parete");
  });
  it("la capanna addossata si accontenta di una parete più bassa", () => {
    const c = monte(100, 0); expect(typeof pianoRupe(K, SC.rupe!, impronta(SC, 20, 20, 0), 0, c)).toBe("string");
    const p = pianoRupe(K, AD.rupe!, impronta(AD, 20, 20, 0), 0, c); expect(typeof p).toBe("object");
  });
  it("la fila zero è quella sotto la collina", () => { const im = impronta(SC, 20, 20, 0); expect(filaDi(im, 0, 20, im.y0 + im.h - 1)).toBe(0); expect(filaDi(im, 0, 20, im.y0)).toBe(im.h - 1); });
  it("la roccia la taglia il cavatore", () => { expect(mestiereFase(D, { nome: "taglio della parete", giornate: 1, materiali: {} })).toBe("cavatore"); });
  it("si entra a piedi: da fuori al cortile in piano, poi oltre la porta; niente gradoni", () => {
    for (const rot of [0, 1, 2, 3] as Rotazione[]) {
      const im = impronta(SC, 20, 20, rot), c = monte(130, rot), p = pianoRupe(K, SC.rupe!, im, rot, c); if (typeof p === "string") throw new Error(p);
      const t = new Map(p.terreno), s = scalaPer(K.scale!, { im, rot, quota: p.quota, sostegno: "roccia", casa: true, cortile: { dentro: 3.6, porta: 0.17 } }, { size: S, height: (i) => t.get(i) ?? c.height[i] })!;
      const dentro = ([x, y]: number[]) => Math.round(x) >= im.x0 && Math.round(x) < im.x0 + im.w && Math.round(y) >= im.y0 && Math.round(y) < im.y0 + im.h, fine = s.via[s.via.length - 1];
      expect(s.n).toBe(0); expect(dentro(s.via[0])).toBe(false); expect(Math.abs(s.via[0][2] - p.quota)).toBeLessThan(80);
      expect(s.via.slice(1).every((v) => dentro(v) && v[2] === p.quota)).toBe(true);
      expect(filaDi(im, rot, Math.round(fine[0]), Math.round(fine[1]))).toBe(1); // dietro la parete, nella stanza
    }
  });
});
