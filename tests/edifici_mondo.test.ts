import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { celleImpronta, impronta } from "../src/core/edifici";
import { celleLotto } from "../src/core/orti";
import { pianoSostegno } from "../src/core/sostegni";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";

const BASE_ID = "palatino_base_v1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const DAY = ETA_REGIA.tickPerGiorno;

function mondo(seed: number) { const w = new World(grid, ETA_REGIA, seed); w.cantieriAttivi = true; return w; }
/** prima cella vicina al villaggio dove si può posare (cerca a spirale, deterministico) */
function dove(w: World, tipo: string, cx = 935, cy = 752): [number, number] {
  for (let r = 0; r < 60; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (w.edifici!.prova(w.mondoEdifici(), tipo, cx + dx, cy + dy, 0).ok) return [cx + dx, cy + dy];
    }
  throw new Error("nessun posto libero");
}

describe("edifici nel gioco", () => {
  it("una capanna posata diventa un cantiere che si fa fase per fase, poi il posto si chiude", () => {
    const w = mondo(1), [x, y] = dove(w, "capanna_ovale");
    w.economia!.granaio.legna += 5000; // legno per pali e graticcio
    w.enqueue({ tick: 1, kind: "edificio", tipo: "capanna_ovale", x, y, rot: 0 }); w.step();
    const ed = w.edifici!.lista[w.edifici!.lista.length - 1];
    expect(ed).toBeTruthy(); expect(ed.cantiere).toBeTruthy();
    const pid = w.edifici!.posto.get(ed.id)!, p = w.economia!.posti.find((q) => q.id === pid)!;
    expect(p.tipo).toBe("cantiere"); expect(p.zona!.length).toBe(4);
    expect(p.cantiere!.restaGiornate).toBeGreaterThan(w.edifici!.prev.get(ed.id)!.giornateTotali); // + raccolta materiali
    // la stessa cella non si può riusare
    expect(w.edifici!.prova(w.mondoEdifici(), "legnaia", x, y, 0)).toMatchObject({ ok: false, motivo: "c'è già un altro edificio" });
    const fasi: number[] = [];
    let salvato = false;
    for (let t = 0; t < DAY * 400 && ed.cantiere; t++) {
      w.step();
      if (ed.cantiere && fasi[fasi.length - 1] !== ed.cantiere.fase) fasi.push(ed.cantiere.fase);
      if (!salvato && ed.cantiere && ed.cantiere.fase >= 1) {
        salvato = true;
        const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
        expect(w2.stateHash()).toBe(w.stateHash());
        for (let k = 0; k < DAY * 30; k++) { w.step(); w2.step(); }
        expect(w2.stateHash()).toBe(w.stateHash());
      }
    }
    expect(ed.cantiere).toBeNull();
    // le fasi vanno avanti in ordine, una alla volta (prima ciò che regge)
    for (let k = 1; k < fasi.length; k++) expect(fasi[k]).toBe(fasi[k - 1] + 1);
    expect(w.economia!.posti.some((q) => q.id === pid)).toBe(false);
    expect(w.registro.some((r) => r.testo === `cantiere ${pid} finito: Capanna ovale`)).toBe(true);
  });

  it("sul pendio il sostegno scelto dal giocatore si costruisce, il terreno coi pali resta com'era, e a metà cantiere si salva e si ricarica", () => {
    const w = mondo(1), e = w.economia!, E = w.edifici!, S = w.size; e.granaio.legna += 50_000;
    let q: [number, number] | null = null; // primo posto con almeno 80 cm di dislivello dove i pali reggono e non sono la scelta degli abitanti
    for (let y = 300; y < S - 300 && !q; y += 3) for (let x = 300; x < S - 300 && !q; x += 3) { const s = E.prova(w.mondoEdifici(), "capanna_ovale", x, y, 0); if (s.ok && s.sostegno && s.sostegno.scelto !== "pali" && s.sostegno.voci.some((v) => v.tipo === "pali" && v.altezzaCm > 80)) q = [x, y]; }
    expect(q).not.toBeNull();
    w.enqueue({ tick: w.tick + 1, kind: "edificio", tipo: "capanna_ovale", x: q![0], y: q![1], rot: 0, sostegno: "pali" }); w.step();
    const ed = E.lista[E.lista.length - 1], celle = celleImpronta(impronta(E.dati.edifici.capanna_ovale, ed.x, ed.y, 0), S), prima = celle.map((i) => w.height[i]);
    expect(ed.sostegno?.tipo).toBe("pali"); expect(E.prev.get(ed.id)!.fasi.some((f) => f.nome === "pali di sostegno")).toBe(true);
    for (let d = 0; d < 400 && ed.cantiere && E.prev.get(ed.id)!.fasi[ed.cantiere.fase].nome !== "pali"; d++) for (let t = 0; t < DAY; t++) w.step();
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID);
    expect(w2.edifici!.lista[w2.edifici!.lista.length - 1].sostegno).toEqual(ed.sostegno); expect(w2.stateHash()).toBe(w.stateHash());
    for (let d = 0; d < 400 && ed.cantiere; d++) for (let t = 0; t < DAY; t++) w.step();
    expect(ed.cantiere).toBeNull(); expect(celle.map((i) => w.height[i])).toEqual(prima);
  });

  it("casa scavata: prima serve l'esperienza col tufo, poi si taglia, rende pietra, si abita e si ricarica", () => {
    const w = mondo(1), e = w.economia!, E = w.edifici!, S = w.size; e.granaio.legna += 50_000;
    let q: { x: number; y: number; rot: 0 | 1 | 2 | 3 } | null = null, senza = "";
    for (let y = 200; y < S - 200 && !q; y += 6) for (let x = 200; x < S - 200 && !q; x += 6) {
      const a = w.aggancia("casa_scavata", x, y, 0), s = E.prova(w.mondoEdifici(), "casa_scavata", a.x, a.y, a.rot); if (!s.ok && s.motivo.includes("esperienza")) { q = a; senza = s.motivo; }
    }
    expect(q).not.toBeNull(); expect(senza).toContain("20");
    e.famiglie[0].esperienza.cavatore = 60; const prima = e.filiera!.merci.pietra ?? 0;
    w.enqueue({ tick: w.tick + 1, kind: "edificio", tipo: "casa_scavata", x: q!.x, y: q!.y, rot: q!.rot }); w.step();
    const ed = E.lista[E.lista.length - 1]; expect(ed.tipo).toBe("casa_scavata"); expect(ed.sostegno?.tipo).toBe("roccia");
    for (let d = 0; d < 700 && ed.cantiere; d++) for (let t = 0; t < DAY; t++) w.step();
    expect(ed.cantiere).toBeNull(); expect(E.capanneAbitabili().some((c) => c.id === ed.id)).toBe(true);
    for (const i of celleImpronta(impronta(E.dati.edifici.casa_scavata, ed.x, ed.y, ed.rot), S)) expect(w.height[i]).toBe(ed.sostegno!.quota);
    expect((e.filiera!.merci.pietra ?? 0)).toBeGreaterThan(prima);
    expect(loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID).stateHash()).toBe(w.stateHash());
  });

  it("un terrazzo non tocca gli orti accanto", () => {
    const w = mondo(1), E = w.edifici!, S = w.size, orti = new Set(E.lista.flatMap((b) => (b.lotto ? Array.from(celleLotto(b.lotto, S)) : [])));
    const b = E.lista.find((q) => q.lotto)!, [x0, y0, lw] = b.lotto!; let c = 0;
    // pendio finto che scende verso l'edificio: l'orto sta a monte, attaccato
    for (let y = y0 - 8; y < y0 + 4; y++) for (let x = x0 - 2; x < x0 + lw + 2; x++) w.height[y * S + x] = 3000 + (y - y0) * 60;
    const im = { x0: x0 + 3, y0: y0 - 2, w: 3, h: 2 }, p = pianoSostegno(E.dati.cantiere.sostegni!, "terrazzoPietra", im, (E as unknown as { posto_(w: unknown): Parameters<typeof pianoSostegno>[3] }).posto_(w.mondoEdifici()));
    if (typeof p === "string") throw new Error(p);
    for (const [i] of p.terreno) if (orti.has(i)) c++;
    expect(orti.has(y0 * S + x0 + 4)).toBe(true); expect(c).toBe(0);
  });

  it("nelle fasi col legno duro guida il carpentiere, nelle altre il costruttore; tutti e due imparano", () => {
    const w = mondo(1), e = w.economia!, E = w.edifici!, [x, y] = dove(w, "capanna_grande");
    e.granaio.legna += 50_000;
    w.enqueue({ tick: 1, kind: "edificio", tipo: "capanna_grande", x, y, rot: 0 }); w.step();
    const ed = E.lista[E.lista.length - 1], p = e.posti.find((q) => q.id === E.posto.get(ed.id))!, visti = new Set<string>();
    for (let d = 0; d < 400 && ed.cantiere; d++) {
      const f = E.prev.get(ed.id)!.fasi[ed.cantiere.fase];
      for (let t = 0; t < DAY; t++) w.step();
      if (!ed.cantiere) break;
      expect(e.mestiereDi(p)).toBe(f.materiali.legnoDuro ? "carpentiere" : "costruttore"); visti.add(e.mestiereDi(p));
    }
    expect(ed.cantiere).toBeNull();
    expect([...visti].sort()).toEqual(["carpentiere", "costruttore"]);
    for (const m of visti) expect(Math.max(...e.famiglie.map((f) => f.esperienza[m] ?? 0))).toBeGreaterThan(0);
  });

  it("senza legna in scorta il cantiere si ferma al recinto, la prima fase che vuole legno", () => {
    const w = mondo(2), [x, y] = dove(w, "capanna_ovale");
    w.enqueue({ tick: 1, kind: "edificio", tipo: "capanna_ovale", x, y, rot: 0 }); w.step();
    const ed = w.edifici!.lista[w.edifici!.lista.length - 1], prev = w.edifici!.prev.get(ed.id)!;
    const pali = prev.fasi.findIndex((f) => f.materiali.legnoTenero || f.materiali.legnoDuro);
    for (let t = 0; t < DAY * 120; t++) { w.economia!.granaio.legna = 0; for (const f of w.economia!.famiglie) f.scorte.legna = 0; w.step(); }
    expect(ed.cantiere!.fase).toBe(pali);
  });

  it("rifiuta la posa nell'acqua e dentro un campo, senza creare posti", () => {
    const w = mondo(3), n = w.economia!.posti.length, n0 = w.edifici!.lista.length;
    let acqua = -1;
    for (let i = 0; i < w.water.length && acqua < 0; i++) if (w.water[i] > 500) acqua = i;
    expect(w.edifici!.prova(w.mondoEdifici(), "legnaia", acqua % w.size, Math.floor(acqua / w.size), 0).ok).toBe(false);
    const campo = w.economia!.posti.find((p) => p.tipo === "campo" && p.zona)!;
    const c = w.celleDelPosto(campo)[Math.floor(w.celleDelPosto(campo).length / 2)];
    w.enqueue({ tick: 1, kind: "edificio", tipo: "legnaia", x: c % w.size, y: Math.floor(c / w.size), rot: 0 }); w.step();
    expect(w.edifici!.lista.length).toBe(n0);
    expect(w.economia!.posti.length).toBe(n);
  });

  it("un granaio finito allarga la capienza del cibo", () => {
    const w = mondo(4), [x, y] = dove(w, "granaio_pali");
    w.economia!.granaio.legna += 5000;
    w.enqueue({ tick: 1, kind: "edificio", tipo: "granaio_pali", x, y, rot: 0 }); w.step();
    const ed = w.edifici!.lista[w.edifici!.lista.length - 1];
    for (let t = 0; t < DAY * 400 && ed.cantiere; t++) w.step();
    expect(ed.cantiere).toBeNull();
    for (let t = 0; t < DAY * 15; t++) w.step();
    expect(w.economia!.capienzaEdifici.ciboKg).toBe(ETA_REGIA.edifici!.edifici.granaio_pali.funzione.ciboKg);
  });
});
