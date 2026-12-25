// Filiera (età regia): collega gli anelli che prima erano solo contati. Materie prime (greggi, raccolta, legna, commercio)
// → botteghe e lavoro di casa → attrezzi, vesti, vasi, cibo → consumo ed effetti. Le regole pure delle ricette stanno in
// mestieri.ts; le persone le assegna economy.ts. Nessun numero di gioco qui: tutti in data/filiera e data/mestieri.
//
// Stato: merci in magazzino, attrezzi, beni in uso, lavori avviati, merci in attesa (concia, cottura), prodotto finora.
// Legna, legno duro e farro restano nel granaio comune: qui si prendono soltanto.
import {
  aggiungiAttrezzi, efficienza, efficienzaAttrezzi, lavora, pezziInteri, ripara, usuraAttrezzi,
  type MerciKg, type MestieriDati, type ParcoAttrezzi,
} from "./mestieri";
import type { Economia, Fase, Posto } from "./economy";
import type { ViaggioDati } from "./carovana";
import { Trasporti, type ScavoDati, type TrasportiSalvati, type TrasportoDati } from "./trasporti";

export interface FilieraDati {
  inizio: { attrezziPerAdulto: MerciKg; attrezzi: MerciKg; statoAttrezzi: number; merci: MerciKg; raccoglitori: number };
  obiettivi: { perPersona: MerciKg; perAdulto: MerciKg; fissi: MerciKg };
  riservaLegnaKgFamiglia: number;
  casa: { quotaDonneLibere: number; quotaDonne: number; quotaAnziani: number; esperienza: number; malusFarroIntero: number };
  companatico: { quotaMax: number; cibi: { merce: string; kcal: number; quotaMax: number }[]; vitaGiorni: MerciKg };
  uso: Record<string, UsoDati | string>;
  effetti: { freddoSenzaVesti: number; lavoroSenzaCalzari: number; perditeSenzaRecipienti: number };
  /** armi dei pastori contro i lupi, e scudi */
  armi?: { beni: string[]; scudi: string[]; lupiMeno: number };
  /** viaggi dalla bottega al deposito e cave che si abbassano (trasporti.ts) */
  trasporto?: TrasportoDati & { vitaDeposito: number }; scavo?: ScavoDati;
  durataGiornate: MerciKg; bonusCarro: number; sogliaRottura: number;
  commercio: { mesi: number[]; valore: MerciKg; maxPerVisita: MerciKg; ricavo: number; vendi: string[]; riservaVendita: number; riservaFarroGiorni: number; sogliaAttrezzi: number; viaggio: ViaggioDati;
    /** carovana dei metalli dalle miniere della Tolfa: parte a metà mese, solo se a Roma c'è un fabbro */
    metalli?: { mesi: number[]; giornoDelMese: number; maxPerVisita: MerciKg; viaggio: ViaggioDati } };
}
export interface UsoDati { nome: string; perPersona: number; durataAnni: number; beni: string[] }
/** posto = bottega con un edificio: a cottura finita la merce esce nel suo piazzale */
export interface Attesa { merce: string; kg: number; passo: number; posto?: number }
export interface Scambio { comprato: MerciKg; venduto: MerciKg }
/** com'è andata una bottega nell'ultima giornata (per l'interfaccia, non è stato) */
export interface EsitoBottega { ricette: string[]; prodotti: MerciKg; fermo: string | null }

/** lavoro → attività degli attrezzi (data/mestieri, attrezzi.usatoDa); assente = si fa senza attrezzi di ferro */
const ATTIVITA: Partial<Record<Fase, string>> = {
  pulizia: "campo", aratura: "campo", aratura2: "campo", erpicatura: "campo", semina: "campo", sarchiatura: "campo",
  piantagione: "campo", cura: "campo", mietitura: "mietitura", fienagione: "mietitura", taglio: "bosco",
};
const EPS = 1e-9;
const chiavi = (o: object) => Object.keys(o).sort();

