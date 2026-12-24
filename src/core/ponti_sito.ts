// Analisi del luogo di un ponte (BB-001, modulo BB-03): cosa c'è fra due punti scelti dal giocatore.
// Funzioni pure, senza World e senza grafica: leggono il terreno e non cambiano nulla.
// Non dice se il ponte regge (sarà il solver, BB-02): dice com'è il posto e se ha senso costruirci.
//
// Limiti dichiarati: si guarda la linea fra i due punti, larga una cella; il suolo è solo quello in superficie;
// il gioco non ha la corrente del fiume, quindi non c'è erosione e non ci sono piene fuori calendario.
import { SOIL } from "./base";
import { lineCells } from "./works";

export type Suolo = (typeof SOIL)[number];

export interface SitoPontiDati {
  lunghezzaMaxM: number; francoCm: number; rampaPendenza: number;
  acquaMinMm: number; scavoMinCm: number; rivaVicinaM: number;
  /** i pali nel fiume si piantano solo nei mesi col livello fino a questa quota (cm) */
  livelloMaxPaliCm: number;
  /** quanto si pianta un palo (cm) per suolo; null = non si pianta, serve pietra */
  pali: Record<Suolo, number | null>;
}
export interface PontiDati { sito: SitoPontiDati; calcolo: import("./ponti_solver").CalcoloPontiDati }

/** Quello che l'analisi deve sapere del mondo. Array indicizzati y*size+x; y verso nord. */
export interface ContestoSito {
  size: number; cellCm: number;
  height: ArrayLike<number>; // quota attuale (cm)
  baseHeight: ArrayLike<number>; // quota naturale (cm)
  water: ArrayLike<number>; // mm
  soil: ArrayLike<number>; // indice in SOIL
  river: ArrayLike<number>; // 1 = alveo del Tevere
  /** livello del fiume per mese, gennaio..dicembre (cm) */
  livelliCm: readonly number[];
  opera?: ArrayLike<number>;
  edificio?: ArrayLike<number>;
}

/** da dove viene un dato: letto dal gioco, oppure valore provvisorio da mostrare come tale */
export type Provenienza = "DATO_GIOCO" | "IPOTESI_GAMEPLAY";

export type CodiceSito =
  | "fuoriMappa" | "stessoPunto" | "rivaBagnata" | "nienteDaAttraversare" | "troppoLungo" | "occupato" // bloccanti
  | "rivaAllagabile" | "rivaLontana" | "paliImpossibili" | "rampaLunga"; // avvisi

export interface MessaggioSito {
  codice: CodiceSito; testo: string;
  /** misura trovata e limite, nella stessa unità */
  valore?: number; soglia?: number; unita?: "m" | "cm";
  cella?: number;
}

/** tratto da scavalcare: fiume, altra acqua (palude, canale) o fossato asciutto */
export interface TrattoSito {
  tipo: "fiume" | "acqua" | "scavo";
  daCm: number; aCm: number; larghezzaCm: number;
  fondoMinCm: number;
  /** pelo dell'acqua più alto dell'anno (fiume) o di adesso (altra acqua); null = asciutto */
  livelloMaxCm: number | null;
  /** profondità massima al livello più alto e, per il fiume, a quello più basso (cm) */
  profonditaMaxCm: number; profonditaMagraCm: number;
  suoli: Suolo[];
  /** palo da piantare nel suolo più difficile del tratto (cm); null = almeno una parte non lo permette */
  paloCm: number | null;
}

export interface RivaSito {
  cella: number; quotaCm: number; suolo: Suolo;
  /** distanza dalla sponda del primo ostacolo (cm) */
  dallaSpondaCm: number;
  /** mesi (0 = gennaio) in cui il fiume arriva più in alto della riva */
  mesiAllagata: number[];
  /** dislivello fra piano e riva (cm, 0 se la riva è più alta) e rampa che serve (cm) */
  dislivelloCm: number; rampaCm: number;
}

export interface PuntoProfilo { cella: number; distCm: number; quotaCm: number; livelloMaxCm: number | null; suolo: Suolo }

