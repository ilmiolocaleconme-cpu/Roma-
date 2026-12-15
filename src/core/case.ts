// Casa degli abitanti (thread casa, DECISO utente 2026-12-15): ogni famiglia ha la sua capanna,
// il tetto limita la crescita (nascite, divisione delle famiglie, immigrati) e il cammino al lavoro
// si conta dalla capanna. Solo funzioni pure: l'aggancio a economia, mondo e salvataggio lo fa il banco
// Palatino (economy.ts resta l'unico scheduler). Niente World, niente Math.random: stesso risultato ovunque.
import type { Poligono } from "./poligono";
import type { Rng } from "./rng";

export interface CaseDati {
  nascite: { casaPiena: number; senzaCasa: number };
  divisione: { probAnno: number; adultiMinimi: number; esperienzaPortata: number };
  immigrazione: {
    famiglieAnnoMax: number; coperturaMin: number;
    persone: { uomini: [number, number]; donne: [number, number]; anziani: [number, number]; bambini: [number, number] };
    esperienzaContadino: number;
  };
  /** giorno e notte (giorno.ts); assente nei vecchi dati */
  giorno?: import("./giorno").GiornoDati;
  focolare?: { legnaSenzaCasa: number; legnaCasaDanneggiata: number; freddoSenzaCasa: number; freddoCasaDanneggiata: number; riposoSenzaCasa: number };
  incendio?: { meseMoltiplicatore: number[]; propagaVicine: number };
  manutenzione?: { sogliaRiparazione: number };
}

/** Quello che serve di una capanna: solo case abitabili (finite, non crollate, non in demolizione). */
export interface Capanna {
  id: number;
  /** cella dell'edificio (come Edificio.x, Edificio.y) */
  x: number; y: number;
  personeMax: number;
  /** famiglia che ci abitava al passo prima (Edificio.famiglia), se c'era */
  famiglia?: number;
}

/** Quello che serve di una famiglia (compatibile con Famiglia di economy.ts). */
export interface FamigliaCasa {
  id: number; uomini: number; donne: number; anziani: number; bambini: number;
  scorte: Record<string, number>;
  esperienza: Record<string, number>;
}

export const personeDi = (f: Pick<FamigliaCasa, "uomini" | "donne" | "anziani" | "bambini">) => f.uomini + f.donne + f.anziani + f.bambini;

/**
 * Chi abita dove. Regole, nell'ordine:
 * 1. chi aveva una capanna che c'è ancora la tiene (una famiglia per capanna);
 * 2. le famiglie rimaste senza casa, in ordine di id, prendono la capanna libera più vicina alla vecchia
 *    (se la conoscono: `vecchie`), altrimenti quella con l'id più basso;
 * 3. una capanna di una famiglia che non c'è più (morta, partita) torna libera.
 * Le capanne sparite (demolite, crollate, in cantiere) semplicemente non sono nell'elenco.
 * Restituisce famiglia → capanna; le famiglie assenti dalla mappa non hanno casa.
 */
export function assegnaCase(famiglie: readonly { id: number }[], capanne: readonly Capanna[],
  vecchie?: ReadonlyMap<number, { x: number; y: number }>): Map<number, number> {
  const esiste = new Set(famiglie.map((f) => f.id));
  const out = new Map<number, number>();
  const libere: Capanna[] = [];
  for (const c of [...capanne].sort((a, b) => a.id - b.id)) {
    if (c.famiglia !== undefined && esiste.has(c.famiglia) && !out.has(c.famiglia)) out.set(c.famiglia, c.id);
    else libere.push(c);
  }
  for (const f of [...famiglie].sort((a, b) => a.id - b.id)) {
    if (out.has(f.id) || libere.length === 0) continue;
    const v = vecchie?.get(f.id);
    let k = 0;
    if (v) {
      let best = Infinity;
      libere.forEach((c, i) => { const d = (c.x - v.x) ** 2 + (c.y - v.y) ** 2; if (d < best) { best = d; k = i; } });
    }
    out.set(f.id, libere[k].id);
    libere.splice(k, 1);
  }
  return out;
}

/** Capanne libere dopo l'assegnazione, in ordine di id. */
export function capanneLibere(capanne: readonly Capanna[], assegnate: ReadonlyMap<number, number>): Capanna[] {
  const prese = new Set(assegnate.values());
  return capanne.filter((c) => !prese.has(c.id)).sort((a, b) => a.id - b.id);
}

