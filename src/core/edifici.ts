// Edifici dell'età regia (ondata 1): capanne, granai, legnaia, aia.
// Funzioni pure, senza World: le usa il nucleo (aggancio in economy/world, thread banco Palatino)
// e l'anteprima dell'interfaccia. Nessun numero di gioco è scritto qui: arrivano da data/edifici/*.json.
//
// Divisione dei compiti concordata (2026-12-13):
// - qui: dati, impronta sulla griglia da 2 m, controllo della posa, preventivo del cantiere,
//   avanzamento puro di un cantiere, usura/crollo/macerie, capienze, posa automatica nella zona del quartiere;
// - economy.ts: chi lavora e quante giornate-uomo arrivano (unico scheduler delle braccia), trasporto materiali.
import { Rng } from "./rng";

export type Materiale = "legnoDuro" | "legnoTenero" | "paglia" | "argilla" | "pietra" | "travi";
/** materiali degli edifici, nell'ordine dell'impronta (non si cambia: i salvataggi vecchi la controllano) */
export const MATERIALI: Materiale[] = ["legnoDuro", "legnoTenero", "paglia", "argilla", "pietra"];
/** tutti i materiali dei cantieri: le travi squadrate per ora le usano solo i ponti, più avanti anche gli edifici */
export const MATERIALI_CANTIERE: Materiale[] = [...MATERIALI, "travi"];
export type MaterialiKg = Partial<Record<Materiale, number>>;

export interface FaseDati {
  nome: string; giornate: number; materiali: Materiale[];
  /** giorni di attesa senza lavoro a fase finita (argilla che asciuga) */
  attesaGiorni?: number;
  /** finestra di giorni dell'anno (0..364, può scavalcare capodanno) in cui la fase non si fa (gelo) */
  vietata?: [number, number];
}

export interface FunzioneEdificio {
  famiglie?: number; personeMax?: number; riparoFreddo?: boolean; dispensaKgPerPersona?: number; focolare?: boolean; riunioni?: boolean;
  ciboKg?: number; moltiplicatorePerdite?: number; richiedeTufo?: boolean;
  legnaKg?: number; moltiplicatorePerditeLegna?: number;
  trebbiaturaHaStagione?: number; efficienzaSenzaAia?: number;
  /** mercato comune: quanti banchi, uno per merce (mercato.ts) */
  banchi?: number;
  /** allevamento (ondata 2): recinto in m² e m² per capo di ogni specie; stalla in capi bovini; fieno al coperto in kg */
  recintoM2?: number; m2PerCapo?: Record<string, number>; riparoPastore?: boolean;
  stallaM2?: number; capiBovini?: number;
  fienoKg?: number; fienoCoperto?: boolean;
  /** botteghe (ondata 3, mestieri): persone che ci lavorano insieme al massimo */
  posti?: number;
  /** deposito delle merci: ci arrivano i prodotti delle botteghe (trasporti.ts) */
  depositoMerci?: boolean;
  /** acqua: litri al giorno che si possono attingere (pozzo), litri tenuti (cisterna), tetti e cortili che ci scolano (m²),
   *  profondità massima della falda raggiungibile scavando (m) */
  acquaLitriGiorno?: number; acquaLitri?: number; raccoltaM2?: number; profonditaMaxM?: number; acquaPulita?: boolean;
  /** discesa alla riva del Tevere: si riempie e si carica più in fretta (acqua_bere.ts) */ discesaTevere?: boolean;
  /** luce di notte (falò, fiaccole): raggio illuminato (m), legna bruciata a notte (kg), fuoco vivo all'aperto,
   *  punto da cui parte la luce [x, y, z] in m nel modello (z in alto, centro dell'impronta = 0,0) */
  luceM?: number; legnaKgNotte?: number; fuoco?: boolean; luceOrigine?: [number, number, number];
}

export interface EdificioDati {
  nome: string;
  gruppo: "casa" | "magazzino" | "lavoro" | "allevamento" | "acqua" | "luce";
  /** casa nella roccia: parete tagliata dietro un cortile (rupe.ts) */
  rupe?: import("./rupe").RupeDati;
  /** famiglia di sostegni sui pendii (sostegni.ts); assente = si spiana l'impronta come prima */
  sostegni?: string;
  impronta: [number, number]; // celle da 2 m, [larghezza x, profondità y] con rotazione 0
  altezzaM: number;
  funzione: FunzioneEdificio;
  materialiKg: MaterialiKg;
  fasi: FaseDati[];
  usuraAnnua: number;
  rischioFuocoAnno: number;
  distanzaFuocoM: number;
  /** opera grande: una fase per ogni pezzo nuovo (DECISO utente 2026-12-14) */
  grande?: boolean;
  /**
   * Ampliamento a campate (DECISO utente 2026-12-15): l'edificio finito si allunga di una campata alla volta sul lato +x
   * del modello (lato lungo), ognuna col suo piccolo cantiere (fasi, materiali) e la sua capienza in più.
   */
  campata?: CampataDati;
}

