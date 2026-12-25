import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { strada, sullaVia, Trasporti } from "../src/core/trasporti";
import { World } from "../src/core/world";
import { meteAbitanti } from "../src/sim/mete";
import { officine, PASSI, trasporti } from "../src/sim/officine";

const DAY = ETA_REGIA.tickPerGiorno, PASSO = DAY * 7, BASE_ID = "palatino_base_v1", M = ETA_REGIA.mestieri!;
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);

/** mette un edificio finito nel primo posto buono vicino al villaggio */
function posa(w: World, tipo: string) {
  const E = w.edifici!, vx = w.size / 2 + 185, vy = w.size / 2;
  for (let r = 24; r < 420; r += 6) for (let k = 0; k < 24; k++) {
    const x = Math.round(vx + r * Math.cos(k / 24 * 6.283)), y = Math.round(vy + r * Math.sin(k / 24 * 6.283));
    if (E.prova(w.mondoEdifici(), tipo, x, y, 0).ok) return E.posaFinita(w.mondoEdifici(), tipo, x, y, 0)!;
  }
  throw new Error(`nessun posto per ${tipo}`);
}
const avanti = (w: World, tick: number) => { for (let i = 0; i < tick; i++) w.step(); };

describe("strada", () => {
  it("gira attorno a un muro e torna sempre uguale", () => {
    const S = 100, q = new Int32Array(S * S), muro = (i: number) => !(i % S === 50 && Math.floor(i / S) > 10 && Math.floor(i / S) < 70);
    const a = strada(S, [20, 40], [80, 40], muro, q), b = strada(S, [20, 40], [80, 40], muro, q);
    expect(a.celle).toBeGreaterThan(70); expect(a).toEqual(b);
    expect(sullaVia(a.via, 0).x).toBe(20); expect(sullaVia(a.via, 1).x).toBe(80);
  });
});

describe("carichi", () => {
  it("quello che si carica esce dal piazzale; un pezzo pesante parte lo stesso", () => {
    const T = new Trasporti((m) => m === "carro", ETA_REGIA.filiera!.trasporto);
    T.metti(1, "pietra", 900); expect(T.carica(1, 250)).toEqual({ pietra: 250 }); expect(T.inUscita("pietra")).toBe(650);
    T.metti(2, "carro", 1); expect(T.carica(2, 100)).toEqual({ carro: 1 }); expect(T.piazzali.has(2)).toBe(false);
  });
});

describe("produzioni nel mondo", () => {
  it("ogni bottega nuova ha un posto sulla mappa, i suoi passi e merci conosciute", () => {
    const w = new World(grid, ETA_REGIA, 1);
    for (const m of Object.values(M.mestieri)) if (m.luogo.tipo === "edificio") { posa(w, m.luogo.edificio); expect(PASSI[m.luogo.edificio], m.luogo.edificio).toBeTruthy(); }
    for (const P of Object.values(PASSI)) for (const p of P) for (const k of p.merci ?? []) expect(M.merci[k], k).toBeTruthy();
    const E = w.edifici!, tufo = E.lista.find((b) => b.tipo === "cava_tufo")!;
    expect(w.soil[tufo.y * w.size + tufo.x]).toBe(0);
  }, 120_000);

  it("la pietra passa dal piazzale, viaggia e diventa scorta solo all'arrivo; niente si perde; il fondo della cava scende", () => {
    const w = new World(grid, ETA_REGIA, 1), e = w.economia!, F = e.filiera!, cava = posa(w, "cava_tufo"); posa(w, "deposito");
    e.posti.find((p) => p.mestiere === "raccoglitore")!.lavoratoriVoluti = 0;
    const h0 = w.height.slice(); let piazzale = false, viaggio = false;
    for (let t = 0; t < PASSO * 5; t++) {
      w.step();
      const fatta = F.prodotto["cavatore.pietra"] ?? 0;
      if (F.trasporti.inUscita("pietra") > 0 && F.trasporti.piazzali.size) piazzale = true;
      if (F.trasporti.viaggi.some((v) => v.merci.pietra)) viaggio = true;
      if (t % 97 === 0) expect(Math.abs(fatta - (F.merci.pietra ?? 0) - F.trasporti.inUscita("pietra"))).toBeLessThan(1e-3);
    }
    expect(piazzale).toBe(true); expect(viaggio).toBe(true); expect(F.merci.pietra).toBeGreaterThan(1000);
    expect(F.trasporti.scavo.get(cava.id)!.livello).toBeGreaterThan(0);
    let sceso = 0; for (let i = 0; i < h0.length; i++) if (w.height[i] < h0[i]) sceso++;
    expect(sceso).toBeGreaterThan(5);
  }, 120_000);

  it("guardare non cambia i conti: con e senza disegno il mondo è identico, anche dopo salva e carica a metà viaggio", () => {
    const fai = () => { const w = new World(grid, ETA_REGIA, 2); for (const t of ["cava_argilla", "canestraio", "caseificio", "carbonaia", "tessitoria", "deposito"]) posa(w, t); return w; };
    const a = fai(), b = fai(); let c: World | null = null, visti = 0;
    for (let t = 0; t < PASSO * 3; t++) {
      a.step(); b.step(); c?.step();
      if (t % 20 === 0) { officine(b); meteAbitanti(b); visti += trasporti(b).length; }
      if (!c && t > PASSO && a.economia!.filiera!.trasporti.viaggi.length) c = loadWorld(JSON.parse(JSON.stringify(saveWorld(a, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    }
    expect(visti).toBeGreaterThan(0); expect(b.stateHash()).toBe(a.stateHash()); expect(c!.stateHash()).toBe(a.stateHash());
  }, 180_000);

  it("chi lavora sta accanto al passo di quell'ora", () => {
    const w = new World(grid, ETA_REGIA, 1); posa(w, "cava_argilla"); avanti(w, PASSO * 2); for (let o = 0; !(o > 8 && o < 9.5); o = w.momentoDelGiorno()!.ora) w.step();
    const p = w.economia!.posti.find((q) => q.mestiere === "argillaio")!, m = meteAbitanti(w).filter((x) => x.posto === p.id), o = officine(w).find((q) => q.tipo === "cava_argilla")!;
    expect(m.length).toBeGreaterThan(0); expect(m[0].celle!.length).toBe(9); expect(o.passi.filter((q) => q.attivo).length).toBe(1);
    const l = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID); // appena caricata si lavora ancora
    expect(officine(l).find((q) => q.tipo === "cava_argilla")!.passi.filter((q) => q.attivo).length).toBe(1);
  }, 120_000);
});
