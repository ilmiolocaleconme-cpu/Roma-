// Economia di base: famiglie aggregate, scorte (case + granaio comune), consumo di cibo e legna,
// nascite, morti e invecchiamento. Avanza a passi (giornate simboliche, ~30 per anno), separata
// dalla griglia dell'acqua: così il simulatore di bilanciamento può far girare 100 anni in pochi secondi.
// Nessun numero di gioco è scritto qui: arrivano tutti dal file dati dell'era (EconomiaDati).
import { Rng } from "./rng";
import { fnv1a } from "./hash";

export type Alimento = "farro" | "fave";
export const ALIMENTI: Alimento[] = ["farro", "fave"];
export type Gruppo = "uomini" | "donne" | "anziani" | "bambini";
export const GRUPPI: Gruppo[] = ["uomini", "donne", "anziani", "bambini"];

export interface EconomiaDati {
  passiPerAnno: number;
  giornoInizio: number; // giorno dell'anno (0 = 1 gennaio) in cui comincia la partita
  kcalGiorno: Record<Gruppo, number>;
  kcalKg: Record<Alimento, number>;
  quotaDieta: Record<Alimento, number>;
  legnaKgFamigliaGiorno: number[]; // per mese
  mesiFreddi: number[];
  tassiAnnui: {
    nascitePerDonna: number; morteBambini: number; morteAdulti: number; morteAnziani: number;
    bambiniDiventanoAdulti: number; adultiDiventanoAnziani: number;
  };
  fame: { morteExtraFragili: number; morteExtraAdulti: number; nasciteConFame: number };
  freddo: { morteExtraFragili: number; morteExtraAdulti: number };
  inizio: {
    famiglie: number; uomini: [number, number]; donne: [number, number]; anziani: [number, number]; bambini: [number, number];
    giorniDiCibo: number; giorniDiLegna: number; quotaNelleCase: number;
  };
}

export interface Scorte { farro: number; fave: number; legna: number } // kg interi
const RISORSE: (keyof Scorte)[] = ["farro", "fave", "legna"];

export interface Famiglia {
  id: number;
  uomini: number; donne: number; anziani: number; bambini: number;
  scorte: Scorte;
  /** esperienza per mestiere, 0..100 (usata dai posti di lavoro) */
  esperienza: Record<string, number>;
}

/** Cosa è successo in un passo: serve all'interfaccia e al simulatore di bilanciamento. */
export interface EsitoPasso {
  giorni: number;
  copertura: number; // 0..1 parte del fabbisogno di cibo coperta (tutta la comunità)
  freddo: boolean; // qualcuno senza legna in un mese freddo
  nati: number; morti: number; mortiFame: number; mortiFreddo: number;
}

const MESE_INIZIO = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const meseDi = (giorno: number) => { let m = 0; while (m < 11 && giorno >= MESE_INIZIO[m + 1]) m++; return m; };

export class Economia {
  famiglie: Famiglia[] = [];
  granaio: Scorte = { farro: 0, fave: 0, legna: 0 };
  passo = 0; // passi dall'inizio della partita
  rng: Rng;
  private nextId = 1;

  constructor(public dati: EconomiaDati, seed: number) {
    this.rng = new Rng(seed ^ 0x5eed);
  }

  /** Comunità iniziale: famiglie a caso negli intervalli dei dati, scorte per `giorniDiCibo` giorni. */
  static nuova(dati: EconomiaDati, seed: number): Economia {
    const e = new Economia(dati, seed);
    const I = dati.inizio, r = e.rng;
    const tra = ([a, b]: [number, number]) => a + r.int(b - a + 1);
    for (let k = 0; k < I.famiglie; k++)
      e.famiglie.push({ id: e.nextId++, uomini: tra(I.uomini), donne: tra(I.donne), anziani: tra(I.anziani), bambini: tra(I.bambini),
        scorte: { farro: 0, fave: 0, legna: 0 }, esperienza: {} });
    // scorte: una parte nelle case (in proporzione al fabbisogno di ogni famiglia), il resto nel granaio comune
    let totKcal = 0;
    const fab = e.famiglie.map((f) => { const k = e.kcalFamiglia(f); totKcal += k; return k; });
    for (const a of ALIMENTI) {
      const totKg = Math.round((totKcal * I.giorniDiCibo * dati.quotaDieta[a]) / dati.kcalKg[a]);
      let messo = 0;
      e.famiglie.forEach((f, i) => { const q = Math.floor((totKg * I.quotaNelleCase * fab[i]) / totKcal); f.scorte[a] = q; messo += q; });
      e.granaio[a] = totKg - messo;
    }
    const legnaMedia = dati.legnaKgFamigliaGiorno.reduce((s, v) => s + v, 0) / 12;
    const legnaTot = Math.round(legnaMedia * I.giorniDiLegna * e.famiglie.length);
    let messa = 0;
    for (const f of e.famiglie) { const q = Math.floor((legnaTot * I.quotaNelleCase) / e.famiglie.length); f.scorte.legna = q; messa += q; }
    e.granaio.legna = legnaTot - messa;
    return e;
  }