export interface CampataDati {
  /** celle da 2 m che ogni campata aggiunge in lunghezza */
  celle: number;
  /** campate in più al massimo */
  max: number;
  materialiKg: MaterialiKg;
  fasi: FaseDati[];
  /** capienze che ogni campata aggiunge (solo i campi numerici: ciboKg, legnaKg, fienoKg, capiBovini, ...) */
  funzione: Partial<FunzioneEdificio>;
}

export interface EdificiDati {
  cantiere: {
    mestiere: string;
    /** chi guida una fase, secondo il materiale che usa (es. legno duro → carpentiere); le altre fasi sono del mestiere generico */
    guida?: Partial<Record<Materiale, string>>;
    /** chi guida una fase, per nome: vince sul materiale */
    guidaFasi?: Record<string, string>;
    taglioGiornateCella: Record<string, number>;
    legnaKgCellaTagliata: Record<string, number>;
    /** canne tagliate dal canneto: vanno nel cantiere come paglia per il tetto */
    canneKgCellaTagliata?: Record<string, number>;
    spianoGiornatePerMetro: number;
    dislivelloMaxCm: number;
    sostegni?: import("./sostegni").SostegniDati;
    acquaMaxMm: number;
    scavoMaxCm: number;
  };
  manutenzione: { sogliaDanno: number; recuperoMacerie: number };
  /** scoperte dall'uso: ogni edificio dello stesso tipo già finito accorcia il lavoro dei successivi */
  esperienza?: { riduzionePerEdificio: number; riduzioneMax: number };
  edifici: Record<string, EdificioDati>;
  quartiere: { varianti: string[]; spazioTraCapanneM: number;
    /** orto recintato accanto a ogni capanna (orti.ts); assente = capanne senza terra */ lotto?: import("./orti").LottoDati };
  /** misure per i vincoli del posto delle botteghe (vedi contestoPosto) */
  posto?: { acquaMinMm: number; cercaAcquaM: number; valleRaggioM: number; valleMargineCm: number; cercaFaldaM?: number; faldaPendenza?: number };
}

/** rotazione in quarti di giro (0..3): con 1 e 3 larghezza e profondità si scambiano */
export type Rotazione = 0 | 1 | 2 | 3;

export interface Impronta { x0: number; y0: number; w: number; h: number }

/**
 * Impronta sulla griglia. La cella toccata dal giocatore (x, y) è il centro dell'impronta
 * (con lato pari: la cella in basso a sinistra del centro). Nessuno spostamento automatico.
 */
export function impronta(d: EdificioDati, x: number, y: number, rot: Rotazione, campate = 0): Impronta {
  const [a, b] = d.impronta;
  const w = rot % 2 === 0 ? a : b, h = rot % 2 === 0 ? b : a;
  const p = { x0: x - ((w - 1) >> 1), y0: y - ((h - 1) >> 1), w, h };
  const n = campate * (d.campata?.celle ?? 0);
  if (n <= 0) return p;
  // il lato +x del modello: rot 0 → +x, 1 → -y, 2 → -x, 3 → +y (la scena ruota il modello di -rot·90° attorno all'alto)
  if (rot === 0) p.w += n; else if (rot === 1) { p.y0 -= n; p.h += n; } else if (rot === 2) { p.x0 -= n; p.w += n; } else p.h += n;
  return p;
}

/** Celle della campata numero k (1 = la prima aggiunta): la striscia nuova da controllare con puoPosare prima di ampliare. */
export function improntaCampata(d: EdificioDati, x: number, y: number, rot: Rotazione, k: number): Impronta {
  const a = impronta(d, x, y, rot, k - 1), b = impronta(d, x, y, rot, k);
  if (rot === 0) return { x0: a.x0 + a.w, y0: a.y0, w: b.w - a.w, h: a.h };
  if (rot === 1) return { x0: b.x0, y0: b.y0, w: b.w, h: b.h - a.h };
  if (rot === 2) return { x0: b.x0, y0: b.y0, w: b.w - a.w, h: b.h };
  return { x0: a.x0, y0: a.y0 + a.h, w: a.w, h: b.h - a.h };
}

/** Funzione dell'edificio con le campate finite sommate (campi numerici). */
export function funzioneDi(dati: EdificiDati, e: Edificio): FunzioneEdificio {
  const d = dati.edifici[e.tipo], n = e.campate ?? 0;
  if (!d?.campata || n <= 0) return d?.funzione ?? {};
  const f: FunzioneEdificio = { ...d.funzione };
  for (const [k, v] of Object.entries(d.campata.funzione)) if (typeof v === "number") (f as Record<string, unknown>)[k] = ((f as Record<string, number>)[k] ?? 0) + v * n;
  return f;
}

export function celleImpronta(p: Impronta, size: number): number[] {
  const out: number[] = [];
  for (let y = p.y0; y < p.y0 + p.h; y++) for (let x = p.x0; x < p.x0 + p.w; x++) out.push(y * size + x);
  return out;
}

