// Territorio intorno al Palatino: il mondo deve essere continuo e le strade percorribili (src/core/territorio.ts).
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { Percorso, LATO_RIQUADRO, Territorio, type PaccoLargo, type PaccoTerritorio } from "../src/core/territorio";

let T: Territorio;
beforeAll(async () => { T = await Territorio.leggi(JSON.parse(readFileSync("public/territorio/roma_veio.json", "utf8")) as PaccoTerritorio); });

describe("territorio a riquadri", () => {
  it("il Palatino è il riquadro (0,0) e i vicini hanno lo stesso lato", () => {
    expect(Territorio.riquadro(0, 0).map(Math.abs)).toEqual([0, 0]);
    expect(Territorio.riquadro(LATO_RIQUADRO, 0)[0]).toBe(1);
    expect(Territorio.riquadro(0, -LATO_RIQUADRO)[1]).toBe(1); // a nord
    expect(Territorio.dentro(1499, -1499)).toBe(true);
  });
  it("al bordo del Palatino la quota è quella del gioco: nessun gradino", () => {
    const finta = (x: number, z: number) => 30 + x / 100 + Math.sin(z / 200) * 9;
    T.bordo = finta;
    for (let v = -1490; v <= 1490; v += 35) {
      expect(Math.abs(T.quota(-1500.01, v) - finta(-1500, v))).toBeLessThan(0.05);
      expect(Math.abs(T.quota(v, 1500.01) - finta(v, 1500))).toBeLessThan(0.05);
    }
    T.bordo = null;
  });
  it("fra un riquadro e l'altro la quota è continua", () => {
    for (const x of [-7500, -4500, 4500]) for (let z = -20000; z < 6000; z += 170) expect(Math.abs(T.quota(x - 0.01, z) - T.quota(x + 0.01, z))).toBeLessThan(0.05);
  });
  it("i fiumi scendono sempre e l'alveo sta sotto il pelo dell'acqua", () => {
    for (const f of T.dati.fiumi) {
      for (let i = 1; i < f.y.length; i++) expect(f.y[i]).toBeLessThanOrEqual(f.y[i - 1] + 0.02);
      if (f.larghezza > 20) for (let i = 2; i < f.y.length - 2; i += 7) {
        const x = f.p[i * 2], z = f.p[i * 2 + 1]; if (Territorio.dentro(x, z)) continue;
        expect(T.quota(x, z)).toBeLessThan(f.y[i]);
      }
    }
  });
  it("la strada va da Roma a Veio senza salti e passa il Tevere solo in chiatta", () => {
    const via = T.strade[0], a = via.punto(0), veio = T.dati.citta.find((c) => c.nome === "Veio")!;
    expect(Territorio.dentro(a.x, a.z)).toBe(true);
    const b = via.punto(via.lunghezza);
    expect(Math.hypot(b.x - veio.x, b.z - veio.z)).toBeLessThan(60);
    expect(via.lunghezza).toBeGreaterThan(14000);
    let q0 = NaN;
    for (let s = 0; s <= via.lunghezza; s += 5) {
      const p = via.punto(s); if (Territorio.dentro(p.x, p.z)) continue;
      if ((T.acqua(p.x, p.z)?.larg ?? 0) > 20 && T.profondita(p.x, p.z) > 0) { q0 = NaN; continue; } // qui c'è la chiatta
      expect(T.profondita(p.x, p.z)).toBeLessThan(0.8);
      const q = T.quota(p.x, p.z); if (!Number.isNaN(q0)) expect(Math.abs(q - q0)).toBeLessThan(3.2);
      q0 = q;
    }
  });
  it("sulla strada non crescono alberi", () => {
    const via = T.strade[0];
    for (let s = 3000; s < via.lunghezza; s += 40) { const p = via.punto(s); for (const h of [0.001, 0.2, 0.9]) expect(T.albero(p.x, p.z, h, h)).toBeNull(); }
  });
});

