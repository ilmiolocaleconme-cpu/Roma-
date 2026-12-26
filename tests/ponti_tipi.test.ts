// Tipi di ponte (data/ponti/tipi.json): passerella, pali, smontabile, puntoni.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import tipi from "../data/ponti/tipi.json";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { schedaPonte } from "../src/core/ponti";
import { calcolaPonte } from "../src/core/ponti_solver";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const EST: [number, number] = [604, 712], OVEST: [number, number] = [587, 702];
const nuovo = (bravi = 100) => { const w = new World(grid, ETA_REGIA, 753); w.cantieriAttivi = true; for (const f of w.economia!.famiglie) f.esperienza.carpentiere = bravi; return w; };
const prova = (w: World, tipo?: string, altro = {}) => w.ponti!.prova(w.mondoPonti(), EST, OVEST, { ...(tipo ? { tipo } : {}), ...altro });
function finito(w: World, tipo?: string) {
  w.enqueue({ tick: w.tick + 1, kind: "ponte", a: EST, b: OVEST, ...(tipo ? { tipo } : {}) }); w.step();
  const P = w.ponti!, e = w.economia!;
  for (let d = 0; d < 900 && P.posto.size; d++) { const q = e.posti.find((x) => x.id === [...P.posto.values()][0])!; q.cantiere!.credito = 20; q.cantiere!.perGiorno = 20; e.granaio.legna = 1e6; { const m = P.fabbisogno(P.lista[0], e), l = P.lista[0].pila!; l.legnoDuro += m.legnoDuro; l.pietra += m.raccolta!; l.raccolta = (l.raccolta ?? 0) + m.raccolta!; } P.giorno(w.mondoPonti(), 120); }
  expect(P.posto.size).toBe(0); w.step(); return P.lista[0];
}
const piano = (w: World, togli: boolean) => { w.enqueue({ tick: w.tick + 1, kind: "pianoPonte", id: 1, togli }); w.step(); };

describe("tipi di ponte", () => {
  it("ogni tipo ha fonte e certezza dichiarate, e il ponte su pali resta quello di prima", () => {
    for (const t of Object.values(tipi.tipi)) { expect(t.certezza).toMatch(/^\[(Certo|Probabile|Ipotesi)\]$/); expect(t.fonte.length).toBeGreaterThan(20); }
    const w = nuovo(), senza = structuredClone(ETA_REGIA.ponti!); delete senza.tipi;
    const a = prova(w), b = prova(w, "pali"); expect(a).toEqual(b);
    w.ponti!.dati = senza; const c = prova(w); expect(c.progetto).toEqual(a.progetto); expect(c.preventivo).toEqual(a.preventivo); expect(c.esito).toEqual(a.esito);
  });
  it("tutti e quattro si possono fare sul Tevere con carpentieri esperti, e reggono chi promettono", () => {
    const w = nuovo();
    for (const [id, t] of Object.entries(tipi.tipi)) { const r = prova(w, id); expect(r.ok, `${id}: ${r.motivo}`).toBe(true); expect(r.esito!.ammesse, id).toEqual(t.passaggi); }
  });
  it("la passerella costa molto meno e non fa passare bestie né carri", () => {
    const w = nuovo(), p = prova(w, "passerella"), g = prova(w, "pali");
    expect(p.legnoKg).toBeLessThan(g.legnoKg / 3); expect(p.giornate).toBeLessThan(g.giornate / 3);
    expect(p.esito!.ammesse).toEqual(["aPiedi"]);
    const s = schedaPonte(p, w.ponti!.dati); expect(s.classi.map((c) => c.testo).slice(1)).toEqual(["non passa", "non passa", "non passa"]); expect(s.larghezzeCm).toEqual([150, 200]);
  });
  it("i puntoni fanno campate più lunghe e meno file di pali", () => {
    const w = nuovo(), p = prova(w, "puntoni"), g = prova(w, "pali");
    expect(p.progetto!.file.length).toBeLessThan(g.progetto!.file.length);
    const senza = structuredClone(p.progetto!); delete senza.puntoni;
    expect(calcolaPonte(senza, w.ponti!.dati.calcolo).ammesse.length).toBeLessThan(4); // sono i puntoni a reggere
  });
  it("puntoni: forza e portata tornano col conto a mano; più coricati, più spinti", () => {
    const D = ETA_REGIA.ponti!.calcolo, base = { larghezzaCm: 400, campateCm: [1200], file: [], travi: { numero: 4, diametroCm: 28 }, traversaCm: 30, pianoCm: 10, controventi: true };
    const v = (scesaCm: number) => calcolaPonte({ ...base, puntoni: { diametroCm: 26, scesaCm, luceRidotta: 0.45 } }, D).classi.aPiedi.verifiche.find((q) => q.prova === "puntone")!;
    const w = (0.1 + Math.PI * 0.14 ** 2) * 800 * 0.00981 + 150 * 0.00981; // un metro di larghezza per trave
    expect(v(240).carico).toBeCloseTo((w * 12 / 3) * Math.hypot(4, 2.4) / 2.4, 6);
    expect(v(120).U).toBeGreaterThan(v(240).U);
  });
  it("senza esperienza dice che cosa manca e non costruisce", () => {
    const w = nuovo(10);
    expect(prova(w, "smontabile").motivo).toContain("esperienza 15"); expect(prova(w, "puntoni").ok).toBe(false); expect(prova(w, "passerella").ok).toBe(true);
    w.enqueue({ tick: w.tick + 1, kind: "ponte", a: EST, b: OVEST, tipo: "puntoni" }); w.step(); expect(w.ponti!.lista).toHaveLength(0);
  });
});

