// Passo 10 del piano "Campi visibili": covoni portati all'aia, trebbiatura sull'aia, paglia nelle scorte.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, Grid, parseBase } from "../src/core/base";
import { Economia, type EconomiaDati } from "../src/core/economy";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import datiEtaRegia from "../data/economia/eta_regia.json";
import datiAnimali from "../data/animali_lavoro/eta_regia.json";
import { AnimaliLavoro, type DatiAnimaliLavoro } from "../src/core/animali_lavoro";

const DATI_GIOCO = datiEtaRegia as unknown as EconomiaDati;
const statici = (): EconomiaDati => {
  const d: EconomiaDati = JSON.parse(JSON.stringify({ ...DATI_GIOCO, inizio: { ...DATI_GIOCO.inizio, campiSeminati: undefined } }));
  for (const k of Object.keys(d.tassiAnnui) as (keyof EconomiaDati["tassiAnnui"])[]) d.tassiAnnui[k] = 0;
  d.fame = { morteExtraFragili: 0, morteExtraAdulti: 0, nasciteConFame: 1 };
  d.freddo = { morteExtraFragili: 0, morteExtraAdulti: 0 };
  return d;
};
const A = DATI_GIOCO.lavoro.aia!;

/** un campo di farro di 10 ha per un anno e mezzo (oltre un raccolto); aiaM = null senza aia */
function annata(aiaM: number | null, asini = 0) {
  const e = Economia.nuova(statici(), 30);
  if (asini) { const An = new AnimaliLavoro(datiAnimali as unknown as DatiAnimaliLavoro); An.assegna(-7, "asino", asini, asini); e.animali = An; }
  e.granaio.farro += 100_000;
  const p = e.creaPosto("campo", 10, 40, "farro");
  if (aiaM !== null) { e.aie.push({ id: 7, covoni: { farro: 0, fave: 0 }, grano: { farro: 0, fave: 0 }, pagliaKg: 0 }); e.aiaDelPosto.set(p.id, { aia: 7, m: aiaM }); }
  let raccolto = 0, trebbiato = 0, perso = 0, cammino = 0, maxCovoniAia = 0, granoSullAia = 0, ok = true;
  for (let k = 0; k < 1.5 * DATI_GIOCO.passiPerAnno; k++) {
    const g0 = e.granaio.farro + e.semente.farro;
    const r = e.step().lavoro;
    raccolto += r.raccoltoKg; trebbiato += r.trebbiatoKg; perso += r.persoSenzaAiaKg;
    cammino += r.camminoGiorni;
    const a = e.aie[0];
    if (a) { maxCovoniAia = Math.max(maxCovoniAia, a.covoni.farro); granoSullAia = Math.max(granoSullAia, a.grano.farro); }
    if (e.granaio.farro + e.semente.farro < g0 - 100_000) ok = false;
  }
  return { e, raccolto, trebbiato, perso, cammino, maxCovoniAia, granoSullAia, ok };
}

