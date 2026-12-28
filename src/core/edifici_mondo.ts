// Edifici nel mondo: posa decisa dal giocatore, cantiere con posto di lavoro, avanzamento giorno per giorno,
// effetto sul terreno (taglio, spianamento) e salvataggio. Le regole pure (impronta, posa, preventivo, fasi)
// sono in edifici.ts (thread edifici); qui c'è solo l'aggancio al World e all'economia.
//
// Materiali [Ipotesi, scelta in attesa dell'utente]: il legno (duro e tenero) esce dalla legna in scorta;
// paglia, argilla e pietra le raccolgono i costruttori stessi, a giornate in più (lavoro.cantieri.raccoltaKgGiornata).
import { scarpa, SCARPA_CELLE } from "./terrazze";
import type { Economia, Posto } from "./economy";
import {
  improntaCampata, avanza, celleImpronta, Edificio, EdificiDati, EsitoPosa, impronta, MATERIALI, Materiale, MaterialiKg, mestiereFase, nuovoCantiere, type Impronta,
  Preventivo, preventivo, puoPosare, Rotazione, StatoCantiere, ContestoPosa, capienze,
} from "./edifici";
import { pianoSostegno, scegliSostegno, SOSTEGNI, type PianoSostegno, type SceltaSostegno, type Sostegno } from "./sostegni";
import { pianoRupe } from "./rupe";
import { costoScala, scalaPer, type Scala } from "./scale";
import { fnv1a } from "./hash";
import { celleLotto, conRecinto, contaVietate, trovaLotto, type Lotto } from "./orti";

export interface RaccoltaDati { paglia: number; argilla: number; pietra: number }
const LEGNO: Materiale[] = ["legnoDuro", "legnoTenero"];

/** Quello che serve del World (evita un import circolare). */
export interface MondoPerEdifici {
  size: number; cellCm: number; tick: number;
  height: Int32Array; water: Uint16Array; soil: Uint8Array; veg: Uint8Array; opera: Uint8Array; base: { height: ArrayLike<number> };
  economia: Economia | null;
  dirty: { x0: number; y0: number; x1: number; y1: number }[];
  registro: { tick: number; testo: string }[];
  waterSim: { wakeRect(x0: number, y0: number, x1: number, y1: number): void };
  /** celle (ordinate) dove non si costruisce: campi, tagli, cantieri di terra */
  celleOccupate(): Int32Array[];
  /** il taglio dell'impronta toglie gli alberi veri; restituisce la legna (kg) o null se non c'è bosco */
  tagliaAlberi(celle: number[]): number | null;
  distanzaM(celle: number[]): number;
  /** la terra è oltre il fiume e nessun ponte aperto ci arriva; null = si raggiunge */
  oltreFiume?(celle: ArrayLike<number>): string | null;
  /** vincoli del mestiere della bottega (acqua, valle, distanza dalle case); null = va bene */
  vincoloBottega?(tipo: string, im: Impronta): string | null;
}

export interface EdificioInfo {
  /** sostegno sul pendio e quota del pavimento (cm) */ sostegno?: { tipo: Sostegno; quota: number };
  /** scala e pianerottolo (aggiunti dal worker, non dal nucleo) */ scala?: Scala;
  id: number; tipo: string; x: number; y: number; rot: Rotazione;
  cant: null | { fase: number; nFasi: number; nome: string; quota: number; kg: MaterialiKg; fermo: string[] };
  /** campate finite e cantiere della campata in corso (la numero campate+1), come cant */
  campate?: number;
  campataCant?: null | { fase: number; nFasi: number; nome: string; quota: number; kg: MaterialiKg; fermo: string[] };
  /** si sta demolendo: cant/campataCant raccontano il cantiere al contrario */
  demolizione?: boolean;
  /** solo aie finite: grano in covoni in attesa, grano trebbiato non ancora nel granaio, paglia (kg) */
  aia?: { covoniKg: number; granoKg: number; pagliaKg: number; pulaKg: number;
    /** aiata in lavorazione (kg di grano, esclusi da covoniKg): fase 1 stendere, 2 battere, 3 spagliare, 4 ventilare; quota 0..1 della fase */
    aiata?: { kg: number; fase: 1 | 2 | 3 | 4; quota: number } };
  /** aggiunto dal worker: cosa c'è dentro un magazzino finito (granaio, legnaia, fienile, stalla) e quanto ci sta */
  contenuto?: { voce: string; qta: number; cap: number; unita: "kg" | "capi" }[];
  /** aggiunto dal worker, solo mercato comune finito: cosa succede oggi e la merce sui banchi (di chi l'ha portata: quante famiglie, e se c'è il tesoro) */
  mercato?: { inUso: boolean; fase: "" | "andata" | "ritorno"; portano: number; giorni: number; ultimo: string; banchi: { merce: string; nome: string; q: number; famiglie: number; tesoro: boolean }[] };
  /** aggiunto dal worker, solo pozzi e cisterne finiti: litri al giorno che danno, quanti se ne prendono, quante famiglie */
  acqua?: { litriGiorno: number; presi: number; famiglie: number; /** qualità 0..100, quella sicura, perché è peggiore, se è vietato berci */ qualita: number; sicura: number; perche: string[]; vietato: boolean; chiave: string;
    /** cisterna: litri in vasca, capienza, m² di raccolta veri, litri tenuti per il fuoco */ vasca?: { litri: number; cap: number; raccoltaM2: number; riservaL: number };
    /** pozzo: metri di canna, metri d'acqua sul fondo oggi, vicino alla palude */ canna?: { profondoM: number; acquaM: number; cattiva: boolean } };
  /** capanne: orto recintato (x0, y0, larghezza, altezza in celle) e se il recinto c'è già */
  lotto?: Lotto; recinto?: boolean;
  /** solo fuochi finiti (falò, fiaccole): brucia adesso, spento dal giocatore, legna a notte, raggio di luce */
  fuoco?: { acceso: boolean; spento: boolean; legnaKgNotte: number; luceM: number };
  /** solo capanne finite: chi ci abita (famiglia, persone per tipo) e posti letto; null = libera */
  casa?: null | { famiglia: number; uomini: number; donne: number; anziani: number; bambini: number; personeMax: number;
    /** aggiunti dal worker: dispensa in casa (kg), quanti giorni dura, dove lavorano gli adulti, stato della capanna, crescita */
    dispensa?: { farro: number; fave: number; legna: number }; giorniCibo?: number; giorniLegna?: number;
    lavoro?: { nome: string; n: number; m: number }[]; stato?: number; crescita?: "dividersi" | "piena" | "spazio";
    /** terra di famiglia (ha), malcontento 0..100 con la causa, giornate date alla comunità quest'anno e dovute */
    terraHa?: number; malcontento?: number; causa?: string | null; giornate?: number; dovute?: number;
    /** acqua da bere: da dove, a quanti metri, litri e ore al giorno, parte del bisogno, giorni senza */
    acqua?: { nome: string; m: number; litri: number; ore: number; copertura: number; giorniSenza: number; /** qualità 0..100 di quello che bevono, perché, e quanto lavoro perdono perché malati (%) */ qualita: number; sicura: number; perche: string[]; male: number; chiave: string };
    /** orto, beni di casa, paga dell'ultima giornata, ultimo mercato, tenore di vita */
    orto?: { m2: number; prodotto: string; prodotti: { id: string; nome: string; /** specialità già al completo */ pieno?: boolean }[] }; beni?: string; paga?: string; preso?: string; dato?: string; tenore?: number; livello?: string };
}