  // ---------- calendario ----------
  /** primo giorno (0..364) e numero di giorni del passo corrente */
  giorniPasso(p = this.passo): { giorno: number; giorni: number; anno: number } {
    const P = this.dati.passiPerAnno;
    // i passi iniziano dal giorno di inizio partita; ogni anno ha esattamente P passi che coprono 365 giorni
    const k = p % P, anno = Math.floor(p / P);
    const a = Math.floor((k * 365) / P), b = Math.floor(((k + 1) * 365) / P);
    return { giorno: (this.dati.giornoInizio + a) % 365, giorni: b - a, anno };
  }

  // ---------- conteggi ----------
  kcalFamiglia(f: Famiglia): number {
    const K = this.dati.kcalGiorno;
    return f.uomini * K.uomini + f.donne * K.donne + f.anziani * K.anziani + f.bambini * K.bambini;
  }
  popolazione(): number { let n = 0; for (const f of this.famiglie) n += f.uomini + f.donne + f.anziani + f.bambini; return n; }
  scorteTotali(): Scorte {
    const t = { ...this.granaio };
    for (const f of this.famiglie) for (const r of RISORSE) t[r] += f.scorte[r];
    return t;
  }

  // ---------- passo ----------
  /** Avanza di una giornata simbolica. */
  step(): EsitoPasso {
    const D = this.dati;
    const { giorno, giorni } = this.giorniPasso();
    const mese = meseDi(giorno);
    const frazioneAnno = giorni / 365;
    const esito: EsitoPasso = { giorni, copertura: 1, freddo: false, nati: 0, morti: 0, mortiFame: 0, mortiFreddo: 0 };
    let kcalChieste = 0, kcalAvute = 0;
    const freddoMese = D.mesiFreddi.includes(mese);

    for (const f of this.famiglie) {
      // cibo: ogni alimento nella sua quota della dieta; se manca, si sostituisce con l'altro; prima casa, poi granaio
      const chieste = this.kcalFamiglia(f) * giorni;
      let mancano = chieste;
      for (const a of ALIMENTI) mancano -= this.mangia(f, a, Math.round(chieste * D.quotaDieta[a]));
      for (const a of ALIMENTI) if (mancano > 0) mancano -= this.mangia(f, a, mancano);
      const avute = chieste - Math.max(0, mancano);
      kcalChieste += chieste; kcalAvute += avute;
      const cop = chieste > 0 ? avute / chieste : 1;
      // legna: cucina tutto l'anno, riscaldamento d'inverno
      const legnaChiesta = D.legnaKgFamigliaGiorno[mese] * giorni;
      const legnaAvuta = this.preleva(f, "legna", legnaChiesta);
      const alFreddo = freddoMese && legnaAvuta < legnaChiesta;
      if (alFreddo) esito.freddo = true;
      const coperturaLegna = legnaChiesta > 0 ? legnaAvuta / legnaChiesta : 1;
      this.demografia(f, cop, alFreddo ? 1 - coperturaLegna : 0, frazioneAnno, esito);
    }
    this.famiglie = this.famiglie.filter((f) => f.uomini + f.donne + f.anziani + f.bambini > 0);
    esito.copertura = kcalChieste > 0 ? kcalAvute / kcalChieste : 1;
    this.passo++;
    return esito;
  }

  /** consuma kcal di un alimento (casa, poi granaio); restituisce le kcal ottenute */
  private mangia(f: Famiglia, a: Alimento, kcal: number): number {
    if (kcal <= 0) return 0;
    const kg = Math.ceil(kcal / this.dati.kcalKg[a]);
    const preso = this.preleva(f, a, kg);
    return Math.min(kcal, preso * this.dati.kcalKg[a]);
  }

  private preleva(f: Famiglia, r: keyof Scorte, kg: number): number {
    const daCasa = Math.min(kg, f.scorte[r]);
    f.scorte[r] -= daCasa;
    const daGranaio = Math.min(kg - daCasa, this.granaio[r]);
    this.granaio[r] -= daGranaio;
    return daCasa + daGranaio;
  }

  /** quanti su n con probabilità annua `tasso` in questo passo: parte intera + resto tirato a sorte (deterministico) */
  private quanti(n: number, tasso: number, frazioneAnno: number): number {
    if (n <= 0 || tasso <= 0) return 0;
    const atteso = Math.min(n, n * tasso * frazioneAnno);
    const intero = Math.floor(atteso);
    return Math.min(n, intero + (this.rng.int(1_000_000) < Math.round((atteso - intero) * 1_000_000) ? 1 : 0));
  }