/** Quello che la posa deve sapere del mondo. Tutti gli array sono indicizzati y*size+x. */
export interface ContestoPosa {
  size: number;
  height: ArrayLike<number>; // quota attuale (cm)
  baseHeight: ArrayLike<number>; // quota naturale (cm): sotto di oltre scavoMaxCm = fossato/scavo
  opera: ArrayLike<number>; // != 0 = opera (argine, palizzata, muro, botole…)
  water: ArrayLike<number>; // mm
  veg?: ArrayLike<number>; // codice VEG di base.ts (0 nessuna, 1 prato, 2 macchia, 3 bosco, 4 canneto)
  /** id dell'edificio che occupa la cella (0 = libera) */
  edificio?: ArrayLike<number>;
  /** celle (ordinate) dei posti di lavoro: campi, tagli… non ci si costruisce sopra */
  aree?: Int32Array[];
  /** solo per edifici con richiedeTufo */
  tufo?: (i: number) => boolean;
  /** se false, la vegetazione blocca la posa invece di entrare nel cantiere come taglio */
  taglioNelCantiere?: boolean;
}

export type EsitoPosa = { ok: true; celle: number[]; /** sostegno scelto dagli abitanti e alternative */ sostegno?: import("./sostegni").SceltaSostegno } | { ok: false; motivo: string; cella?: number };

const contiene = (ordinati: Int32Array, v: number) => {
  let lo = 0, hi = ordinati.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1; const c = ordinati[m]; if (c === v) return true; if (c < v) lo = m + 1; else hi = m - 1; }
  return false;
};

/** Si può costruire qui? Restituisce il primo motivo di rifiuto, in italiano, con la cella colpevole. */
export function puoPosare(dati: EdificiDati, tipo: string, p: Impronta, c: ContestoPosa): EsitoPosa {
  const d = dati.edifici[tipo];
  if (!d) return { ok: false, motivo: `edificio sconosciuto: ${tipo}` };
  const S = c.size, K = dati.cantiere;
  if (p.x0 < 0 || p.y0 < 0 || p.x0 + p.w > S || p.y0 + p.h > S) return { ok: false, motivo: "fuori dalla mappa" };
  const celle = celleImpronta(p, S);
  let hMin = Infinity, hMax = -Infinity;
  for (const i of celle) {
    if (c.opera[i] !== 0) return { ok: false, motivo: "c'è già un'opera (argine, palizzata, muro o botola)", cella: i };
    if (c.edificio && c.edificio[i] !== 0) return { ok: false, motivo: "c'è già un altro edificio", cella: i };
    if (c.baseHeight[i] - c.height[i] > K.scavoMaxCm) return { ok: false, motivo: "terreno scavato (fossato)", cella: i };
    if (c.water[i] > K.acquaMaxMm) return { ok: false, motivo: "c'è acqua", cella: i };
    if (c.aree) for (const a of c.aree) if (contiene(a, i)) return { ok: false, motivo: "dentro un campo o un'area di lavoro", cella: i };
    if (c.taglioNelCantiere === false && c.veg && K.taglioGiornateCella[String(c.veg[i])]) return { ok: false, motivo: "c'è vegetazione: prima va tagliata", cella: i };
    if (d.funzione.richiedeTufo && c.tufo && !c.tufo(i)) return { ok: false, motivo: "serve roccia di tufo", cella: i };
    hMin = Math.min(hMin, c.height[i]); hMax = Math.max(hMax, c.height[i]);
  }
  if (!d.rupe && hMax - hMin > K.dislivelloMaxCm) return { ok: false, motivo: `terreno troppo ripido (${((hMax - hMin) / 100).toFixed(1)} m di dislivello)` };
  if (d.funzione.profonditaMaxM !== undefined) {
    const f = faldaM(dati, p, c);
    if (f > d.funzione.profonditaMaxM) return { ok: false, motivo: isFinite(f) ? `acqua troppo profonda (circa ${Math.round(f)} m, si scava fino a ${d.funzione.profonditaMaxM}): qui serve una cisterna` : "nessuna acqua sotto terra qui vicino" };
  }
  return { ok: true, celle };
}

// ---------------------------------------------------------------- cantiere

export interface FaseCantiere { nome: string; giornate: number; materiali: MaterialiKg; attesaGiorni?: number; vietata?: [number, number] }

export interface Preventivo {
  fasi: FaseCantiere[];
  giornateTotali: number;
  materialiKg: MaterialiKg;
  /** legna che esce dal taglio della vegetazione dell'impronta (va all'economia) */
  legnaDalTaglioKg: number;
  /** canne dal taglio del canneto: finito il taglio entrano nel cantiere come paglia */
  pagliaDalTaglioKg: number;
  /** quota di lavoro risparmiata grazie agli edifici dello stesso tipo già costruiti (0..riduzioneMax) */
  riduzioneEsperienza: number;
  /** sostegno al posto dello spianamento: terreno da toccare e pietra che ne esce */
  sostegno?: { fase: string; terreno: [number, number][]; resaPietraKg: number };
  quotaSpiano: number; // quota (cm) a cui viene spianato il fondo: la media dell'impronta
}

/**
 * Fasi del cantiere per un edificio in un posto preciso: prima taglio della vegetazione
 * e spianamento (se servono), poi le fasi dell'edificio. I materiali di ogni fase sono la
 * parte dei materiali totali dei suoi tipi, divisa tra le fasi che usano lo stesso tipo.
 */
