// Orto di casa, paga in merci e mercato tra famiglie (DECISO utente 2026-12-22). Ogni famiglia ha i suoi beni:
// il prodotto dell'orto, la paga del lavoro fuori casa (prodotti di quel lavoro, cibo, altre merci) e quello che scambia.
// Prima della moneta: ogni scambio è merce contro merce, a valori fissi in kg di farro. Niente merce creata o persa negli scambi.
// Farro, fave e legna stanno nella dispensa (Famiglia.scorte, kg interi); il resto qui, in `beni`.
import type { Economia, Famiglia, Posto, Scorte } from "./economy";
import type { MerciKg } from "./mestieri";

export interface ProdottoOrto { nome: string; merce: string; kgAnno: number; mesi: number[];
  /** specialità di poche famiglie: ne parte una ogni `unaOgni` (id % unaOgni === resto), e dall'anno dato al massimo questa parte delle famiglie può farla */
  speciale?: { unaOgni: number; resto: number; quote: { daAnno: number; quota: number }[] } }
/** mercato comune: "" = chiuso, andata = merce portata sui banchi, ritorno = scambi fatti, ognuno riporta a casa */
export type FaseMercato = "" | "andata" | "ritorno";
export interface MercatoDati {
  orto: { misuraM2: number; giornateAnno: number; bracciaPiene: number; prodotti: Record<string, ProdottoOrto> };
  paga: { valoreGiornata: number; quotaProdotto: number; prodotti: Record<string, string[]>; altre: string[]; /** prodotti che non si danno mai in paga */ mai?: string[] };
  valore: MerciKg;
  cibi: Record<string, { kcal: number; quotaMax: number; vitaGiorni: number } | string>;
  quotaCibiMax: number;
  agi: Record<string, { perPersona: number; durataAnni: number; uso: string } | string>;
  mercato: { giorniCiboVuole: number; giorniCiboTiene: number; giorniCibiVari: number; legnaVuoleKg: number; legnaTieneKg: number; moneta: string[]; tesoroGiorniCibo: number; tesoroObiettivo: number;
    /** trasporto a spalla fino ai banchi: kg a viaggio, ore di cammino al massimo per persona, viaggi al massimo, kg del tesoro, peso dei pezzi */
    trasporto: { kgViaggio: number; kmOra: number; oreMax: number; viaggiMax: number; percorso: number; tesoroKg: number; pesoPezzo: MerciKg } };
  tenore: { velocitaAnno: number; pesoDispensa: number; giorniDispensa: number; pesoCibi: number; cibiVari: number; pesoAgi: number;
    livelli: { da: number; nome: string }[]; calmaMax: number; nasciteMax: number; morteBambiniMax: number };
}
export interface CasaMercato {
  /** cosa coltiva nell'orto */
  prodotto: string;
  beni: MerciKg;
  /** beni migliori in uso (dati.agi) */
  uso: MerciKg;
  tenore: number; // 0..100
  /** entrate dell'ultimo passo e ultimo mercato (per l'interfaccia, non entrano nell'impronta) */
  paga: MerciKg; preso: MerciKg; dato: MerciKg;
}
export interface MercatoSalvato {
  mese: number;
  case: { id: number; prodotto: string; beni: MerciKg; uso: MerciKg; tenore: number; paga: MerciKg; preso: MerciKg; dato: MerciKg }[];
  lavori?: [number, [string, number][]][];
  fase?: FaseMercato; banchi?: [number, MerciKg][];
}

const cereale = (m: string) => m === "farro" || m === "fave";
const EPS = 1e-6, INTERE = ["farro", "fave", "legna"];
const intera = (m: string): m is keyof Scorte => INTERE.includes(m);
const persone = (f: Famiglia) => f.uomini + f.donne + f.anziani + f.bambini;
const piu = (o: MerciKg, m: string, q: number) => { const r = (o[m] ?? 0) + q; if (r > EPS) o[m] = r; else delete o[m]; };
const voci = <T extends object>(o: Record<string, T | string>) => Object.entries(o).filter((v): v is [string, T] => typeof v[1] === "object");
const TESORO = 0;