export class Filiera {
  merci: MerciKg = {};
  parco: ParcoAttrezzi = {};
  /** quantità in uso alla gente, per voce di dati.uso */
  uso: MerciKg = {};
  avviato: MerciKg = {};
  attese: Attesa[] = [];
  /** "mestiere.ricetta" → quanto prodotto dall'inizio (apre i mestieri nuovi) */
  prodotto: MerciKg = {};
  commercioAttivo = true;
  meseMercato = -1;
  /** è il mese dei mercanti: chi chiama il passo (World) fa partire la carovana subito dopo. Non è stato: dura dentro un tick */
  mercantiAttesi = false;
  // ---- solo del passo in corso o per l'interfaccia (non è stato)
  esiti = new Map<number, EsitoBottega>();
  casa: EsitoBottega = { ricette: [], prodotti: {}, fermo: null };
  macinato = 1;
  quotaCompanatico = 0;
  ultimoScambio: Scambio | null = null;
  private liberi: ParcoAttrezzi = {};
  private aratri = 0; private carri = 0;
  private giornate: Record<string, number> = {};

  readonly trasporti: Trasporti;
  /** depositi finiti: li mette il mondo prima di ogni passo (non è stato) */
  depositi = 0;

  constructor(readonly dati: FilieraDati, readonly mestieri: MestieriDati) { this.trasporti = new Trasporti((m) => mestieri.merci[m]?.unita === "pezzi", dati.trasporto); }

  static nuova(dati: FilieraDati, mestieri: MestieriDati, e: Economia): Filiera {
    const f = new Filiera(dati, mestieri), I = dati.inizio, ad = adulti(e), pop = e.popolazione();
    f.merci = { ...I.merci };
    for (const [k, v] of Object.entries(I.attrezziPerAdulto)) f.parco[k] = { n: Math.round(v * ad), stato: I.statoAttrezzi };
    for (const [k, v] of Object.entries(I.attrezzi)) f.parco[k] = { n: v, stato: I.statoAttrezzi };
    for (const [k, u] of f.voci()) f.uso[k] = u.perPersona * pop;
    return f;
  }

  voci(): [string, UsoDati][] { return Object.entries(this.dati.uso).filter((v): v is [string, UsoDati] => typeof v[1] === "object"); }

  // ---------- scorte ----------
  aggiungi(m: string, kg: number) {
    if (!(kg > 0)) return;
    if (this.mestieri.merci[m]?.attrezzo) this.parco = aggiungiAttrezzi(this.parco, m, kg);
    else this.merci[m] = (this.merci[m] ?? 0) + kg;
  }
  /** come aggiungi, ma vino e olio vanno nelle loro scorte (interi: il resto aspetta qui la volta dopo) */
  /** una merce arrivata (dal deposito o dalla casa) diventa scorta */
  consegna(e: Economia, o: MerciKg) { for (const m of Object.keys(o).sort()) this.versa(e, m, o[m]); }
  /** prodotto di una bottega: nel piazzale se ha un edificio e la merce serve altrove, se no subito in scorta */
  private esce(e: Economia, posto: number | undefined, m: string, q: number) {
    const p = posto === undefined || !this.dati.trasporto ? undefined : e.posti.find((x) => x.id === posto);
    if (!p || p.edificio === undefined || Object.values(this.mestieri.mestieri[p.mestiere!].ricette).some((r) => m in r.ingressi)) { this.versa(e, m, q); return; }
    this.trasporti.metti(p.id, m, q);
  }
  private versa(e: Economia, m: string, q: number) {
    this.aggiungi(m, q);
    if (m !== "vino" && m !== "olio") return;
    const n = Math.floor((this.merci[m] ?? 0) + EPS);
    if (n <= 0) return;
    if (m === "vino") e.vinoL += n; else e.olioKg += n;
    this.prendi0(m, n);
  }
  disponibile(e: Economia, m: string): number {
    if (m === "legna" || m === "legnoDuro") return Math.max(0, e.granaio.legna - this.dati.riservaLegnaKgFamiglia * e.famiglie.length);
    if (m === "farro") return e.granaio.farro;
    if (m === "vino") return e.vinoL;
    if (m === "olio") return e.olioKg;
    return this.merci[m] ?? 0;
  }
  prendi(e: Economia, m: string, kg: number): number {
    const q = Math.min(Math.max(0, kg), this.disponibile(e, m));
    if (m === "legna" || m === "legnoDuro") e.granaio.legna -= Math.min(e.granaio.legna, Math.ceil(q - EPS));
    else if (m === "farro") e.granaio.farro -= Math.min(e.granaio.farro, Math.ceil(q - EPS));
    else if (m === "vino") e.vinoL -= Math.min(e.vinoL, Math.ceil(q - EPS));
    else if (m === "olio") e.olioKg -= Math.min(e.olioKg, Math.ceil(q - EPS));
    else { const r = (this.merci[m] ?? 0) - q; if (r > EPS) this.merci[m] = r; else delete this.merci[m]; }
    return q;
  }
  /** quanto ce n'è contando i lavori avviati e le merci in attesa: così non se ne fa troppo */
  private conta(m: string): number {
    const c = this.mestieri.merci[m]?.attrezzo ? this.parco[m]?.n ?? 0 : this.merci[m] ?? 0;
    return c + (this.avviato[m] ?? 0) + this.trasporti.inUscita(m) + this.attese.reduce((t, a) => t + (a.merce === m ? a.kg : 0), 0);
  }
  obiettivo(e: Economia, m: string): number {
    const O = this.dati.obiettivi;
    return (O.perPersona[m] ?? 0) * e.popolazione() + (O.perAdulto[m] ?? 0) * adulti(e) + (O.fissi[m] ?? 0) + (e.chiestoDaiCantieri?.(m) ?? 0);
  }