export function preventivo(dati: EdificiDati, tipo: string, celle: number[], c: Pick<ContestoPosa, "height" | "veg">,
  opz: { costruiti?: number; campata?: boolean; sostegno?: import("./sostegni").PianoSostegno } = {}): Preventivo {
  // con campata: il cantiere di una campata in più (celle = solo la striscia nuova); stesse regole di taglio e spianamento
  const base = dati.edifici[tipo], K = dati.cantiere;
  if (opz.campata && !base.campata) throw new Error(`${tipo}: non si amplia`);
  const d = opz.campata ? base.campata! : base;
  const fasi: FaseCantiere[] = [];
  let taglio = 0, legna = 0, canne = 0;
  // solo la vegetazione che si taglia (macchia, bosco, canneto): il prato resta
  if (c.veg) for (const i of celle) { const v = String(c.veg[i]); taglio += K.taglioGiornateCella[v] ?? 0; legna += K.legnaKgCellaTagliata[v] ?? 0; canne += K.canneKgCellaTagliata?.[v] ?? 0; }
  if (taglio > 0) fasi.push({ nome: "taglio", giornate: taglio, materiali: {} });
  let hMin = Infinity, hMax = -Infinity, somma = 0;
  for (const i of celle) { hMin = Math.min(hMin, c.height[i]); hMax = Math.max(hMax, c.height[i]); somma += c.height[i]; }
  const spiano = Math.round(((hMax - hMin) / 100) * K.spianoGiornatePerMetro * celle.length / 4);
  if (opz.sostegno) fasi.push(opz.sostegno.fase);
  else if (spiano > 0) fasi.push({ nome: "spianamento", giornate: spiano, materiali: {} });
  const usi: Partial<Record<Materiale, number>> = {};
  for (const f of d.fasi) for (const m of f.materiali) usi[m] = (usi[m] ?? 0) + 1;
  const E = dati.esperienza;
  const rid = E ? Math.min(E.riduzioneMax, E.riduzionePerEdificio * (opz.costruiti ?? 0)) : 0;
  for (const f of d.fasi) {
    const mat: MaterialiKg = {};
    for (const m of f.materiali) mat[m] = Math.round((d.materialiKg[m] ?? 0) / (usi[m] ?? 1));
    const fc: FaseCantiere = { nome: f.nome, giornate: Math.round(f.giornate * (1 - rid) * 10) / 10, materiali: mat };
    if (f.attesaGiorni) fc.attesaGiorni = f.attesaGiorni;
    if (f.vietata) fc.vietata = f.vietata;
    fasi.push(fc);
  }
  const materialiKg: MaterialiKg = { ...d.materialiKg }, P = opz.sostegno;
  if (P) for (const [m, v] of Object.entries(P.fase.materiali)) materialiKg[m as Materiale] = (materialiKg[m as Materiale] ?? 0) + v!;
  return {
    ...(P ? { sostegno: { fase: P.fase.nome, terreno: P.terreno, resaPietraKg: P.resaPietraKg } } : {}),
    fasi, giornateTotali: fasi.reduce((s, f) => s + f.giornate, 0), materialiKg,
    legnaDalTaglioKg: legna, pagliaDalTaglioKg: canne, riduzioneEsperienza: rid, quotaSpiano: Math.round(somma / celle.length),
  };
}

/** mestiere che guida una fase del cantiere di un edificio */
export function mestiereFase(dati: EdificiDati, f: FaseCantiere | undefined): string {
  const G = dati.cantiere.guida, n = f && dati.cantiere.guidaFasi?.[f.nome]; if (n) return n;
  if (f && G) for (const m of MATERIALI) if (G[m] && (f.materiali[m] ?? 0) > 0) return G[m]!;
  return dati.cantiere.mestiere;
}

export interface StatoCantiere {
  fase: number; // indice in preventivo.fasi; = fasi.length a lavoro finito
  giornateFase: number; // giornate già fatte nella fase corrente
  arrivati: MaterialiKg; // materiali portati in cantiere e non ancora usati nelle fasi finite
  /** giorni di asciugatura che mancano prima di poter iniziare la fase corrente */
  asciuga?: number;
}

export const nuovoCantiere = (): StatoCantiere => ({ fase: 0, giornateFase: 0, arrivati: {} });

export type Fermo = "materiali" | "asciugatura" | "stagione";
export interface EsitoAvanza {
  stato: StatoCantiere; giornateUsate: number; finito: boolean; fasiFinite: string[]; attesaMateriali: Materiale[];
  /** perché il cantiere si è fermato in questo passo (vuoto se ha lavorato tutto) */
  fermo: Fermo[];
}

const inFinestra = (g: number, [a, b]: [number, number]) => (a <= b ? g >= a && g <= b : g >= a || g <= b);

/**
 * Avanza un cantiere (puro: non tocca lo stato in ingresso). `giornate` sono le giornate-uomo
 * del passo, `portati` i materiali arrivati nel passo. Una fase non supera la parte del suo lavoro
 * coperta dai materiali arrivati (con metà dei pali si fa metà della fase dei pali).
 * Con `cal` (primo giorno dell'anno del passo e numero di giorni) il passo va giorno per giorno:
 * le giornate si dividono in parti uguali, i giorni di asciugatura e quelli vietati dalla stagione
 * non usano lavoro. Senza `cal` non ci sono attese né stagioni (prova veloce e vecchi chiamanti).
 * Le giornate non usate tornano allo scheduler tramite `giornateUsate`.
 */
