import { describe, expect, it } from "vitest";
import { ETA_REGIA } from "../src/core/era";
import { Fuoco } from "../src/core/fuoco";

const D = ETA_REGIA.fuoco!;
/** incendio da un quadrato acceso 4×4 su combustibile uniforme: celle bruciate */
function incendio(mese: number, seme: number, comb: (c: number) => number = () => 900): { n: number; f: Fuoco } {
  const f = new Fuoco(200, 200, D, seme); f.nuovoGiorno(mese);
  for (let y = 98; y < 102; y++) for (let x = 98; x < 102; x++) f.accendi(y * 200 + x);
  let n = 0, passi = 0;
  while (f.inCorso() && passi < 500) { n += f.passo(mese, comb).length; if (++passi % 4 === 0) f.nuovoGiorno(mese); }
  return { n, f };
}
const mediana = (mese: number) => { const r = Array.from({ length: 15 }, (_, s) => incendio(mese, s + 1).n).sort((a, b) => a - b); return r[7]; };

describe("fuoco", () => {
  it("d'estate si allarga molto più che d'inverno", () => {
    const inverno = mediana(0), agosto = mediana(7);
    expect(inverno).toBeLessThan(24);
    expect(agosto).toBeGreaterThan(inverno * 2);
  });

  it("si ferma dove non c'è niente da bruciare (tagliafuoco)", () => {
    // striscia senza combustibile larga 3 celle a x = 104..106: il fuoco acceso a sinistra non la passa
    const { f } = incendio(7, 3, (c) => { const x = c % 200; return x >= 104 && x <= 106 ? 0 : 1000; });
    for (let c = 0; c < f.n; c++) if (c % 200 > 106) expect(f.cenere[c]).toBe(0);
  });

  it("stesso seme, stesso incendio; il salvataggio riparte identico", () => {
    expect(incendio(7, 9).f.impronta()).toBe(incendio(7, 9).f.impronta());
    const a = new Fuoco(100, 100, D, 4); a.nuovoGiorno(7);
    for (let c = 5040; c < 5044; c++) a.accendi(c);
    for (let k = 0; k < 3; k++) a.passo(7, () => 900);
    const b = Fuoco.deserializza(JSON.parse(JSON.stringify(a.serializza())), D);
    for (let k = 0; k < 20; k++) { a.passo(7, () => 900); b.passo(7, () => 900); }
    expect(b.impronta()).toBe(a.impronta());
  });
});