describe("territorio largo: mare, lago e miniere", () => {
  let G: Territorio;
  beforeAll(async () => {
    const leggi = (f: string) => JSON.parse(readFileSync(`public/territorio/${f}.json`, "utf8"));
    G = await (await Territorio.leggi(leggi("roma_veio") as PaccoTerritorio)).allarga(leggi("tirreno") as PaccoLargo);
  });
  it("dentro il pacchetto fine non cambia niente, tranne i monti sopra i 150 m che crescono (versione 85)", () => {
    for (let x = -11000; x < 9000; x += 1370) for (let z = -20000; z < 6000; z += 1130) if (T.rilievo(x, z) >= 150) expect(G.rilievo(x, z)).toBeGreaterThanOrEqual(T.rilievo(x, z) - 0.01); else expect(Math.abs(G.quota(x, z) - T.quota(x, z))).toBeLessThan(0.01);
  });
  it("passando dal pacchetto fine a quello largo non c'è gradino", () => {
    for (const x of [-13500, -12600, 10500, 9600]) for (let z = -21000; z < 6500; z += 230) expect(Math.abs(G.quota(x - 0.5, z) - G.quota(x + 0.5, z))).toBeLessThan(1);
  });
  it("il Tevere arriva al mare scendendo sempre", () => {
    const valle = G.dati.fiumi.find((f) => f.nome === "Tevere a valle")!, foce = G.dati.fiumi.find((f) => f.nome === "Tevere alla foce")!;
    expect(Math.hypot(valle.p.at(-2)! - foce.p[0], valle.p.at(-1)! - foce.p[1])).toBeLessThan(1);
    expect(foce.y[0]).toBeCloseTo(valle.y.at(-1)!, 1);
    for (const f of G.dati.fiumi) for (let i = 1; i < f.y.length; i++) expect(f.y[i]).toBeLessThanOrEqual(f.y[i - 1] + 0.02);
    expect(G.riva(foce.p.at(-2)!, foce.p.at(-1)!)!.d).toBeLessThan(0);
  });
  it("in mare c'è acqua, a terra no, e nel lago il pelo è alto", () => {
    expect(G.profondita(-45000, 10000)).toBeGreaterThan(10);
    expect(G.quota(-45000, 10000)).toBeLessThan(0);
    const l = G.lago!; expect(G.profondita(l.x, l.z)).toBeGreaterThan(10); expect(G.riva(l.x, l.z)!.y).toBe(l.y);
    for (const c of [...G.dati.citta, ...G.miniere]) { expect(G.profondita(c.x, c.z)).toBe(0); expect(G.quota(c.x, c.z)).toBeGreaterThan(2); }
  });
  it("ci sono una miniera di rame e una di ferro, raggiunte da una strada", () => {
    expect(G.miniere.map((m) => m.tipo).sort()).toEqual(["ferro", "rame"]);
    for (const m of G.miniere) { expect(G.strada(m.x, m.z)).toBeLessThan(200); expect(G.miniera(m.x, m.z)).toBe(m); expect(G.albero(m.x, m.z, 0.5, 0.5)).toBeNull(); }
  });
  it("le strade nuove non finiscono in acqua", () => {
    for (const s of G.strade.slice(3)) for (let d = 0; d < s.lunghezza; d += 40) { const p = s.punto(d); expect(G.profondita(p.x, p.z)).toBeLessThan(1.2); }
  });
});