export function avanza(p: Preventivo, s0: StatoCantiere, giornate: number, portati: MaterialiKg = {},
  cal?: { giorno: number; giorni: number }): EsitoAvanza {
  const s: StatoCantiere = { fase: s0.fase, giornateFase: s0.giornateFase, arrivati: { ...s0.arrivati }, asciuga: s0.asciuga ?? 0 };
  for (const m of MATERIALI_CANTIERE) if (portati[m]) s.arrivati[m] = (s.arrivati[m] ?? 0) + portati[m]!;
  const fasiFinite: string[] = [];
  const attesa = new Set<Materiale>();
  const fermo = new Set<Fermo>();
  let usate = 0;
  /** lavora con `budget` giornate senza calendario; restituisce le giornate usate */
  const lavora = (budget: number, giorno: number | null) => {
    let resto = budget;
    while (s.fase < p.fasi.length && resto > 1e-9) {
      const f = p.fasi[s.fase];
      if (giorno !== null && (s.asciuga ?? 0) > 0) { fermo.add("asciugatura"); break; }
      if (giorno !== null && f.vietata && inFinestra(giorno, f.vietata)) { fermo.add("stagione"); break; }
      let quota = 1;
      for (const m of Object.keys(f.materiali) as Materiale[]) {
        const serve = f.materiali[m]!;
        if (serve > 0) { const q = Math.min(1, (s.arrivati[m] ?? 0) / serve); if (q < 1) attesa.add(m); quota = Math.min(quota, q); }
      }
      const fattibili = f.giornate * quota - s.giornateFase;
      if (fattibili <= 1e-9) { fermo.add("materiali"); break; }
      const fatte = Math.min(resto, fattibili);
      s.giornateFase += fatte; resto -= fatte;
      if (s.giornateFase >= f.giornate - 1e-9) {
        for (const m of Object.keys(f.materiali) as Materiale[]) s.arrivati[m] = Math.max(0, (s.arrivati[m] ?? 0) - f.materiali[m]!);
        if (f.nome === "taglio" && p.pagliaDalTaglioKg > 0) s.arrivati.paglia = (s.arrivati.paglia ?? 0) + p.pagliaDalTaglioKg;
        s.fase++; s.giornateFase = 0; fasiFinite.push(f.nome);
        if (giorno !== null && f.attesaGiorni) { s.asciuga = f.attesaGiorni; break; } // il resto della giornata non serve
      }
    }
    return budget - resto;
  };
  if (!cal) usate = lavora(giornate, null);
  else {
    const perGiorno = giornate / Math.max(1, cal.giorni);
    for (let k = 0; k < cal.giorni && s.fase < p.fasi.length; k++) {
      const g = (cal.giorno + k) % 365;
      if ((s.asciuga ?? 0) > 0) { s.asciuga!--; fermo.add("asciugatura"); continue; }
      usate += lavora(perGiorno, g);
    }
  }
  if (!s.asciuga) delete s.asciuga;
  const finito = s.fase >= p.fasi.length;
  if (finito) fermo.clear();
  return { stato: s, giornateUsate: usate, finito, fasiFinite, attesaMateriali: finito ? [] : [...attesa], fermo: [...fermo] };
}

/** Materiali che mancano ancora per finire il cantiere (per i portatori). */
export function materialiMancanti(p: Preventivo, s: StatoCantiere): MaterialiKg {
  const out: MaterialiKg = {};
  const serve: MaterialiKg = {};
  for (let k = s.fase; k < p.fasi.length; k++) for (const m of Object.keys(p.fasi[k].materiali) as Materiale[]) serve[m] = (serve[m] ?? 0) + p.fasi[k].materiali[m]!;
  for (const m of Object.keys(serve) as Materiale[]) { const q = serve[m]! - (s.arrivati[m] ?? 0); if (q > 0) out[m] = q; }
  return out;
}

// ---------------------------------------------------------------- vita dell'edificio

export interface Edificio {
  id: number;
  tipo: string;
  x: number; y: number; rot: Rotazione; // cella toccata dal giocatore (o scelta dalla famiglia nel quartiere)
  /** null = finito */
  cantiere: StatoCantiere | null;
  /** 1 = nuovo, 0 = crollato */
  stato: number;
  /** famiglia che ci abita (solo case) */
  famiglia?: number;
  /** orto recintato della capanna: x0, y0, larghezza, altezza in celle (assente: capanne dei salvataggi vecchi, altri edifici) */
  lotto?: [number, number, number, number];
  /** sostegno sul pendio e quota del pavimento, cm (assente: impronta spianata, o edificio di un salvataggio vecchio) */
  sostegno?: { tipo: import("./sostegni").Sostegno; quota: number };
  /** campate in più già finite (ampliamento); quella in costruzione ha il suo cantiere in campataCantiere */
  campate?: number;
  /** solo cisterne finite: litri d'acqua in vasca */
  acquaL?: number;
  /** cisterne: qualità dell'acqua in vasca, in millesimi (acqua_bere.ts); assente = pioggia pulita */
  acquaQ?: number;
  /** solo pozzi finiti: quota della falda (stagione media) e del fondo della canna, cm */
  pozzo?: { faldaCm: number; fondoCm: number };
  campataCantiere?: StatoCantiere | null;
}