export class Mercato {
  case = new Map<number, CasaMercato>();
  /** giornate fuori casa ancora da pagare: famiglia → lavoro → giornate */
  lavori = new Map<number, Map<string, number>>();
  mese = -1;
  /** m² di orto per famiglia: li mette il mondo prima di ogni passo (non è stato) */
  ortoM2 = new Map<number, number>();
  /** valore scambiato nell'ultimo mercato, per merce (interfaccia) */
  ultimo: MerciKg = {};
  // ---- mercato comune (edificio con funzione.banchi): la merce ci va e ne torna davvero ----
  fase: FaseMercato = "";
  /** merce fuori casa, sui banchi o sulla via del ritorno: famiglia (0 = tesoro) → merci */
  banchi = new Map<number, MerciKg>();
  /** metri dalla capanna di ogni famiglia al mercato; null = nessun mercato in piedi. Li mette il mondo prima di ogni passo (non è stato) */
  strada: Map<number, number> | null = null;
  readonly cibi; readonly agi; readonly merci: string[];

  constructor(readonly dati: MercatoDati, private valori: MerciKg) {
    this.cibi = voci(dati.cibi); this.agi = voci(dati.agi);
    // ordine del mercato: prima il pane, poi la legna, i cibi vari, i beni; in fondo quello che serve solo alle botteghe
    this.merci = [...INTERE, ...this.cibi.map(([m]) => m), ...this.agi.map(([m]) => m), "lana", "cesti", "vasiImpasto", "otri"];
  }
  static nuovo(D: MercatoDati, valoriCommercio: MerciKg, e: Economia): Mercato {
    const M = new Mercato(D, { ...valoriCommercio, ...D.valore });
    for (const f of e.famiglie) M.casa(f.id).uso.calzari = (D.agi.calzari as { perPersona: number }).perPersona * persone(f); // i calzari di partenza sono già ai piedi
    return M;
  }
  valore(m: string): number { return this.valori[m] ?? 0; }
  casa(id: number): CasaMercato {
    let c = this.case.get(id);
    if (!c) { this.case.set(id, c = { prodotto: this.prodottoDi(id), beni: {}, uso: {}, tenore: 30, paga: {}, preso: {}, dato: {} }); }
    return c;
  }
  /** cosa coltiva all'inizio una famiglia: quasi tutte i prodotti comuni, poche una specialità */
  private prodottoDi(id: number): string {
    const P = Object.entries(this.dati.orto.prodotti), sp = P.find(([, p]) => p.speciale && id % p.speciale.unaOgni === p.speciale.resto);
    const comuni = P.filter(([, p]) => !p.speciale); return (sp ?? comuni[id % comuni.length])[0];
  }
  /** quante famiglie possono fare ancora questa produzione (Infinity = tutte) */
  postiLiberi(prodotto: string, anno: number, famiglie: number): number {
    const q = this.dati.orto.prodotti[prodotto]?.speciale?.quote.filter((x) => anno >= x.daAnno).at(-1);
    if (!this.dati.orto.prodotti[prodotto]?.speciale) return Infinity;
    let n = 0; for (const c of this.case.values()) if (c.prodotto === prodotto) n++;
    return Math.max(0, Math.ceil((q?.quota ?? 0) * famiglie) - n);
  }
  livello(t: number): string { let n = ""; for (const l of this.dati.tenore.livelli) if (t >= l.da) n = l.nome; return n; }

