import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;

describe("animali da lavoro nel mondo", () => {
  it("si assegnano ai posti, si salvano (v9) e tornano al gregge quando il posto chiude", () => {
    const w = new World(grid, ETA_REGIA, 2), e = w.economia!;
    const campo = e.posti.find((p) => p.tipo === "campo")!;
    w.enqueue({ tick: 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", ettari: 2, lavoratori: 6 } });
    w.step(); w.step();
    const bosco = e.posti.find((p) => p.tipo === "bosco")!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: campo.id, specie: "bue", n: 4 } });
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: campo.id, specie: "asino", n: 2 } }); // rifiutato: ad arare servono buoi
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: bosco.id, specie: "asino", n: 99 } }); // limitato agli adulti
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: bosco.id, specie: "bue", n: 99 } }); // restano 6 - 4 = 2
    w.step(); w.step();
    const A = w.animali!;
    const asiniAdulti = w.greggi!.greggi.filter((g) => g.specie === "asino").reduce((s, g) => s + g.adulti, 0);
    expect(A.assegnati.get(campo.id)).toEqual({ bue: 4, asino: 0, cavallo: 0 });
    expect(A.assegnati.get(bosco.id)).toEqual({ bue: 2, asino: asiniAdulti, cavallo: 0 });
    expect(w.registro.some((r) => r.testo.includes("ad arare servono i buoi"))).toBe(true);
    for (let t = 0; t < DAY * 20; t++) w.step();
    const s = JSON.parse(JSON.stringify(saveWorld(w, BASE_ID)));
    expect(s.versione).toBe(26);
    expect(s.animali.posti.length).toBe(2);
    const w2 = loadWorld(s, grid, ETA_REGIA, BASE_ID);
    expect(w2.stateHash()).toBe(w.stateHash());
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: bosco.id } });
    w2.enqueue({ tick: w2.tick + 1, kind: "lavoro", op: { op: "chiudi", id: bosco.id } });
    for (let t = 0; t < DAY * 15; t++) { w.step(); w2.step(); }
    expect(w.animali!.assegnati.has(bosco.id)).toBe(false);
    expect(w2.stateHash()).toBe(w.stateHash());
  });

  it("a novembre i maiali in più si macellano: il pascolo li regge", () => {
    const w = new World(grid, ETA_REGIA, 4);
    const porci = w.greggi!.greggi.find((g) => g.specie === "maiale")!;
    porci.adulti = 400; // come dopo qualche anno senza macellare
    let piccoli = -1; // piccoli al momento della macellazione
    for (let t = 0; t < DAY * 225; t++) { // dal 20 aprile a dicembre
      w.step();
      if (piccoli < 0 && w.registro.some((q) => q.testo.startsWith("maiali:"))) piccoli = porci.giovani;
    }
    const r = w.registro.find((q) => q.testo.startsWith("maiali:"));
    expect(r).toBeDefined();
    const regge = Number(/ne regge (\d+)/.exec(r!.testo)![1]);
    // conta il carico sul pascolo (un piccolo vale mezzo adulto): nel frattempo qualche piccolo è cresciuto
    expect(porci.adulti + porci.giovani * 0.5).toBeLessThanOrEqual(regge + piccoli * 0.5 + 5);
    expect(w.prodottiGreggi.carne).toBeGreaterThan(0);
  }, 120_000);
});
