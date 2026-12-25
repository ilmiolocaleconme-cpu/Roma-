// Chiatte: l'altro modo di passare un fiume largo. Costano poco legno e poche settimane, ma vogliono due traghettatori,
// fanno perdere tempo a ogni passaggio e con la piena restano a riva. Il cantiere segue le regole dei ponti (ponti.ts).
import type { Economia, Posto } from "./economy";
import type { FaseCantiere, MaterialiKg, Preventivo, StatoCantiere } from "./edifici";
import { analizzaSito, nomiMesi } from "./ponti_sito";
import { distanzaSegmenti, giornataCantiere, mancaLegno, restaCantiere, type MondoPerPonti, type Ponte, type PontiDati } from "./ponti";

/** dove una carovana passa il Tevere: chiatta di Veio al vecchio guado, oppure ponte o chiatta del villaggio */
export type TipoPassaggio = "veio" | "chiatta" | "ponte";
export interface Passaggio { tipo: TipoPassaggio; /** ponte o chiatta del villaggio; 0 = quella di Veio */ id: number;
  /** a che punto della strada si passa il Tevere (0 = Roma); assente = al vecchio guado di Veio */ quota?: number }
export interface ChiatteDati {
  /** oltre questa larghezza (m) un fiume non si passa a piedi */ larghezzaFiumeM: number;
  lavoratori: number; traghettatori: number; attesaM: number; livelloPienaCm: number; lunghezzaMaxM: number; distanzaM: number;
  fasi: { nome: string; giornate: number; materiali: MaterialiKg; mestiere: string }[];
  /** una corsa: quanto porta e quanti tick dura */ corsa: { asini: number; persone: number; tick: number };
  /** focolari accesi di notte, uno per riva: legna di uno per notte */ fuochi: { perRiva: number; legnaKgNotte: number; luceM: number };
  /** parte delle merci che la carovana lascia alla famiglia della chiatta, ripartendo da Roma */ pedaggio: number;
  carovane: Record<TipoPassaggio, { carico: number; tempo: number }>;
}
type Cella = [number, number];
export interface Chiatta {
  id: number; /** a = riva del villaggio */ a: Cella; b: Cella; lunghezzaCm: number;
  cantiere: StatoCantiere | null;
  /** cantiere aperto, poi posto dei traghettatori */ posto: number;
  /** di notte i focolari sulle due rive bruciano (legna presa all'ultimo passo) */ accesi?: boolean;
  /** canne e cespugli tolti dagli approdi e intorno alla capanna */ rive?: boolean;
}
export interface ChiattaScheda {
  ok: boolean; motivo?: string; a: Cella; b: Cella; lunghezzaM: number;
  legnaKg: number; traviKg: number; pietraKg: number; giornate: number; giorniStimati: number; mesiPiena: string; traghettatori: number;
}
export interface ChiattaInfo {
  id: number; a: Cella; b: Cella; lunghezzaCm: number; posto: number;
  /** 0..1 di ogni fase */ fatto: number[]; finita: boolean;
  /** perché oggi non passa nessuno; null = traghetta */ ferma: string | null;
  fase: string; fermo: string[];
  accesi: boolean;
}
export interface ChiatteSalvate { next: number; lista: Chiatta[] }

export class ChiatteMondo {
  lista: Chiatta[] = [];
  next = 1;
  /** cambia quando una chiatta si apre o si toglie (non è stato) */
  versione = 0;
  fermo = new Map<number, string[]>();
  readonly prev: Preventivo;
  constructor(readonly dati: ChiatteDati, readonly ponti: PontiDati) {
    const fasi: FaseCantiere[] = dati.fasi.map(({ nome, giornate, materiali }) => ({ nome, giornate, materiali }));
    const materialiKg: MaterialiKg = {};
    for (const f of fasi) for (const [m, kg] of Object.entries(f.materiali) as [keyof MaterialiKg, number][]) materialiKg[m] = (materialiKg[m] ?? 0) + kg;
    this.prev = { fasi, materialiKg, giornateTotali: fasi.reduce((t, f) => t + f.giornate, 0) } as Preventivo;
  }

  /** finite: di qui si passa, quando non sono ferme */
  aperte(): Chiatta[] { return this.lista.filter((c) => !c.cantiere); }
  /** Focolari delle rive per le notti di un passo, dalla legna comune. Ci sono solo dove stanno i traghettatori. */
  bruciaNotti(notti: number, e: Economia, livelloCm: number): number {
    const F = this.dati.fuochi, serve = Math.ceil(2 * F.perRiva * F.legnaKgNotte * notti); let kg = 0;
    for (const c of this.lista) {
      delete c.accesi;
      if (this.ferma(c, e, livelloCm) || e.granaio.legna < serve) continue;
      e.granaio.legna -= serve; kg += serve; c.accesi = true;
    }
    return kg;
  }
  piena(livelloCm: number): boolean { return livelloCm >= this.dati.livelloPienaCm; }
  /** perché oggi non traghetta; null = va */
  ferma(c: Chiatta, e: Economia | null, livelloCm: number): string | null {
    if (c.cantiere) return "è ancora in cantiere";
    if (this.piena(livelloCm)) return "il fiume è in piena";
    return (e?.posti.find((p) => p.id === c.posto)?.traghettatori ?? 0) > 0 ? null : "mancano i traghettatori";
  }

