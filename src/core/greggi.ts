// Greggi domestiche dell'età regia (DECISO utente 2026-12-11: si parte con greggi; 2026-12-14: "greggi vere nel gioco").
// Il nucleo tiene solo conteggi interi per gregge (adulti, giovani), la zona di pascolo disegnata a mano, il recinto e
// lo stato (al pascolo o al recinto). Le posizioni dei singoli capi NON stanno qui: le calcola il worker per il disegno
// (src/sim/greggi_moto.ts), senza salvataggio né impronta, come la folla.
// Passo mensile spezzabile su più tick (passoMeseParte), deterministico con Rng. Tutti i numeri sono in
// data/greggi/eta_regia.json e sono [Ipotesi] da bilanciare.
import { Rng } from "./rng";
import { fnv1a, hex } from "./hash";
import { poligonoInCelle, type Poligono } from "./poligono";

export type SpecieGregge = "pecora" | "capra" | "maiale" | "bue" | "asino" | "cavallo";
export const SPECIE_GREGGE: SpecieGregge[] = ["pecora", "capra", "maiale", "bue"];

export interface DatiSpecieGregge {
  pascoloKgGiorno: number;                                // sostanza secca per adulto (i giovani mangiano metà)
  nascite: { mesi: number[]; perAdultoAnno: number };
  mortiAnnue: number; mortiGiovaniAnnue: number; mesiDaGiovane: number;
  latte?: { mesi: number[]; litriGiorno: number };        // per adulto (metà femmine in lattazione già compresa nel numero)
  lana?: { mese: number; kgCapo: number };
  letameKgGiorno: number;
  velocitaMs: number; raggioM: number;                    // solo per il disegno (src/sim/greggi_moto.ts)
}
export interface DatiGreggi {
  pascoloKgHaGiorno: number[];                            // 12 mesi
  /** mesi in cui le greggi mangiano anche fuori dal pascolo assegnato, e parte del bisogno che chiedono al pascolo (0..1, sopra 0) */
  estateLibera?: { mesi: number[]; quotaPascolo: number };
  mesiMagri?: number[];                                   // mesi su cui si misurano i pascoli di partenza (senza: media dell'anno)
  mesiFieno: number[];                                    // mesi in cui l'erba non basta e si chiede fieno (si pascola lo stesso)
  specie: Record<SpecieGregge, DatiSpecieGregge>;
  fameMortiMese: number;
  pastori: { capiPerPastore: Record<SpecieGregge, number>; perditeSenzaPastori: number; lupiMeseFuoriStazzo: Record<SpecieGregge, number> };
  cani: { perPastore: number; valePastore: number; aiutoPastore?: number; lupiTagliati: number; mortiAnnue: number; cuccioliPerCoppiaAnno: number; mesiCucciolo: number; ciboKgGiorno: number; inizioPerGregge: number };
  fienagione: { mesi: number[]; kgHa: number; giornateHa: number; perditaMeseScoperto: number; perditaMeseFienile: number };
  inizio: { specie: SpecieGregge; adulti: number; giovani: number }[];
}

/** strato vegetazione della griglia (come in bosco.ts) */
const VEG = { prato: 1, macchia: 2, bosco: 3 };
/** dove trova da mangiare ogni specie: prato per tutti, macchia per le capre, bosco (ghiande) per i maiali */
const VEG_PASCOLO: Record<SpecieGregge, number[]> = {
  pecora: [VEG.prato], capra: [VEG.prato, VEG.macchia], maiale: [VEG.prato, VEG.bosco], bue: [VEG.prato],
  asino: [VEG.prato, VEG.macchia], cavallo: [VEG.prato],
};
/** dove si mettono i pascoli di partenza: chi può vivere di macchia o ghiande lascia il prato agli altri e ai campi [Ipotesi] */
export const VEG_PASCOLO_INIZIO: Record<SpecieGregge, number[]> = {
  pecora: [VEG.prato], capra: [VEG.macchia], maiale: [VEG.bosco], bue: [VEG.prato], asino: [VEG.macchia], cavallo: [VEG.prato],
};
const HA_CELLA = 0.0004; // 2 m × 2 m

export interface TerrenoPascolo { n: number; veg: Uint8Array; acquaMm: Uint16Array }

