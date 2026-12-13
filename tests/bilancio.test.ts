import { describe, expect, it } from "vitest";
import datiEtaRegia from "../data/economia/eta_regia.json";
import type { EconomiaDati } from "../src/core/economy";
import { partita, rileva } from "../src/core/bilancio";

const DATI = datiEtaRegia as unknown as EconomiaDati;

describe("simulatore di bilanciamento", () => {
  it("è ripetibile: stessa strategia e stesso seme danno la stessa partita", () => {
    const a = partita(DATI, "prudente", 3, 20), b = partita(DATI, "prudente", 3, 20);
    expect(a.anni.map((y) => y.popolazione)).toEqual(b.anni.map((y) => y.popolazione));
  });
  it("i rilevatori vedono la fame e l'estinzione", () => {
    const d: EconomiaDati = JSON.parse(JSON.stringify(DATI));
    d.inizio.campiSeminati = undefined; // senza raccolto la comunità muore di fame
    const p = partita(d, "inerte", 1, 30);
    const tipi = rileva(p).map((s) => s.tipo);
    expect(tipi).toContain("carestia");
    expect(p.anni[29].popolazione).toBeLessThan(p.anni[0].popolazione / 2);
  });
  it("100 anni con 20 semi per una strategia stanno sotto i 10 secondi", () => {
    const t = performance.now();
    for (let s = 1; s <= 20; s++) partita(DATI, "prudente", s, 100);
    expect(performance.now() - t).toBeLessThan(10_000);
  }, 20_000);
});
