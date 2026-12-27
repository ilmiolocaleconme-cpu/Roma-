// Acqua da bere (richiesta utente 2026-12-27, passo 1 di docs/PASSAGGIO_ACQUA.md). Ogni famiglia va al punto più comodo e ne porta a casa
// il suo bisogno: strada, salita e attesa costano ore, e le ore oltre quelle già comprese nel lavoro di casa si tolgono dai campi.
// DECISO utente: la sete uccide solo se l'acqua manca del tutto per giorni.
// Qui niente World: i punti d'acqua li trova il mondo (World.puntiAcqua). Si calcola una volta per giornata visibile e si salva.

export type TipoPunto = "fonte" | "ruscello" | "tevere" | "pozzo" | "cisterna";
type SpecieBestia = "pecora" | "capra" | "maiale" | "bue" | "asino" | "cavallo";
type SpecieSoma = "asino" | "cavallo" | "bue";
export interface AcquaBereDati {
  bisogno: { persona: number; bestia: Record<SpecieBestia, number> };
  viaggio: { broccaL: number; salitaMh: number; maxM: number };
  casa: { oreDonna: number; oreAnziano: number; oreBambino: number; resaMinima: number; resaMassima: number };
  sete: { malusLavoro: number; mancaTutto: number; giorniMorte: number; morteExtraFragili: number; morteExtraAdulti: number };
  cisterna: { giorniScorta: number; riservaL: number; quotaAvviso: number };
  acquaioli: { litri: Record<"persona" | SpecieSoma, number>; caricoMin: Record<"persona" | SpecieSoma, number>; posti: number };
  pozzo: { sottoFaldaCm: number; colonnaPienaCm: number; giorniPioggia: number; mmNormali: number; cmPerMm: number; scartoMinCm: number; scartoMaxCm: number; paludeM: number; qualitaPalude: number };
  sporca: {
    sicura: number; torbida: { daGonfio: number; pienoGonfio: number; peso: Record<TipoPunto, number> };
    fonti: { infetta: number; intorbida: number; casa: number; bestia: Record<SpecieBestia, number> };
    raggioM: Record<Exclude<TipoPunto, "cisterna">, number>; valleM: number; diluizioneTevere: number; massimo: number;
    malattia: { giorni: number; malusLavoro: number; gravi: number; giorniMorte: number; morteExtraFragili: number; morteExtraAdulti: number };
  };
  bestie: { minMm: number; scortaGiorni: number; vicinoM: number; lontanoM: number; resaMinima: number };
  discesa: { acquaM: number; agganciaM: number; riempiMin: number; carico: number };
  rivestimento: { giornateCella: number; maxCelle: number };
  punti: Record<TipoPunto, { riempiMin: number; qualita: number }> & { codaMax: number; raccoltaCisterna: number; cambiaSeMeglio: number };
}

/** Una squadra di acquaioli in un giorno: litri portati, viaggi per squadra, minuti di un giro, chi guida le bestie e chi porta a spalla. */
export interface GiroAcqua { litri: number; minuti: number; guide: number; aSpalla: number; bestie: Record<SpecieSoma, number> }
/**
 * Quanta acqua arriva in cisterna in un giorno. `forza` = giornate-uomo utili fatte da `persone` (esperienza, luce, sete già dentro).
 * Le persone guidano prima gli asini in fila, poi i buoi con la slitta; chi avanza porta due brocche a spalla.
 */