/** acqua di una cisterna o di un pozzo letta da un salvataggio */
function acquaValida(r: { acquaL?: unknown; acquaQ?: unknown; pozzo?: { faldaCm?: unknown; fondoCm?: unknown } }): Pick<Edificio, "acquaL" | "acquaQ" | "pozzo"> {
  const ok = (x: unknown): x is number => Number.isInteger(x);
  if ((r.acquaL !== undefined && (!ok(r.acquaL) || r.acquaL < 0)) || (r.acquaQ !== undefined && (!ok(r.acquaQ) || r.acquaQ < 0 || r.acquaQ > 1000)) || (r.pozzo && (!ok(r.pozzo.faldaCm) || !ok(r.pozzo.fondoCm)))) throw new Error("Salvataggio danneggiato: acqua di un edificio non valida");
  return { ...(r.acquaL !== undefined ? { acquaL: r.acquaL as number } : {}), ...(r.acquaQ !== undefined ? { acquaQ: r.acquaQ as number } : {}), ...(r.pozzo ? { pozzo: { faldaCm: r.pozzo.faldaCm as number, fondoCm: r.pozzo.fondoCm as number } } : {}) };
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
  /** demolizioni in corso (DECISO utente 2026-12-15: cantiere al contrario). campata = si smonta l'ultima campata;
   *  fase = indice della fase che si smonta ora (dall'ultima alla prima), fatto = giornate già spese su quella fase */
  demol = new Map<number, Demolizione>();
  /** fuochi (gruppo "luce", funzione.luceM): accesi = bruciano davvero (legna presa all'ultimo passo); spenti = il giocatore li ha spenti */
  accesi = new Set<number>();
  spenti = new Set<number>();
  cella: Int32Array;
  next = 1;
  constructor(public dati: EdificiDati, size: number) { this.cella = new Int32Array(size * size); }

  contesto(w: MondoPerEdifici): ContestoPosa {
    return { size: w.size, height: w.height, baseHeight: w.base.height, opera: w.opera, water: w.water, veg: w.veg, edificio: this.cella, aree: w.celleOccupate() };
  }

  /** l'orto della capanna in quel punto: undefined = l'edificio non ne ha, null = non ci sta */
  lottoPer(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione): Lotto | null | undefined {
    const L = this.dati.quartiere.lotto, d = this.dati.edifici[tipo];
    if (!L || !d?.funzione.famiglie) return undefined;
    const im = impronta(d, x, y, rot), S = w.size, R = Math.max(...L.latiCelle.flat()) + 12;
    const aree = new Set<number>(), X0 = im.x0 - R, X1 = im.x0 + im.w + R, Y0 = im.y0 - R, Y1 = im.y0 + im.h + R;
    for (const a of w.celleOccupate()) for (const i of a) { const gx = i % S, gy = (i / S) | 0; if (gx >= X0 && gx < X1 && gy >= Y0 && gy < Y1) aree.add(i); }
    const vietate = contaVietate(S, X0, Y0, X1, Y1, (i) => w.opera[i] !== 0 || this.cella[i] !== 0 || w.water[i] > L.acquaMaxMm || aree.has(i));
    return trovaLotto(L, im, S, w.height, w.cellCm, vietate, this.lista.filter((b) => b.lotto).map((b) => b.lotto!));
  }

  /** dati del posto per i sostegni: tufo, e quali celle attorno si possono toccare (non orti, opere, acqua, altri edifici) */
  private posto_(w: MondoPerEdifici, per?: { tipo: string; im: Impronta; rot: Rotazione; id?: number; lotto?: Lotto }) {
    let memo: Set<number> | undefined;
    const orti = () => { if (!memo) { memo = new Set(); for (const b of this.lista) if (b.lotto) for (const i of celleLotto(b.lotto, w.size)) memo.add(i); } return memo; };
    const libera = (i: number) => w.opera[i] === 0 && this.cella[i] === 0 && w.water[i] === 0 && !orti().has(i);
    const tufo = (i: number) => w.soil[i] === 0, D = this.dati.cantiere.sostegni?.scale;
    const scala = per && D && ((sostegno: Sostegno, quota: number, terreno: [number, number][]) => {
      const t = new Map(terreno), d = this.dati.edifici[per.tipo];
      return scalaPer(D, { im: per.im, rot: per.rot, quota, sostegno, casa: !!d.funzione.famiglie, cortile: d.rupe && { dentro: ((per.rot & 1) === 0 ? per.im.h : per.im.w) - d.rupe.dietro + (d.rupe.forma === "scavata" ? 0.6 : -0.6), porta: d.rupe.forma === "scavata" ? 0.17 : 0 }, id: per.id ?? this.next, lotto: per.lotto }, { size: w.size, height: (i) => t.get(i) ?? w.height[i], tufo, libera });
    });
    return { size: w.size, height: w.height, tufo, libera, ...(scala ? { scala } : {}) };
  }
  /** sostegno che gli abitanti metterebbero lì; undefined = questo edificio si spiana come sempre, null = non regge niente */
  /** scale degli edifici finiti (o col sostegno già in opera), per il disegno e per chi ci cammina: si rifanno solo se cambia il terreno attorno */
  private scale_ = new Map<number, { chiave: number; s: Scala | null }>();
  scale(w: MondoPerEdifici): Map<number, Scala> {
    const out = new Map<number, Scala>(), S = w.size, n = this.lista.length;
    for (const ed of this.lista) {
      if (!ed.sostegno || this.demol.has(ed.id)) continue;
      const pr = ed.cantiere && this.prev.get(ed.id); if (ed.cantiere && pr && pr.sostegno && ed.cantiere.fase <= pr.fasi.findIndex((f) => f.nome === pr.sostegno!.fase)) continue;
      const im = impronta(this.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot); let k = n * 31 + ed.sostegno.quota;
      for (let y = Math.max(0, im.y0 - 6); y < Math.min(S, im.y0 + im.h + 6); y++) for (let x = Math.max(0, im.x0 - 6); x < Math.min(S, im.x0 + im.w + 6); x++) k = (Math.imul(k, 31) + w.height[y * S + x]) | 0;
      let v = this.scale_.get(ed.id);
      if (v?.chiave !== k) this.scale_.set(ed.id, v = { chiave: k, s: this.posto_(w, { tipo: ed.tipo, im, rot: ed.rot, id: ed.id, lotto: ed.lotto }).scala?.(ed.sostegno.tipo, ed.sostegno.quota, []) ?? null });
      if (v.s) out.set(ed.id, v.s);
    }
    return out;
  }
  /** casa nella roccia: taglio e strada dal cortile alla porta, o il motivo per cui lì non si può */
  private rupe_(w: MondoPerEdifici, tipo: string, im: Impronta, rot: Rotazione): ReturnType<typeof pianoRupe> {
    const D = this.dati.cantiere.sostegni!, R = this.dati.edifici[tipo].rupe!, c = this.posto_(w, { tipo, im, rot }), p = pianoRupe(D, R, im, rot, c); if (typeof p === "string") return p;
    const scala = c.scala?.("roccia", p.quota, p.terreno) ?? null, k = costoScala(D.scale, scala);
    return { ...p, scala, fase: { ...p.fase, giornate: Math.round((p.fase.giornate + k.giornate) * 2) / 2, materiali: k.kg } };
  }
  /** il punto e il verso più vicini dove la parete viene alta abbastanza (entro 8 m dal tocco); se non c'è resta il tocco */
  versoRoccia(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione): { x: number; y: number; rot: Rotazione } {
    const d = this.dati.edifici[tipo], D = this.dati.cantiere.sostegni; if (!d?.rupe || !D) return { x, y, rot };
    const c = { size: w.size, height: w.height, tufo: (i: number) => w.soil[i] === 0 }, prove: { x: number; y: number; rot: Rotazione; v: number }[] = [];
    for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) for (const r of [0, 1, 2, 3] as Rotazione[]) {
      const p = pianoRupe(D, d.rupe, impronta(d, x + a, y + b, r), r, c); if (typeof p !== "string") prove.push({ x: x + a, y: y + b, rot: r, v: (a * a + b * b) * 10 + (r === rot ? 0 : 1) + p.fase.giornate / 4 });
    }
    prove.sort((p, q) => p.v - q.v || p.y - q.y || p.x - q.x || p.rot - q.rot); const K = prove.length ? this.contesto(w) : null;
    for (const p of prove.slice(0, 60)) if (puoPosare(this.dati, tipo, impronta(d, p.x, p.y, p.rot), K!).ok) return { x: p.x, y: p.y, rot: p.rot };
    return { x, y, rot };
  }
  sostegnoPer(w: MondoPerEdifici, tipo: string, im: Impronta, rot: Rotazione, soloSenzaTerra = false): SceltaSostegno | null | undefined {
    const D = this.dati.cantiere.sostegni, k = this.dati.edifici[tipo]?.sostegni;
    return D && k ? scegliSostegno(D, k, im, this.posto_(w, { tipo, im, rot }), { legnaKg: w.economia?.granaio.legna, soloSenzaTerra }) : undefined;
  }

  prova(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione, voluto?: Sostegno): EsitoPosa {
    const d = this.dati.edifici[tipo];
    if (!d) return { ok: false, motivo: `edificio sconosciuto: ${tipo}` };
    if (!w.economia?.dati.lavoro.cantieri) return { ok: false, motivo: "in questo mondo non ci sono persone per costruire" };
    const im = impronta(d, x, y, rot), es = puoPosare(this.dati, tipo, im, this.contesto(w));
    const motivo = es.ok ? w.oltreFiume?.(es.celle) ?? w.vincoloBottega?.(tipo, im) : null;
    if (motivo) return { ok: false, motivo };
    if (es.ok && !d.rupe && this.lottoPer(w, tipo, x, y, rot) === null) return { ok: false, motivo: "accanto alla capanna serve posto per l'orto della famiglia (20×20 m): niente acqua, opere, edifici, campi o forti pendenze" };
    if (!es.ok) return es;
    if (d.rupe) { // senza orto se lì non ci sta: sulla roccia si vive anche senza terra
      const p = this.rupe_(w, tipo, im, rot); if (typeof p === "string") return { ok: false, motivo: p };
      const X = d.rupe.esperienza, ho = X ? w.economia.migliore(X.mestiere) : 0;
      if (X && ho < X.minimo) return { ok: false, motivo: `prima serve esperienza col tufo: la famiglia più brava è a ${Math.floor(ho)} su ${X.minimo}. Si impara lavorando in una cava o tagliando la roccia` };
      return { ...es, sostegno: { scelto: "roccia", motivo: `${(p.parete / 100).toLocaleString("it-IT", { maximumFractionDigits: 1 })} m di parete`, voci: [{ tipo: "roccia", nome: "Parete tagliata", giornate: p.fase.giornate, materialiKg: p.fase.materiali, resaPietraKg: p.resaPietraKg, quota: p.quota, altezzaCm: 0, scala: p.scala }] } };
    }
    const s = this.sostegnoPer(w, tipo, im, rot); if (s === undefined) return es;
    if (!s) return { ok: false, motivo: "su questo pendio l'edificio non regge: prova più in piano" };
    if (voluto && voluto !== s.scelto) { if (!s.voci.some((v) => v.tipo === voluto)) return { ok: false, motivo: `${this.dati.cantiere.sostegni!.tipi[voluto]?.nome ?? voluto}: qui non regge` }; return { ...es, sostegno: { ...s, scelto: voluto, motivo: "scelto da te" } }; }
    return { ...es, sostegno: s };
  }

  /** Posa decisa dal giocatore: nasce l'edificio in cantiere e il suo posto di lavoro. */
  posa(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione, scelto?: Lotto, voluto?: Sostegno): EsitoPosa {
    const es = this.prova(w, tipo, x, y, rot, voluto);
    if (!es.ok) { w.registro.push({ tick: w.tick, testo: `${this.dati.edifici[tipo]?.nome ?? tipo}: non si può costruire qui (${es.motivo})` }); return es; }
    const e = w.economia!, D = e.dati.lavoro.cantieri!;
    const costruiti = this.lista.filter((b) => b.tipo === tipo && !b.cantiere).length;
    const pn = this.dati.edifici[tipo].rupe ? this.rupe_(w, tipo, impronta(this.dati.edifici[tipo], x, y, rot), rot) : es.sostegno && pianoSostegno(this.dati.cantiere.sostegni!, es.sostegno.scelto, impronta(this.dati.edifici[tipo], x, y, rot), this.posto_(w, { tipo, im: impronta(this.dati.edifici[tipo], x, y, rot), rot })), piano = typeof pn === "object" ? pn : undefined;
    const lotto = scelto ?? this.lottoPer(w, tipo, x, y, rot), base = preventivo(this.dati, tipo, es.celle, { height: w.height, veg: w.veg }, { costruiti, sostegno: piano });
    const prev = lotto ? conRecinto(base, this.dati.quartiere.lotto!) : base;
    const ed: Edificio = { id: this.next++, tipo, x, y, rot, cantiere: nuovoCantiere(), stato: 1, ...(piano ? { sostegno: { tipo: piano.tipo, quota: piano.quota } } : {}), ...(lotto ? { lotto } : {}) };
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

  /** Edificio già finito a inizio partita (capanne di partenza, thread casa): niente cantiere, niente posto. */
  posaFinita(w: MondoPerEdifici, tipo: string, x: number, y: number, rot: Rotazione, famiglia?: number): Edificio | null {
    const d = this.dati.edifici[tipo];
    if (!d) return null;
    const im = impronta(d, x, y, rot), celle = celleImpronta(im, w.size);
    if (celle.some((i) => this.cella[i] !== 0)) return null;
    // case di partenza: il pendio sotto resta com'è, si scelgono solo sostegni che non spostano terra
    const s = this.sostegnoPer(w, tipo, im, rot, true), v = s?.voci[0];
    const ed: Edificio = { id: this.next++, tipo, x, y, rot, cantiere: null, stato: 1, ...(famiglia !== undefined ? { famiglia } : {}), ...(v ? { sostegno: { tipo: v.tipo, quota: v.quota } } : {}) };
    this.lista.push(ed); // finito: il preventivo non serve
    for (const i of celle) this.cella[i] = ed.id;
    return ed;
  }

  /** capanne dove si può abitare: finite, in piedi, non in demolizione, con posto per una famiglia */
  capanneAbitabili(): { id: number; x: number; y: number; personeMax: number; famiglia?: number }[] {
    const out: { id: number; x: number; y: number; personeMax: number; famiglia?: number }[] = [];
    for (const ed of this.lista) {
      const f = this.dati.edifici[ed.tipo]?.funzione;
      if (!f?.famiglie || !f.personeMax || ed.cantiere || ed.stato <= 0 || this.demol.has(ed.id)) continue;
      out.push({ id: ed.id, x: ed.x, y: ed.y, personeMax: f.personeMax, ...(ed.famiglia !== undefined ? { famiglia: ed.famiglia } : {}) });
    }
    return out;
  }
  /** ci sono capanne (anche in cantiere)? Senza, il sistema delle case resta spento (salvataggi vecchi) */
  haCapanne(): boolean { return this.lista.some((ed) => !!this.dati.edifici[ed.tipo]?.funzione?.famiglie); }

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
    const es = puoPosare(this.dati, ed.tipo, improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1), this.contesto(w));
    const p = es.ok ? this.pianoCampata(w, ed) : undefined;
    return typeof p === "string" ? { ok: false, motivo: `la campata non regge: ${p}` } : es;
  }
  /** la campata poggia come la base, alla stessa quota */
  private pianoCampata(w: MondoPerEdifici, ed: Edificio): PianoSostegno | string | undefined {
    const D = this.dati.cantiere.sostegni; if (!D || !ed.sostegno) return undefined;
    return pianoSostegno(D, ed.sostegno.tipo, improntaCampata(this.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1), this.posto_(w), ed.sostegno.quota);
  }

  /** Ampliamento deciso dal giocatore: la campata nuova è un cantiere con le sue fasi e il suo posto di lavoro. */
  amplia(w: MondoPerEdifici, id: number): EsitoPosa {
    const es = this.provaAmplia(w, id), ed = this.lista.find((b) => b.id === id);
    if (!es.ok || !ed) { w.registro.push({ tick: w.tick, testo: `ampliamento rifiutato: ${es.ok ? "" : es.motivo}` }); return es; }
    const d = this.dati.edifici[ed.tipo], e = w.economia!, D = e.dati.lavoro.cantieri!;
    const pc = this.pianoCampata(w, ed), prev = preventivo(this.dati, ed.tipo, es.celle, { height: w.height, veg: w.veg }, { campata: true, sostegno: typeof pc === "object" ? pc : undefined });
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

  /** fasi della parte che si smonta ora: l'ultima campata, poi l'edificio */
  private fasiDemol(ed: Edificio, dm: Demolizione) {
    const d = this.dati.edifici[ed.tipo];
    return dm.campata ? d.campata!.fasi : d.fasi;
  }
  private quotaDemol(e: Economia) { return e.dati.lavoro.cantieri?.demolizioneQuota ?? 0.25; }

  /** Si può demolire? Solo edifici finiti (un cantiere si smonta chiudendo il suo posto), non già in demolizione. */
  provaDemolisci(w: MondoPerEdifici, id: number): EsitoPosa {
    const ed = this.lista.find((b) => b.id === id);
    if (!ed) return { ok: false, motivo: "edificio non trovato" };
    if (!w.economia?.dati.lavoro.cantieri) return { ok: false, motivo: "in questo mondo non ci sono persone per lavorare" };
    if (ed.cantiere || ed.campataCantiere) return { ok: false, motivo: "è in cantiere: per smontarlo chiudi il suo posto di lavoro" };
    if (this.demol.has(id)) return { ok: false, motivo: "si sta già demolendo" };
    return { ok: true, celle: [] };
  }

  /** Demolizione decisa dal giocatore: un cantiere al contrario, prima le campate poi l'edificio, ogni fase dall'ultima
   *  (tetto) alla prima (pali). L'edificio smette di servire subito; alla fine la terra è libera e torna parte del legno. */
  demolisci(w: MondoPerEdifici, id: number): EsitoPosa {
    const es = this.provaDemolisci(w, id), ed = this.lista.find((b) => b.id === id);
    if (!es.ok || !ed) { w.registro.push({ tick: w.tick, testo: `demolizione rifiutata: ${es.ok ? "" : es.motivo}` }); return es; }
    const d = this.dati.edifici[ed.tipo], e = w.economia!, D = e.dati.lavoro.cantieri!;
    const campata = (ed.campate ?? 0) > 0, dm: Demolizione = { campata, fase: (campata ? d.campata!.fasi : d.fasi).length - 1, fatto: 0 };
    this.demol.set(ed.id, dm); this.accesi.delete(ed.id);
    const p = e.creaPosto("cantiere", 0, D.lavoratoriIniziali, undefined, 1);
    const im = impronta(d, ed.x, ed.y, ed.rot, ed.campate ?? 0);
    p.zona = [[im.x0, im.y0], [im.x0 + im.w, im.y0], [im.x0 + im.w, im.y0 + im.h], [im.x0, im.y0 + im.h]];
    p.distanzaM = w.distanzaM(celleImpronta(im, w.size));
    this.posto.set(ed.id, p.id);
    p.cantiere!.restaGiornate = this.restaDemol(ed, e);
    w.registro.push({ tick: w.tick, testo: `cantiere ${p.id}: demolizione di ${d.nome} — ${Math.ceil(p.cantiere!.restaGiornate)} giornate` });
    return es;
  }

  /** giornate che mancano alla demolizione (campate e edificio) */
  private restaDemol(ed: Edificio, e: Economia): number {
    const dm = this.demol.get(ed.id); if (!dm) return 0;
    const q = this.quotaDemol(e), d = this.dati.edifici[ed.tipo];
    const tot = (f: { giornate: number }[]) => f.reduce((t, x) => t + x.giornate, 0) * q;
    const f = this.fasiDemol(ed, dm);
    let r = f.slice(0, dm.fase + 1).reduce((t, x) => t + x.giornate, 0) * q - dm.fatto;
    if (dm.campata) r += tot(d.campata!.fasi) * ((ed.campate ?? 1) - 1) + tot(d.fasi);
    return Math.max(0, r);
  }

  /** legno che torna dalla parte smontata (pali e travi riusabili) [Ipotesi]: lavoro.cantieri.recuperoLegno */
  private recupera(ed: Edificio, e: Economia, campata: boolean): number {
    const d = this.dati.edifici[ed.tipo], m = campata ? d.campata!.materialiKg : d.materialiKg;
    const kg = ((m.legnoDuro ?? 0) + (m.legnoTenero ?? 0)) * (e.dati.lavoro.cantieri?.recuperoLegno ?? 0.5);
    e.granaio.legna += Math.round(kg);
    return Math.round(kg);
  }

  /** un giorno di demolizione */
  private giornoDemol(w: MondoPerEdifici, ed: Edificio, dm: Demolizione, e: Economia): void {
    const pid = this.posto.get(ed.id), p = pid !== undefined ? e.posti.find((q) => q.id === pid) : undefined;
    if (!p?.cantiere) return;
    const c = p.cantiere, q = this.quotaDemol(e), d = this.dati.edifici[ed.tipo], S = w.size;
    let g = Math.min(c.credito, c.perGiorno);
    c.credito -= g;
    while (g > 1e-9) {
      const f = this.fasiDemol(ed, dm), serve = f[dm.fase].giornate * q - dm.fatto;
      if (g + 1e-9 < serve) { dm.fatto += g; g = 0; break; }
      g -= serve; dm.fatto = 0; dm.fase--;
      if (dm.fase >= 0) continue;
      // parte finita: una campata torna terra libera, oppure l'edificio intero
      const legno = this.recupera(ed, e, dm.campata);
      if (dm.campata) {
        for (const i of celleImpronta(improntaCampata(d, ed.x, ed.y, ed.rot, ed.campate ?? 1), S)) if (this.cella[i] === ed.id) this.cella[i] = 0;
        ed.campate = (ed.campate ?? 1) - 1; if (!ed.campate) delete ed.campate;
        w.registro.push({ tick: w.tick, testo: `demolita una campata di ${d.nome}: ${legno} kg di legno recuperati` });
        dm.campata = (ed.campate ?? 0) > 0; dm.fase = this.fasiDemol(ed, dm).length - 1;
        continue;
      }
      this.finisciDemol(w, ed, e, p.id);
      w.registro.push({ tick: w.tick, testo: `demolito ${d.nome}: terra libera, ${legno} kg di legno recuperati` });
      c.credito += g;
      return;
    }
    c.restaGiornate = this.restaDemol(ed, e);
  }

  private finisciDemol(_w: MondoPerEdifici, ed: Edificio, e: Economia, pid: number): void {
    // aia: il grano già battuto va al granaio, paglia nelle scorte; covoni e aiata a metà si perdono
    const A = e.aie.find((a) => a.id === ed.id);
    if (A) {
      e.granaio.farro += A.grano.farro; e.granaio.fave += A.grano.fave; e.pagliaKg += A.pagliaKg;
      e.aie = e.aie.filter((a) => a !== A); // gli animali dell'aia tornano al gregge col controllo dei posti del World
    }
    this.demol.delete(ed.id); this.posto.delete(ed.id);
    this.togli(ed);
    e.chiudiPosto(pid); e.pulisciDiretti();
  }

  /** l'edificio si sta demolendo (non serve più a nulla) */
  inDemolizione(id: number) { return this.demol.has(id); }

  /** stato della demolizione per le schede: parte, fase, quota */
  infoDemol(ed: Edificio, e: Economia | null | undefined): null | { campata: boolean; fase: number; nFasi: number; nome: string; quota: number } {
    const dm = this.demol.get(ed.id); if (!dm) return null;
    const f = this.fasiDemol(ed, dm), g = f[dm.fase]?.giornate ?? 1, q = e ? this.quotaDemol(e) : 0.25;
    return { campata: dm.campata, fase: dm.fase, nFasi: f.length, nome: f[dm.fase]?.nome ?? "", quota: Math.min(1, dm.fatto / Math.max(1e-9, g * q)) };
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
    // demolizione interrotta: si lascia stare, l'edificio resta (le parti tolte si rimettono: semplificazione, nessun costo)
    if (this.demol.has(ed.id)) { this.demol.delete(ed.id); return true; }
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
    this.lista = this.lista.filter((b) => b !== ed); this.prev.delete(ed.id); this.prevCampata.delete(ed.id); this.fermo.delete(ed.id); this.accesi.delete(ed.id); this.spenti.delete(ed.id);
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
    const scorta: Record<string, number> = { paglia: e.pagliaDisponibile(), argilla: e.materialePronto("argilla"), pietra: e.materialePronto("pietra") };
    for (const m of ["paglia", "argilla", "pietra"] as const) r += Math.max(0, (serve[m] ?? 0) - (s.arrivati[m] ?? 0) - (scorta[m] ?? 0)) / R[m];
    return Math.max(0, r);
  }

  /** Un giorno di lavoro su tutti i cantieri di edifici. `giornoAnno` 0..364. */
  giorno(w: MondoPerEdifici, giornoAnno: number): void {
    const e = w.economia;
    if (!e) return;
    const R = this.raccolta(e);
    for (const ed of [...this.lista]) {
      const dm = this.demol.get(ed.id);
      if (dm) { this.giornoDemol(w, ed, dm, e); continue; }
      const s = this.cantDi(ed), prev = this.prevDi(ed), campata = !ed.cantiere;
      if (!s || !prev) continue;
      const pid = this.posto.get(ed.id), p = pid !== undefined ? e.posti.find((q) => q.id === pid) : undefined;
      if (!p?.cantiere) continue;
      const c = p.cantiere;
      e.guidaCantiere(p, mestiereFase(this.dati, prev.fasi[s.fase])); // chi guida la giornata: il mestiere della fase con cui comincia
      const g0 = Math.min(c.credito, c.perGiorno);
      let g = g0;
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
        const q = f.materiali[m]! - (s.arrivati[m] ?? 0) - e.materialePronto(m);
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
        { const da = e.prendiMateriale(m, manca); if (da > 0) { portati[m] = da; manca -= da; } if (manca <= 1e-9) continue; } // già raccolto: paglia dalle aie, argilla e pietra dai raccoglitori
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
      this.spianaPoco(w, ed, prev, s, r.stato, campata);
      c.credito += g - r.giornateUsate;
      if (c.perGiorno > 0) e.pratica(p, (g0 - g + r.giornateUsate) / c.perGiorno);
      if (campata) ed.campataCantiere = r.stato; else ed.cantiere = r.stato;
      const fermo = [...r.fermo, ...r.attesaMateriali.filter((m) => LEGNO.includes(m) && e.granaio.legna <= 0).map(() => "legna")];
      this.fermo.set(ed.id, [...new Set(fermo)]);
      for (const nome of r.fasiFinite) this.dopoFase(w, ed, prev, nome, campata);
      if (r.finito) {
        if (campata) { ed.campataCantiere = null; ed.campate = (ed.campate ?? 0) + 1; this.prevCampata.delete(ed.id); }
        else { ed.cantiere = null; this.prev.delete(ed.id); }
        this.fermo.delete(ed.id); this.posto.delete(ed.id);
        e.chiudiPosto(p.id); e.pulisciDiretti();
        w.registro.push({ tick: w.tick, testo: `cantiere ${p.id} finito: ${campata ? `campata ${ed.campate} di ` : ""}${this.dati.edifici[ed.tipo].nome}` });
      } else c.restaGiornate = this.restaGiornate(ed, e);
    }
  }

  /** Mentre si spiana il terreno scende e sale un po' ogni giorno, in proporzione alle giornate fatte. */
  private spianaPoco(w: MondoPerEdifici, ed: Edificio, prev: Preventivo, da: StatoCantiere, a: StatoCantiere, campata: boolean): void {
    const f = prev.fasi[a.fase], so = prev.sostegno && f?.nome === prev.sostegno.fase ? prev.sostegno : null; if (!so && f?.nome !== "spianamento") return;
    const q0 = da.fase === a.fase ? Math.min(1, da.giornateFase / f.giornate) : 0, q1 = Math.min(1, a.giornateFase / f.giornate);
    if (q1 <= q0 || q0 >= 1) return;
    const d = this.dati.edifici[ed.tipo], im = campata ? improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1) : impronta(d, ed.x, ed.y, ed.rot);
    if (so) { // sostegno: si muove solo la terra del piccolo spiazzo
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (const [i, q] of so.terreno) { const dh = Math.trunc(((q - w.height[i]) * (q1 - q0)) / (1 - q0)); if (!dh) continue; w.height[i] += dh; const x = i % w.size, y = (i / w.size) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (x1 >= 0) w.dirty.push({ x0, y0, x1, y1 }); return;
    }
    let mosse = 0;
    for (const i of celleImpronta(im, w.size)) { const dh = Math.trunc(((prev.quotaSpiano - w.height[i]) * (q1 - q0)) / (1 - q0)); if (dh) { w.height[i] += dh; mosse++; } }
    if (mosse) w.dirty.push({ x0: im.x0, y0: im.y0, x1: im.x0 + im.w - 1, y1: im.y0 + im.h - 1 });
  }

  /** Il taglio e lo spianamento cambiano davvero il terreno. */
  private dopoFase(w: MondoPerEdifici, ed: Edificio, prev: Preventivo, nome: string, campata = false): void {
    const S = w.size, d = this.dati.edifici[ed.tipo];
    const im = campata ? improntaCampata(d, ed.x, ed.y, ed.rot, (ed.campate ?? 0) + 1) : impronta(d, ed.x, ed.y, ed.rot), celle = celleImpronta(im, S);
    const resa = this.dati.edifici[ed.tipo]?.rupe?.resaFasi?.[nome]; if (resa) w.economia?.filiera?.aggiungi("pietra", resa); // dalla stanza scavata esce pietra buona
    if (prev.sostegno && nome === prev.sostegno.fase) {
      const T = prev.sostegno.terreno; if (prev.sostegno.resaPietraKg > 0 && w.economia?.filiera) w.economia.filiera.aggiungi("pietra", prev.sostegno.resaPietraKg);
      if (!T.length) return;
      for (const [i, q] of T) { const h0 = w.height[i]; w.height[i] = q; if (w.water[i] > 0) w.water[i] = Math.max(0, Math.min(65535, w.water[i] - (q - h0) * 10)); }
      const r = { x0: Math.max(0, im.x0 - 1), y0: Math.max(0, im.y0 - 1), x1: Math.min(S - 1, im.x0 + im.w), y1: Math.min(S - 1, im.y0 + im.h) };
      w.dirty.push(r); w.waterSim.wakeRect(r.x0, r.y0, r.x1, r.y1); return;
    }
    if (nome === "taglio") {
      for (const i of celle) if (w.veg[i] >= 2) w.veg[i] = 1;
      const kg = w.tagliaAlberi(celle);
      if (w.economia) w.economia.granaio.legna += Math.round(kg ?? prev.legnaDalTaglioKg);
    } else if (nome === "spianamento") {
      for (const i of celle) { const h0 = w.height[i]; w.height[i] = prev.quotaSpiano; if (w.water[i] > 0) w.water[i] = Math.max(0, Math.min(65535, w.water[i] - (prev.quotaSpiano - h0) * 10)); }
      const cas = new Set<number>(); for (const b of this.lista) if (b.lotto) for (const i of celleLotto(b.lotto, S)) cas.add(i); // gli orti recintati restano com'erano
      for (const [i, q] of scarpa(im, prev.quotaSpiano, w.height, S, (i) => w.opera[i] === 0 && this.cella[i] === 0 && w.water[i] === 0 && !cas.has(i))) w.height[i] = q;
      const R = SCARPA_CELLE, r = { x0: Math.max(0, im.x0 - R), y0: Math.max(0, im.y0 - R), x1: Math.min(S - 1, im.x0 + im.w - 1 + R), y1: Math.min(S - 1, im.y0 + im.h - 1 + R) };
      w.dirty.push(r); w.waterSim.wakeRect(r.x0, r.y0, r.x1, r.y1); return;
    } else return;
    const r = { x0: im.x0, y0: im.y0, x1: im.x0 + im.w - 1, y1: im.y0 + im.h - 1 };
    w.dirty.push(r); w.waterSim.wakeRect(r.x0, r.y0, r.x1, r.y1);
  }

  /** capienze degli edifici finiti, per i magazzini dell'economia */
  capienze() { return capienze(this.dati, this.demol.size ? this.lista.filter((b) => !this.demol.has(b.id)) : this.lista); }

  /** fase, quota e materiali sul posto di un cantiere (edificio o campata) */
  private statoCant(id: number, s: StatoCantiere, p: Preventivo) {
    const f = p.fasi[s.fase], quota = f ? Math.min(1, s.giornateFase / Math.max(1e-9, f.giornate)) : 1;
    // materiali in cantiere per la fase in corso: arrivati meno quanto la fase ha già messo in opera
    const kg: MaterialiKg = {};
    if (f) for (const m of Object.keys(f.materiali) as Materiale[]) kg[m] = Math.max(0, Math.round((s.arrivati[m] ?? 0) - quota * f.materiali[m]!));
    return { fase: s.fase, nFasi: p.fasi.length, nome: f?.nome ?? "", quota, kg, fermo: this.fermo.get(id) ?? [] };
  }

  info(e?: Economia | null): EdificioInfo[] {
    return this.infoBase(e).map((q0, k) => {
      const ed = this.lista[k], q = ed.sostegno ? { ...q0, sostegno: ed.sostegno } : q0, pr = this.prev.get(ed.id);
      return ed.lotto && !this.demol.has(ed.id) ? { ...q, lotto: ed.lotto, recinto: !ed.cantiere || pr?.fasi[ed.cantiere.fase]?.nome !== pr?.fasi[0]?.nome } : q;
    });
  }
  private infoBase(e?: Economia | null): EdificioInfo[] {
    return this.lista.map((ed) => {
      const s = ed.cantiere, p = this.prev.get(ed.id)!;
      const dm = this.infoDemol(ed, e);
      if (dm) {
        // il disegno mostra il cantiere al contrario: la fase che si smonta cala da 1 a 0, quelle dopo non ci sono più
        const k = { fase: dm.fase, nFasi: dm.nFasi, nome: dm.nome, quota: 1 - dm.quota, kg: {}, fermo: [] as string[] };
        return { id: ed.id, tipo: ed.tipo, x: ed.x, y: ed.y, rot: ed.rot, demolizione: true,
          ...(dm.campata ? { cant: null, campate: (ed.campate ?? 1) - 1, campataCant: k } : { cant: k }) };
      }
      const camp = ed.campate || ed.campataCantiere ? { campate: ed.campate ?? 0,
        campataCant: ed.campataCantiere ? this.statoCant(ed.id, ed.campataCantiere, this.prevCampata.get(ed.id)!) : null } : {};
      if (!s) {
        const A = e?.aie.find((a) => a.id === ed.id);
        const fz = this.dati.edifici[ed.tipo]?.funzione, f = ed.famiglia !== undefined ? e?.famiglie.find((q) => q.id === ed.famiglia) : undefined;
        const casa = fz?.famiglie && fz.personeMax ? { casa: f ? { famiglia: f.id, uomini: f.uomini, donne: f.donne, anziani: f.anziani, bambini: f.bambini, personeMax: fz.personeMax } : null } : {};
        const fuoco = fz?.luceM ? { fuoco: { acceso: this.accesi.has(ed.id), spento: this.spenti.has(ed.id), legnaKgNotte: fz.legnaKgNotte ?? 0, luceM: fz.luceM } } : {};
        return { id: ed.id, tipo: ed.tipo, x: ed.x, y: ed.y, rot: ed.rot, cant: null, ...camp, ...casa, ...fuoco,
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
      if (ed.sostegno) v.push(0x505, SOSTEGNI.indexOf(ed.sostegno.tipo), ed.sostegno.quota);
      // campate: solo se ce ne sono (salvataggi vecchi: impronta uguale)
      const c = ed.campataCantiere;
      if (ed.campate || c) {
        v.push(-15, ed.campate ?? 0);
        if (c) { v.push(c.fase, Math.round(c.giornateFase * 1e6), c.asciuga ?? 0); for (const m of MATERIALI) v.push(Math.round((c.arrivati[m] ?? 0) * 1000)); }
      }
    }
    // lotti delle capanne: solo se ce ne sono (salvataggi vecchi: impronta uguale)
    for (const ed of this.lista) if (ed.lotto) v.push(-18, ed.id, ...ed.lotto);
    // acqua di pozzi e cisterne: solo se c'è (salvataggi vecchi: impronta uguale)
    for (const ed of this.lista) { if (ed.acquaL !== undefined) v.push(-19, ed.id, ed.acquaL); if (ed.acquaQ !== undefined) v.push(-21, ed.id, ed.acquaQ); if (ed.pozzo) v.push(-20, ed.id, ed.pozzo.faldaCm, ed.pozzo.fondoCm); }
    // fuochi: solo se ce ne sono (salvataggi vecchi: impronta uguale)
    if (this.accesi.size || this.spenti.size) v.push(-16, ...[...this.accesi].sort((a, b) => a - b), -17, ...[...this.spenti].sort((a, b) => a - b));
    return v;
  }

  /** fuochi finiti e in piedi (luceM nei dati), in ordine di id */
  fuochi(): Edificio[] {
    return this.lista.filter((ed) => !ed.cantiere && ed.stato > 0 && !this.demol.has(ed.id) && (this.dati.edifici[ed.tipo]?.funzione.luceM ?? 0) > 0);
  }

  /**
   * Notti di un passo: ogni fuoco non spento dal giocatore brucia legnaKgNotte × notti dalla legna comune (in ordine di id);
   * se la legna non basta resta spento. Restituisce i kg bruciati e quanti fuochi sono rimasti senza legna.
   */
  bruciaNotti(notti: number, legna: { kg: number }): { kg: number; senzaLegna: number } {
    this.accesi.clear();
    let kg = 0, senzaLegna = 0;
    for (const ed of this.fuochi()) {
      if (this.spenti.has(ed.id)) continue;
      const serve = Math.ceil((this.dati.edifici[ed.tipo].funzione.legnaKgNotte ?? 0) * notti);
      if (legna.kg < serve) { senzaLegna++; continue; }
      legna.kg -= serve; kg += serve; this.accesi.add(ed.id);
    }
    return { kg, senzaLegna };
  }

  /** il giocatore spegne o riaccende un fuoco; riacceso brucia dal passo dopo (se c'è legna), spento smette subito */
  accendi(id: number, acceso: boolean): { ok: true } | { ok: false; motivo: string } {
    const ed = this.lista.find((q) => q.id === id);
    if (!ed || !(this.dati.edifici[ed.tipo]?.funzione.luceM)) return { ok: false, motivo: "non è un fuoco" };
    if (acceso) this.spenti.delete(id); else { this.spenti.add(id); this.accesi.delete(id); }
    return { ok: true };
  }

  /** dove sta la fiamma di ogni fuoco: centro dell'impronta + luceOrigine ruotata (celle), altezza da terra (m) */
  luci(cellM: number): { id: number; tipo: string; x: number; y: number; zM: number; raggioM: number; acceso: boolean }[] {
    return this.fuochi().map((ed) => {
      const d = this.dati.edifici[ed.tipo], p = impronta(d, ed.x, ed.y, ed.rot), o = d.funzione.luceOrigine ?? [0, 0, 0];
      // il lato +x del modello: rot 0 → +x, 1 → -y, 2 → -x, 3 → +y (come impronta())
      const c = [1, 0, -1, 0][ed.rot], s = [0, -1, 0, 1][ed.rot];
      return { id: ed.id, tipo: ed.tipo, x: p.x0 + (p.w - 1) / 2 + (c * o[0] - s * o[1]) / cellM, y: p.y0 + (p.h - 1) / 2 + (s * o[0] + c * o[1]) / cellM,
        zM: o[2], raggioM: d.funzione.luceM!, acceso: this.accesi.has(ed.id) };
    });
  }

  salva(): EdificiSalvati {
    return { next: this.next, lista: this.lista.map((ed) => ({ ...ed, ...(ed.lotto ? { lotto: [...ed.lotto] as Lotto } : {}), cantiere: ed.cantiere ? { ...ed.cantiere, arrivati: { ...ed.cantiere.arrivati } } : null,
      ...(ed.campataCantiere ? { campataCantiere: { ...ed.campataCantiere, arrivati: { ...ed.campataCantiere.arrivati } },
        prevCampata: JSON.parse(JSON.stringify(this.prevCampata.get(ed.id))) } : { campataCantiere: undefined }),
      // il preventivo serve solo finché c'è il cantiere (salvataggi più piccoli: 40 capanne di partenza)
      ...(ed.cantiere ? { prev: JSON.parse(JSON.stringify(this.prev.get(ed.id))) } : { prev: undefined }), posto: this.posto.get(ed.id) ?? null,
      ...(this.demol.has(ed.id) ? { demol: { ...this.demol.get(ed.id)! } } : {}) })),
      ...(this.accesi.size || this.spenti.size ? { fuochi: { accesi: [...this.accesi], spenti: [...this.spenti] } } : {}) };
  }

  carica(s: EdificiSalvati, size: number): void {
    if (!s || !Array.isArray(s.lista) || !Number.isInteger(s.next)) throw new Error("Salvataggio danneggiato: edifici non validi");
    this.next = s.next; this.lista = []; this.prev.clear(); this.prevCampata.clear(); this.posto.clear(); this.fermo.clear(); this.demol.clear(); this.accesi.clear(); this.spenti.clear(); this.cella.fill(0);
    for (const r of s.lista) {
      const d = this.dati.edifici[r.tipo];
      if (!d || !Number.isInteger(r.id) || !Number.isInteger(r.x) || !Number.isInteger(r.y) || ![0, 1, 2, 3].includes(r.rot) || (r.cantiere && (!r.prev || !Array.isArray(r.prev.fasi))))
        throw new Error("Salvataggio danneggiato: edificio non valido");
      const c: StatoCantiere | null = r.cantiere ? { fase: r.cantiere.fase | 0, giornateFase: Number(r.cantiere.giornateFase) || 0, arrivati: { ...r.cantiere.arrivati },
        ...(r.cantiere.asciuga ? { asciuga: r.cantiere.asciuga | 0 } : {}) } : null;
      const campate = r.campate === undefined ? 0 : r.campate | 0;
      if (campate < 0 || campate > (d.campata?.max ?? 0) || (r.campataCantiere && (!d.campata || !r.prevCampata || !Array.isArray(r.prevCampata.fasi))))
        throw new Error("Salvataggio danneggiato: campate non valide");
      const cc: StatoCantiere | null = r.campataCantiere ? { fase: r.campataCantiere.fase | 0, giornateFase: Number(r.campataCantiere.giornateFase) || 0,
        arrivati: { ...r.campataCantiere.arrivati }, ...(r.campataCantiere.asciuga ? { asciuga: r.campataCantiere.asciuga | 0 } : {}) } : null;
      const ed: Edificio = { id: r.id, tipo: r.tipo, x: r.x, y: r.y, rot: r.rot as Rotazione, cantiere: c, stato: Number(r.stato), ...(r.famiglia !== undefined ? { famiglia: r.famiglia } : {}),
        ...(r.sostegno ? { sostegno: sostegnoValido(r.sostegno) } : {}), ...(r.lotto ? { lotto: lottoValido(r.lotto, size) } : {}), ...(campate ? { campate } : {}), ...(cc ? { campataCantiere: cc } : {}), ...acquaValida(r) };
      this.lista.push(ed); if (r.prev && c) this.prev.set(ed.id, r.prev);
      if (cc) this.prevCampata.set(ed.id, r.prevCampata!);
      if (r.posto !== null && r.posto !== undefined) this.posto.set(ed.id, r.posto);
      if (r.demol) {
        const f = r.demol.campata ? d.campata?.fasi : d.fasi;
        if (!f || !Number.isInteger(r.demol.fase) || r.demol.fase < 0 || r.demol.fase >= f.length || (r.demol.campata && !campate)) throw new Error("Salvataggio danneggiato: demolizione non valida");
        this.demol.set(ed.id, { campata: !!r.demol.campata, fase: r.demol.fase, fatto: Number(r.demol.fatto) || 0 });
      }
      for (const i of celleImpronta(impronta(d, ed.x, ed.y, ed.rot, campate + (cc ? 1 : 0)), size)) this.cella[i] = ed.id;
    }
    if (s.fuochi) {
      const ok = (a: unknown) => Array.isArray(a) && a.every((id) => this.lista.some((q) => q.id === id && (this.dati.edifici[q.tipo]?.funzione.luceM ?? 0) > 0));
      if (!ok(s.fuochi.accesi) || !ok(s.fuochi.spenti)) throw new Error("Salvataggio danneggiato: fuochi non validi");
      for (const id of s.fuochi.accesi) this.accesi.add(id);
      for (const id of s.fuochi.spenti) this.spenti.add(id);
    }
  }
}

function sostegnoValido(s: unknown): NonNullable<Edificio["sostegno"]> {
  const q = s as { tipo?: Sostegno; quota?: number };
  if (!q || !SOSTEGNI.includes(q.tipo!) || !Number.isInteger(q.quota)) throw new Error("Salvataggio danneggiato: sostegno di un edificio non valido");
  return { tipo: q.tipo!, quota: q.quota! };
}

function lottoValido(l: unknown, S: number): Lotto {
  if (!Array.isArray(l) || l.length !== 4 || l.some((n) => !Number.isInteger(n)) || l[0] < 0 || l[1] < 0 || l[2] < 1 || l[3] < 1 || l[0] + l[2] > S || l[1] + l[3] > S)
    throw new Error("Salvataggio danneggiato: orto della capanna non valido");
  return [l[0], l[1], l[2], l[3]];
}

export interface EdificiSalvati {
  next: number;
  lista: (Edificio & { prev?: Preventivo; posto: number | null; prevCampata?: Preventivo; demol?: Demolizione })[];
  fuochi?: { accesi: number[]; spenti: number[] };
}

export interface Demolizione { campata: boolean; fase: number; fatto: number }

export type { Posto };