  // ---------- botteghe ----------
  aperto(mestiere: string): boolean {
    const s = this.mestieri.mestieri[mestiere]?.sblocco;
    return !s || (this.prodotto[s.daRicetta] ?? 0) >= s.pezzi;
  }
  /** la materia serve a qualcuno che lavora adesso? (i raccoglitori non ammucchiano robbia senza una tintoria) */
  private serve(e: Economia, m: string): boolean {
    if (m === "pietra") return e.posti.some((p) => p.tipo === "cantiere");
    const attivi = new Set(["lavoroDiCasa", ...e.posti.filter((p) => p.tipo === "bottega" && p.lavoratoriVoluti > 0).map((p) => p.mestiere!)]);
    return [...attivi].some((a) => this.aperto(a) && Object.values(this.mestieri.mestieri[a].ricette).some((r) => m in r.ingressi));
  }
  /** ricette da fare adesso, la più urgente per prima; `ordine` = scelta dal giocatore, fino a finire le materie */
  piano(e: Economia, mestiere: string, ordine?: string): { lavori: { id: string; lotti: number }[]; fermo: string | null } {
    const M = this.mestieri.mestieri[mestiere];
    if (!M) return { lavori: [], fermo: "mestiere sconosciuto" };
    if (!this.aperto(mestiere)) {
      const s = M.sblocco!, [a, b] = s.daRicetta.split(".");
      return { lavori: [], fermo: `si apre dopo ${s.pezzi} × ${this.mestieri.mestieri[a].ricette[b].nome.toLowerCase()} (fatti ${Math.floor(this.prodotto[s.daRicetta] ?? 0)})` };
    }
    const S = M.scorta, out: { id: string; lotti: number; urgenza: number }[] = [], mancano = new Set<string>();
    let qualcosa = false;
    for (const [id, r] of Object.entries(M.ricette)) {
      if (id === "macinare" || (ordine && id !== ordine)) continue; // la macina segue il consumo (vedi lavoroDiCasa)
      const [k, q] = Object.entries(r.prodotti)[0], ob = S?.[k] ?? this.obiettivo(e, k), c = this.conta(k);
      if (r.subito) {
        const n = Math.min(...Object.entries(r.ingressi).map(([m, v]) => this.disponibile(e, m) / v));
        if (n > 1e-6) { out.push({ id, lotti: n, urgenza: -1 }); qualcosa = true; }
        continue;
      }
      let lotti = ordine ? Infinity : (ob - c) / q;
      if (!ordine && (lotti <= EPS || (!Object.keys(r.ingressi).length && !S?.[k] && !this.serve(e, k)))) continue;
      qualcosa = true;
      for (const [m, v] of Object.entries(r.ingressi)) {
        const max = this.disponibile(e, m) / v;
        if (max <= 1e-6) mancano.add(this.mestieri.merci[m].nome);
        lotti = Math.min(lotti, max);
      }
      if (!Number.isFinite(lotti)) lotti = Math.max(ob, 1000) / q; // raccolta ordinata: niente ingressi, un tetto per passo
      if (lotti > 1e-6) out.push({ id, lotti, urgenza: ob > 0 ? c / ob : 1 });
    }
    out.sort((a, b) => a.urgenza - b.urgenza);
    return { lavori: out, fermo: out.length ? null : qualcosa ? `manca: ${[...mancano].join(", ")}` : "scorte piene, niente da fare" };
  }
  /** punti di stato da riparare, se il lavoro vale la giornata */
  private daRiparare(): number { const x = Object.values(this.parco).reduce((t, p) => t + p.n * (1 - p.stato), 0); return x > 2 ? x : 0; }

