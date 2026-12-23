// Terra, contributo e granaio comune (piano "Blocco 1", approvato dall'utente 2026-12-22): chi possiede i campi, a chi va il
// raccolto, quanto versa al tesoro, quando il granaio aiuta, quanto è scontenta ogni famiglia. Niente World e niente Math.random.
// La proprietà è una quota dentro un campo (strisce di una famiglia nella zona disegnata), in m² interi: quello che non è
// di una famiglia è della comunità, quindi la somma torna sempre con gli ettari del campo.
import type { Alimento, Economia, Famiglia, Posto } from "./economy";

export type Contributo = "nessuno" | "leggero" | "medio" | "pesante";
export type RegolaGranaio = "aperto" | "mezza" | "chiuso";
export const CONTRIBUTI: Contributo[] = ["nessuno", "leggero", "medio", "pesante"];
export const REGOLE_GRANAIO: RegolaGranaio[] = ["aperto", "mezza", "chiuso"];
export type Causa = "contributo" | "fame" | "granaioChiuso" | "lavoroNonPagato";
export const CAUSE: Causa[] = ["contributo", "fame", "granaioChiuso", "lavoroNonPagato"];

export interface TerraDati {
  campoFamigliaHa: number;
  /** resa delle strisce di famiglia rispetto alla terra comune */
  resaFamiglia: number;
  /** persone per ettaro che le famiglie mandano comunque sulla loro terra */
  lavoratoriHaFamiglia: number; terraFamiglieInizioHa: number;
  contributi: Record<Contributo, number>;
  /** parte del fabbisogno che il granaio dà a chi ha finito le scorte */
  granaio: Record<RegolaGranaio, number>;
  inizio: { contributo: Contributo; granaio: RegolaGranaio };
  giornateDovuteAdultoAnno: number;
  /** sotto tanti giorni di cibo in casa la famiglia si fa avanti per prima per lavorare */
  giorniDispensaSicura: number;
  malcontento: { velocitaAnno: number; contributo: Record<Contributo, number>; fame: number; fameMax: number; granaioChiuso: number; lavoroNonPagato: number };
  partenze: { soglia: number; passi: number; probAnno: number };
}

/** Conto di una famiglia con la comunità. */
export interface ContoFamiglia {
  malcontento: number; // 0..100
  /** giornate simboliche di fila sopra la soglia delle partenze */
  sopra: number;
  /** giornate di lavoro date alla comunità in quest'anno */
  giornate: number;
  /** le cause di adesso (quanto pesa ognuna) */
  cause: Record<Causa, number>;
}
/** quante famiglie e persone sono partite in un passo */
export interface Partenza { famiglia: number; persone: number; causa: Causa }

export interface TerraSalvata {
  contributo: Contributo; granaio: RegolaGranaio;
  quote: [number, [number, number][]][]; lavoro: [number, [number, number][]][];
  diritti: Record<Alimento, [number, number][]>;
  conti: (ContoFamiglia & { id: number })[];
  comune?: [number, number][];
}

const M2 = 10_000;
const AL: Alimento[] = ["farro", "fave"];
const somma = (m: Map<number, number>) => { let t = 0; for (const v of m.values()) t += v; return t; };
const piu = (m: Map<number, number>, k: number, v: number) => { if (v > 0) m.set(k, (m.get(k) ?? 0) + v); };
const causeZero = (): Record<Causa, number> => ({ contributo: 0, fame: 0, granaioChiuso: 0, lavoroNonPagato: 0 });

export class Terra {
  contributo: Contributo;
  granaio: RegolaGranaio;
  /** campo → famiglia → m² suoi */
  quote = new Map<number, Map<number, number>>();
  /** campo → famiglia → giornate lavorate lì dall'ultimo raccolto */
  lavoro = new Map<number, Map<number, number>>();
  /** grano mietuto e non ancora arrivato al granaio: quanto spetta a ognuno (0 = comunità) */
  diritti: Record<Alimento, Map<number, number>> = { farro: new Map(), fave: new Map() };
  conti = new Map<number, ContoFamiglia>();
  /** esito dell'ultimo passo, per l'interfaccia (non è stato) */
  ultimo = { alleFamiglieKg: 0, contributoKg: 0, pagatoKg: 0, partenze: [] as Partenza[] };
  /** giornate per la comunità non ancora messe in conto (chi arriva a un cantiere a metà giornata si conta al passo dopo) */
  private comune = new Map<number, number>();

