import { describe, it, expect } from "vitest";
import { decidiRicostruzioneNav } from "../src/sim/navDecisione";

describe("decidiRicostruzioneNav: quando rifare i percorsi degli abitanti", () => {
  it("terreno pulito: non si ricostruisce, anche se il passo è cambiato", () => {
    expect(decidiRicostruzioneNav({ sporca: false, pontiCambiati: false, passoAttuale: 3, passoUltimo: 2 })).toBe("no");
  });

  it("terreno sporco, stesso passo: non si ricostruisce (niente rifacimento ogni giornata)", () => {
    expect(decidiRicostruzioneNav({ sporca: true, pontiCambiati: false, passoAttuale: 2, passoUltimo: 2 })).toBe("no");
  });

  it("terreno sporco, passo nuovo: si ricostruisce", () => {
    expect(decidiRicostruzioneNav({ sporca: true, pontiCambiati: false, passoAttuale: 3, passoUltimo: 2 })).toBe("passo");
  });

  it("ponte cambiato: si ricostruisce subito, senza aspettare il passo", () => {
    expect(decidiRicostruzioneNav({ sporca: true, pontiCambiati: true, passoAttuale: 2, passoUltimo: 2 })).toBe("subito");
  });

  it("ponte cambiato con passo nuovo: resta 'subito' (la priorità è il ponte)", () => {
    expect(decidiRicostruzioneNav({ sporca: true, pontiCambiati: true, passoAttuale: 3, passoUltimo: 2 })).toBe("subito");
  });

  it("mai costruita: si costruisce al primo terreno sporco", () => {
    expect(decidiRicostruzioneNav({ sporca: true, pontiCambiati: false, passoAttuale: 1, passoUltimo: null })).toBe("passo");
  });

  it("ponte cambiato ma terreno dichiarato pulito: non si ricostruisce", () => {
    expect(decidiRicostruzioneNav({ sporca: false, pontiCambiati: true, passoAttuale: 2, passoUltimo: 2 })).toBe("no");
  });

  it("una giornata di calendario senza cambio di passo: 0 ricostruzioni su 257 tick", () => {
    let ricostruzioni = 0;
    let sporca = false;
    let passoUltimo: number | null = 4;
    for (let tick = 0; tick < 257; tick++) {
      if (tick % 50 === 0) sporca = true; // lavori sul terreno durante la giornata
      const d = decidiRicostruzioneNav({ sporca, pontiCambiati: false, passoAttuale: 4, passoUltimo });
      if (d !== "no") { ricostruzioni++; sporca = false; passoUltimo = 4; }
    }
    expect(ricostruzioni).toBe(0);
  });
});