export interface Gregge {
  id: number;
  specie: SpecieGregge;
  adulti: number;
  giovani: number;
  zona: Poligono | null;     // pascolo disegnato dal giocatore (celle 2 m)
  recinto: [number, number]; // cella dello stazzo (dove i capi dormono)
  cani: number;              // cani da pastore del gregge (adulti); 0 = nessuno
  stazzoCapi: number;        // capi che lo stazzo contiene; gli altri dormono fuori (lupi). -1 = regola spenta (salvataggi vecchi)
  alPascolo: boolean;        // per il disegno: dove stanno i capi questo mese
  /** metri dall'acqua (-1 = non ce n'è) e quanto rendono latte e nascite (World.abbevera); assenti = non ancora misurata */
  acquaM?: number; quotaAcqua?: number;
  quotaCibo: number;         // 0..1 del fabbisogno coperto nell'ultimo mese (per avvisi e pannelli)
}

/** prodotti del mese, kg (latte in litri ≈ kg) */
export interface ProdottiGreggi { latte: number; lana: number; letame: number; carne: number }
export interface EsitoMeseGreggi { prodotti: ProdottiGreggi; nati: number; morti: number; mortiDiFame: number; mortiLupi: number; ciboCaniKg: number; fienoUsatoKg: number;
  /** pelli fresche (kg) dei capi macellati e dei morti di morte naturale; quelli presi dai lupi non ne danno */
  pelli: { bovine: number; ovine: number } }

const KG_CARNE: Record<SpecieGregge, number> = { pecora: 18, capra: 16, maiale: 45, bue: 180, asino: 70, cavallo: 120 }; // [Ipotesi] resa in carne di un adulto

/** kg di pelle fresca per adulto [Ipotesi]; le grandi vanno alla concia lunga, le piccole a quella corta */
const KG_PELLE: Record<SpecieGregge, number> = { pecora: 3, capra: 3, maiale: 4, bue: 30, asino: 12, cavallo: 18 };
const PELLE_GRANDE: SpecieGregge[] = ["bue", "asino", "cavallo"];

/** capi grandi tenuti anche in stalla: hanno fieno ogni volta che l'erba non basta, anche d'estate (allevamento, utente 2026-12-22) [Ipotesi] */
export const FIENO_TUTTO_ANNO: string[] = ["cavallo", "bue", "asino"];

export class Greggi {
  readonly greggi: Gregge[] = [];
  readonly rng: Rng;
  private prossimoId = 1;
  /** esito del mese in corso, accumulato dalle parti */
  private esito: EsitoMeseGreggi = vuoto();

  constructor(readonly dati: DatiGreggi, seme: number) { this.rng = new Rng(seme ^ 0x67e66); }

  /** greggi di partenza, tutte nello stesso recinto e senza zona (la disegna il giocatore) */
  static iniziali(dati: DatiGreggi, recinto: [number, number], seme: number): Greggi {
    const g = new Greggi(dati, seme);
    // [Ipotesi] il villaggio del 753 ha già i suoi stazzi: all'inizio dormono tutti al riparo
    for (const i of dati.inizio) {
      const x = g.aggiungi(i.specie, i.adulti, i.giovani, recinto);
      x.stazzoCapi = i.adulti + i.giovani;
      x.cani = dati.cani.inizioPerGregge; // [Ipotesi] ogni gregge di partenza ha i suoi cani
    }
    return g;
  }

  aggiungi(specie: SpecieGregge, adulti: number, giovani: number, recinto: [number, number]): Gregge {
    const g: Gregge = { id: this.prossimoId++, specie, adulti, giovani, zona: null, recinto: [recinto[0], recinto[1]], cani: 0, stazzoCapi: 0, alPascolo: false, quotaCibo: 1 };
    this.greggi.push(g);
    return g;
  }

  trova(id: number): Gregge | undefined { return this.greggi.find((g) => g.id === id); }

  /** il giocatore disegna (o toglie, con null) la zona di pascolo di un gregge */
  impostaZona(id: number, zona: Poligono | null) { const g = this.trova(id); if (g) g.zona = zona ? zona.map(([x, y]) => [x, y] as [number, number]) : null; }
  impostaRecinto(id: number, cella: [number, number]) { const g = this.trova(id); if (g) g.recinto = [cella[0], cella[1]]; }
  /** stazzo del gregge (edificio posato dal giocatore): cella e quanti capi contiene; capi 0 = nessuno stazzo */
  impostaStazzo(id: number, cella: [number, number], capi: number) { const g = this.trova(id); if (g) { g.recinto = [cella[0], cella[1]]; g.stazzoCapi = Math.max(0, Math.floor(capi)); } }

