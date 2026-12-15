import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ettariCampo, preparaCelleCampo, STATO_CELLA as S, statiCelle } from "../src/core/campo_celle";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

/** rettangolo di celle fini (2 m) in una griglia size×size */
const rettangolo = (size: number, x0: number, y0: number, w: number, h: number) => {
  const c: number[] = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) c.push(y * size + x);
  return Int32Array.from(c);
};

describe("campo a celle da 10 m", () => {
  // 100 m × 40 m = 0,4 ha = 40 celle da 10 m, allineate alla griglia grossa
  const c = preparaCelleCampo(rettangolo(200, 50, 20, 50, 20), 200, 200, () => true);

  it("celle, ettari e strisce lungo il lato lungo, avanti e indietro", () => {
    expect([c.x0, c.y0, c.w, c.h, c.k]).toEqual([10, 4, 10, 4, 5]);
    expect(ettariCampo(c)).toBeCloseTo(0.4, 6);
    expect(c.ordine.length).toBe(40);
    expect([...c.ordine.slice(0, 3)]).toEqual([0, 1, 2]);
    expect([...c.ordine.slice(10, 13)]).toEqual([19, 18, 17]); // seconda striscia al contrario
  });

  it("gli ettari arati sono la somma delle celle arate, a strisce", () => {
    const { stati } = statiCelle(c, { aratoHa: 0.2, seminatoHa: 0, sarchiatoHa: 0, raccoltoHa: 0, covoniKg: 0, resaKgHa: 1000 });
    let arate = 0; for (let j = 0; j < stati.length; j++) if (stati[j] === S.arato) arate++;
    expect(arate * 0.01).toBeCloseTo(0.2, 6);
    expect(stati.slice(0, 20).every((s) => s === S.arato)).toBe(true); // le prime due strisce intere
    expect(stati.slice(20).every((s) => s === S.incolto)).toBe(true);
  });

  it("seminato e sarchiato sopra l'aratura; covoni e stoppie dopo la mietitura", () => {
    const a = statiCelle(c, { aratoHa: 0.4, seminatoHa: 0.3, sarchiatoHa: 0.1, raccoltoHa: 0, covoniKg: 0, resaKgHa: 1000 }).stati;
    const conta = (st: Uint8Array, v: number) => st.filter((s) => s === v).length;
    expect([conta(a, S.sarchiato), conta(a, S.seminato), conta(a, S.arato)]).toEqual([10, 20, 10]);
    // tutto mietuto (0,4 ha × 1000 kg), metà già trebbiata: 20 celle di stoppie e 20 con covoni
    const b = statiCelle(c, { aratoHa: 0.4, seminatoHa: 0.4, sarchiatoHa: 0.4, raccoltoHa: 0.4, covoniKg: 200, resaKgHa: 1000 });
    expect([conta(b.stati, S.stoppie), conta(b.stati, S.covoni)]).toEqual([20, 20]);
    expect(b.covoniKg.reduce((s, v) => s + v, 0)).toBeCloseTo(200, 3);
    const stoppie = statiCelle(c, { aratoHa: 0, seminatoHa: 0, sarchiatoHa: 0, raccoltoHa: 0, covoniKg: 0, resaKgHa: 1000, stoppie: true }).stati;
    expect(conta(stoppie, S.stoppie)).toBe(40);
  });

  it("la terra non coltivabile resta fuori e pesa meno", () => {
    const d = preparaCelleCampo(rettangolo(200, 50, 20, 50, 20), 200, 200, (i) => (i % 200) < 52); // solo 2 colonne fini su 50
    expect(d.ordine.length).toBe(4);
    expect(ettariCampo(d)).toBeCloseTo(0.016, 6);
  });
});

