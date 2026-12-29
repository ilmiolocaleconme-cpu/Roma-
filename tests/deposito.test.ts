import { describe, it, expect } from "vitest";
import { nuovoDeposito, sistema, preleva, verifica, aggiornaDopoTerreno, sistemaSiti, inventarioCoerente, type Slot } from "../src/core/deposito";

const piano = () => 0;
const pendio = (g: number) => (x: number, _z: number) => g * x + 0 * _z;
// slot: tronchi lunghi 5 m, paralleli all'asse x, a file da 0,34 m, due strati
function slotCatasta(strati = 2, file = 6): Slot[] {
  const out: Slot[] = [];
  for (let r = 0; r < strati; r++) for (let i = 0; i < file - r; i++) {
    const z = -1 + (i + r / 2) * 0.34;
    out.push({ A: [-2.5, z], B: [2.5, z] });
  }
  return out;
}
const R = 0.16;

describe("conservazione dell'inventario", () => {
  it("su piano: i tronchi posati più la riserva sono sempre il totale", () => {
    const d = sistema(nuovoDeposito(20), piano, slotCatasta(), R, { cerca: false });
    expect(inventarioCoerente(d)).toBe(true);
    expect(d.posati.length + d.riserva).toBe(20);
  });

  it("se il terreno non permette tutti i tronchi, la riserva li conserva: nessuno sparisce", () => {
    // pendenza trasversale forte: pochi appoggi validi
    const trasversale = (_x: number, z: number) => 0.9 * z;
    const d = sistema(nuovoDeposito(100), trasversale, slotCatasta(3, 13), R);
    expect(inventarioCoerente(d)).toBe(true);
    expect(d.riserva).toBe(100 - d.posati.length);
    expect(d.riserva).toBeGreaterThan(0);
  });

  it("prelievo: il totale resta invariato e il prelevato è contato", () => {
    let d = sistema(nuovoDeposito(12), piano, slotCatasta(), R, { cerca: false });
    const prima = d.posati.length;
    d = preleva(d, piano);
    expect(d.posati.length).toBe(prima - 1);
    expect(d.prelevati).toBe(1);
    expect(inventarioCoerente(d)).toBe(true);
  });
});

describe("rifiuto e riprova", () => {
  it("un tronco rifiutato non viene posato ma resta in riserva; riprova quando il terreno cambia", () => {
    // uno slot solo, su una pendenza trasversale: rifiutato
    const slot: Slot[] = [{ A: [-2.5, 0], B: [2.5, 0] }];
    const trasv = (_x: number, z: number) => 0.9 * z;
    let d = sistema(nuovoDeposito(1), trasv, slot, R);
    expect(d.posati.length).toBe(0);
    expect(d.riserva).toBe(1);
    d = sistema(d, piano, slot, R, { cerca: false });
    expect(d.posati.length).toBe(1);
    expect(d.riserva).toBe(0);
    expect(inventarioCoerente(d)).toBe(true);
  });

  it("sulle cataste su pendenze diverse: la quantità è sempre conservata", () => {
    for (const g of [0, 0.15, 0.3, 0.6, 1.2]) {
      const d = sistema(nuovoDeposito(74), pendio(g), slotCatasta(4, 13), R);
      expect(inventarioCoerente(d)).toBe(true);
    }
  });
});

describe("stabilità della catasta", () => {
  it("rimuovere il tronco più alto non fa cadere quelli che restano", () => {
    const d = sistema(nuovoDeposito(12), piano, slotCatasta(2, 6), R, { cerca: false });
    const d2 = preleva(d, piano, { cerca: false });
    expect(verifica(d2.posati, piano, { cerca: false })).toEqual([]);
    expect(d2.prelevati).toBe(1);
  });

  it("togliere un tronco dello strato basso sotto uno alto lo fa cadere: la verifica lo segnala", () => {
    const d = sistema(nuovoDeposito(12), piano, slotCatasta(2, 6), R, { cerca: false });
    const alti = d.posati.filter((t) => t.slot >= 6);
    expect(alti.length).toBeGreaterThan(0);
    const basso = d.posati.find((t) => t.slot === 2);
    expect(basso).toBeDefined();
    const rimasti = d.posati.filter((t) => t.id !== basso!.id);
    const caduti = verifica(rimasti, piano, { cerca: false });
    expect(caduti.length).toBeGreaterThan(0);
    // i caduti sono tronchi che poggiavano sul tolto, non quelli dello strato basso
    expect(caduti.every((id) => rimasti.find((t) => t.id === id)!.slot >= 6)).toBe(true);
  });
});

describe("riposizionamento dopo modifica del terreno", () => {
  it("un tronco che non regge più torna in riserva e viene riposato altrove se possibile", () => {
    const slot: Slot[] = [{ A: [-2.5, 0], B: [2.5, 0] }, { A: [-2.5, 0.5], B: [2.5, 0.5] }];
    let d = sistema(nuovoDeposito(1), piano, slot, R, { cerca: false });
    expect(d.posati.length).toBe(1);
    // il terreno si alza di 30 cm sotto il tronco: non regge più
    const alzato = (_x: number, z: number) => (Math.abs(z) < 0.2 ? 0.3 : 0);
    const r = aggiornaDopoTerreno(d, alzato, slot, R, { cerca: false });
    expect(r.tolti.length).toBe(1);
    expect(inventarioCoerente(r.deposito)).toBe(true);
    expect(r.deposito.riserva + r.deposito.posati.length).toBe(1);
  });
});

describe("più cataste", () => {
  it("il materiale avanza sul sito successivo quando il primo è pieno", () => {
    const d = sistemaSiti(nuovoDeposito(30), piano, [
      { slot: slotCatasta(1, 4), R },
      { slot: slotCatasta(1, 4).map((s) => ({ A: [s.A[0], s.A[1] + 10] as [number, number], B: [s.B[0], s.B[1] + 10] as [number, number] })), R },
    ], { cerca: false });
    expect(inventarioCoerente(d)).toBe(true);
    expect(d.posati.length).toBe(8);
    expect(d.riserva).toBe(22);
  });
});
