// Mestieri artigiani (età regia, elenco confermato dall'utente 2026-12-15).
// Funzioni pure, senza World e senza scheduler: le giornate-uomo arrivano da economy.ts (banco Palatino),
// la capanna della famiglia dal thread casa. Nessun numero di gioco è scritto qui: arrivano da data/mestieri/*.json.
//
// Tre livelli (DECISO utente 2026-12-11): 1 in casa (donne e anziani, nessun edificio), 2 specialista
// (posto di lavoro con edificio o zona), 3 bottega/collegio (ere successive, stessi dati con luogo "edificio").

export type MerciKg = Record<string, number>;
export type Chi = "uomini" | "donne" | "anziani";

export interface MerceDati { nome: string; unita: "kg" | "pezzi"; attrezzo?: boolean; /** gruppo del pannello Magazzini (gruppi) */ gruppo?: string }

export interface RicettaDati {
  nome: string;
  /** quantità consumate e prodotte per un lotto */
  ingressi: MerciKg; prodotti: MerciKg;
  /** giornate-uomo per un lotto, a efficienza 1 */
  giornate: number;
  /** giorni di attesa senza lavoro prima che il prodotto sia pronto (concia, asciugatura, carbonaia che cuoce) */
  attesaGiorni?: number;
  /** la materia si guasta (uva, olive): si lavora tutta e prima del resto, senza guardare l'obiettivo */
  subito?: boolean;
}

export type LuogoMestiere = { tipo: "casa" } | { tipo: "edificio"; edificio: string } | { tipo: "zona"; zona: string };

export interface VincoliPosto {
  /** il posto deve avere acqua (fiume, fosso, sorgente) entro questa distanza */
  acquaEntroM?: number;
  /** più in basso delle case e a valle lungo la corrente (scarichi) */
  aValleDelleCase?: boolean;
  /** distanza minima dalla capanna più vicina (fuoco, puzza) */
  distanzaCaseMinM?: number;
  /** suoli buoni per una cava (nomi di base.ts, SOIL): almeno metà del posto */
  suolo?: string[];
}

export interface MestiereDati {
  nome: string; livello: 1 | 2 | 3; chi: Chi[];
  luogo: LuogoMestiere;
  certezza: string;
  ricette: Record<string, RicettaDati>;
  vincoli?: VincoliPosto;
  inquinaAcqua?: "torbida" | "infetta";
  rischioFuocoAnno?: number;
  /** tecnologia dall'uso: il mestiere si apre dopo aver prodotto abbastanza con una ricetta "mestiere.ricetta" */
  sblocco?: { daRicetta: string; pezzi: number };
  /** cava: il materiale tolto abbassa davvero il fondo (trasporti.ts, scavo) */
  scava?: boolean;
  /** scorta che questo mestiere riempie, al posto dell'obiettivo del villaggio (cave e canneti) */
  scorta?: MerciKg;
  /** solo fabbro: punti di stato restituiti agli attrezzi per giornata, con il loro consumo */
  riparazione?: { nome: string; puntiPerGiornata: number; ingressi: MerciKg };
}

export interface AttrezziDati {
  usuraPerGiornata: Record<string, number>;
  usatoDa: Record<string, string[]>;
  /** efficienza del lavoro senza nessun attrezzo */
  efficienzaSenza: number;
  /** quanto rende meno un attrezzo consumato (stato 0 → 1 - malusUsura) */
  malusUsura: number;
}

export interface MestieriDati {
  efficienzaLuogo: Record<LuogoMestiere["tipo"], number>;
  esperienza: { efficienzaBase: number; efficienzaEsperto: number };
  gruppi?: Record<string, string>;
  merci: Record<string, MerceDati>;
  mestieri: Record<string, MestiereDati>;
  attrezzi: AttrezziDati;
}