describe("tipi di ponte e barche insieme", () => {
  it("sulla passerella passa la gente ma non le greggi e le carovane; sul ponte su pali tutti", () => {
    const DI_LA: [number, number] = [570, 700], a = nuovo(); finito(a, "passerella");
    expect(a.camminoDalVillaggio(DI_LA)).not.toBeNull(); expect(a.camminoDalVillaggio(DI_LA, true)).toBeNull(); expect(a.passaggioCarovane().tipo).not.toBe("ponte");
    const b = nuovo(); finito(b, "pali"); expect(b.camminoDalVillaggio(DI_LA, true)).not.toBeNull(); expect(b.passaggioCarovane().tipo).toBe("ponte");
  }, 60_000);
});

describe("piano smontabile", () => {
  it("si toglie e si rimette: chiude e riapre il passaggio, e il salvataggio lo ricorda", () => {
    const w = nuovo(), p = finito(w, "smontabile"); expect(p.tipo).toBe("smontabile");
    expect(w.passaggi(true)).toHaveLength(1); expect(w.passaggioCarovane().tipo).toBe("ponte");
    piano(w, true);
    expect(w.passaggi(true)).toHaveLength(0); expect(w.passaggioCarovane().tipo).not.toBe("ponte"); expect(w.ponti!.info()[0]).toMatchObject({ aperto: false, smontato: true });
    const v = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "p"))), grid, ETA_REGIA, "p"); expect(v.stateHash()).toBe(w.stateHash()); expect(v.ponti!.lista[0].smontato).toBe(true);
    piano(v, false); expect(v.passaggi(true)).toHaveLength(1);
  }, 60_000);
  it("chi lavora di là resta a casa finché il piano è tolto, poi torna", () => {
    const w = nuovo(); finito(w, "smontabile");
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 5, zona: [[560, 690], [580, 690], [580, 720], [560, 720]] } }); w.step();
    const e = w.economia!, q = e.posti.at(-1)!, extra = q.extraPonteM; expect(extra).toBeGreaterThan(0); expect(e.isolato!(q)).toBe(false);
    piano(w, true); expect(e.isolato!(q)).toBe(true);
    piano(w, false); expect(e.isolato!(q)).toBe(false); expect(q.extraPonteM).toBe(extra);
  }, 60_000);
  it("un ponte su pali non si smonta", () => {
    const w = nuovo(); finito(w); piano(w, true);
    expect(w.ponti!.lista[0].smontato).toBeUndefined(); expect(w.registro.at(-1)!.testo).toContain("non si smonta");
  }, 60_000);
});
