// Barche e chiatte: l'altro modo di passare un fiume largo. Si comincia con la piroga e si cresce con l'esperienza di traghettatori
// e carpentieri, fino alla chiatta commerciale. Costano poco legno e poche settimane, ma vogliono uno o due traghettatori,
// fanno perdere tempo a ogni passaggio e con la piena restano a riva. Il cantiere segue le regole dei ponti (ponti.ts).
import type { Economia, Posto } from "./economy";
import type { FaseCantiere, MaterialiKg, Preventivo, StatoCantiere } from "./edifici";
import { analizzaSito, nomiMesi } from "./ponti_sito";
import { distanzaSegmenti, giornataCantiere, mancaLegno, restaCantiere, type MondoPerPonti, type Ponte, type PontiDati } from "./ponti";

/** dove una carovana passa il Tevere: chiatta di Veio al vecchio guado, oppure ponte o chiatta del villaggio */
export type TipoPassaggio = "veio" | "chiatta" | "ponte";
export interface Passaggio { tipo: TipoPassaggio; /** ponte o chiatta del villaggio; 0 = quella di Veio */ id: number;
  /** a che punto della strada si passa il Tevere (0 = Roma); assente = al vecchio guado di Veio */ quota?: number;
  /** solo chiatta: con che barca si passa, scelta alla partenza */ barca?: string }
/** quanto passa in una corsa: asini (anche buoi e cavalli) e persone, oppure capi piccoli (pecore, capre, maiali) */
export interface CorsaDati { asini: number; persone: number; capi: number; tick: number }
/** dove passano le greggi: un ponte che regge il bestiame, o una barca a turni */
export interface PassoGreggi { chiave: string; ponte: boolean; /** celle delle due rive */ a: [number, number]; b: [number, number]; /** a corsa: capi piccoli e bestie grandi */ capi: number; grandi: number; misura: { lunga: number; larga: number }; /** tick di una corsa */ tick: number }
/** una imbarcazione, dalla piroga alla chiatta commerciale */
export interface BarcaDati {
  id: string; nome: string; /** esperienza (0-100) che serve per ordinarla */ serve: { traghettatore: number; carpentiere: number };
  uomini: number; /** corre lungo una corda tesa fra le rive */ fune: boolean; misura: { lunga: number; larga: number };
  attesaM: number; /** travi a settimana per ripararla */ riparaKg: number; corsa: CorsaDati; carovane: { carico: number; tempo: number }; fasi: FaseDati[];
}
export interface FaseDati { nome: string; giornate: number; materiali: MaterialiKg; mestiere: string }
/** una barca vista dal giocatore: com'è, quanto costa, se si può ordinare */
export interface BarcaScelta { id: string; nome: string; ok: boolean; manca: string; serve: BarcaDati["serve"]; uomini: number; asini: number; persone: number; capi: number; attesaM: number; fune: boolean; legnaKg: number; traviKg: number; pietraKg: number; giornate: number; giorniStimati: number }
export interface ChiatteDati {
  /** oltre questa larghezza (m) un fiume non si passa a piedi */ larghezzaFiumeM: number;
  lavoratori: number; livelloPienaCm: number; lunghezzaMaxM: number; distanzaM: number;
  /** rive: la prima fase si fa prima della barca; dopo si fa la seconda (capanna), o la terza (solo falò e fiaccole) se il passaggio è vicino alle case */ approdo: FaseDati[]; /** dalla più semplice alla più grande */ barche: BarcaDati[];
  /** entro questa distanza (m) dalla casa più vicina non serve la capanna */ vicinoM: number; /** corse con cui le greggi di un passaggio possono tornare allo stazzo la sera */ turniMaxSera: number; tickCorsaGreggi: number;
  /** una corsa della chiatta di Antemnae: quanto porta e quanti tick dura */ corsa: CorsaDati;
  /** focolari accesi di notte, uno per riva: legna di uno per notte */ fuochi: { perRiva: number; legnaKgNotte: number; luceM: number; /** solo ai passaggi vicini alle case: quante e legna di ognuna */ fiaccole: number; fiaccolaKgNotte: number };
  /** parte delle merci che la carovana lascia alla famiglia della chiatta, ripartendo da Roma */ pedaggio: number;
  carovane: Record<Exclude<TipoPassaggio, "chiatta">, { carico: number; tempo: number }>;
}
type Cella = [number, number];
export interface Chiatta {
  id: number; /** a = riva del villaggio */ a: Cella; b: Cella; lunghezzaCm: number;
  /** barca che c'è, o che si costruisce per prima (BarcaDati.id) */ tipo: string;
  /** vicina alle case quando è nata: niente capanna, falò e fiaccole */ vicino?: true;
  /** barca nuova in cantiere: intanto la vecchia traghetta */ nuova?: { tipo: string; cantiere: StatoCantiere; posto: number };
  /** ultima barca annunciata al giocatore come possibile */ detta?: string;
  cantiere: StatoCantiere | null;
  /** cantiere aperto, poi posto dei traghettatori */ posto: number;
  /** di notte i focolari sulle due rive bruciano (legna presa all'ultimo passo) */ accesi?: boolean;
}
export interface ChiattaScheda {
  ok: boolean; motivo?: string; a: Cella; b: Cella; lunghezzaM: number; /** niente capanna: i traghettatori dormono a casa */ vicino: boolean;
  legnaKg: number; traviKg: number; pietraKg: number; giornate: number; giorniStimati: number; mesiPiena: string; barca: string; barche: BarcaScelta[];
}
export interface ChiattaInfo {
  id: number; a: Cella; b: Cella; lunghezzaCm: number; posto: number;
  /** 0..1 di ogni fase */ fatto: number[]; finita: boolean;
  /** perché oggi non passa nessuno; null = traghetta */ ferma: string | null;
  fase: string; fermo: string[];
  accesi: boolean; vicino: boolean;
  tipo: string; misura: BarcaDati["misura"]; fune: boolean; asini: number; persone: number; /** barca nuova in cantiere; fatto = 0..1 */ nuova: { tipo: string; nome: string; misura: BarcaDati["misura"]; fatto: number } | null;
}
export interface ChiatteSalvate { next: number; lista: Chiatta[] }

