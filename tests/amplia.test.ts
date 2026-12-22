// Ampliamento a campate nel mondo (DECISO utente 2026-12-15): comando "amplia", cantiere della campata, capienza, salvataggio.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { impronta, puoPosare, type ContestoPosa } from "../src/core/edifici";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;

/** legnaia posata dove c'è posto anche per tutte le campate, e finita */
function legnaiaFinita(seed: number) {
  const w = new World(grid, ETA_REGIA, seed); w.cantieriAttivi = true;
  w.economia!.granaio.legna += 20000;
  const E = w.edifici!, d = E.dati.edifici.legnaia, ctx = (E as unknown as { contesto(m: unknown): ContestoPosa }).contesto(w.mondoEdifici());
  let pos: [number, number] | null = null;
  for (let r = 0; r < 80 && !pos; r++)
    for (let dy = -r; dy <= r && !pos; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = 935 + dx, y = 752 + dy;
      if (E.prova(w.mondoEdifici(), "legnaia", x, y, 0).ok && puoPosare(E.dati, "legnaia", impronta(d, x, y, 0, d.campata!.max), ctx).ok) { pos = [x, y]; break; }
    }
  expect(pos).toBeTruthy();
  w.enqueue({ tick: 1, kind: "edificio", tipo: "legnaia", x: pos![0], y: pos![1], rot: 0 }); w.step();
  const ed = E.lista[E.lista.length - 1], pid = E.posto.get(ed.id)!;
  w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: pid, n: 20 } }); w.step();
  for (let t = 0; t < DAY * 400 && ed.cantiere; t++) w.step();
  expect(ed.cantiere).toBeNull();
  return { w, E, ed };
}

describe("ampliamento a campate nel mondo", () => {
  it("la campata è un cantiere col suo posto; finita aumenta la capienza; il salvataggio la tiene", () => {
    const { w, E, ed } = legnaiaFinita(11);
    const prima = E.capienze().legnaKg;
    expect(E.provaAmplia(w.mondoEdifici(), ed.id).ok).toBe(true);
    w.enqueue({ tick: w.tick + 1, kind: "amplia", id: ed.id }); w.step();
    expect(ed.campataCantiere).toBeTruthy();
    const pid = E.posto.get(ed.id)!;
    expect(w.economia!.posti.find((p) => p.id === pid)?.tipo).toBe("cantiere");
    let info = E.info(w.economia).find((i) => i.id === ed.id)!;
    expect(info.cant).toBeNull();
    expect(info.campate).toBe(0);
    expect(info.campataCant?.nFasi).toBeGreaterThanOrEqual(3);
    // una seconda campata non parte finché la prima è in cantiere
    expect(E.provaAmplia(w.mondoEdifici(), ed.id).ok).toBe(false);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: pid, n: 20 } }); w.step();
    for (let t = 0; t < DAY * 2; t++) w.step();
    expect(ed.campataCantiere).toBeTruthy();
    // a metà: salva e ricarica, stesso stato
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v1"))), grid, ETA_REGIA, "palatino_base_v1");
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.edifici!.lista.find((b) => b.id === ed.id)!.campataCantiere).toEqual(ed.campataCantiere);
    for (let t = 0; t < DAY * 400 && ed.campataCantiere; t++) w.step();
    expect(ed.campataCantiere).toBeNull();
    expect(ed.campate).toBe(1);
    info = E.info(w.economia).find((i) => i.id === ed.id)!;
    expect(info.campate).toBe(1);
    expect(info.campataCant).toBeNull();
    expect(E.capienze().legnaKg).toBeGreaterThan(prima);
    expect(w.economia!.posti.some((p) => p.id === pid)).toBe(false);
  });

  it("chiudere il posto di una campata smonta solo la campata", () => {
    const { w, E, ed } = legnaiaFinita(12);
    w.enqueue({ tick: w.tick + 1, kind: "amplia", id: ed.id }); w.step();
    const pid = E.posto.get(ed.id)!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: pid } }); w.step();
    expect(E.lista.includes(ed)).toBe(true);
    expect(ed.campataCantiere ?? null).toBeNull();
    expect(ed.campate ?? 0).toBe(0);
    // la striscia è di nuovo libera: si può ripartire
    expect(E.provaAmplia(w.mondoEdifici(), ed.id).ok).toBe(true);
  });

  it("rifiuta edifici non finiti e quelli che non si allungano", () => {
    const w = new World(grid, ETA_REGIA, 13); w.cantieriAttivi = true;
    let pos: [number, number] | null = null;
    for (let r = 0; r < 60 && !pos; r++)
      for (let dy = -r; dy <= r && !pos; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (w.edifici!.prova(w.mondoEdifici(), "aia", 935 + dx, 752 + dy, 0).ok) { pos = [935 + dx, 752 + dy]; break; }
      }
    w.enqueue({ tick: 1, kind: "edificio", tipo: "aia", x: pos![0], y: pos![1], rot: 0 }); w.step();
    const ed = w.edifici!.lista[w.edifici!.lista.length - 1];
    expect(w.edifici!.provaAmplia(w.mondoEdifici(), ed.id).ok).toBe(false);
    ed.cantiere = null;
    const es = w.edifici!.provaAmplia(w.mondoEdifici(), ed.id);
    expect(es.ok).toBe(false);
    if (!es.ok) expect(es.motivo).toMatch(/non si allunga/);
  });
});