/** Errori nei dati (merci sconosciute, numeri non validi). Vuoto = dati buoni. */
export function controllaDati(d: MestieriDati): string[] {
  const err: string[] = [];
  const merce = (m: string, dove: string) => { if (!d.merci[m]) err.push(`${dove}: merce sconosciuta ${m}`); };
  for (const [id, m] of Object.entries(d.mestieri)) {
    if (m.chi.length === 0) err.push(`${id}: nessuno lo fa`);
    if (m.luogo.tipo === "casa" && m.livello !== 1) err.push(`${id}: in casa solo il livello 1`);
    if (m.luogo.tipo !== "casa" && m.livello === 1) err.push(`${id}: il livello 1 si fa in casa`);
    for (const [rid, r] of Object.entries(m.ricette)) {
      const dove = `${id}.${rid}`;
      if (!(r.giornate > 0)) err.push(`${dove}: giornate non valide`);
      if (Object.keys(r.prodotti).length === 0) err.push(`${dove}: non produce niente`);
      for (const [k, v] of [...Object.entries(r.ingressi), ...Object.entries(r.prodotti)]) { merce(k, dove); if (!(v > 0)) err.push(`${dove}: ${k} non positivo`); }
    }
    if (m.sblocco) {
      const [mid, rid] = m.sblocco.daRicetta.split(".");
      if (!d.mestieri[mid]?.ricette[rid]) err.push(`${id}: sblocco da ricetta sconosciuta ${m.sblocco.daRicetta}`);
    }
    for (const k of Object.keys(m.scorta ?? {})) merce(k, `${id}.scorta`);
    if (m.riparazione) for (const k of Object.keys(m.riparazione.ingressi)) merce(k, `${id}.riparazione`);
  }
  for (const a of Object.keys(d.attrezzi.usuraPerGiornata)) if (!d.merci[a]?.attrezzo) err.push(`attrezzi: ${a} non è un attrezzo`);
  return err;
}

/** Efficienza di chi lavora: luogo (in casa si rende meno) × esperienza 0..100. */
export function efficienza(d: MestieriDati, mestiere: string, esperienza: number): number {
  const m = d.mestieri[mestiere];
  const e = Math.max(0, Math.min(100, esperienza)) / 100;
  const { efficienzaBase: b, efficienzaEsperto: x } = d.esperienza;
  return d.efficienzaLuogo[m.luogo.tipo] * (b + (x - b) * e);
}

export interface Lavorazione {
  /** giornate-uomo disponibili in questo passo */
  giornate: number;
  /** merci disponibili (non vengono modificate) */
  scorte: MerciKg;
  /** esperienza media dei lavoratori nel mestiere, 0..100 */
  esperienza: number;
  /** il luogo c'è ed è utilizzabile: capanna integra (livello 1), edificio finito o zona tracciata */
  luogoOk: boolean;
  /** moltiplicatore dagli attrezzi (vedi efficienzaAttrezzi); assente = 1 */
  attrezzi?: number;
  /** ferma a questo numero di lotti (ordine del giocatore); assente = senza limite */
  lottiMax?: number;
}

export interface EsitoLavoro {
  /** lotti completati, anche frazionari (il lavoro avanza a giornate-uomo) */
  lotti: number;
  consumati: MerciKg; prodotti: MerciKg;
  giornateUsate: number;
  /** cosa ha fermato il lavoro */
  limite: "giornate" | "luogo" | "ordine" | `materia:${string}`;
  /** giorni di attesa prima che i prodotti siano pronti (merci in attesa, non ancora nelle scorte) */
  prontiTraGiorni: number;
}

/** Quanto lavoro si fa con una ricetta: limitato da giornate, materie prime, luogo e ordine. Pura. */
export function lavora(d: MestieriDati, mestiere: string, ricetta: string, l: Lavorazione): EsitoLavoro {
  const m = d.mestieri[mestiere];
  const r = m?.ricette[ricetta];
  if (!r) throw new Error(`ricetta sconosciuta ${mestiere}.${ricetta}`);
  const vuoto: EsitoLavoro = { lotti: 0, consumati: {}, prodotti: {}, giornateUsate: 0, limite: "luogo", prontiTraGiorni: r.attesaGiorni ?? 0 };
  if (!l.luogoOk) return vuoto;
  const eff = efficienza(d, mestiere, l.esperienza) * (l.attrezzi ?? 1);
  let lotti = eff > 0 ? (Math.max(0, l.giornate) * eff) / r.giornate : 0;
  let limite: EsitoLavoro["limite"] = "giornate";
  for (const [k, v] of Object.entries(r.ingressi)) {
    const max = (l.scorte[k] ?? 0) / v;
    if (max < lotti) { lotti = max; limite = `materia:${k}`; }
  }
  if (l.lottiMax !== undefined && l.lottiMax < lotti) { lotti = Math.max(0, l.lottiMax); limite = "ordine"; }
  const consumati: MerciKg = {}, prodotti: MerciKg = {};
  for (const [k, v] of Object.entries(r.ingressi)) consumati[k] = v * lotti;
  for (const [k, v] of Object.entries(r.prodotti)) prodotti[k] = v * lotti;
  return { lotti, consumati, prodotti, giornateUsate: eff > 0 ? (lotti * r.giornate) / eff : 0, limite, prontiTraGiorni: r.attesaGiorni ?? 0 };
}