  // ---------- famiglie che cambiano ----------
  /** una coppia lascia la casa con la sua parte dei beni */
  eredita(da: number, a: number, parti: number, tot: number) {
    const c = this.case.get(da); if (!c) return;
    const n = this.casa(a); n.tenore = c.tenore;
    for (const k of ["beni", "uso"] as const) for (const m of Object.keys(c[k])) { const q = (c[k][m] * parti) / tot; piu(c[k], m, -q); piu(n[k], m, q); }
  }
  /** case vuote: quello che resta va nelle merci comuni; chi è partito (`via`) porta tutto con sé */
  pulisci(e: Economia, via: ReadonlySet<number> = new Set()) {
    const vive = new Set(e.famiglie.map((f) => f.id));
    for (const [id, c] of [...this.case]) if (!vive.has(id)) {
      if (!via.has(id)) for (const [m, q] of Object.entries(c.beni)) e.filiera?.aggiungi(m, q);
      this.case.delete(id);
    }
    for (const id of [...this.lavori.keys()]) if (!vive.has(id)) this.lavori.delete(id);
    for (const [id, b] of [...this.banchi]) if (id !== TESORO && !vive.has(id)) { if (!via.has(id)) for (const [m, q] of Object.entries(b)) this.muovi(e, null, m, q); this.banchi.delete(id); }
  }

  // ---------- magazzini: famiglia o tesoro comune (id 0) ----------
  private ha(e: Economia, f: Famiglia | null, m: string): number {
    if (f) return intera(m) ? f.scorte[m] : this.casa(f.id).beni[m] ?? 0;
    if (m === "farro" || m === "fave") return e.granaio[m];
    return Math.max(0, e.filiera?.disponibile(e, m) ?? 0);
  }
  private muovi(e: Economia, f: Famiglia | null, m: string, q: number) {
    if (f) { if (intera(m)) f.scorte[m] += q; else piu(this.casa(f.id).beni, m, q); }
    else if (intera(m)) e.granaio[m] += q;
    else if (e.filiera) piu(e.filiera.merci, m, q);
  }

  /** pedaggio della chiatta: una parte (0..1) di quello che la carovana porta via passa alla famiglia; ritorna il valore (kg di farro) */
  pedaggio(e: Economia, f: Famiglia, carico: MerciKg, parte: number): number {
    let v = 0;
    for (const m of Object.keys(carico).sort()) {
      if (!this.merci.includes(m) || !(this.valore(m) > 0)) continue; // solo quello che una famiglia usa o può barattare
      const q = intera(m) ? Math.floor(carico[m] * parte) : carico[m] * parte; if (q <= EPS) continue;
      piu(carico, m, -q); this.muovi(e, f, m, q); v += q * this.valore(m);
    }
    return v;
  }

  // ---------- orto ----------
  /** raccolto dell'orto nel passo; ritorna le giornate di casa che ha preso */
  orti(e: Economia, giorni: number, mese: number): number {
    const O = this.dati.orto; let g = 0;
    for (const f of e.famiglie) {
      const quota = (this.ortoM2.get(f.id) ?? 0) / O.misuraM2;
      if (quota <= 0) continue;
      const c = this.casa(f.id), P = O.prodotti[c.prodotto];
      const braccia = Math.min(1, (f.donne + 0.5 * f.uomini + 0.5 * f.anziani + 0.25 * f.bambini) / O.bracciaPiene);
      const kg = (P.kgAnno * P.mesi[mese] * giorni) / (365 / 12) * quota * braccia;
      this.muovi(e, f, P.merce, intera(P.merce) ? Math.round(kg) : kg);
      g += (O.giornateAnno * giorni / 365) * quota * braccia;
    }
    return g;
  }

