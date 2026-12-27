import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import type { Edificio } from "../src/core/edifici";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli, type RuscelliDati } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import type { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), acque: AcqueData = JSON.parse(leggi("palatino_acque.json").toString()), RU: RuscelliDati = JSON.parse(leggi("palatino_ruscelli.json").toString());
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), acque, RU), S = R.grid.size, DAY = ETA_REGIA.tickPerGiorno, D = ETA_REGIA.acquaBere!;
const mondo = () => new World(R.grid, ETA_REGIA, 1, R.acque);
/** posa un edificio finito nel primo punto buono attorno a (x, y) */
function posa(w: World, tipo: string, x: number, y: number): Edificio {
  for (let r = 0; r < 120; r += 3) for (let k = 0; k < 16; k++) { const id = w.edifici!.posaFinita(w.mondoEdifici(), tipo, Math.round(x + r * Math.cos(k * 0.39)), Math.round(y + r * Math.sin(k * 0.39)), 0); if (id) return w.edifici!.lista[w.edifici!.lista.length - 1]; }
  throw new Error(`nessun posto per ${tipo}`);
}
const colle = (w: World) => [...w.economia!.case.values()][0];
const fino = (w: World, giorni: number) => { while (w.tick < giorni * DAY) w.step(); };

describe("cisterne", () => {
  it("vuota appena finita, si riempie con la pioggia e si svuota bevendo, mai oltre la capienza", () => {
    const w = mondo(), c = colle(w), k = posa(w, "cisterna", c.x, c.y); let bevuto = false, max = 0;
    for (let g = 1; g <= 120; g++) {
      const prima = k.acquaL ?? 0; fino(w, g); const mm = w.pioggiaOggi(), presi = w.economia!.acqua!.presi(`e${k.id}`);
      if (!mm) expect(k.acquaL!).toBeLessThanOrEqual(prima); if (presi) bevuto = true; max = Math.max(max, k.acquaL!);
      expect(k.acquaL!).toBeGreaterThanOrEqual(0); expect(k.acquaL!).toBeLessThanOrEqual(40000);
    }
    expect(bevuto).toBe(true); expect(max).toBeGreaterThan(D.cisterna.riservaL);
  });
  it("la riserva per il fuoco non si beve", () => {
    const w = mondo(), c = colle(w), k = posa(w, "cisterna", c.x, c.y); k.acquaL = D.cisterna.riservaL;
    expect(w.puntiAcqua().find((p) => p.chiave === `e${k.id}`)!.litriGiorno).toBe(0);
  });
  it("due cisterne vicine si dividono la stessa pioggia", () => {
    const w = mondo(), c = colle(w), a = posa(w, "cisterna", c.x, c.y), sola = w.raccoltaM2(a), z = posa(w, "cisterna", a.x + 5, a.y);
    expect(sola).toBeGreaterThan(300); if (Math.hypot(z.x - a.x, z.y - a.y) < 11) expect(w.raccoltaM2(a) + w.raccoltaM2(z)).toBeLessThan(sola * 2);
    expect(w.raccoltaM2(a)).toBeLessThanOrEqual(sola);
  });
});

describe("pozzi", () => {
  it("la falda cala d'estate e risale con le piogge", () => {
    const w = mondo(); fino(w, 120); const agosto = w.scartoFaldaCm(); fino(w, 250); expect(w.scartoFaldaCm()).toBeGreaterThan(agosto + 100); expect(agosto).toBeLessThan(-80);
  });
  it("scavato in basso dà acqua, meno d'estate; accanto alla palude l'acqua è cattiva", () => {
    const w = mondo(), v = colle(w), p = posa(w, "pozzo", v.x + 100, v.y - 150); fino(w, 1);
    const piena = w.cannaPozzo(p).acquaCm; expect(p.pozzo).toBeDefined(); expect(piena).toBe(D.pozzo.sottoFaldaCm);
    const litri = () => w.puntiAcqua().find((q) => q.chiave === `e${p.id}`)!.litriGiorno; const ora = litri();
    fino(w, 130); expect(w.cannaPozzo(p).acquaCm).toBeLessThan(piena); expect(litri()).toBeLessThan(ora);
    const F = acque.sorgenti[0], q = posa(w, "pozzo", F.x + 10, F.y - 46); fino(w, 131);
    if (Math.hypot(q.x - F.x, q.y - F.y) < 70) expect(w.cannaPozzo(q).cattiva).toBe(true);
  });
});

