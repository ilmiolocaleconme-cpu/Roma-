// Ponti di legno (BB-001): proposta fra due rive (BB-01), cantiere campata per campata (BB-05), passaggio del fiume (BB-06).
// Il ponte è un oggetto a parte sopra la griglia: non alza mai il terreno, altrimenti nel fiume farebbe da diga.
// Il cantiere usa le stesse regole degli edifici (edifici.ts: avanza): fasi, materiali, attese, stagioni.
import type { Economia, Posto } from "./economy";
import { avanza, MATERIALI, MATERIALI_CANTIERE, type FaseCantiere, type MaterialiKg, type Preventivo, type StatoCantiere } from "./edifici";
import { analizzaSito, nomiMesi, type ContestoSito, type RapportoSito, type SitoPontiDati } from "./ponti_sito";
import { calcolaPonte, CLASSI, NOME_VERDETTO, type CalcoloPontiDati, type Classe, type EsitoPonte, type FilaPali, type ProgettoPonte, type Verdetto } from "./ponti_solver";

export interface ProgettoPontiDati {
  larghezzeCm: number[]; larghezzaCm: number; luceMinCm: number; luceMaxCm: number;
  traveDiametroCm: number; travePassoCm: number; paloDiametroCm: number; paliPassoCm: number; traversaCm: number; pianoCm: number;
  quotaRifiniture: number; rampaPianoCm: number; pietraRivaKg: number; giornateRiva: number; giornateCollaudo: number;
  giornatePerTonnellata: { pali: number; travi: number; piano: number; rifiniture: number };
  lavoratori: number; distanzaPontiM: number;
  /** squadrare le travi: legna per kg di trave e giornate per tonnellata, uguali in bottega (ricetta del carpentiere) e in cantiere */
  squadratura: { legnaPerKg: number; giornatePerTonnellata: number };
  /** chi guida ogni parte del lavoro */
  mestieri: Partial<Record<Parte["tipo"], string>>;
  /** campata più lunga senza carpentieri esperti, ed esperienza della famiglia più brava con cui il limite sparisce (luceMaxCm) */
  campateEsperienza: { mestiere: string; luceSenzaCm: number; esperienzaPiena: number };
}
/** campata più lunga che il villaggio sa fare con l'esperienza del suo carpentiere migliore */
export function luceSaputaCm(P: ProgettoPontiDati, esperienza: number): number {
  const C = P.campateEsperienza;
  return Math.round(C.luceSenzaCm + (P.luceMaxCm - C.luceSenzaCm) * Math.min(1, Math.max(0, esperienza) / C.esperienzaPiena));
}
/** un tipo di ponte (data/ponti/tipi.json): cambia misure e lavoro, e dice chi passa */
export interface TipoPonteDati {
  nome: string; descrizione: string; certezza: string; fonte: string;
  /** come regge: travi appoggiate, o travi sorrette da puntoni. Le epoche dopo aggiungeranno qui (arco, barche) */
  struttura: "travi" | "puntoni";
  passaggi: Classe[];
  /** esperienza da carpentiere della famiglia più brava per saperlo fare */
  esperienza: number;
  /** il piano si toglie e si rimette */
  smontabile?: boolean;
  puntoni?: { diametroCm: number; pendenza: number; scesaMaxCm: number; luceRidotta: number };
  misure: Partial<ProgettoPontiDati>;
}
export interface TipiPonteDati { predefinito: string; tipi: Record<string, TipoPonteDati> }
export interface PontiDati { sito: SitoPontiDati; calcolo: CalcoloPontiDati; progetto: ProgettoPontiDati; /** assente = solo il ponte su pali */ tipi?: TipiPonteDati; /** assente = cantiere di una volta: il legno passa dalla scorta all'opera senza viaggio */ cantiere?: CantierePonteDati }

/** come lavora il cantiere (data/ponti/cantiere.json) */
export type MezzoCantiere = "persona" | "asino" | "bue" | "carro";
export interface CantierePonteDati {
  trasporto: { portataKg: Record<MezzoCantiere, number>; velocitaMs: Record<MezzoCantiere, number>; viaggiInsieme: number; scortaPiazzaleKg: number; caricoMinKg: number; minTick: number; maxTick: number };
  acquaAPiediCm: number; zattera: { legnoKg: number; giornate: number }; quotaTracciato: number; quotaCroci: number;
  tappe: { nome: string; parti: string[] }[]; mestieri: Partial<Record<Parte["tipo"], string>>;
}
/** materiali ammucchiati sul piazzale del cantiere (kg) */
export interface Pila { legnoDuro: number; travi: number; pietra: number; /** parte della pietra raccolta dalla squadra: le giornate si pagano quando si mette in opera */ raccolta?: number }
export type MerceCantiere = "legnoDuro" | "travi" | "pietra";
/** un carico in viaggio verso il piazzale; kg = 0: scaricato, si torna */
export interface ViaggioCantiere { n: number; m: MerceCantiere; /** pietra presa dalla roccia, non dal magazzino */ raccolta?: boolean; kg: number; mezzo: MezzoCantiere; da: string; parte: number; arriva: number; torna: number; via: Cella[] }
export const TIPO_BASE = "pali";
export const tipoDi = (D: PontiDati, tipo = TIPO_BASE): TipoPonteDati | undefined => D.tipi?.tipi[tipo];
/** i dati con le misure di quel tipo */
export function datiTipo(D: PontiDati, tipo?: string): PontiDati {
  const T = tipoDi(D, tipo); return T ? { ...D, progetto: { ...D.progetto, ...T.misure } } : D;
}
/** calcolo di portata, tolto chi su quel tipo non passa mai (piano troppo stretto) */
export function esitoTipo(p: ProgettoPonte, D: PontiDati, tipo?: string): EsitoPonte {
  const e = calcolaPonte(p, D.calcolo), T = tipoDi(D, tipo); return T ? { ...e, ammesse: e.ammesse.filter((c) => T.passaggi.includes(c)) } : e;
}
/** scelte del giocatore; quello che manca lo decide il nucleo */
export interface SceltePonte { campate?: number; larghezzaCm?: number; tipo?: string }

type Cella = [number, number];
/** pezzi in ordine di lavoro: prima ciò che regge, poi ciò che ci poggia sopra; ogni campata finita regge la successiva */
export type Parte = { tipo: "rive" | "rifiniture" | "collaudo" | "tracciato" | "zattera" | "spalla" | "rampe" | "parapetti" } | { tipo: "pali" | "travi" | "piano" | "traverse" | "puntoni"; k: number };
/** fasi fini (dalla versione 79): ogni campata cresce un pezzo alla volta */
export function partiFini(campate: number, puntoni: boolean, zattera: boolean): Parte[] {
  const out: Parte[] = [{ tipo: "tracciato" }]; if (zattera) out.push({ tipo: "zattera" }); out.push({ tipo: "rive" });
  for (let k = 0; k < campate; k++) {
    if (k < campate - 1) out.push({ tipo: "pali", k }, { tipo: "traverse", k });
    if (k === campate - 1) out.push({ tipo: "spalla" }); // l'altra riva, quando il ponte ci arriva vicino
    out.push({ tipo: "travi", k }); if (puntoni) out.push({ tipo: "puntoni", k }); out.push({ tipo: "piano", k });
  }
  out.push({ tipo: "rampe" }, { tipo: "parapetti" }, { tipo: "collaudo" });
  return out;
}
/** le parti di questo progetto; i cantieri nati prima della versione 79 tengono le loro */
export const serveZattera = (p: ProgettoPonte, D: PontiDati) => !!D.cantiere && p.file.some((f) => (f.acquaCm ?? 0) > D.cantiere!.acquaAPiediCm);
export const partiDi = (p: ProgettoPonte, D: PontiDati, fini = !!D.cantiere): Parte[] => (fini ? partiFini(p.campateCm.length, !!p.puntoni, serveZattera(p, D)) : partiPonte(p.campateCm.length));
/** pezzi dei cantieri di prima della versione 79 */
export function partiPonte(campate: number): Parte[] {
  const out: Parte[] = [{ tipo: "rive" }];
  for (let k = 0; k < campate; k++) { if (k < campate - 1) out.push({ tipo: "pali", k }); out.push({ tipo: "travi", k }, { tipo: "piano", k }); }
  out.push({ tipo: "rifiniture" }, { tipo: "collaudo" });
  return out;
}