export function giroAcqua(D: AcquaBereDati, persone: number, forza: number, bestie: Record<SpecieSoma, number>, via: { m: number; salitaM: number; carico?: number }, oreLavoro: number,
  An: { soma: { asino: { velocitaMh: number }; cavallo: { velocitaMh: number }; animaliPerPersona: number }; traino: { velocitaMh: number; personePerBue: number }; fatica: { giorniLavoroMese: number } } | null, velocitaMh: number): GiroAcqua {
  const Q = D.acquaioli, out: GiroAcqua = { litri: 0, minuti: 0, guide: 0, aSpalla: 0, bestie: { asino: 0, cavallo: 0, bue: 0 } }; if (persone <= 0) return out;
  const minuti = (vel: number, carico: number) => (120 * via.m) / vel + (60 * Math.max(0, via.salitaM)) / D.viaggio.salitaMh + carico * (via.carico ?? 1), quota = forza / persone;
  const alGiorno = (n: number, litri: number, min: number) => { out.litri += n * litri * ((oreLavoro * 60) / min) * quota; out.minuti = Math.max(out.minuti, min); };
  let restano = persone;
  if (An) {
    const riposo = An.fatica.giorniLavoroMese / 30;
    for (const sp of ["cavallo", "asino"] as const) { const n = Math.min(bestie[sp], restano * An.soma.animaliPerPersona), g = Math.ceil(n / An.soma.animaliPerPersona); if (n) alGiorno(n * riposo, Q.litri[sp], minuti(An.soma[sp].velocitaMh, Q.caricoMin[sp])); out.bestie[sp] = n; out.guide += g; restano -= g; }
    const b = Math.min(bestie.bue, Math.floor(restano / An.traino.personePerBue)); if (b) alGiorno(b * riposo, Q.litri.bue, minuti(An.traino.velocitaMh, Q.caricoMin.bue)); out.bestie.bue = b; out.guide += b * An.traino.personePerBue; restano -= b * An.traino.personePerBue;
  }
  if (restano) alGiorno(restano, Q.litri.persona, minuti(velocitaMh, Q.caricoMin.persona));
  out.aSpalla = restano; out.litri = Math.floor(out.litri); out.minuti = Math.round(out.minuti);
  return out;
}

/** com'è l'acqua che si prende: qualità vera, quella che si vede (case e bestie sporcano senza farsi vedere) e perché è peggiore */
export interface Bonta { qualita: number; vista: number; perche: string[] }
/** Chi sporca l'acqua: dove sta (celle), quota del terreno, quanto, se si vede. */
export interface Sporco { x: number; y: number; quota: number; forza: number; siVede: boolean; nome: string }
/** Quanto arriva di uno sporco all'acqua presa in `qui`. `via` = celle del corso d'acqua dalla sorgente alla foce (null = acqua che non scorre: conta solo la distanza). */
export function quantoSporca(D: AcquaBereDati["sporca"], s: Sporco, tipo: Exclude<TipoPunto, "cisterna">, qui: { x: number; y: number; quota: number }, via: readonly { x: number; y: number; quota: number }[] | null, cellaM: number): number {
  const R = D.raggioM[tipo], m = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) * cellaM;
  if (!via) { const d = m(s, qui); return d >= R || (tipo !== "pozzo" && s.quota < qui.quota) ? 0 : s.forza * (1 - d / R); }
  let k = -1, kd = R; via.forEach((c, i) => { const d = m(s, c); if (d < kd && s.quota >= c.quota) { kd = d; k = i; } }); if (k < 0) return 0;
  let j = 0, jd = Infinity; via.forEach((c, i) => { const d = m(qui, c); if (d < jd) { jd = d; j = i; } });
  return j < k ? 0 : s.forza * (1 - kd / R) * Math.max(0, 1 - m(via[k], via[j]) / D.valleM) * (tipo === "tevere" ? D.diluizioneTevere : 1);
}

/** Un posto dove si prende acqua da bere. */
export interface PuntoAcqua {
  /** nome stabile: resta uguale finché il punto c'è ("tevere", "s:Fonte del Lupercale", "e12" = edificio 12) */
  chiave: string;
  tipo: TipoPunto; nome: string;
  litriGiorno: number;
  /** discesa costruita: minuti per una brocca e parte del tempo di carico degli acquaioli; `di` = il fiume di cui segue il divieto */
  riempiMin?: number; carico?: number; di?: string;
  /** acqua peggiore del solito per quel tipo (pozzo vicino alla palude); assente = quella dei dati */
  qualita?: number;
  /** com'è l'acqua dove la prende questa casa; assente = `qualita` */
  bonta?(casa: { x: number; y: number }): Bonta;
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
  /** quanto è malata per l'acqua cattiva, 0..1, e da quanti giorni di fila lo è gravemente (assenti = sana) */
  male?: number; giorniMale?: number;
}
export interface AcquaSalvata { famiglie: ({ id: number } & AcquaFamiglia)[]; vietati?: string[] }

const persone = (f: Gente) => f.uomini + f.donne + f.anziani + f.bambini;
const mille = (x: number) => Math.round(x * 1000) / 1000;

export class AcquaBere {
  readonly famiglie = new Map<number, AcquaFamiglia>();
  /** punti da cui il giocatore ha vietato di bere (chiavi); gli acquaioli vanno dove li manda lui */
  readonly vietati = new Set<string>();
  constructor(readonly dati: AcquaBereDati, private via: { velocitaMh: number; fattorePercorso: number; oreLavoro: number }) {}

