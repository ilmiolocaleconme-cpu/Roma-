// Edifici nel mondo: posa decisa dal giocatore, cantiere con posto di lavoro, avanzamento giorno per giorno,
// effetto sul terreno (taglio, spianamento) e salvataggio. Le regole pure (impronta, posa, preventivo, fasi)
// sono in edifici.ts (thread edifici); qui c'è solo l'aggancio al World e all'economia.
//
// Materiali [Ipotesi, scelta in attesa dell'utente]: il legno (duro e tenero) esce dalla legna in scorta;
// paglia, argilla e pietra le raccolgono i costruttori stessi, a giornate in più (lavoro.cantieri.raccoltaKgGiornata).
import type { Economia, Posto } from "./economy";
import {
  improntaCampata, avanza, celleImpronta, Edificio, EdificiDati, EsitoPosa, impronta, MATERIALI, Materiale, MaterialiKg, nuovoCantiere,
  Preventivo, preventivo, puoPosare, Rotazione, StatoCantiere, ContestoPosa, capienze,
} from "./edifici";
import { fnv1a } from "./hash";

export interface RaccoltaDati { paglia: number; argilla: number; pietra: number }
const LEGNO: Materiale[] = ["legnoDuro", "legnoTenero"];

/** Quello che serve del World (evita un import circolare). */
export interface MondoPerEdifici {
  size: number; cellCm: number; tick: number;
  height: Int32Array; water: Uint16Array; veg: Uint8Array; opera: Uint8Array; base: { height: ArrayLike<number> };
  economia: Economia | null;
  dirty: { x0: number; y0: number; x1: number; y1: number }[];
  registro: { tick: number; testo: string }[];
  waterSim: { wakeRect(x0: number, y0: number, x1: number, y1: number): void };
  /** celle (ordinate) dove non si costruisce: campi, tagli, cantieri di terra */
  celleOccupate(): Int32Array[];
  /** il taglio dell'impronta toglie gli alberi veri; restituisce la legna (kg) o null se non c'è bosco */
  tagliaAlberi(celle: number[]): number | null;
  distanzaM(celle: number[]): number;
}

export interface EdificioInfo {
  id: number; tipo: string; x: number; y: number; rot: Rotazione;
  cant: null | { fase: number; nFasi: number; nome: string; quota: number; kg: MaterialiKg; fermo: string[] };
  /** campate finite e cantiere della campata in corso (la numero campate+1), come cant */
  campate?: number;
  campataCant?: null | { fase: number; nFasi: number; nome: string; quota: number; kg: MaterialiKg; fermo: string[] };
  /** solo aie finite: grano in covoni in attesa, grano trebbiato non ancora nel granaio, paglia (kg) */
  aia?: { covoniKg: number; granoKg: number; pagliaKg: number; pulaKg: number;
    /** aiata in lavorazione (kg di grano, esclusi da covoniKg): fase 1 stendere, 2 battere, 3 spagliare, 4 ventilare; quota 0..1 della fase */
    aiata?: { kg: number; fase: 1 | 2 | 3 | 4; quota: number } };
}

export class EdificiMondo {
  lista: Edificio[] = [];
  prev = new Map<number, Preventivo>();
  /** preventivo della campata in costruzione, per edificio */
  prevCampata = new Map<number, Preventivo>();
  /** edificio → posto di lavoro del suo cantiere */
  posto = new Map<number, number>();
  /** perché il cantiere è fermo all'ultimo giorno (non entra nello stato) */
  fermo = new Map<number, string[]>();
  cella: Int32Array;
  next = 1;
  constructor(public dati: EdificiDati, size: number) { this.cella = new Int32Array(size * size); }

  contesto(w: MondoPerEdifici): ContestoPosa {
    return { size: w.size, height: w.height, baseHeight: w.base.height, opera: w.opera, water: w.water, veg: w.veg, edificio: this.cella, aree: w.celleOccupate() };
  }

  prova(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione): EsitoPosa {
    const d = this.dati.edifici[tipo];
    if (!d) return { ok: false, motivo: `edificio sconosciuto: ${tipo}` };
    if (!w.economia?.dati.lavoro.cantieri) return { ok: false, motivo: "in questo mondo non ci sono persone per costruire" };
    return puoPosare(this.dati, tipo, impronta(d, x, y, rot), this.contesto(w));
  }