export interface PropostaPonte {
  ok: boolean; motivo?: string;
  tipo: string;
  sito: RapportoSito;
  progetto?: ProgettoPonte; esito?: EsitoPonte; preventivo?: Preventivo;
  pianoCm: number; lunghezzaCm: number;
  /** legnoKg = tutta la legna che serve, compresa quella delle travi (traviKg = peso delle travi squadrate) */
  legnoKg: number; traviKg: number; pietraKg: number; giornate: number;
  /** campate possibili con la luce minima e massima, per i pulsanti + e − */
  campateMin: number; campateMax: number;
  /** campata più lunga che i carpentieri di oggi sanno fare (cm) */
  luceSaputaCm: number;
  /** giorni di calendario stimati con le persone più esperte che ci sono, senza soste per legna o fiume (0 = non calcolati) */
  giorniStimati: number;
}

const tondo = (dCm: number, lCm: number) => (3.141592653589793 * (dCm / 200) * (dCm / 200) * lCm) / 100; // m³

function progettoRegolare(s: RapportoSito, D: PontiDati, n: number, larghezzaCm: number, tipo: string): ProgettoPonte {
  const P = D.progetto, luce = s.lunghezzaCm / n, U = tipoDi(D, tipo)?.puntoni;
  const file: FilaPali[] = [];
  for (let k = 1; k < n; k++) {
    const d = k * luce, q = s.profilo.reduce((a, b) => (Math.abs(b.distCm - d) < Math.abs(a.distCm - d) ? b : a));
    file.push({ pali: Math.max(2, Math.round(larghezzaCm / P.paliPassoCm) + 1), diametroCm: P.paloDiametroCm, altezzaCm: Math.max(50, s.pianoMinCm - q.quotaCm), infissoCm: D.sito.pali[q.suolo] ?? 0, suolo: q.suolo,
      ...(D.cantiere ? { acquaCm: Math.max(0, Math.round(s.tratti.some((t) => t.tipo === "fiume" && d >= t.daCm && d <= t.aCm) ? D.sito.livelloMaxPaliCm - q.quotaCm : q.livelloMaxCm === null ? 0 : q.livelloMaxCm - q.quotaCm)) } : {}) });
  }
  return { larghezzaCm, campateCm: Array.from({ length: n }, () => luce), file, travi: { numero: Math.max(2, Math.round(larghezzaCm / P.travePassoCm)), diametroCm: P.traveDiametroCm },
    traversaCm: P.traversaCm, pianoCm: P.pianoCm, controventi: true,
    // i puntoni non scendono più del punto più basso da scavalcare
    ...(U ? { puntoni: { diametroCm: U.diametroCm, luceRidotta: U.luceRidotta, scesaCm: Math.round(Math.max(20, Math.min(U.scesaMaxCm, (luce / 3) * U.pendenza, s.pianoMinCm - Math.min(...s.profilo.map((q) => q.quotaCm)) - 50))) } } : {}) };
}

/** legno (kg) di ogni parte del ponte */
export function legnoParti(p: ProgettoPonte, s: Pick<RapportoSito, "rive">, D: PontiDati) {
  const ro = D.calcolo.legno.densitaKgM3, P = D.progetto, L = p.larghezzaCm;
  const pali = p.file.map((f) => (f.pali * tondo(f.diametroCm, f.altezzaCm + f.infissoCm) + tondo(p.traversaCm, L + 50)) * ro);
  const Q = p.puntoni, obliqui = (l: number) => (Q ? 2 * tondo(Q.diametroCm, Math.sqrt((l / 3) * (l / 3) + Q.scesaCm * Q.scesaCm) + 40) : 0);
  const travi = p.campateCm.map((l) => p.travi.numero * (tondo(p.travi.diametroCm, l + 50) + obliqui(l)) * ro);
  const piano = p.campateCm.map((l) => (l / 100) * (L / 100) * (p.pianoCm / 100) * ro);
  const somma = [...pali, ...travi, ...piano].reduce((a, b) => a + b, 0);
  const rampe = (s.rive ?? []).reduce((a, r) => a + (r.rampaCm / 100) * (L / 100) * (P.rampaPianoCm / 100) * ro * 1.5, 0); // tavole e sostegni
  // le stesse quantità divise per le fasi fini
  const C = D.cantiere, croci = C && p.file.length ? somma * P.quotaRifiniture * C.quotaCroci : 0;
  const puntoni = p.campateCm.map((l) => p.travi.numero * obliqui(l) * ro), teste = p.file.map(() => tondo(p.traversaCm, L + 50) * ro);
  return { pali, travi, piano, rifiniture: somma * P.quotaRifiniture + rampe, teste, puntoni, croci, rampe, parapetti: somma * P.quotaRifiniture - croci };
}

const MESE_INIZIO = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
/** giorni dell'anno in cui non si piantano pali: il periodo di mesi vietati di fila (uno solo coi livelli del Tevere) */
function finestraVietata(mesiPali: number[]): [number, number] | undefined {
  const ok = new Set(mesiPali);
  if (ok.size === 0) return [0, 364];
  for (let m = 0; m < 12; m++) if (!ok.has(m) && ok.has((m + 11) % 12)) { let f = m; while (!ok.has((f + 1) % 12)) f = (f + 1) % 12; return [MESE_INIZIO[m], MESE_INIZIO[f + 1] - 1]; }
  return undefined;
}

