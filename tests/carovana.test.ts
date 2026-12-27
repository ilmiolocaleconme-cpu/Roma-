// Carovana dei mercanti di Veio (src/core/carovana.ts): viaggio nel nucleo, scambio all'arrivo, merci contate una volta sola.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { Carovana } from "../src/core/carovana";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const BASE_ID = "palatino_base_v1", V = ETA_REGIA.filiera!.commercio.viaggio;
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const copia = (w: World) => loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
/** mondo portato alla partenza della prima carovana, con pochi attrezzi (così a Roma serve comprare) */
function partenza(seme = 1) {
  const w = new World(grid, ETA_REGIA, seme), previsto = w.prossimaCarovana();
  for (let t = 0; t < 4000 && !w.carovana; t++) w.step();
  expect(w.carovana).not.toBeNull(); expect(w.tick).toBe(previsto);
  const f = w.economia!.filiera!; f.parco.zappa.n = 5; f.merci.cesti = 900;
  return { w, f };
}
const vai = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };

describe("carovana di Veio", () => {
  it("dura 30 secondi a 1×, la posizione va da Veio a Roma e ritorno", () => {
    expect(V.andataTick / ETA_REGIA.tickPerSecondo).toBe(30);
    const { w } = partenza();
    expect(w.carovana!.quota()).toBe(1);
    // a metà viaggio ha già camminato fino quasi al Tevere: la sosta per la chiatta sta dentro i 30 secondi
    const fermi = 5 * ETA_REGIA.chiatte!.corsa.tick, meta = V.andataTick / 2 / (V.andataTick - fermi);
    vai(w, V.andataTick / 2); expect(w.carovana!.quota()).toBeCloseTo(1 - meta, 6);
    vai(w, V.andataTick / 2); expect(w.carovana!.fase).toBe("sosta"); expect(w.carovana!.quota()).toBe(0);
    vai(w, V.sostaTick + V.ritornoTick / 2); expect(w.carovana!.fase).toBe("ritorno"); expect(w.carovana!.quota()).toBeCloseTo((V.ritornoTick / 2 - fermi) / (V.ritornoTick - fermi), 6);
    vai(w, V.ritornoTick / 2); expect(w.carovana).toBeNull();
    expect(w.prossimaCarovana()!).toBeGreaterThan(w.tick);
  }, 60_000);
  it("lo scambio avviene all'arrivo, una volta sola, e nessuna merce nasce o sparisce", () => {
    const { w, f } = partenza(), porta = { ...w.carovana!.carico };
    vai(w, V.andataTick - 1);
    expect(f.ultimoScambio).toBeNull(); expect(f.parco.zappa.n).toBe(5); expect(w.carovana!.carico).toEqual(porta);
    const farro = w.economia!.granaio.farro, cesti = f.merci.cesti;
    vai(w, 1);
    const s = w.carovana!.scambio!;
    expect(s.comprato.zappa).toBe(porta.zappa); expect(f.parco.zappa.n).toBe(5 + porta.zappa);
    expect(f.merci.cesti).toBeCloseTo(cesti - (s.venduto.cesti ?? 0), 6);
    expect(Math.abs(farro - w.economia!.granaio.farro - (s.venduto.farro ?? 0))).toBeLessThanOrEqual(1); // il granaio conta in kg interi
    for (const k of new Set([...Object.keys(porta), ...Object.keys(s.venduto)]))
      expect(w.carovana!.carico[k] ?? 0, k).toBeCloseTo((porta[k] ?? 0) - (s.comprato[k] ?? 0) + (s.venduto[k] ?? 0), 6);
    vai(w, V.sostaTick + V.ritornoTick);
    expect(w.registro.filter((r) => r.testo.startsWith("mercanti da Veio:")).length).toBe(1);
  }, 60_000);
  it("salvata per strada, in sosta o al ritorno: riprende dallo stesso punto con le stesse merci", () => {
    const { w } = partenza(3);
    for (const n of [100, V.andataTick, V.sostaTick]) {
      vai(w, n); const c = copia(w);
      expect(c.stateHash()).toBe(w.stateHash()); expect(c.carovana!.salva()).toEqual(w.carovana!.salva());
      for (let i = 0; i < 400; i++) c.step();
      const d = copia(w); vai(d, 400); expect(d.stateHash()).toBe(c.stateHash());
    }
  }, 120_000);
  it("un salvataggio della versione 13 si carica, senza uno scambio doppio nello stesso mese", () => {
    const w = new World(grid, ETA_REGIA, 2); vai(w, 2000 + V.andataTick + V.sostaTick + V.ritornoTick);
    expect(w.carovana).toBeNull();
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))); s.versione = 13; s.improntaStato = w.stateHash(true, true, true, true, true, false); delete s.carovana;
    const c = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    expect(c.stateHash(true, true, true, true, true, false)).toBe(w.stateHash(true, true, true, true, true, false)); expect(c.carovana).toBeNull();
    expect(c.prossimaCarovana()).toBe(w.prossimaCarovana());
  }, 60_000);
  it("scambi fermati mentre è in strada: torna con quello che aveva", () => {
    const { w, f } = partenza(), porta = { ...w.carovana!.carico };
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "commercio", attivo: false } });
    vai(w, V.andataTick + 5);
    expect(w.carovana!.scambio).toBeNull(); expect(w.carovana!.carico).toEqual(porta); expect(f.parco.zappa.n).toBe(5);
    expect(w.prossimaCarovana()).toBeNull();
  }, 60_000);
  it("una carovana salvata male si rifiuta", () => {
    const { w } = partenza(), s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    for (const guasto of [{ fatto: 9999 }, { fase: "volo" }, { carico: { oro: 3 } }, { carico: { ferro: -1 } }])
      expect(() => loadWorld({ ...s, carovana: { ...s.carovana, ...guasto } }, grid, ETA_REGIA, BASE_ID)).toThrow();
  }, 60_000);
});

