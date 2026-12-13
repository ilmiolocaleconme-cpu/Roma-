import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { loadWorld, saveWorld } from "../src/core/save";
import { AcqueData } from "../src/core/water";
import { World } from "../src/core/world";

const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const grid = expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200);
const acque: AcqueData = JSON.parse(readFileSync(new URL("../data/terrain/palatino_acque.json", import.meta.url), "utf8"));
const DAY = ETA_REGIA.tickPerGiorno;
const F = acque.sorgenti[0]; // fonte di Giuturna, nel Foro

/** celle con almeno 5 cm d'acqua e volume (mm·cella) in un quadrato di 160 m intorno alla fonte */
function forumWet(w: World) { return forum(w).wet; }
function forum(w: World) {
  let wet = 0, vol = 0;
  for (let y = F.y - 40; y <= F.y + 40; y++) for (let x = F.x - 40; x <= F.x + 40; x++) {
    const a = w.water[y * w.size + x]; // mm
    if (a >= 50) wet++;
    vol += a;
  }
  return { wet, vol };
}
/** cella del Tevere più vicina a un punto, cercando verso ovest-sud-ovest */
function nearestRiver(w: World, x: number, y: number): [number, number] {
  let best: [number, number] = [x, y], bd = Infinity;
  for (let yy = y - 250; yy <= y + 250; yy++) for (let xx = x - 400; xx <= x; xx++) {
    if (xx < 0 || yy < 0 || xx >= w.size || yy >= w.size) continue;
    if (!w.waterSim.river[yy * w.size + xx]) continue;
    const d = (xx - x) ** 2 + (yy - y) ** 2;
    if (d < bd) { bd = d; best = [xx, yy]; }
  }
  return best;
}
const BASE_ID = "palatino_base_v2";

describe("fase 1: acqua naturale", () => {
  it("la palude del Foro resta senza canale e si prosciuga in parte con un canale verso il Tevere", () => {
    const a = new World(grid, ETA_REGIA, 1, acque);
    const t0 = performance.now();
    while (a.tick < 10 * DAY) a.step();
    const ms = (performance.now() - t0) / (10 * DAY / ETA_REGIA.acqua.tickPerPasso);
    const before = forumWet(a);
    console.log("palude dopo 10 giorni:", before, "celle; ms per passo d'acqua", ms.toFixed(2), "riquadri attivi", a.waterSim.lastActive);
    expect(before).toBeGreaterThan(1000);

    const b = new World(grid, ETA_REGIA, 1, acque);
    while (b.tick < 10 * DAY) b.step();
    // canale dalla fonte, attraverso il Velabro, fino al fiume
    const end = nearestRiver(b, F.x - 120, F.y - 70);
    b.enqueue({ tick: b.tick + 1, kind: "fossato", punti: [[F.x, F.y], [F.x - 60, F.y - 40], [F.x - 130, F.y - 80], end], larghezzaCm: 400, profonditaCm: 150 });
    while (b.tick < 30 * DAY) b.step();
    while (a.tick < 30 * DAY) a.step();
    const keep = forum(a), drained = forum(b);
    console.log("dopo 30 giorni: senza canale", keep, "con canale", drained, "canale fino a", end);
    expect(keep.wet).toBeGreaterThan(1000);
    // la palude ha il fondo quasi piano: prima si abbassa (volume), poi la riva si ritira (celle bagnate)
    expect(drained.vol).toBeLessThan(keep.vol * 0.55);
    expect(drained.wet).toBeLessThan(keep.wet * 0.95);
  }, 120_000);

  it("con l'acqua che scorre, salvare e ricaricare a metà dà lo stesso risultato", () => {
    const full = new World(grid, ETA_REGIA, 5, acque);
    const half = new World(grid, ETA_REGIA, 5, acque);
    const cmd = { tick: 400, kind: "fossato" as const, punti: [[F.x, F.y], [F.x - 80, F.y - 50]] as [number, number][], larghezzaCm: 300, profonditaCm: 100 };
    full.enqueue({ ...cmd }); half.enqueue({ ...cmd });
    while (full.tick < 1500) full.step();
    while (half.tick < 700) half.step();
    const re = loadWorld(JSON.parse(JSON.stringify(saveWorld(half, BASE_ID))), grid, ETA_REGIA, BASE_ID, acque);
    while (re.tick < 1500) re.step();
    expect(re.stateHash()).toBe(full.stateHash());
  }, 120_000);
});