export function preventivoPonte(p: ProgettoPonte, s: RapportoSito, D: PontiDati): Preventivo {
  const P = D.progetto, G = P.giornatePerTonnellata, kg = legnoParti(p, s, D), vieta = finestraVietata(s.mesiPali);
  const legno = (v: number): MaterialiKg => ({ legnoDuro: Math.round(v) }), g = (v: number, per: number) => Math.max(1, Math.round((v / 1000) * per));
  let d = 0; // distanza della fila dalla prima riva
  const fila = p.campateCm.slice(0, -1).map((l) => (d += l)), nelFiume = (x: number) => s.tratti.some((t) => t.tipo === "fiume" && x >= t.daCm && x <= t.aCm);
  const C = D.cantiere, tracciato = C ? Math.max(1, Math.round(2 * P.giornateRiva * C.quotaTracciato)) : 0;
  const palo = (k: number) => kg.pali[k] - (C ? kg.teste[k] : 0), trave = (k: number) => kg.travi[k] - (C ? kg.puntoni[k] : 0);
  const fasi: FaseCantiere[] = partiDi(p, D).map((q) => {
    switch (q.tipo) {
      case "tracciato": return { nome: "tracciato e piazzale", giornate: tracciato, materiali: {} };
      case "zattera": return { nome: "zattera d'opera col maglio", giornate: C!.zattera.giornate, materiali: legno(C!.zattera.legnoKg) };
      case "traverse": { const v = kg.teste[q.k] + kg.croci / p.file.length; return { nome: `traversa e croci della fila ${q.k + 1}`, giornate: Math.max(1, Math.round((kg.teste[q.k] / 1000) * G.pali + (kg.croci / p.file.length / 1000) * G.rifiniture)), materiali: legno(v) }; }
      case "puntoni": return { nome: `puntoni della campata ${q.k + 1}`, giornate: g(kg.puntoni[q.k], G.travi), materiali: { travi: Math.round(kg.puntoni[q.k]) } };
      case "rampe": return { nome: "rampe", giornate: g(kg.rampe, G.rifiniture), materiali: legno(kg.rampe) };
      case "parapetti": return { nome: "parapetti", giornate: g(kg.parapetti, G.rifiniture), materiali: legno(kg.parapetti) };
      case "spalla": return { nome: "spalla dell'altra riva", giornate: P.giornateRiva, materiali: { pietra: P.pietraRivaKg } };
      case "rive": return C ? { nome: "spalla della prima riva", giornate: P.giornateRiva - tracciato, materiali: { pietra: P.pietraRivaKg } } : { nome: "rive e appoggi", giornate: 2 * P.giornateRiva - tracciato, materiali: { pietra: 2 * P.pietraRivaKg } };
      case "pali": return { nome: `pali della fila ${q.k + 1}`, giornate: g(palo(q.k), G.pali), materiali: legno(palo(q.k)), ...(vieta && nelFiume(fila[q.k]) ? { vietata: vieta } : {}) };
      case "travi": return { nome: `travi della campata ${q.k + 1}`, giornate: g(trave(q.k), G.travi), materiali: { travi: Math.round(trave(q.k)) } };
      case "piano": return { nome: `piano della campata ${q.k + 1}`, giornate: g(kg.piano[q.k], G.piano), materiali: legno(kg.piano[q.k]) };
      case "rifiniture": return { nome: "parapetti e rampe", giornate: g(kg.rifiniture, G.rifiniture), materiali: legno(kg.rifiniture) };
      case "collaudo": return { nome: "collaudo con un carro carico", giornate: P.giornateCollaudo, materiali: {} };
    }
  });
  const materialiKg: MaterialiKg = {};
  for (const f of fasi) for (const m of MATERIALI_CANTIERE) if (f.materiali[m]) materialiKg[m] = (materialiKg[m] ?? 0) + f.materiali[m]!;
  return { fasi, giornateTotali: fasi.reduce((a, f) => a + f.giornate, 0), materialiKg, legnaDalTaglioKg: 0, pagliaDalTaglioKg: 0, riduzioneEsperienza: 0, quotaSpiano: 0 };
}

/**
 * Il ponte fra due punti. Senza `campate` sceglie quello con meno pali che regge tutti i passaggi (se nessuno li regge tutti,
 * quello che ne regge di più). Con `campate` fa quello chiesto e dice solo com'è: niente correzioni di nascosto.
 * `luceCm` = campata più lunga che i carpentieri sanno fare: sotto quel numero di campate non si scende.
 */
export function proponiPonte(c: ContestoSito, D0: PontiDati, a: Cella, b: Cella, scelte: SceltePonte = {}, luceCm = datiTipo(D0, scelte.tipo).progetto.luceMaxCm): PropostaPonte {
  const tipo = scelte.tipo !== undefined && tipoDi(D0, scelte.tipo) ? scelte.tipo : TIPO_BASE, D = datiTipo(D0, tipo), quanti = tipoDi(D, tipo)?.passaggi.length ?? CLASSI.length;
  const sito = analizzaSito(c, D.sito, a, b), P = D.progetto, L = sito.lunghezzaCm;
  const campateMin = Math.max(1, Math.ceil(L / Math.min(P.luceMaxCm, luceCm))), campateMax = Math.max(campateMin, Math.floor(L / P.luceMinCm));
  const vuota = { tipo, sito, pianoCm: sito.pianoMinCm, lunghezzaCm: L, legnoKg: 0, traviKg: 0, pietraKg: 0, giornate: 0, campateMin, campateMax, luceSaputaCm: Math.min(P.luceMaxCm, luceCm), giorniStimati: 0 };
  if (!sito.ok) return { ...vuota, ok: false, motivo: sito.blocchi[0].testo };
  const larg = P.larghezzeCm.includes(scelte.larghezzaCm!) ? scelte.larghezzaCm! : P.larghezzaCm;
  let progetto: ProgettoPonte, esito: EsitoPonte;
  if (scelte.campate !== undefined) {
    const n = Math.max(campateMin, Math.min(campateMax, scelte.campate | 0));
    progetto = progettoRegolare(sito, D, n, larg, tipo); esito = esitoTipo(progetto, D, tipo);
  } else {
    progetto = progettoRegolare(sito, D, campateMin, larg, tipo); esito = esitoTipo(progetto, D, tipo);
    for (let n = campateMin + 1; n <= campateMax && esito.ammesse.length < quanti; n++) {
      const p = progettoRegolare(sito, D, n, larg, tipo), e = esitoTipo(p, D, tipo);
      if (e.ammesse.length > esito.ammesse.length) { progetto = p; esito = e; }
    }
  }
  const pr = preventivoPonte(progetto, sito, D);
  const travi = pr.materialiKg.travi ?? 0, Q = P.squadratura;
  const out: PropostaPonte = { ...vuota, ok: true, progetto, esito, preventivo: pr, legnoKg: (pr.materialiKg.legnoDuro ?? 0) + travi * Q.legnaPerKg, traviKg: travi, pietraKg: pr.materialiKg.pietra ?? 0, giornate: pr.giornateTotali + (travi / 1000) * Q.giornatePerTonnellata };
  if (esito.classi.aPiedi.verdetto === "nonRegge") { out.ok = false; out.motivo = `non regge nemmeno chi è a piedi: ${esito.classi.aPiedi.causa}`; }
  return out;
}

// ---------------------------------------------------------------- lavoro di un cantiere sul fiume (ponti e chiatte)

const raccoltaPietra = (e: Economia) => e.dati.lavoro.cantieri?.raccoltaKgGiornata?.pietra ?? 200;
/** legna che non si tocca: la riserva delle famiglie */
const riservaLegna = (e: Economia) => (e.filiera?.dati.riservaLegnaKgFamiglia ?? 0) * e.famiglie.length;