/** Pezzi interi pronti: le merci "pezzi" si consegnano intere, il resto resta come lavoro avviato. */
export function pezziInteri(d: MestieriDati, prodotti: MerciKg, avviato: MerciKg = {}): { consegnati: MerciKg; avviato: MerciKg } {
  const consegnati: MerciKg = {}, resto: MerciKg = { ...avviato };
  for (const [k, v] of Object.entries(prodotti)) {
    if (d.merci[k]?.unita !== "pezzi") { consegnati[k] = v; continue; }
    const tot = (resto[k] ?? 0) + v + 1e-9;
    const interi = Math.floor(tot);
    if (interi > 0) consegnati[k] = interi;
    resto[k] = tot - interi - 1e-9;
  }
  return { consegnati, avviato: resto };
}

// ---------- attrezzi ----------

/** Parco attrezzi della comunità: per tipo, quanti pezzi e stato medio 0..1. */
export type ParcoAttrezzi = Record<string, { n: number; stato: number }>;

/** Moltiplicatore del lavoro di un'attività (es. "campo", "bosco") dato il parco e quanti lavorano. */
export function efficienzaAttrezzi(d: MestieriDati, attivita: string, parco: ParcoAttrezzi, lavoratori: number): number {
  const tipi = Object.entries(d.attrezzi.usatoDa).filter(([, a]) => a.includes(attivita)).map(([t]) => t);
  if (tipi.length === 0 || lavoratori <= 0) return 1;
  const A = d.attrezzi;
  let somma = 0;
  for (const t of tipi) {
    const p = parco[t] ?? { n: 0, stato: 0 };
    const coperti = Math.min(1, p.n / lavoratori); // chi ha l'attrezzo
    const conAttrezzo = 1 - A.malusUsura * (1 - Math.max(0, Math.min(1, p.stato)));
    somma += coperti * conAttrezzo + (1 - coperti) * A.efficienzaSenza;
  }
  return somma / tipi.length;
}

/** Consumo degli attrezzi dopo un passo di lavoro: giornate-uomo per attività. Restituisce un parco nuovo. */
export function usuraAttrezzi(d: MestieriDati, parco: ParcoAttrezzi, giornatePerAttivita: Record<string, number>): ParcoAttrezzi {
  const out: ParcoAttrezzi = {};
  for (const [t, p] of Object.entries(parco)) {
    const usura = d.attrezzi.usuraPerGiornata[t] ?? 0;
    const attivita = d.attrezzi.usatoDa[t] ?? [];
    const giornate = attivita.reduce((s, a) => s + (giornatePerAttivita[a] ?? 0), 0);
    // le giornate si dividono sui pezzi: ogni pezzo si consuma per la sua parte
    const perPezzo = p.n > 0 ? giornate / p.n : 0;
    out[t] = { n: p.n, stato: Math.max(0, p.stato - usura * perPezzo) };
  }
  return out;
}

/** Attrezzi nuovi entrati nel parco (dal fabbro o dal commercio): lo stato medio si rialza. */
export function aggiungiAttrezzi(parco: ParcoAttrezzi, tipo: string, pezzi: number): ParcoAttrezzi {
  const p = parco[tipo] ?? { n: 0, stato: 1 };
  const n = p.n + pezzi;
  return { ...parco, [tipo]: { n, stato: n > 0 ? (p.n * p.stato + pezzi) / n : 1 } };
}

/**
 * Il fabbro ripara: le giornate danno punti di stato (1 punto = un attrezzo da 0 a nuovo), ai tipi più consumati prima.
 * I pezzi a stato 0 si buttano (non si riparano). Restituisce il nuovo parco, le giornate usate e il consumo.
 */
