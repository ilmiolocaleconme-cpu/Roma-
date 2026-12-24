// Banco di prova strategico (livello "aggregato" del Documento 2.0, sezione "Mondo autonomo delle civiltà").
// Italia centrale dal 753 a.C., senza grafica: popoli e insediamenti con le STESSE regole (nessun caso speciale
// per Roma nel codice: le differenze stanno solo nei dati). Tutto avanza con una coda di eventi ordinata
// (tempo, poi id); merci, persone e soldati si spostano solo come viaggi che arrivano dopo giorni di cammino.
// Un libro dei conti per merce e per persone controlla che nulla nasca o sparisca dal nulla.
//
// Separato dal gioco del Palatino: legge solo i dati dell'economia (tassi, calorie, resa) e riusa Rng e fnv1a.
import { Rng } from "../core/rng";
import { fnv1a, hex } from "../core/hash";
import type { EconomiaDati } from "../core/economy";
import { Coda, type Evento } from "./coda";
import { aggancia, attraversa, giorniRete, passaggiUsati, type FiumeDati, type PassaggioDati } from "./rete";

// ---------------------------------------------------------------- dati
export type Terreno = "pianura" | "collina" | "montagna";
export type Merce = "cibo" | "sale" | "metallo" | "bestiame" | "legna" | "travi";
export const MERCI: Merce[] = ["cibo", "sale", "metallo", "bestiame", "legna", "travi"];

export interface DatiMondo {
  popoli: { id: string; nome: string; capitale: string; pastori?: boolean; commercio?: number; aggressivita?: number; coesione?: number; nota?: string }[];
  insediamenti: { nome: string; popolo: string; lat: number; lon: number; abitanti: number; terreno: Terreno; costa: boolean; isola?: boolean; produce: string[] }[];
  sitiLiberi: { nome: string; lat: number; lon: number; terreno: Terreno; costa: boolean; nota?: string }[];
  affinita: { a: string; b: string; valore: number }[];
  /** fiumi che si passano solo a guadi, traghetti e ponti; assente = nessun fiume */
  fiumi?: { nome: string; nota?: string; punti: [number, number][]; passaggi: { nome: string; lat: number; lon: number; tipo: "guado" | "traghetto"; nota?: string }[] }[];
  eventiStorici: { anno: number; tipo: "fondazione"; sito: string; popolo: string; da: string; coloniDaInsediamento: number; coloniDaFuori: number; nota?: string }[];
}
export type Regole = typeof import("../../data/strategia/regole_eta_regia.json");

// ---------------------------------------------------------------- stato (tutto serializzabile)
export interface Gruppi { u: number; d: number; a: number; b: number }
export type Scorte = Record<Merce, number>;
export interface Insediamento {
  id: number; nome: string; popolo: number; x: number; y: number; terreno: Terreno; costa: boolean;
  sale: boolean; metallo: boolean; arabileHa: number; pascoloHa: number; boscoHa: number;
  /** fortificazioni: stato 0..1 di ciascuna opera (0 = assente) */
  difese: Record<Difesa, number>;
  /** botteghe del carpentiere: stato 0..1 di ciascuna (si consumano e si riparano) */
  botteghe: number[];
  /** anno dell'ultimo attacco subito (minaccia recente) */
  ultimoAttacco: number;
  attivo: boolean; distrutto: boolean; fondatoAnno?: number; isola: boolean;
  /** vittorie consecutive di un assediante (anno dell'ultima): servono più anni per prendere una città */
  assedio?: { popolo: number; vittorie: number; anno: number };
  pop: Gruppi; scorte: Scorte; inArrivo: Scorte;
  /** cibo mangiato / bisogno nell'ultimo anno (media delle stagioni) */
  copertura: number; coperturaStagioni: number[]; saleOk: number;
}
export type Difesa = "palizzata" | "fossato" | "terrapieno";
export const DIFESE: Difesa[] = ["palizzata", "fossato", "terrapieno"];
/** Opera in costruzione: lavoro in giornate-uomo, legna riservata all'avvio (non più disponibile per altro). */
export interface Cantiere { id: number; tipo: Difesa | "strada" | "ponte" | "bottega"; popolo: number; ins: number; b?: number; passaggio?: number; giornate: number; fatte: number; legna: number; travi?: number; quota: number }
export interface Strada { a: number; b: number; km: number; anno: number; popolo: number }
export interface Popolo { id: number; chiave: string; nome: string; capitale: number; estinto: boolean; pastori: boolean; commercio: number; aggressivita: number; campagnaAnno: number; coesione: number;
  /** tecniche imparate con l'uso e dai vicini: progresso 0..1 (1 = la sanno fare) */
  tecniche: Record<string, number> }
export interface Guerra { a: number; b: number; inizio: number; perdite: [number, number]; uominiInizio: [number, number] }
export interface Contingente { ins: number; uomini: number }
export interface Esercito { id: number; popolo: number; contro: number; bersaglio: number; contingenti: Contingente[]; bottino: Scorte; forza: number; razzia?: boolean }
export interface Viaggio { id: number; tipo: "carovana" | "migranti" | "coloni"; da: number; a: number; merci: Scorte; persone: Gruppi; popolo: number; sito?: number }
export type DatiEvento =
  | { k: "stagione"; s: number }
  | { k: "arrivo"; viaggio: number }
  | { k: "battaglia"; esercito: number }
  | { k: "ritorno"; esercito: number }
  | { k: "storico"; i: number };
export interface Voce { t: number; anno: number; tipo: string; peso: number; testo: string }
export interface Conti { prodotto: Scorte; consumato: Scorte; perso: Scorte; esterno: Scorte; nati: number; morti: number; mortiFame: number; mortiGuerra: number; arrivatiDaFuori: number }
export interface AnnoStat { anno: number; pop: number[]; insediamenti: number[]; guerre: number; scambiValore: number; mortiFame: number; mortiGuerra: number }

export interface Stato {
  versione: 4; seme: number; rng: number; t: number;
  ins: Insediamento[]; popoli: Popolo[];
  /** relazioni: base (affinità) + memoria accumulata che si attenua ogni anno; matrice piatta n×n */
  base: number[]; memoria: number[];
  /** 0 pace, 1 guerra, 2 alleanza */
  rapporti: number[]; treguaFino: number[];
  guerre: Guerra[]; eserciti: Esercito[]; viaggi: Viaggio[];
  coda: { heap: Evento<DatiEvento>[]; prossimoId: number };
  prossimoOggetto: number;
  conti: Conti; cronaca: Voce[]; anni: AnnoStat[];
  scambiAnno: number[]; rottePrime: string[]; sitiUsati: number[]; storiciFatti: number[];
  cantieri: Cantiere[]; strade: Strada[];
  /** valore scambiato tra coppie di insediamenti ("a-b", a<b), attenuato ogni anno: dove serve una strada */
  traffico: Record<string, number>;
  /** per ogni passaggio sul fiume (stesso ordine di C.passaggi): stato del ponte 0..1 e valore passato di lì */
  passaggi: { ponte: number; traffico: number }[];
  /** cresce a ogni cambiamento della rete (strada aperta, ponte che entra o esce dall'uso): la rete si ricalcola */
  reteVersione: number;
}

/** Contesto fisso (dati e regole): non va nel salvataggio. */
export interface Contesto { dati: DatiMondo; R: Regole; E: EconomiaDati; bisognoKg: Gruppi; giornoInizio: number; annoInizio: number; fiumi: FiumeDati[]; passaggi: PassaggioDati[] }

const GIORNI_STAGIONE = [59, 151, 243, 334]; // 1 mar, 1 giu (mietitura), 1 set (mercati, migrazioni), 1 dic (consiglio)
export const NOMI_STAGIONE = ["primavera", "estate", "autunno", "inverno"];
const vuote = (): Scorte => ({ cibo: 0, sale: 0, metallo: 0, bestiame: 0, legna: 0, travi: 0 });
const zeroG = (): Gruppi => ({ u: 0, d: 0, a: 0, b: 0 });
export const totG = (g: Gruppi) => g.u + g.d + g.a + g.b;

export function contesto(dati: DatiMondo, R: Regole, E: EconomiaDati, annoInizio = -753): Contesto {
  const kg = (k: number) => (k * 365) / E.kcalKg.farro;
  const C: Contesto = { dati, R, E, giornoInizio: E.giornoInizio, annoInizio, bisognoKg: { u: kg(E.kcalGiorno.uomini), d: kg(E.kcalGiorno.donne), a: kg(E.kcalGiorno.anziani), b: kg(E.kcalGiorno.bambini) }, fiumi: [], passaggi: [] };
  for (const f of dati.fiumi ?? []) {
    const punti = f.punti.map(([lat, lon]) => xy(C, lat, lon));
    C.fiumi.push({ nome: f.nome, punti });
    // ogni passaggio è agganciato al corso del fiume
    for (const g of f.passaggi) C.passaggi.push({ nome: g.nome, tipo: g.tipo, fiume: f.nome, nota: g.nota, ...aggancia(xy(C, g.lat, g.lon), punti) });
  }
  return C;
}

// ---------------------------------------------------------------- utilità deterministiche
const rnd = (S: Stato) => { const r = new Rng(S.rng); const v = r.nextU32(); S.rng = r.state; return v / 4294967296; };
/** arrotondamento casuale: valore atteso esatto, risultato intero */
const arr = (S: Stato, x: number) => { if (x <= 0) return 0; const f = Math.floor(x); return f + (rnd(S) < x - f ? 1 : 0); };
const quota = (S: Stato, n: number, p: number) => Math.min(n, arr(S, n * Math.max(0, p)));
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const tra = (S: Stato, [a, b]: number[]) => a + (b - a) * rnd(S);

export const annoDi = (C: Contesto, t: number) => C.annoInizio + Math.floor((C.giornoInizio + t) / 365);
export const fmtAnno = (a: number) => (a < 0 ? `${-a} a.C.` : `${a} d.C.`);
const vocale = (n: string) => /^[AEIOU]/.test(n);
/** articoli e preposizioni davanti al nome del popolo: "i Latini", "gli Equi", "ai Veienti", "agli Ernici" */
const gli = (p: Popolo, maiusc = false) => (vocale(p.nome) ? (maiusc ? "Gli " : "gli ") : maiusc ? "I " : "i ") + p.nome;
const agli = (p: Popolo) => (vocale(p.nome) ? "agli " : "ai ") + p.nome;
const degli = (p: Popolo) => (vocale(p.nome) ? "degli " : "dei ") + p.nome;
const anniTxt = (n: number) => `${n} ${n === 1 ? "anno" : "anni"}`;
const idx = (S: Stato, a: number, b: number) => a * S.popoli.length + b;
export const relazione = (S: Stato, a: number, b: number) => clamp(S.base[idx(S, a, b)] + S.memoria[idx(S, a, b)], -100, 100);
const ricorda = (S: Stato, a: number, b: number, v: number) => { S.memoria[idx(S, a, b)] += v; S.memoria[idx(S, b, a)] += v; };
const rapporto = (S: Stato, a: number, b: number) => S.rapporti[idx(S, a, b)];
const setRapporto = (S: Stato, a: number, b: number, v: number) => { S.rapporti[idx(S, a, b)] = v; S.rapporti[idx(S, b, a)] = v; };