  /** pastori che il gregge vuole (Varrone per le pecore, il resto [Ipotesi]) */
  pastoriVoluti(g: Gregge): number {
    const capi = g.adulti + g.giovani;
    return capi > 0 ? Math.ceil(capi / this.dati.pastori.capiPerPastore[g.specie]) : 0;
  }
  /** cani voluti dal gregge: perPastore per ogni pastore che il gregge vuole */
  caniVoluti(g: Gregge): number { return this.pastoriVoluti(g) * this.dati.cani.perPastore; }
  /** sposta cani fra due greggi (il giocatore li assegna); restituisce quanti ne ha spostati */
  spostaCani(da: number, a: number, n: number): number {
    const A = this.trova(da), B = this.trova(a); if (!A || !B || da === a) return 0;
    const k = Math.max(0, Math.min(A.cani, Math.floor(n))); A.cani -= k; B.cani += k; return k;
  }
  /** capi che dormono fuori dallo stazzo (preda dei lupi) */
  fuoriStazzo(g: Gregge): number { return g.stazzoCapi < 0 ? 0 : Math.max(0, g.adulti + g.giovani - g.stazzoCapi); }

  /** macellare n adulti: carne subito nei prodotti del mese in corso (il giocatore decide) */
  macella(id: number, n: number): number {
    const g = this.trova(id); if (!g) return 0;
    const k = Math.max(0, Math.min(g.adulti, Math.floor(n)));
    g.adulti -= k;
    const kg = k * KG_CARNE[g.specie];
    this.esito.prodotti.carne += kg;
    this.pelli(g.specie, k);
    return kg;
  }
  private pelli(sp: SpecieGregge, capi: number) { if (capi > 0) this.esito.pelli[PELLE_GRANDE.includes(sp) ? "bovine" : "ovine"] += capi * KG_PELLE[sp]; }

  totale(specie?: SpecieGregge): number {
    let n = 0; for (const g of this.greggi) if (!specie || g.specie === specie) n += g.adulti + g.giovani;
    return n;
  }

  /** ettari della zona dove la specie trova da mangiare (prato, macchia, bosco secondo la specie; niente acqua) */
  ettariPascolo(g: Gregge, t: TerrenoPascolo): number {
    if (!g.zona) return 0;
    const ok = VEG_PASCOLO[g.specie];
    let n = 0;
    for (const c of poligonoInCelle(g.zona, t.n)) if (t.acquaMm[c] < 50 && ok.includes(t.veg[c])) n++;
    return n * HA_CELLA;
  }