/** giornate-uomo che mancano: fasi, pietra da raccogliere, travi da squadrare */
export function restaCantiere(P: ProgettoPontiDati, e: Economia, pr: Preventivo, s: StatoCantiere, pila?: Pila): number {
  let r = -s.giornateFase, pietra = -(s.arrivati.pietra ?? 0) - (pila?.pietra ?? 0) + (pila?.raccolta ?? 0), travi = -(s.arrivati.travi ?? 0) - (pila?.travi ?? 0);
  for (let k = s.fase; k < pr.fasi.length; k++) { r += pr.fasi[k].giornate; pietra += pr.fasi[k].materiali.pietra ?? 0; travi += pr.fasi[k].materiali.travi ?? 0; }
  return Math.max(0, r) + Math.max(0, travi - e.materialePronto("travi")) / (1000 / P.squadratura.giornatePerTonnellata) + Math.max(0, pietra - e.materialePronto("pietra")) / raccoltaPietra(e);
}
/** meno di mezza tonnellata di legna oltre la riserva delle famiglie: oggi non si lavora */
export function mancaLegno(P: ProgettoPontiDati, e: Economia, f: FaseCantiere, s: StatoCantiere): string | null {
  const libera = e.granaio.legna - riservaLegna(e), manca = (f.materiali.legnoDuro ?? 0) - (s.arrivati.legnoDuro ?? 0);
  const travi = (f.materiali.travi ?? 0) - (s.arrivati.travi ?? 0) - e.materialePronto("travi");
  if (travi > 0 && libera < Math.min(travi * P.squadratura.legnaPerKg, 500)) return "mancano travi, e legna per squadrarle oltre la riserva delle famiglie";
  return manca > 0 && libera < Math.min(manca, 500) ? "manca legna oltre la riserva delle famiglie" : null;
}
/** Una giornata di lavoro: materiali, travi squadrate sul posto, avanzamento della fase, esperienza. */
export function giornataCantiere(P: ProgettoPontiDati, e: Economia, q: Posto, pr: Preventivo, s: StatoCantiere, mestiere: string, giornoAnno: number, pila?: Pila) {
  const c = q.cantiere!, f = pr.fasi[s.fase], riserva = riservaLegna(e), Q = P.squadratura, traviGiornata = 1000 / Q.giornatePerTonnellata;
  e.guidaCantiere(q, mestiere); // chi guida la giornata: il mestiere della fase con cui comincia
  const g0 = Math.min(c.credito, c.perGiorno);
  let g = g0; c.credito -= g;
  const portati: MaterialiKg = {}, legno = (f?.materiali.legnoDuro ?? 0) - (s.arrivati.legnoDuro ?? 0);
  // con il piazzale si adopera solo quello che è arrivato lì; senza, il legno esce dalla scorta comune
  if (legno > 0) { const da = Math.min(legno, pila ? pila.legnoDuro : Math.max(0, Math.floor(e.granaio.legna - riserva))); if (pila) pila.legnoDuro -= da; else e.granaio.legna -= da; portati.legnoDuro = da; }
  let pietra = (f?.materiali.pietra ?? 0) - (s.arrivati.pietra ?? 0);
  if (pietra > 0) {
    const da = pila ? Math.min(pila.pietra - (pila.raccolta ?? 0), pietra) : e.prendiMateriale("pietra", pietra); if (pila) pila.pietra -= da; pietra -= da;
    const kg = Math.min(pietra, g * raccoltaPietra(e), pila ? pila.raccolta ?? 0 : Infinity); if (pila && kg > 0) { pila.raccolta! -= kg; pila.pietra -= kg; } g -= kg / raccoltaPietra(e); portati.pietra = da + kg;
  }
  let travi = (f?.materiali.travi ?? 0) - (s.arrivati.travi ?? 0);
  if (travi > 0) {
    // prima quelle della bottega; le altre le squadra il cantiere, con la legna comune oltre la riserva (kg interi)
    const da = pila ? Math.min(travi, pila.travi) : e.prendiMateriale("travi", Math.min(travi, Math.floor(e.materialePronto("travi")))); if (pila) pila.travi -= da; travi -= da;
    const kg = Math.min(travi, Math.floor(g * traviGiornata), Math.floor((pila ? pila.legnoDuro : Math.max(0, e.granaio.legna - riserva)) / Q.legnaPerKg));
    if (pila) pila.legnoDuro -= Math.ceil(kg * Q.legnaPerKg); else e.granaio.legna -= Math.ceil(kg * Q.legnaPerKg); g -= kg / traviGiornata; portati.travi = da + kg;
  }
  const r = avanza(pr, s, g, portati, { giorno: giornoAnno, giorni: 1 });
  if (c.perGiorno > 0) e.pratica(q, (g0 - g + r.giornateUsate) / c.perGiorno);
  if (!r.finito) c.credito += g - r.giornateUsate;
  return r;
}

// ---------------------------------------------------------------- ponti nel mondo

export interface Ponte {
  id: number;
  /** a = riva da cui parte il cantiere (quella del villaggio), b = riva di arrivo */
  a: Cella; b: Cella;
  pianoCm: number; lunghezzaCm: number;
  progetto: ProgettoPonte;
  /** rampe alle due rive (cm) */
  rampeCm: [number, number];
  cantiere: StatoCantiere | null;
  /** assente = ponte su pali (anche nei salvataggi vecchi) */ tipo?: string;
  /** piano tolto: non si passa finché non si rimette */ smontato?: boolean;
  /** solo col cantiere aperto, dalla versione 79: dove si ammucchia, che cosa c'è, chi sta arrivando. Assenti = cantiere di prima */
  piazza?: Cella; pila?: Pila; viaggi?: ViaggioCantiere[]; nViaggio?: number;
}

/** Quello che serve del World (evita un import circolare). */
export interface MondoPerPonti {
  tick: number; economia: Economia | null;
  registro: { tick: number; testo: string }[];
  sito(): ContestoSito;
  /** la riva si raggiunge a piedi dal villaggio (anche passando da altri ponti)? */
  raggiunta(c: Cella): boolean;
  distanzaM(c: Cella): number;
  /** metri dalla casa più vicina */
  casaM?(c: Cella): number;
  /** posto asciutto e libero accanto alla riva di partenza, per ammucchiare i materiali */
  piazzale?(a: Cella, b: Cella, largM: number, rampaM: number): Cella;
  /** ponti e chiatte che ci sono già */
  altri?(): { a: Cella; b: Cella }[];
}

export interface PonteInfo {
  id: number; a: Cella; b: Cella; pianoCm: number; lunghezzaCm: number; larghezzaCm: number;
  campateCm: number[]; file: { altezzaCm: number; infissoCm: number; pali: number; diametroCm: number; acquaCm: number }[];
  travi: { numero: number; diametroCm: number }; rampeCm: [number, number];
  /** quanto è fatto di ogni pezzo, 0..1 (partiPonte) */
  fatto: number[];
  parti: Parte[];
  /** cantiere vivo: piazzale, materiali e tappe (0..1) */
  cant: { piazza: Cella; pila: Pila; inViaggio: { m: MerceCantiere; kg: number; da: string; mezzo: MezzoCantiere }[]; serveLegnoKg: number; tappe: { nome: string; q: number }[] } | null;
  aperto: boolean; ammesse: Classe[];
  tipo: string; nome: string; smontabile: boolean; smontato: boolean; puntoni: { diametroCm: number; scesaCm: number } | null;
  posto: number | null; fase: string; quota: number; fermo: string[];
}

const ASPETTA = "si aspettano i tronchi in arrivo", ASPETTA_PIETRE = "si aspettano le pietre in arrivo";

export class PontiMondo {
  lista: Ponte[] = [];
  next = 1;
  prev = new Map<number, Preventivo>();
  posto = new Map<number, number>();
  /** perché il cantiere è fermo oggi (non entra nello stato) */
  fermo = new Map<number, string[]>();
  /** cambia quando si apre o si toglie un ponte: percorsi e distanze si rifanno (non entra nello stato) */
  versione = 0;
  constructor(public dati: PontiDati) {}

  /** finiti e col piano al suo posto: ci si passa */
  aperti(): Ponte[] { return this.lista.filter((p) => !p.cantiere && !p.smontato); }
  finiti(): Ponte[] { return this.lista.filter((p) => !p.cantiere); }

  /** Toglie o rimette il piano di un ponte smontabile. Restituisce il motivo del rifiuto, o null. */
  piano(w: Pick<MondoPerPonti, "tick" | "registro">, id: number, togli: boolean, occupato = false): string | null {
    const p = this.lista.find((q) => q.id === id), T = p && tipoDi(this.dati, p.tipo);
    const no = !p || p.cantiere ? "il ponte non è finito" : !T?.smontabile ? "questo ponte non si smonta" : !!p.smontato === togli ? (togli ? "il piano è già tolto" : "il piano è già al suo posto") : togli && occupato ? "sta passando una carovana" : null;
    if (no) { w.registro.push({ tick: w.tick, testo: `ponte: ${no}` }); return no; }
    if (togli) p!.smontato = true; else delete p!.smontato;
    this.versione++;
    w.registro.push({ tick: w.tick, testo: togli ? "piano del ponte tolto: il Tevere qui è chiuso" : "piano del ponte rimesso: si passa di nuovo" });
    return null;
  }

