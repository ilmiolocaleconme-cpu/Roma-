import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { poligonoInCelle } from "../src/core/poligono";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { MotoGreggi } from "../src/sim/greggi_moto";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const centro = (z: [number, number][]) => [z.reduce((a, v) => a + v[0], 0) / z.length, z.reduce((a, v) => a + v[1], 0) / z.length];

describe("pascoli spostabili e animali al riparo di notte (richiesta utente 2026-12-22)", () => {
  it("il giocatore sposta il pascolo; senza ripari il gregge dorme al margine del pascolo, con uno stazzo ci va", () => {
    const w = new World(grid, ETA_REGIA, 3);
    const G = w.greggi!, g = G.greggi.find((q) => q.specie === "pecora")!;
    const p = w.economia!.posti.find((q) => q.tipo === "pascolo" && q.gregge === g.id)!;
    // recinto dentro il pascolo (non più al villaggio lontano)
    expect(poligonoInCelle(g.zona!, w.size).includes(g.recinto[1] * w.size + g.recinto[0])).toBe(true);
    // un pascolo nuovo spostato di 60 m: accettato se ha erba e non tocca altri posti
    // (il pascolo delle pecore arriva al bordo della mappa: i vertici si fermano all'ultima cella)
    const nuovo = g.zona!.map(([x, y]) => [Math.min(w.size - 1, x + 30), Math.min(w.size - 1, y)] as [number, number]);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "zona", id: p.id, zona: nuovo } }); w.step();
    const ok = w.registro.at(-1)!.testo;
    if (ok.startsWith("zona ridisegnata")) {
      expect(g.zona).toEqual(nuovo);
      expect(p.zona).toEqual(nuovo);
      expect(poligonoInCelle(nuovo, w.size).includes(g.recinto[1] * w.size + g.recinto[0])).toBe(true);
    } else expect(ok).toMatch(/rifiutat/);
    // uno stazzo finito vicino al pascolo diventa il riparo della notte
    const [cx, cy] = centro(g.zona!);
    const E = w.edifici!, M = (w as unknown as { mondoEdifici(): Parameters<typeof E.posaFinita>[0] }).mondoEdifici();
    let posato = null;
    for (let r = 20; r < 400 && !posato; r += 10) for (let a = 0; a < 16 && !posato; a++) posato = E.posaFinita(M, "stazzo", Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a)), 0);
    expect(posato).not.toBeNull();
    (w as unknown as { ripariGreggi(): void }).ripariGreggi();
    expect(g.recinto).toEqual([posato!.x, posato!.y]);
    // salvataggio: recinto e zona tornano uguali
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v1"))), grid, ETA_REGIA, "palatino_base_v1");
    expect(w2.stateHash()).toBe(w.stateHash());
  });

  it("di notte i capi stanno stretti nel recinto, all'alba tornano al pascolo", () => {
    const S = 400, celle = new Int32Array(400);
    for (let k = 0; k < 400; k++) celle[k] = (200 + Math.floor(k / 20)) * S + 300 + (k % 20); // pascolo 20×20 celle a x 300
    const m = new MotoGreggi(S, 2, { pecora: { velocitaMs: 0.4, raggioM: 25 } } as never);
    m.imposta([{ id: 1, specie: "pecora", capi: 40, celleZona: celle, recinto: [100, 100], alPascolo: true }]);
    for (let t = 0; t < 300; t++) m.tick(false);
    const lontano = () => { const s = m.stato(); let d = 0; for (let i = 0; i < s.n; i++) d = Math.max(d, Math.hypot(s.x[i] - 100, s.y[i] - 100)); return d; };
    expect(lontano()).toBeGreaterThan(150);
    for (let t = 0; t < 200; t++) m.tick(true);
    expect(lontano()).toBeLessThan(6); // ~2 m² a capo: 40 pecore in un cerchio di ~5 m
    for (let t = 0; t < 200; t++) m.tick(false);
    expect(lontano()).toBeGreaterThan(150);
  });
});