  // ---------- paga ----------
  static lavoroDi(p: Posto, fase: string): string { return p.tipo === "bottega" ? p.mestiere! : p.tipo === "pascolo" ? "pascolo" : fase; }
  segna(fam: number, lavoro: string, giornate: number) {
    if (giornate <= 0) return;
    let l = this.lavori.get(fam); if (!l) this.lavori.set(fam, l = new Map());
    l.set(lavoro, (l.get(lavoro) ?? 0) + giornate);
  }
  /** merci che escono da un lavoro e si possono dare come paga */
  prodottiDi(e: Economia, lavoro: string): string[] {
    const s = this.dati.paga.prodotti[lavoro];
    if (s) return s;
    const F = e.filiera, M = F?.mestieri.mestieri[lavoro];
    return M ? [...new Set(Object.values(M.ricette).flatMap((r) => Object.keys(r.prodotti)))].filter((m) => !F!.mestieri.merci[m]?.attrezzo && !this.dati.paga.mai?.includes(m) && this.valore(m) > 0) : [];
  }
  /** paga `oltre` giornate su quelle segnate; ritorna la parte non pagata (0..1) e il valore dato (kg di farro) */
  paga(e: Economia, f: Famiglia, oltre: number): { nonPagato: number; valore: number } {
    const P = this.dati.paga, l = this.lavori.get(f.id), c = this.casa(f.id), tot = l ? [...l.values()].reduce((a, b) => a + b, 0) : 0;
    this.lavori.delete(f.id); c.paga = {};
    if (tot <= 0 || oltre <= 0) return { nonPagato: 0, valore: 0 };
    const deve = Math.min(oltre, tot) * P.valoreGiornata; let resta = deve;
    const kcal = e.kcalFamiglia(f);
    const dai = (m: string, max: number) => {
      const v = this.valore(m); if (!(v > 0) || max <= EPS) return;
      let q = Math.min(max / v, this.ha(e, null, m));
      // latte, carne e formaggio: non più di quanto la famiglia mangia prima che si guasti
      if (typeof this.dati.cibi[m] === "object") q = Math.min(q, Math.max(0, this.riservaCibo(m, kcal) - this.ha(e, f, m))); if (intera(m)) q = Math.floor(q);
      if (q <= EPS) return;
      this.muovi(e, null, m, -q); this.muovi(e, f, m, q); piu(c.paga, m, q); resta -= q * v;
    };
    // coi prodotti di quel lavoro
    for (const [lav, g] of l!) {
      const mm = this.prodottiDi(e, lav); let quota = Math.min(oltre, tot) * (g / tot) * P.valoreGiornata * P.quotaProdotto;
      for (const m of mm) { const prima = resta; dai(m, Math.min(resta, quota)); quota -= prima - resta; }
    }
    // poi col grano e le fave, poi con quello che c'è
    for (const m of e.granaio.farro >= e.granaio.fave ? ["farro", "fave"] : ["fave", "farro"]) dai(m, resta);
    for (const m of P.altre) if (resta > 1) dai(m, resta);
    return { nonPagato: resta > 1 ? resta / deve : 0, valore: deve - resta };
  }

