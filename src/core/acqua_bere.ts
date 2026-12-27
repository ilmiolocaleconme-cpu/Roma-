// Acqua da bere (richiesta utente 2026-12-27, passo 1 di docs/PASSAGGIO_ACQUA.md). Ogni famiglia va al punto più comodo e ne porta a casa
// il suo bisogno: strada, salita e attesa costano ore, e le ore oltre quelle già comprese nel lavoro di casa si tolgono dai campi.
// DECISO utente: la sete uccide solo se l'acqua manca del tutto per giorni.
// Qui niente World: i punti d'acqua li trova il mondo (World.puntiAcqua). Si calcola una volta per giornata visibile e si salva.

export type TipoPunto = "fonte" | "ruscello" | "tevere" | "pozzo" | "cisterna";
type SpecieBestia = "pecora" | "capra" | "maiale" | "bue" | "asino" | "cavallo";
export interface AcquaBereDati {
  bisogno: { persona: number; bestia: Record<SpecieBestia, number> };
  viaggio: { broccaL: number; salitaMh: number; maxM: number };
  casa: { oreDonna: number; oreAnziano: number; oreBambino: number; resaMinima: number; resaMassima: number };
  sete: { malusLavoro: number; mancaTutto: number; giorniMorte: number; morteExtraFragili: number; morteExtraAdulti: number };
  cisterna: { giorniScorta: number; riservaL: number; quotaAvviso: number };
  pozzo: { sottoFaldaCm: number; colonnaPienaCm: number; giorniPioggia: number; mmNormali: number; cmPerMm: number; scartoMinCm: number; scartoMaxCm: number; paludeM: number; qualitaPalude: number };
  rivestimento: { giornateCella: number; maxCelle: number };
  punti: Record<TipoPunto, { riempiMin: number; qualita: number }> & { codaMax: number; raccoltaCisterna: number; cambiaSeMeglio: number };
}

/** Un posto dove si prende acqua da bere. */
export interface PuntoAcqua {
  /** nome stabile: resta uguale finché il punto c'è ("tevere", "s:Fonte del Lupercale", "e12" = edificio 12) */
  chiave: string;
  tipo: TipoPunto; nome: string;
  litriGiorno: number;
  /** acqua peggiore del solito per quel tipo (pozzo vicino alla palude); assente = quella dei dati */
  qualita?: number;
  /** da una capanna: metri in linea d'aria e metri di salita al ritorno; null = non ci si arriva */
  strada(casa: { x: number; y: number }): { m: number; salitaM: number } | null;
}

interface Gente { id: number; uomini: number; donne: number; anziani: number; bambini: number }
export interface AcquaFamiglia {
  /** da dove la prende e quanti litri al giorno, dal punto principale in giù */
  prese: { chiave: string; litri: number }[];
  /** ore al giorno che ci mette la famiglia */
  ore: number;
  /** parte del bisogno portata a casa, 0..1 */
  copertura: number;
  /** giorni di fila senza acqua */
  giorniSenza: number;
}
export interface AcquaSalvata { famiglie: ({ id: number } & AcquaFamiglia)[] }

const persone = (f: Gente) => f.uomini + f.donne + f.anziani + f.bambini;
const mille = (x: number) => Math.round(x * 1000) / 1000;

export class AcquaBere {
  readonly famiglie = new Map<number, AcquaFamiglia>();
  constructor(readonly dati: AcquaBereDati, private via: { velocitaMh: number; fattorePercorso: number; oreLavoro: number }) {}

  /** litri al giorno presi da un punto, da tutte le famiglie insieme */
  presi(chiave: string): number { let n = 0; for (const f of this.famiglie.values()) for (const p of f.prese) if (p.chiave === chiave) n += p.litri; return n; }
  bisogno(f: Gente): number { return persone(f) * this.dati.bisogno.persona; }

  /** minuti per una brocca: andata, ritorno in salita e riempimento (senza coda); null = troppo lontano */
  minuti(p: PuntoAcqua, casa: { x: number; y: number }): number | null {
    const s = p.strada(casa), V = this.dati.viaggio; if (!s) return null;
    const m = s.m * this.via.fattorePercorso; if (m > V.maxM) return null;
    return (120 * m) / this.via.velocitaMh + (60 * Math.max(0, s.salitaM)) / V.salitaMh + this.dati.punti[p.tipo].riempiMin;
  }

