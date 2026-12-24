// BB-03 (Bridge Builder): analisi del luogo di un ponte.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase, SOIL } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { analizzaSito, contestoSito, nomiMesi, type CodiceSito, type ContestoSito, type RapportoSito } from "../src/core/ponti_sito";
import { World } from "../src/core/world";

const D = ETA_REGIA.ponti!.sito, LIV = ETA_REGIA.acqua.livelloTevereCm;
const codici = (m: { codice: CodiceSito }[]) => m.map((x) => x.codice);

/** pianura di 60×60 celle da 2 m a quota 9 m (tufo dappertutto, salvo dove si cambia) */
function campo(suolo: (typeof SOIL)[number] = "alluvionale") {
  const S = 60, N = S * S;
  const c = { size: S, cellCm: 200, height: new Int32Array(N).fill(900), baseHeight: new Int32Array(N).fill(900), water: new Uint16Array(N),
    soil: new Uint8Array(N).fill(SOIL.indexOf(suolo)), river: new Uint8Array(N), livelliCm: LIV, opera: new Uint8Array(N), edificio: new Int32Array(N) };
  const colonne = (x0: number, x1: number, f: (i: number) => void) => { for (let y = 0; y < S; y++) for (let x = x0; x <= x1; x++) f(y * S + x); };
  return { c: c as typeof c & ContestoSito, colonne };
}
/** fiume largo 10 celle (20 m), colonne 20..29, fondo a 3 m, letto di sabbia */
function conFiume() {
  const k = campo();
  k.colonne(20, 29, (i) => { k.c.river[i] = 1; k.c.height[i] = 300; k.c.baseHeight[i] = 300; k.c.water[i] = 3000; k.c.soil[i] = SOIL.indexOf("sabbia"); });
  return k;
}