  /** Proposta per il giocatore, con i controlli del mondo. La riva raggiungibile dal villaggio diventa la prima. */
  prova(w: MondoPerPonti, a: Cella, b: Cella, scelte: SceltePonte = {}): PropostaPonte & { a: Cella; b: Cella } {
    const c = w.sito(), dentro = (q: Cella) => q.every((v) => Number.isInteger(v) && v >= 0 && v < c.size);
    if (dentro(a) && dentro(b) && !w.raggiunta(a) && w.raggiunta(b)) [a, b] = [b, a];
    const T = tipoDi(this.dati, scelte.tipo), P = datiTipo(this.dati, scelte.tipo).progetto, e = w.economia, bravura = e?.migliore(P.campateEsperienza.mestiere) ?? 0;
    const r = { ...proponiPonte(c, this.dati, a, b, scelte, luceSaputaCm(P, bravura)), a, b };
    if (e && r.preventivo && r.progetto) {
      const parti = partiDi(r.progetto, this.dati), rende = new Map<string, number>(), al = P.lavoratori * e.dati.lavoro.giorniLavoroPerAdulto;
      let g = 0, pronte = e.materialePronto("travi"); // quelle già squadrate in bottega non si rifanno
      r.preventivo.fasi.forEach((f, k) => {
        const m = this.mestiere(parti[k]); if (!rende.has(m)) rende.set(m, e.resaMigliori(m, P.lavoratori));
        const daSquadrare = Math.max(0, (f.materiali.travi ?? 0) - pronte); pronte = Math.max(0, pronte - (f.materiali.travi ?? 0));
        g += (f.giornate + daSquadrare / this.traviGiornata() + (f.materiali.pietra ?? 0) / raccoltaPietra(e)) / (al * rende.get(m)!);
      });
      r.giorniStimati = Math.ceil(g);
    }
    if (!r.ok) return r;
    const no = (motivo: string) => ({ ...r, ok: false, motivo });
    if (T && bravura < T.esperienza) return no(`non lo sapete ancora fare: ai carpentieri serve esperienza ${T.esperienza} su 100, la famiglia più brava ha ${Math.floor(bravura)}`);
    if (!w.economia?.dati.lavoro.cantieri) return no("in questo mondo non ci sono persone per costruire");
    if (!w.raggiunta(a)) return no("nessuna delle due rive si raggiunge dal villaggio");
    const m = c.cellCm / 100;
    for (const p of w.altri?.() ?? this.lista) if (distanzaSegmenti(a, b, p.a, p.b) * m < this.dati.progetto.distanzaPontiM) return no("c'è già un ponte o una chiatta qui vicino");
    return r;
  }

  posa(w: MondoPerPonti, a0: Cella, b0: Cella, scelte: SceltePonte = {}): PropostaPonte {
    const r = this.prova(w, a0, b0, scelte);
    if (!r.ok) { w.registro.push({ tick: w.tick, testo: `ponte: non si può costruire qui (${r.motivo})` }); return r; }
    const e = w.economia!, p: Ponte = { id: this.next++, a: r.a, b: r.b, pianoCm: r.pianoCm, lunghezzaCm: r.lunghezzaCm, progetto: r.progetto!,
      rampeCm: [r.sito.rive![0].rampaCm, r.sito.rive![1].rampaCm], cantiere: { fase: 0, giornateFase: 0, arrivati: {} }, ...(r.tipo !== TIPO_BASE ? { tipo: r.tipo } : {}),
      ...(this.dati.cantiere && w.piazzale ? { piazza: w.piazzale(r.a, r.b, r.progetto!.larghezzaCm / 100, r.sito.rive![0].rampaCm / 100), pila: { legnoDuro: 0, travi: 0, pietra: 0 }, viaggi: [], nViaggio: 0 } : {}) };
    this.lista.push(p); this.prev.set(p.id, r.preventivo!);
    const q = e.creaPosto("cantiere", 0, this.dati.progetto.lavoratori, undefined, 1), S = w.sito().size, lim = (v: number) => Math.max(0, Math.min(S, v));
    const [x, y] = p.a; q.zona = [[lim(x - 5), lim(y - 5)], [lim(x + 6), lim(y - 5)], [lim(x + 6), lim(y + 6)], [lim(x - 5), lim(y + 6)]];
    q.distanzaM = w.distanzaM(p.a);
    this.posto.set(p.id, q.id);
    q.cantiere!.restaGiornate = this.resta(p, e);
    w.registro.push({ tick: w.tick, testo: `cantiere ${q.id}: ponte di ${Math.round(p.lunghezzaCm / 100)} m, ${p.progetto.campateCm.length} campate — ${Math.ceil(r.giornate)} giornate, ${Math.round(r.legnoKg / 1000)} t di legno` });
    return r;
  }

  private mestiere(q: Parte): string { return this.dati.progetto.mestieri[q.tipo] ?? this.dati.cantiere?.mestieri[q.tipo] ?? "costruttore"; }
  /** kg di travi squadrati in una giornata-uomo */
  private traviGiornata() { return 1000 / this.dati.progetto.squadratura.giornatePerTonnellata; }
  /** kg di travi che i cantieri aperti aspettano ancora */
  traviMancanti(): number {
    let kg = 0;
    for (const p of this.lista) {
      const s = p.cantiere, pr = this.prev.get(p.id); if (!s || !pr) continue;
      for (let k = s.fase; k < pr.fasi.length; k++) kg += pr.fasi[k].materiali.travi ?? 0;
      kg -= (s.arrivati.travi ?? 0) + (p.pila?.travi ?? 0) + (p.viaggi ?? []).reduce((t, v) => t + (v.m === "travi" ? v.kg : 0), 0);
    }
    return Math.max(0, kg);
  }
  private resta(p: Ponte, e: Economia): number {
    const s = p.cantiere, pr = this.prev.get(p.id); if (!s || !pr) return 0;
    return restaCantiere(this.dati.progetto, e, pr, s, p.pila);
  }

  /** Un giorno di lavoro su tutti i ponti. Il legno esce dalla legna comune, ma mai dalla riserva delle famiglie. */
  giorno(w: MondoPerPonti, giornoAnno: number): void {
    const e = w.economia; if (!e) return;
    for (const p of [...this.lista]) {
      const s = p.cantiere, pr = this.prev.get(p.id), pid = this.posto.get(p.id), q = pid !== undefined ? e.posti.find((x) => x.id === pid) : undefined;
      if (!s || !pr || !q?.cantiere) continue;
      const c = q.cantiere;
      // fermi (fiume alto, legna finita): nessuno resta ad aspettare, vanno a lavorare altrove finché non si può riprendere
      const motivo = this.motivoFermo(p, e, giornoAnno);
      if (motivo === ASPETTA || motivo === ASPETTA_PIETRE) { this.fermo.set(p.id, [motivo]); c.credito = 0; continue; } // i tronchi sono per strada: la squadra resta, li porta lei
      if (motivo) { this.fermo.set(p.id, [motivo]); c.credito = 0; c.perGiorno = 0; c.restaGiornate = 0; continue; }
      const r = giornataCantiere(this.dati.progetto, e, q, pr, s, this.mestiere(this.parti(p)[s.fase]), giornoAnno, p.pila);
      p.cantiere = r.stato;
      this.fermo.delete(p.id);
      if (r.finito) {
        this.sgombera(p, e); p.cantiere = null; this.prev.delete(p.id); this.posto.delete(p.id); this.versione++;
        e.chiudiPosto(q.id); e.pulisciDiretti();
        w.registro.push({ tick: w.tick, testo: `ponte finito e collaudato: ${Math.round(p.lunghezzaCm / 100)} m, passano ${this.nomiAmmesse(p)}` });
      } else c.restaGiornate = this.resta(p, e);
    }
  }
  /** perché oggi non si può lavorare: stagione, oppure meno di mezza tonnellata di legna oltre la riserva delle famiglie */
  private motivoFermo(p: Ponte, e: Economia, giorno: number): string | null {
    const f = this.prev.get(p.id)!.fasi[p.cantiere!.fase]; if (!f) return null;
    if (f.vietata && (f.vietata[0] <= f.vietata[1] ? giorno >= f.vietata[0] && giorno <= f.vietata[1] : giorno >= f.vietata[0] || giorno <= f.vietata[1])) return "il fiume è alto, si aspetta la primavera per i pali";
    return p.pila ? this.mancaSulPiazzale(p, e, f) : mancaLegno(this.dati.progetto, e, f, p.cantiere!);
  }