export class ChiatteMondo {
  lista: Chiatta[] = [];
  next = 1;
  /** cambia quando una chiatta si apre o si toglie (non è stato) */
  versione = 0;
  fermo = new Map<number, string[]>();
  constructor(readonly dati: ChiatteDati, readonly ponti: PontiDati) {}
  barca(id: string): BarcaDati { const b = this.dati.barche.find((q) => q.id === id); if (!b) throw new Error(`Barca ${id} sconosciuta`); return b; }
  /** fasi di un cantiere: la prima volta anche approdi e capanna, poi solo la barca */
  fasi(tipo: string, prima: boolean, vicino = false): FaseDati[] { const b = this.barca(tipo).fasi, [su, capanna, fuochi] = this.dati.approdo; return prima ? [su, ...b, vicino ? fuochi : capanna] : b; }
  private preventivi = new Map<string, Preventivo>();
  preventivo(tipo: string, prima: boolean, vicino = false): Preventivo {
    const k = `${tipo}${prima}${prima && vicino}`; let p = this.preventivi.get(k);
    if (!p) {
      const fasi: FaseCantiere[] = this.fasi(tipo, prima, vicino).map(({ nome, giornate, materiali }) => ({ nome, giornate, materiali })), materialiKg: MaterialiKg = {};
      for (const f of fasi) for (const [m, kg] of Object.entries(f.materiali) as [keyof MaterialiKg, number][]) materialiKg[m] = (materialiKg[m] ?? 0) + kg;
      this.preventivi.set(k, p = { fasi, materialiKg, giornateTotali: fasi.reduce((t, f) => t + f.giornate, 0) } as Preventivo);
    }
    return p;
  }
  /** cantiere aperto in un posto: la prima barca o quella nuova */
  cantiereDi(posto: number): { c: Chiatta; tipo: string; s: StatoCantiere; pr: Preventivo; fasi: FaseDati[] } | null {
    for (const c of this.lista) {
      const prima = c.posto === posto && !!c.cantiere, s = prima ? c.cantiere! : c.nuova?.posto === posto ? c.nuova.cantiere : null, tipo = prima ? c.tipo : c.nuova?.tipo ?? "";
      if (s) return { c, tipo, s, pr: this.preventivo(tipo, prima, c.vicino), fasi: this.fasi(tipo, prima, c.vicino) };
    }
    return null;
  }
  /** Le barche una per una. Serve l'esperienza della famiglia che tiene il traghetto (la prima volta la più esperta del villaggio) e quella dei carpentieri migliori. */
  scelte(e: Economia | null, c?: Chiatta, vicino = false): BarcaScelta[] {
    const D = this.dati, Q = this.ponti.progetto.squadratura, fam = c && e?.famiglie.find((f) => f.id === e.posti.find((p) => p.id === c.posto)?.famiglia);
    const sa = { traghettatore: fam ? e!.esperienzaDi(fam, "traghettatore") : c ? 0 : e?.migliore("traghettatore") ?? 0, carpentiere: e?.migliore("carpentiere") ?? 0 };
    return D.barche.map((b) => {
      const pr = this.preventivo(b.id, !c, vicino), kg = pr.materialiKg, travi = kg.travi ?? 0, manca = (["traghettatore", "carpentiere"] as const).filter((m) => sa[m] < b.serve[m]).map((m) => `${m} ${Math.floor(sa[m])} su ${b.serve[m]}`);
      let g = 0, pronte = e?.materialePronto("travi") ?? 0;
      if (e?.dati.lavoro.cantieri) for (const f of this.fasi(b.id, !c, vicino)) {
        const t = f.materiali.travi ?? 0, mancano = Math.max(0, t - pronte); pronte = Math.max(0, pronte - t);
        g += (f.giornate + (mancano / 1000) * Q.giornatePerTonnellata + (f.materiali.pietra ?? 0) / raccoltaPietra(e)) / (D.lavoratori * e.dati.lavoro.giorniLavoroPerAdulto * e.resaMigliori(f.mestiere, D.lavoratori));
      }
      return { id: b.id, nome: b.nome, ok: !manca.length, manca: manca.join(", "), serve: b.serve, uomini: b.uomini, asini: b.corsa.asini, persone: b.corsa.persone, capi: b.corsa.capi, attesaM: b.attesaM, fune: b.fune,
        legnaKg: (kg.legnoDuro ?? 0) + travi * Q.legnaPerKg, traviKg: travi, pietraKg: kg.pietra ?? 0, giornate: Math.ceil(pr.giornateTotali + (travi / 1000) * Q.giornatePerTonnellata), giorniStimati: Math.ceil(g) };
    });
  }
  /** la prossima barca più grande che si può già ordinare; null = nessuna */
  prossima(e: Economia | null, c: Chiatta): BarcaScelta | null {
    if (c.cantiere || c.nuova) return null;
    const L = this.scelte(e, c), i = L.findIndex((b) => b.id === c.tipo); return L.slice(i + 1).reverse().find((b) => b.ok) ?? null;
  }