describe("aia", () => {
  it("con l'aia i covoni si portano e si trebbiano lì, senza perdite; il grano resta sull'aia fino al passo dopo", () => {
    const r = annata(400);
    expect(r.raccolto).toBeGreaterThan(0);
    expect(r.trebbiato).toBe(r.raccolto);
    expect(r.perso).toBe(0);
    expect(r.maxCovoniAia).toBeGreaterThan(0); // si vedono covoni impilati sull'aia
    expect(r.granoSullAia).toBeGreaterThan(0); // e il mucchio di grano prima del granaio
    const a = r.e.aie[0];
    expect(a.covoni.farro).toBe(0);
    expect(a.aiata).toBeUndefined();
    // paglia e pula per aiata, arrotondate aiata per aiata
    expect(Math.abs(a.pagliaKg - r.raccolto * A.pagliaKgPerKgGrano)).toBeLessThanOrEqual(r.raccolto / A.kgAiata! + 1);
    expect(a.pulaKg! / r.raccolto).toBeCloseTo(A.pulaKgPerKgGrano!, 2);
    expect(r.e.pagliaKg).toBe(0);
  });

  it("sull'aia si lavora un'aiata alla volta: stendere, battere, spagliare, ventilare; la paglia arriva spagliando, il grano ventilando", () => {
    const e = Economia.nuova(statici(), 32);
    const p = e.creaPosto("campo", 10, 0, "farro");
    const aia = { id: 3, covoni: { farro: 1200, fave: 0 }, grano: { farro: 0, fave: 0 }, pagliaKg: 0 } as import("../src/core/economy").Aia;
    e.aie.push(aia); e.aiaDelPosto.set(p.id, { aia: 3, m: 0 });
    const lavora = (g: number) => (e as unknown as { lavoraAia: (A: unknown, a: string, l: number, t: (c: string, kg: number) => void) => number })
      .lavoraAia(aia, "farro", g, (_c, kg) => { aia.grano.farro += kg; });
    const fase = (f: 1 | 2 | 3 | 4) => e.giornateFaseAiata({ coltura: "farro", kg: A.kgAiata!, fase: f, fatto: 0 });
    lavora(fase(1) / 2);
    expect(aia.aiata).toMatchObject({ kg: A.kgAiata, fase: 1 }); expect(aia.covoni.farro).toBe(1200 - A.kgAiata!);
    lavora(fase(1) / 2 + fase(2));
    expect(aia.aiata!.fase).toBe(3); expect(aia.pagliaKg).toBe(0);
    lavora(fase(3));
    expect(aia.aiata!.fase).toBe(4); expect(aia.pagliaKg).toBe(Math.round(A.kgAiata! * A.pagliaKgPerKgGrano));
    expect(aia.grano.farro).toBe(0);
    lavora(fase(4));
    expect(aia.aiata).toBeUndefined(); expect(aia.grano.farro).toBe(A.kgAiata);
    // le fasi insieme costano quanto la trebbiatura di prima
    const C = DATI_GIOCO.lavoro.colture.farro;
    expect(fase(1) + fase(2) + fase(3) + fase(4)).toBeCloseTo((A.kgAiata! / C.resaKgHa) * C.lavoroTrebbiaturaHa, 9);
  });

  it("senza aia si batte sul campo e se ne perde una parte; la paglia va nella scorta comune", () => {
    const r = annata(null);
    expect(r.perso).toBe(Math.round(r.raccolto * A.perditaSenzaAia));
    expect(r.trebbiato).toBe(r.raccolto - r.perso);
    expect(r.e.pagliaKg).toBe(Math.round(r.raccolto * A.pagliaKgPerKgGrano));
  });

  it("un'aia lontana costa giornate di trasporto", () => {
    const vicino = annata(0), lontano = annata(1500);
    expect(lontano.trebbiato).toBe(vicino.trebbiato);
    expect(lontano.cammino).toBeGreaterThan(vicino.cammino + 10);
  });

  it("gli asini assegnati all'aia portano i covoni: meno giornate di trasporto, stesso grano", () => {
    const spalla = annata(1500), asini = annata(1500, 4);
    expect(asini.trebbiato).toBe(spalla.trebbiato);
    expect(asini.cammino).toBeLessThan(spalla.cammino * 0.8);
  });

  it("i cantieri prendono la paglia dalle aie prima di raccoglierne", () => {
    const e = Economia.nuova(statici(), 31);
    e.aie.push({ id: 1, covoni: { farro: 0, fave: 0 }, grano: { farro: 0, fave: 0 }, pagliaKg: 300 });
    e.pagliaKg = 100;
    expect(e.pagliaDisponibile()).toBe(400);
    expect(e.prendiPaglia(350)).toBe(350);
    expect(e.aie[0].pagliaKg).toBe(0); expect(e.pagliaKg).toBe(50);
    expect(e.prendiPaglia(500)).toBe(50);
  });
});