  /** giornate di lavoro che mancano in una bottega, a rendimento medio (per non prendere più persone del necessario) */
  restaGiornate(e: Economia, p: Posto): number {
    const pi = this.piano(e, p.mestiere!, p.ricetta), M = this.mestieri.mestieri[p.mestiere!];
    let g = pi.lavori.reduce((t, l) => t + l.lotti * M.ricette[l.id].giornate, 0);
    const R = M.riparazione;
    if (R && !p.ricetta) g += Math.min(this.daRiparare(), ...Object.entries(R.ingressi).map(([k, v]) => this.disponibile(e, k) / v)) / R.puntiPerGiornata;
    if (g <= EPS) this.esiti.set(p.id, { ricette: [], prodotti: {}, fermo: pi.fermo });
    return g / Math.max(EPS, efficienza(this.mestieri, p.mestiere!, 50));
  }

  /** una giornata simbolica di una bottega; restituisce le giornate usate */
  lavoraBottega(e: Economia, p: Posto, giornate: number, esperienza: number, persone: number): number {
    const es: EsitoBottega = { ricette: [], prodotti: {}, fermo: null };
    let g = giornate;
    if (this.mestieri.mestieri[p.mestiere!].riparazione && !p.ricetta && this.daRiparare() > 0) {
      const r = ripara(this.mestieri, this.parco, { giornate: g, scorte: this.vista(e, ["ferro", "carbone"]), esperienza, luogoOk: true });
      this.parco = r.parco; g -= r.giornateUsate;
      for (const [k, v] of Object.entries(r.consumati)) this.prendi(e, k, v);
      if (r.giornateUsate > 0) {
        es.ricette.push("riparazione");
        const c = `${p.mestiere}.riparazione`; // punti di stato ridati (1 = un attrezzo da inservibile a nuovo)
        this.prodotto[c] = (this.prodotto[c] ?? 0) + (r.consumati.carbone ?? 0) / (this.mestieri.mestieri[p.mestiere!].riparazione!.ingressi.carbone || 1);
      }
    }
    const fa = this.fattore(p.mestiere!, persone);
    g -= this.esegui(e, p.mestiere!, this.piano(e, p.mestiere!, p.ricetta), g, esperienza, fa, es, p);
    const usate = giornate - g;
    this.giornate[p.mestiere!] = (this.giornate[p.mestiere!] ?? 0) + usate;
    this.esiti.set(p.id, es);
    return usate;
  }
  private vista(e: Economia, m: string[]): MerciKg { return Object.fromEntries(m.map((k) => [k, this.disponibile(e, k)])); }
  private esegui(e: Economia, mestiere: string, pi: ReturnType<Filiera["piano"]>, giornate: number, esperienza: number, attrezzi: number, es: EsitoBottega, posto?: Posto): number {
    let g = giornate;
    if (pi.fermo && !es.ricette.length) es.fermo = pi.fermo;
    for (const l of pi.lavori) {
      if (g <= EPS) break;
      const R = this.mestieri.mestieri[mestiere].ricette[l.id];
      const r = lavora(this.mestieri, mestiere, l.id, { giornate: g, scorte: this.vista(e, Object.keys(R.ingressi)), esperienza, luogoOk: true, attrezzi, lottiMax: l.lotti });
      if (r.lotti <= 0) continue;
      g -= r.giornateUsate; es.ricette.push(l.id);
      for (const [k, v] of Object.entries(r.consumati)) this.prendi(e, k, v);
      const passiAttesa = r.prontiTraGiorni ? Math.ceil((r.prontiTraGiorni * e.dati.passiPerAnno) / 365) : 0;
      const pz = pezziInteri(this.mestieri, r.prodotti, Object.fromEntries(Object.keys(r.prodotti).map((k) => [k, this.avviato[k] ?? 0])));
      for (const k of Object.keys(r.prodotti)) { if ((pz.avviato[k] ?? 0) > EPS) this.avviato[k] = pz.avviato[k]; else delete this.avviato[k]; }
      for (const [k, v] of Object.entries(pz.consegnati)) {
        if (passiAttesa) this.attese.push({ merce: k, kg: v, passo: e.passo + passiAttesa, ...(posto?.edificio !== undefined ? { posto: posto.id } : {}) }); else this.esce(e, posto?.id, k, v);
        if (posto?.edificio !== undefined && this.mestieri.mestieri[mestiere].scava) { const s = this.trasporti.scavo.get(posto.edificio) ?? { kg: 0, livello: 0 }; s.kg += v; this.trasporti.scavo.set(posto.edificio, s); }
        es.prodotti[k] = (es.prodotti[k] ?? 0) + v;
        const c = `${mestiere}.${l.id}`; this.prodotto[c] = (this.prodotto[c] ?? 0) + v;
      }
    }
    return giornate - g;
  }