  /**
   * una parte del mese (parte 0..parti-1): ogni parte fa i greggi con indice ≡ parte (mod parti).
   * L'esito si accumula; lo restituisce (e azzera) passoMeseFine. fienoKg: fieno dato a ciascun gregge al recinto
   * (oggi nessuna scorta di fieno: 0); pastori: pastori al lavoro nel mese per gregge (riducono le perdite).
   */
  passoMeseParte(mese: number, t: TerrenoPascolo, parte: number, parti: number, pastori: (g: Gregge) => number = () => 0, fienoKg: (g: Gregge, kg: number) => number = () => 0, extraKg: (g: Gregge) => number = () => 0, fattoreLupi: (g: Gregge) => number = () => 1) {
    const D = this.dati, e = this.esito;
    for (let i = parte; i < this.greggi.length; i += parti) {
      const g = this.greggi[i], s = D.specie[g.specie];
      const capi = g.adulti + g.giovani;
      if (!capi) { g.quotaCibo = 1; continue; }
      const fabbisogno = this.fabbisognoKg(g, mese, extraKg(g));
      // d'inverno nel Lazio si pascola: l'erba cresce poco (pascoloKgHaGiorno basso), il fieno integra se c'è
      const inverno = D.mesiFieno.includes(mese);
      const ha = this.ettariPascolo(g, t);
      const erba = ha * D.pascoloKgHaGiorno[mese] * 30;
      const mancaErba = Math.max(0, fabbisogno - erba);
      const fieno = mancaErba > 0 && (inverno || erba === 0 || FIENO_TUTTO_ANNO.includes(g.specie)) ? Math.max(0, Math.min(mancaErba, fienoKg(g, mancaErba))) : 0;
      e.fienoUsatoKg += fieno;
      const quota = Math.min(1, (erba + fieno) / fabbisogno);
      g.quotaCibo = quota;
      g.alPascolo = ha > 0 && erba > 0;
      // morti: naturali (più alte con pochi pastori: dispersi, furti) + fame + lupi su chi dorme fuori dallo stazzo
      // i cani contano come mezzo pastore contro i dispersi e tagliano le prede dei lupi
      const C = D.cani, cv = this.caniVoluti(g), quotaCani = cv > 0 ? Math.min(1, g.cani / cv) : 1;
      // DECISO utente 2026-12-15: i cani aiutano il pastore, non lo sostituiscono. Senza pastori il gregge è scoperto;
      // ogni pastore coi suoi cani (fino a perPastore) custodisce di più: ×(1 + aiutoPastore) con tutti i cani [Ipotesi]
      const np = pastori(g), aiuto = np > 0 ? (C.aiutoPastore ?? 0.33) * Math.min(1, g.cani / (np * C.perPastore)) : 0;
      const voluti = this.pastoriVoluti(g), copertura = voluti > 0 ? Math.min(1, (np * (1 + aiuto)) / voluti) : 1;
      const cura = 1 + D.pastori.perditeSenzaPastori * (1 - copertura);
      const fame = (1 - quota) * D.fameMortiMese;
      const fuori = this.fuoriStazzo(g);
      const lupi = capi > 0 ? (fuori / capi) * D.pastori.lupiMeseFuoriStazzo[g.specie] * (1.5 - 0.5 * copertura) * (1 - C.lupiTagliati * quotaCani) * Math.max(0, fattoreLupi(g)) : 0; // fattoreLupi: branco presente (fauna.ts), media 1
      const mortiA = this.intero(g.adulti * ((s.mortiAnnue / 12) * cura + fame + lupi));
      const mortiG = this.intero(g.giovani * ((s.mortiGiovaniAnnue / 12) * cura + fame * 1.5 + lupi * 1.5));
      const mortiFame = this.intero((g.adulti + g.giovani) * fame);
      const mortiLupi = this.intero((g.adulti + g.giovani) * lupi);
      this.pelli(g.specie, Math.max(0, Math.min(g.adulti, mortiA) - mortiLupi)); // solo gli adulti
      g.adulti -= Math.min(g.adulti, mortiA); g.giovani -= Math.min(g.giovani, mortiG);
      e.morti += mortiA + mortiG; e.mortiDiFame += Math.min(mortiFame, mortiA + mortiG);
      e.mortiLupi += Math.min(mortiLupi, mortiA + mortiG - Math.min(mortiFame, mortiA + mortiG));
      // cani: muoiono, e una coppia fa cuccioli in primavera fino ai cani voluti (+50%); mangiano avanzi del villaggio
      if (g.cani > 0) {
        const mc = this.intero(g.cani * (C.mortiAnnue / 12)); g.cani -= Math.min(g.cani, mc);
        if (mese === 3 && g.cani >= 2) {
          const tetto = Math.ceil(Math.max(2, cv) * 1.5);
          g.cani = Math.min(tetto, g.cani + this.intero((g.cani / 2) * C.cuccioliPerCoppiaAnno * 0.5)); // metà dei cuccioli arriva all'età adulta
        }
        e.ciboCaniKg += Math.round(g.cani * C.ciboKgGiorno * 30);
      }
      // i giovani crescono
      const crescono = this.intero(g.giovani / s.mesiDaGiovane);
      g.giovani -= crescono; g.adulti += crescono;
      // nascite nei mesi giusti, ridotte dalla fame
      // servono almeno un maschio e una femmina adulti: con un solo capo non nasce nessuno (conto per sessi non tenuto [semplificazione])
      if (s.nascite.mesi.includes(mese) && g.adulti >= 2) {
        const nati = this.intero((g.adulti * s.nascite.perAdultoAnno / s.nascite.mesi.length) * quota * (g.quotaAcqua ?? 1));
        g.giovani += nati; e.nati += nati;
      }
      // prodotti
      if (s.latte && s.latte.mesi.includes(mese)) e.prodotti.latte += Math.round(g.adulti * s.latte.litriGiorno * 30 * quota * (g.quotaAcqua ?? 1));
      if (s.lana && s.lana.mese === mese) e.prodotti.lana += Math.round(g.adulti * s.lana.kgCapo);
      e.prodotti.letame += Math.round((g.adulti + g.giovani * 0.5) * s.letameKgGiorno * 30);
    }
  }

  /** chiude il mese: restituisce l'esito accumulato (compresa la carne dei capi macellati) e lo azzera */
  passoMeseFine(): EsitoMeseGreggi { const e = this.esito; this.esito = vuoto(); return e; }

  /** kg che il gregge chiede al suo pascolo (e poi al fieno) nel mese; d'estate meno, perché mangia anche altrove. extraKg: capi al lavoro */
  fabbisognoKg(g: Gregge, mese: number, extraKg = 0): number {
    const L = this.dati.estateLibera, quota = L?.mesi.includes(mese) ? L.quotaPascolo : 1;
    return ((g.adulti + g.giovani * 0.5) * this.dati.specie[g.specie].pascoloKgGiorno * 30 + Math.max(0, extraKg)) * quota;
  }