  /** finite: di qui si passa, quando non sono ferme */
  aperte(): Chiatta[] { return this.lista.filter((c) => !c.cantiere); }
  /** Focolari delle rive per le notti di un passo, dalla legna comune. Ci sono solo dove stanno i traghettatori. */
  bruciaNotti(notti: number, e: Economia, livelloCm: number): number {
    const F = this.dati.fuochi; let kg = 0;
    for (const c of this.lista) {
      delete c.accesi; const serve = Math.ceil((2 * F.perRiva * F.legnaKgNotte + (c.vicino ? F.fiaccole * F.fiaccolaKgNotte : 0)) * notti);
      if (this.ferma(c, e, livelloCm) || e.granaio.legna < serve) continue;
      e.granaio.legna -= serve; kg += serve; c.accesi = true;
    }
    return kg;
  }
  /** Riparazioni di un passo: tavole nuove dalle travi pronte. La bottega del carpentiere le rifà, e così il mestiere si impara. */
  ripara(giorni: number, e: Economia): number {
    let kg = 0; for (const c of this.lista) if (!c.cantiere) kg += e.prendiMateriale("travi", Math.min(e.materialePronto("travi"), (this.barca(c.tipo).riparaKg * giorni) / 7));
    return kg;
  }
  piena(livelloCm: number): boolean { return livelloCm >= this.dati.livelloPienaCm; }
  /** perché oggi non traghetta; null = va */
  ferma(c: Chiatta, e: Economia | null, livelloCm: number): string | null {
    if (c.cantiere) return "è ancora in cantiere";
    if (this.piena(livelloCm)) return "il fiume è in piena";
    return (e?.posti.find((p) => p.id === c.posto)?.traghettatori ?? 0) > 0 ? null : "mancano i traghettatori";
  }