describe("fase 1: fondo del fossato scelto dal giocatore", () => {
  it("rispetta le quote scelte alle estremità e le limita sotto il terreno", () => {
    const w = new World(grid, ETA_REGIA, 3, acque);
    const a: [number, number] = [F.x, F.y], b: [number, number] = [F.x - 100, F.y - 60];
    const hA = w.height[a[1] * w.size + a[0]], hB = w.height[b[1] * w.size + b[0]];
    w.enqueue({ tick: 1, kind: "fossato", punti: [a, b], larghezzaCm: 200, profonditaCm: 100, fondoInizioCm: hA - 300, fondoFineCm: hB + 500 });
    w.step();
    expect(w.height[a[1] * w.size + a[0]]).toBe(hA - 300);
    expect(w.height[b[1] * w.size + b[0]]).toBe(hB - 20); // sopra il terreno non si può: almeno 20 cm di scavo
    expect(w.waterSim.canali[0].fondoA).toBe(hA - 300);
  });
});

describe("fase 1: opere per l'acqua", () => {
  it("una paratoia chiusa sbarra il fossato e aperta lo lascia scorrere", () => {
    // fossato dalla palude al Tevere con una paratoia di traverso a metà, chiusa
    const run = (aprire: boolean) => {
      const w = new World(grid, ETA_REGIA, 9, acque);
      const end = nearestRiver(w, F.x - 120, F.y - 70);
      w.enqueue({ tick: 1, kind: "fossato", punti: [[F.x, F.y], [F.x - 60, F.y - 40], [F.x - 130, F.y - 80], end], larghezzaCm: 400, profonditaCm: 150 });
      const mx = F.x - 60, my = F.y - 40; // vertice del fossato: la paratoia lo taglia di traverso
      w.enqueue({ tick: 2, kind: "opera", tipo: "paratoia", punti: [[mx - 5, my + 7], [mx + 5, my - 7]], altezzaCm: 100 });
      if (aprire) w.enqueue({ tick: 3, kind: "paratoia", x: mx, y: my });
      while (w.tick < 12 * DAY) w.step();
      return { w, foro: forum(w) };
    };
    const chiusa = run(false), aperta = run(true);
    console.log("paratoia chiusa", chiusa.foro, "aperta", aperta.foro);
    expect(chiusa.w.paratoie[0].aperta).toBe(false);
    expect(aperta.w.paratoie[0].aperta).toBe(true);
    expect(aperta.foro.vol).toBeLessThan(chiusa.foro.vol * 0.85);
  }, 120_000);

  it("salva e ricarica opere e paratoie", () => {
    const w = new World(grid, ETA_REGIA, 4, acque);
    w.enqueue({ tick: 1, kind: "opera", tipo: "argine", punti: [[F.x - 30, F.y + 30], [F.x + 30, F.y + 30]], altezzaCm: 200 });
    w.enqueue({ tick: 1, kind: "opera", tipo: "muro", punti: [[F.x - 30, F.y + 40], [F.x + 30, F.y + 45]], altezzaCm: 150 });
    w.enqueue({ tick: 2, kind: "opera", tipo: "paratoia", punti: [[F.x, F.y - 10], [F.x + 6, F.y - 10]], altezzaCm: 100 });
    w.enqueue({ tick: 3, kind: "paratoia", x: F.x + 2, y: F.y - 10 });
    while (w.tick < 50) w.step();
    expect(w.opera.some((v) => v === 1)).toBe(true);
    const re = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID, acque);
    expect(re.stateHash()).toBe(w.stateHash());
    expect(re.paratoie[0].aperta).toBe(true);
  });
});

describe("fase 1: diga", () => {
  it("ha la cima orizzontale alla quota scelta e trattiene la palude anche con un fossato a valle", () => {
    const run = (diga: boolean) => {
      const w = new World(grid, ETA_REGIA, 11, acque);
      const end = nearestRiver(w, F.x - 120, F.y - 70);
      w.enqueue({ tick: 1, kind: "fossato", punti: [[F.x, F.y], [F.x - 60, F.y - 40], [F.x - 130, F.y - 80], end], larghezzaCm: 400, profonditaCm: 150 });
      const mx = F.x - 60, my = F.y - 40;
      if (diga) w.enqueue({ tick: 2, kind: "opera", tipo: "diga", punti: [[mx - 12, my + 16], [mx + 12, my - 16]], altezzaCm: 200, cimaCm: 950 });
      while (w.tick < 12 * DAY) w.step();
      return w;
    };
    const con = run(true), senza = run(false);
    // la cima è orizzontale: tutte le celle centrali della diga alla stessa quota (dove il terreno era più basso)
    const tops = new Set<number>();
    for (let i = 0; i < con.opera.length; i++) if (con.opera[i] === 6 && con.height[i] === 950) tops.add(con.height[i]);
    expect(tops.has(950)).toBe(true);
    let over = 0; for (let i = 0; i < con.opera.length; i++) if (con.opera[i] === 6 && con.height[i] > 950) over++;
    expect(over).toBe(0);
    expect(forum(con).vol).toBeGreaterThan(forum(senza).vol * 1.3);
  }, 120_000);
});