  constructor(public dati: TerraDati) { this.contributo = dati.inizio.contributo; this.granaio = dati.inizio.granaio; }

  static nuova(D: TerraDati, e: Economia): Terra {
    const t = new Terra(D);
    t.assegna(e, e.posti.filter((p) => p.tipo === "campo" && p.coltura === "farro"), Math.round(D.terraFamiglieInizioHa * M2));
    return t;
  }

  // ---------- proprietà ----------
  /** m² della famiglia in tutti i campi */
  terraDi(fam: number): number { let t = 0; for (const q of this.quote.values()) t += q.get(fam) ?? 0; return t; }
  private totaleM2(p: Posto): number { return Math.round(p.ettari * M2); }
  /** m² della comunità in un campo */
  comuneM2(p: Posto): number { return p.tipo === "campo" ? Math.max(0, this.totaleM2(p) - somma(this.quote.get(p.id) ?? new Map())) : 0; }

  /** Terra comune di questi campi alle famiglie che ne hanno meno della misura, fino a `maxM2`; ritorna famiglie e m² dati. */
  assegna(e: Economia, campi: Posto[], maxM2 = Infinity): { famiglie: number; m2: number } {
    const misura = Math.round(this.dati.campoFamigliaHa * M2);
    let dati = 0; const chi = new Set<number>();
    const liberi = campi.map((p) => ({ p, m2: this.comuneM2(p) }));
    for (const f of [...e.famiglie].sort((a, b) => this.terraDi(a.id) - this.terraDi(b.id) || a.id - b.id)) {
      let manca = Math.min(misura - this.terraDi(f.id), maxM2 - dati);
      for (const c of liberi) {
        const q = Math.min(manca, c.m2);
        if (q <= 0) continue;
        this.dai(c.p.id, f.id, q); c.m2 -= q; manca -= q; dati += q; chi.add(f.id);
      }
    }
    return { famiglie: chi.size, m2: dati };
  }
  private dai(posto: number, fam: number, m2: number) {
    let q = this.quote.get(posto); if (!q) this.quote.set(posto, q = new Map());
    piu(q, fam, m2);
  }
  /** il campo è cambiato di misura o è stato chiuso: la terra di famiglia che non ci sta più passa alla terra comune degli altri campi, finché ce n'è */
  aggiornaCampo(e: Economia, id: number) {
    const q = this.quote.get(id), p = e.posti.find((x) => x.id === id);
    if (!p) this.lavoro.delete(id);
    if (!q) return;
    const tot = somma(q), nuovo = p ? Math.min(tot, this.totaleM2(p)) : 0;
    if (nuovo >= tot) return;
    const fuori: [number, number][] = [];
    for (const [fam, m2] of [...q]) {
      const resta = Math.floor((m2 * nuovo) / tot);
      fuori.push([fam, m2 - resta]);
      if (resta > 0) q.set(fam, resta); else q.delete(fam);
    }
    if (!q.size) this.quote.delete(id);
    for (const c of e.posti) {
      if (c.tipo !== "campo" || c.id === id) continue;
      let libero = this.comuneM2(c);
      for (const v of fuori) { const d = Math.min(v[1], libero); if (d > 0) { this.dai(c.id, v[0], d); v[1] -= d; libero -= d; } }
    }
  }
  /** Una coppia lascia la casa: porta via la sua parte della terra (parti/tot), senza creare né perdere un metro. */
  eredita(da: number, a: number, parti: number, tot: number) {
    for (const q of this.quote.values()) {
      const m2 = q.get(da); if (!m2) continue;
      const v = Math.floor((m2 * parti) / tot);
      if (v <= 0) continue;
      if (m2 - v > 0) q.set(da, m2 - v); else q.delete(da);
      piu(q, a, v);
    }
    const c = this.conti.get(da);
    if (c) this.conti.set(a, { malcontento: c.malcontento, sopra: 0, giornate: 0, cause: { ...c.cause } });
  }
  /** famiglie che non ci sono più: la terra torna comune, il grano che spettava loro va alla comunità */
  pulisci(e: Economia) {
    const vive = new Set(e.famiglie.map((f) => f.id));
    for (const M of [this.quote, this.lavoro]) for (const [id, q] of [...M]) {
      for (const fam of [...q.keys()]) if (!vive.has(fam)) q.delete(fam);
      if (!q.size) M.delete(id);
    }
    for (const a of AL) { const d = this.diritti[a]; for (const [fam, kg] of [...d]) if (fam !== 0 && !vive.has(fam)) { d.delete(fam); piu(d, 0, kg); } }
    for (const id of [...this.conti.keys()]) if (!vive.has(id)) this.conti.delete(id);
  }