describe("affluenti d'accordo col terreno (versione 84)", () => {
  const leggiPacco = (n: string) => JSON.parse(readFileSync(new URL(`../public/territorio/${n}.json`, import.meta.url), "utf8"));
  let G: Territorio, piccoli: Territorio["dati"]["fiumi"] = [];
  beforeAll(async () => { G = await (await Territorio.leggi(leggiPacco("roma_veio"))).allarga(leggiPacco("tirreno")); piccoli = G.dati.fiumi.filter((f) => f.larghezza <= 20); });
  it("l'acqua non sta mai sopra le sponde: niente terrapieni", () => {
    expect(piccoli.length).toBeGreaterThan(5);
    for (const f of piccoli) {
      let peggio = 0, dove = "";
      for (let i = 1; i + 1 < f.y.length; i++) {
        const x = f.p[i * 2], z = f.p[i * 2 + 1], s = G.riva(x, z); if (s && s.d < 150) continue; // la foce in mare è spiaggia
        const g = G.dati.fiumi.some((o) => o.larghezza > 20 && o.y.some((_, k) => Math.hypot(o.p[k * 2] - x, o.p[k * 2 + 1] - z) < o.larghezza / 2 + 60)); if (g) continue; // dentro la sponda del fiume grande vale la sua
        const dx = f.p[i * 2 + 2] - f.p[i * 2 - 2], dz = f.p[i * 2 + 3] - f.p[i * 2 - 1], l = Math.hypot(dx, dz) || 1;
        for (const m of [25, -25]) { const v = f.y[i] - G.quota(x - (dz / l) * m, z + (dx / l) * m); if (v > peggio) { peggio = v; dove = `${f.nome} ${i}/${f.y.length} (${x | 0},${z | 0})`; } }
      }
      expect(peggio, dove).toBeLessThan(1.5);
    }
  });
  it("Cremera e Piordo arrivano davvero nel fiume che li riceve, senza tratti asciutti", () => {
    for (const nome of ["Cremera", "Fosso Piordo"]) {
      const f = piccoli.find((q) => q.nome === nome)!, n = f.y.length, x = f.p[n * 2 - 2], z = f.p[n * 2 - 1];
      expect(G.dati.fiumi.some((o) => o !== f && new Percorso("", o.p).lunghezza > 0 && o.y.some((_, k) => Math.hypot(o.p[k * 2] - x, o.p[k * 2 + 1] - z) < 40))).toBe(true);
      for (let i = 1; i < n; i++) if (!Territorio.dentro(f.p[i * 2], f.p[i * 2 + 1])) expect(G.profondita(f.p[i * 2], f.p[i * 2 + 1])).toBeGreaterThan(0);
    }
  });
  it("la corrente corre nelle strettoie, rallenta a riva e sta in valori da fiume vero", () => {
    for (const f of G.dati.fiumi) for (const v of f.v!) { expect(v).toBeGreaterThanOrEqual(0.1); expect(v).toBeLessThanOrEqual(4); }
    const T0 = G.dati.fiumi.find((f) => f.nome === "Tevere")!, med = [...T0.v!].sort((a, b) => a - b)[T0.v!.length >> 1]; expect(med).toBeGreaterThan(0.4); expect(med).toBeLessThan(2);
    const c = piccoli.find((f) => f.nome === "Cremera")!; let q = 0, n = 0;
    for (let i = 60; i + 1 < c.y.length; i++) if (Math.abs(c.y[i - 1] - c.y[i] - (c.y[i] - c.y[i + 1])) < 0.02 && c.q![i] < c.q![i + 1]) { n++; if (c.v![i] >= c.v![i + 1] - 0.25) q++; }
    expect(q / n).toBeGreaterThan(0.8);
  });
  it("lungo i fiumi si trovano rive di ogni tipo: sabbia, ghiaia, terra tagliata ed erba", () => {
    const n = { sabbia: 0, ghiaia: 0, taglio: 0, erba: 0 };
    for (const f of G.dati.fiumi) for (let i = 2; i + 2 < f.y.length; i += 3) for (const l of [-1, 1]) {
      const dx = f.p[i * 2 + 2] - f.p[i * 2 - 2], dz = f.p[i * 2 + 3] - f.p[i * 2 - 1], e = Math.hypot(dx, dz) || 1, m = (f.larghezza / 2) * (f.q ? f.q[i] : 1) + 3, x = f.p[i * 2] - (dz / e) * m * l, z = f.p[i * 2 + 1] + (dx / e) * m * l;
      if (Territorio.dentro(x, z)) continue; const s = G.sponda(x, z); if (!s) continue;
      if (s.sabbia > 0.5) n.sabbia++; else if (s.ghiaia > 0.5) n.ghiaia++; else if (s.taglio > 0.5) n.taglio++; else n.erba++;
    }
    const tot = n.sabbia + n.ghiaia + n.taglio + n.erba; console.log(JSON.stringify(n)); for (const v of Object.values(n)) expect(v / tot).toBeGreaterThan(0.01);
  });
  it("le montagne crescono, ma strade e villaggi restano dov'erano", async () => {
    let max = 0; for (let x = 0; x < 4000; x += 200) for (let z = -41500; z < -38000; z += 200) max = Math.max(max, G.rilievo(x, z)); expect(max).toBeGreaterThan(850); expect(max).toBeLessThan(1600); // Soratte
    const o = { x: 0, z: 0, dir: 0 }, I = G as unknown as { liscia(x: number, z: number): number; monte(x: number, z: number, h: number): number }, cresce = (x: number, z: number) => I.monte(x, z, I.liscia(x, z));
    for (const s of G.strade) for (let d = 0; d < s.lunghezza; d += 40) { s.punto(d, o); expect(cresce(o.x, o.z)).toBeLessThan(3); }
    for (const c of G.dati.citta) expect(cresce(c.x, c.z)).toBe(0);
  });
});