describe("campi a celle nel mondo", () => {
  const BASE_ID = "palatino_base_v1";
  const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
  const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);

  it("i campi di partenza: celle seminate = ettari seminati, il resto incolto dopo", () => {
    const w = new World(grid, ETA_REGIA, 1);
    const campi = w.economia!.posti.filter((p) => p.tipo === "campo" && p.zona);
    expect(campi.length).toBeGreaterThan(0);
    for (const p of campi) {
      const s = w.statoCampo(p)!;
      expect(ettariCampo(s)).toBeCloseTo(p.ettari, 4);
      let ha = 0, incolto = false;
      for (const j of s.ordine) {
        const st = s.stati[j];
        if (st === S.seminato || st === S.sarchiato) { expect(incolto).toBe(false); ha += s.peso[j]; } // a strisce: nessun buco
        else { expect(st).toBe(S.incolto); incolto = true; }
      }
      expect(Math.abs(ha - p.seminatoHa)).toBeLessThan(0.0101); // al massimo una cella da 10 m di differenza
    }
  });

  it("chi lavora va sulla striscia in corso: le celle subito dopo il punto raggiunto", () => {
    const w = new World(grid, ETA_REGIA, 1);
    const p = w.economia!.posti.find((q) => q.tipo === "campo" && q.zona && q.ettari > 2)!;
    p.seminatoHa = p.sarchiatoHa = p.erpicatoHa = p.arato2Ha = 0; p.pulitoHa = p.ettari;
    const giro = (ha: number) => {
      p.aratoHa = ha;
      const s = w.statoCampo(p)!, f = w.celleFronte(p, "aratura")!;
      expect(f.length).toBeGreaterThan(0);
      const grosse = new Set<number>();
      for (const i of f) grosse.add((Math.floor(Math.floor(i / w.size) / s.k) - s.y0) * s.w + (Math.floor((i % w.size) / s.k) - s.x0));
      for (const j of grosse) expect(s.stati[j]).toBe(S.pulito); // pulite e non ancora arate
      // e sono le prime da arare nell'ordine delle strisce
      const prima = [...s.ordine].find((j) => s.stati[j] === S.pulito)!;
      expect(grosse.has(prima)).toBe(true);
      return prima;
    };
    expect(giro(0.5)).not.toBe(giro(1.5)); // il fronte avanza con il lavoro
  });

  it("le stoppie si salvano e tornano uguali", () => {
    const w = new World(grid, ETA_REGIA, 1);
    const p = w.economia!.posti.find((q) => q.tipo === "campo" && q.zona)!;
    p.stoppie = true; p.pulitoHa = p.aratoHa = p.arato2Ha = p.erpicatoHa = p.seminatoHa = p.sarchiatoHa = 0;
    const h = w.stateHash();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(h);
    const q = w2.economia!.posti.find((r) => r.id === p.id)!;
    expect(q.stoppie).toBe(true);
    expect([...w2.statoCampo(q)!.stati].filter((s) => s === S.stoppie).length).toBe(w.statoCampo(p)!.ordine.length);
  });
});

describe("lavori separati prima della semina (passo 2)", () => {
  it("pulizia, aratura, aratura incrociata, erpicatura in ordine, poi la semina, con le stesse giornate di prima", async () => {
    const { Economia } = await import("../src/core/economy");
    const dati = JSON.parse(readFileSync(new URL("../data/economia/eta_regia.json", import.meta.url), "utf8"));
    dati.inizio.campiSeminati = undefined;
    const e = Economia.nuova(dati, 5);
    e.granaio.farro += 100_000;
    const p = e.creaPosto("campo", 4, 6, "farro");
    const viste: string[] = [];
    for (let k = 0; k < 40; k++) {
      e.step();
      const f = e.fasi.find((q) => q.posto === p.id)?.fase;
      if (f && viste[viste.length - 1] !== f) viste.push(f);
      expect(p.aratoHa).toBeLessThanOrEqual(p.pulitoHa + 1e-9);
      expect(p.arato2Ha).toBeLessThanOrEqual(p.aratoHa + 1e-9);
      expect(p.erpicatoHa).toBeLessThanOrEqual(p.arato2Ha + 1e-9);
      expect(p.seminatoHa).toBeLessThanOrEqual(p.erpicatoHa + 1e-9);
      if (p.seminatoHa >= 4 - 1e-9) break;
    }
    expect(viste.slice(0, 5)).toEqual(["pulizia", "aratura", "aratura2", "erpicatura", "semina"]);
    const q = dati.lavoro.colture.farro.quoteAratura;
    expect(q.pulizia + q.aratura + q.aratura2 + q.erpicatura).toBeCloseTo(1, 9); // totale di giornate invariato
    const fave = dati.lavoro.colture.fave.quoteAratura;
    expect(fave.aratura2).toBeUndefined(); // fave: niente seconda aratura
  });
});