  /** Posa decisa dal giocatore: nasce l'edificio in cantiere e il suo posto di lavoro. */
  posa(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione): EsitoPosa {
    const es = this.prova(w, tipo, x, y, rot);
    if (!es.ok) { w.registro.push({ tick: w.tick, testo: `${this.dati.edifici[tipo]?.nome ?? tipo}: non si può costruire qui (${es.motivo})` }); return es; }
    const e = w.economia!, D = e.dati.lavoro.cantieri!;
    const costruiti = this.lista.filter((b) => b.tipo === tipo && !b.cantiere).length;
    const prev = preventivo(this.dati, tipo, es.celle, { height: w.height, veg: w.veg }, { costruiti });
    const ed: Edificio = { id: this.next++, tipo, x, y, rot, cantiere: nuovoCantiere(), stato: 1 };
    this.lista.push(ed); this.prev.set(ed.id, prev);
    for (const i of es.celle) this.cella[i] = ed.id;
    const p = e.creaPosto("cantiere", 0, D.lavoratoriIniziali, undefined, 1);
    const im = impronta(this.dati.edifici[tipo], x, y, rot);
    p.zona = [[im.x0, im.y0], [im.x0 + im.w, im.y0], [im.x0 + im.w, im.y0 + im.h], [im.x0, im.y0 + im.h]];
    p.distanzaM = w.distanzaM(es.celle);
    this.posto.set(ed.id, p.id);
    p.cantiere!.restaGiornate = this.restaGiornate(ed, e);
    w.registro.push({ tick: w.tick, testo: `cantiere ${p.id}: ${this.dati.edifici[tipo].nome} — ${Math.ceil(prev.giornateTotali)} giornate di lavoro più la raccolta dei materiali` });
    return es;
  }

  /** cantiere in corso dell'edificio: quello dell'edificio o della campata in più */
  private cantDi(ed: Edificio): StatoCantiere | null { return ed.cantiere ?? ed.campataCantiere ?? null; }
  private prevDi(ed: Edificio): Preventivo | undefined { return ed.cantiere ? this.prev.get(ed.id) : this.prevCampata.get(ed.id); }