export interface RapportoSito {
  ok: boolean;
  /** motivi che impediscono di costruire (vuoto se ok) e cose da sapere */
  blocchi: MessaggioSito[]; avvisi: MessaggioSito[];
  lunghezzaCm: number;
  profilo: PuntoProfilo[];
  tratti: TrattoSito[];
  rive: [RivaSito, RivaSito] | null;
  /** quota minima del piano: sopra ogni livello massimo più il franco, e mai sotto i fossati asciutti da scavalcare */
  pianoMinCm: number;
  /** mesi (0 = gennaio) in cui si possono piantare pali; tutti se il fiume non c'entra */
  mesiPali: number[];
  provenienza: Record<"quote" | "livelli" | "suolo" | "pali" | "franco", Provenienza>;
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const TUTTI = MESI.map((_, k) => k);
const metri = (cm: number) => (Math.round(cm / 10) / 10).toString().replace(".", ",");

/** "novembre-aprile" per mesi di fila anche a cavallo dell'anno, altrimenti l'elenco */
export function nomiMesi(mesi: number[]): string {
  if (mesi.length === 0) return "mai";
  if (mesi.length >= 12) return "tutto l'anno";
  const c = new Set(mesi), inizi = mesi.filter((m) => !c.has((m + 11) % 12)).sort((a, b) => a - b);
  return inizi.map((a) => {
    let b = a; while (c.has((b + 1) % 12)) b = (b + 1) % 12;
    return a === b ? MESI[a] : `${MESI[a]}-${MESI[b]}`;
  }).join(", ");
}

/** Contesto preso dal mondo di gioco (struttura e non import di World, per evitare un giro di import). */
export function contestoSito(w: {
  size: number; cellCm: number; height: Int32Array; water: Uint16Array; soil: Uint8Array; opera: Uint8Array;
  base: { height: ArrayLike<number> }; waterSim: { river: Uint8Array }; era: { acqua: { livelloTevereCm: number[] } };
  edifici?: { cella: Int32Array } | null;
}): ContestoSito {
  return { size: w.size, cellCm: w.cellCm, height: w.height, baseHeight: w.base.height, water: w.water, soil: w.soil,
    river: w.waterSim.river, livelliCm: w.era.acqua.livelloTevereCm, opera: w.opera, ...(w.edifici ? { edificio: w.edifici.cella } : {}) };
}

/** Legge il luogo fra due celle [x, y]. I punti restano dove li mette il giocatore: nessuno spostamento automatico. */
export function analizzaSito(c: ContestoSito, D: SitoPontiDati, a: [number, number], b: [number, number]): RapportoSito {
  const S = c.size, blocchi: MessaggioSito[] = [], avvisi: MessaggioSito[] = [];
  const out: RapportoSito = { ok: false, blocchi, avvisi, lunghezzaCm: 0, profilo: [], tratti: [], rive: null, pianoMinCm: 0, mesiPali: TUTTI.slice(),
    provenienza: { quote: "DATO_GIOCO", livelli: "DATO_GIOCO", suolo: "DATO_GIOCO", pali: "IPOTESI_GAMEPLAY", franco: "IPOTESI_GAMEPLAY" } };
  const dentro = ([x, y]: [number, number]) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < S && y < S;
  if (!dentro(a) || !dentro(b)) { blocchi.push({ codice: "fuoriMappa", testo: "uno dei due punti è fuori dalla mappa" }); return out; }
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) { blocchi.push({ codice: "stessoPunto", testo: "servono due punti diversi, uno per riva" }); return out; }
  // Math.sqrt è esatta su ogni dispositivo (Math.hypot no)
  const lungo = Math.round(Math.sqrt(dx * dx + dy * dy) * c.cellCm);
  out.lunghezzaCm = lungo;
  if (lungo > D.lunghezzaMaxM * 100) {
    blocchi.push({ codice: "troppoLungo", testo: `troppo lungo: ${metri(lungo)} m, al massimo ${D.lunghezzaMaxM}`, valore: Math.round(lungo / 100), soglia: D.lunghezzaMaxM, unita: "m" });
    return out; // il profilo di una linea enorme non serve a nessuno
  }

  const linea = lineCells([a, b], S), n = linea.length;
  const dist = (k: number) => Math.round((k * lungo) / (n - 1));
  const suolo = (i: number): Suolo => SOIL[c.soil[i]] ?? "alluvionale";
  const livMax = Math.max(...c.livelliCm), livMin = Math.min(...c.livelliCm);

  // che cosa c'è da scavalcare in ogni punto: 0 terra, 1 fiume, 2 altra acqua, 3 fossato asciutto
  const tipo = linea.map((i) => c.river[i] ? 1 : c.water[i] >= D.acquaMinMm ? 2 : c.baseHeight[i] - c.height[i] >= D.scavoMinCm ? 3 : 0);
  // golena: ciò che segue il livello del fiume. Terra attaccata all'alveo e più bassa del livello massimo, e acqua ai
  // bordi dell'alveo (all'avvio della partita non si è ancora assestata: la sua quota di oggi non conta)
  const golena = new Uint8Array(n);
  const allaga = (da: number, a: number, passo: number) => {
    let vicino = false;
    for (let k = da; k !== a; k += passo) {
      if (tipo[k] === 1) vicino = true;
      else if (vicino && (tipo[k] === 2 || c.height[linea[k]] < livMax)) golena[k] = 1;
      else vicino = false;
    }
  };
  allaga(0, n, 1); allaga(n - 1, -1, -1);

  const pelo = (k: number): number | null => {
    const i = linea[k];
    if (tipo[k] === 1 || golena[k]) return livMax;
    return c.water[i] >= D.acquaMinMm ? c.height[i] + Math.ceil(c.water[i] / 10) : null;
  };
  out.profilo = linea.map((i, k) => ({ cella: i, distCm: dist(k), quotaCm: c.height[i], livelloMaxCm: pelo(k), suolo: suolo(i) }));