describe("carovana dei metalli dalla Tolfa", () => {
  const D = ETA_REGIA.filiera!.commercio.metalli!;
  /** mondo con un fabbro a Roma, portato alla partenza della prima carovana dei metalli */
  function conFabbro(seme = 1) {
    const w = new World(grid, ETA_REGIA, seme), e = w.economia!, f = e.filiera!;
    expect(w.prossimaMetalli()).toBeNull();
    e.posti.push({ ...e.creaPosto("bosco", 0, 0), id: 900, tipo: "bottega", mestiere: "fabbro" } as never);
    return { w, e, f };
  }
  it("senza un fabbro non parte; col fabbro parte nel giorno previsto e non incrocia i mercanti di Veio", () => {
    const solo = new World(grid, ETA_REGIA, 1); for (let t = 0; t < 12000; t++) { solo.step(); expect(solo.carovanaMetalli).toBeNull(); }
    const { w } = conFabbro(), previsto = w.prossimaMetalli()!; let visti = 0;
    for (let t = 0; t < 22000; t++) {
      const prima = w.carovanaMetalli; w.step();
      if (!prima && w.carovanaMetalli) { if (!visti) expect(w.tick).toBe(previsto); visti++; }
      if (w.carovanaMetalli) expect(w.carovana).toBeNull();
    }
    expect(visti).toBeGreaterThanOrEqual(2);
  }, 120_000);
  it("porta ferro e rame, si pagano con quello che avanza e i conti tornano", () => {
    const { w, f } = conFabbro();
    for (let t = 0; t < 12000 && !w.carovanaMetalli; t++) w.step();
    const c = w.carovanaMetalli!, porta = { ...c.carico }; expect(porta).toEqual(D.maxPerVisita);
    f.merci.ferro = 0; f.merci.rame = 0; f.merci.cesti = 2000;
    vai(w, D.viaggio.andataTick);
    const s = c.scambio!; expect(c.fase).toBe("sosta"); expect(s.comprato.ferro).toBeGreaterThan(0); expect(s.comprato.rame).toBeGreaterThan(0);
    expect(f.merci.ferro).toBeCloseTo(s.comprato.ferro, 6);
    for (const k of new Set([...Object.keys(porta), ...Object.keys(s.venduto)])) expect(c.carico[k] ?? 0, k).toBeCloseTo((porta[k] ?? 0) - (s.comprato[k] ?? 0) + (s.venduto[k] ?? 0), 6);
    vai(w, D.viaggio.sostaTick + D.viaggio.ritornoTick); expect(w.carovanaMetalli).toBeNull();
  }, 60_000);
  it("salvata per strada riprende dallo stesso punto; guasta si rifiuta", () => {
    const w = new World(grid, ETA_REGIA, 4); vai(w, 50); w.carovanaMetalli = new Carovana(D.viaggio, { ...D.maxPerVisita }); vai(w, 333);
    const c = copia(w); expect(c.stateHash()).toBe(w.stateHash()); expect(c.carovanaMetalli!.salva()).toEqual(w.carovanaMetalli!.salva());
    vai(c, 500); vai(w, 500); expect(c.stateHash()).toBe(w.stateHash());
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    expect(() => loadWorld({ ...s, carovanaMetalli: { ...s.carovanaMetalli, fatto: 99999 } }, grid, ETA_REGIA, BASE_ID)).toThrow();
  }, 60_000);
});