  /** tipo assente = la migliore che si sa fare */
  prova(w: MondoPerPonti, a: Cella, b: Cella, tipo?: string): ChiattaScheda {
    const c = w.sito(), D = this.dati, e = w.economia, dentro = (q: Cella) => q.every((v) => Number.isInteger(v) && v >= 0 && v < c.size);
    if (dentro(a) && dentro(b) && !w.raggiunta(a) && w.raggiunta(b)) [a, b] = [b, a];
    const s = analizzaSito(c, { ...this.ponti.sito, lunghezzaMaxM: D.lunghezzaMaxM }, a, b), vicino = (w.casaM?.(a) ?? Infinity) <= D.vicinoM, barche = this.scelte(e, undefined, vicino), k = barche.find((q) => q.id === tipo) ?? [...barche].reverse().find((q) => q.ok) ?? barche[0];
    const r: ChiattaScheda = { ok: true, a, b, lunghezzaM: Math.round(s.lunghezzaCm / 10) / 10, vicino, legnaKg: k.legnaKg, traviKg: k.traviKg, pietraKg: k.pietraKg, giornate: k.giornate, giorniStimati: k.giorniStimati, barca: k.id, barche,
      mesiPiena: nomiMesi(c.livelliCm.flatMap((l, m) => (this.piena(l) ? [m] : []))) };
    const no = (motivo: string): ChiattaScheda => ({ ...r, ok: false, motivo });
    if (!s.ok) return no(s.blocchi[0].testo);
    if (!s.tratti.some((t) => t.tipo === "fiume")) return no("la barca serve solo per passare un fiume");
    if (!e?.dati.lavoro.cantieri) return no("in questo mondo non ci sono persone per costruire");
    if (!w.raggiunta(a)) return no("nessuna delle due rive si raggiunge dal villaggio");
    if (!k.ok) return no(`per la ${k.nome} manca esperienza: ${k.manca}`);
    const m = c.cellCm / 100;
    if ([...(w.altri?.() ?? []), ...this.lista].some((p) => distanzaSegmenti(a, b, p.a, p.b) * m < D.distanzaM)) return no("c'è già un ponte o un traghetto qui vicino");
    return r;
  }