  // ---------- mercato ----------
  private giorniCibo(e: Economia, f: Famiglia, kcal: number): number { return kcal > 0 ? (f.scorte.farro * e.dati.kcalKg.farro + f.scorte.fave * e.dati.kcalKg.fave) / kcal : 999; }
  /** kg di un cibo vario che la famiglia mangia nei giorni di riserva */
  private riservaCibo(m: string, kcal: number): number { const C = this.dati.cibi[m] as { kcal: number; quotaMax: number }; return (kcal * C.quotaMax * Math.min(this.dati.mercato.giorniCibiVari, (C as { vitaGiorni?: number }).vitaGiorni ?? 999)) / C.kcal; }
  private kcalTutti = 0;
  /** quanto vuole di una merce (0 = basta così) */
  private vuole(e: Economia, f: Famiglia | null, m: string, kcal: number): number {
    const K = this.dati.mercato;
    if (!f) { // il tesoro compra quello che manca alla comunità
      if (m === "farro" || m === "fave") return Infinity;
      if (m === "legna") return Math.max(0, 50 * K.legnaTieneKg - e.granaio.legna);
      return Math.max(0, (e.filiera?.obiettivo(e, m) ?? 0) - this.ha(e, null, m));
    }
    if (m === "farro" || m === "fave") return Math.max(0, K.giorniCiboVuole - this.giorniCibo(e, f, kcal)) * kcal / e.dati.kcalKg[m];
    if (m === "legna") return Math.max(0, K.legnaVuoleKg - f.scorte.legna);
    const A = this.dati.agi[m], c = this.casa(f.id);
    if (typeof A === "object") return Math.max(0, A.perPersona * persone(f) - (c.uso[m] ?? 0) - (c.beni[m] ?? 0));
    return typeof this.dati.cibi[m] === "object" ? Math.max(0, this.riservaCibo(m, kcal) - (c.beni[m] ?? 0)) : 0;
  }
  /** quanto può dare di una merce senza restare scoperto */
  private avanza(e: Economia, f: Famiglia | null, m: string, kcal: number): number {
    const K = this.dati.mercato;
    if (!f) {
      if (m === "farro" || m === "fave") return Math.max(0, (e.granaio.farro * e.dati.kcalKg.farro + e.granaio.fave * e.dati.kcalKg.fave) / Math.max(1, this.kcalTutti) - K.tesoroGiorniCibo) > 0 ? e.granaio[m] / 2 : 0;
      return typeof this.dati.agi[m] === "object" ? this.ha(e, null, m) : Math.max(0, this.ha(e, null, m) - (m === "legna" ? 0 : (e.filiera?.obiettivo(e, m) ?? 0) * K.tesoroObiettivo));
    }
    if (m === "farro" || m === "fave") return Math.min(f.scorte[m], Math.max(0, this.giorniCibo(e, f, kcal) - K.giorniCiboTiene) * kcal / e.dati.kcalKg[m]);
    if (m === "legna") return Math.max(0, f.scorte.legna - K.legnaTieneKg);
    const A = this.dati.agi[m], c = this.casa(f.id), n = c.beni[m] ?? 0;
    if (typeof A === "object") return Math.min(n, Math.max(0, n + (c.uso[m] ?? 0) - A.perPersona * persone(f))); // mai più di quanto ha in casa: quelli in uso non si vendono
    return typeof this.dati.cibi[m] === "object" ? Math.max(0, n - this.riservaCibo(m, kcal)) : n;
  }
  private kgPezzo(m: string): number { return this.dati.mercato.trasporto.pesoPezzo[m] ?? 1; }
  /**
   * Un passo del mercato. Con un mercato in piedi (`strada`) dura due giornate: nella prima ognuno porta sui banchi quello che gli avanza,
   * quanto ne regge a spalla da casa sua; poi si scambia solo quello che è sui banchi, e nella seconda ognuno riporta a casa il suo.
   * Senza mercato si baratta tra vicini, una volta al mese, come prima. Ritorna le giornate spese a portare.
   */
  passo(e: Economia, mese: number): number {
    if (this.fase && !this.strada) { this.scarica(e); return 0; } // il mercato non c'è più: ognuno si riprende la sua merce
    if (this.fase === "andata") { this.tieniMercato(e, true); this.fase = "ritorno"; return 0; }
    if (this.fase === "ritorno") this.scarica(e);
    if (mese === this.mese) return 0;
    this.mese = mese;
    if (!this.strada) { this.tieniMercato(e); return 0; }
    return this.porta(e);
  }
  private scarica(e: Economia) {
    const fam = new Map(e.famiglie.map((f) => [f.id, f]));
    for (const [id, b] of this.banchi) for (const [m, q] of Object.entries(b)) this.muovi(e, fam.get(id) ?? null, m, q);
    this.banchi.clear(); this.fase = "";
  }
  /** kg che una famiglia porta a spalla in una giornata di mercato, e giornate che ci mette per kg */
  private carico(f: Famiglia): { kg: number; giornateKg: number } {
    const T = this.dati.mercato.trasporto, ore = (2 * (this.strada?.get(f.id) ?? 0) * T.percorso) / 1000 / T.kmOra;
    const viaggi = Math.min(T.viaggiMax, ore > 0 ? Math.floor(T.oreMax / ore) : T.viaggiMax);
    return { kg: viaggi * T.kgViaggio * (f.uomini + f.donne), giornateKg: ore / 8 / T.kgViaggio };
  }
  private porta(e: Economia): number {
    const K = this.dati.mercato, kcal = new Map(e.famiglie.map((f) => [f.id, e.kcalFamiglia(f)])), kc = (f: Famiglia | null) => (f ? kcal.get(f.id)! : 0);
    this.kcalTutti = [...kcal.values()].reduce((a, b) => a + b, 0); this.banchi.clear(); let giornate = 0;
    const tutti: (Famiglia | null)[] = [...e.famiglie, null], cercate = this.merci.filter((m) => this.valore(m) > 0 && tutti.some((f) => (f || !K.moneta.includes(m)) && this.vuole(e, f, m, kc(f)) > EPS));
    // prima quello che vale di più a parità di peso
    const ordine = [...cercate].sort((a, b) => this.valore(b) / this.kgPezzo(b) - this.valore(a) / this.kgPezzo(a) || (a < b ? -1 : 1));
    for (const f of tutti) {
      const c = f ? this.carico(f) : { kg: K.trasporto.tesoroKg, giornateKg: 0 }, banco: MerciKg = {}; let resta = c.kg;
      // quanto vale quello che cerca: di grano, fave e legna porta solo quanto serve a pagarlo
      let spesa = this.merci.reduce((t, m) => { const q = this.vuole(e, f, m, kc(f)); return t + (Number.isFinite(q) ? q * this.valore(m) : 0); }, 0);
      const carica = (m: string, max: number) => { const w = this.kgPezzo(m); let q = Math.min(max, resta / w); if (intera(m)) q = Math.floor(q); if (q <= EPS) return; this.muovi(e, f, m, -q); piu(banco, m, q); resta -= q * w; spesa -= q * this.valore(m); };
      for (const m of ordine) if (!K.moneta.includes(m)) carica(m, this.avanza(e, f, m, kc(f)));
      for (const m of K.moneta) { const cerca = cercate.includes(m); if (spesa > EPS || cerca) carica(m, Math.min(this.avanza(e, f, m, kc(f)), cerca ? Infinity : Math.max(0, spesa) / this.valore(m))); }
      if (Object.keys(banco).length) { this.banchi.set(f?.id ?? TESORO, banco); giornate += (c.kg - resta) * c.giornateKg; }
    }
    if (this.banchi.size) this.fase = "andata";
    return giornate;
  }
  /** Scambi: chi cerca una merce la prende da chi ne ha in più, e paga con quello che gli avanza. `banchi`: conta solo la merce portata al mercato. */
  tieniMercato(e: Economia, banchi = false) {
    this.ultimo = {};
    const K = this.dati.mercato, kcal = new Map(e.famiglie.map((f) => [f.id, e.kcalFamiglia(f)])), id = (f: Famiglia | null) => f?.id ?? TESORO, kc = (f: Famiglia | null) => (f ? kcal.get(f.id)! : 0);
    /** merce presa oggi: non si rivende nello stesso mercato */ const presa = new Map<number, MerciKg>();
    const offerta = (f: Famiglia | null, m: string) => (banchi ? Math.max(0, (this.banchi.get(id(f))?.[m] ?? 0) - (presa.get(id(f))?.[m] ?? 0)) : this.avanza(e, f, m, kc(f)));
    const cerca = (f: Famiglia | null, m: string) => Math.max(0, this.vuole(e, f, m, kc(f)) - (banchi ? (this.banchi.get(id(f))?.[m] ?? 0) : 0));
    const sposta = (f: Famiglia | null, m: string, q: number) => {
      if (!banchi) { this.muovi(e, f, m, q); return; }
      let b = this.banchi.get(id(f)); if (!b) this.banchi.set(id(f), b = {}); piu(b, m, q);
      if (q > 0) { let p = presa.get(id(f)); if (!p) presa.set(id(f), p = {}); piu(p, m, q); }
    };
    this.kcalTutti = [...kcal.values()].reduce((a, b) => a + b, 0);
    for (const f of e.famiglie) { const c = this.casa(f.id); c.preso = {}; c.dato = {}; }
    const fam = [...e.famiglie].sort((a, b) => a.id - b.id), k = fam.length ? e.passo % fam.length : 0;
    const giro: (Famiglia | null)[] = [...fam.slice(k), ...fam.slice(0, k), null]; // ogni mese comincia una famiglia diversa, il tesoro per ultimo
    // chi vende per pagare: prima quello che si guasta, il pane per ultimo
    const paga = [...this.merci].sort((a, b) => (K.moneta.includes(a) ? 1 : 0) - (K.moneta.includes(b) ? 1 : 0));
    for (const m of this.merci) {
      const v = this.valore(m); if (!(v > 0)) continue;
      const chi = giro.filter((f) => offerta(f, m) > EPS);
      for (const C of giro) for (const V of chi) {
        if (V === C) continue;
        for (const g of paga) {
          if (g === m || (cereale(g) && cereale(m))) continue;
          const vuole = cerca(C, m); if (vuole <= EPS) break;
          const vg = this.valore(g), offre = offerta(C, g); if (!(vg > 0) || offre <= EPS) continue;
          const accetta = V && K.moneta.includes(g) ? Infinity : cerca(V, g); if (accetta <= EPS) continue;
          const va = Math.min(vuole * v, offerta(V, m) * v, offre * vg, accetta * vg);
          let qg = va / vg; if (intera(g)) qg = Math.floor(qg);
          let q = (qg * vg) / v; if (intera(m)) q = Math.floor(q);
          if (qg <= EPS || q <= EPS) continue;
          sposta(C, g, -qg); sposta(V, g, qg); sposta(V, m, -q); sposta(C, m, q);
          piu(this.ultimo, m, q); piu(this.ultimo, g, qg);
          for (const [f, su, giu] of [[C, m, g], [V, g, m]] as const) if (id(f) !== TESORO) { const c = this.casa(id(f)); piu(c.preso, su, su === m ? q : qg); piu(c.dato, giu, giu === m ? q : qg); }
        }
      }
    }
  }

