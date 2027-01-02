// Compatibilità: un salvataggio di versione 29 (fatto prima dei sostegni sui pendii) deve aprirsi col codice di versione 30,
// con lo stesso stato, senza perdere campi, e ri-salvarsi come versione 30.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli } from "../src/core/ruscelli";
import { loadWorld, saveWorld, VERSIONE } from "../src/core/save";

const leggi = (n: string) => readFileSync(new URL(`../data/terrain/${n}`, import.meta.url));
const b = leggi("palatino_base.bin"), J = (n: string) => JSON.parse(leggi(n).toString());
const { grid, acque } = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), J("palatino_acque.json"), J("palatino_ruscelli.json"));
const BASE = "palatino_base_v3";
const v29 = () => JSON.parse(gunzipSync(readFileSync(new URL("./salvataggi/versione_29.json.gz", import.meta.url))).toString());

describe("salvataggio di versione 29 con codice di versione 30", () => {
  it("il codice è alla versione 30 e il salvataggio 29 si apre con lo stesso stato", () => {
    const s = v29();
    expect(VERSIONE).toBe(30);
    expect(s.versione).toBe(29);
    const w = loadWorld(s, grid, ETA_REGIA, BASE, acque);
    expect(w.stateHash()).toBe(s.improntaStato);
    expect(w.tick).toBe(s.tick);
  }, 120_000);

  it("nessun sostegno compare dal nulla: i vecchi edifici restano senza sostegno", () => {
    const w = loadWorld(v29(), grid, ETA_REGIA, BASE, acque);
    expect(w.edifici).toBeDefined();
    expect(w.edifici!.lista.every((e) => e.sostegno === undefined)).toBe(true);
  }, 120_000);

  it("ri-salvato diventa versione 30, conserva i campi e si ricarica con lo stesso stato", () => {
    const s = v29();
    const w = loadWorld(s, grid, ETA_REGIA, BASE, acque);
    const r = saveWorld(w, BASE) as unknown as Record<string, unknown>;
    expect(r.versione).toBe(30);
    // nessun campo di primo livello del vecchio salvataggio va perso
    expect(Object.keys(r)).toEqual(expect.arrayContaining(Object.keys(s)));
    const w2 = loadWorld(JSON.parse(JSON.stringify(r)), grid, ETA_REGIA, BASE, acque);
    expect(w2.stateHash()).toBe(w.stateHash());
    expect(w2.edifici!.lista.length).toBe(w.edifici!.lista.length);
    expect(JSON.stringify(w2.economia!.granaio)).toBe(JSON.stringify(w.economia!.granaio));
    expect(w2.economia!.famiglie.length).toBe(w.economia!.famiglie.length);
  }, 180_000);
});