  prova(w: MondoPerPonti, a: Cella, b: Cella): ChiattaScheda {
    const c = w.sito(), D = this.dati, e = w.economia, Q = this.ponti.progetto.squadratura;
    const dentro = (q: Cella) => q.every((v) => Number.isInteger(v) && v >= 0 && v < c.size);
    if (dentro(a) && dentro(b) && !w.raggiunta(a) && w.raggiunta(b)) [a, b] = [b, a];
    const s = analizzaSito(c, { ...this.ponti.sito, lunghezzaMaxM: D.lunghezzaMaxM }, a, b), kg = this.prev.materialiKg, travi = kg.travi ?? 0;
    let g = 0, pronte = e?.materialePronto("travi") ?? 0;
    if (e) for (const f of D.fasi) {
      const t = f.materiali.travi ?? 0, manca = Math.max(0, t - pronte); pronte = Math.max(0, pronte - t);
      g += (f.giornate + (manca / 1000) * Q.giornatePerTonnellata + (f.materiali.pietra ?? 0) / raccoltaPietra(e)) / (D.lavoratori * e.dati.lavoro.giorniLavoroPerAdulto * e.resaMigliori(f.mestiere, D.lavoratori));
    }
    const r: ChiattaScheda = { ok: true, a, b, lunghezzaM: Math.round(s.lunghezzaCm / 10) / 10, legnaKg: (kg.legnoDuro ?? 0) + travi * Q.legnaPerKg, traviKg: travi, pietraKg: kg.pietra ?? 0,
      giornate: Math.ceil(this.prev.giornateTotali + (travi / 1000) * Q.giornatePerTonnellata), giorniStimati: Math.ceil(g), traghettatori: D.traghettatori,
      mesiPiena: nomiMesi(c.livelliCm.flatMap((l, m) => (this.piena(l) ? [m] : []))) };
    const no = (motivo: string): ChiattaScheda => ({ ...r, ok: false, motivo });
    if (!s.ok) return no(s.blocchi[0].testo);
    if (!s.tratti.some((t) => t.tipo === "fiume")) return no("la chiatta serve solo per passare un fiume");
    if (!e?.dati.lavoro.cantieri) return no("in questo mondo non ci sono persone per costruire");
    if (!w.raggiunta(a)) return no("nessuna delle due rive si raggiunge dal villaggio");
    const m = c.cellCm / 100;
    if ([...(w.altri?.() ?? []), ...this.lista].some((p) => distanzaSegmenti(a, b, p.a, p.b) * m < D.distanzaM)) return no("c'è già un ponte o una chiatta qui vicino");
    return r;
  }

  posa(w: MondoPerPonti, a0: Cella, b0: Cella): ChiattaScheda {
    const r = this.prova(w, a0, b0);
    if (!r.ok) { w.registro.push({ tick: w.tick, testo: `chiatta: non si può costruire qui (${r.motivo})` }); return r; }
    const e = w.economia!, q = e.creaPosto("cantiere", 0, this.dati.lavoratori, undefined, 1);
    zonaRiva(q, r.a, w.sito().size); q.distanzaM = w.distanzaM(r.a);
    const c: Chiatta = { id: this.next++, a: r.a, b: r.b, lunghezzaCm: Math.round(r.lunghezzaM * 100), cantiere: { fase: 0, giornateFase: 0, arrivati: {} }, posto: q.id };
    this.lista.push(c);
    q.cantiere!.restaGiornate = restaCantiere(this.ponti.progetto, e, this.prev, c.cantiere!);
    w.registro.push({ tick: w.tick, testo: `cantiere ${q.id}: chiatta per passare ${Math.round(r.lunghezzaM)} m di fiume — ${r.giornate} giornate, ${Math.round(r.legnaKg / 100) / 10} t di legna` });
    return r;
  }