  // ---------- consumi ----------
  /** cibi della dispensa mangiati in casa: ritorna le kcal, al massimo quotaCibiMax di quelle chieste */
  mangia(f: Famiglia, kcal: number): number {
    const c = this.case.get(f.id); let avute = 0;
    if (!c || kcal <= 0) return 0;
    for (const [m, C] of this.cibi) {
      const max = Math.min(C.quotaMax * kcal, this.dati.quotaCibiMax * kcal - avute, (c.beni[m] ?? 0) * C.kcal);
      if (max > 0) { piu(c.beni, m, -max / C.kcal); avute += max; }
    }
    return avute;
  }
  /** beni messi in uso, usura, cibi che si guastano, tenore di vita */
  fineGiornata(e: Economia, f: Famiglia, giorni: number, frazioneAnno: number) {
    const c = this.casa(f.id), T = this.dati.tenore, n = persone(f), kcal = e.kcalFamiglia(f); let agi = 0, vari = 0;
    if (n <= 0) return;
    for (const [m, A] of this.agi) {
      const ora = (c.uso[m] ?? 0) * (1 - Math.min(1, giorni / (365 * A.durataAnni))), q = Math.min(c.beni[m] ?? 0, Math.max(0, A.perPersona * n - ora));
      if (q > 0) { piu(c.beni, m, -q); if (e.filiera) e.filiera.uso[A.uso] = (e.filiera.uso[A.uso] ?? 0) + q; }
      if (ora + q > EPS) c.uso[m] = ora + q; else delete c.uso[m];
      agi += Math.min(1, (ora + q) / (A.perPersona * n)) / this.agi.length;
    }
    for (const [m, C] of this.cibi) {
      if ((c.beni[m] ?? 0) * C.kcal > kcal * C.quotaMax * 5) vari++; // ne ha per almeno cinque giorni
      if (c.beni[m]) piu(c.beni, m, -c.beni[m] * Math.min(1, giorni / C.vitaGiorni));
    }
    const meta = 100 * (T.pesoDispensa * Math.min(1, this.giorniCibo(e, f, kcal) / T.giorniDispensa) + T.pesoCibi * Math.min(1, vari / T.cibiVari) + T.pesoAgi * agi);
    c.tenore += (meta - c.tenore) * Math.min(1, T.velocitaAnno * frazioneAnno);
  }
  private quota(fam: number): number { return (this.case.get(fam)?.tenore ?? 0) / 100; }
  /** chi vive meglio è più contento, fa più figli e ne perde meno */
  calma(fam: number): number { return this.dati.tenore.calmaMax * this.quota(fam); }
  nascite(fam: number): number { return 1 + this.dati.tenore.nasciteMax * this.quota(fam); }
  morteBambini(fam: number): number { return 1 - this.dati.tenore.morteBambiniMax * this.quota(fam); }