  /** parti del ponte: quelle fini, tranne per i cantieri aperti prima della versione 79 */
  parti(p: Ponte): Parte[] { return partiDi(p.progetto, this.dati, !!this.dati.cantiere && (!p.cantiere || !!p.pila)); }
  /** quanto manca ancora sul piazzale, viaggi compresi: legno per tutte le fasi che restano (travi da squadrare comprese), travi e pietra già pronte in magazzino */
  fabbisogno(p: Ponte, e: Economia): Pila {
    const s = p.cantiere, pr = this.prev.get(p.id), out: Pila = { legnoDuro: 0, travi: 0, pietra: 0 }; if (!s || !pr || !p.pila) return out;
    const c: Pila = { legnoDuro: 0, travi: 0, pietra: 0 };
    for (let k = s.fase; k < pr.fasi.length; k++) for (const m of ["legnoDuro", "travi", "pietra"] as const) c[m] += pr.fasi[k].materiali[m] ?? 0;
    const ce = (m: MerceCantiere) => (s.arrivati[m] ?? 0) + p.pila![m] + p.viaggi!.reduce((t, v) => t + (v.m === m ? v.kg : 0), 0);
    out.travi = Math.min(Math.max(0, c.travi - ce("travi")), Math.floor(e.materialePronto("travi")));
    out.pietra = Math.min(Math.max(0, c.pietra - ce("pietra")), Math.floor(e.materialePronto("pietra")));
    out.raccolta = Math.max(0, Math.ceil(c.pietra - ce("pietra") - out.pietra - 1e-6)); // questa si va a prendere alla roccia
    // le travi che nessuna bottega ha pronte si squadrano sul piazzale, dai tronchi
    out.legnoDuro = Math.max(0, Math.ceil(c.legnoDuro + Math.max(0, c.travi - ce("travi") - out.travi) * this.dati.progetto.squadratura.legnaPerKg - ce("legnoDuro")));
    return out;
  }
  private mancaSulPiazzale(p: Ponte, e: Economia, f: FaseCantiere): string | null {
    if ((f.materiali.pietra ?? 0) - (p.cantiere!.arrivati.pietra ?? 0) > 1 && p.pila!.pietra < 1) return ASPETTA_PIETRE;
    const s = p.cantiere!, Q = this.dati.progetto.squadratura.legnaPerKg, travi = Math.max(0, (f.materiali.travi ?? 0) - (s.arrivati.travi ?? 0) - p.pila!.travi);
    const serve = Math.max(0, (f.materiali.legnoDuro ?? 0) - (s.arrivati.legnoDuro ?? 0)) + travi * Q;
    if (serve <= 0 || p.pila!.legnoDuro >= Math.min(serve, 150)) return null;
    return p.viaggi!.some((v) => v.kg > 0) || e.granaio.legna - riservaLegna(e) >= 500 ? ASPETTA : travi > 0 ? "mancano travi, e legna per squadrarle oltre la riserva delle famiglie" : "manca legna oltre la riserva delle famiglie";
  }
  /** cantiere finito o chiuso: quello che resta sul piazzale e per strada torna in magazzino */
  private sgombera(p: Ponte, e: Economia) {
    if (!p.pila) return;
    const c: Pila = { ...p.pila }; for (const v of p.viaggi!) if (!v.raccolta) c[v.m] += v.kg;
    c.pietra = Math.max(0, Math.round(c.pietra - (c.raccolta ?? 0))); // i sassi raccolti restano sul posto
    e.granaio.legna += c.legnoDuro; if (e.filiera) for (const m of ["travi", "pietra"] as const) if (c[m] > 0) e.filiera.consegna(e, { [m]: c[m] });
    delete p.piazza; delete p.pila; delete p.viaggi; delete p.nViaggio;
  }
  /** a che punto è ogni tappa (0..1), pesata sulle giornate */
  private tappe(p: Ponte, fatto: number[]): { nome: string; q: number }[] {
    const parti = this.parti(p), pr = this.prev.get(p.id)!;
    return this.dati.cantiere!.tappe.flatMap((T) => {
      let tot = 0, si = 0; parti.forEach((q, k) => { if (T.parti.includes(q.tipo)) { tot += pr.fasi[k].giornate; si += pr.fasi[k].giornate * fatto[k]; } });
      return tot ? [{ nome: T.nome, q: Math.round((si / tot) * 1000) / 1000 }] : [];
    });
  }

  /** Il giocatore chiude il cantiere: il ponte non finito si smonta (i materiali messi in opera si perdono, quelli sul piazzale tornano). */
  chiudiPosto(postoId: number, e: Economia | null = null): boolean {
    for (const [id, p] of this.posto) if (p === postoId) {
      const x = this.lista.find((q) => q.id === id); if (x && e) this.sgombera(x, e);
      this.lista = this.lista.filter((x) => x.id !== id); this.prev.delete(id); this.posto.delete(id); this.fermo.delete(id); this.versione++;
      return true;
    }
    return false;
  }
  delPosto(postoId: number): Ponte | undefined { for (const [id, p] of this.posto) if (p === postoId) return this.lista.find((x) => x.id === id); return undefined; }

  esito(p: Ponte): EsitoPonte { return esitoTipo(p.progetto, this.dati, p.tipo); }
  nome(p: Ponte): string { return tipoDi(this.dati, p.tipo)?.nome ?? "Ponte di legno"; }
  nomiAmmesse(p: Ponte): string { return this.esito(p).ammesse.map((c) => this.dati.calcolo.carichi[c].nome).join(", ") || "nessuno"; }

  /** ponte sotto un punto della mappa (entro `m` metri dall'asse) */
  vicino(x: number, y: number, cellM: number, m = 4): Ponte | undefined {
    return this.lista.find((p) => distanzaPunto([x, y], p.a, p.b) * cellM <= Math.max(m, p.progetto.larghezzaCm / 200 + 1) || (!!p.piazza && Math.hypot(x - p.piazza[0], y - p.piazza[1]) * cellM <= 7));
  }