describe("vasca foderata d'argilla", () => {
  const scava = (w: World) => { const c = colle(w); for (let r = 20; r < 200; r += 5) for (let k = 0; k < 12; k++) { const x = Math.round(c.x + r * Math.cos(k / 2)), y = Math.round(c.y + r * Math.sin(k / 2)); let ok = true;
    for (let dy = -6; dy <= 6 && ok; dy++) for (let dx = -6; dx <= 6; dx++) { const i = (y + dy) * S + x + dx; if (w.soil[i] !== 0 || w.water[i] || w.edifici!.cella[i] || Math.abs(w.height[i] - w.height[y * S + x]) > 60 || w.edifici!.lista.some((e) => Math.abs(e.x - x) < 25 && Math.abs(e.y - y) < 25)) { ok = false; break; } }
    if (!ok) continue; for (let dy = -5; dy < 5; dy++) for (let dx = -5; dx < 5; dx++) w.height[(y + dy) * S + x + dx] -= 150; return [x, y] as const; } throw new Error("nessun posto"); };
  const mm = (w: World, x: number, y: number) => { let t = 0; for (let dy = -5; dy < 5; dy++) for (let dx = -5; dx < 5; dx++) t += w.water[(y + dy) * S + x + dx]; return t / 100; };
  it("tiene la pioggia più di uno scavo nudo", () => {
    const nuda = mondo(), [x, y] = scava(nuda), fatta = mondo(); scava(fatta);
    fatta.enqueue({ tick: 1, kind: "rivesti", x, y }); fino(nuda, 60); fino(fatta, 60);
    expect(fatta.soil[y * S + x]).toBe(1); expect(mm(fatta, x, y)).toBeGreaterThan(mm(nuda, x, y) + 50);
  });
  it("coi cantieri la fanno le persone, cella per cella; dove non c'è uno scavo si rifiuta", () => {
    const w = mondo(), [x, y] = scava(w); w.cantieriAttivi = true; w.enqueue({ tick: 1, kind: "rivesti", x, y }); w.step();
    const k = [...w.cantieri.values()][0]; expect(k.tipo).toBe("rivesti"); expect(w.soil[y * S + x]).toBe(0);
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "x"))), R.grid, ETA_REGIA, "x", R.acque);
    fino(w, 40); fino(v, 40); expect(w.cantieri.size).toBe(0); expect(w.soil[y * S + x]).toBe(1); expect(v.stateHash()).toBe(w.stateHash());
    w.enqueue({ tick: w.tick + 1, kind: "rivesti", x: colle(w).x + 8, y: colle(w).y }); w.step(); expect(w.registro.some((r) => /rivestimento rifiutato/.test(r.testo))).toBe(true);
  });
});

describe("salvataggio", () => {
  it("cisterna e pozzo riprendono identici; una partita della versione 25 li apre con acqua", () => {
    const w = mondo(), c = colle(w), k = posa(w, "cisterna", c.x, c.y), p = posa(w, "pozzo", c.x + 100, c.y - 150); fino(w, 25);
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "x"))), R.grid, ETA_REGIA, "x", R.acque); fino(w, 40); fino(v, 40); expect(v.stateHash()).toBe(w.stateHash());
    delete k.acquaL; delete p.pozzo; const s = JSON.parse(JSON.stringify(saveWorld(w, "x"))); s.versione = 25;
    const o = loadWorld(s, R.grid, ETA_REGIA, "x", R.acque).edifici!.lista; expect(o.find((e) => e.id === k.id)!.acquaL).toBe(20000); expect(o.find((e) => e.id === p.id)!.pozzo).toBeDefined();
  });
});