  // ---------- passo ----------
  /** inizio della giornata: arrivano le merci pronte, gli attrezzi tornano liberi */
  inizioPasso(e: Economia) {
    const pronte = this.attese.filter((a) => a.passo <= e.passo);
    this.attese = this.attese.filter((a) => a.passo > e.passo);
    for (const a of pronte) this.esce(e, a.posto, a.merce, a.kg);
    for (const id of [...this.trasporti.piazzali.keys()]) if (!e.posti.some((p) => p.id === id)) this.consegna(e, this.trasporti.svuota(id)); // bottega demolita
    this.attrezziLiberi();
    this.giornate = {}; this.esiti.clear();
  }
  /** tutti gli attrezzi, gli aratri e i carri tornano liberi (inizio passo, o nuova assegnazione dentro la giornata) */
  attrezziLiberi() {
    this.liberi = Object.fromEntries(Object.entries(this.parco).map(([k, p]) => [k, { ...p }]));
    this.aratri = Math.min(Math.ceil((this.merci.aratro ?? 0) - EPS), Math.ceil((this.merci.giogo ?? 0) - EPS));
    this.carri = Math.ceil((this.merci.carro ?? 0) - EPS);
  }
  private fattore(attivita: string | undefined, persone: number): number {
    return attivita ? efficienzaAttrezzi(this.mestieri, attivita, this.liberi, persone) : 1;
  }
  /** resa del lavoro con gli attrezzi rimasti liberi oggi (1 = tutti con l'attrezzo nuovo) */
  attrezziPer(fase: Fase, persone: number): number { return this.fattore(ATTIVITA[fase], persone); }
  attrezziAratro(coppie: number): number { return this.fattore("aratro", coppie); }
  /** le persone di un posto occupano i loro attrezzi e li consumano */
  usaAttrezzi(fase: Fase, persone: number, giornate: number) { const a = ATTIVITA[fase]; if (a) this.occupa(a, persone, giornate); }
  usaAratri(coppie: number, giornate: number) {
    this.occupa("aratro", coppie, giornate); this.aratri = Math.max(0, this.aratri - coppie);
    for (const m of ["aratro", "giogo"]) this.prendi0(m, giornate / this.dati.durataGiornate[m]);
  }
  private occupa(a: string, n: number, giornate: number) {
    this.giornate[a] = (this.giornate[a] ?? 0) + giornate;
    for (const [t, u] of Object.entries(this.mestieri.attrezzi.usatoDa)) if (u.includes(a) && this.liberi[t]) this.liberi[t].n = Math.max(0, this.liberi[t].n - n);
  }
  private prendi0(m: string, q: number) { const r = (this.merci[m] ?? 0) - q; if (r > EPS) this.merci[m] = r; else delete this.merci[m]; }
  /** coppie di buoi che si possono aggiogare: serve un aratro e un giogo per coppia */
  coppiePossibili(): number { return this.aratri; }
  /** quanto portano in più i buoi con i carri liberi; `usa` = il carro lavora davvero (si consuma e resta occupato) */
  bonusCarri(buoi: number, giorni: number, usa: boolean): number {
    const n = Math.min(buoi, this.carri);
    if (n <= 0) return 1;
    if (usa) { this.carri -= n; this.prendi0("carro", (n * giorni) / this.dati.durataGiornate.carro); }
    return 1 + (this.dati.bonusCarro * n) / buoi;
  }