/** Quanto funziona l'edificio: 0 in cantiere o crollato, 0,5 se danneggiato, 1 se buono. */
export function efficienza(dati: EdificiDati, e: Edificio): number {
  if (e.cantiere || e.stato <= 0) return 0;
  return e.stato < dati.manutenzione.sogliaDanno ? 0.5 : 1;
}

/** Usura di `giorni` giorni. Restituisce i materiali delle macerie se l'edificio è crollato nel periodo. */
export function usura(dati: EdificiDati, e: Edificio, giorni: number): { crollato: boolean; macerieKg: MaterialiKg } {
  if (e.cantiere || e.stato <= 0) return { crollato: false, macerieKg: {} };
  const d = dati.edifici[e.tipo];
  e.stato = Math.max(0, e.stato - d.usuraAnnua * giorni / 365);
  if (e.stato > 0) return { crollato: false, macerieKg: {} };
  return { crollato: true, macerieKg: macerie(dati, e.tipo) };
}

export function macerie(dati: EdificiDati, tipo: string): MaterialiKg {
  const d = dati.edifici[tipo], out: MaterialiKg = {};
  for (const m of Object.keys(d.materialiKg) as Materiale[]) out[m] = Math.round(d.materialiKg[m]! * dati.manutenzione.recuperoMacerie);
  return out;
}

/** Manutenzione: giornate-uomo e materiali per riportare lo stato a 1 (proporzionali all'usura). */
export function costoRiparazione(dati: EdificiDati, e: Edificio): { giornate: number; materialiKg: MaterialiKg } {
  const d = dati.edifici[e.tipo], danno = 1 - e.stato;
  // si rifà soprattutto l'ultima fase (il tetto): metà del suo lavoro e dei suoi materiali per danno pieno
  const ultima = d.fasi[d.fasi.length - 1];
  const usi: Partial<Record<Materiale, number>> = {};
  for (const f of d.fasi) for (const m of f.materiali) usi[m] = (usi[m] ?? 0) + 1;
  const mat: MaterialiKg = {};
  for (const m of ultima.materiali) mat[m] = Math.round((d.materialiKg[m] ?? 0) / (usi[m] ?? 1) * danno);
  return { giornate: Math.round(ultima.giornate * danno * 10) / 10, materialiKg: mat };
}

/** Capienze sommate degli edifici finiti (sostituiscono capienzaGranaioKg in economy.ts). */
export function capienze(dati: EdificiDati, edifici: Edificio[]) {
  let ciboKg = 0, legnaKg = 0, perditeCibo = 0, perditeLegna = 0, trebbiaturaHa = 0, posti = 0, riparo = 0, fienoKg = 0, capiBovini = 0;
  for (const e of edifici) {
    const f = funzioneDi(dati, e), k = efficienza(dati, e);
    if (k === 0) continue;
    if (f.ciboKg) { ciboKg += f.ciboKg * k; perditeCibo += f.ciboKg * k * (f.moltiplicatorePerdite ?? 1); }
    if (f.legnaKg) { legnaKg += f.legnaKg * k; perditeLegna += f.legnaKg * k * (f.moltiplicatorePerditeLegna ?? 1); }
    if (f.trebbiaturaHaStagione) trebbiaturaHa += f.trebbiaturaHaStagione * k;
    if (f.famiglie) { posti += f.famiglie; if (f.riparoFreddo && k === 1) riparo += f.famiglie; }
    if (f.fienoKg) fienoKg += f.fienoKg * k;
    if (f.capiBovini) capiBovini += Math.floor(f.capiBovini * k);
  }
  return {
    ciboKg: Math.round(ciboKg), legnaKg: Math.round(legnaKg),
    /** moltiplicatore medio delle perdite (pesato sulla capienza): 1 se non c'è nessun magazzino */
    moltiplicatorePerditeCibo: ciboKg > 0 ? perditeCibo / ciboKg : 1,
    moltiplicatorePerditeLegna: legnaKg > 0 ? perditeLegna / legnaKg : 1,
    trebbiaturaHaStagione: trebbiaturaHa,
    /** case: famiglie che possono abitarci e famiglie riparate dal freddo (casa non danneggiata) */
    postiFamiglia: posti, famiglieRiparate: riparo,
    /** fieno che sta al coperto (fienili) e buoi al riparo (stalle) */
    fienoKg: Math.round(fienoKg), capiBovini,
  };
}

/**
 * Capienza di un singolo edificio, per la scheda che si apre toccandolo (0 se in cantiere o crollato, metà se danneggiato).
 * capiStazzo: capi che lo stazzo contiene per ogni specie, se fosse pieno solo di quella.
 */