describe("fase 1: chiavica (bocca con botola)", () => {
  it("prende il materiale dell'opera che attraversa", () => {
    const w = new World(grid, ETA_REGIA, 13, acque);
    w.enqueue({ tick: 1, kind: "opera", tipo: "muro", punti: [[F.x - 20, F.y + 30], [F.x + 20, F.y + 30]], altezzaCm: 200 });
    w.enqueue({ tick: 1, kind: "opera", tipo: "palizzata", punti: [[F.x - 20, F.y + 50], [F.x + 20, F.y + 50]], altezzaCm: 200 });
    w.enqueue({ tick: 2, kind: "opera", tipo: "chiavica", punti: [[F.x, F.y + 30], [F.x, F.y + 34]], altezzaCm: 0, boccaCm: 100 });
    w.enqueue({ tick: 2, kind: "opera", tipo: "chiavica", punti: [[F.x, F.y + 49], [F.x, F.y + 54]], altezzaCm: 0, boccaCm: 100 }); // una cella fuori: si aggancia
    w.enqueue({ tick: 3, kind: "paratoia", x: F.x, y: F.y + 30 });
    while (w.tick < 4) w.step();
    expect(w.opera[(F.y + 30) * w.size + F.x]).toBe(10); // muro, aperta
    expect(w.opera[(F.y + 50) * w.size + F.x]).toBe(11); // palizzata, chiusa
  });

  it("nella terra alzata sta esattamente dove si tocca e la bocca attraversa tutto il rialzo", () => {
    const w = new World(grid, ETA_REGIA, 14, acque);
    const S = w.size, x = F.x, y0 = F.y + 60;
    // dosso di terra alzata (come l'attrezzo Alza): 3 m su 6 righe, nessuna opera
    for (let y = y0; y < y0 + 6; y++) for (let dx = -10; dx <= 10; dx++) w.height[y * S + x + dx] += 300;
    w.enqueue({ tick: 1, kind: "opera", tipo: "chiavica", punti: [[x, y0 + 2], [x, y0 + 10]], altezzaCm: 0, boccaCm: 100 });
    while (w.tick < 2) w.step();
    const c = w.waterSim.canali.find((k) => k.chiavica)!;
    expect(c.chiavica!.cella).toBe((y0 + 2) * S + x);
    expect(w.opera[c.chiavica!.cella]).toBe(7);
    // gli imbocchi sono fuori dal dosso, ai due piedi
    expect(c.a[1]).toBeLessThan(y0);
    expect(c.b[1]).toBeGreaterThanOrEqual(y0 + 6);
    // canaletti scavati ai due piedi, sotto la soglia; uscita visibile sull'altro fianco
    const ia = c.a[1] * S + c.a[0], ib = c.b[1] * S + c.b[0];
    expect(w.opera[ia]).toBe(15); expect(w.opera[ib]).toBe(15);
    expect(w.height[ia]).toBeLessThan(w.height[(c.a[1] - 6) * S + x]);
    const u = c.chiavica!.uscita!;
    expect(u).toBeGreaterThan(c.chiavica!.cella);
    expect(w.opera[u]).toBe(13);
    w.enqueue({ tick: 3, kind: "paratoia", x, y: y0 + 2 });
    while (w.tick < 4) w.step();
    expect(w.opera[c.chiavica!.cella]).toBe(8);
    expect(w.opera[u]).toBe(14);
  });

  it("chiusa la diga trattiene, aperta l'acqua passa dalla bocca; salva e ricarica identico", () => {
    const run = (apri: boolean) => {
      const w = new World(grid, ETA_REGIA, 12, acque);
      const end = nearestRiver(w, F.x - 120, F.y - 70);
      w.enqueue({ tick: 1, kind: "fossato", punti: [[F.x, F.y], [F.x - 60, F.y - 40], [F.x - 130, F.y - 80], end], larghezzaCm: 400, profonditaCm: 150 });
      const mx = F.x - 60, my = F.y - 40;
      w.enqueue({ tick: 2, kind: "opera", tipo: "diga", punti: [[mx - 12, my + 16], [mx + 12, my - 16]], altezzaCm: 200, cimaCm: 950 });
      while (w.tick < 2) w.step();
      // il giocatore tocca un punto sul fianco della diga: la botola va esattamente lì
      let px = mx + 9, py = my + 6;
      for (let k = 0; k <= 18 && w.opera[py * w.size + px] !== 6; k++) { px = Math.round(mx + 9 - k); py = Math.round(my + 6 - k * 6 / 9); }
      w.enqueue({ tick: 3, kind: "opera", tipo: "chiavica", punti: [[px, py], [mx - 9, my - 6]], altezzaCm: 0, boccaCm: 200 });
      while (w.tick < 4) w.step();
      const ch = w.waterSim.canali.find((c) => c.chiavica)!.chiavica!;
      expect(ch.cella).toBe(py * w.size + px);
      expect(w.opera[ch.cella]).toBe(7);
      if (apri) w.enqueue({ tick: 5, kind: "paratoia", x: ch.cella % w.size, y: (ch.cella / w.size) | 0 });
      while (w.tick < 12 * DAY) w.step();
      return w;
    };
    const chiusa = run(false), aperta = run(true);
    console.log("chiavica chiusa", forum(chiusa), "aperta", forum(aperta));
    const ch = aperta.waterSim.canali.find((c) => c.chiavica)!;
    expect(ch.chiavica!.aperta).toBe(true);
    expect(forum(aperta).vol).toBeLessThan(forum(chiusa).vol * 0.9);
    const re = loadWorld(JSON.parse(JSON.stringify(saveWorld(aperta, BASE_ID))), grid, ETA_REGIA, BASE_ID, acque);
    expect(re.stateHash()).toBe(aperta.stateHash());
  }, 120_000);
});