export function ripara(d: MestieriDati, parco: ParcoAttrezzi, l: Omit<Lavorazione, "lottiMax" | "attrezzi">): { parco: ParcoAttrezzi; giornateUsate: number; consumati: MerciKg; limite: EsitoLavoro["limite"] } {
  const R = d.mestieri.fabbro?.riparazione;
  const out: ParcoAttrezzi = {};
  for (const [t, p] of Object.entries(parco)) out[t] = p.stato <= 0 ? { n: 0, stato: 1 } : { ...p };
  if (!R || !l.luogoOk) return { parco: out, giornateUsate: 0, consumati: {}, limite: "luogo" };
  const eff = efficienza(d, "fabbro", l.esperienza);
  let punti = l.giornate * eff * R.puntiPerGiornata;
  let limite: EsitoLavoro["limite"] = "giornate";
  for (const [k, v] of Object.entries(R.ingressi)) {
    const max = (l.scorte[k] ?? 0) / v;
    if (max < punti) { punti = max; limite = `materia:${k}`; }
  }
  const mancanti = () => Object.entries(out).map(([t, p]) => [t, p.n * (1 - p.stato)] as const).filter(([, x]) => x > 1e-9);
  const daFare = mancanti().reduce((s, [, x]) => s + x, 0);
  if (daFare < punti) { punti = daFare; limite = "ordine"; }
  let resto = punti;
  for (const [t, x] of mancanti().sort((a, b) => out[a[0]].stato - out[b[0]].stato || (a[0] < b[0] ? -1 : 1))) {
    const usa = Math.min(x, resto);
    out[t].stato += usa / out[t].n;
    resto -= usa;
    if (resto <= 0) break;
  }
  const consumati: MerciKg = {};
  for (const [k, v] of Object.entries(R.ingressi)) consumati[k] = v * punti;
  return { parco: out, giornateUsate: eff > 0 ? punti / (eff * R.puntiPerGiornata) : 0, consumati, limite };
}

// ---------- posto e sblocchi ----------

export interface ContestoPosto {
  /** distanza dall'acqua più vicina, m */
  distanzaAcquaM: number;
  /** distanza dalla capanna più vicina, m */
  distanzaCaseM: number;
  /** vero se il posto è più in basso delle case e a valle lungo la corrente */
  aValleDelleCase: boolean;
  /** suolo → quota del posto (0..1) */
  suoli?: Record<string, number>;
}

/** Il posto scelto dal giocatore va bene per questo mestiere? Il motivo si mostra nel vassoio. */
export function vincoliPosto(d: MestieriDati, mestiere: string, c: ContestoPosto): { ok: boolean; motivo?: string } {
  const v = d.mestieri[mestiere]?.vincoli;
  if (!v) return { ok: true };
  if (v.suolo && c.suoli && v.suolo.reduce((t, s) => t + (c.suoli![s] ?? 0), 0) < 0.5) return { ok: false, motivo: v.suolo.includes("tufo") ? "qui sotto non c'è tufo: prova sui colli" : "qui c'è roccia, non argilla: prova nel fondovalle, verso il fiume o la palude" };
  if (v.acquaEntroM !== undefined && c.distanzaAcquaM > v.acquaEntroM) return { ok: false, motivo: `serve acqua entro ${v.acquaEntroM} m` };
  if (v.aValleDelleCase && !c.aValleDelleCase) return { ok: false, motivo: "va messo a valle delle case: sporca l'acqua" };
  if (v.distanzaCaseMinM !== undefined && c.distanzaCaseM < v.distanzaCaseMinM) return { ok: false, motivo: `troppo vicino alle case (minimo ${v.distanzaCaseMinM} m)` };
  return { ok: true };
}

/** Mestieri aperti dato quanto si è prodotto finora con ogni ricetta ("mestiere.ricetta" → pezzi o kg). */
export function mestieriAperti(d: MestieriDati, prodottoFinora: Record<string, number>): string[] {
  return Object.entries(d.mestieri)
    .filter(([, m]) => !m.sblocco || (prodottoFinora[m.sblocco.daRicetta] ?? 0) >= m.sblocco.pezzi)
    .map(([id]) => id);
}

/** Chi può fare il mestiere, dato il gruppo della persona. */
export function puoFarlo(d: MestieriDati, mestiere: string, gruppo: Chi): boolean {
  return d.mestieri[mestiere]?.chi.includes(gruppo) ?? false;
}