  info(): PonteInfo[] {
    return this.lista.map((p) => {
      const parti = this.parti(p), n = parti.length, s = p.cantiere, pr = this.prev.get(p.id), f = s && pr ? pr.fasi[s.fase] : undefined;
      const quota = s && f ? Math.min(1, s.giornateFase / Math.max(1e-9, f.giornate)) : 1, fatto = Array.from({ length: n }, (_, k) => (!s || k < s.fase ? 1 : k === s.fase ? quota : 0));
      return { id: p.id, a: p.a, b: p.b, pianoCm: p.pianoCm, lunghezzaCm: p.lunghezzaCm, larghezzaCm: p.progetto.larghezzaCm, campateCm: p.progetto.campateCm,
        file: p.progetto.file.map(({ altezzaCm, infissoCm, pali, diametroCm, acquaCm }) => ({ altezzaCm, infissoCm, pali, diametroCm, acquaCm: acquaCm ?? 0 })), travi: p.progetto.travi, rampeCm: p.rampeCm,
        fatto, parti,
        cant: s && p.pila && p.piazza && this.prev.has(p.id) ? { piazza: p.piazza, pila: { ...p.pila }, inViaggio: p.viaggi!.filter((v) => v.kg > 0).map(({ m, kg, da, mezzo }) => ({ m, kg, da, mezzo })), serveLegnoKg: pr!.fasi.slice(s.fase).reduce((t, q) => t + (q.materiali.legnoDuro ?? 0) + (q.materiali.travi ?? 0) * this.dati.progetto.squadratura.legnaPerKg, 0), tappe: this.tappe(p, fatto) } : null,
        aperto: !s && !p.smontato, tipo: p.tipo ?? TIPO_BASE, nome: this.nome(p), smontabile: !!tipoDi(this.dati, p.tipo)?.smontabile, smontato: !!p.smontato, puntoni: p.progetto.puntoni ?? null, ammesse: this.esito(p).ammesse, posto: this.posto.get(p.id) ?? null, fase: f?.nome ?? "", quota, fermo: this.fermo.get(p.id) ?? [] };
    });
  }

  // ---------- stato ----------
  impronta(): number[] {
    const v = [0xb21d6e, this.next, this.lista.length], n = (x: number) => Math.round(x * 1000);
    for (const p of this.lista) {
      const P = p.progetto;
      v.push(p.id, ...p.a, ...p.b, n(p.pianoCm), n(p.lunghezzaCm), P.larghezzaCm, P.campateCm.length, ...P.campateCm.map(n), P.travi.numero, ...p.rampeCm.map(n), this.posto.get(p.id) ?? 0);
      for (const f of P.file) v.push(f.pali, n(f.altezzaCm), f.infissoCm);
      if (p.tipo) { v.push(-3); for (const ch of p.tipo) v.push(ch.charCodeAt(0)); if (P.puntoni) v.push(P.puntoni.diametroCm, P.puntoni.scesaCm); }
      if (p.smontato) v.push(-4);
      if (p.pila) { v.push(-5, ...p.piazza!, n(p.pila.legnoDuro), n(p.pila.travi), n(p.pila.pietra), n(p.pila.raccolta ?? 0), p.nViaggio!); for (const x of p.viaggi!) v.push(x.n, x.m.length, n(x.kg), x.parte, x.arriva, x.torna); }
      const s = p.cantiere;
      if (s) { v.push(-1, s.fase, Math.round(s.giornateFase * 1e6), s.asciuga ?? 0); for (const m of MATERIALI) v.push(n(s.arrivati[m] ?? 0)); if (s.arrivati.travi) v.push(-2, n(s.arrivati.travi)); }
    }
    return v;
  }
  salva(): PontiSalvati {
    return { next: this.next, lista: this.lista.map((p) => ({ ...structuredClone(p), posto: this.posto.get(p.id) ?? null, ...(p.cantiere ? { prev: structuredClone(this.prev.get(p.id)!) } : {}) })) };
  }
  carica(s: PontiSalvati, size: number): void {
    const male = (t: string): never => { throw new Error(`Salvataggio danneggiato: ${t}`); };
    if (!s || !Array.isArray(s.lista) || !Number.isInteger(s.next)) male("ponti non validi");
    this.lista = []; this.prev.clear(); this.posto.clear(); this.fermo.clear(); this.next = s.next; this.versione++;
    const cella = (c: unknown): c is Cella => Array.isArray(c) && c.length === 2 && c.every((v) => Number.isInteger(v) && v >= 0 && v < size);
    for (const r of s.lista) {
      if (!Number.isInteger(r.id) || r.id >= s.next || !cella(r.a) || !cella(r.b) || !(r.pianoCm > 0) || !(r.lunghezzaCm > 0) || !Array.isArray(r.rampeCm) || r.rampeCm.length !== 2) male("ponte non valido");
      if (r.tipo !== undefined && !tipoDi(this.dati, r.tipo)) male(`tipo di ponte sconosciuto (${r.tipo})`);
      if (r.smontato && (r.cantiere || !tipoDi(this.dati, r.tipo)?.smontabile)) male("ponte smontato non valido");
      try { calcolaPonte(r.progetto, this.dati.calcolo); } catch { male("progetto del ponte non valido"); }
      if (r.pila && (!r.cantiere || !this.dati.cantiere || !cella(r.piazza) || !Array.isArray(r.viaggi) || !Number.isInteger(r.nViaggio) || !(["legnoDuro", "travi", "pietra"] as const).every((m) => r.pila![m] >= 0)
        || !r.viaggi.every((v) => v.kg >= 0 && ["legnoDuro", "travi", "pietra"].includes(v.m) && ["persona", "asino", "bue", "carro"].includes(v.mezzo) && [v.parte, v.arriva, v.torna, v.n].every(Number.isInteger) && Array.isArray(v.via) && v.via.length > 0))) male("piazzale del ponte non valido");
      const n = partiDi(r.progetto, this.dati, !!r.pila).length;
      if (r.cantiere && (!r.prev || !Array.isArray(r.prev.fasi) || r.prev.fasi.length !== n || !Number.isInteger(r.cantiere.fase) || r.cantiere.fase < 0 || r.cantiere.fase >= n || !Number.isInteger(r.posto))) male("cantiere del ponte non valido");
      this.lista.push({ id: r.id, a: [r.a[0], r.a[1]], b: [r.b[0], r.b[1]], pianoCm: r.pianoCm, lunghezzaCm: r.lunghezzaCm, progetto: structuredClone(r.progetto), rampeCm: [r.rampeCm[0], r.rampeCm[1]],
        cantiere: r.cantiere ? { fase: r.cantiere.fase, giornateFase: Number(r.cantiere.giornateFase) || 0, arrivati: { ...r.cantiere.arrivati }, ...(r.cantiere.asciuga ? { asciuga: r.cantiere.asciuga | 0 } : {}) } : null,
        ...(r.tipo !== undefined ? { tipo: r.tipo } : {}), ...(r.smontato ? { smontato: true } : {}),
        ...(r.pila ? { piazza: [r.piazza![0], r.piazza![1]] as Cella, pila: { ...r.pila }, viaggi: structuredClone(r.viaggi!), nViaggio: r.nViaggio } : {}) });
      if (r.cantiere) { this.prev.set(r.id, structuredClone(r.prev!)); this.posto.set(r.id, r.posto!); }
    }
  }
}
export interface PontiSalvati { next: number; lista: (Ponte & { posto: number | null; prev?: Preventivo })[] }