  /** Un giorno di lavoro sulle chiatte in cantiere. Vero se una è stata finita. */
  giorno(w: MondoPerPonti, giornoAnno: number): boolean {
    const e = w.economia; let finita = false; if (!e) return false;
    for (const c of this.lista) {
      const q = e.posti.find((x) => x.id === c.posto); if (!c.cantiere || !q?.cantiere) continue;
      const motivo = mancaLegno(this.ponti.progetto, e, this.prev.fasi[c.cantiere.fase], c.cantiere);
      if (motivo) { this.fermo.set(c.id, [motivo]); q.cantiere.credito = 0; q.cantiere.perGiorno = 0; q.cantiere.restaGiornate = 0; continue; }
      this.fermo.delete(c.id);
      const r = giornataCantiere(this.ponti.progetto, e, q, this.prev, c.cantiere, this.dati.fasi[c.cantiere.fase].mestiere, giornoAnno);
      c.cantiere = r.stato;
      if (!r.finito) { q.cantiere.restaGiornate = restaCantiere(this.ponti.progetto, e, this.prev, r.stato!); continue; }
      e.chiudiPosto(q.id); e.pulisciDiretti();
      // dal cantiere ai traghettatori: prima di tutti gli altri posti, perché chi lavora di là dipende da loro
      const t = e.creaPosto("traghetto", 0, this.dati.traghettatori, undefined, 2);
      t.postiMax = this.dati.traghettatori; zonaRiva(t, c.a, w.sito().size); t.distanzaM = w.distanzaM(c.a);
      c.cantiere = null; c.posto = t.id; this.versione++; finita = true;
      w.registro.push({ tick: w.tick, testo: `chiatta finita: passa il fiume con ${this.dati.traghettatori} traghettatori; con la piena si ferma` });
    }
    return finita;
  }
  /** kg di travi che i cantieri aspettano ancora */
  traviMancanti(): number {
    return this.lista.reduce((t, c) => t + (c.cantiere ? Math.max(0, this.prev.fasi.slice(c.cantiere.fase).reduce((s, f) => s + (f.materiali.travi ?? 0), 0) - (c.cantiere.arrivati.travi ?? 0)) : 0), 0);
  }
  /** Il giocatore chiude il cantiere o manda via i traghettatori: la chiatta si smonta (il legno si perde). */
  chiudiPosto(posto: number): boolean {
    const n = this.lista.length; this.lista = this.lista.filter((c) => c.posto !== posto);
    if (n === this.lista.length) return false;
    this.versione++; return true;
  }
  delPosto(posto: number): Chiatta | undefined { return this.lista.find((c) => c.posto === posto); }

  info(e: Economia | null, livelloCm: number): ChiattaInfo[] {
    return this.lista.map((c) => {
      const s = c.cantiere, f = s ? this.prev.fasi[s.fase] : undefined;
      return { id: c.id, a: c.a, b: c.b, lunghezzaCm: c.lunghezzaCm, posto: c.posto, finita: !s, ferma: this.ferma(c, e, livelloCm), accesi: !!c.accesi, fase: f?.nome ?? "", fermo: this.fermo.get(c.id) ?? [],
        fatto: this.prev.fasi.map((q, k) => (!s || k < s.fase ? 1 : k === s.fase ? Math.min(1, s.giornateFase / Math.max(1e-9, q.giornate)) : 0)) };
    });
  }

  impronta(): number[] {
    const v = [0xc41a77, this.next, this.lista.length], n = (x: number) => Math.round(x * 1000);
    for (const c of this.lista) {
      v.push(c.id, ...c.a, ...c.b, c.lunghezzaCm, c.posto, (c.accesi ? 1 : 0) + (c.rive ? 2 : 0));
      const s = c.cantiere; if (s) v.push(-1, s.fase, Math.round(s.giornateFase * 1e6), n(s.arrivati.pietra ?? 0), n(s.arrivati.legnoDuro ?? 0), n(s.arrivati.travi ?? 0));
    }
    return v;
  }
  salva(): ChiatteSalvate { return { next: this.next, lista: structuredClone(this.lista) }; }
  carica(s: ChiatteSalvate, size: number, posti: Posto[]): void {
    const male = (): never => { throw new Error("Salvataggio danneggiato: chiatta non valida"); };
    const cella = (c: unknown): c is Cella => Array.isArray(c) && c.length === 2 && c.every((v) => Number.isInteger(v) && v >= 0 && v < size);
    if (!s || !Array.isArray(s.lista) || !Number.isInteger(s.next)) male();
    this.lista = []; this.next = s.next; this.versione++;
    for (const r of s.lista) {
      const k = r.cantiere, p = posti.find((q) => q.id === r.posto);
      if (!Number.isInteger(r.id) || r.id >= s.next || !cella(r.a) || !cella(r.b) || !(r.lunghezzaCm > 0) || !p || (k ? !p.cantiere : p.tipo !== "traghetto")) male();
      if (k && (!Number.isInteger(k.fase) || k.fase < 0 || k.fase >= this.prev.fasi.length || !(k.giornateFase >= 0) || Object.values(k.arrivati ?? {}).some((v) => !((v as number) >= 0)))) male();
      this.lista.push({ id: r.id, a: [r.a[0], r.a[1]], b: [r.b[0], r.b[1]], lunghezzaCm: r.lunghezzaCm, posto: r.posto, ...(r.accesi ? { accesi: true } : {}), ...(r.rive ? { rive: true } : {}),
        cantiere: k ? { fase: k.fase, giornateFase: k.giornateFase, arrivati: { ...k.arrivati }, ...(k.asciuga ? { asciuga: k.asciuga | 0 } : {}) } : null });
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