  /** litri al giorno presi da un punto, da tutte le famiglie insieme */
  presi(chiave: string): number { let n = 0; for (const f of this.famiglie.values()) for (const p of f.prese) if (p.chiave === chiave) n += p.litri; return n; }
  bisogno(f: Gente): number { return persone(f) * this.dati.bisogno.persona; }

  /** minuti per una brocca: andata, ritorno in salita e riempimento (senza coda); null = troppo lontano */
  minuti(p: PuntoAcqua, casa: { x: number; y: number }): number | null {
    const s = p.strada(casa), V = this.dati.viaggio; if (!s) return null;
    const m = s.m * this.via.fattorePercorso; if (m > V.maxM) return null;
    return (120 * m) / this.via.velocitaMh + (60 * Math.max(0, s.salitaM)) / V.salitaMh + (p.riempiMin ?? this.dati.punti[p.tipo].riempiMin);
  }

  /**
   * Chi prende l'acqua dove, per i prossimi `giorni` (0 = solo sistemare, senza contare i giorni di sete).
   * Sceglie prima chi abita più vicino a un punto, poi a pari strada l'id più basso; quando un punto è finito si passa al successivo.
   */
  passo(gente: readonly Gente[], casaDi: (id: number) => { x: number; y: number }, tutti: readonly PuntoAcqua[], giorni: number): void {
    const punti = tutti.filter((p) => !this.vietati.has(p.chiave) && !(p.di && this.vietati.has(p.di))), com = (p: PuntoAcqua, casa: { x: number; y: number }) => { const q = p.qualita ?? D.punti[p.tipo].qualita; return p.bonta?.(casa) ?? { qualita: q, vista: q }; };
    const D = this.dati, B = D.viaggio.broccaL, resta = new Map(punti.map((p) => [p.chiave, Math.max(0, p.litriGiorno)])), perChiave = new Map(punti.map((p) => [p.chiave, p]));
    const chi = gente.filter((f) => persone(f) > 0).map((f) => {
      const casa = casaDi(f.id), suo = this.famiglie.get(f.id)?.prese[0]?.chiave;
      const vie = punti.flatMap((p) => { const min = this.minuti(p, casa); if (min === null) return []; const q = com(p, casa); return [{ p, min, qualita: q.qualita, voto: (min / Math.max(0.05, q.vista)) * (p.chiave === suo ? 1 - D.punti.cambiaSeMeglio : 1) }]; })
        .sort((a, b) => a.voto - b.voto || (a.p.chiave < b.p.chiave ? -1 : 1));
      return { f, vie };
    }).sort((a, b) => (a.vie[0]?.min ?? Infinity) - (b.vie[0]?.min ?? Infinity) || a.f.id - b.f.id);
    const prese = new Map<number, { chiave: string; litri: number; min: number; qualita: number }[]>();
    for (const { f, vie } of chi) {
      let manca = this.bisogno(f); const sue: { chiave: string; litri: number; min: number; qualita: number }[] = [];
      for (const v of vie) {
        if (manca <= 0) break;
        const l = Math.min(manca, Math.floor(resta.get(v.p.chiave)!)); if (l <= 0) continue;
        resta.set(v.p.chiave, resta.get(v.p.chiave)! - l); manca -= l; sue.push({ chiave: v.p.chiave, litri: l, min: v.min, qualita: v.qualita });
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
        giorniSenza: copertura < D.sete.mancaTutto ? (vecchi.get(f.id)?.giorniSenza ?? 0) + giorni : 0, ...this.ammala(vecchi.get(f.id), sue, giorni) });
    }
  }

  /** quanto fa male un'acqua: 0 fino alla qualità sicura, 1 se è pessima */
  danno(qualita: number): number { const s = this.dati.sporca.sicura; return Math.max(0, Math.min(1, (s - qualita) / s)); }
  /** la malattia insegue, un giorno dopo l'altro, quanto è cattiva l'acqua bevuta */
  private ammala(prima: AcquaFamiglia | undefined, sue: { litri: number; qualita: number }[], giorni: number): Pick<AcquaFamiglia, "male" | "giorniMale"> {
    const M = this.dati.sporca.malattia, litri = sue.reduce((t, q) => t + q.litri, 0), meta = litri ? sue.reduce((t, q) => t + q.litri * this.danno(q.qualita), 0) / litri : 0;
    let m = prima?.male ?? 0; for (let k = 0; k < giorni; k++) m += (meta - m) / M.giorni;
    m = mille(m); if (m < 0.005) return {};
    const g = m >= M.gravi ? (prima?.giorniMale ?? 0) + giorni : 0; return g ? { male: m, giorniMale: g } : { male: m };
  }
  male(id: number): number { return this.famiglie.get(id)?.male ?? 0; }
  /** quanto pesa la malattia sui morti: 0 finché non si beve male a lungo */
  muoreDiAcqua(id: number): number { const a = this.famiglie.get(id); return (a?.giorniMale ?? 0) > this.dati.sporca.malattia.giorniMorte ? a!.male! : 0; }
  /** quante famiglie resterebbero senza abbastanza acqua vietando anche questo punto (oltre a quelle che già non ne hanno) */
  senzaDi(chiave: string, gente: readonly Gente[], casaDi: (id: number) => { x: number; y: number }, punti: readonly PuntoAcqua[]): number {
    const conta = (vietati: Iterable<string>) => { const A = new AcquaBere(this.dati, this.via); for (const c of vietati) A.vietati.add(c); A.passo(gente, casaDi, punti, 0); let n = 0; for (const f of A.famiglie.values()) if (f.copertura < 0.999) n++; return n; };
    return Math.max(0, conta([...this.vietati, chiave]) - conta(this.vietati));
  }

  /** ore al giorno che la famiglia dà all'acqua senza togliere lavoro fuori casa */
  oreDiCasa(f: Gente): number { const C = this.dati.casa; return f.donne * C.oreDonna + f.anziani * C.oreAnziano + f.bambini * C.oreBambino; }
  /** quanto rende il lavoro di una famiglia, tolte le ore dell'acqua, la sete e la malattia (1 = come prima dell'acqua) */
  resa(f: Gente, giorniLavoroPerAdulto: number): number {
    const a = this.famiglie.get(f.id), adulti = f.uomini + f.donne, C = this.dati.casa; if (!a || adulti <= 0) return 1;
    const ore = 1 - (a.ore - this.oreDiCasa(f)) / (adulti * giorniLavoroPerAdulto * this.via.oreLavoro);
    return Math.max(C.resaMinima, Math.min(C.resaMassima, ore)) * (1 - this.dati.sete.malusLavoro * (1 - a.copertura)) * (1 - this.dati.sporca.malattia.malusLavoro * (a.male ?? 0));
  }
  /** la famiglia è senza acqua da troppi giorni: qualcuno può morire */
  muore(id: number): boolean { return (this.famiglie.get(id)?.giorniSenza ?? 0) > this.dati.sete.giorniMorte; }

  impronta(): number[] {
    const v: number[] = [-31, this.famiglie.size];
    for (const [id, a] of [...this.famiglie].sort((x, y) => x[0] - y[0])) {
      v.push(id, Math.round(a.ore * 1000), Math.round(a.copertura * 1000), a.giorniSenza, a.prese.length);
      for (const p of a.prese) { v.push(p.litri); for (const c of p.chiave) v.push(c.charCodeAt(0)); }
    }
    // solo quando servono: così le partite di prima della versione 28 hanno la stessa impronta
    for (const [id, a] of [...this.famiglie].sort((x, y) => x[0] - y[0])) if (a.male) v.push(-32, id, Math.round(a.male * 1000), a.giorniMale ?? 0);
    for (const k of [...this.vietati].sort()) { v.push(-33); for (const c of k) v.push(c.charCodeAt(0)); }
    return v;
  }
  toJSON(): AcquaSalvata { return { famiglie: [...this.famiglie].sort((a, b) => a[0] - b[0]).map(([id, a]) => ({ id, ...a, prese: a.prese.map((p) => ({ ...p })) })), ...(this.vietati.size ? { vietati: [...this.vietati].sort() } : {}) }; }
  carica(s: AcquaSalvata): this {
    const num = (x: unknown) => { if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new Error("Salvataggio danneggiato: acqua da bere non valida"); return x; };
    this.famiglie.clear(); this.vietati.clear(); for (const k of s.vietati ?? []) this.vietati.add(String(k));
    for (const a of s.famiglie) this.famiglie.set(num(a.id), { prese: a.prese.map((p) => ({ chiave: String(p.chiave), litri: num(p.litri) })), ore: num(a.ore), copertura: Math.min(1, num(a.copertura)), giorniSenza: num(a.giorniSenza), ...(a.male ? { male: Math.min(1, num(a.male)) } : {}), ...(a.giorniMale ? { giorniMale: num(a.giorniMale) } : {}) });
    return this;
  }
}