export function capienzaEdificio(dati: EdificiDati, e: Edificio): { ciboKg: number; legnaKg: number; fienoKg: number; capiBovini: number; capiStazzo: Record<string, number> } {
  const f = funzioneDi(dati, e), k = efficienza(dati, e);
  const capiStazzo: Record<string, number> = {};
  for (const sp of Object.keys(f.m2PerCapo ?? {})) capiStazzo[sp] = capiStazzo_(dati, e, sp);
  return {
    ciboKg: Math.round((f.ciboKg ?? 0) * k), legnaKg: Math.round((f.legnaKg ?? 0) * k), fienoKg: Math.round((f.fienoKg ?? 0) * k),
    capiBovini: Math.floor((f.capiBovini ?? 0) * k), capiStazzo,
  };
}

/** Capi di una specie che uno stazzo finito contiene (recinto / m² per capo); 0 se non è uno stazzo o la specie non c'è. */
export function capiStazzo(dati: EdificiDati, e: Edificio, specie: string): number { return capiStazzo_(dati, e, specie); }
function capiStazzo_(dati: EdificiDati, e: Edificio, specie: string): number {
  const f = funzioneDi(dati, e), k = efficienza(dati, e);
  if (!f?.recintoM2 || !f.m2PerCapo?.[specie] || k === 0) return 0;
  return Math.floor((f.recintoM2 * k) / f.m2PerCapo[specie]);
}

/** Coppie di edifici con focolare/fuoco più vicine della distanza di sicurezza (avviso e rischio di propagazione). */
export function vicinanzeFuoco(dati: EdificiDati, edifici: Edificio[], cellaM = 2): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < edifici.length; a++) for (let b = a + 1; b < edifici.length; b++) {
    const A = edifici[a], B = edifici[b];
    const dmin = Math.max(dati.edifici[A.tipo].distanzaFuocoM, dati.edifici[B.tipo].distanzaFuocoM);
    if (dmin <= 0) continue;
    const pa = impronta(dati.edifici[A.tipo], A.x, A.y, A.rot), pb = impronta(dati.edifici[B.tipo], B.x, B.y, B.rot);
    // distanza tra i bordi delle impronte, in metri
    const gx = Math.max(0, pb.x0 - (pa.x0 + pa.w), pa.x0 - (pb.x0 + pb.w));
    const gy = Math.max(0, pb.y0 - (pa.y0 + pa.h), pa.y0 - (pb.y0 + pb.h));
    if (Math.hypot(gx, gy) * cellaM < dmin) out.push([A.id, B.id]);
  }
  return out;
}

// ---------------------------------------------------------------- posto delle botteghe (ondata 3)

/** Quello che i vincoli dei mestieri chiedono del posto (stessa forma di ContestoPosto in src/core/mestieri.ts). */
export interface VicinanzePosto {
  /** dal bordo dell'impronta alla cella d'acqua più vicina, m (Infinity se non c'è entro posto.cercaAcquaM) */
  distanzaAcquaM: number;
  /** dal bordo dell'impronta al bordo della casa più vicina, m (Infinity senza case) */
  distanzaCaseM: number;
  /** [Ipotesi] il posto sta almeno valleMargineCm sotto ogni casa entro valleRaggioM (vero se non ce ne sono);
   *  la direzione della corrente non è ancora considerata */
  aValleDelleCase: boolean;
}

const distanzaBordi = (a: Impronta, b: Impronta) =>
  Math.hypot(Math.max(0, b.x0 - (a.x0 + a.w), a.x0 - (b.x0 + b.w)), Math.max(0, b.y0 - (a.y0 + a.h), a.y0 - (b.y0 + b.h)));

const quotaMedia = (p: Impronta, size: number, height: ArrayLike<number>) => {
  let s = 0, n = 0;
  for (let y = Math.max(0, p.y0); y < Math.min(size, p.y0 + p.h); y++) for (let x = Math.max(0, p.x0); x < Math.min(size, p.x0 + p.w); x++) { s += height[y * size + x]; n++; }
  return n ? s / n : 0;
};

/**
 * Acqua, case e valle attorno a un'impronta: il nucleo lo passa a vincoliPosto dei mestieri durante la prova di posa.
 * Le case sono gli edifici del gruppo "casa" (anche in cantiere).
 */
export function contestoPosto(dati: EdificiDati, p: Impronta, c: Pick<ContestoPosa, "size" | "height" | "water">,
  edifici: Edificio[], cellaM = 2): VicinanzePosto {
  const P = dati.posto ?? { acquaMinMm: 300, cercaAcquaM: 300, valleRaggioM: 400, valleMargineCm: 100 };
  const S = c.size, R = Math.ceil(P.cercaAcquaM / cellaM);
  let acqua = Infinity;
  for (let y = Math.max(0, p.y0 - R); y < Math.min(S, p.y0 + p.h + R); y++) {
    const dy = Math.max(0, p.y0 - y, y - (p.y0 + p.h - 1));
    if (dy >= acqua) continue;
    for (let x = Math.max(0, p.x0 - R); x < Math.min(S, p.x0 + p.w + R); x++) {
      if (c.water[y * S + x] < P.acquaMinMm) continue;
      const d = Math.hypot(Math.max(0, p.x0 - x, x - (p.x0 + p.w - 1)), dy);
      if (d < acqua) acqua = d;
    }
  }
  const qui = quotaMedia(p, S, c.height);
  let caseM = Infinity, valle = true;
  for (const e of edifici) {
    const d = dati.edifici[e.tipo];
    if (!d || d.gruppo !== "casa") continue;
    const q = impronta(d, e.x, e.y, e.rot, e.campate ?? 0), m = distanzaBordi(p, q) * cellaM;
    caseM = Math.min(caseM, m);
    if (m <= P.valleRaggioM && qui > quotaMedia(q, S, c.height) - P.valleMargineCm) valle = false;
  }
  return { distanzaAcquaM: acqua * cellaM, distanzaCaseM: caseM, aValleDelleCase: valle };
}