  private apriCantiere(w: MondoPerPonti, riva: Cella, tipo: string, prima: boolean, vicino = false): { posto: number; cantiere: StatoCantiere } {
    const e = w.economia!, q = e.creaPosto("cantiere", 0, this.dati.lavoratori, undefined, 1), cantiere: StatoCantiere = { fase: 0, giornateFase: 0, arrivati: {} };
    zonaRiva(q, riva, w.sito().size); q.distanzaM = w.distanzaM(riva);
    q.cantiere!.restaGiornate = restaCantiere(this.ponti.progetto, e, this.preventivo(tipo, prima, vicino), cantiere);
    return { posto: q.id, cantiere };
  }
  posa(w: MondoPerPonti, a0: Cella, b0: Cella, tipo?: string): ChiattaScheda {
    const r = this.prova(w, a0, b0, tipo);
    if (!r.ok) { w.registro.push({ tick: w.tick, testo: `traghetto: non si può costruire qui (${r.motivo})` }); return r; }
    const c: Chiatta = { id: this.next++, a: r.a, b: r.b, lunghezzaCm: Math.round(r.lunghezzaM * 100), tipo: r.barca, ...(r.vicino ? { vicino: true as const } : {}), ...this.apriCantiere(w, r.a, r.barca, true, r.vicino) };
    this.lista.push(c);
    w.registro.push({ tick: w.tick, testo: `cantiere ${c.posto}: ${this.barca(c.tipo).nome} per passare ${Math.round(r.lunghezzaM)} m di fiume — ${r.giornate} giornate, ${Math.round(r.legnaKg / 100) / 10} t di legna` });
    return r;
  }
  /** Il giocatore ordina una barca più grande: si costruisce accanto, la vecchia continua a traghettare. Ritorna perché non si può. */
  ordina(w: MondoPerPonti, posto: number, tipo: string): string | null {
    const c = this.lista.find((q) => q.posto === posto), L = this.dati.barche; if (!c || c.cantiere) return "il traghetto non è ancora finito";
    if (c.nuova) return "c'è già una barca in cantiere";
    const k = this.scelte(w.economia, c).find((q) => q.id === tipo); if (!k) return "barca sconosciuta";
    if (L.findIndex((b) => b.id === tipo) <= L.findIndex((b) => b.id === c.tipo)) return "la barca che c'è è già grande così";
    if (!k.ok) return `per la ${k.nome} manca esperienza: ${k.manca}`;
    c.nuova = { tipo, ...this.apriCantiere(w, c.a, tipo, false) };
    w.registro.push({ tick: w.tick, testo: `cantiere ${c.nuova.posto}: ${k.nome} nuova per il traghetto — ${k.giornate} giornate, ${Math.round(k.legnaKg / 100) / 10} t di legna; intanto continua la ${this.barca(c.tipo).nome}` });
    return null;
  }

