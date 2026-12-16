import { describe, expect, it } from "vitest";
import { Colture, type DatiColture } from "../src/core/colture";
import datiJson from "../data/colture/eta_regia.json";

const dati = datiJson as unknown as DatiColture;
const N = 1000;
const quadrato = (l: number): [number, number][] => [[0, 0], [l, 0], [l, l], [0, l]];
/** fa passare gli anni con il lavoro dato da f (quota del voluto); restituisce il frutto per anno */
function anni(C: Colture, n: number, f = 1): { frutto: number[]; perso: number } {
  const frutto: number[] = []; let perso = 0;
  for (let a = 0; a < n; a++) {
    let kg = 0;
    for (let m = 0; m < 12; m++) { const e = C.passoMese(m, a, (_c, v) => v * f); kg += e.fruttoKg.vite + e.fruttoKg.olivo; perso += e.persoKg; }
    frutto.push(kg);
  }
  return { frutto, perso };
}

describe("vigne e oliveti", () => {
  it("la vigna dà uva dal terzo anno, piena dal quinto; con tutto il lavoro non si perde niente", () => {
    const C = new Colture(dati), v = C.pianta("vite", quadrato(50), N); // 1 ha
    expect(v.ha).toBeCloseTo(1, 1);
    const { frutto, perso } = anni(C, 7);
    expect(frutto[0]).toBe(0); expect(frutto[1]).toBe(0);
    expect(frutto[3]).toBeGreaterThan(0);
    expect(frutto[6]).toBeGreaterThan(frutto[3]);
    expect(frutto[6]).toBeGreaterThan(2000); expect(frutto[6]).toBeLessThan(3000);
    expect(perso).toBe(0);
    expect(C.vinoDaUva(frutto[6])).toBeGreaterThan(1400);
  });

  it("l'oliveto aspetta anni, poi alterna anni carichi e scarichi", () => {
    const C = new Colture(dati); C.pianta("olivo", quadrato(50), N);
    const { frutto } = anni(C, 18);
    for (let a = 0; a < 6; a++) expect(frutto[a]).toBe(0);
    expect(frutto[16]).toBeGreaterThan(frutto[15] * 1.5); // 16 carico, 15 scarico
    expect(C.olioDaOlive(frutto[16])).toBeGreaterThan(200);
  });

  it("senza braccia per la raccolta il frutto si perde; senza cura rende meno e anni di abbandono la rovinano", () => {
    const piena = new Colture(dati), poca = new Colture(dati);
    piena.pianta("vite", quadrato(50), N); poca.pianta("vite", quadrato(50), N);
    const a = anni(piena, 6, 1), b = anni(poca, 6, 0.3);
    expect(b.perso).toBeGreaterThan(0);
    expect(b.frutto[5]).toBeLessThan(a.frutto[5] * 0.5);
    const piante0 = poca.colture[0].piante;
    anni(poca, 8, 0);
    expect(poca.colture[0].piante).toBeLessThan(piante0);
  });

  it("salvataggio: stessa impronta e stesso futuro", () => {
    const C = new Colture(dati); C.pianta("vite", quadrato(40), N); C.pianta("olivo", quadrato(30), N);
    anni(C, 4);
    const D = Colture.deserializza(JSON.parse(JSON.stringify(C.serializza())), dati);
    expect(D.impronta()).toBe(C.impronta());
    const x = anni(C, 3), y = anni(D, 3);
    expect(y.frutto).toEqual(x.frutto); expect(D.impronta()).toBe(C.impronta());
  });
});

describe("vigne e oliveti da disegnare", () => {
  it("olivi a 10 m tutti, viti in filari diradate, fase che segue l'età", () => {
    const C = new Colture(dati);
    const o = C.pianta("olivo", quadrato(50), N), v = C.pianta("vite", quadrato(50), N);
    const po = C.perDisegno(o, N, 200), pv = C.perDisegno(v, N, 200);
    expect(po.length).toBe(100);
    expect(pv.length).toBeGreaterThan(1200); expect(pv.length).toBeLessThan(1400);
    expect(C.fase(v)).toBe("piantina");
    anni(C, 4);
    expect(C.fase(v)).toBe("adulto"); expect(C.fase(o)).toBe("giovane");
    expect(C.perDisegno(v, N, 200)).toEqual(C.perDisegno(v, N, 200));
  });
});