  // ---------- raccolto ----------
  segnaCampo(posto: number, fam: number, giornate: number) {
    let l = this.lavoro.get(posto); if (!l) this.lavoro.set(posto, l = new Map());
    piu(l, fam, giornate);
  }
  /** resa di tutto il campo rispetto alla terra comune: le strisce di famiglia rendono di più */
  fattoreResa(p: Posto): number {
    const tot = this.totaleM2(p);
    return tot > 0 ? 1 + ((this.dati.resaFamiglia - 1) * (tot - this.comuneM2(p))) / tot : 1;
  }
  /** Mietuti `kg` in questo campo: la parte delle strisce di famiglia è dei padroni, quella comune di chi ha lavorato il campo. */
  mietuto(p: Posto, kg: number) {
    if (kg <= 0) return;
    const d = this.diritti[p.coltura!], F = this.dati.resaFamiglia, tot = Math.max(1, this.totaleM2(p) * this.fattoreResa(p)), q = this.quote.get(p.id), l = this.lavoro.get(p.id);
    if (q) for (const [fam, m2] of q) piu(d, fam, (kg * m2 * F) / tot);
    const comune = (kg * this.comuneM2(p)) / tot, g = l ? somma(l) : 0;
    if (g > 0) for (const [fam, x] of l!) piu(d, fam, (comune * x) / g);
    else piu(d, 0, comune); // nessuno ci ha lavorato: resta alla comunità
  }
  /** Grano pronto (già tolta la semente): a ognuno il suo, meno il contributo. Il resto e gli arrotondamenti vanno al granaio. */
  distribuisci(e: Economia, a: Alimento, kg: number) {
    if (kg <= 0) return;
    const d = this.diritti[a], tot = somma(d), c = this.dati.contributi[this.contributo];
    let dato = 0;
    if (tot > 0) {
      for (const f of e.famiglie) {
        const sua = (kg * (d.get(f.id) ?? 0)) / tot, q = Math.floor(sua * (1 - c));
        f.scorte[a] += q; dato += q; this.ultimo.contributoKg += Math.floor(sua) - q;
      }
      const resta = Math.max(0, 1 - kg / tot);
      if (resta < 1e-9) d.clear(); else for (const [k, v] of d) d.set(k, v * resta);
    }
    e.granaio[a] += kg - dato; this.ultimo.alleFamiglieKg += dato;
  }
  /** Niente più grano di questa coltura nei campi o sulle aie: quello che non è arrivato è andato perso, i conti si chiudono. */
  chiudiRaccolto(e: Economia) {
    for (const a of AL) {
      if (!this.diritti[a].size) continue;
      const inGiro = e.posti.some((p) => p.tipo === "campo" && p.coltura === a && p.covoniKg > 0)
        || e.aie.some((A) => A.covoni[a] > 0 || A.grano[a] > 0 || A.aiata?.coltura === a);
      if (!inGiro) this.diritti[a].clear();
    }
  }

