import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { Fauna, type DatiFauna } from "../src/core/fauna";
import { MotoFauna, SPECIE_LUPO } from "../src/sim/fauna_moto";
import { AZIONE } from "../src/sim/greggi_moto";
import datiJson from "../data/fauna/eta_regia.json";

const dati = datiJson as unknown as DatiFauna;
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const T = { n: grid.size, cellCm: grid.cellCm, veg: grid.veg };
const nessuno = { n: 0, x: new Float32Array(0), y: new Float32Array(0) };

describe("movimento fauna (solo disegno)", () => {
  it("senza persone brucano vicino al loro posto; chi si avvicina li fa scappare al trotto", () => {
    const F = Fauna.iniziale(dati, T, 1), c = F.campione(T.n / 2, T.n / 2, 300, 40, T);
    const M = new MotoFauna(T.n, 2, dati);
    M.imposta(c, null);
    for (let t = 0; t < 3000; t++) M.tick(nessuno);
    let s = M.stato();
    expect(s.n).toBe(c.n);
    for (let i = 0; i < s.n; i++) expect(Math.hypot(s.x[i] - c.x[i], s.y[i] - c.y[i])).toBeLessThan(9); // 15 m + un passo
    expect([...s.azione].some((a) => a === AZIONE.pascolo)).toBe(true);
    // una persona accanto al primo animale
    const p = { n: 1, x: new Float32Array([s.x[0] + 1]), y: new Float32Array([s.y[0]]) };
    M.tick(p); s = M.stato();
    expect(s.azione[0]).toBe(AZIONE.trotto);
    for (let t = 0; t < 600; t++) M.tick(p);
    s = M.stato();
    const k = (["capriolo", "cinghiale", "cervo", "lepre", "volpe"] as const)[s.specie[0]];
    expect(Math.hypot(s.x[0] - p.x[0], s.y[0] - p.y[0]) * 2).toBeGreaterThan(dati.specie[k].fugaM * 0.9);
  });

  it("i lupi compaiono col branco e spariscono quando se ne va; il campione nuovo tiene chi c'era", () => {
    const F = Fauna.iniziale(dati, T, 2), c = F.campione(T.n / 2, T.n / 2, 300, 20, T);
    const M = new MotoFauna(T.n, 2, dati);
    M.imposta(c, { x: 100, y: 100, n: 5 });
    for (let t = 0; t < 50; t++) M.tick(nessuno);
    let s = M.stato();
    expect([...s.specie].filter((v) => v === SPECIE_LUPO).length).toBe(5);
    const x0 = s.x[0];
    M.imposta(c, null); s = M.stato();
    expect([...s.specie].filter((v) => v === SPECIE_LUPO).length).toBe(0);
    expect(s.x[0]).toBe(x0);
  });
});