  private demografia(f: Famiglia, cop: number, senzaLegna: number, fa: number, esito: EsitoPasso) {
    const T = this.dati.tassiAnnui, F = this.dati.fame, C = this.dati.freddo;
    const fame = 1 - cop;
    // morti normali
    const mortiB = this.quanti(f.bambini, T.morteBambini, fa), mortiA = this.quanti(f.anziani, T.morteAnziani, fa);
    const mortiU = this.quanti(f.uomini, T.morteAdulti, fa), mortiD = this.quanti(f.donne, T.morteAdulti, fa);
    f.bambini -= mortiB; f.anziani -= mortiA; f.uomini -= mortiU; f.donne -= mortiD;
    esito.morti += mortiB + mortiA + mortiU + mortiD;
    // fame e freddo colpiscono prima i fragili (bambini e anziani)
    for (const [peso, fragili, adulti, chiave] of [
      [fame, F.morteExtraFragili, F.morteExtraAdulti, "mortiFame"],
      [senzaLegna, C.morteExtraFragili, C.morteExtraAdulti, "mortiFreddo"],
    ] as const) {
      if (peso <= 0) continue;
      const b = this.quanti(f.bambini, fragili * peso, fa), a = this.quanti(f.anziani, fragili * peso, fa);
      const u = this.quanti(f.uomini, adulti * peso, fa), d = this.quanti(f.donne, adulti * peso, fa);
      f.bambini -= b; f.anziani -= a; f.uomini -= u; f.donne -= d;
      const tot = b + a + u + d;
      esito.morti += tot; esito[chiave] += tot;
    }
    // invecchiamento
    const crescono = this.quanti(f.bambini, T.bambiniDiventanoAdulti, fa);
    f.bambini -= crescono;
    const maschi = Math.floor(crescono / 2) + (crescono % 2 === 1 && this.rng.int(2) === 0 ? 1 : 0);
    f.uomini += maschi; f.donne += crescono - maschi;
    const invU = this.quanti(f.uomini, T.adultiDiventanoAnziani, fa), invD = this.quanti(f.donne, T.adultiDiventanoAnziani, fa);
    f.uomini -= invU; f.donne -= invD; f.anziani += invU + invD;
    // nascite: con la fame calano
    const nati = this.quanti(f.donne, T.nascitePerDonna * (1 - fame * (1 - F.nasciteConFame)), fa);
    f.bambini += nati; esito.nati += nati;
  }

  // ---------- impronta e salvataggio ----------
  stateHash(): number {
    const v: number[] = [this.passo, this.rng.state, this.nextId, ...RISORSE.map((r) => this.granaio[r])];
    for (const f of this.famiglie) {
      v.push(f.id, f.uomini, f.donne, f.anziani, f.bambini, ...RISORSE.map((r) => f.scorte[r]));
      for (const k of Object.keys(f.esperienza).sort()) v.push(k.length, Math.round(f.esperienza[k] * 1000));
    }
    return fnv1a([new Float64Array(v)]);
  }

  toJSON(): EconomiaSalvata {
    return { passo: this.passo, rng: this.rng.state, nextId: this.nextId, granaio: { ...this.granaio },
      famiglie: this.famiglie.map((f) => ({ ...f, scorte: { ...f.scorte }, esperienza: { ...f.esperienza } })) };
  }

  static fromJSON(dati: EconomiaDati, s: EconomiaSalvata): Economia {
    const e = new Economia(dati, 0);
    const intero = (x: unknown) => { if (!Number.isInteger(x) || (x as number) < 0) throw new Error("Salvataggio economia non valido"); return x as number; };
    e.passo = intero(s.passo); e.rng.state = (s.rng >>> 0); e.nextId = intero(s.nextId);
    for (const r of RISORSE) e.granaio[r] = intero(s.granaio[r]);
    e.famiglie = s.famiglie.map((f) => ({
      id: intero(f.id), uomini: intero(f.uomini), donne: intero(f.donne), anziani: intero(f.anziani), bambini: intero(f.bambini),
      scorte: { farro: intero(f.scorte.farro), fave: intero(f.scorte.fave), legna: intero(f.scorte.legna) },
      esperienza: Object.fromEntries(Object.entries(f.esperienza ?? {}).map(([k, v]) => [k, Math.max(0, Math.min(100, Number(v) || 0))])),
    }));
    return e;
  }
}

export interface EconomiaSalvata {
  passo: number; rng: number; nextId: number; granaio: Scorte; famiglie: Famiglia[];
}
