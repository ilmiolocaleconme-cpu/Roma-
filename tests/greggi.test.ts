import { describe, expect, it } from "vitest";
import { Greggi, type DatiGreggi, type TerrenoPascolo } from "../src/core/greggi";
import datiJson from "../data/greggi/eta_regia.json";

const dati = datiJson as unknown as DatiGreggi;

/** terreno di prova 200×200 celle da 2 m: prato ovunque, una fascia di macchia, una pozza */
function terreno(): TerrenoPascolo {
  const n = 200, veg = new Uint8Array(n * n).fill(1), acquaMm = new Uint16Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 150; x < 200; x++) veg[y * n + x] = 2; // macchia a est
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) acquaMm[y * n + x] = 500; // pozza
  return { n, veg, acquaMm };
}
const quadrato = (x0: number, y0: number, l: number): [number, number][] => [[x0, y0], [x0 + l, y0], [x0 + l, y0 + l], [x0, y0 + l]];

describe("greggi", () => {
  it("pascolo largo: in un anno il gregge cresce e dà latte, lana e letame", () => {
    const t = terreno();
    const G = Greggi.iniziali(dati, [100, 100], 7);
    for (const g of G.greggi) G.impostaZona(g.id, quadrato(20, 20, 130)); // ~6,8 ha di prato
    const prima = G.totale();
    let latte = 0, lana = 0, letame = 0;
    for (let m = 3; m < 15; m++) {
      const e = G.passoMese(m % 12, t, () => 1, (_g, kg) => kg); // con pastori e fieno quanto basta d'inverno
      latte += e.prodotti.latte; lana += e.prodotti.lana; letame += e.prodotti.letame;
    }
    expect(G.totale()).toBeGreaterThan(prima);
    expect(latte).toBeGreaterThan(0); expect(lana).toBeGreaterThan(0); expect(letame).toBeGreaterThan(0);
  });

  it("senza pascolo né fieno il gregge muore di fame", () => {
    const t = terreno();
    const G = Greggi.iniziali(dati, [100, 100], 7);
    const prima = G.totale();
    let fame = 0;
    for (let m = 4; m < 10; m++) fame += G.passoMese(m, t).mortiDiFame;
    expect(fame).toBeGreaterThan(0);
    expect(G.totale()).toBeLessThan(prima * 0.7);
    expect(G.greggi.filter((g) => g.adulti + g.giovani > 0).every((g) => g.quotaCibo === 0 && !g.alPascolo)).toBe(true);
  });

  it("la macchia nutre le capre e non le pecore; l'acqua non è pascolo", () => {
    const t = terreno();
    const G = new Greggi(dati, 1);
    const p = G.aggiungi("pecora", 10, 0, [0, 0]), c = G.aggiungi("capra", 10, 0, [0, 0]);
    G.impostaZona(p.id, quadrato(160, 0, 30)); G.impostaZona(c.id, quadrato(160, 0, 30));
    expect(G.ettariPascolo(p, t)).toBe(0);
    expect(G.ettariPascolo(c, t)).toBeGreaterThan(0.3);
    G.impostaZona(p.id, quadrato(0, 0, 20));
    expect(G.ettariPascolo(p, t)).toBe(0);
  });

  it("il mese a pezzi dà lo stesso risultato del mese intero", () => {
    const t = terreno();
    const a = Greggi.iniziali(dati, [100, 100], 3), b = Greggi.iniziali(dati, [100, 100], 3);
    for (const G of [a, b]) for (const g of G.greggi) G.impostaZona(g.id, quadrato(20, 20, 60));
    for (let m = 0; m < 24; m++) {
      a.passoMese(m % 12, t);
      for (let k = 0; k < 40; k++) b.passoMeseParte(m % 12, t, k, 40);
      b.passoMeseFine();
    }
    expect(b.impronta()).toBe(a.impronta());
  });

  it("salvataggio: stesso stato e stesso futuro", () => {
    const t = terreno();
    const a = Greggi.iniziali(dati, [100, 100], 11);
    for (const g of a.greggi) a.impostaZona(g.id, quadrato(20, 20, 80));
    for (let m = 0; m < 5; m++) a.passoMese(m, t);
    a.macella(a.greggi[0].id, 3);
    const b = Greggi.deserializza(JSON.parse(JSON.stringify(a.serializza())), dati);
    expect(b.impronta()).toBe(a.impronta());
    for (let m = 5; m < 12; m++) { a.passoMese(m, t); b.passoMese(m, t); }
    expect(b.impronta()).toBe(a.impronta());
  });

  it("macellare dà carne nel mese in corso e toglie adulti", () => {
    const t = terreno();
    const G = Greggi.iniziali(dati, [100, 100], 5);
    const pecore = G.greggi.find((g) => g.specie === "pecora")!;
    const n = pecore.adulti;
    expect(G.macella(pecore.id, 4)).toBeGreaterThan(0);
    expect(pecore.adulti).toBe(n - 4);
    expect(G.passoMese(4, t).prodotti.carne).toBeGreaterThan(0);
  });
  it("d'inverno si pascola: con prato largo e senza fieno il gregge passa il primo anno senza fame", () => {
    const n = 600, t: TerrenoPascolo = { n, veg: new Uint8Array(n * n).fill(1), acquaMm: new Uint16Array(n * n) };
    const G = Greggi.iniziali(dati, [10, 10], 7);
    for (const g of G.greggi) G.impostaZona(g.id, quadrato(0, 0, 599)); // ~144 ha di prato per gregge
    const prima = G.totale();
    let fame = 0;
    for (let m = 3; m < 15; m++) { const e = G.passoMese(m % 12, t, () => 1); fame += e.mortiDiFame; expect(G.greggi.every((g) => g.alPascolo)).toBe(true); }
    expect(G.totale()).toBeGreaterThan(prima * 0.9);
    expect(fame).toBe(0);
  });
  it("pastori e stazzo: senza pastori e fuori dallo stazzo si perdono più capi (lupi)", () => {
    const n = 600, t: TerrenoPascolo = { n, veg: new Uint8Array(n * n).fill(1), acquaMm: new Uint16Array(n * n) };
    const prova = (pastori: boolean, stazzo: boolean) => {
      const G = Greggi.iniziali(dati, [10, 10], 11);
      const p = G.greggi.find((g) => g.specie === "pecora")!;
      G.impostaZona(p.id, quadrato(0, 0, 599));
      G.impostaStazzo(p.id, [10, 10], stazzo ? 1000 : 0);
      let lupi = 0;
      for (let m = 3; m < 9; m++) lupi += G.passoMese(m, t, (g) => (pastori ? G.pastoriVoluti(g) : 0)).mortiLupi;
      return { capi: p.adulti + p.giovani, lupi };
    };
    const bene = prova(true, true), male = prova(false, false);
    expect(bene.lupi).toBe(0);
    expect(male.lupi).toBeGreaterThan(0);
    expect(male.capi).toBeLessThan(bene.capi);
    // senza branco di lupi nel mese (fauna.ts: fattoreLupi 0) nessun capo è preso dai lupi
    const G = Greggi.iniziali(dati, [10, 10], 11);
    const p = G.greggi.find((g) => g.specie === "pecora")!;
    G.impostaZona(p.id, quadrato(0, 0, 599)); G.impostaStazzo(p.id, [10, 10], 0);
    let lupi = 0;
    for (let m = 3; m < 9; m++) lupi += G.passoMese(m, t, () => 0, undefined, undefined, () => 0).mortiLupi;
    expect(lupi).toBe(0);
  });

  it("pastori voluti (Varrone ~1 ogni 80-100 pecore) e fienagione solo a fine primavera", () => {
    const G = Greggi.iniziali(dati, [10, 10], 1);
    const p = G.greggi.find((g) => g.specie === "pecora")!; // 120 capi
    expect(G.pastoriVoluti(p)).toBe(2);
    expect(G.fienagione(5, 2, 4).kg).toBe(1500);   // giugno: 4 giornate = 1 ha
    expect(G.fienagione(9, 2, 40).kg).toBe(0);     // ottobre: niente
    expect(G.fienoDopoMese(1000, true)).toBeGreaterThan(G.fienoDopoMese(1000, false));
  });

  it("salvataggi vecchi senza stazzo: regola spenta, nessun lupo", () => {
    const G = Greggi.iniziali(dati, [10, 10], 3);
    const o = JSON.parse(JSON.stringify(G.serializza()));
    for (const g of o.greggi) delete g.stazzoCapi;
    const H = Greggi.deserializza(o, dati);
    expect(H.greggi.every((g) => g.stazzoCapi === -1 && H.fuoriStazzo(g) === 0)).toBe(true);
  });
  it("i cani tagliano i lupi e i dispersi, fanno cuccioli in aprile e mangiano avanzi", () => {
    const n = 600, t: TerrenoPascolo = { n, veg: new Uint8Array(n * n).fill(1), acquaMm: new Uint16Array(n * n) };
    const prova = (cani: number) => {
      const G = Greggi.iniziali(dati, [10, 10], 5);
      const p = G.greggi.find((g) => g.specie === "pecora")!;
      for (const g of G.greggi) g.cani = 0;
      G.impostaZona(p.id, quadrato(0, 0, 599)); G.impostaStazzo(p.id, [10, 10], 0); p.cani = cani;
      let lupi = 0, cibo = 0;
      for (let m = 3; m < 15; m++) { const e = G.passoMese(m % 12, t, () => 0); lupi += e.mortiLupi; cibo += e.ciboCaniKg; }
      return { lupi, cibo, cani: p.cani, caniVoluti: G.caniVoluti(p) };
    };
    const senza = prova(0), con = prova(4);
    expect(con.lupi).toBeLessThan(senza.lupi * 0.5);
    expect(senza.cibo).toBe(0); expect(con.cibo).toBeGreaterThan(0);
    expect(con.cani).toBeGreaterThan(4);                         // cuccioli di aprile
    expect(con.cani).toBeLessThanOrEqual(Math.ceil(con.caniVoluti * 1.5));
  });
});