  // ---------- lavoro per la comunità ----------
  /** la dispensa della famiglia dura meno dei giorni di sicurezza */
  bisognosa(e: Economia, f: Famiglia): boolean {
    return AL.reduce((t, a) => t + f.scorte[a] * e.dati.kcalKg[a], 0) < e.kcalFamiglia(f) * this.dati.giorniDispensaSicura;
  }
  inizioPasso(e: Economia) {
    this.ultimo = { alleFamiglieKg: 0, contributoKg: 0, pagatoKg: 0, partenze: [] };
    if (e.passo % e.dati.passiPerAnno === 0) for (const c of this.conti.values()) c.giornate = 0;
  }
  /** Tutto il lavoro che non è nei campi (opere, legna, greggi, botteghe) è per la comunità. */
  segnaComune(fam: number, giornate: number) { piu(this.comune, fam, giornate); }
  conto(fam: number): ContoFamiglia {
    let c = this.conti.get(fam);
    if (!c) this.conti.set(fam, c = { malcontento: 0, sopra: 0, giornate: 0, cause: causeZero() });
    return c;
  }
  giornateDovute(f: Famiglia): number { return (f.uomini + f.donne) * this.dati.giornateDovuteAdultoAnno; }
  /** Oltre le giornate dovute il tesoro dà il cibo di un uomo per ogni giornata; ritorna la parte non pagata (0..1) per famiglia. */
  paga(e: Economia): Map<number, number> {
    const nonPagato = new Map<number, number>(), K = e.dati;
    for (const f of e.famiglie) {
      const g = this.comune.get(f.id) ?? 0; if (g <= 0) continue;
      const c = this.conto(f.id), prima = c.giornate; c.giornate += g;
      const oltre = Math.max(0, c.giornate - Math.max(prima, this.giornateDovute(f)));
      if (e.mercato) { // paga coi prodotti del lavoro, cibo o merci
        const r = e.mercato.paga(e, f, oltre); this.ultimo.pagatoKg += r.valore;
        if (r.nonPagato > 0) nonPagato.set(f.id, r.nonPagato);
        continue;
      }
      let kcal = oltre * K.kcalGiorno.uomini; const chieste = kcal;
      for (const a of AL) {
        const kg = Math.min(e.granaio[a], Math.floor(kcal / K.kcalKg[a]));
        if (kg <= 0) continue;
        e.granaio[a] -= kg; f.scorte[a] += kg; kcal -= kg * K.kcalKg[a]; this.ultimo.pagatoKg += kg;
      }
      if (kcal > K.kcalKg.farro) nonPagato.set(f.id, kcal / chieste); // il resto sotto un chilo non conta
    }
    this.comune.clear();
    return nonPagato;
  }

  // ---------- malcontento e partenze ----------
  /** kcal che il granaio può dare in questo passo a una famiglia che ne chiede `chieste` */
  razione(chieste: number): number { return this.granaio === "aperto" ? Infinity : chieste * this.dati.granaio[this.granaio]; }

  aggiornaMalcontento(e: Economia, f: Famiglia, copertura: number, nonPagato: number, frazioneAnno: number) {
    const D = this.dati.malcontento, c = this.conto(f.id), fame = Math.max(0, 1 - copertura);
    const pieno = e.granaio.farro + e.granaio.fave > 0;
    c.cause = {
      contributo: D.contributo[this.contributo],
      fame: Math.min(D.fameMax, D.fame * fame),
      granaioChiuso: fame > 0.01 && this.granaio !== "aperto" && pieno ? D.granaioChiuso : 0,
      lavoroNonPagato: D.lavoroNonPagato * nonPagato,
    };
    const meta = Math.max(0, Math.min(100, CAUSE.reduce((t, k) => t + c.cause[k], 0)) - (e.mercato?.calma(f.id) ?? 0));
    c.malcontento += (meta - c.malcontento) * Math.min(1, D.velocitaAnno * frazioneAnno);
    c.sopra = c.malcontento >= this.dati.partenze.soglia ? c.sopra + 1 : 0;
  }
  /** la causa che pesa di più adesso; null = nessuna */
  causaPrincipale(c: ContoFamiglia): Causa | null {
    let k: Causa | null = null;
    for (const x of CAUSE) if (c.cause[x] > (k ? c.cause[k] : 0)) k = x;
    return k;
  }
  /** Famiglie scontente da molte giornate che se ne vanno, con le loro scorte: la terra torna comune. */
  partenze(e: Economia, frazioneAnno: number): Partenza[] {
    const P = this.dati.partenze, out: Partenza[] = [];
    for (const f of [...e.famiglie].sort((a, b) => a.id - b.id)) {
      const c = this.conti.get(f.id);
      if (!c || c.sopra < P.passi || e.rng.int(1_000_000) >= Math.round(P.probAnno * frazioneAnno * 1_000_000)) continue;
      out.push({ famiglia: f.id, persone: f.uomini + f.donne + f.anziani + f.bambini, causa: this.causaPrincipale(c) ?? "contributo" });
    }
    if (out.length) {
      const via = new Set(out.map((x) => x.famiglia));
      e.famiglie = e.famiglie.filter((f) => !via.has(f.id));
      e.assegnati = e.assegnati.filter((a) => !via.has(a.famiglia));
      this.pulisci(e); e.mercato?.pulisci(e, via); e.pulisciDiretti();
    }
    this.ultimo.partenze = out;
    return out;
  }