describe("BB-03: luogo del ponte", () => {
  it("fiume: larghezza, profondità in magra e in piena, suolo, quota del piano e mesi per i pali", () => {
    const { c } = conFiume(), r = analizzaSito(c, D, [18, 30], [31, 30]);
    expect(r.ok).toBe(true);
    expect(r.lunghezzaCm).toBe(2600);
    expect(r.tratti).toHaveLength(1);
    const t = r.tratti[0];
    expect([t.tipo, t.larghezzaCm, t.fondoMinCm]).toEqual(["fiume", 2000, 300]);
    expect(t.profonditaMaxCm).toBe(Math.max(...LIV) - 300);
    expect(t.profonditaMagraCm).toBe(Math.min(...LIV) - 300);
    expect([t.suoli, t.paloCm]).toEqual([["sabbia"], D.pali.sabbia]);
    expect(r.pianoMinCm).toBe(Math.max(...LIV) + D.francoCm);
    expect(nomiMesi(r.mesiPali)).toBe("aprile-ottobre");
    expect(r.rive!.map((v) => v.dallaSpondaCm)).toEqual([300, 300]);
    expect(r.avvisi).toEqual([]);
  });

  it("stesso posto = stesso rapporto; invertire i punti scambia solo le rive; il terreno non cambia", () => {
    const { c } = conFiume(), h = c.height.slice(), w = c.water.slice();
    const r = analizzaSito(c, D, [18, 30], [31, 30]), v = analizzaSito(c, D, [31, 30], [18, 30]);
    expect(analizzaSito(c, D, [18, 30], [31, 30])).toEqual(r);
    expect(v.tratti[0].larghezzaCm).toBe(r.tratti[0].larghezzaCm);
    expect(v.pianoMinCm).toBe(r.pianoMinCm);
    expect(v.rive!.map((x) => x.cella)).toEqual(r.rive!.map((x) => x.cella).reverse());
    expect(c.height).toEqual(h); expect(c.water).toEqual(w);
  });

  it("riva più bassa della piena: avviso coi mesi giusti, e niente avviso dopo averla alzata", () => {
    const { c, colonne } = conFiume();
    colonne(30, 40, (i) => { c.height[i] = c.baseHeight[i] = 600; });
    const r = analizzaSito(c, D, [18, 30], [32, 30]);
    expect(r.ok).toBe(true);
    expect(codici(r.avvisi)).toContain("rivaAllagabile");
    expect(r.rive![1].mesiAllagata).toEqual(LIV.map((l, m) => (l > 600 ? m : -1)).filter((m) => m >= 0));
    expect(r.rive![0].mesiAllagata).toEqual([]);
    colonne(30, 40, (i) => { c.height[i] = 720; });
    expect(codici(analizzaSito(c, D, [18, 30], [32, 30]).avvisi)).not.toContain("rivaAllagabile");
  });

  it("terra bassa dietro un argine non è allagabile dal fiume", () => {
    const { c, colonne } = conFiume();
    colonne(33, 45, (i) => { c.height[i] = c.baseHeight[i] = 600; });
    expect(analizzaSito(c, D, [18, 30], [35, 30]).rive![1].mesiAllagata).toEqual([]);
  });

  it("fossato scavato: si scavalca anche asciutto e non ha limiti di stagione", () => {
    const { c, colonne } = campo("argilla");
    colonne(25, 27, (i) => { c.height[i] = 700; });
    const r = analizzaSito(c, D, [23, 10], [29, 10]);
    expect(r.ok).toBe(true);
    expect([r.tratti[0].tipo, r.tratti[0].larghezzaCm, r.tratti[0].livelloMaxCm]).toEqual(["scavo", 600, null]);
    expect(r.pianoMinCm).toBe(900);
    expect(r.mesiPali).toHaveLength(12);
  });

  it("due bracci con un'isola in mezzo: due tratti", () => {
    const { c, colonne } = conFiume();
    colonne(24, 25, (i) => { c.river[i] = 0; c.water[i] = 0; c.height[i] = 800; });
    expect(analizzaSito(c, D, [18, 30], [31, 30]).tratti.map((t) => t.larghezzaCm)).toEqual([800, 800]);
  });

  it("pali: vale il suolo più difficile; nel tufo servono appoggi di pietra", () => {
    const { c, colonne } = conFiume();
    colonne(22, 23, (i) => { c.soil[i] = SOIL.indexOf("fango"); });
    expect(analizzaSito(c, D, [18, 30], [31, 30]).tratti[0].paloCm).toBe(D.pali.fango);
    colonne(24, 24, (i) => { c.soil[i] = SOIL.indexOf("tufo"); });
    const r = analizzaSito(c, D, [18, 30], [31, 30]);
    expect(r.tratti[0].paloCm).toBeNull();
    expect(codici(r.avvisi)).toContain("paliImpossibili");
  });

  it("ogni rifiuto ha il suo motivo", () => {
    const { c } = conFiume();
    const blocchi = (a: [number, number], b: [number, number]) => codici(analizzaSito(c, D, a, b).blocchi);
    expect(blocchi([-1, 0], [5, 5])).toEqual(["fuoriMappa"]);
    expect(blocchi([5, 5], [5, 5])).toEqual(["stessoPunto"]);
    expect(blocchi([22, 30], [31, 30])).toEqual(["rivaBagnata"]);
    expect(blocchi([2, 2], [12, 2])).toEqual(["nienteDaAttraversare"]);
    const corto = { ...D, lunghezzaMaxM: 20 }, l = analizzaSito(c, corto, [18, 30], [31, 30]).blocchi[0];
    expect([l.codice, l.valore, l.soglia]).toEqual(["troppoLungo", 26, 20]);
    c.opera[30 * 60 + 19] = 1;
    expect(blocchi([18, 30], [31, 30])).toEqual(["occupato"]);
    c.opera.fill(0); c.edificio[30 * 60 + 30] = 7;
    expect(blocchi([18, 30], [31, 30])).toEqual(["occupato"]);
  });

  it("mesi a parole, anche a cavallo dell'anno", () => {
    expect(nomiMesi([0, 1, 2, 10, 11])).toBe("novembre-marzo");
    expect(nomiMesi([4])).toBe("maggio");
    expect(nomiMesi([])).toBe("mai");
    expect(nomiMesi([1, 5, 6])).toBe("febbraio, giugno-luglio");
  });
});

describe("BB-03: Tevere vero (BB-T02)", () => {
  const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
  const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
  // mondo senza persone: qui contano solo terreno e acqua
  const { id, nome, annoInizio, tickPerSecondo, tickPerGiorno, giorniPerAnno, giornoInizio, acqua } = ETA_REGIA;
  const w = new World(grid, { id, nome, annoInizio, tickPerSecondo, tickPerGiorno, giorniPerAnno, giornoInizio, acqua }, 1);
  const sito = (a: [number, number], b: [number, number]): RapportoSito => analizzaSito(contestoSito(w), D, a, b);

  it("riva est - Isola Tiberina: si può, ma l'isola va sott'acqua d'inverno", () => {
    const prima = w.worldHash(), r = sito([507, 858], [507, 836]);
    expect(r.ok).toBe(true);
    expect(r.tratti.map((t) => t.tipo)).toEqual(["fiume"]);
    expect(r.tratti[0].larghezzaCm).toBeGreaterThan(3000);
    expect(r.tratti[0].larghezzaCm).toBeLessThan(5000);
    expect(r.pianoMinCm).toBe(850);
    expect(nomiMesi(r.rive![1].mesiAllagata)).toBe("novembre-aprile");
    expect(w.worldHash()).toBe(prima); // leggere non cambia il mondo
  });

  it("passaggio diretto fra le due rive: circa 40 m, asciutto tutto l'anno", () => {
    const r = sito([604, 712], [587, 702]);
    expect(r.ok).toBe(true);
    expect(r.lunghezzaCm).toBeLessThan(4000);
    expect(r.rive!.every((v) => v.mesiAllagata.length === 0)).toBe(true);
    expect(codici(r.avvisi)).toEqual([]);
  });
});