  copertura(voce: string, e: Economia): number {
    const u = this.dati.uso[voce] as UsoDati, t = u.perPersona * e.popolazione();
    return t > 0 ? Math.min(1, (this.uso[voce] ?? 0) / t) : 1;
  }
  fattoreCalzari(e: Economia): number { return 1 - this.dati.effetti.lavoroSenzaCalzari * (1 - this.copertura("calzari", e)); }
  /** quota di capi presi dai lupi che resta quando i pastori sono armati (1 = nessuna arma) */
  fattoreLupi(pastori: number): number {
    const A = this.dati.armi;
    return A && pastori > 0 ? 1 - A.lupiMeno * Math.min(1, A.beni.reduce((t, m) => t + Math.floor((this.merci[m] ?? 0) + 0.5), 0) / pastori) : 1;
  }
  freddoVesti(e: Economia): number { return this.dati.effetti.freddoSenzaVesti * (1 - this.copertura("vesti", e)); }
  fattorePerdite(e: Economia): number { return 1 + this.dati.effetti.perditeSenzaRecipienti * (1 - (this.copertura("recipienti", e) + this.copertura("cesti", e)) / 2); }

  /** dopo il lavoro dei posti e prima dei pasti: usura, casa, companatico, beni in uso; a inizio mese chiama i mercanti */
  dopoLavoro(e: Economia, giorni: number, mese: number, giornateCasa: number, kcalChieste: number) {
    this.parco = usuraAttrezzi(this.mestieri, this.parco, this.giornate);
    const S = this.dati.sogliaRottura;
    for (const p of Object.values(this.parco)) if (p.stato < S && p.n > 0) { p.n = (p.n * p.stato) / S; p.stato = S; }
    // companatico: ogni cibo fino alla sua quota, tutti insieme fino a quotaMax
    const C = this.dati.companatico;
    let q = 0;
    for (const c of C.cibi) {
      if (kcalChieste <= 0) break;
      const max = Math.min(c.quotaMax, C.quotaMax - q) * kcalChieste;
      q += (this.prendi(e, c.merce, max / c.kcal) * c.kcal) / kcalChieste;
    }
    this.quotaCompanatico = q;
    // casa: prima la macina per i pasti di oggi, poi quello che manca di più
    const D = e.dati, eff = efficienza(this.mestieri, "lavoroDiCasa", this.dati.casa.esperienza);
    const farro = (kcalChieste * (1 - q) * D.quotaDieta.farro) / D.kcalKg.farro;
    const perMacina = (farro * this.mestieri.mestieri.lavoroDiCasa.ricette.macinare.giornate) / eff;
    const es: EsitoBottega = { ricette: [], prodotti: {}, fermo: null };
    // uva e olive non aspettano: si pigiano prima della macina
    const pi = this.piano(e, "lavoroDiCasa"), R = this.mestieri.mestieri.lavoroDiCasa.ricette, subito = pi.lavori.filter((l) => R[l.id].subito);
    if (subito.length) giornateCasa -= this.esegui(e, "lavoroDiCasa", { lavori: subito, fermo: null }, giornateCasa, this.dati.casa.esperienza, 1, es);
    this.macinato = perMacina > 0 ? Math.min(1, giornateCasa / perMacina) : 1;
    if (perMacina > 0) es.ricette.unshift("macinare");
    es.prodotti.farina = farro * this.macinato * 0.95;
    this.esegui(e, "lavoroDiCasa", { ...pi, lavori: pi.lavori.filter((l) => !R[l.id].subito) }, giornateCasa - perMacina * this.macinato, this.dati.casa.esperienza, 1, es);
    this.casa = es;
    const dura = this.depositi > 0 ? this.dati.trasporto?.vitaDeposito ?? 1 : 1; // al coperto si guasta meno
    for (const [m, v] of Object.entries(C.vitaGiorni)) this.prendi0(m, (this.merci[m] ?? 0) * Math.min(1, giorni / (v * dura)));
    // beni in uso: si consumano e si rimpiazzano
    const pop = e.popolazione();
    for (const [k, u] of this.voci()) {
      let ora = (this.uso[k] ?? 0) * (1 - Math.min(1, giorni / (365 * u.durataAnni)));
      for (const b of u.beni) if (!e.mercato?.agi.some(([m]) => m === b)) ora += /* i beni migliori vanno a chi li guadagna o li scambia (mercato.ts) */ this.prendi(e, b, u.perPersona * pop - ora);
      this.uso[k] = ora;
    }
    if (mese !== this.meseMercato) { this.meseMercato = mese; this.ultimoScambio = null; this.mercantiAttesi = this.commercioAttivo && this.dati.commercio.mesi.includes(mese); }
  }