/**
 * Profondità stimata della falda sotto un'impronta, m. [Ipotesi] La falda sta alla quota del pelo dell'acqua più vicina
 * (fiume, fonte, palude: celle con almeno posto.acquaMinMm) e sale verso l'interno di faldaPendenza m per m di distanza.
 * Infinity se non c'è acqua entro posto.cercaFaldaM. Si cerca a passi di 4 celle (8 m): basta per una stima.
 */
export function faldaM(dati: EdificiDati, p: Impronta, c: Pick<ContestoPosa, "size" | "height" | "water">, cellaM = 2): number {
  const P = dati.posto, S = c.size;
  const minMm = P?.acquaMinMm ?? 300, pend = P?.faldaPendenza ?? 0.01, R = Math.ceil((P?.cercaFaldaM ?? 2000) / cellaM), passo = 4;
  const cx = p.x0 + (p.w - 1) / 2, cy = p.y0 + (p.h - 1) / 2;
  let migliore = Infinity; // quota della falda sotto il posto (cm), la più alta trovata
  for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(S, cy + R); y += passo) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(S, cx + R); x += passo) {
    const i = y * S + x, w = c.water[i];
    if (w < minMm) continue;
    const dM = Math.hypot(x - cx, y - cy) * cellaM;
    if (dM > R * cellaM) continue;
    const q = c.height[i] + w / 10 + pend * dM * 100;
    if (migliore === Infinity || q > migliore) migliore = q;
  }
  if (migliore === Infinity) return Infinity;
  let qui = 0, n = 0;
  for (let y = p.y0; y < p.y0 + p.h; y++) for (let x = p.x0; x < p.x0 + p.w; x++) { qui += c.height[y * S + x]; n++; }
  return Math.max(0, (qui / n - migliore) / 100);
}

// ---------------------------------------------------------------- quartiere

/**
 * Le famiglie scelgono dove posare le capanne dentro la zona disegnata dal giocatore
 * (celle ordinate, come da poligonoInCelle). Deterministico con lo stesso seme.
 * Regole: tutta l'impronta dentro la zona, posa valida, spazio libero attorno (spazioTraCapanneM),
 * preferenza per il terreno più piano. Restituisce al massimo `quante` posizioni.
 */
export function posaNelQuartiere(dati: EdificiDati, zona: Int32Array, quante: number, c: ContestoPosa, rng: Rng):
  { tipo: string; x: number; y: number; rot: Rotazione }[] {
  const S = c.size, Q = dati.quartiere;
  const margine = Math.ceil(Q.spazioTraCapanneM / 2); // celle da 2 m
  const occupato = new Uint8Array(S * S);
  if (c.edificio) for (let i = 0; i < zona.length; i++) if (c.edificio[zona[i]] !== 0) occupato[zona[i]] = 1;
  const out: { tipo: string; x: number; y: number; rot: Rotazione }[] = [];
  // candidati: celle della zona, ordinate per pendenza locale (poi per indice, per determinismo)
  const pend = (i: number) => {
    const x = i % S, y = (i / S) | 0;
    const h = c.height[i];
    const dx = x + 1 < S ? Math.abs(c.height[i + 1] - h) : 0, dy = y + 1 < S ? Math.abs(c.height[i + S] - h) : 0;
    return dx + dy;
  };
  const candidati = Array.from(zona).sort((a, b) => pend(a) - pend(b) || a - b);
  for (const i of candidati) {
    if (out.length >= quante) break;
    if (occupato[i]) continue;
    const tipo = Q.varianti[rng.int(Q.varianti.length)];
    const rot = rng.int(4) as Rotazione;
    const x = i % S, y = (i / S) | 0;
    const p = impronta(dati.edifici[tipo], x, y, rot);
    const larga: Impronta = { x0: p.x0 - margine, y0: p.y0 - margine, w: p.w + 2 * margine, h: p.h + 2 * margine };
    let libera = larga.x0 >= 0 && larga.y0 >= 0 && larga.x0 + larga.w <= S && larga.y0 + larga.h <= S;
    if (libera) for (const j of celleImpronta(larga, S)) if (occupato[j]) { libera = false; break; }
    if (!libera) continue;
    let dentro = true;
    for (const j of celleImpronta(p, S)) if (!contiene(zona, j)) { dentro = false; break; }
    if (!dentro) continue;
    // la zona del quartiere è dell'abitato: non conta come area di lavoro che vieta la posa
    if (!puoPosare(dati, tipo, p, { ...c, aree: c.aree?.filter((a) => a !== zona) }).ok) continue;
    for (const j of celleImpronta(p, S)) occupato[j] = 1;
    out.push({ tipo, x, y, rot });
  }
  return out;
}