describe("animali sulle opere di terra", () => {
  const giornate = (asini: number, tipo: "argine" | "fossato") => {
    const w = new World(grid, ETA_REGIA, 21); w.cantieriAttivi = true;
    if (tipo === "argine") w.enqueue({ tick: 1, kind: "opera", tipo: "argine", punti: [[900, 760], [930, 760]], altezzaCm: 100 });
    else w.enqueue({ tick: 1, kind: "fossato", punti: [[900, 760], [930, 760]], larghezzaCm: 300, profonditaCm: 100 } as never);
    w.step();
    const pid = [...w.cantieri.keys()][0];
    expect(pid).toBeDefined();
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: pid, n: 20 } }); w.step();
    if (asini) {
      w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: pid, specie: "asino", n: asini } }); w.step();
      return { w, pid, ok: w.animali!.assegnati.get(pid)?.asino === asini };
    }
    return { w, pid, ok: true };
  };
  const spese = (w: World, pid: number) => {
    let t = 0, tot = 0;
    for (; t < DAY * 600 && w.cantieri.has(pid); t++) {
      const p = w.economia!.posti.find((q) => q.id === pid), prima = p?.cantiere ? p.cantiere.credito : 0;
      w.step();
      const dopo = w.economia!.posti.find((q) => q.id === pid);
      if (dopo?.cantiere && prima - dopo.cantiere.credito > 0) tot += prima - dopo.cantiere.credito;
    }
    expect(w.cantieri.has(pid)).toBe(false);
    return tot;
  };
  it("sull'argine gli asini portano la terra: servono meno giornate", () => {
    const a = giornate(0, "argine"), b = giornate(4, "argine");
    expect(b.ok).toBe(true);
    const sa = spese(a.w, a.pid), sb = spese(b.w, b.pid);
    expect(sb).toBeLessThan(sa * 0.9);
  });
  it("sul fossato no: la terra resta a lato", () => {
    const a = giornate(4, "fossato");
    expect(a.ok).toBe(false);
  });
});

describe("demolizione (cantiere al contrario)", () => {
  it("prima la campata, poi l'edificio: smette subito di servire, alla fine terra libera e metà del legno", () => {
    const { w, E, ed } = legnaiaFinita(31);
    w.enqueue({ tick: w.tick + 1, kind: "amplia", id: ed.id }); w.step();
    for (let t = 0; t < DAY * 400 && ed.campataCantiere; t++) w.step();
    expect(ed.campate).toBe(1);
    const celle = E.cella.reduce((n, v) => n + (v === ed.id ? 1 : 0), 0);
    w.enqueue({ tick: w.tick + 1, kind: "demolisci", id: ed.id }); w.step();
    expect(E.inDemolizione(ed.id)).toBe(true);
    expect(E.capienze().legnaKg).toBe(0);
    const pid = E.posto.get(ed.id)!;
    let info = E.info(w.economia).find((i) => i.id === ed.id)!;
    expect(info.demolizione).toBe(true);
    expect(info.cant).toBeNull();
    expect(info.campataCant!.fase).toBe(E.dati.edifici.legnaia.campata!.fasi.length - 1);
    expect(info.campataCant!.quota).toBe(1);
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: pid, n: 5 } }); w.step();
    for (let t = 0; t < DAY; t++) w.step(); // le persone libere cominciano subito, non al passo dopo
    // salva a metà e ricarica
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v1"))), grid, ETA_REGIA, "palatino_base_v1");
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.edifici!.inDemolizione(ed.id)).toBe(true);
    const legnaPrima = w.economia!.granaio.legna;
    let campataVia = false;
    for (let t = 0; t < DAY * 200 && E.lista.includes(ed); t++) { w.step(); if ((ed.campate ?? 0) === 0) campataVia = true; }
    expect(campataVia).toBe(true);
    expect(E.lista.includes(ed)).toBe(false);
    expect(E.cella.some((v) => v === ed.id)).toBe(false);
    expect(celle).toBeGreaterThan(0);
    expect(w.economia!.posti.some((p) => p.id === pid)).toBe(false);
    const d = E.dati.edifici.legnaia, legno = (m: { legnoDuro?: number; legnoTenero?: number }) => (m.legnoDuro ?? 0) + (m.legnoTenero ?? 0);
    // la legna cala per i consumi del villaggio: si controlla solo che il recupero sia entrato nel registro
    const righe = w.registro.filter((r) => /^demolit/.test(r.testo));
    expect(righe).toHaveLength(2);
    const kg = righe.map((r) => Number(/(\d+) kg di legno/.exec(r.testo)![1]));
    expect(kg[0]).toBe(Math.round(legno(d.campata!.materialiKg) * 0.5));
    expect(kg[1]).toBe(Math.round(legno(d.materialiKg) * 0.5));
    void legnaPrima;
  });

  it("chiudere il posto ferma la demolizione: l'edificio resta e torna a servire", () => {
    const { w, E, ed } = legnaiaFinita(32);
    const cap = E.capienze().legnaKg;
    w.enqueue({ tick: w.tick + 1, kind: "demolisci", id: ed.id }); w.step();
    const pid = E.posto.get(ed.id)!;
    w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "chiudi", id: pid } }); w.step();
    expect(E.inDemolizione(ed.id)).toBe(false);
    expect(E.lista.includes(ed)).toBe(true);
    expect(E.capienze().legnaKg).toBe(cap);
    expect(E.provaDemolisci(w.mondoEdifici(), ed.id).ok).toBe(true);
  });
});