  // ---------- commercio ----------
  private vendibile(e: Economia, m: string): number {
    const K = this.dati.commercio;
    if (m === "farro") {
      const kg = e.famiglie.reduce((t, f) => t + e.kcalFamiglia(f), 0) * K.riservaFarroGiorni * e.dati.quotaDieta.farro / e.dati.kcalKg.farro;
      return Math.max(0, Math.min(e.granaio.farro, e.scorteTotali().farro - e.semente.farro - kg));
    }
    return Math.max(0, (this.merci[m] ?? 0) - this.obiettivo(e, m) * K.riservaVendita);
  }
  /** quello che i mercanti caricano a Veio: non sanno cosa serve, portano di tutto */
  caricoMercanti(): MerciKg { return { ...this.dati.commercio.maxPerVisita }; }
  /** a Roma lavora un fabbro: compra metallo, e la carovana della Tolfa ha un motivo per venire */
  haFabbro(e: Economia): boolean { return e.posti.some((p) => p.tipo === "bottega" && p.mestiere === "fabbro"); }
  /**
   * Baratto all'arrivo: metallo per il fabbro, attrezzi finiti se il fabbro non c'è; si paga con quello che avanza.
   * `carico` è la merce a bordo della carovana: quello che si compra ne esce, quello che si dà in cambio ci sale.
   */
  scambia(e: Economia, carico: MerciKg): Scambio | null {
    const K = this.dati.commercio, voglio: [string, number][] = [];
    if (this.haFabbro(e)) for (const t of ["ferro", "stagno", "rame"]) voglio.push([t, this.obiettivo(e, t) - this.conta(t)]);
    else for (const t of Object.keys(this.mestieri.attrezzi.usatoDa)) voglio.push([t, Math.floor(this.obiettivo(e, t) * K.sogliaAttrezzi - this.conta(t))]);
    const s: Scambio = { comprato: {}, venduto: {} };
    for (const [m, q0] of voglio) {
      const fondi = K.vendi.reduce((t, v) => t + this.vendibile(e, v) * K.valore[v] * K.ricavo, 0);
      let q = Math.min(q0, carico[m] ?? 0, fondi / K.valore[m]);
      if (this.mestieri.merci[m].unita === "pezzi") q = Math.floor(q);
      if (!(q > 0.01)) continue;
      let paga = q * K.valore[m];
      for (const v of K.vendi) {
        if (paga <= EPS) break;
        const val = K.valore[v] * K.ricavo, kg = Math.min(this.vendibile(e, v), paga / val);
        if (kg <= 0) continue;
        this.prendi(e, v, kg); paga -= kg * val; s.venduto[v] = (s.venduto[v] ?? 0) + kg; carico[v] = (carico[v] ?? 0) + kg;
      }
      this.aggiungi(m, q); s.comprato[m] = q;
      if (carico[m] - q > EPS) carico[m] -= q; else delete carico[m];
    }
    this.ultimoScambio = Object.keys(s.comprato).length ? s : null;
    return this.ultimoScambio;
  }