  // ---------- impronta e salvataggio ----------
  impronta(): number[] {
    const v = [-30, CONTRIBUTI.indexOf(this.contributo), REGOLE_GRANAIO.indexOf(this.granaio)];
    const mappa = (m: Map<number, number>, k = 1) => { v.push(m.size); for (const [a, b] of [...m].sort((x, y) => x[0] - y[0])) v.push(a, Math.round(b * k)); };
    for (const [id, q] of [...this.quote].sort((a, b) => a[0] - b[0])) { v.push(-31, id); mappa(q); }
    for (const [id, q] of [...this.lavoro].sort((a, b) => a[0] - b[0])) { v.push(-32, id); mappa(q, 1e4); }
    for (const a of AL) mappa(this.diritti[a], 1e4);
    for (const [id, c] of [...this.conti].sort((a, b) => a[0] - b[0])) v.push(id, Math.round(c.malcontento * 1e4), c.sopra, Math.round(c.giornate * 1e4));
    if (this.comune.size) mappa(this.comune, 1e4);
    return v;
  }
  toJSON(): TerraSalvata {
    const due = (M: Map<number, Map<number, number>>) => [...M].map(([id, q]) => [id, [...q]] as [number, [number, number][]]);
    return { contributo: this.contributo, granaio: this.granaio, quote: due(this.quote), lavoro: due(this.lavoro),
      diritti: { farro: [...this.diritti.farro], fave: [...this.diritti.fave] },
      conti: [...this.conti].map(([id, c]) => ({ id, malcontento: c.malcontento, sopra: c.sopra, giornate: c.giornate, cause: { ...c.cause } })), ...(this.comune.size ? { comune: [...this.comune] } : {}) };
  }
  static fromJSON(D: TerraDati, s: TerraSalvata, e: Economia): Terra {
    const male = (): never => { throw new Error("Salvataggio danneggiato: terra e contributo"); };
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : male());
    const id = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 ? (x as number) : male());
    if (!s || !CONTRIBUTI.includes(s.contributo) || !REGOLE_GRANAIO.includes(s.granaio)) male();
    const coppie = (l: [number, number][]) => new Map((l ?? []).map((c) => [id(c?.[0]), num(c?.[1])] as [number, number]));
    const t = new Terra(D);
    t.contributo = s.contributo; t.granaio = s.granaio;
    t.quote = new Map((s.quote ?? []).map((q) => [id(q?.[0]), coppie(q[1])]));
    t.lavoro = new Map((s.lavoro ?? []).map((q) => [id(q?.[0]), coppie(q[1])]));
    t.diritti = { farro: coppie(s.diritti?.farro), fave: coppie(s.diritti?.fave) };
    t.comune = coppie(s.comune ?? []);
    for (const c of s.conti ?? []) t.conti.set(id(c.id), { malcontento: Math.min(100, num(c.malcontento)), sopra: id(c.sopra), giornate: num(c.giornate),
      cause: Object.fromEntries(CAUSE.map((k) => [k, num(c.cause?.[k] ?? 0)])) as Record<Causa, number> });
    for (const [pid, q] of t.quote) {
      const p = e.posti.find((x) => x.id === pid);
      if (!p || p.tipo !== "campo" || somma(q) > t.totaleM2(p) || [...q.values()].some((m) => !Number.isInteger(m))) male();
    }
    return t;
  }
}