  /** Si può allungare di una campata? (edificio finito, ampliabile, sotto il massimo, striscia libera) */
  provaAmplia(w: MondoPerEdifici, id: number): EsitoPosa {
    const ed = this.lista.find((b) => b.id === id), d = ed ? this.dati.edifici[ed.tipo] : undefined;
    if (!ed || !d) return { ok: false, motivo: "edificio inesistente" };
    if (!d.campata) return { ok: false, motivo: `${d.nome} non si allunga` };
    if (ed.cantiere) return { ok: false, motivo: "prima va finito l'edificio" };
    if (ed.campataCantiere) return { ok: false, motivo: "c'è già una campata in costruzione" };
    if ((ed.campate ?? 0) >= d.campata.max) return { ok: false, motivo: `al massimo ${d.campata.max} campate` };
    if (!w.economia?.dati.lavoro.cantieri) return { ok: false, motivo: "in questo mondo non ci sono persone per costruire" };
    return puoPosare(this.dati, ed.tipo, improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1), this.contesto(w));
  }

  /** Ampliamento deciso dal giocatore: la campata nuova è un cantiere con le sue fasi e il suo posto di lavoro. */
  amplia(w: MondoPerEdifici, id: number): EsitoPosa {
    const es = this.provaAmplia(w, id), ed = this.lista.find((b) => b.id === id);
    if (!es.ok || !ed) { w.registro.push({ tick: w.tick, testo: `ampliamento rifiutato: ${es.ok ? "" : es.motivo}` }); return es; }
    const d = this.dati.edifici[ed.tipo], e = w.economia!, D = e.dati.lavoro.cantieri!;
    const prev = preventivo(this.dati, ed.tipo, es.celle, { height: w.height, veg: w.veg }, { campata: true });
    ed.campataCantiere = nuovoCantiere(); this.prevCampata.set(ed.id, prev);
    for (const i of es.celle) this.cella[i] = ed.id;
    const im = improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1);
    const p = e.creaPosto("cantiere", 0, D.lavoratoriIniziali, undefined, 1);
    p.zona = [[im.x0, im.y0], [im.x0 + im.w, im.y0], [im.x0 + im.w, im.y0 + im.h], [im.x0, im.y0 + im.h]];
    p.distanzaM = w.distanzaM(es.celle);
    this.posto.set(ed.id, p.id);
    p.cantiere!.restaGiornate = this.restaGiornate(ed, e);
    w.registro.push({ tick: w.tick, testo: `cantiere ${p.id}: campata ${(ed.campate ?? 0) + 1} di ${d.nome} — ${Math.ceil(prev.giornateTotali)} giornate di lavoro più la raccolta dei materiali` });
    return es;
  }

  edificioDelPosto(postoId: number): Edificio | undefined {
    for (const [id, p] of this.posto) if (p === postoId) return this.lista.find((b) => b.id === id);
    return undefined;
  }

  /** Il giocatore chiude il posto: il cantiere non finito si smonta e la terra torna libera (i materiali arrivati si perdono). */
  chiudiPosto(postoId: number): boolean {
    const ed = this.edificioDelPosto(postoId);
    if (!ed) return false;
    this.posto.delete(ed.id);
    if (ed.cantiere) this.togli(ed);
    else if (ed.campataCantiere) {
      // campata non finita: si smonta solo lei, la sua striscia torna libera
      const d = this.dati.edifici[ed.tipo], S = Math.round(Math.sqrt(this.cella.length));
      for (const i of celleImpronta(improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1), S)) if (this.cella[i] === ed.id) this.cella[i] = 0;
      ed.campataCantiere = null; this.prevCampata.delete(ed.id); this.fermo.delete(ed.id);
    }
    return true;
  }

  private togli(ed: Edificio): void {
    this.lista = this.lista.filter((b) => b !== ed); this.prev.delete(ed.id); this.prevCampata.delete(ed.id); this.fermo.delete(ed.id);
    for (let i = 0; i < this.cella.length; i++) if (this.cella[i] === ed.id) this.cella[i] = 0;
  }

  private raccolta(e: Economia): RaccoltaDati {
    return e.dati.lavoro.cantieri?.raccoltaKgGiornata ?? { paglia: 100, argilla: 300, pietra: 200 };
  }

  /** giornate che mancano: lavoro delle fasi + raccolta dei materiali non ancora arrivati (il legno viene dalla scorta) */
  restaGiornate(ed: Edificio, e: Economia): number {
    const p = this.prevDi(ed)!, s = this.cantDi(ed);
    if (!s || !p) return 0;
    let r = -s.giornateFase;
    for (let k = s.fase; k < p.fasi.length; k++) r += p.fasi[k].giornate;
    const R = this.raccolta(e), serve: MaterialiKg = {};
    for (let k = s.fase; k < p.fasi.length; k++) for (const m of Object.keys(p.fasi[k].materiali) as Materiale[]) serve[m] = (serve[m] ?? 0) + p.fasi[k].materiali[m]!;
    // la paglia delle aie (trebbiatura) si prende prima di raccoglierne
    const scorta: Record<string, number> = { paglia: e.pagliaDisponibile() };
    for (const m of ["paglia", "argilla", "pietra"] as const) r += Math.max(0, (serve[m] ?? 0) - (s.arrivati[m] ?? 0) - (scorta[m] ?? 0)) / R[m];
    return Math.max(0, r);
  }

  /** Un giorno di lavoro su tutti i cantieri di edifici. `giornoAnno` 0..364. */
  giorno(w: MondoPerEdifici, giornoAnno: number): void {
    const e = w.economia;
    if (!e) return;
    const R = this.raccolta(e);
    for (const ed of [...this.lista]) {
      const s = this.cantDi(ed), prev = this.prevDi(ed), campata = !ed.cantiere;
      if (!s || !prev) continue;
      const pid = this.posto.get(ed.id), p = pid !== undefined ? e.posti.find((q) => q.id === pid) : undefined;
      if (!p?.cantiere) continue;
      const c = p.cantiere;
      let g = Math.min(c.credito, c.perGiorno);
      c.credito -= g;
      // materiali della fase in corso: legno dalla scorta, il resto raccolto con le giornate del giorno
      const portati: MaterialiKg = {};
      const f = prev.fasi[s.fase];
      // animali sul cantiere: portano ciò che si raccoglie, le persone scavano e caricano soltanto (le guide non raccolgono)
      let capAnimali = 0;
      const An = e.animali, T = e.dati.lavoro.trasporto, CD = e.dati.lavoro.cantieri;
      const quota = Math.min(0.9, CD?.quotaTrasportoRaccolta ?? 0.5);
      // kg da raccogliere oggi (paglia: solo quella che le aie non danno) e il ritmo più lento di chi scava e carica soltanto
      let mancaTot = 0, r2 = Infinity;
      if (f) for (const m of Object.keys(f.materiali) as Materiale[]) {
        if (LEGNO.includes(m)) continue;
        const q = f.materiali[m]! - (s.arrivati[m] ?? 0) - (m === "paglia" ? e.pagliaDisponibile() : 0);
        const rate = R[m as keyof RaccoltaDati];
        if (q > 0 && rate) { mancaTot += q; r2 = Math.min(r2, rate / (1 - quota)); }
      }
      if (An && T && pid !== undefined && An.assegnati.has(pid) && g > 1e-9 && mancaTot > 0) {
        const t = An.trasportoGiorno(pid, CD?.distanzaRaccoltaM ?? 300, Math.max(1, Math.floor(g)), T);
        const cap = t.kg * (An.dati.fatica.giorniLavoroMese / 30);
        if (cap > 0) {
          // le guide servono solo per la parte di giornata in cui gli animali portano davvero: kg = (g − guide)·r2, guide = persone·kg/cap
          const kg = Math.min(mancaTot, (g * r2) / (1 + (t.persone * r2) / cap));
          const guide = Math.min(g, (t.persone * kg) / cap);
          capAnimali = kg; g -= guide;
        }
      }
      if (f) for (const m of Object.keys(f.materiali) as Materiale[]) {
        let manca = f.materiali[m]! - (s.arrivati[m] ?? 0);
        if (manca <= 0) continue;
        if (LEGNO.includes(m)) { const da = Math.min(manca, e.granaio.legna); e.granaio.legna -= da; portati[m] = da; continue; }
        if (m === "paglia") { const da = e.prendiPaglia(manca); portati[m] = da; manca -= da; if (manca <= 0) continue; }
        const rate = R[m as keyof RaccoltaDati];
        if (!rate || g <= 1e-9) continue;
        if (capAnimali > 0) {
          const r2 = rate / (1 - quota), ka = Math.min(manca, g * r2, capAnimali);
          g -= ka / r2; capAnimali -= ka; portati[m] = (portati[m] ?? 0) + ka; manca -= ka;
          if (manca <= 0 || g <= 1e-9) continue;
        }
        const kg = Math.min(manca, g * rate);
        g -= kg / rate; portati[m] = (portati[m] ?? 0) + kg; manca -= kg;
      }
     
      const r = avanza(prev, s, g, portati, { giorno: giornoAnno, giorni: 1 });
      c.credito += g - r.giornateUsate;
      if (campata) ed.campataCantiere = r.stato; else ed.cantiere = r.stato;
      const fermo = [...r.fermo, ...r.attesaMateriali.filter((m) => LEGNO.includes(m) && e.granaio.legna <= 0).map(() => "legna")];
      this.fermo.set(ed.id, [...new Set(fermo)]);
      for (const nome of r.fasiFinite) this.dopoFase(w, ed, prev, nome, campata);
      if (r.finito) {
        if (campata) { ed.campataCantiere = null; ed.campate = (ed.campate ?? 0) + 1; this.prevCampata.delete(ed.id); }
        else ed.cantiere = null;
        this.fermo.delete(ed.id); this.posto.delete(ed.id);
        e.chiudiPosto(p.id); e.pulisciDiretti();
        w.registro.push({ tick: w.tick, testo: `cantiere ${p.id} finito: ${campata ? `campata ${ed.campate} di ` : ""}${this.dati.edifici[ed.tipo].nome}` });
      } else c.restaGiornate = this.restaGiornate(ed, e);
    }
  }

  /** Il taglio e lo spianamento cambiano davvero il terreno. */
  private dopoFase(w: MondoPerEdifici, ed: Edificio, prev: Preventivo, nome: string, campata = false): void {
    const S = w.size, d = this.dati.edifici[ed.tipo];
    const im = campata ? improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1) : impronta(d, ed.x, ed.y, ed.rot), celle = celleImpronta(im, S);
    if (nome === "taglio") {
      for (const i of celle) if (w.veg[i] >= 2) w.veg[i] = 1;
      const kg = w.tagliaAlberi(celle);
      if (w.economia) w.economia.granaio.legna += Math.round(kg ?? prev.legnaDalTaglioKg);
    } else if (nome === "spianamento") {
      for (const i of celle) { const h0 = w.height[i]; w.height[i] = prev.quotaSpiano; if (w.water[i] > 0) w.water[i] = Math.max(0, Math.min(65535, w.water[i] - (prev.quotaSpiano - h0) * 10)); }
    } else return;
    const r = { x0: im.x0, y0: im.y0, x1: im.x0 + im.w - 1, y1: im.y0 + im.h - 1 };
    w.dirty.push(r); w.waterSim.wakeRect(r.x0, r.y0, r.x1, r.y1);
  }

  /** capienze degli edifici finiti, per i magazzini dell'economia */
  capienze() { return capienze(this.dati, this.lista); }

  /** fase, quota e materiali sul posto di un cantiere (edificio o campata) */
  private statoCant(id: number, s: StatoCantiere, p: Preventivo) {
    const f = p.fasi[s.fase], quota = f ? Math.min(1, s.giornateFase / Math.max(1e-9, f.giornate)) : 1;
    // materiali in cantiere per la fase in corso: arrivati meno quanto la fase ha già messo in opera
    const kg: MaterialiKg = {};
    if (f) for (const m of Object.keys(f.materiali) as Materiale[]) kg[m] = Math.max(0, Math.round((s.arrivati[m] ?? 0) - quota * f.materiali[m]!));
    return { fase: s.fase, nFasi: p.fasi.length, nome: f?.nome ?? "", quota, kg, fermo: this.fermo.get(id) ?? [] };
  }

  info(e?: Economia | null): EdificioInfo[] {
    return this.lista.map((ed) => {
      const s = ed.cantiere, p = this.prev.get(ed.id)!;
      const camp = ed.campate || ed.campataCantiere ? { campate: ed.campate ?? 0,
        campataCant: ed.campataCantiere ? this.statoCant(ed.id, ed.campataCantiere, this.prevCampata.get(ed.id)!) : null } : {};
      if (!s) {
        const A = e?.aie.find((a) => a.id === ed.id);
        return { id: ed.id, tipo: ed.tipo, x: ed.x, y: ed.y, rot: ed.rot, cant: null, ...camp,
          ...(A ? { aia: { covoniKg: A.covoni.farro + A.covoni.fave, granoKg: A.grano.farro + A.grano.fave, pagliaKg: A.pagliaKg, pulaKg: A.pulaKg ?? 0,
            ...(A.aiata ? { aiata: { kg: A.aiata.kg, fase: A.aiata.fase,
              quota: Math.min(1, A.aiata.fatto / Math.max(1e-9, e!.giornateFaseAiata(A.aiata))) } } : {}) } } : {}) };
      }
      return { id: ed.id, tipo: ed.tipo, x: ed.x, y: ed.y, rot: ed.rot, cant: this.statoCant(ed.id, s, p), ...camp };
    });
  }

  impronta(): number[] {
    const v: number[] = [0xed1f, this.next, this.lista.length];
    for (const ed of this.lista) {
      v.push(ed.id, fnv1a([new TextEncoder().encode(ed.tipo)]) >>> 0, ed.x, ed.y, ed.rot, Math.round(ed.stato * 1e6), this.posto.get(ed.id) ?? 0);
      const s = ed.cantiere;
      if (s) { v.push(s.fase, Math.round(s.giornateFase * 1e6), s.asciuga ?? 0); for (const m of MATERIALI) v.push(Math.round((s.arrivati[m] ?? 0) * 1000)); }
      // campate: solo se ce ne sono (salvataggi vecchi: impronta uguale)
      const c = ed.campataCantiere;
      if (ed.campate || c) {
        v.push(-15, ed.campate ?? 0);
        if (c) { v.push(c.fase, Math.round(c.giornateFase * 1e6), c.asciuga ?? 0); for (const m of MATERIALI) v.push(Math.round((c.arrivati[m] ?? 0) * 1000)); }
      }
    }
    return v;
  }

  salva(): EdificiSalvati {
    return { next: this.next, lista: this.lista.map((ed) => ({ ...ed, cantiere: ed.cantiere ? { ...ed.cantiere, arrivati: { ...ed.cantiere.arrivati } } : null,
      ...(ed.campataCantiere ? { campataCantiere: { ...ed.campataCantiere, arrivati: { ...ed.campataCantiere.arrivati } },
        prevCampata: JSON.parse(JSON.stringify(this.prevCampata.get(ed.id))) } : { campataCantiere: undefined }),
      prev: JSON.parse(JSON.stringify(this.prev.get(ed.id))), posto: this.posto.get(ed.id) ?? null })) };
  }

  carica(s: EdificiSalvati, size: number): void {
    if (!s || !Array.isArray(s.lista) || !Number.isInteger(s.next)) throw new Error("Salvataggio danneggiato: edifici non validi");
    this.next = s.next; this.lista = []; this.prev.clear(); this.prevCampata.clear(); this.posto.clear(); this.fermo.clear(); this.cella.fill(0);
    for (const r of s.lista) {
      const d = this.dati.edifici[r.tipo];
      if (!d || !Number.isInteger(r.id) || !Number.isInteger(r.x) || !Number.isInteger(r.y) || ![0, 1, 2, 3].includes(r.rot) || !r.prev || !Array.isArray(r.prev.fasi))
        throw new Error("Salvataggio danneggiato: edificio non valido");
      const c: StatoCantiere | null = r.cantiere ? { fase: r.cantiere.fase | 0, giornateFase: Number(r.cantiere.giornateFase) || 0, arrivati: { ...r.cantiere.arrivati },
        ...(r.cantiere.asciuga ? { asciuga: r.cantiere.asciuga | 0 } : {}) } : null;
      const campate = r.campate === undefined ? 0 : r.campate | 0;
      if (campate < 0 || campate > (d.campata?.max ?? 0) || (r.campataCantiere && (!d.campata || !r.prevCampata || !Array.isArray(r.prevCampata.fasi))))
        throw new Error("Salvataggio danneggiato: campate non valide");
      const cc: StatoCantiere | null = r.campataCantiere ? { fase: r.campataCantiere.fase | 0, giornateFase: Number(r.campataCantiere.giornateFase) || 0,
        arrivati: { ...r.campataCantiere.arrivati }, ...(r.campataCantiere.asciuga ? { asciuga: r.campataCantiere.asciuga | 0 } : {}) } : null;
      const ed: Edificio = { id: r.id, tipo: r.tipo, x: r.x, y: r.y, rot: r.rot as Rotazione, cantiere: c, stato: Number(r.stato), ...(r.famiglia !== undefined ? { famiglia: r.famiglia } : {}),
        ...(campate ? { campate } : {}), ...(cc ? { campataCantiere: cc } : {}) };
      this.lista.push(ed); this.prev.set(ed.id, r.prev);
      if (cc) this.prevCampata.set(ed.id, r.prevCampata!);
      if (r.posto !== null && r.posto !== undefined) this.posto.set(ed.id, r.posto);
      for (const i of celleImpronta(impronta(d, ed.x, ed.y, ed.rot, campate + (cc ? 1 : 0)), size)) this.cella[i] = ed.id;
    }
  }
}

export interface EdificiSalvati {
  next: number;
  lista: (Edificio & { prev: Preventivo; posto: number | null; prevCampata?: Preventivo })[];
}

export type { Posto };