  // ---------- impronta e salvataggio ----------
  impronta(): number[] {
    const v: number[] = [-30, this.commercioAttivo ? 1 : 0, this.meseMercato];
    const testo = (s: string) => { for (let i = 0; i < s.length; i++) v.push(s.charCodeAt(i)); };
    for (const o of [this.merci, this.uso, this.avviato, this.prodotto]) { v.push(-31); for (const k of chiavi(o)) { testo(k); v.push(Math.round(o[k] * 1e6)); } }
    v.push(-32); for (const k of chiavi(this.parco)) { testo(k); v.push(Math.round(this.parco[k].n * 1e6), Math.round(this.parco[k].stato * 1e6)); }
    v.push(-33); for (const a of this.attese) { testo(a.merce); v.push(Math.round(a.kg * 1e6), a.passo); if (a.posto !== undefined) v.push(-34, a.posto); }
    v.push(...this.trasporti.impronta());
    return v;
  }
  toJSON(): FilieraSalvata {
    return { merci: { ...this.merci }, uso: { ...this.uso }, avviato: { ...this.avviato }, prodotto: { ...this.prodotto },
      parco: Object.fromEntries(Object.entries(this.parco).map(([k, p]) => [k, { ...p }])), attese: this.attese.map((a) => ({ ...a })),
      commercioAttivo: this.commercioAttivo, meseMercato: this.meseMercato,
      ...(this.trasporti.vuoto() ? {} : { trasporti: this.trasporti.toJSON() }) };
  }
  static fromJSON(dati: FilieraDati, mestieri: MestieriDati, s: FilieraSalvata): Filiera {
    const f = new Filiera(dati, mestieri);
    const num = (x: unknown) => { if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new Error("Salvataggio della filiera non valido"); return x; };
    const mappa = (o: MerciKg | undefined, note: (k: string) => boolean) => Object.fromEntries(Object.entries(o ?? {}).map(([k, x]) => {
      if (!note(k)) throw new Error(`Salvataggio della filiera non valido: ${k}`); return [k, num(x)]; }));
    const merce = (k: string) => !!mestieri.merci[k], voci = new Set(f.voci().map(([k]) => k));
    f.merci = mappa(s.merci, merce); f.avviato = mappa(s.avviato, merce); f.uso = mappa(s.uso, (k) => voci.has(k)); f.prodotto = mappa(s.prodotto, () => true);
    for (const [k, p] of Object.entries(s.parco ?? {})) { if (!merce(k)) throw new Error("Salvataggio della filiera non valido"); f.parco[k] = { n: num(p.n), stato: Math.min(1, num(p.stato)) }; }
    f.attese = (s.attese ?? []).map((a) => { if (!merce(a.merce)) throw new Error("Salvataggio della filiera non valido"); return { merce: a.merce, kg: num(a.kg), passo: num(a.passo), ...(a.posto !== undefined ? { posto: num(a.posto) } : {}) }; });
    f.trasporti.leggi(s.trasporti, merce);
    f.commercioAttivo = s.commercioAttivo !== false; f.meseMercato = Number.isInteger(s.meseMercato) ? s.meseMercato : -1;
    return f;
  }
}
export interface FilieraSalvata {
  merci: MerciKg; uso: MerciKg; avviato: MerciKg; prodotto: MerciKg; parco: ParcoAttrezzi; attese: Attesa[]; commercioAttivo: boolean; meseMercato: number; trasporti?: TrasportiSalvati;
}
const adulti = (e: Economia) => e.famiglie.reduce((t, f) => t + f.uomini + f.donne, 0);