  /** Un giorno di lavoro sulle barche in cantiere, e avviso quando se ne sa fare una più grande. Vero se una è stata finita. */
  giorno(w: MondoPerPonti, giornoAnno: number): boolean {
    const e = w.economia; let finita = false; if (!e) return false;
    for (const c of this.lista) {
      const n = this.prossima(e, c);
      if (n && n.id !== c.detta) { c.detta = n.id; w.registro.push({ tick: w.tick, testo: `barca nuova possibile: traghettatori e carpentieri sanno fare la ${n.nome}` }); }
      const prima = !!c.cantiere, id = prima ? c.posto : c.nuova?.posto, k = id !== undefined ? this.cantiereDi(id) : null, q = e.posti.find((x) => x.id === id); if (!k || !q?.cantiere) continue;
      const motivo = mancaLegno(this.ponti.progetto, e, k.pr.fasi[k.s.fase], k.s);
      if (motivo) { this.fermo.set(c.id, [motivo]); q.cantiere.credito = 0; q.cantiere.perGiorno = 0; q.cantiere.restaGiornate = 0; continue; }
      this.fermo.delete(c.id);
      const r = giornataCantiere(this.ponti.progetto, e, q, k.pr, k.s, k.fasi[k.s.fase].mestiere, giornoAnno);
      if (!r.finito) { if (prima) c.cantiere = r.stato; else c.nuova!.cantiere = r.stato!; q.cantiere.restaGiornate = restaCantiere(this.ponti.progetto, e, k.pr, r.stato!); continue; }
      e.chiudiPosto(q.id); e.pulisciDiretti();
      const b = this.barca(k.tipo); this.versione++; finita = true;
      if (prima) {
        // dal cantiere ai traghettatori: prima di tutti gli altri posti, perché chi lavora di là dipende da loro
        const t = e.creaPosto("traghetto", 0, b.uomini, undefined, 2);
        t.postiMax = b.uomini; zonaRiva(t, c.a, w.sito().size); t.distanzaM = w.distanzaM(c.a);
        c.cantiere = null; c.posto = t.id;
      } else {
        delete c.nuova; c.tipo = b.id;
        const t = e.posti.find((x) => x.id === c.posto)!; if (t.lavoratoriVoluti > 0 && t.lavoratoriVoluti !== b.uomini) e.setLavoratori(t.id, b.uomini); t.postiMax = b.uomini;
      }
      w.registro.push({ tick: w.tick, testo: `${b.nome} finita: passa il fiume con ${b.uomini} ${b.uomini > 1 ? "traghettatori" : "traghettatore"}; con la piena si ferma` });
    }
    return finita;
  }
  /** kg di travi che i cantieri aspettano ancora */
  traviMancanti(): number {
    return this.lista.reduce((t, c) => {
      const k = this.cantiereDi(c.cantiere ? c.posto : c.nuova?.posto ?? -1);
      return t + (k ? Math.max(0, k.pr.fasi.slice(k.s.fase).reduce((s, f) => s + (f.materiali.travi ?? 0), 0) - (k.s.arrivati.travi ?? 0)) : 0);
    }, 0);
  }
  /** Il giocatore chiude un posto: il cantiere della barca nuova si ferma e la vecchia resta; mandando via i traghettatori si smonta tutto (il legno si perde). */
  chiudiPosto(posto: number, e: Economia | null): boolean {
    const n = this.lista.find((c) => c.nuova?.posto === posto); if (n) { delete n.nuova; this.fermo.delete(n.id); return true; }
    const c = this.lista.find((q) => q.posto === posto); if (!c) return false;
    this.lista = this.lista.filter((q) => q !== c); if (c.nuova && e) { e.chiudiPosto(c.nuova.posto); e.pulisciDiretti(); }
    this.versione++; return true;
  }
  delPosto(posto: number): Chiatta | undefined { return this.lista.find((c) => c.posto === posto || c.nuova?.posto === posto); }

  info(e: Economia | null, livelloCm: number): ChiattaInfo[] {
    return this.lista.map((c) => {
      const s = c.cantiere, pr = this.preventivo(c.tipo, true, c.vicino), f = s ? pr.fasi[s.fase] : undefined, b = this.barca(c.tipo), k = c.nuova && this.cantiereDi(c.nuova.posto);
      const quota = pr.fasi.map((q, i) => (!s || i < s.fase ? 1 : i === s.fase ? Math.min(1, s.giornateFase / Math.max(1e-9, q.giornate)) : 0));
      return { id: c.id, a: c.a, b: c.b, lunghezzaCm: c.lunghezzaCm, posto: c.posto, finita: !s, ferma: this.ferma(c, e, livelloCm), accesi: !!c.accesi, vicino: !!c.vicino, fase: f?.nome ?? "", fermo: this.fermo.get(c.id) ?? [],
        // approdi, scafo, fune, capanna (o falò e fiaccole): sempre quattro, per il disegno
        fatto: [quota[0], quota[1], b.fune ? quota[2] : quota[1], quota[quota.length - 1]],
        tipo: c.tipo, misura: b.misura, fune: b.fune, asini: b.corsa.asini, persone: b.corsa.persone, nuova: k ? { tipo: k.tipo, nome: this.barca(k.tipo).nome, misura: this.barca(k.tipo).misura, fatto: Math.min(1, (k.pr.fasi.slice(0, k.s.fase).reduce((t, q) => t + q.giornate, 0) + k.s.giornateFase) / k.pr.giornateTotali) } : null };
    });
  }