describe("aia nel mondo", () => {
  const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
  const grid: Grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
  const DAY = ETA_REGIA.tickPerGiorno;
  it("un'aia finita entra nell'economia, i campi la trovano, il disegno ne riceve lo stato e il salvataggio la tiene", () => {
    const w = new World(grid, ETA_REGIA, 5); w.cantieriAttivi = true;
    let pos: [number, number] | null = null;
    for (let r = 0; r < 60 && !pos; r++)
      for (let dy = -r; dy <= r && !pos; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (w.edifici!.prova(w.mondoEdifici(), "aia", 935 + dx, 752 + dy, 0).ok) { pos = [935 + dx, 752 + dy]; break; }
      }
    expect(pos).toBeTruthy();
    w.enqueue({ tick: 1, kind: "edificio", tipo: "aia", x: pos![0], y: pos![1], rot: 0 }); w.step();
    const ed = w.edifici!.lista[w.edifici!.lista.length - 1];
    for (let t = 0; t < DAY * 400 && ed.cantiere; t++) w.step();
    expect(ed.cantiere).toBeNull();
    for (let t = 0; t < DAY * 15; t++) w.step();
    const e = w.economia!;
    expect(e.aie.map((a) => a.id)).toEqual([ed.id]);
    const campi = e.posti.filter((p) => p.tipo === "campo" && p.zona);
    expect(campi.length).toBeGreaterThan(0);
    for (const p of campi) { const r = e.aiaDelPosto.get(p.id)!; expect(r.aia).toBe(ed.id); expect(r.m).toBeGreaterThan(0); }
    e.aie[0].pagliaKg = 120; e.aie[0].covoni.farro = 50;
    const info = w.edifici!.info(e).find((i) => i.id === ed.id)!;
    expect(info.aia).toEqual({ covoniKg: 50, granoKg: 0, pagliaKg: 120, pulaKg: 0 });
    e.aie[0].aiata = { coltura: "farro", kg: 400, fase: 2, fatto: e.giornateFaseAiata({ coltura: "farro", kg: 400, fase: 2, fatto: 0 }) / 2 };
    expect(w.edifici!.info(e).find((i) => i.id === ed.id)!.aia!.aiata).toEqual({ kg: 400, fase: 2, quota: 0.5 });
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, "palatino_base_v1"))), grid, ETA_REGIA, "palatino_base_v1");
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.economia!.aie).toEqual(e.aie);
  });

  it("gli asini sul cantiere di un edificio portano i materiali: si finisce prima", () => {
    const giorni = (asini: number) => {
      const w = new World(grid, ETA_REGIA, 6); w.cantieriAttivi = true;
      w.economia!.granaio.legna += 5000;
      let pos: [number, number] | null = null;
      for (let r = 0; r < 60 && !pos; r++)
        for (let dy = -r; dy <= r && !pos; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (w.edifici!.prova(w.mondoEdifici(), "aia", 935 + dx, 752 + dy, 0).ok) { pos = [935 + dx, 752 + dy]; break; }
        }
      w.enqueue({ tick: 1, kind: "edificio", tipo: "aia", x: pos![0], y: pos![1], rot: 0 }); w.step();
      const ed = w.edifici!.lista[w.edifici!.lista.length - 1], pid = w.edifici!.posto.get(ed.id)!;
      w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "lavoratori", id: pid, n: 30 } }); w.step();
      if (asini) { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: pid, specie: "asino", n: asini } }); w.step(); }
      if (asini) expect(w.animali!.assegnati.get(pid)?.asino).toBe(asini);
      // giornate-uomo spese dal posto fino alla fine (il calendario dei passi di economia non conta)
      let t = 0, spese = 0;
      for (; t < DAY * 400 && ed.cantiere; t++) {
        const p = w.economia!.posti.find((q) => q.id === pid), prima = p?.cantiere ? p.cantiere.credito : 0;
        w.step();
        const dopo = w.economia!.posti.find((q) => q.id === pid);
        if (dopo?.cantiere && prima - dopo.cantiere.credito > 0) spese += prima - dopo.cantiere.credito;
      }
      expect(ed.cantiere).toBeNull();
      return spese;
    };
    const senza = giorni(0), con = giorni(4);
    // la raccolta è solo una parte del lavoro (pali, graticcio, tetto): il guadagno è sul trasporto
    expect(con).toBeLessThan(senza * 0.95);
  });
});