  // tratti: ostacoli di fila; se dentro c'è il fiume il tratto è fiume (sponde bagnate comprese)
  for (let k = 0; k < n; k++) {
    if (!tipo[k]) continue;
    let f = k; while (f + 1 < n && tipo[f + 1]) f++;
    const gruppo = out.profilo.slice(k, f + 1), tipi = tipo.slice(k, f + 1);
    const T: TrattoSito["tipo"] = tipi.includes(1) ? "fiume" : tipi.includes(2) ? "acqua" : "scavo";
    const peli = gruppo.map((p) => p.livelloMaxCm).filter((v): v is number => v !== null);
    const fondo = Math.min(...gruppo.map((p) => p.quotaCm)), alto = peli.length ? Math.max(...peli) : null;
    const suoli = [...new Set(gruppo.map((p) => p.suolo))], pali = suoli.map((s) => D.pali[s]);
    // il tratto comincia a metà fra l'ultima cella asciutta e la prima da scavalcare
    const da = k === 0 ? 0 : Math.round((dist(k - 1) + dist(k)) / 2), a2 = f === n - 1 ? lungo : Math.round((dist(f) + dist(f + 1)) / 2);
    out.tratti.push({ tipo: T, daCm: da, aCm: a2, larghezzaCm: a2 - da, fondoMinCm: fondo, livelloMaxCm: alto,
      profonditaMaxCm: alto === null ? 0 : alto - fondo,
      profonditaMagraCm: T === "fiume" ? Math.max(0, livMin - fondo) : alto === null ? 0 : alto - fondo,
      suoli, paloCm: pali.includes(null) ? null : Math.max(...(pali as number[])) });
    k = f;
  }

  if (tipo[0] || tipo[n - 1]) {
    const k = tipo[0] ? 0 : n - 1;
    blocchi.push({ codice: "rivaBagnata", testo: tipo[k] === 3 ? "un'estremità è dentro un fossato: serve terra ferma" : "un'estremità è in acqua: serve terra asciutta", cella: linea[k] });
  }
  if (!out.tratti.length) blocchi.push({ codice: "nienteDaAttraversare", testo: "fra i due punti non c'è acqua né un fossato da scavalcare" });
  for (const i of linea) {
    if (c.edificio && c.edificio[i] !== 0) { blocchi.push({ codice: "occupato", testo: "sulla linea c'è un edificio", cella: i }); break; }
    if (c.opera && c.opera[i] !== 0) { blocchi.push({ codice: "occupato", testo: "sulla linea c'è già un'opera (argine, palizzata, muro o botola)", cella: i }); break; }
  }

  const fiume = tipo.includes(1);
  const altiAcqua = out.profilo.map((p) => p.livelloMaxCm).filter((v): v is number => v !== null);
  // senza acqua il piano appoggia sul bordo più alto; con l'acqua sta sopra il livello massimo più il franco
  out.pianoMinCm = altiAcqua.length ? Math.max(...altiAcqua) + D.francoCm : Math.max(c.height[linea[0]], c.height[linea[n - 1]]);
  if (fiume) out.mesiPali = TUTTI.filter((m) => c.livelliCm[m] <= D.livelloMaxPaliCm);

  if (!tipo[0] && !tipo[n - 1] && out.tratti.length) {
    const riva = (k: number, sponda: number): RivaSito => {
      const i = linea[k], q = c.height[i], d = Math.max(0, out.pianoMinCm - q);
      return { cella: i, quotaCm: q, suolo: suolo(i), dallaSpondaCm: sponda, mesiAllagata: golena[k] ? TUTTI.filter((m) => c.livelliCm[m] > q) : [],
        dislivelloCm: d, rampaCm: d * D.rampaPendenza };
    };
    out.rive = [riva(0, out.tratti[0].daCm), riva(n - 1, lungo - out.tratti[out.tratti.length - 1].aCm)];
    for (const r of out.rive) {
      if (r.mesiAllagata.length) avvisi.push({ codice: "rivaAllagabile", testo: `una riva va sott'acqua (${nomiMesi(r.mesiAllagata)}): alzala di almeno ${metri(livMax - r.quotaCm)} m o scegli un punto più alto`,
        valore: r.quotaCm, soglia: livMax, unita: "cm", cella: r.cella });
      if (r.dallaSpondaCm > D.rivaVicinaM * 100) avvisi.push({ codice: "rivaLontana", testo: `un'estremità è a ${metri(r.dallaSpondaCm)} m dalla sponda: il ponte costa più del necessario`,
        valore: Math.round(r.dallaSpondaCm / 100), soglia: D.rivaVicinaM, unita: "m", cella: r.cella });
      if (r.rampaCm > D.rivaVicinaM * 100) avvisi.push({ codice: "rampaLunga", testo: `una riva è ${metri(r.dislivelloCm)} m più bassa del piano: serve una rampa di ${metri(r.rampaCm)} m`,
        valore: Math.round(r.rampaCm / 100), soglia: D.rivaVicinaM, unita: "m", cella: r.cella });
    }
  }
  for (const t of out.tratti) if (t.paloCm === null) avvisi.push({ codice: "paliImpossibili", testo: `i pali non si piantano (${t.suoli.filter((s) => D.pali[s] === null).join(", ")}): servono appoggi di pietra` });
  out.ok = blocchi.length === 0;
  return out;
}
