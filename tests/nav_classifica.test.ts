import { describe, it, expect } from "vitest";
import { classificaModifica } from "../src/core/navClassifica";

const N = 8, cella = 200, P = { cellaCm: cella, salitaMaxCm: 60, pendenzaMax: 0.84 };
const piano = () => new Int32Array(N * N).fill(1000);

describe("navigazione: classificazione delle modifiche", () => {
  it("nessun cambio: invariato", () => {
    const e = classificaModifica({ dimensione: N, prima: piano(), dopo: piano() }, P);
    expect(e.tipo).toBe("invariato");
    expect(e.urgente).toBe(false);
  });

  it("un fossato profondo o un muro (salto oltre la salita massima) è un ostacolo e urgente", () => {
    const dopo = piano(); dopo[3 * N + 3] = 1000 - 150; // scavo di 1,5 m in una cella
    const e = classificaModifica({ dimensione: N, prima: piano(), dopo }, P);
    expect(e.tipo).toBe("ostacolo");
    expect(e.urgente).toBe(true);
  });

  it("un riporto che rende percorribile un salto precedente è un'apertura, non urgente", () => {
    const prima = piano(); prima[3 * N + 3] = 1000 + 150; // un rialzo di 1,5 m bloccava
    const dopo = piano(); // il riporto è sparito (terreno piano)
    const e = classificaModifica({ dimensione: N, prima, dopo }, P);
    expect(e.tipo).toBe("apertura");
    expect(e.urgente).toBe(false);
  });

  it("un cambio di pendenza che supera la tangente massima è urgente", () => {
    // pendenza di 1 su 2 m (cioè 1,00 > 0,84) in una cella: il dislivello resta sotto i 60 cm
    const prima = piano();
    const dopo = piano(); dopo[3 * N + 3] = 1000 + 40; // 40 cm su 200 cm = 0,2 (non ripido)
    const ripida = piano(); ripida[3 * N + 3] = 1000 + 50; // dislivello 50 cm su 200 cm, ancora sotto
    const e1 = classificaModifica({ dimensione: N, prima, dopo: ripida }, { ...P, salitaMaxCm: 60, pendenzaMax: 0.2 });
    expect(e1.tipo).toBe("pendenza");
    expect(e1.urgente).toBe(true);
    const e2 = classificaModifica({ dimensione: N, prima, dopo }, { ...P, pendenzaMax: 0.84 });
    expect(e2.tipo).toBe("invariato");
  });
});
