// Terraformazione sulla base v4: ogni tipo di modifica si salva, si ricarica identica, e non tocca il resto.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import { World, type Command } from "../src/core/world";
import type { AcqueData } from "../src/core/water";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const J = (n: string) => JSON.parse(leggi(n).toString());
const b = leggi("palatino_base.bin");
const base = parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const acque = J("palatino_acque.json") as AcqueData, ruscelli = J("palatino_ruscelli.json") as RuscelliDati;
const v4 = scavaRuscelli(expandBase(base, 200, { rumore: false }), acque, ruscelli).grid;

// casi: scavo, riporto, terrazza (riporto accanto a uno scavo), cava, trincea, argine, riporto sul bordo di uno scavo
const CASI: { nome: string; ordini: Command[] }[] = [
  { nome: "scavo", ordini: [{ tick: 1, kind: "scava", x: 900, y: 700, raggio: 4, cm: 150 }] },
  { nome: "riporto", ordini: [{ tick: 1, kind: "alza", x: 920, y: 700, raggio: 4, cm: 120 }] },
  { nome: "terrazza", ordini: [{ tick: 1, kind: "scava", x: 940, y: 690, raggio: 5, cm: 100 }, { tick: 2, kind: "alza", x: 940, y: 710, raggio: 5, cm: 100 }] },
  { nome: "cava", ordini: [{ tick: 1, kind: "scava", x: 960, y: 720, raggio: 12, cm: 300 }] },
  { nome: "trincea", ordini: [{ tick: 1, kind: "fossato", punti: [[930, 700], [960, 720]], larghezzaCm: 300, profonditaCm: 150 }] },
  { nome: "argine", ordini: [{ tick: 1, kind: "opera", punti: [[880, 740], [920, 760]], tipo: "argine", altezzaCm: 150 }] },
  { nome: "bordo", ordini: [{ tick: 1, kind: "scava", x: 900, y: 700, raggio: 3, cm: 150 }, { tick: 2, kind: "alza", x: 906, y: 700, raggio: 3, cm: 150 }] },
];

/** punti (coordinate di cella) e raggio di ogni comando: l'area che può cambiare */
function areaDi(o: Command): { punti: [number, number][]; r: number } {
  if (o.kind === "scava" || o.kind === "alza") return { punti: [[o.x, o.y]], r: o.raggio };
  if (o.kind === "fossato" || o.kind === "opera") {
    // la linea: punti ogni mezza cella lungo ogni segmento
    const punti: [number, number][] = [];
    for (let k = 0; k + 1 < o.punti.length; k++) {
      const [ax, ay] = o.punti[k], [bx, by] = o.punti[k + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
      for (let j = 0; j <= n; j++) punti.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
    }
    return { punti, r: o.kind === "fossato" ? o.larghezzaCm / 200 + 1 : 4 };
  }
  throw new Error(`comando non previsto: ${o.kind}`);
}

describe("terraformazione su v4: salvataggio e ricaricamento", () => {
  for (const c of CASI) it(`${c.nome}: salvata, ricaricata identica, e nessuna modifica fuori dall'area toccata`, () => {
    const w = new World(v4, ETA_REGIA, 5, acque);
    const prima = v4.height.slice();
    for (const o of c.ordini) w.enqueue(o);
    for (let k = 0; k < 30; k++) w.step();
    let cambiate = 0; for (let i = 0; i < prima.length; i++) if (w.height[i] !== prima[i]) cambiate++;
    expect(cambiate).toBeGreaterThan(0);                       // la modifica c'è
    // nessuna modifica fuori dall'area dei comandi, più un margine di 3 celle (6 m)
    const aree = c.ordini.map(areaDi), MARGINE = 3;
    let fuori = 0;
    for (let i = 0; i < prima.length; i++) {
      if (w.height[i] === prima[i]) continue;
      const x = i % v4.size, y = Math.floor(i / v4.size);
      const dentro = aree.some((a) => a.punti.some(([px, py]) => Math.hypot(x - px, y - py) <= a.r + MARGINE));
      if (!dentro) fuori++;
    }
    expect(fuori).toBe(0);
    expect(w.base).toBe(v4);                                    // la base non si tocca
    expect(Buffer.from(v4.height.buffer).equals(Buffer.from(prima.buffer))).toBe(true);

    const json = JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v4")));
    const w2 = loadWorld(json, v4, ETA_REGIA, "palatino_base_v4", acque);
    expect(w2.stateHash()).toBe(w.stateHash());
    let diverse = 0; for (let i = 0; i < w.height.length; i++) if (w2.height[i] !== w.height[i]) diverse++;
    expect(diverse).toBe(0);                                    // quote identiche dopo il ricaricamento
  }, 120_000);
});
