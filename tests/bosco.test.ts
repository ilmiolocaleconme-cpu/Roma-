import { describe, it, expect } from "vitest";
import { Bosco, daVegetazione, creaAdatta, VEG, type DatiBosco, type TerrenoBosco } from "../src/core/bosco";
import datiJson from "../data/bosco/specie_eta_regia.json";

const dati = datiJson as unknown as DatiBosco;
const sempre = () => true;
const anni = (b: Bosco, n: number, adatta: (c: number, s: number) => boolean = sempre) => { for (let m = 0; m < n * 12; m++) b.passoMese(m % 12, adatta); };

describe("bosco", () => {
  it("è deterministico: stesso seme, stesso bosco", () => {
    const mk = () => { const b = new Bosco(20, 20, dati, 42); b.imposta(210, b.idSpecie("quercia"), { adulti: 3 }); b.imposta(50, b.idSpecie("salice"), { adulti: 4 }); anni(b, 15); return b; };
    expect(mk().impronta()).toBe(mk().impronta());
  });

  it("le piantine crescono fino ad alberi adulti", () => {
    const b = new Bosco(4, 4, dati, 1);
    const q = b.idSpecie("quercia");
    expect(b.piantaArea([5], q, 20)).toBe(20);
    anni(b, 80);
    expect(b.conta[2][5] + b.conta[3][5]).toBeGreaterThan(0);
    expect(b.spazioUsato(5)).toBeLessThanOrEqual(dati.specie[q].maxPerCella + 1);
  });

  it("il taglio dà legna dura e da ardere, lascia ceppi che ricacciano in primavera", () => {
    const b = new Bosco(4, 4, dati, 3);
    const q = b.idSpecie("quercia");
    b.imposta(0, q, { adulti: 3 });
    const r = b.taglia([0], 10_000);
    expect(r.fusti).toBe(3);
    expect(r.duro + r.ardere).toBe(3 * 1500);
    expect(r.ardere).toBe(3 * Math.round(1500 * dati.quotaRamiArdere));
    expect(b.ceppi[0]).toBe(3);
    for (let m = 0; m <= dati.meseRicaccio; m++) b.passoMese(m, sempre);
    expect(b.conta[1][0]).toBeGreaterThan(0); // polloni
  });

  it("si ferma ai kg chiesti e non tocca i giovani se non richiesto", () => {
    const b = new Bosco(4, 4, dati, 3);
    const s = b.idSpecie("pioppo");
    b.imposta(0, s, { adulti: 3, giovani: 5 });
    const r = b.taglia([0], 1000);
    expect(r.fusti).toBe(1);
    expect(r.tenero).toBeGreaterThan(0);
    b.taglia([0], 1e9);
    expect(b.conta[1][0]).toBe(5);
  });

  it("il canneto tagliato ricresce l'anno dopo", () => {
    const b = new Bosco(4, 4, dati, 5);
    const c = b.idSpecie("canna_palustre");
    b.imposta(0, c, { adulti: 40 });
    const r = b.taglia([0], 1e9);
    expect(r.canne).toBe(160);
    expect(b.conta[2][0]).toBe(0);
    anni(b, 1);
    expect(b.conta[2][0]).toBeGreaterThan(25);
  });

  it("la semina naturale va solo dove la specie può vivere", () => {
    const b = new Bosco(10, 10, dati, 9);
    const s = b.idSpecie("salice");
    b.imposta(55, s, { adulti: 4 });
    const riva = (c: number) => c % 10 === 5; // solo la colonna x = 5
    anni(b, 5, riva);
    let fuori = 0, dentro = 0;
    for (let c = 0; c < 100; c++) if (b.spazioUsato(c) > 0) { if (riva(c)) dentro++; else fuori++; }
    expect(fuori).toBe(0);
    expect(dentro).toBeGreaterThan(1);
  });

  it("l'albero piantato resta nel punto esatto e cresce per fasi", () => {
    const b = new Bosco(10, 10, dati, 1);
    const f = b.idSpecie("fico");
    const id = b.piantaAlbero(1234, 5678, f);
    const a = b.piantati.find((x) => x.id === id)!;
    expect([a.xCm, a.yCm]).toEqual([1234, 5678]);
    expect(b.fasePiantato(a)).toBe("piantina");
    anni(b, 16);
    expect(b.fasePiantato(a)).toBe("adulto");
    const r = b.taglia([b.cellaDi(1234, 5678)], 1e9);
    expect(r.fusti).toBe(1);
    expect(b.fasePiantato(a)).toBe("ceppo");
  });

  it("l'area disegnata prende le celle col centro dentro", () => {
    const b = new Bosco(10, 10, dati, 1);
    expect(b.celleInPoligono([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 20 }, { x: 0, y: 20 }]).length).toBe(6);
    // quadrilatero storto come un campo con gli angoli spostati
    expect(b.celleInPoligono([{ x: 0, y: 0 }, { x: 40, y: 5 }, { x: 35, y: 30 }, { x: 5, y: 25 }]).length).toBeGreaterThan(6);
  });

  it("salva e ricarica senza cambiare nulla, anche il futuro", () => {
    const b = new Bosco(12, 12, dati, 77);
    b.imposta(30, b.idSpecie("leccio"), { adulti: 4, giovani: 2 }); b.imposta(80, b.idSpecie("tifa"), { adulti: 30 });
    b.piantaAlbero(500, 700, b.idSpecie("olmo"));
    anni(b, 3);
    const c = Bosco.deserializza(JSON.parse(JSON.stringify(b.serializza())), dati);
    expect(c.impronta()).toBe(b.impronta());
    anni(b, 4); anni(c, 4);
    expect(c.impronta()).toBe(b.impronta());
  });

  it("il mese spezzato in parti dà lo stesso bosco del mese intero", () => {
    const mk = () => { const b = new Bosco(30, 30, dati, 5); for (let c = 0; c < 900; c += 7) b.imposta(c, c % 11, { adulti: 2, giovani: 2, piantine: 3 }); return b; };
    const a = mk(), b = mk();
    for (let m = 0; m < 24; m++) { a.passoMese(m % 12, sempre); for (let p = 0; p < 6; p++) b.passoMeseParte(m % 12, sempre, p, 6); }
    expect(b.impronta()).toBe(a.impronta());
  });

  it("disboscare libera le celle per i campi e conta i ceppi da cavare", () => {
    const b = new Bosco(4, 4, dati, 2);
    b.imposta(0, b.idSpecie("quercia"), { adulti: 2, giovani: 3, piantine: 5 });
    b.ceppi[0] = 1;
    const r = b.disbosca([0]);
    expect(r.fusti).toBe(5);
    expect(r.ceppiCavati).toBe(6);
    expect(b.libera(0)).toBe(true);
  });

  it("il bosco iniziale segue il livello vegetazione e l'acqua", () => {
    // griglia fine 50×50 celle da 2 m = 100 m: metà sinistra bosco, destra prato, una colonna d'acqua a x = 25
    const n = 50;
    const veg = new Uint8Array(n * n), acqua = new Uint16Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      veg[y * n + x] = x < 20 ? VEG.bosco : VEG.prato;
      if (x === 25 || x === 26) acqua[y * n + x] = 300;
    }
    const t: TerrenoBosco = { n, cellCm: 200, veg, acquaMm: acqua };
    const b = daVegetazione(t, dati, 3);
    expect(b.nx).toBe(10);
    const nome = (c: number) => (b.specie[c] === 255 ? "" : dati.specie[b.specie[c]].id);
    expect(["quercia", "leccio", "olmo"]).toContain(nome(0));      // colle a sinistra
    expect(nome(8)).toBe("");                                        // prato a destra
    expect(["canna_palustre", "tifa"]).toContain(nome(5));          // la cella con l'acqua
    const adatta = creaAdatta(t, dati);
    expect(adatta(5, b.idSpecie("canna_palustre"))).toBe(true);
    expect(adatta(0, b.idSpecie("canna_palustre"))).toBe(false);
    expect(adatta(4, b.idSpecie("salice"))).toBe(true);             // accanto all'acqua
    expect(adatta(0, b.idSpecie("salice"))).toBe(false);
  });

  it("l'area disegnata a mano libera (forma concava, molti punti) prende solo le celle dentro", () => {
    const b = new Bosco(20, 20, dati, 1);
    // cerchio di raggio 50 m tracciato col dito: 64 punti
    const cerchio = Array.from({ length: 64 }, (_, i) => ({ x: 100 + 50 * Math.cos((i / 64) * 2 * Math.PI), y: 100 + 50 * Math.sin((i / 64) * 2 * Math.PI) }));
    const n = b.celleInPoligono(cerchio).length;
    expect(Math.abs(n - Math.PI * 25)).toBeLessThan(8); // ~78,5 celle da 100 m²
    // forma a L: la parte vuota dell'angolo resta fuori
    const L = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 60 }, { x: 0, y: 60 }];
    const celle = b.celleInPoligono(L);
    expect(celle.length).toBe(6 * 2 + 4 * 2);
    expect(celle).not.toContain(4 * 20 + 4); // cella (4,4) nell'angolo vuoto
  });
});