describe("acqua: niente perdite silenziose", () => {
  it("l'acqua oltre il massimo di una cella viene contata, non sparisce in silenzio", () => {
    const w = new World(grid, ETA_REGIA, 21, acque);
    const S = w.size, x = F.x + 60, y = F.y + 60, i = y * S + x;
    // pozzo stretto e profondo pieno fino al tetto, con un vicino ancora più pieno che gli versa dentro
    // recinto altissimo intorno alle due celle, così l'acqua può andare solo dall'una all'altra
    const h0 = w.height[i];
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 2; xx++) { w.height[yy * S + xx] = h0 + 100000; w.water[yy * S + xx] = 0; }
    w.height[i] = h0; w.height[i + 1] = h0 + 50;
    w.water[i] = 65530; w.water[i + 1] = 65535;
    w.waterSim.wakeRect(x - 1, y - 1, x + 2, y + 1);
    for (let k = 0; k < 20; k++) w.step();
    expect(w.waterSim.persaMm).toBeGreaterThan(0);
  });

  it("l'evaporazione non sveglia i riquadri dell'acqua ferma", () => {
    const era = { ...ETA_REGIA, acqua: { ...ETA_REGIA.acqua, evaporazioneMmGiorno: ETA_REGIA.acqua.evaporazioneMmGiorno.map(() => 3) } };
    const w = new World(grid, era, 22, acque);
    while (w.tick < 20 * DAY - 40) w.step(); // si calma; stesso mese del Tevere
    const prima: number[] = [], dopo: number[] = [];
    for (let k = 0; k < 40; k++) { w.step(); if (w.tick % 10 === 1) prima.push(w.waterSim.lastActive); }
    expect(w.tick % DAY).toBe(0); // il prossimo passo è un giorno nuovo: evapora
    for (let k = 0; k < 40; k++) { w.step(); if (w.tick % 10 === 1) dopo.push(w.waterSim.lastActive); }
    // prima l'evaporazione svegliava ogni riquadro bagnato: ora ne restano svegli quasi solo quelli che già si muovevano
    const bagnati = new Set<number>();
    for (let i = 0; i < w.water.length; i++) if (w.water[i] > 0) bagnati.add(w.waterSim.tileOf(i % w.size, (i / w.size) | 0));
    console.log("riquadri attivi prima", prima, "dopo", dopo, "riquadri bagnati", bagnati.size);
    expect(Math.max(...dopo)).toBeLessThan(bagnati.size / 5);
  }, 120_000);
});
