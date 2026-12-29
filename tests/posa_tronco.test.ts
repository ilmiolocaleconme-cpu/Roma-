import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { posaTronco, verificaPosa, TOLLERANZE } from "../src/core/posaTronco";
import { quotaSuperficie } from "../src/core/superficie";

// terreno vero del gioco (palatino_base, 2 m di cella, con micro-rilievo)
const bin = readFileSync("data/terrain/palatino_base.bin");
const grid = expandBase(parseBase(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)), 200);
const cellM = grid.cellCm / 100, half = (grid.size * cellM) / 2;
const G = { size: grid.size, cellCm: grid.cellCm, height: grid.height };
const quota = (x: number, z: number) => quotaSuperficie(G, (x + half) / cellM, (half - z) / cellM);
const asciutto = (x: number, z: number) => grid.water[Math.floor((half - z) / cellM) * grid.size + Math.floor((x + half) / cellM)] === 0;
const pendenza = (x: number, z: number) => Math.hypot(quota(x + 1, z) - quota(x - 1, z), quota(x, z + 1) - quota(x, z - 1)) / 2;

function prng(seme: number) {
  let s = seme >>> 0;
  return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
}
const TOL = 1e-6;
const fermo = { cerca: false } as const;

describe("appoggio del tronco: affondo zero e tolleranze esplicite", () => {
  it("affondo zero di default: su piano il tronco sta alla quota del terreno, distanza 0, penetrazione 0", () => {
    const p = posaTronco(() => 1.5, [0, 0], [3.2, 0], 0.09, fermo);
    expect(p.p[1]).toBeCloseTo(1.59, 6);
    expect(p.q[1]).toBeCloseTo(1.59, 6);
    expect(p.distanza).toBeLessThan(TOL);
    expect(p.penetrazione).toBe(0);
    expect(p.accettato).toBe(true);
    expect(TOLLERANZE.penetrazioneMax).toBe(0);
  });

  it("il tronco su pendenza lineare lungo l'asse è inclinato come il terreno e tocca su tutta la lunghezza", () => {
    for (const g of [0.05, 0.15, 0.3, 0.6, 1.2]) {
      const p = posaTronco((x) => g * x, [-1.6, 0], [1.6, 0], 0.09, fermo);
      expect(Math.abs(p.pendenza - g)).toBeLessThan(1e-3);
      expect(p.distanza).toBeLessThan(TOL);
      expect(p.accettato).toBe(true);
    }
  });

  it("le tolleranze sono parametri: con distanzaMax più stretta lo stesso gradino viene rifiutato", () => {
    const gradino = (x: number) => (x > 0.1 ? 0.03 : 0); // 3 cm sotto un lato del tronco
    const largo = posaTronco(gradino, [-1.6, 0], [1.6, 0], 0.09, { cerca: false, distanzaMax: 0.05 });
    const stretto = posaTronco(gradino, [-1.6, 0], [1.6, 0], 0.09, { cerca: false, distanzaMax: 0.001 });
    expect(largo.accettato).toBe(true);
    expect(stretto.accettato).toBe(false);
  });

  it("penetrazione: il solver non affonda mai il tronco, anche con tolleranza di penetrazione", () => {
    const gobba = (x: number, z: number) => 0.2 * Math.exp(-((x * x + z * z) / 0.1));
    const p = posaTronco(gobba, [-1.6, 0], [1.6, 0], 0.09, { cerca: true, penetrazioneMax: 0.04 });
    expect(p.penetrazione).toBe(0);
  });
});

describe("rifiuto degli appoggi instabili", () => {
  it("un tronco che tocca solo a monte di una pendenza trasversale rotola: rifiutato", () => {
    // pendenza lungo x; il tronco è lungo z, quindi attraversa la linea di massima pendenza
    const trasversale = (x: number) => 0.3 * x;
    const p = posaTronco(trasversale, [0, -1.6], [0, 1.6], 0.09, { cerca: false });
    expect(p.appoggio).toBe(false);
    expect(p.accettato).toBe(false);
  });

  it("un tronco in equilibrio su un solo colmo non ha appoggio su entrambi i lati: rifiutato", () => {
    const colmo = (x: number, z: number) => 0.5 * Math.exp(-(z * z) / 0.02) * Math.exp(-(x * x) / 4);
    const p = posaTronco(colmo, [0, -1.6], [0, 1.6], 0.09, { cerca: false });
    expect(p.accettato).toBe(false);
  });

  it("su terreno del gioco: mai penetrazione, e nessun tronco accettato senza appoggio bilaterale", () => {
    const r = prng(42);
    let n = 0, accettati = 0, penetrazioniMax = 0, senzaAppoggioAccettato = 0;
    const distanze: number[] = [];
    while (n < 60) {
      const x = (r() - 0.5) * half * 1.6, z = (r() - 0.5) * half * 1.6;
      if (!asciutto(x, z)) continue;
      const pe = pendenza(x, z); if (pe > 0.6) continue;
      n++;
      const ang = r() * Math.PI * 2, dx = Math.cos(ang) * 1.6, dz = Math.sin(ang) * 1.6;
      const p = posaTronco(quota, [x - dx, z - dz], [x + dx, z + dz], 0.09);
      penetrazioniMax = Math.max(penetrazioniMax, p.penetrazione);
      if (p.accettato) { accettati++; if (!(p.contattiSx > 0 && p.contattiDx > 0)) senzaAppoggioAccettato++; }
      distanze.push(p.distanza);
    }
    distanze.sort((a, b) => a - b);
    console.log(`TERRENO DI GIOCO, 60 tronchi da 3,2 m, pendenza fino al 60%: accettati ${accettati}/60, distanza mediana ${(distanze[30] * 100).toFixed(1)} cm, distanza al 90° ${(distanze[54] * 100).toFixed(1)} cm, penetrazione massima ${(penetrazioniMax * 100).toFixed(1)} cm`);
    expect(penetrazioniMax).toBe(0);
    expect(senzaAppoggioAccettato).toBe(0);
  });
});

describe("lunghezze, diametri e pendenze", () => {
  it("per ogni lunghezza e diametro su pendenza lineare lungo l'asse, nessuna penetrazione", () => {
    for (const L of [2, 3.2, 5]) for (const R of [0.09, 0.14]) for (const g of [0, 0.3, 0.6, 1.2]) {
      const p = posaTronco((x) => g * x, [-L / 2, 0], [L / 2, 0], R, fermo);
      expect(p.penetrazione).toBe(0);
      expect(p.accettato).toBe(true);
    }
  });
});

describe("verifica di una posa già fatta", () => {
  it("un tronco posato sul piano è ancora accettato; uno rialzato di 5 cm dal terreno ha distanza", () => {
    const p = posaTronco(() => 0, [0, 0], [3.2, 0], 0.09, fermo);
    const ok = verificaPosa(() => 0, p.p, p.q, 0.09);
    expect(ok.accettato).toBe(true);
    const alto = verificaPosa(() => 0, [p.p[0], p.p[1] + 0.05, p.p[2]], [p.q[0], p.q[1] + 0.05, p.q[2]], 0.09);
    expect(alto.distanza).toBeCloseTo(0.05, 3);
    expect(alto.accettato).toBe(false);
  });
});