function nota(S: Stato, C: Contesto, tipo: string, peso: number, testo: string) {
  S.cronaca.push({ t: S.t, anno: annoDi(C, S.t), tipo, peso, testo });
}

export function distanzaKm(a: { x: number; y: number }, b: { x: number; y: number }) { const dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
/** giorni di viaggio di merci e persone (terra, o mare se entrambi sulla costa) */
type Luogo = Insediamento | { x: number; y: number; costa: boolean };
/** giorni di viaggio; con S, una strada battuta tra i due insediamenti rende il cammino più veloce e più diritto */
/** `entro`: interessa solo sapere se si arriva entro quei giorni; oltre restituisce Infinity (calcolo più rapido). */
export function giorni(C: Contesto, a: Luogo, b: Luogo, kmGiornoTerra = C.R.viaggio.terraKmGiorno, S?: Stato, entro?: number) {
  const V = C.R.viaggio, d = distanzaKm(a, b);
  if (S && "id" in a && "id" in b) {
    // sulla rete: più tappe, fiumi passati a guadi e ponti; se non c'è percorso, linea d'aria tre volte più lenta [semplificazione]
    const g = giorniRete(S, C, a.id, b.id, kmGiornoTerra, entro);
    return g < Infinity || entro !== undefined ? g : Math.max(1, Math.ceil((3 * d * V.fattoreTerra) / kmGiornoTerra));
  }
  const terra = Math.max(1, Math.ceil((d * V.fattoreTerra) / kmGiornoTerra));
  if (!(a.costa && b.costa)) return terra;
  return Math.min(terra, Math.ceil((d * V.fattoreMare) / V.mareKmGiorno) + V.giorniImbarco);
}

const chiave = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const indiceStrade = new WeakMap<Strada[], Set<string>>();
export function haStrada(S: Stato, a: number, b: number) {
  let ix = indiceStrade.get(S.strade);
  if (!ix || ix.size !== S.strade.length) { ix = new Set(S.strade.map((x) => chiave(x.a, x.b))); indiceStrade.set(S.strade, ix); }
  return ix.has(chiave(a, b));
}
const xy = (C: Contesto, lat: number, lon: number) => ({ x: (lon - 12.5) * C.R.kmPerGrado.lon, y: (lat - 42) * C.R.kmPerGrado.lat });

function territorio(C: Contesto, ins: Insediamento, vicini: Insediamento[]) {
  let dmin = Infinity;
  for (const o of vicini) if (o !== ins && o.attivo) dmin = Math.min(dmin, distanzaKm(ins, o));
  const r = clamp(dmin / 2, C.R.territorio.raggioMinKm, C.R.territorio.raggioMaxKm);
  const ha = Math.PI * r * r * 100, T = C.R.terreni[ins.terreno];
  ins.arabileHa = Math.round(ha * T.quotaArabile);
  ins.pascoloHa = Math.round(ha * T.quotaPascolo);
  ins.boscoHa = Math.round(ha * C.R.legna.quotaBosco[ins.terreno]);
}

// ---------------------------------------------------------------- creazione
export function crea(C: Contesto, seme: number): Stato {
  const { dati, R } = C;
  const popoli: Popolo[] = dati.popoli.map((p, i) => ({ id: i, chiave: p.id, nome: p.nome, capitale: -1, estinto: false, pastori: !!p.pastori, commercio: p.commercio ?? 1, aggressivita: p.aggressivita ?? 1, coesione: p.coesione ?? 1, campagnaAnno: -9999, tecniche: {} }));
  const pid = (k: string) => { const i = popoli.findIndex((p) => p.chiave === k); if (i < 0) throw new Error(`popolo ${k}`); return i; };
  const n = popoli.length;
  const S: Stato = {
    versione: 4, seme, rng: (seme * 2654435761) >>> 0, t: 0, ins: [], popoli,
    base: new Array(n * n).fill(0), memoria: new Array(n * n).fill(0), rapporti: new Array(n * n).fill(0), treguaFino: new Array(n * n).fill(0),
    guerre: [], eserciti: [], viaggi: [], coda: { heap: [], prossimoId: 1 }, prossimoOggetto: 1,
    conti: { prodotto: vuote(), consumato: vuote(), perso: vuote(), esterno: vuote(), nati: 0, morti: 0, mortiFame: 0, mortiGuerra: 0, arrivatiDaFuori: 0 },
    cronaca: [], anni: [], scambiAnno: new Array(n * n).fill(0), rottePrime: [], sitiUsati: [], storiciFatti: [],
    cantieri: [], strade: [], traffico: {}, passaggi: C.passaggi.map(() => ({ ponte: 0, traffico: 0 })), reteVersione: 0,
  };
  for (const a of dati.affinita) { const i = pid(a.a), j = pid(a.b); S.base[idx(S, i, j)] = a.valore; S.base[idx(S, j, i)] = a.valore; }
  const nuovoIns = (nome: string, popolo: number, lat: number, lon: number, terreno: Terreno, costa: boolean, produce: string[], isola = false): Insediamento => ({
    id: S.ins.length, nome, popolo, isola, ...xy(C, lat, lon), terreno, costa, sale: produce.includes("sale"), metallo: produce.includes("metallo"),
    arabileHa: 0, pascoloHa: 0, boscoHa: 0, difese: { palizzata: 0, fossato: 0, terrapieno: 0 }, botteghe: [], ultimoAttacco: -99999, attivo: true, distrutto: false, pop: zeroG(), scorte: vuote(), inArrivo: vuote(), copertura: 1, coperturaStagioni: [1, 1, 1, 1], saleOk: 1,
  });
  const rng = new Rng(seme ^ 0x9e3779b9);
  for (const d of dati.insediamenti) {
    const ins = nuovoIns(d.nome, pid(d.popolo), d.lat, d.lon, d.terreno, d.costa, d.produce, !!d.isola);
    // composizione iniziale [Ipotesi]: 26% uomini, 26% donne, 8% anziani, 40% bambini
    const N = d.abitanti;
    ins.pop = { u: Math.round(N * 0.26), d: Math.round(N * 0.26), a: Math.round(N * 0.08), b: 0 };
    ins.pop.b = N - ins.pop.u - ins.pop.d - ins.pop.a;
    S.ins.push(ins);
  }
  for (const s of dati.sitiLiberi) { const ins = nuovoIns(s.nome, -1, s.lat, s.lon, s.terreno, s.costa, []); ins.attivo = false; S.ins.push(ins); }
  for (const ins of S.ins) if (ins.attivo) territorio(C, ins, S.ins);
  for (const ins of S.ins) {
    if (!ins.attivo) continue;
    const N = totG(ins.pop), p = popoli[ins.popolo];
    ins.scorte.cibo = Math.round(bisognoAnno(C, ins.pop) * R.scorte.ciboInizialeAnni);
    const capi = Math.round(N * (p.pastori ? R.bestiame.capiPerAbitantePastori : R.bestiame.capiPerAbitante));
    ins.scorte.bestiame = Math.min(capi, Math.round(ins.pascoloHa * R.bestiame.capiPerHaPascolo));
    ins.scorte.sale = Math.round(bisognoSale(C, ins) * R.sale.scortaInizialeAnni);
    ins.scorte.legna = Math.round(produzioneLegna(C, ins) * R.legna.scortaInizialeAnni);
    ins.scorte.metallo = Math.round(N * (ins.metallo ? R.metallo.kgPerAbitanteInizialeMinerari : R.metallo.kgPerAbitanteIniziale) * (0.8 + 0.4 * rng.int(1000) / 1000));
  }
  for (const p of popoli) p.capitale = S.ins.findIndex((i) => i.nome === dati.popoli[p.id].capitale);
  // stagioni: primo evento di ogni stagione dopo il giorno d'inizio
  const coda = new Coda<DatiEvento>();
  GIORNI_STAGIONE.forEach((g, s) => { let t = g - C.giornoInizio; if (t < 0) t += 365; coda.metti(t, { k: "stagione", s }); });
  dati.eventiStorici.forEach((e, i) => { const t = Math.max(0, (e.anno - C.annoInizio) * 365 - C.giornoInizio + 120); coda.metti(t, { k: "storico", i }); });
  salvaCoda(S, coda);
  nota(S, C, "inizio", 3, `Inizio: ${popoli.length} popoli, ${S.ins.filter((i) => i.attivo).length} insediamenti, ${popolazioneTotale(S)} abitanti.`);
  return S;
}

const salvaCoda = (S: Stato, c: Coda<DatiEvento>) => { S.coda = { heap: c.heap, prossimoId: c.prossimoId }; };
const apriCoda = (S: Stato) => { const c = new Coda<DatiEvento>(); c.heap = S.coda.heap; c.prossimoId = S.coda.prossimoId; return c; };

function bisognoAnno(C: Contesto, g: Gruppi) { const k = C.bisognoKg; return g.u * k.u + g.d * k.d + g.a * k.a + g.b * k.b; }
function bisognoSale(C: Contesto, ins: Insediamento) { return totG(ins.pop) * C.R.sale.kgPersonaAnno + ins.scorte.bestiame * C.R.sale.kgCapoAnno; }
function resaNettaHa(C: Contesto, ins: Insediamento) {
  const f = C.E.lavoro.colture.farro, att = clamp(ins.scorte.metallo / Math.max(1, totG(ins.pop) * C.R.metallo.kgPersonaAttrezzi), 0, 1);
  return (f.resaKgHa - f.sementeKgHa) * (1 - C.R.agricoltura.malusSenzaMetallo * (1 - att));
}
/** abitanti che la terra e i pascoli dell'insediamento sfamano in un anno normale */
export function capacita(C: Contesto, ins: Insediamento) {
  const A = C.R.agricoltura, B = C.R.bestiame;
  const cibo = ins.arabileHa * (1 - A.maggese) * resaNettaHa(C, ins) + ins.pascoloHa * B.capiPerHaPascolo * B.ciboKgPerCapoAnno;
  return cibo / (bisognoAnno(C, ins.pop) / Math.max(1, totG(ins.pop)) || 240);
}
export function popolazioneTotale(S: Stato) {
  let n = 0;
  for (const i of S.ins) n += totG(i.pop);
  for (const e of S.eserciti) for (const c of e.contingenti) n += c.uomini;
  for (const v of S.viaggi) n += totG(v.persone);
  return n;
}
export function merciTotali(S: Stato): Scorte {
  const t = vuote();
  for (const i of S.ins) for (const m of MERCI) t[m] += i.scorte[m];
  for (const v of S.viaggi) for (const m of MERCI) t[m] += v.merci[m];
  for (const e of S.eserciti) for (const m of MERCI) t[m] += e.bottino[m];
  for (const c of S.cantieri) { t.legna += c.legna; t.travi += c.travi ?? 0; }
  return t;
}
const popDi = (S: Stato, p: number) => S.ins.filter((i) => i.attivo && i.popolo === p);

// ---------------------------------------------------------------- avanzamento
/** Avanza fino al giorno tFine (compreso), risolvendo gli eventi in ordine. */
export function avanza(S: Stato, C: Contesto, tFine: number, controllo?: (S: Stato) => void) {
  const coda = apriCoda(S);
  codaAttiva = coda;
  try {
  for (;;) {
    const e = coda.prendiEntro(tFine);
    if (!e) break;
    S.t = e.t;
    risolvi(S, C, coda, e.dati);
    if (controllo && e.dati.k === "stagione") { salvaCoda(S, coda); controllo(S); }
  }
  } finally { codaAttiva = null; }
  S.t = tFine;
  salvaCoda(S, coda);
}

function risolvi(S: Stato, C: Contesto, coda: Coda<DatiEvento>, d: DatiEvento) {
  switch (d.k) {
    case "stagione": stagione(S, C, coda, d.s); coda.metti(S.t + 365, d); break;
    case "arrivo": arrivo(S, C, d.viaggio); break;
    case "battaglia": battaglia(S, C, coda, d.esercito); break;
    case "ritorno": ritorno(S, C, d.esercito); break;
    case "storico": storico(S, C, coda, d.i); break;
  }
}

function stagione(S: Stato, C: Contesto, coda: Coda<DatiEvento>, s: number) {
  if (s === 0) { for (const i of S.ins) if (i.attivo) bestiamePrimavera(S, C, i); campagne(S, C, coda); }
  if (s === 1) for (const i of S.ins) if (i.attivo) raccolto(S, C, i);
  for (const i of S.ins) if (i.attivo) { consumo(S, C, i, s); demografia(S, C, i); deperimento(S, C, i); }
  if (s === 2) { commercio(S, C, coda); migrazioni(S, C, coda); }
  if (s === 2 || s === 3) avanzaCantieri(S, C); // lavori fuori dalla stagione dei campi
  if (s === 3) { consiglio(S, C); diffondiTecniche(S, C); usuraDifese(S, C); pianificaOpere(S, C); statisticheAnno(S, C); }
}

// ---- produzione e consumo
function bestiamePrimavera(S: Stato, C: Contesto, i: Insediamento) {
  const B = C.R.bestiame, cap = Math.round(i.pascoloHa * B.capiPerHaPascolo);
  const nati = arr(S, i.scorte.bestiame * B.crescitaAnnua * (i.saleOk < 1 ? 1 - C.R.sale.malusCrescitaBestiame * (1 - i.saleOk) : 1));
  i.scorte.bestiame += nati; S.conti.prodotto.bestiame += nati;
  if (i.scorte.bestiame > cap) macella(S, C, i, i.scorte.bestiame - cap);
}
function macella(S: Stato, C: Contesto, i: Insediamento, capi: number) {
  capi = Math.min(capi, i.scorte.bestiame);
  i.scorte.bestiame -= capi; S.conti.consumato.bestiame += capi;
  const kg = capi * C.R.bestiame.ciboKgMacello;
  i.scorte.cibo += kg; S.conti.prodotto.cibo += kg;
}
function addetti(C: Contesto, i: Insediamento) {
  const adulti = i.pop.u + i.pop.d, R = C.R;
  return {
    sale: i.sale ? adulti * R.sale.addettiQuotaSaline : i.costa ? adulti * R.sale.addettiQuotaCosta : 0,
    metallo: i.metallo ? adulti * R.metallo.addettiQuota : 0,
  };
}
function raccolto(S: Stato, C: Contesto, i: Insediamento) {
  const A = C.R.agricoltura, ad = addetti(C, i);
  const lavoratori = Math.max(0, i.pop.u + i.pop.d * A.quotaDonne + i.pop.a * A.quotaAnziani - ad.sale - ad.metallo);
  const ha = Math.min(i.arabileHa * (1 - A.maggese), lavoratori * A.haPerLavoratore);
  const grano = arr(S, ha * resaNettaHa(C, i));
  const latte = arr(S, i.scorte.bestiame * C.R.bestiame.ciboKgPerCapoAnno);
  const sale = arr(S, i.sale ? Math.min(ad.sale * C.R.sale.kgAddettoSaline, 60000) : ad.sale * C.R.sale.kgAddettoCosta);
  const met = arr(S, ad.metallo * C.R.metallo.kgAddettoAnno);
  const legna = arr(S, produzioneLegna(C, i));
  i.scorte.legna += legna; S.conti.prodotto.legna += legna;
  i.scorte.cibo += grano + latte; S.conti.prodotto.cibo += grano + latte;
  i.scorte.sale += sale; S.conti.prodotto.sale += sale;
  i.scorte.metallo += met; S.conti.prodotto.metallo += met;
  squadraTravi(S, C, i);
}
/** chi sa la carpenteria squadra travi dai tronchi: la legna lavorata diventa travi e scarti (persi), e i carpentieri fanno esperienza */
function squadraTravi(S: Stato, C: Contesto, i: Insediamento) {
  if (!sa(S, i.popolo, "carpenteria")) return;
  const T = C.R.travi, posti = i.botteghe.reduce((a, b) => a + b, 0) * T.bottega.carpentieri;
  const addetti = Math.min(i.pop.u * T.quotaCarpentieri, posti); // senza bottega non si squadrano travi
  const kg = Math.floor(Math.min(addetti * T.kgAddettoAnno, i.boscoHa * T.kgHaAnno, i.scorte.legna / T.legnaPerKg));
  if (kg <= 0) return;
  const legna = kg * T.legnaPerKg;
  i.scorte.legna -= legna; S.conti.consumato.legna += legna;
  i.scorte.travi += kg; S.conti.prodotto.travi += kg;
  impara(S, C, i.popolo, "travi", Math.round(addetti * T.giornateAddettoAnno * kg / (addetti * T.kgAddettoAnno)));
}
function produzioneLegna(C: Contesto, i: Insediamento) {
  const L = C.R.legna;
  return Math.min((i.pop.u + i.pop.d) * L.quotaAddetti * L.kgAddettoAnno, i.boscoHa * L.kgHaAnno);
}
function consumo(S: Stato, C: Contesto, i: Insediamento, s: number) {
  const bis = Math.round(bisognoAnno(C, i.pop) / 4);
  if (i.scorte.cibo < bis) {
    // si macellano animali oltre la riserva per la riproduzione
    const minimo = Math.round(i.pascoloHa * C.R.bestiame.capiPerHaPascolo * C.R.bestiame.minimoRiproduzione);
    const servono = Math.ceil((bis - i.scorte.cibo) / C.R.bestiame.ciboKgMacello);
    const capi = Math.min(servono, Math.max(0, i.scorte.bestiame - minimo));
    if (capi > 0) macella(S, C, i, capi);
  }
  const mangiato = Math.min(bis, i.scorte.cibo);
  i.scorte.cibo -= mangiato; S.conti.consumato.cibo += mangiato;
  i.coperturaStagioni[s] = bis > 0 ? mangiato / bis : 1;
  i.copertura = (i.coperturaStagioni[0] + i.coperturaStagioni[1] + i.coperturaStagioni[2] + i.coperturaStagioni[3]) / 4;
  const bs = Math.round(bisognoSale(C, i) / 4), sale = Math.min(bs, i.scorte.sale);
  i.scorte.sale -= sale; S.conti.consumato.sale += sale;
  i.saleOk = bs > 0 ? sale / bs : 1;
}
function demografia(S: Stato, C: Contesto, i: Insediamento) {
  const T = C.E.tassiAnnui, F = C.E.fame, c = i.coperturaStagioni.reduce((a, b) => Math.min(a, b), 1), q = 0.25;
  const fame = 1 - clamp(Math.min(c, 1), 0, 1), cs = 1 - i.saleOk;
  const nascite = quota(S, i.pop.d, T.nascitePerDonna * q * (1 - fame * (1 - F.nasciteConFame)));
  const extraFr = fame * F.morteExtraFragili * 0.5 + cs * C.R.sale.morteExtraAnno * q;
  const extraAd = fame * F.morteExtraAdulti * 0.5 + cs * C.R.sale.morteExtraAnno * q;
  const morti = {
    b: quota(S, i.pop.b, T.morteBambini * q + extraFr), a: quota(S, i.pop.a, T.morteAnziani * q + extraFr),
    u: quota(S, i.pop.u, T.morteAdulti * q + extraAd), d: quota(S, i.pop.d, T.morteAdulti * q + extraAd),
  };
  const mortiFame = quota(S, morti.b + morti.a + morti.u + morti.d, fame > 0 ? clamp((extraFr) / (extraFr + T.morteAdulti * q + 1e-9), 0, 1) : 0);
  i.pop.b -= morti.b; i.pop.a -= morti.a; i.pop.u -= morti.u; i.pop.d -= morti.d;
  const tot = morti.b + morti.a + morti.u + morti.d;
  S.conti.morti += tot; S.conti.mortiFame += mortiFame; S.conti.nati += nascite;
  const crescono = quota(S, i.pop.b, T.bambiniDiventanoAdulti * q), maschi = quota(S, crescono, 0.5);
  const invU = quota(S, i.pop.u, T.adultiDiventanoAnziani * q), invD = quota(S, i.pop.d, T.adultiDiventanoAnziani * q);
  i.pop.b += nascite - crescono; i.pop.u += maschi - invU; i.pop.d += crescono - maschi - invD; i.pop.a += invU + invD;
  if (totG(i.pop) === 0 && i.attivo) { abbandona(S, C, i, "spopolato"); }
}
function deperimento(S: Stato, C: Contesto, i: Insediamento) {
  const p = quota(S, i.scorte.cibo, C.E.magazzini.perditaAnnua.granaio.farro / 4);
  const m = quota(S, i.scorte.metallo, C.R.metallo.usuraAnnua / 4);
  i.scorte.cibo -= p; S.conti.perso.cibo += p;
  i.scorte.metallo -= m; S.conti.perso.metallo += m;
}

function abbandona(S: Stato, C: Contesto, i: Insediamento, perche: string) {
  // le scorte rimaste vanno alla capitale (viaggio istantaneo non ammesso: diventano un carico in viaggio)
  const p = S.popoli[i.popolo];
  annullaCantieri(S, i.id);
  i.attivo = false;
  if (perche === "spopolato") nota(S, C, "abbandono", 2, `${i.nome} (${p.nome}) resta senza abitanti ed è abbandonata.`);
  const dest = S.ins[p.capitale];
  if (dest && dest.attivo && dest !== i && MERCI.some((m) => i.scorte[m] > 0)) {
    const v: Viaggio = { id: S.prossimoOggetto++, tipo: "carovana", da: i.id, a: dest.id, merci: { ...i.scorte }, persone: zeroG(), popolo: i.popolo };
    i.scorte = vuote(); S.viaggi.push(v);
    apriEMetti(S, S.t + giorni(C, i, dest, undefined, S), { k: "arrivo", viaggio: v.id });
  } else { for (const m of MERCI) S.conti.perso[m] += i.scorte[m]; i.scorte = vuote(); }
  aggiornaPopolo(S, C, i.popolo);
}
/** Mette un evento nella coda salvata nello stato (per chi non ha la coda aperta in mano). */
let codaAttiva: Coda<DatiEvento> | null = null;
function apriEMetti(S: Stato, t: number, d: DatiEvento) {
  if (codaAttiva) { codaAttiva.metti(t, d); return; }
  const c = apriCoda(S); c.metti(t, d); salvaCoda(S, c);
}
function aggiornaPopolo(S: Stato, C: Contesto, p: number) {
  const P = S.popoli[p], miei = popDi(S, p);
  if (!miei.length) {
    if (!P.estinto) {
      P.estinto = true;
      nota(S, C, "estinzione", 3, `${gli(P, true)} non hanno più insediamenti propri: scompaiono come popolo indipendente.`);
      for (const g of S.guerre.filter((g) => g.a === p || g.b === p)) finisciGuerra(S, C, g, "scomparsa");
    }
    return;
  }
  if (!S.ins[P.capitale]?.attivo || S.ins[P.capitale].popolo !== p) {
    const nuova = miei.reduce((a, b) => (totG(b.pop) > totG(a.pop) ? b : a));
    nota(S, C, "capitale", 1, `${gli(P, true)} spostano il loro centro a ${nuova.nome}.`);
    P.capitale = nuova.id;
  }
}

// ---- commercio
function obiettivo(C: Contesto, i: Insediamento, m: Merce) {
  const K = C.R.commercio;
  if (m === "cibo") return bisognoAnno(C, i.pop) * K.obiettivoAnni.cibo;
  if (m === "sale") return bisognoSale(C, i) * K.obiettivoAnni.sale;
  if (m === "metallo") return totG(i.pop) * K.metalloObiettivoPerAbitante;
  if (m === "travi") return 0;
  return Math.round(i.pascoloHa * C.R.bestiame.capiPerHaPascolo);
}
function surplus(C: Contesto, i: Insediamento, m: Merce) { return Math.floor(i.scorte[m] - obiettivo(C, i, m) * C.R.commercio.sogliaSurplus); }
function inGuerra(S: Stato, a: number, b: number) { return a !== b && rapporto(S, a, b) === 1; }

function commercio(S: Stato, C: Contesto, coda: Coda<DatiEvento>) {
  const K = C.R.commercio, attivi = S.ins.filter((i) => i.attivo);
  for (const comp of attivi) {
    for (const m of ["sale", "metallo", "cibo"] as Merce[]) {
      const manca = Math.floor(obiettivo(C, comp, m) - comp.scorte[m] - comp.inArrivo[m]);
      if (manca <= 0 || manca * K.valore[m] < K.minimoValore) continue;
      // venditori raggiungibili, in pace, con relazioni accettabili: il più vicino (a parità, id minore)
      let best: Insediamento | null = null, bg = Infinity;
      for (const v of attivi) {
        if (v === comp || surplus(C, v, m) <= 0) continue;
        const pa = comp.popolo, pb = v.popolo;
        if (inGuerra(S, pa, pb) || (pa !== pb && relazione(S, pa, pb) < K.relazioneMinima)) continue;
        const lim = K.maxGiorni * Math.max(S.popoli[pa].commercio, S.popoli[pb].commercio), g = giorni(C, comp, v, undefined, S, lim);
        if (g <= lim && g < bg) { bg = g; best = v; }
      }
      if (!best) continue;
      let qta = Math.min(manca, Math.floor(surplus(C, best, m) * K.quotaMaxSurplus));
      // pagamento in natura con ciò che il compratore ha in più (baratto; il bronzo a peso è una merce come le altre)
      const paga = vuote(); let valore = qta * K.valore[m], pagato = 0;
      for (const p of ["bestiame", "cibo", "sale", "metallo"] as Merce[]) {
        if (p === m || pagato >= valore) continue;
        const s = surplus(C, comp, p); if (s <= 0) continue;
        const n = Math.min(s, Math.ceil((valore - pagato) / K.valore[p]));
        paga[p] = n; pagato += n * K.valore[p];
      }
      if (pagato < valore) { qta = Math.floor(pagato / K.valore[m]); valore = qta * K.valore[m]; }
      if (qta <= 0 || valore < K.minimoValore) continue;
      // si parte: le merci escono subito dalle scorte (riservate) e arrivano dopo i giorni di viaggio
      const andata: Viaggio = { id: S.prossimoOggetto++, tipo: "carovana", da: best.id, a: comp.id, merci: { ...vuote(), [m]: qta }, persone: zeroG(), popolo: best.popolo };
      const ritorno: Viaggio = { id: S.prossimoOggetto++, tipo: "carovana", da: comp.id, a: best.id, merci: paga, persone: zeroG(), popolo: comp.popolo };
      best.scorte[m] -= qta; comp.inArrivo[m] += qta;
      for (const p of MERCI) { comp.scorte[p] -= paga[p]; best.inArrivo[p] += paga[p]; }
      S.viaggi.push(andata, ritorno);
      coda.metti(S.t + bg, { k: "arrivo", viaggio: andata.id });
      coda.metti(S.t + bg, { k: "arrivo", viaggio: ritorno.id });
      const pa = comp.popolo, pb = best.popolo;
      S.scambiAnno[idx(S, Math.min(pa, pb), Math.max(pa, pb))] += valore;
      const kt = chiave(comp.id, best.id); S.traffico[kt] = (S.traffico[kt] ?? 0) + valore;
      for (const k of passaggiUsati(S, C, best.id, comp.id, C.R.viaggio.terraKmGiorno)) S.passaggi[k].traffico += valore;
      if (pa !== pb) {
        ricorda(S, pa, pb, C.R.diplomazia.pesi.commercio);
        const chiave = `${Math.min(pa, pb)}-${Math.max(pa, pb)}`;
        if (!S.rottePrime.includes(chiave)) {
          S.rottePrime.push(chiave);
          nota(S, C, "commercio", 2, `Prima carovana tra ${S.popoli[pb].nome} e ${S.popoli[pa].nome}: ${qta} ${unita(m)} di ${m} da ${best.nome} a ${comp.nome} (${bg} giorni), pagati con ${descr(paga)}.`);
        }
      }
    }
  }
}
const unita = (m: Merce) => (m === "bestiame" ? "capi" : "kg");
export const descr = (s: Scorte) => MERCI.filter((m) => s[m] > 0).map((m) => `${s[m]} ${unita(m)} di ${m}`).join(", ") || "niente";

function arrivo(S: Stato, C: Contesto, id: number) {
  const k = S.viaggi.findIndex((v) => v.id === id);
  if (k < 0) throw new Error(`viaggio ${id} già risolto`);
  const v = S.viaggi[k]; S.viaggi.splice(k, 1);
  let dest = S.ins[v.a];
  for (const m of MERCI) dest.inArrivo[m] = Math.max(0, dest.inArrivo[m] - v.merci[m]);
  if (v.tipo === "coloni" && v.sito !== undefined) {
    const sito = S.ins[v.sito];
    if (!sito.attivo) {
      sito.attivo = true; sito.distrutto = false; sito.popolo = v.popolo; sito.fondatoAnno = annoDi(C, S.t);
      territorio(C, sito, S.ins);
      nota(S, C, "fondazione", 3, `${totG(v.persone)} coloni ${S.popoli[v.popolo].nome} fondano ${sito.nome}.`);
    }
    dest = sito;
  }
  if (!dest.attivo) {
    // destinazione scomparsa nel frattempo: si va alla capitale del proprio popolo (nuovo viaggio, niente teletrasporto)
    const cap = S.ins[S.popoli[v.popolo].capitale];
    if (cap && cap.attivo && cap !== dest) {
      const nv: Viaggio = { ...v, id: S.prossimoOggetto++, da: dest.id, a: cap.id, tipo: v.tipo === "coloni" ? "migranti" : v.tipo };
      S.viaggi.push(nv); apriEMetti(S, S.t + giorni(C, dest, cap, undefined, S), { k: "arrivo", viaggio: nv.id });
    } else { for (const m of MERCI) S.conti.perso[m] += v.merci[m]; S.conti.morti += totG(v.persone); }
    return;
  }
  // carovana di un popolo nemico all'arrivo: le merci sono sequestrate (passano di mano, non spariscono)
  if (v.tipo === "carovana" && inGuerra(S, v.popolo, dest.popolo)) {
    nota(S, C, "sequestro", 1, `${dest.nome} sequestra una carovana ${S.popoli[v.popolo].nome} (${descr(v.merci)}).`);
    ricorda(S, v.popolo, dest.popolo, C.R.diplomazia.pesi.razzia / 2);
  }
  for (const m of MERCI) dest.scorte[m] += v.merci[m];
  for (const g of ["u", "d", "a", "b"] as (keyof Gruppi)[]) dest.pop[g] += v.persone[g];
  if (v.tipo === "migranti" && dest.popolo !== v.popolo && totG(v.persone) > 0) {
    ricorda(S, v.popolo, dest.popolo, C.R.diplomazia.pesi.accoglienza);
    nota(S, C, "migrazione", 2, `${totG(v.persone)} ${S.popoli[v.popolo].nome} si stabiliscono a ${dest.nome} (${S.popoli[dest.popolo].nome}).`);
  }
}

// ---- migrazioni e colonie
function migrazioni(S: Stato, C: Contesto, coda: Coda<DatiEvento>) {
  const M = C.R.migrazioni;
  for (const i of S.ins.filter((x) => x.attivo)) {
    const N = totG(i.pop), cap = capacita(C, i);
    if (i.copertura >= M.sogliaCopertura || N <= cap || N < 50) continue;
    const quanti = Math.max(1, Math.floor(N * M.quotaEmigranti));
    const vicini = S.ins.filter((x) => x.attivo && x !== i && giorni(C, i, x, undefined, S, M.maxGiorni) <= M.maxGiorni);
    // 1) insediamento dello stesso popolo con terra libera
    let dest: Insediamento | undefined, sito: Insediamento | undefined;
    let migliore = 0;
    for (const x of vicini) if (x.popolo === i.popolo) { const l = capacita(C, x) - totG(x.pop) - x.inArrivo.cibo / 240; if (l > quanti && l > migliore) { migliore = l; dest = x; } }
    // 2) sito libero (colonia)
    if (!dest && quanti >= M.minimoColonia) {
      let bd = Infinity;
      for (const s of S.ins) {
        if (s.attivo || s.distrutto || S.sitiUsati.includes(s.id)) continue;
        const g = giorni(C, i, s, undefined, S, M.maxGiorni); if (g > M.maxGiorni) continue;
        if (S.ins.some((o) => o.attivo && distanzaKm(o, s) < M.distanzaMinSitoKm)) continue;
        if (g < bd) { bd = g; sito = s; }
      }
    }
    // 3) popolo amico che accoglie
    if (!dest && !sito) {
      migliore = 0;
      for (const x of vicini) if (x.popolo !== i.popolo && !inGuerra(S, i.popolo, x.popolo) && relazione(S, i.popolo, x.popolo) >= M.relazioneAccoglienza) {
        const l = capacita(C, x) - totG(x.pop); if (l > quanti && l > migliore) { migliore = l; dest = x; }
      }
    }
    const arrivoIn = sito ?? dest; if (!arrivoIn) continue;
    // partono famiglie intere in proporzione, con un po' di cibo e di bestiame
    const f = quanti / N, persone: Gruppi = { u: quota(S, i.pop.u, f), d: quota(S, i.pop.d, f), a: quota(S, i.pop.a, f), b: quota(S, i.pop.b, f) };
    for (const g of ["u", "d", "a", "b"] as (keyof Gruppi)[]) i.pop[g] -= persone[g];
    const merci = vuote();
    merci.cibo = Math.min(i.scorte.cibo, Math.round(bisognoAnno(C, persone) * M.ciboAnniPortato));
    merci.bestiame = quota(S, i.scorte.bestiame, f);
    for (const m of MERCI) i.scorte[m] -= merci[m];
    const v: Viaggio = { id: S.prossimoOggetto++, tipo: sito ? "coloni" : "migranti", da: i.id, a: arrivoIn.id, merci, persone, popolo: i.popolo, sito: sito?.id };
    if (sito) S.sitiUsati.push(sito.id);
    S.viaggi.push(v);
    coda.metti(S.t + giorni(C, i, arrivoIn, undefined, S), { k: "arrivo", viaggio: v.id });
    if (!sito && dest && dest.popolo === i.popolo && totG(persone) >= 50)
      nota(S, C, "migrazione", 1, `${totG(persone)} abitanti lasciano ${i.nome} (terra insufficiente) per ${dest.nome}.`);
  }
}

// ---- eventi storici (dati, non codice)
function storico(S: Stato, C: Contesto, coda: Coda<DatiEvento>, k: number) {
  if (S.storiciFatti.includes(k)) throw new Error(`evento storico ${k} risolto due volte`);
  S.storiciFatti.push(k);
  const e = C.dati.eventiStorici[k];
  const sito = S.ins.find((i) => i.nome === e.sito)!, da = S.ins.find((i) => i.nome === e.da)!;
  const p = S.popoli.findIndex((x) => x.chiave === e.popolo);
  if (sito.attivo || !da.attivo) return;
  const N = totG(da.pop), f = Math.min(0.5, e.coloniDaInsediamento / Math.max(1, N));
  const persone: Gruppi = { u: quota(S, da.pop.u, f), d: quota(S, da.pop.d, f), a: 0, b: quota(S, da.pop.b, f) };
  for (const g of ["u", "d", "b"] as (keyof Gruppi)[]) da.pop[g] -= persone[g];
  // coloni dall'Eubea: arrivano da fuori mappa e sono registrati come tali nel libro dei conti
  const fuori = e.coloniDaFuori, fu = Math.round(fuori * 0.45), fd = Math.round(fuori * 0.35);
  persone.u += fu; persone.d += fd; persone.b += fuori - fu - fd;
  S.conti.arrivatiDaFuori += fuori;
  const merci = vuote(); merci.cibo = Math.min(da.scorte.cibo, Math.round(bisognoAnno(C, persone) * 0.5)); da.scorte.cibo -= merci.cibo;
  const v: Viaggio = { id: S.prossimoOggetto++, tipo: "coloni", da: da.id, a: sito.id, merci, persone, popolo: p, sito: sito.id };
  S.viaggi.push(v); S.sitiUsati.push(sito.id);
  coda.metti(S.t + giorni(C, da, sito, undefined, S), { k: "arrivo", viaggio: v.id });
  nota(S, C, "storico", 3, `Partono da ${da.nome} i coloni per ${sito.nome}: ${totG(persone)} persone, di cui ${fuori} venute dall'Eubea. [Probabile per l'evento, Ipotesi per i numeri]`);
}

// ---- forza militare
function equip(C: Contesto, i: Insediamento) { return clamp(i.scorte.metallo / Math.max(1, i.pop.u * C.R.metallo.kgSoldato), 0, 1); }
function forzaUomini(C: Contesto, i: Insediamento, uomini: number) { return uomini * (0.5 + 0.5 * equip(C, i)) * (0.7 + 0.3 * clamp(i.copertura, 0, 1)); }
export function forzaPopolo(S: Stato, C: Contesto, p: number) {
  let f = 0; for (const i of popDi(S, p)) f += forzaUomini(C, i, i.pop.u * C.R.guerra.mobilitazioneDifesa); return f;
}
function vicini(S: Stato, C: Contesto, a: number, b: number) {
  const A = popDi(S, a), B = popDi(S, b), km = C.R.guerra.vicinanzaKm;
  for (const x of A) for (const y of B) if (distanzaKm(x, y) <= km) return true;
  return false;
}
const alleati = (S: Stato, p: number) => S.popoli.filter((q) => q.id !== p && !q.estinto && rapporto(S, p, q.id) === 2).map((q) => q.id);

// ---- consiglio d'inverno: ogni popolo decide con le stesse regole
function consiglio(S: Stato, C: Contesto) {
  const D = C.R.diplomazia, G = C.R.guerra, I = C.R.ia;
  for (let k = 0; k < S.memoria.length; k++) S.memoria[k] *= D.decadimentoAnnuo;
  const vivi = S.popoli.filter((p) => !p.estinto);
  // pace
  for (const g of [...S.guerre]) {
    const anni = (S.t - g.inizio) / 365;
    const st = Math.max(g.perdite[0] / Math.max(1, g.uominiInizio[0]), g.perdite[1] / Math.max(1, g.uominiInizio[1]));
    if (anni >= 1 && (st > G.stanchezzaPace || anni >= G.maxAnniGuerra) && rnd(S) < G.probPace) finisciGuerra(S, C, g, "tregua");
  }
  // alleanze rotte
  for (const a of vivi) for (const b of vivi) if (a.id < b.id && rapporto(S, a.id, b.id) === 2 && relazione(S, a.id, b.id) < D.rotturaAlleanza) {
    setRapporto(S, a.id, b.id, 0); nota(S, C, "alleanza", 2, `Finisce l'alleanza tra ${a.nome} e ${b.nome}.`);
  }
  const forza = S.popoli.map((p) => (p.estinto ? 0 : forzaPopolo(S, C, p.id)));
  for (const a of vivi) {
    const miei = popDi(S, a.id), N = miei.reduce((s, i) => s + totG(i.pop), 0);
    const cap = miei.reduce((s, i) => s + capacita(C, i), 0);
    const fame = clamp(1 - miei.reduce((s, i) => s + i.copertura * totG(i.pop), 0) / Math.max(1, N), 0, 1);
    const affoll = clamp(N / Math.max(1, cap) - 0.9, 0, 1);
    const sale = clamp(1 - miei.reduce((s, i) => s + i.saleOk * totG(i.pop), 0) / Math.max(1, N), 0, 1);
    const met = clamp(1 - miei.reduce((s, i) => s + equip(C, i) * i.pop.u, 0) / Math.max(1, miei.reduce((s, i) => s + i.pop.u, 0)), 0, 1);
    const vic = vivi.filter((b) => b.id !== a.id && vicini(S, C, a.id, b.id));
    // alleanza contro una minaccia
    const minaccia = vic.find((t) => forza[t.id] > forza[a.id] * D.minaccia && relazione(S, a.id, t.id) < -10);
    if (minaccia) {
      const amico = vivi.filter((c) => c.id !== a.id && c.id !== minaccia.id && rapporto(S, a.id, c.id) === 0 && relazione(S, a.id, c.id) >= D.sogliaAlleanza && relazione(S, c.id, minaccia.id) < 0)
        .sort((x, y) => relazione(S, a.id, y.id) - relazione(S, a.id, x.id) || x.id - y.id)[0];
      if (amico && rnd(S) < D.probAlleanza) {
        setRapporto(S, a.id, amico.id, 2); ricorda(S, a.id, amico.id, D.pesi.aiuto);
        nota(S, C, "alleanza", 3, `${a.nome} e ${amico.nome} si alleano contro la minaccia ${degli(minaccia)}.`);
      }
    }
    // guerra: un'offensiva alla volta
    if (S.guerre.some((g) => g.a === a.id)) continue;
    let scelta: Popolo | null = null, sMax = 0;
    for (const b of vic) {
      if (rapporto(S, a.id, b.id) !== 0 || S.treguaFino[idx(S, a.id, b.id)] > S.t) continue;
      const fB = forza[b.id] + alleati(S, b.id).reduce((s, c) => s + forza[c] * 0.5, 0);
      const r = forza[a.id] / Math.max(1, fB);
      if (r < I.forzaMinima) continue;
      const ostil = clamp(-relazione(S, a.id, b.id) / 100, 0, 1);
      const risorseB = popDi(S, b.id).some((i) => i.sale) ? sale : 0, metB = popDi(S, b.id).some((i) => i.metallo) ? met : 0;
      const motivo = I.pesoOstilita * ostil + I.pesoFame * fame + I.pesoSovraffollamento * affoll + I.pesoRisorse * (risorseB + metB);
      const sc = motivo * Math.min(2, r - 1 + 0.5);
      if (sc > sMax) { sMax = sc; scelta = b; }
    }
    if (scelta && rnd(S) < I.aggressivita * a.aggressivita * sMax) dichiara(S, C, a.id, scelta.id, { fame, affoll, sale, met });
  }
}

function dichiara(S: Stato, C: Contesto, a: number, b: number, m: { fame: number; affoll: number; sale: number; met: number }) {
  setRapporto(S, a, b, 1);
  const uomini = (p: number) => popDi(S, p).reduce((s, i) => s + i.pop.u, 0);
  S.guerre.push({ a, b, inizio: S.t, perdite: [0, 0], uominiInizio: [uomini(a), uomini(b)] });
  ricorda(S, a, b, C.R.diplomazia.pesi.guerra);
  const motivi = [m.fame > 0.05 ? "fame" : "", m.affoll > 0.05 ? "terra insufficiente" : "", m.sale > 0.1 ? "sale" : "", m.met > 0.2 ? "metallo" : "", relazione(S, a, b) < -20 ? "vecchie ostilità" : ""].filter(Boolean);
  nota(S, C, "guerra", 3, `${S.popoli[a].nome} dichiarano guerra ${agli(S.popoli[b])}${motivi.length ? ` (motivi: ${motivi.join(", ")})` : ""}.`);
}

function finisciGuerra(S: Stato, C: Contesto, g: Guerra, come: "tregua" | "scomparsa") {
  const k = S.guerre.indexOf(g); if (k < 0) return;
  S.guerre.splice(k, 1);
  if (rapporto(S, g.a, g.b) === 1) setRapporto(S, g.a, g.b, 0);
  if (come === "tregua") {
    const anni = Math.round(tra(S, C.R.guerra.treguaAnni));
    S.treguaFino[idx(S, g.a, g.b)] = S.treguaFino[idx(S, g.b, g.a)] = S.t + anni * 365;
    ricorda(S, g.a, g.b, C.R.diplomazia.pesi.pace);
    nota(S, C, "pace", 3, `Tregua di ${anniTxt(anni)} tra ${S.popoli[g.a].nome} e ${S.popoli[g.b].nome} dopo ${anniTxt(Math.max(1, Math.round((S.t - g.inizio) / 365)))} di guerra (caduti: ${g.perdite[0]} e ${g.perdite[1]}).`);
  }
}

// ---- campagne di primavera
function campagne(S: Stato, C: Contesto, coda: Coda<DatiEvento>) {
  const G = C.R.guerra;
  const anno = annoDi(C, S.t);
  for (const g of [...S.guerre]) for (const [att, dif] of [[g.a, g.b], [g.b, g.a]]) {
    const P = S.popoli[att];
    if (P.estinto || S.popoli[dif].estinto || P.campagnaAnno === anno) continue;
    const miei = popDi(S, att), loro = popDi(S, dif).filter((i) => !i.isola); // età regia: niente flotte da guerra [Ipotesi]
    if (!miei.length || !loro.length) continue;
    // bersaglio: l'insediamento nemico più vicino ai propri (a parità, id minore)
    let bers = loro[0], bd = Infinity;
    for (const y of loro) for (const x of miei) { const d = distanzaKm(x, y); if (d < bd || (d === bd && y.id < bers.id)) { bd = d; bers = y; } }
    const kmG = G.vicinanzaKm, contingenti: Contingente[] = [];
    let forza = 0, giorniMarcia = 0;
    for (const x of miei) {
      const gg = giorni(C, x, bers, C.R.viaggio.esercitoKmGiorno, S);
      if (gg > G.giorniRaccolta && distanzaKm(x, bers) > kmG) continue;
      const u = quota(S, x.pop.u, G.mobilitazioneAttacco * (x.id === P.capitale ? 1 : P.coesione));
      if (u <= 0) continue;
      contingenti.push({ ins: x.id, uomini: u }); forza += forzaUomini(C, x, u); giorniMarcia = Math.max(giorniMarcia, gg);
    }
    if (!contingenti.length) continue;
    const difesa = forzaDifesa(S, C, bers, att).forza;
    // si attacca solo se si spera di vincere (stessa regola per tutti)
    if (forza < difesa * C.R.ia.attaccoMinimo) continue;
    for (const c of contingenti) S.ins[c.ins].pop.u -= c.uomini;
    P.campagnaAnno = anno;
    const e: Esercito = { id: S.prossimoOggetto++, popolo: att, contro: dif, bersaglio: bers.id, contingenti, bottino: vuote(), forza };
    S.eserciti.push(e);
    coda.metti(S.t + giorniMarcia, { k: "battaglia", esercito: e.id });
  }
  scorrerie(S, C, coda, anno);
}

/** Scorrerie tra vicini ostili senza guerra dichiarata: pochi uomini dal villaggio più vicino, solo bottino. */
function scorrerie(S: Stato, C: Contesto, coda: Coda<DatiEvento>, anno: number) {
  const Z = C.R.guerra.razzie, vivi = S.popoli.filter((p) => !p.estinto);
  for (const a of vivi) for (const b of vivi) {
    if (a.id === b.id || rapporto(S, a.id, b.id) !== 0 || S.treguaFino[idx(S, a.id, b.id)] > S.t || a.campagnaAnno === anno) continue;
    if (relazione(S, a.id, b.id) >= Z.sogliaRelazione || !vicini(S, C, a.id, b.id)) continue;
    if (rnd(S) >= Z.prob * a.aggressivita) continue;
    let da: Insediamento | null = null, bers: Insediamento | null = null, bd = Infinity;
    for (const x of popDi(S, a.id)) for (const y of popDi(S, b.id)) { if (y.isola) continue; const d = distanzaKm(x, y); if (d < bd) { bd = d; da = x; bers = y; } }
    if (!da || !bers || bd > C.R.guerra.vicinanzaKm) continue;
    const u = quota(S, da.pop.u, Z.mobilitazione); if (u < 10) continue;
    // stessa regola delle campagne: si parte solo se si spera di battere i difensori del villaggio
    const G = C.R.guerra, difensori = Math.floor(bers.pop.u * G.mobilitazioneDifesa * 0.5);
    if (forzaUomini(C, da, u) < forzaUomini(C, bers, difensori) * G.difesaCitta * bonusDifese(C, bers) * C.R.ia.attaccoMinimo) continue;
    da.pop.u -= u;
    const e: Esercito = { id: S.prossimoOggetto++, popolo: a.id, contro: b.id, bersaglio: bers.id, contingenti: [{ ins: da.id, uomini: u }], bottino: vuote(), forza: forzaUomini(C, da, u), razzia: true };
    S.eserciti.push(e);
    coda.metti(S.t + giorni(C, da, bers, C.R.viaggio.esercitoKmGiorno, S), { k: "battaglia", esercito: e.id });
  }
}

/** moltiplicatore delle fortificazioni: ogni opera aggiunge il suo bonus in proporzione al suo stato */
export function bonusDifese(C: Contesto, i: Insediamento) { let b = 1; for (const d of DIFESE) b += C.R.opere.difese[d].bonus * i.difese[d]; return b; }
function forzaDifesa(S: Stato, C: Contesto, bers: Insediamento, nemico: number) {
  const G = C.R.guerra, partecipanti: Contingente[] = [];
  let forza = 0;
  const amici = [bers.popolo, ...alleati(S, bers.popolo).filter((x) => x !== nemico)];
  for (const x of S.ins) {
    if (!x.attivo || !amici.includes(x.popolo)) continue;
    const q = x === bers ? G.mobilitazioneDifesa : giorni(C, x, bers, undefined, S) <= G.giorniAiuto ? G.quotaAiutoVicini * (x.popolo === bers.popolo ? 1 : 0.5) : 0;
    if (q <= 0) continue;
    const u = Math.floor(x.pop.u * q); if (u <= 0) continue;
    partecipanti.push({ ins: x.id, uomini: u });
    forza += forzaUomini(C, x, u) * (x === bers ? G.difesaCitta * bonusDifese(C, bers) : 1);
  }
  return { forza, partecipanti };
}

function battaglia(S: Stato, C: Contesto, coda: Coda<DatiEvento>, id: number) {
  const e = S.eserciti.find((x) => x.id === id); if (!e) throw new Error(`esercito ${id}`);
  const bers = S.ins[e.bersaglio], G = C.R.guerra;
  const rientro = () => coda.metti(S.t + Math.max(...e.contingenti.map((c) => giorni(C, S.ins[c.ins], bers, C.R.viaggio.esercitoKmGiorno, S))), { k: "ritorno", esercito: e.id });
  if (!bers.attivo || (e.razzia ? bers.popolo === e.popolo || rapporto(S, e.popolo, bers.popolo) === 2 : !inGuerra(S, e.popolo, bers.popolo))) { rientro(); return; }
  // una scorreria trova solo i difensori del villaggio colpito
  bers.ultimoAttacco = annoDi(C, S.t);
  const dif = e.razzia ? { forza: forzaUomini(C, bers, Math.floor(bers.pop.u * G.mobilitazioneDifesa * 0.5)) * G.difesaCitta * bonusDifese(C, bers), partecipanti: [{ ins: bers.id, uomini: Math.floor(bers.pop.u * G.mobilitazioneDifesa * 0.5) }] } : forzaDifesa(S, C, bers, e.popolo);
  const fa = e.forza, fd = Math.max(1, dif.forza), r = fa / fd;
  const pVince = (r * r) / (1 + r * r);
  const vince = rnd(S) < pVince;
  const pa = vince ? tra(S, G.perditeVincitore) : tra(S, G.perditePerdente);
  const pd = vince ? tra(S, G.perditePerdente) : tra(S, G.perditeVincitore);
  let mortiA = 0, mortiD = 0;
  for (const c of e.contingenti) { const m = quota(S, c.uomini, pa); c.uomini -= m; mortiA += m; }
  for (const c of dif.partecipanti) { const x = S.ins[c.ins]; const m = Math.min(x.pop.u, quota(S, c.uomini, pd)); x.pop.u -= m; mortiD += m; }
  e.forza *= 1 - pa;
  S.conti.morti += mortiA + mortiD; S.conti.mortiGuerra += mortiA + mortiD;
  const guerra = S.guerre.find((g) => (g.a === e.popolo && g.b === e.contro) || (g.b === e.popolo && g.a === e.contro));
  if (guerra) { const ia = guerra.a === e.popolo ? 0 : 1; guerra.perdite[ia] += mortiA; guerra.perdite[1 - ia] += mortiD; }
  const A = S.popoli[e.popolo], D = S.popoli[bers.popolo];
  const nA = e.contingenti.reduce((s, c) => s + c.uomini, 0) + mortiA, nD = dif.partecipanti.reduce((s, c) => s + c.uomini, 0);
  for (const al of new Set(dif.partecipanti.map((c) => S.ins[c.ins].popolo))) if (al !== bers.popolo) ricorda(S, al, bers.popolo, C.R.diplomazia.pesi.aiuto);
  if (!vince) {
    if (e.razzia) ricorda(S, e.popolo, bers.popolo, C.R.diplomazia.pesi.razzia / 2);
    nota(S, C, "battaglia", e.razzia ? 1 : 2, `Presso ${bers.nome} ${gli(D)} (${nD} uomini) respingono ${gli(A)} (${nA}); caduti ${mortiD} e ${mortiA}.`);
    rientro(); return;
  }
  // vittoria: conquista se la superiorità è netta e la città non è troppo grande, altrimenti razzia
  const anno = annoDi(C, S.t), V = G.vittoriePerConquista, ab = totG(bers.pop);
  const serve = ab <= 400 ? V.fino400 : ab <= 1500 ? V.fino1500 : V.oltre;
  if (!e.razzia && r >= G.conquistaRapporto) {
    const a = bers.assedio;
    bers.assedio = a && a.popolo === e.popolo && a.anno >= anno - 1 ? { popolo: e.popolo, vittorie: a.vittorie + 1, anno } : { popolo: e.popolo, vittorie: 1, anno };
  }
  const conquista = !e.razzia && r >= G.conquistaRapporto && (bers.assedio?.vittorie ?? 0) >= serve;
  if (conquista) bers.assedio = undefined;
  if (conquista) {
    const vecchio = bers.popolo, capA = S.ins[A.capitale];
    const distrugge = capA && capA.attivo && totG(bers.pop) <= G.distruzioneMaxAbitanti && giorni(C, bers, capA, undefined, S) <= G.distruzioneMaxGiorni && rnd(S) < G.distruzione;
    ricorda(S, e.popolo, vecchio, C.R.diplomazia.pesi.conquista);
    annullaCantieri(S, bers.id);
    if (distrugge) {
      bers.difese = { palizzata: 0, fossato: 0, terrapieno: 0 };
      // gli abitanti vinti sono portati nella città dei vincitori (viaggio), con le loro scorte
      const v: Viaggio = { id: S.prossimoOggetto++, tipo: "migranti", da: bers.id, a: capA.id, merci: { ...bers.scorte }, persone: { ...bers.pop }, popolo: e.popolo };
      bers.scorte = vuote(); bers.pop = zeroG(); bers.attivo = false; bers.distrutto = true;
      S.viaggi.push(v); coda.metti(S.t + giorni(C, bers, capA, undefined, S), { k: "arrivo", viaggio: v.id });
      nota(S, C, "distruzione", 3, `${gli(A, true)} (${nA} uomini) vincono presso ${bers.nome}, la distruggono e trasferiscono ${totG(v.persone)} abitanti a ${capA.nome}; caduti ${mortiA} e ${mortiD}.`);
    } else {
      bers.popolo = e.popolo;
      nota(S, C, "conquista", 3, `${gli(A, true)} (${nA} uomini) conquistano ${bers.nome} ${agli(S.popoli[vecchio])}; caduti ${mortiA} e ${mortiD}. Gli abitanti restano e si integrano.`);
    }
    aggiornaPopolo(S, C, vecchio);
  } else {
    const vivi = e.contingenti.reduce((s, c) => s + c.uomini, 0);
    let carico = vivi * G.caricoKgSoldato;
    for (const m of ["metallo", "sale", "cibo"] as Merce[]) {
      const q = Math.min(carico, quota(S, bers.scorte[m], G.razzia));
      bers.scorte[m] -= q; e.bottino[m] += q; carico -= q;
    }
    const capi = quota(S, bers.scorte.bestiame, G.razzia); bers.scorte.bestiame -= capi; e.bottino.bestiame += capi;
    ricorda(S, e.popolo, bers.popolo, C.R.diplomazia.pesi.razzia);
    nota(S, C, "razzia", e.razzia ? 1 : 2, `${e.razzia ? "Scorreria: " + gli(A) : gli(A, true)} (${nA} uomini) battono ${gli(D)} presso ${bers.nome} e razziano ${descr(e.bottino)}; caduti ${mortiA} e ${mortiD}.`);
  }
  rientro();
}

/** Cantieri sull'insediamento (o strade che lo toccano) fermati: la legna riservata torna nelle sue scorte. */
function annullaCantieri(S: Stato, ins: number) {
  for (const c of S.cantieri.filter((x) => x.ins === ins || x.b === ins)) {
    const dove = S.ins[c.ins].attivo ? S.ins[c.ins] : S.ins[ins];
    dove.scorte.legna += c.legna; dove.scorte.travi += c.travi ?? 0;
    S.cantieri.splice(S.cantieri.indexOf(c), 1);
  }
}
function ritorno(S: Stato, _C: Contesto, id: number) {
  const k = S.eserciti.findIndex((x) => x.id === id); if (k < 0) throw new Error(`esercito ${id} già rientrato`);
  const e = S.eserciti[k]; S.eserciti.splice(k, 1);
  const P = S.popoli[e.popolo];
  let casa = S.ins[P.capitale];
  for (const c of e.contingenti) {
    const x = S.ins[c.ins];
    // chi non ha più casa (città persa o distrutta) va alla capitale; se non c'è, al primo insediamento del popolo
    const dove = x.attivo && x.popolo === e.popolo ? x : casa?.attivo && casa.popolo === e.popolo ? casa : popDi(S, e.popolo)[0];
    if (dove) dove.pop.u += c.uomini; else { S.conti.morti += c.uomini; }
  }
  const maggiore = e.contingenti.reduce((a, b) => (b.uomini > a.uomini ? b : a));
  const dest = S.ins[maggiore.ins].attivo && S.ins[maggiore.ins].popolo === e.popolo ? S.ins[maggiore.ins] : popDi(S, e.popolo)[0];
  if (dest) for (const m of MERCI) dest.scorte[m] += e.bottino[m]; else for (const m of MERCI) S.conti.perso[m] += e.bottino[m];
}

// ---- statistiche
function statisticheAnno(S: Stato, C: Contesto) {
  const n = S.popoli.length, pop = new Array(n).fill(0), ins = new Array(n).fill(0);
  for (const i of S.ins) if (i.attivo) { pop[i.popolo] += totG(i.pop); ins[i.popolo]++; }
  for (const e of S.eserciti) for (const c of e.contingenti) pop[e.popolo] += c.uomini;
  let scambi = 0; for (const v of S.scambiAnno) scambi += v;
  S.anni.push({ anno: annoDi(C, S.t), pop, insediamenti: ins, guerre: S.guerre.length, scambiValore: scambi, mortiFame: S.conti.mortiFame - somma(S, "mortiFame"), mortiGuerra: S.conti.mortiGuerra - somma(S, "mortiGuerra") });
  // carestie gravi dell'anno, per la cronaca
  for (const i of S.ins) if (i.attivo && i.copertura < 0.75 && totG(i.pop) > 150) nota(S, C, "carestia", i.copertura < 0.5 ? 2 : 1, `Carestia a ${i.nome} (${S.popoli[i.popolo].nome}): cibo per il ${Math.round(i.copertura * 100)}% del bisogno.`);
  S.scambiAnno.fill(0);
}
/** totale degli anni già registrati (prima di aggiungere quello corrente) */
function somma(S: Stato, k: "mortiFame" | "mortiGuerra") { return S.anni.reduce((s, a) => s + a[k], 0); }

// ---------------------------------------------------------------- salvataggio e impronta
export function salva(S: Stato): string { return JSON.stringify(S); }
export function carica(testo: string): Stato {
  const S = JSON.parse(testo) as Stato;
  if (S.versione !== 4) throw new Error("versione del salvataggio non riconosciuta");
  return S;
}
export function impronta(S: Stato): string { return hex(fnv1a([new TextEncoder().encode(salva(S))])); }

// ---------------------------------------------------------------- libro dei conti
export interface Fotografia { merci: Scorte; persone: number }
export const fotografa = (S: Stato): Fotografia => ({ merci: merciTotali(S), persone: popolazioneTotale(S) });
/** Errori di coerenza: ogni merce e ogni persona di oggi = iniziale + entrate registrate − uscite registrate. */
export function verificaConti(S: Stato, inizio: Fotografia, contiInizio: Conti): string[] {
  const err: string[] = [], now = fotografa(S), c = S.conti;
  for (const m of MERCI) {
    const atteso = inizio.merci[m] + (c.prodotto[m] - contiInizio.prodotto[m]) - (c.consumato[m] - contiInizio.consumato[m]) - (c.perso[m] - contiInizio.perso[m]) + (c.esterno[m] - contiInizio.esterno[m]);
    if (now.merci[m] !== atteso) err.push(`${m}: ${now.merci[m]} invece di ${atteso}`);
    if (now.merci[m] < 0) err.push(`${m} negativo`);
  }
  const attese = inizio.persone + (c.nati - contiInizio.nati) - (c.morti - contiInizio.morti) + (c.arrivatiDaFuori - contiInizio.arrivatiDaFuori);
  if (now.persone !== attese) err.push(`persone: ${now.persone} invece di ${attese}`);
  for (const i of S.ins) {
    for (const g of ["u", "d", "a", "b"] as (keyof Gruppi)[]) if (i.pop[g] < 0) err.push(`${i.nome}: ${g} negativo`);
    for (const m of MERCI) if (i.scorte[m] < 0) err.push(`${i.nome}: ${m} negativo (${i.scorte[m]})`);
  }
  return err;
}

// ---------------------------------------------------------------- opere: fortificazioni e strade
/** perimetro dell'abitato (m): area = abitanti × m² per abitante, come un cerchio */
export function perimetroM(C: Contesto, i: Insediamento) {
  const area = Math.max(1, totG(i.pop)) * C.R.opere.m2PerAbitante;
  return 2 * Math.PI * Math.sqrt(area / Math.PI);
}

function avanzaCantieri(S: Stato, C: Contesto) {
  const O = C.R.opere;
  for (const c of [...S.cantieri]) {
    const costruttori = [S.ins[c.ins], ...(c.b !== undefined ? [S.ins[c.b]] : [])].filter((x) => x.attivo && x.popolo === c.popolo);
    if (!costruttori.length) { annullaCantieri(S, c.ins); continue; }
    let fatte = 0;
    for (const x of costruttori) fatte += Math.floor(x.pop.u * O.quotaUomini) * O.giornatePerStagione;
    c.fatte += fatte;
    impara(S, C, c.popolo, c.tipo, fatte);
    if (c.fatte < c.giornate) continue;
    // finito: la legna riservata è consumata dall'opera
    const legnaUsata = c.legna;
    S.conti.consumato.legna += c.legna; c.legna = 0;
    const traviUsate = c.travi ?? 0; S.conti.consumato.travi += traviUsate; c.travi = 0;
    S.cantieri.splice(S.cantieri.indexOf(c), 1);
    const P = S.popoli[c.popolo], a = S.ins[c.ins];
    if (c.tipo === "ponte" && c.passaggio !== undefined) {
      const g = C.passaggi[c.passaggio], prima = S.passaggi[c.passaggio].ponte;
      S.passaggi[c.passaggio].ponte = Math.min(1, prima + c.quota);
      if (prima < 0.5) S.reteVersione++;
      nota(S, C, "ponte", prima > 0 ? 1 : 3, prima > 0 ? `${gli(P, true)} riparano il ponte di legno sul ${g.fiume} presso il ${g.nome}.` : `${gli(P, true)} costruiscono un ponte di legno su pali sul ${g.fiume} presso il ${g.nome} (${c.giornate} giornate di lavoro, ${Math.round(traviUsate / 1000)} t di travi e ${Math.round(legnaUsata / 1000)} t di pali e legna).`);
    } else if (c.tipo === "strada" && c.b !== undefined) {
      const b = S.ins[c.b], prima = giorni(C, a, b, undefined, S);
      S.reteVersione++;
      S.strade.push({ a: Math.min(a.id, b.id), b: Math.max(a.id, b.id), km: Math.round(distanzaKm(a, b)), anno: annoDi(C, S.t), popolo: c.popolo });
      nota(S, C, "strada", 2, `${gli(P, true)} aprono una strada battuta tra ${a.nome} e ${b.nome} (${Math.round(distanzaKm(a, b))} km): il viaggio passa da ${anniGiorni(prima)} a ${anniGiorni(giorni(C, a, b, undefined, S))}.`);
    } else if (c.tipo === "bottega") {
      const k = a.botteghe.findIndex((b) => b < 1);
      if (k >= 0) a.botteghe[k] = 1; else a.botteghe.push(1);
      const prime = !S.ins.some((x) => x !== a && x.popolo === c.popolo && x.botteghe.length);
      nota(S, C, "bottega", prime && k < 0 ? 2 : 1, k >= 0 ? `${a.nome} (${P.nome}) ripara la bottega del carpentiere.` : `${a.nome} (${P.nome}) apre ${prime ? "la prima" : "una"} bottega del carpentiere (${c.giornate} giornate, ${String(Math.round(legnaUsata / 100) / 10).replace(".", ",")} t di legna).`);
    } else {
      const d = c.tipo as Difesa, prima = a.difese[d];
      a.difese[d] = Math.min(1, a.difese[d] + c.quota);
      const nome = { palizzata: "la palizzata", fossato: "il fossato", terrapieno: "il terrapieno" }[d];
      nota(S, C, "difesa", totG(a.pop) >= 1000 ? 2 : 1, prima > 0 ? `${a.nome} (${P.nome}) ripara ${nome}.` : `${a.nome} (${P.nome}) completa ${nome} (${Math.round(perimetroM(C, a))} m di cinta, ${c.giornate} giornate di lavoro).`);
    }
  }
}
const anniGiorni = (g: number) => `${g} ${g === 1 ? "giorno" : "giorni"}`;

// ---- tecniche dall'uso
type Tecnica = keyof Omit<Regole["tecniche"], "_nota">;
export const sa = (S: Stato, p: number, t: Tecnica) => (S.popoli[p].tecniche[t] ?? 0) >= 1;
function avanzaTecnica(S: Stato, C: Contesto, p: number, t: Tecnica, quanto: number, come: string) {
  const P = S.popoli[p], prima = P.tecniche[t] ?? 0;
  if (prima >= 1 || quanto <= 0 || !C.R.tecniche[t].richiede.every((r) => sa(S, p, r as Tecnica))) return;
  P.tecniche[t] = Math.min(1, prima + quanto);
  if (P.tecniche[t] >= 1) nota(S, C, "tecnica", 3, `${gli(P, true)} imparano ${t === "ponteLegno" ? "a costruire il " : "la "}${C.R.tecniche[t].nome} (${come}).`);
}
/** giornate di lavoro su un'opera che insegna una tecnica (es. palizzate → ponti di legno) */
function impara(S: Stato, C: Contesto, p: number, tipo: string, giornate: number) {
  for (const t of Object.keys(C.R.tecniche).filter((k) => k !== "_nota") as Tecnica[]) {
    const T = C.R.tecniche[t];
    if (T.fonti.includes(tipo)) avanzaTecnica(S, C, p, t, giornate / T.giornate, tipo === "travi" ? "dall'esperienza dei carpentieri" : "dall'esperienza delle palizzate");
  }
}
/** ogni inverno chi non sa una tecnica la impara un poco dai vicini in pace che la sanno */
function diffondiTecniche(S: Stato, C: Contesto) {
  const vivi = S.popoli.filter((p) => !p.estinto);
  for (const t of Object.keys(C.R.tecniche).filter((k) => k !== "_nota") as Tecnica[]) {
    const maestri = vivi.filter((p) => sa(S, p.id, t));
    for (const a of vivi) {
      if (sa(S, a.id, t)) continue;
      const m = maestri.filter((b) => !inGuerra(S, a.id, b.id) && vicini(S, C, a.id, b.id));
      if (m.length) avanzaTecnica(S, C, a.id, t, C.R.tecniche[t].diffusioneAnnua * m.length, `dai vicini: ${m.map((x) => x.nome).join(", ")}`);
    }
  }
}

function usuraDifese(S: Stato, C: Contesto) {
  for (const i of S.ins) if (i.attivo) for (const d of DIFESE) if (i.difese[d] > 0) i.difese[d] = Math.max(0, i.difese[d] - C.R.opere.difese[d].usuraAnnua);
}

/** Ogni inverno: chi si sente minacciato fortifica, chi commercia molto apre strade. Stesse regole per tutti. */
/** botteghe del carpentiere: chi sa la carpenteria ne apre quante ne servono ai suoi carpentieri, e le ripara */
function pianificaBotteghe(S: Stato, C: Contesto) {
  const B = C.R.travi.bottega;
  for (const i of S.ins) {
    for (let k = 0; k < i.botteghe.length; k++) i.botteghe[k] = Math.max(0, i.botteghe[k] - B.usuraAnnua);
    if (!i.attivo || !sa(S, i.popolo, "carpenteria") || totG(i.pop) < B.minimoAbitanti) continue;
    if (S.cantieri.some((c) => c.ins === i.id && c.tipo === "bottega")) continue;
    const servono = Math.ceil(i.pop.u * C.R.travi.quotaCarpentieri / B.carpentieri);
    const rotta = i.botteghe.findIndex((b) => b < C.R.opere.rifareSotto);
    if (rotta < 0 && i.botteghe.length >= servono) continue;
    const quota = rotta >= 0 ? 1 - i.botteghe[rotta] : 1, legna = Math.round(B.legnaKg * quota);
    if (i.scorte.legna < legna) continue;
    i.scorte.legna -= legna;
    S.cantieri.push({ id: S.prossimoOggetto++, tipo: "bottega", popolo: i.popolo, ins: i.id, giornate: Math.max(1, Math.round(B.giornate * quota)), fatte: 0, legna, quota });
  }
}

function pianificaOpere(S: Stato, C: Contesto) {
  pianificaBotteghe(S, C);
  const O = C.R.opere, anno = annoDi(C, S.t);
  const ostile = S.popoli.map((a) => !a.estinto && (S.guerre.some((g) => g.a === a.id || g.b === a.id) ||
    S.popoli.some((b) => b.id !== a.id && !b.estinto && relazione(S, a.id, b.id) < C.R.guerra.razzie.sogliaRelazione && vicini(S, C, a.id, b.id))));
  for (const i of S.ins) {
    if (!i.attivo || totG(i.pop) < O.minimoAbitanti || S.cantieri.some((c) => c.ins === i.id && c.tipo !== "strada" && c.tipo !== "bottega")) continue;
    if (!(anno - i.ultimoAttacco <= O.anniMinaccia || ostile[i.popolo])) continue;
    // prima si ripara ciò che c'è, poi si aggiunge l'opera successiva
    const d = O.ordine.find((x) => i.difese[x as Difesa] > 0 && i.difese[x as Difesa] < O.rifareSotto) ?? O.ordine.find((x) => i.difese[x as Difesa] === 0);
    if (!d) continue;
    const D = O.difese[d as Difesa], quota = 1 - i.difese[d as Difesa], m = perimetroM(C, i);
    const legna = Math.round(m * D.legnaKgM * quota);
    if (i.scorte.legna < legna) continue; // riserva all'avvio: senza tutta la legna non si comincia
    i.scorte.legna -= legna;
    S.cantieri.push({ id: S.prossimoOggetto++, tipo: d as Difesa, popolo: i.popolo, ins: i.id, giornate: Math.max(1, Math.round(m * D.giornateM * quota)), fatte: 0, legna, quota });
  }
  // ponti: dove passa molto commercio, chi controlla il guado (insediamento più vicino) costruisce o ripara un ponte di legno
  const Po = C.R.rete.ponte;
  for (let k = 0; k < S.passaggi.length; k++) {
    const p = S.passaggi[k];
    if (p.ponte > 0) { const pr = p.ponte; p.ponte = Math.max(0, p.ponte - Po.usuraAnnua); if (pr >= 0.5 && p.ponte < 0.5) S.reteVersione++; }
    const traffico = p.traffico; p.traffico *= O.strade.decadimentoTraffico;
    if (p.ponte >= O.rifareSotto || S.cantieri.some((c) => c.passaggio === k)) continue;
    if (traffico < Po.sogliaTraffico && !(p.ponte > 0)) continue;
    const g = C.passaggi[k];
    let ctrl: Insediamento | null = null, bd = Po.controlloKm;
    for (const i of S.ins) if (i.attivo && distanzaKm(i, g) <= bd) { bd = distanzaKm(i, g); ctrl = i; }
    if (!ctrl || totG(ctrl.pop) < Po.minimoAbitanti || !sa(S, ctrl.popolo, "ponteLegno")) continue;
    const quota = 1 - p.ponte, legna = Math.round(Po.legnaKg * quota), travi = Math.round(Po.traviKg * quota);
    if (ctrl.scorte.legna < legna || ctrl.scorte.travi < travi) continue; // riserva all'avvio: senza travi non si comincia
    ctrl.scorte.legna -= legna; ctrl.scorte.travi -= travi;
    S.cantieri.push({ id: S.prossimoOggetto++, tipo: "ponte", popolo: ctrl.popolo, ins: ctrl.id, passaggio: k, giornate: Math.round(Po.giornate * quota), fatte: 0, legna, travi, quota });
  }
  // strade: una per popolo all'anno, sulla coppia più trafficata non ancora collegata
  const St = O.strade;
  for (const k of Object.keys(S.traffico)) { S.traffico[k] *= St.decadimentoTraffico; if (S.traffico[k] < 1) delete S.traffico[k]; }
  const coppie = Object.entries(S.traffico).filter(([, v]) => v >= St.sogliaTraffico).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  const fatto = new Set<number>(S.cantieri.filter((c) => c.tipo === "strada").map((c) => c.popolo));
  for (const [k] of coppie) {
    const [ia, ib] = k.split("-").map(Number), a = S.ins[ia], b = S.ins[ib];
    if (!a.attivo || !b.attivo || haStrada(S, ia, ib) || distanzaKm(a, b) > St.maxKm || attraversa(a, b, C.fiumi)) continue;
    // solo se fa risparmiare almeno un giorno di cammino
    if (Math.max(1, Math.ceil((distanzaKm(a, b) * St.fattore) / (C.R.viaggio.terraKmGiorno * St.velocita))) >= giorni(C, a, b, undefined, S)) continue;
    if (S.cantieri.some((c) => c.tipo === "strada" && ((c.ins === ia && c.b === ib) || (c.ins === ib && c.b === ia)))) continue;
    // la costruisce il popolo di un capo; se l'altro capo è straniero servono buoni rapporti e pace
    for (const p of [a.popolo, b.popolo]) {
      if (fatto.has(p)) continue;
      const altro = p === a.popolo ? b.popolo : a.popolo;
      if (altro !== p && (inGuerra(S, p, altro) || relazione(S, p, altro) < St.relazioneMinima)) continue;
      const mio = a.popolo === p ? a : b, suo = mio === a ? b : a;
      const giornate = Math.round(distanzaKm(a, b) * St.giornateKm);
      // lavorano gli uomini dei capi che sono di quel popolo (b = l'altro capo, che aiuta solo se è dello stesso popolo)
      S.cantieri.push({ id: S.prossimoOggetto++, tipo: "strada", popolo: p, ins: mio.id, b: suo.id, giornate, fatte: 0, legna: 0, quota: 1 });
      fatto.add(p);
      break;
    }
  }
}
