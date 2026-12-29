// palatino_base_v4: stessa sorgente, espansione senza rumore. v2 e v3 restano com'erano.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { baseFingerprint, loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import type { AcqueData } from "../src/core/water";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const J = (n: string) => JSON.parse(leggi(n).toString());
const b = leggi("palatino_base.bin");
const base = parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const acque = J("palatino_acque.json") as AcqueData, ruscelli = J("palatino_ruscelli.json") as RuscelliDati;

const v3raw = expandBase(base, 200);                     // come palatino_base_v3: con rumore
const v4raw = expandBase(base, 200, { rumore: false });  // palatino_base_v4: senza rumore
const v3 = scavaRuscelli(v3raw, acque, ruscelli).grid;
const v4 = scavaRuscelli(v4raw, acque, ruscelli).grid;

describe("v4: quote geometriche senza rumore", () => {
  it("il rumore c'era in v3 (±12 cm sulle celle asciutte) e in v4 non c'è", () => {
    let diverse = 0, fuori = 0, bagnate = 0;
    for (let i = 0; i < v3raw.height.length; i++) {
      const d = v3raw.height[i] - v4raw.height[i];
      if (v4raw.water[i] > 0 || v3raw.water[i] > 0) { if (d !== 0) bagnate++; continue; }
      if (d !== 0) diverse++;
      if (Math.abs(d) > 12) fuori++;
    }
    expect(diverse).toBeGreaterThan(1000);   // v3 aveva rumore
    expect(fuori).toBe(0);                    // mai oltre ±12 cm
    expect(bagnate).toBe(0);                  // le celle bagnate sono identiche
  });

  it("su un piano vero del territorio (4 celle di base uguali) la quota v4 è costante", () => {
    let piani = 0, sbagliati = 0;
    const n = base.n, r = v4raw.size / n;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, c = [a, a + 1, a + n, a + n + 1].map((k) => base.height[k]);
      if (c.some((h) => h !== c[0]) || base.water[a] !== 0) continue;
      piani++;
      // la quota fine fra i centri di due celle di base dipende solo da quelle quattro
      for (let y = Math.ceil((j + 0.5) * r) + 1; y < Math.floor((j + 1.5) * r) - 1; y++) for (let x = Math.ceil((i + 0.5) * r) + 1; x < Math.floor((i + 1.5) * r) - 1; x++) {
        if (v4raw.height[y * v4raw.size + x] !== c[0]) sbagliati++;
      }
    }
    expect(piani).toBeGreaterThan(100);
    expect(sbagliati).toBe(0);
  });

  it("le impronte di v3 e v4 sono diverse: un salvataggio non si carica sull'altra base", () => {
    expect(baseFingerprint(v3)).not.toBe(baseFingerprint(v4));
  });
});

describe("v4: salvataggi", () => {
  it("una partita v4 con uno scavo si salva e si ricarica identica, con la sua base", () => {
    const w = new World(v4, ETA_REGIA, 5, acque);
    w.enqueue({ tick: 1, kind: "scava", x: 900, y: 700, raggio: 4, cm: 150 });
    for (let k = 0; k < 20; k++) w.step();
    const i = 700 * w.size + 900;
    expect(w.base.height[i] - w.height[i]).toBeGreaterThan(100);
    const json = JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v4")));
    expect(json.base.id).toBe("palatino_base_v4");
    const w2 = loadWorld(json, v4, ETA_REGIA, "palatino_base_v4", acque);
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.height[i]).toBe(w.height[i]);        // lo scavo è un valore assoluto: sopravvive
    expect(w2.base).toBe(v4);                      // la base non viene toccata
  });

  it("un salvataggio v4 non si carica con la base v3, né uno v3 con la base v4", () => {
    const w = new World(v4, ETA_REGIA, 5, acque);
    const j4 = JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v4")));
    expect(() => loadWorld(j4, v3, ETA_REGIA, "palatino_base_v3", acque)).toThrow(/terreno di base diverso/);
    const w3 = new World(v3, ETA_REGIA, 5, acque);
    const j3 = JSON.parse(JSON.stringify(saveWorld(w3, "palatino_base_v3")));
    expect(() => loadWorld(j3, v4, ETA_REGIA, "palatino_base_v4", acque)).toThrow(/terreno di base diverso/);
  });
});

describe("v2: partita con la base vecchia, sintetica (nessun salvataggio v2 reale nel repo)", () => {
  it("salva e ricarica con palatino_base_v2 (con rumore, senza scavo dei ruscelli) senza cambiare stato", () => {
    const rawV2 = leggi("palatino_base_v2.bin");
    const g2 = expandBase(parseBase(rawV2.buffer.slice(rawV2.byteOffset, rawV2.byteOffset + rawV2.byteLength)), 200);
    const w = new World(g2, ETA_REGIA, 5, acque);
    w.enqueue({ tick: 1, kind: "scava", x: 900, y: 700, raggio: 4, cm: 150 });
    for (let k = 0; k < 20; k++) w.step();
    const json = JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v2")));
    const w2 = loadWorld(json, g2, ETA_REGIA, "palatino_base_v2", acque);
    expect(w2.stateHash()).toBe(w.stateHash());
    // e non si carica con la base v3, che ha lo stesso rumore ma una sorgente diversa
    expect(() => loadWorld(json, v3, ETA_REGIA, "palatino_base_v3", acque)).toThrow(/terreno di base diverso/);
  });
});