  /**
   * Chi prende l'acqua dove, per i prossimi `giorni` (0 = solo sistemare, senza contare i giorni di sete).
   * Sceglie prima chi abita più vicino a un punto, poi a pari strada l'id più basso; quando un punto è finito si passa al successivo.
   */
  passo(gente: readonly Gente[], casaDi: (id: number) => { x: number; y: number }, punti: readonly PuntoAcqua[], giorni: number): void {
    const D = this.dati, B = D.viaggio.broccaL, resta = new Map(punti.map((p) => [p.chiave, Math.max(0, p.litriGiorno)])), perChiave = new Map(punti.map((p) => [p.chiave, p]));
    const chi = gente.filter((f) => persone(f) > 0).map((f) => {
      const casa = casaDi(f.id), suo = this.famiglie.get(f.id)?.prese[0]?.chiave;
      const vie = punti.flatMap((p) => { const min = this.minuti(p, casa); return min === null ? [] : [{ p, min, voto: (min / (p.qualita ?? D.punti[p.tipo].qualita)) * (p.chiave === suo ? 1 - D.punti.cambiaSeMeglio : 1) }]; })
        .sort((a, b) => a.voto - b.voto || (a.p.chiave < b.p.chiave ? -1 : 1));
      return { f, vie };
    }).sort((a, b) => (a.vie[0]?.min ?? Infinity) - (b.vie[0]?.min ?? Infinity) || a.f.id - b.f.id);
    const prese = new Map<number, { chiave: string; litri: number; min: number }[]>();
    for (const { f, vie } of chi) {
      let manca = this.bisogno(f); const sue: { chiave: string; litri: number; min: number }[] = [];
      for (const v of vie) {
        if (manca <= 0) break;
        const l = Math.min(manca, Math.floor(resta.get(v.p.chiave)!)); if (l <= 0) continue;
        resta.set(v.p.chiave, resta.get(v.p.chiave)! - l); manca -= l; sue.push({ chiave: v.p.chiave, litri: l, min: v.min });
      }
      prese.set(f.id, sue);
    }
    // coda: più il punto è usato, più si aspetta
    const attesa = (chiave: string) => { const p = perChiave.get(chiave)!, u = 1 - resta.get(chiave)! / Math.max(1, p.litriGiorno); return D.punti[p.tipo].riempiMin * Math.min(D.punti.codaMax, u / Math.max(1e-6, 1 - u)); };
    const vecchi = new Map(this.famiglie); this.famiglie.clear();
    for (const f of [...gente].sort((a, b) => a.id - b.id)) {
      const sue = prese.get(f.id); if (!sue) continue;
      const litri = sue.reduce((t, q) => t + q.litri, 0), copertura = mille(litri / Math.max(1, this.bisogno(f)));
      const ore = mille(sue.reduce((t, q) => t + ((q.litri / B) * (q.min + attesa(q.chiave))) / 60, 0));
      this.famiglie.set(f.id, { prese: sue.sort((a, b) => b.litri - a.litri || a.min - b.min || (a.chiave < b.chiave ? -1 : 1)).map((q) => ({ chiave: q.chiave, litri: q.litri })), ore, copertura,
        giorniSenza: copertura < D.sete.mancaTutto ? (vecchi.get(f.id)?.giorniSenza ?? 0) + giorni : 0 });
    }
  }

  /** ore al giorno che la famiglia dà all'acqua senza togliere lavoro fuori casa */
  oreDiCasa(f: Gente): number { const C = this.dati.casa; return f.donne * C.oreDonna + f.anziani * C.oreAnziano + f.bambini * C.oreBambino; }
  /** quanto rende il lavoro di una famiglia, tolte le ore dell'acqua e la sete (1 = come prima dell'acqua) */
  resa(f: Gente, giorniLavoroPerAdulto: number): number {
    const a = this.famiglie.get(f.id), adulti = f.uomini + f.donne, C = this.dati.casa; if (!a || adulti <= 0) return 1;
    const ore = 1 - (a.ore - this.oreDiCasa(f)) / (adulti * giorniLavoroPerAdulto * this.via.oreLavoro);
    return Math.max(C.resaMinima, Math.min(C.resaMassima, ore)) * (1 - this.dati.sete.malusLavoro * (1 - a.copertura));
  }
  /** la famiglia è senza acqua da troppi giorni: qualcuno può morire */
  muore(id: number): boolean { return (this.famiglie.get(id)?.giorniSenza ?? 0) > this.dati.sete.giorniMorte; }

  impronta(): number[] {
    const v: number[] = [-31, this.famiglie.size];
    for (const [id, a] of [...this.famiglie].sort((x, y) => x[0] - y[0])) {
      v.push(id, Math.round(a.ore * 1000), Math.round(a.copertura * 1000), a.giorniSenza, a.prese.length);
      for (const p of a.prese) { v.push(p.litri); for (const c of p.chiave) v.push(c.charCodeAt(0)); }
    }
    return v;
  }
  toJSON(): AcquaSalvata { return { famiglie: [...this.famiglie].sort((a, b) => a[0] - b[0]).map(([id, a]) => ({ id, ...a, prese: a.prese.map((p) => ({ ...p })) })) }; }
  carica(s: AcquaSalvata): this {
    const num = (x: unknown) => { if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new Error("Salvataggio danneggiato: acqua da bere non valida"); return x; };
    this.famiglie.clear();
    for (const a of s.famiglie) this.famiglie.set(num(a.id), { prese: a.prese.map((p) => ({ chiave: String(p.chiave), litri: num(p.litri) })), ore: num(a.ore), copertura: Math.min(1, num(a.copertura)), giorniSenza: num(a.giorniSenza) });
    return this;
  }
}