/** riassunto per il pannello: solo testo e numeri già pronti, l'interfaccia non calcola nulla */
export interface PonteScheda {
  ok: boolean; motivo?: string; a: Cella; b: Cella;
  lunghezzaM: number; larghezzaCm: number; campate: number; campateMin: number; campateMax: number; luceM: number;
  legnoKg: number; traviKg: number; pietraKg: number; giornate: number; mesiPali: string;
  /** giorni di calendario stimati, senza soste per legna o fiume */ giorniStimati: number;
  classi: { nome: string; verdetto: Verdetto; testo: string; causa: string }[];
  avvisi: string[];
  tipo: string; nome: string; descrizione: string; fonte: string;
  /** tutti i tipi, con quelli che il villaggio non sa ancora fare */ tipi: { id: string; nome: string; esperienza: number }[];
  larghezzeCm: number[];
  /** quante fasi di lavoro, e acqua più profonda dove si piantano i pali se serve la zattera (m) */ fasi: number; zatteraM: number | null;
  /** disegno in anteprima */ disegno?: PonteInfo;
}
export function schedaPonte(r: PropostaPonte & { a: Cella; b: Cella }, D0: PontiDati): PonteScheda {
  const T = tipoDi(D0, r.tipo), D = datiTipo(D0, r.tipo);
  const p = r.progetto, n = p?.campateCm.length ?? 0;
  return { fasi: r.preventivo?.fasi.length ?? 0, zatteraM: p && serveZattera(p, D0) ? Math.round(Math.max(...p.file.map((f) => f.acquaCm ?? 0)) / 10) / 10 : null, tipo: r.tipo, nome: T?.nome ?? "Ponte di legno", descrizione: T?.descrizione ?? "", fonte: T ? `${T.certezza} ${T.fonte}` : "", larghezzeCm: D.progetto.larghezzeCm,
    tipi: Object.entries(D0.tipi?.tipi ?? {}).map(([id, t]) => ({ id, nome: t.nome, esperienza: t.esperienza })),
    ok: r.ok, ...(r.motivo ? { motivo: r.motivo } : {}), a: r.a, b: r.b, lunghezzaM: Math.round(r.lunghezzaCm / 10) / 10, larghezzaCm: p?.larghezzaCm ?? 0, campate: n,
    campateMin: r.campateMin, campateMax: r.campateMax, luceM: n ? Math.round(r.lunghezzaCm / n / 10) / 10 : 0, legnoKg: r.legnoKg, traviKg: r.traviKg, pietraKg: r.pietraKg, giornate: Math.ceil(r.giornate), giorniStimati: r.giorniStimati, mesiPali: nomiMesi(r.sito.mesiPali),
    classi: r.esito ? CLASSI.map((c) => { const e = r.esito!.classi[c]; if (T && !T.passaggi.includes(c)) return { nome: D.calcolo.carichi[c].nome, verdetto: "nonRegge" as const, testo: "non passa", causa: "il piano è troppo stretto" }; return { nome: D.calcolo.carichi[c].nome, verdetto: e.verdetto, testo: NOME_VERDETTO[e.verdetto], causa: e.causa }; }) : [],
    avvisi: [...(p && serveZattera(p, D0) ? [`dove l'acqua è profonda (${(Math.round(Math.max(...p.file.map((f) => f.acquaCm ?? 0)) / 10) / 10).toLocaleString("it-IT")} m) i pali si battono da una zattera d'opera: la costruisce il cantiere`] : []), ...r.sito.avvisi.map((m) => m.testo),
      ...(n && r.luceSaputaCm < D.progetto.luceMaxCm ? [`senza carpentieri più esperti le campate arrivano a ${(Math.floor(r.luceSaputaCm / 10) / 10).toLocaleString("it-IT")} m: si impara costruendo in legno, fino a ${D.progetto.luceMaxCm / 100} m`] : [])],
    ...(p && r.sito.rive ? { disegno: { id: 0, a: r.a, b: r.b, pianoCm: r.pianoCm, lunghezzaCm: r.lunghezzaCm, larghezzaCm: p.larghezzaCm, campateCm: p.campateCm, file: p.file.map((f) => ({ ...f, acquaCm: f.acquaCm ?? 0 })), travi: p.travi, parti: partiDi(p, D0), cant: null,
      rampeCm: [r.sito.rive[0].rampaCm, r.sito.rive[1].rampaCm] as [number, number], fatto: partiDi(p, D0).map(() => 1), aperto: false, tipo: r.tipo, nome: T?.nome ?? "Ponte di legno", smontabile: !!T?.smontabile, smontato: false, puntoni: p.puntoni ?? null, ammesse: r.esito?.ammesse ?? [], posto: null, fase: "", quota: 1, fermo: [] } } : {}) };
}

// ---------------------------------------------------------------- geometria (celle)
function distanzaPunto(p: Cella, a: Cella, b: Cella): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  const ex = p[0] - a[0] - t * dx, ey = p[1] - a[1] - t * dy;
  return Math.sqrt(ex * ex + ey * ey);
}
export function distanzaSegmenti(a: Cella, b: Cella, c: Cella, d: Cella): number {
  const lato = (p: Cella, q: Cella, r: Cella) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (lato(a, b, c) * lato(a, b, d) < 0 && lato(c, d, a) * lato(c, d, b) < 0) return 0;
  return Math.min(distanzaPunto(a, c, d), distanzaPunto(b, c, d), distanzaPunto(c, a, b), distanzaPunto(d, a, b));
}

/**
 * Da che parte del fiume si sta: terre separate dall'alveo del Tevere, unite solo dai ponti aperti. L'alveo non cambia mai,
 * quindi le terre si calcolano una volta. Paludi e fossati non contano: si aggirano o si guadano.
 */
export class Sponde {
  private terra: Uint16Array;
  constructor(river: ArrayLike<number>, private size: number) {
    const S = size, T = (this.terra = new Uint16Array(S * S)), pila: number[] = [];
    let id = 0;
    for (let s = 0; s < T.length; s++) {
      if (T[s] || river[s]) continue;
      id = Math.min(65535, id + 1); T[s] = id; pila.push(s);
      while (pila.length) {
        const i = pila.pop()!, x = i % S;
        if (x > 0 && !T[i - 1] && !river[i - 1]) { T[i - 1] = id; pila.push(i - 1); }
        if (x < S - 1 && !T[i + 1] && !river[i + 1]) { T[i + 1] = id; pila.push(i + 1); }
        if (i >= S && !T[i - S] && !river[i - S]) { T[i - S] = id; pila.push(i - S); }
        if (i + S < T.length && !T[i + S] && !river[i + S]) { T[i + S] = id; pila.push(i + S); }
      }
    }
  }
  /** terra di una cella; 0 = nel fiume o fuori mappa */
  di(c: Cella): number { return c[0] >= 0 && c[1] >= 0 && c[0] < this.size && c[1] < this.size ? this.terra[c[1] * this.size + c[0]] : 0; }
  diCella(i: number): number { return this.terra[i]; }
  /** la terra più grande dopo quella data: la riva di fronte */
  diFronte(casa: number): number {
    const n = new Uint32Array(65536); for (const t of this.terra) n[t]++;
    let k = 0; for (let t = 1; t < n.length; t++) if (t !== casa && n[t] > (k ? n[k] : 0)) k = t;
    return k;
  }
  /** cammino più corto (in celle, linea d'aria fra una riva e l'altra) passando da ponti e chiatte; null = non ci si arriva.
   *  passi = le rive toccate, nell'ordine: imbarco, sbarco, imbarco… */
  cammino<T extends { a: Cella; b: Cella; extra?: number }>(da: Cella, a: Cella, ponti: T[]): { celle: number; ultimo: T | null; uscita: Cella | null; passi: Cella[] } | null {
    const T0 = this.di(da), T1 = this.di(a), d = (p: Cella, q: Cella) => Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2);
    if (!T0 || !T1) return null;
    if (T0 === T1) return { celle: d(da, a), ultimo: null, uscita: null, passi: [] };
    let best: { celle: number; ultimo: T; uscita: Cella; passi: Cella[] } | null = null;
    const vai = (qui: Cella, fatti: number, usati: number, passi: Cella[]) => {
      const t = this.di(qui);
      ponti.forEach((p, k) => {
        if (usati & (1 << k) || k > 30) return;
        for (const [x, y] of [[p.a, p.b], [p.b, p.a]] as const) if (this.di(x) === t && this.di(y) !== t) {
          const c = fatti + d(qui, x) + d(x, y) + (p.extra ?? 0), via = [...passi, x, y];
          if (this.di(y) === T1) { const tot = c + d(y, a); if (!best || tot < best.celle) best = { celle: tot, ultimo: p, uscita: y, passi: via }; }
          else vai(y, c, usati | (1 << k), via);
        }
      });
    };
    vai(da, 0, 0, []);
    return best;
  }
}
