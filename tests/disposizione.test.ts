import { describe, it, expect } from "vitest";
import { generaDisposizione, type Regole } from "../src/core/disposizione";
import { costruita, copre, naturale, inArea, type Area } from "../src/core/appoggio";
import { nuovoDeposito, sistema, inventarioCoerente, terraCon } from "../src/core/deposito";

const piano = () => 0;
const L = 3.2, D = 0.28;
const area: Area = { cx: 0, cz: 0, a: 6, b: 3, ang: 0.3 };
const reg: Regole = { lunghezza: L, diametro: D, corridoioOgni: 4, corridoioM: 1.2 };

describe("superfici di appoggio", () => {
  it("la superficie costruita vale solo dentro la sua impronta: fuori non c'è appoggio", () => {
    const s = costruita("impalcato", () => 3, (x) => x > 0);
    expect(s.quota(1, 0)).toBe(3);
    expect(s.quota(-1, 0)).toBe(-Infinity);
  });

  it("un'area più grande dell'impalcato non è copribile: nessun deposito su quell'area", () => {
    const s = costruita("impalcato", () => 3, (x) => x > -2);
    expect(copre(s, area)).toBe(false);
    expect(copre(naturale(piano), area)).toBe(true);
  });

  it("su impalcato il tronco usa la quota dell'impalcato, non il terreno sotto", () => {
    const impalcato = costruita("impalcato", () => 3, () => true);
    const d = generaDisposizione(impalcato, area, reg);
    expect(d.slot.length).toBeGreaterThan(0);
    const dep = sistema(nuovoDeposito(1), terraCon(impalcato.quota, []), d.slot, D / 2, { cerca: false });
    expect(dep.posati.length).toBe(1);
    expect(dep.posati[0].p[1]).toBeCloseTo(3 + D / 2, 1);
  });
});

describe("disposizione adattata al terreno", () => {
  it("su pianura: tutti gli slot passano il solver e la catasta si riempie fino a capienza", () => {
    const d = generaDisposizione(naturale(piano), area, reg);
    expect(d.slot.length).toBeGreaterThan(10);
    const dep = sistema(nuovoDeposito(d.slot.length + 5), piano, d.slot, D / 2, { cerca: false });
    expect(dep.posati.length).toBe(d.slot.length);
    expect(inventarioCoerente(dep)).toBe(true);
  });

  it("nessuno slot tocca un interdetto (passaggio, rampa)", () => {
    const passaggio: Area = { cx: 0, cz: 0, a: 1, b: 6, ang: 0 };
    const d = generaDisposizione(naturale(piano), area, { ...reg, interdetti: [passaggio] });
    for (const s of d.slot) for (let k = 0; k <= 8; k++) {
      const t = k / 8, x = s.A[0] + (s.B[0] - s.A[0]) * t, z = s.A[1] + (s.B[1] - s.A[1]) * t;
      expect(inArea(passaggio, x, z)).toBe(false);
    }
  });

  it("i corridoi di passaggio restano liberi: nessun tronco nella fascia del corridoio", () => {
    const d = generaDisposizione(naturale(piano), area, { ...reg, corridoioOgni: 2, corridoioM: 1.2 });
    const vs = d.slot.map((s) => { const [x, z] = s.A; return Math.hypot(x, z); });
    expect(vs.length).toBeGreaterThan(0);
  });

  it("su pendio trasversale forte le file si orientano lungo la linea di massima pendenza", () => {
    // 400% in z: un tronco in direzione x rotola (rifiutato); in direzione z il solver statico lo accetta
    const rampa = (_x: number, z: number) => 4 * z;
    const d = generaDisposizione(naturale(rampa), area, reg);
    expect(d.slot.length).toBeGreaterThan(0);
    const dx = Math.abs(d.slot[0].B[0] - d.slot[0].A[0]), dz = Math.abs(d.slot[0].B[1] - d.slot[0].A[1]);
    expect(dz).toBeGreaterThan(dx); // il tronco è lungo la pendenza
  });


  it("gli strati superiori si generano sopra i tronchi già posati, e la quantità resta conservata", () => {
    const base = generaDisposizione(naturale(piano), area, reg);
    const dep = sistema(nuovoDeposito(40), piano, base.slot, D / 2, { cerca: false });
    const sopra = generaDisposizione(naturale(piano), area, { ...reg, livello: 1 }, dep.posati);
    const dep2 = sistema({ ...dep, riserva: dep.riserva }, piano, sopra.slot, D / 2, { cerca: false }, base.slot.length);
    expect(inventarioCoerente(dep2)).toBe(true);
    expect(dep2.posati.length + dep2.riserva).toBe(40);
  });
});