  impronta(): number[] {
    const v = [0xc41a77, this.next, this.lista.length], n = (x: number) => Math.round(x * 1000);
    for (const c of this.lista) {
      v.push(c.id, ...c.a, ...c.b, c.lunghezzaCm, c.posto, (c.accesi ? 1 : 0) + (c.vicino ? 2 : 0));
      const tipo = (t: string | undefined) => this.dati.barche.findIndex((b) => b.id === t), lavori = (s: StatoCantiere) => v.push(-1, s.fase, Math.round(s.giornateFase * 1e6), n(s.arrivati.pietra ?? 0), n(s.arrivati.legnoDuro ?? 0), n(s.arrivati.travi ?? 0));
      v.push(tipo(c.tipo), tipo(c.detta)); if (c.cantiere) lavori(c.cantiere); if (c.nuova) { v.push(-2, tipo(c.nuova.tipo), c.nuova.posto); lavori(c.nuova.cantiere); }
    }
    return v;
  }
  salva(): ChiatteSalvate { return { next: this.next, lista: structuredClone(this.lista) }; }
  carica(s: ChiatteSalvate, size: number, posti: Posto[]): void {
    const male = (): never => { throw new Error("Salvataggio danneggiato: chiatta non valida"); };
    const cella = (c: unknown): c is Cella => Array.isArray(c) && c.length === 2 && c.every((v) => Number.isInteger(v) && v >= 0 && v < size);
    if (!s || !Array.isArray(s.lista) || !Number.isInteger(s.next)) male();
    this.lista = []; this.next = s.next; this.versione++;
    const nota = (t: unknown) => this.dati.barche.some((b) => b.id === t);
    const lavori = (k: StatoCantiere, fasi: number): StatoCantiere => {
      if (!k || !Number.isInteger(k.fase) || k.fase < 0 || k.fase >= fasi || !(k.giornateFase >= 0) || Object.values(k.arrivati ?? {}).some((v) => !((v as number) >= 0))) male();
      return { fase: k.fase, giornateFase: k.giornateFase, arrivati: { ...k.arrivati }, ...(k.asciuga ? { asciuga: k.asciuga | 0 } : {}) };
    };
    for (const r of s.lista) {
      const p = posti.find((q) => q.id === r.posto), tipo = r.tipo ?? "chiatta", N = r.nuova; // fino alla versione 21 c'era solo la chiatta con la fune
      if (!Number.isInteger(r.id) || r.id >= s.next || !cella(r.a) || !cella(r.b) || !(r.lunghezzaCm > 0) || !p || (r.cantiere ? !p.cantiere : p.tipo !== "traghetto") || !nota(tipo) || (r.detta !== undefined && !nota(r.detta))) male();
      if (N && (r.cantiere || !nota(N.tipo) || !posti.some((q) => q.id === N.posto && q.cantiere))) male();
      this.lista.push({ id: r.id, a: [r.a[0], r.a[1]], b: [r.b[0], r.b[1]], lunghezzaCm: r.lunghezzaCm, posto: r.posto, tipo, ...(r.accesi ? { accesi: true } : {}), ...(r.vicino ? { vicino: true as const } : {}), ...(r.detta ? { detta: r.detta } : {}),
        cantiere: r.cantiere ? lavori(r.cantiere, this.fasi(tipo, true, !!r.vicino).length) : null, ...(N ? { nuova: { tipo: N.tipo, posto: N.posto, cantiere: lavori(N.cantiere, this.fasi(N.tipo, false).length) } } : {}) });
    }
    for (const p of posti) if (p.tipo === "traghetto" && !this.lista.some((c) => c.posto === p.id)) male();
  }
}

const raccoltaPietra = (e: Economia) => e.dati.lavoro.cantieri?.raccoltaKgGiornata?.pietra ?? 200;
function zonaRiva(q: Posto, [x, y]: Cella, S: number): void {
  const l = (v: number) => Math.max(0, Math.min(S, v));
  q.zona = [[l(x - 5), l(y - 5)], [l(x + 6), l(y - 5)], [l(x + 6), l(y + 6)], [l(x - 5), l(y + 6)]];
}

/** Un passaggio del fiume per Sponde.cammino: le due rive, e quante celle di cammino costa in più. */
export type Attraversamento = Pick<Ponte, "a" | "b"> & { extra?: number };