  // ---------- impronta e salvataggio ----------
  impronta(): number[] {
    const v = [-40, this.mese], testo = (s: string) => { v.push(s.length); for (let i = 0; i < s.length; i++) v.push(s.charCodeAt(i)); };
    for (const [id, c] of [...this.case].sort((a, b) => a[0] - b[0])) {
      v.push(-41, id, Math.round(c.tenore * 1e4)); testo(c.prodotto);
      for (const o of [c.beni, c.uso]) { v.push(-42); for (const m of Object.keys(o).sort()) { testo(m); v.push(Math.round(o[m] * 1e5)); } }
    }
    for (const [id, l] of [...this.lavori].sort((a, b) => a[0] - b[0])) { v.push(-43, id); for (const [k, g] of [...l].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { testo(k); v.push(Math.round(g * 1e4)); } }
    if (this.fase) { v.push(-44, this.fase === "andata" ? 1 : 2); for (const [id, b] of [...this.banchi].sort((a, c) => a[0] - c[0])) { v.push(-45, id); for (const m of Object.keys(b).sort()) { testo(m); v.push(Math.round(b[m] * 1e5)); } } }
    return v;
  }
  toJSON(): MercatoSalvato {
    return { mese: this.mese, case: [...this.case].map(([id, c]) => ({ id, prodotto: c.prodotto, beni: { ...c.beni }, uso: { ...c.uso }, tenore: c.tenore, paga: { ...c.paga }, preso: { ...c.preso }, dato: { ...c.dato } })),
      ...(this.lavori.size ? { lavori: [...this.lavori].map(([id, l]) => [id, [...l]] as [number, [string, number][]]) } : {}),
      ...(this.fase ? { fase: this.fase, banchi: [...this.banchi].map(([id, b]) => [id, { ...b }] as [number, MerciKg]) } : {}) };
  }
  static fromJSON(D: MercatoDati, valoriCommercio: MerciKg, s: MercatoSalvato): Mercato {
    const M = new Mercato(D, { ...valoriCommercio, ...D.valore }), male = (): never => { throw new Error("Salvataggio danneggiato: orti e mercato"); };
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : male());
    const nome = (k: string) => { if (!(M.valore(k) > 0)) male(); return k; };
    const mappa = (o: MerciKg | undefined) => Object.fromEntries(Object.entries(o ?? {}).map(([k, x]) => [nome(k), num(x)]));
    if (!s || !Array.isArray(s.case)) male();
    M.mese = Number.isInteger(s.mese) ? s.mese : -1;
    for (const c of s.case) {
      if (!Number.isInteger(c.id) || !Object.hasOwn(D.orto.prodotti, c.prodotto)) male();
      M.case.set(c.id, { prodotto: c.prodotto, beni: mappa(c.beni), uso: mappa(c.uso), tenore: Math.min(100, num(c.tenore)), paga: mappa(c.paga), preso: mappa(c.preso), dato: mappa(c.dato) });
    }
    for (const [id, l] of s.lavori ?? []) M.lavori.set(num(id), new Map(l.map(([k, g]) => [String(k), num(g)])));
    if (s.fase) { if (s.fase !== "andata" && s.fase !== "ritorno") male(); M.fase = s.fase; for (const [id, b] of s.banchi ?? []) M.banchi.set(num(id), mappa(b)); }
    return M;
  }
}