/** Moltiplicatore delle nascite di una famiglia: 1 con posto in casa, ridotto se è piena, molto ridotto senza casa. */
export function fattoreNascite(persone: number, personeMax: number | null, D: CaseDati): number {
  if (personeMax === null) return D.nascite.senzaCasa;
  return persone >= personeMax ? D.nascite.casaPiena : 1;
}

/** La famiglia può mandare via una coppia? (sta stretta e resta almeno una coppia in casa) */
export function puoDividersi(f: FamigliaCasa, personeMax: number, D: CaseDati): boolean {
  return f.uomini >= 2 && f.donne >= 2 && f.uomini + f.donne >= D.divisione.adultiMinimi && personeDi(f) >= personeMax;
}

/**
 * Una coppia giovane lascia la famiglia e ne fa una nuova (id `nuovoId`). Modifica `f`.
 * Porta via una quota delle scorte pari alle persone che se ne vanno (arrotondata per difetto: niente kg creati)
 * e una parte dell'esperienza dei genitori. I bambini restano con i genitori più anziani.
 */
export function dividi(f: FamigliaCasa, nuovoId: number, D: CaseDati): FamigliaCasa {
  const tot = personeDi(f);
  const scorte: Record<string, number> = {};
  for (const [r, kg] of Object.entries(f.scorte)) { const q = Math.floor((kg * 2) / tot); scorte[r] = q; f.scorte[r] = kg - q; }
  const esperienza: Record<string, number> = {};
  for (const [m, v] of Object.entries(f.esperienza)) esperienza[m] = v * D.divisione.esperienzaPortata;
  f.uomini -= 1; f.donne -= 1;
  return { id: nuovoId, uomini: 1, donne: 1, anziani: 0, bambini: 0, scorte, esperienza };
}

/** Quante divisioni tentare in un passo per una famiglia che può dividersi (probabilità annua × frazione d'anno). */
export function tiraDivisione(fa: number, D: CaseDati, rng: Rng): boolean {
  return rng.int(1_000_000) < Math.round(Math.min(1, D.divisione.probAnno * fa) * 1_000_000);
}

/**
 * Famiglie che arrivano in questo passo: solo con capanne libere e cibo sufficiente.
 * Al massimo famiglieAnnoMax all'anno (atteso × frazione d'anno, resto tirato a sorte), mai più delle capanne libere.
 */
export function immigrati(libere: number, copertura: number, fa: number, D: CaseDati, rng: Rng): number {
  if (libere <= 0 || copertura < D.immigrazione.coperturaMin) return 0;
  const atteso = D.immigrazione.famiglieAnnoMax * fa;
  const intero = Math.floor(atteso);
  const n = intero + (rng.int(1_000_000) < Math.round((atteso - intero) * 1_000_000) ? 1 : 0);
  return Math.min(libere, n);
}

/** Una famiglia di immigrati, senza scorte. */
export function famigliaImmigrata(id: number, D: CaseDati, rng: Rng, risorse: readonly string[]): FamigliaCasa {
  const P = D.immigrazione.persone;
  const tra = ([a, b]: [number, number]) => a + rng.int(b - a + 1);
  const scorte: Record<string, number> = {};
  for (const r of risorse) scorte[r] = 0;
  return { id, uomini: tra(P.uomini), donne: tra(P.donne), anziani: tra(P.anziani), bambini: tra(P.bambini), scorte,
    esperienza: { contadino: D.immigrazione.esperienzaContadino } };
}

/**
 * Metri di cammino dalla capanna al lavoro: linea d'aria dal centro della capanna al baricentro dei vertici
 * della zona del posto (celle), × fattorePercorso. Senza zona (campi iniziali senza posizione) restituisce null:
 * allora vale la distanza dal villaggio che il posto ha già.
 */
export function distanzaCasaM(capanna: { x: number; y: number }, zona: Poligono | undefined, cellM: number, fattorePercorso: number): number | null {
  if (!zona || zona.length === 0) return null;
  let sx = 0, sy = 0;
  for (const [x, y] of zona) { sx += x; sy += y; }
  return Math.round(Math.hypot(sx / zona.length - capanna.x, sy / zona.length - capanna.y) * cellM * fattorePercorso);
}

/**
 * Quante capanne servirebbero adesso (consiglio per il vassoio della zona abitazioni):
 * famiglie senza casa + famiglie strette pronte a mandare via una coppia, meno le capanne già libere.
 * Non conta gli immigrati: arrivano solo se ci sono capanne libere, quindi non chiedono case in anticipo.
 */