  /** mese intero in un colpo (test, simulatore) */
  passoMese(mese: number, t: TerrenoPascolo, pastori?: (g: Gregge) => number, fienoKg?: (g: Gregge, kg: number) => number, extraKg?: (g: Gregge) => number, fattoreLupi?: (g: Gregge) => number): EsitoMeseGreggi {
    this.passoMeseParte(mese, t, 0, 1, pastori, fienoKg, extraKg, fattoreLupi);
    return this.passoMeseFine();
  }

  /** arrotondamento casuale deterministico: 2,3 diventa 2 o 3 con probabilità 0,7 / 0,3 */
  private intero(x: number): number {
    const f = Math.floor(x);
    return f + (this.rng.int(1_000_000) < (x - f) * 1_000_000 ? 1 : 0);
  }

  // ---------- salvataggio ----------

  serializza(): object {
    return {
      v: 1, rng: this.rng.state, prossimoId: this.prossimoId,
      esito: this.esito,
      greggi: this.greggi.map((g) => ({ ...g, zona: g.zona ? g.zona.map((p) => [p[0], p[1]]) : null, recinto: [...g.recinto] })),
    };
  }

  static deserializza(o: any, dati: DatiGreggi): Greggi {
    if (o.v !== 1) throw new Error(`greggi: versione ${o.v} non supportata`);
    const g = new Greggi(dati, 1);
    g.rng.state = o.rng >>> 0; g.prossimoId = o.prossimoId; g.esito = { ...vuoto(), ...o.esito, prodotti: { ...vuoto().prodotti, ...o.esito?.prodotti }, pelli: { ...vuoto().pelli, ...o.esito?.pelli } };
    for (const x of o.greggi) g.greggi.push({ ...x, cani: x.cani ?? 0, stazzoCapi: x.stazzoCapi ?? -1, recinto: [x.recinto[0], x.recinto[1]], zona: x.zona ? x.zona.map((p: number[]) => [p[0], p[1]]) : null });
    return g;
  }

  // ---------- fienagione (il posto di lavoro lo tiene l'economia) ----------

  /** fieno secco (kg) da ha falciati con le giornate date, nei mesi della fienagione; 0 fuori stagione */
  fienagione(mese: number, ha: number, giornate: number): { kg: number; ha: number } {
    const F = this.dati.fienagione;
    if (!F.mesi.includes(mese) || ha <= 0) return { kg: 0, ha: 0 };
    const fatti = Math.min(ha, giornate / F.giornateHa);
    return { kg: Math.round(fatti * F.kgHa), ha: fatti };
  }
  /** fieno che resta dopo un mese in scorta, con o senza fienile */
  fienoDopoMese(kg: number, alCoperto: boolean): number {
    const F = this.dati.fienagione;
    return Math.round(kg * (1 - (alCoperto ? F.perditaMeseFienile : F.perditaMeseScoperto)));
  }

  impronta(): string {
    const v: number[] = [this.rng.state, this.prossimoId];
    for (const g of this.greggi) {
      v.push(g.id, SPECIE_GREGGE.indexOf(g.specie), g.adulti, g.giovani, g.recinto[0], g.recinto[1], g.alPascolo ? 1 : 0, Math.round(g.quotaCibo * 1000));
      if (g.stazzoCapi >= 0) v.push(0x57a2, g.stazzoCapi);
      if (g.acquaM !== undefined) v.push(0xacc, g.acquaM, Math.round((g.quotaAcqua ?? 1) * 1000)); // dalla versione 29
      if (g.cani > 0) v.push(0xca1, g.cani); // assente nei salvataggi vecchi: impronta invariata
      if (g.zona) for (const p of g.zona) v.push(p[0], p[1]); else v.push(-1);
    }
    const p = this.esito.prodotti;
    v.push(p.latte, p.lana, p.letame, p.carne, this.esito.nati, this.esito.morti);
    if (this.esito.pelli.bovine || this.esito.pelli.ovine) v.push(0x9e11, this.esito.pelli.bovine, this.esito.pelli.ovine);
    return hex(fnv1a([new Int32Array(v)]));
  }
}

function vuoto(): EsitoMeseGreggi {
  return { prodotti: { latte: 0, lana: 0, letame: 0, carne: 0 }, nati: 0, morti: 0, mortiDiFame: 0, mortiLupi: 0, ciboCaniKg: 0, fienoUsatoKg: 0, pelli: { bovine: 0, ovine: 0 } };
}