export function capanneServono(famiglie: readonly FamigliaCasa[], capanne: readonly Capanna[], assegnate: ReadonlyMap<number, number>, D: CaseDati):
  { senzaCasa: number; coppiePronte: number; libere: number; totale: number } {
  const perId = new Map(capanne.map((c) => [c.id, c]));
  let senzaCasa = 0, coppiePronte = 0;
  for (const f of famiglie) {
    const c = perId.get(assegnate.get(f.id) ?? -1);
    if (!c) senzaCasa++;
    else if (puoDividersi(f, c.personeMax, D)) coppiePronte++;
  }
  const libere = capanneLibere(capanne, assegnate).length;
  return { senzaCasa, coppiePronte, libere, totale: Math.max(0, senzaCasa + coppiePronte - libere) };
}

// ---------------------------------------------------------------- focolare, freddo, riposo

/** Com'è la casa della famiglia per il freddo: nessuna, buona, o danneggiata (sotto la soglia di danno degli edifici). */
export type Riparo = "nessuno" | "buono" | "danneggiato";

/** Moltiplicatore della legna chiesta dalla famiglia nel passo (solo nei mesi freddi cambia qualcosa). */
export function legnaFocolare(riparo: Riparo, meseFreddo: boolean, D: CaseDati): number {
  const F = D.focolare;
  if (!F || !meseFreddo) return 1;
  return riparo === "nessuno" ? F.legnaSenzaCasa : riparo === "danneggiato" ? F.legnaCasaDanneggiata : 1;
}

/**
 * Peso del freddo sulle morti (0..1, come `senzaLegna` della demografia): la legna che manca,
 * ma chi non ha una casa buona soffre il freddo anche con la legna.
 */
export function pesoFreddo(riparo: Riparo, meseFreddo: boolean, coperturaLegna: number, D: CaseDati): number {
  if (!meseFreddo) return 0;
  const manca = Math.max(0, Math.min(1, 1 - coperturaLegna)), F = D.focolare;
  if (!F) return manca;
  const minimo = riparo === "nessuno" ? F.freddoSenzaCasa : riparo === "danneggiato" ? F.freddoCasaDanneggiata : 0;
  return Math.max(manca, minimo);
}

/** Lavoro di una famiglia dopo la notte: chi dorme senza tetto rende meno. */
export function fattoreRiposo(riparo: Riparo, D: CaseDati): number {
  return riparo === "nessuno" && D.focolare ? D.focolare.riposoSenzaCasa : 1;
}

/** La famiglia deve riparare la sua capanna? (stato da edifici: 1 nuova, 0 crollata) */
export function daRiparare(stato: number, D: CaseDati): boolean {
  return !!D.manutenzione && stato > 0 && stato < D.manutenzione.sogliaRiparazione;
}

// ---------------------------------------------------------------- incendi dai focolari

export interface CapannaFuoco { id: number; x: number; y: number; rischioAnno: number; distanzaFuocoM: number }

/**
 * Capanne che bruciano in questo passo: ognuna prende fuoco dal suo focolare con rischioAnno × mese × frazione d'anno,
 * poi il fuoco passa a catena alle capanne più vicine di distanzaFuocoM (la più grande delle due) con propagaVicine.
 * Ordine fisso (id) e rng del chiamante: deterministico. Restituisce gli id in ordine di accensione.
 */
export function incendiFocolari(capanne: readonly CapannaFuoco[], mese: number, fa: number, cellM: number, D: CaseDati, rng: Rng): number[] {
  const I = D.incendio;
  if (!I || capanne.length === 0) return [];
  const ord = [...capanne].sort((a, b) => a.id - b.id);
  const tira = (p: number) => rng.int(1_000_000) < Math.round(Math.max(0, Math.min(1, p)) * 1_000_000);
  const k = (I.meseMoltiplicatore[mese] ?? 1) * fa;
  const bruciate: number[] = [], visto = new Set<number>(), coda: CapannaFuoco[] = [];
  for (const c of ord) if (tira(c.rischioAnno * k)) { visto.add(c.id); bruciate.push(c.id); coda.push(c); }
  while (coda.length) {
    const a = coda.shift()!;
    for (const b of ord) {
      if (visto.has(b.id)) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y) * cellM;
      if (d < Math.max(a.distanzaFuocoM, b.distanzaFuocoM) && tira(I.propagaVicine)) { visto.add(b.id); bruciate.push(b.id); coda.push(b); }
    }
  }
  return bruciate;
}
