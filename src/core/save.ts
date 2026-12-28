// Salvataggio a delta: il terreno di base è un file fisso, il salvataggio contiene
// solo le celle diverse dalla base più lo stato del nucleo. Ogni file ha un numero di versione.
import { Greggi } from "./greggi";
import { Colture } from "./colture";
import { Fauna } from "./fauna";
import { controllaPoligono } from "./poligono";
import { AnimaliLavoro } from "./animali_lavoro";
import { Grid } from "./base";
import { EraData } from "./era";
import { fnv1a, hex } from "./hash";
import { AcqueData } from "./water";
import { caricaCantiere, salvaCantiere } from "./cantieri_terra";
import { Economia, EconomiaSalvata } from "./economy";
import { Command, EventoRegistro, PARTI_MESE_BOSCO, World } from "./world";
import { Bosco } from "./bosco";
import { Fuoco } from "./fuoco";
import { Filiera } from "./filiera";
import { Terra } from "./terra";
import { Mercato } from "./mercato";
import { Carovana, type CarovanaSalvata } from "./carovana";

export const FORMATO = "roma-salvataggio";
export const VERSIONE = 30; // 30: sostegni degli edifici sui pendii; 29: acqua delle greggi e discesa al fiume; 28: acqua sporca, malattie e punti vietati; 27: acquaioli delle cisterne; 26: acqua in cisterne e pozzi; 25: acqua da bere di ogni famiglia; 24: cantiere dei ponti con piazzale, viaggi e fasi fini; 23: tipi di ponte e piano smontabile; 22: cinque barche per passare il fiume; 21: famiglia e pedaggio della chiatta, focolari delle rive; 20: merce sui banchi del mercato comune e specialità di famiglia; 19: chiatte, traghettatori e passaggio del Tevere scelto dalle carovane; 18: carovana dei metalli in viaggio; 17: merci nuove, cave e botteghe in più, merci in uscita e viaggi fino al deposito; 16: mestiere che guida la fase di un cantiere; 15: carovana dei mercanti in viaggio; 14: ponti e loro cantieri; 13: orto di casa, beni di ogni famiglia, paga in merci e mercato; 12: calendario a 7 giorni per giornata, dal 20 aprile; 11: campi di famiglia, contributo, granaio e malcontento; 10: filiera (merci, attrezzi, botteghe, scambi); 9: animali da lavoro sui posti; 8: edifici e loro cantieri, greggi; 7: abitanti in gestione diretta e ultima assegnazione dei posti; 6: bosco vero (alberi per cella di 10 m) e zone dei posti di lavoro; 5: economia (famiglie, scorte, posti di lavoro) e partenza al 21 aprile; 4: opere (argini, muri, paratoie); 2: acqua in mm (fase 1); 3: passo d'acqua diviso in giri (versione 6 della pagina)

/** Sequenze di celle cambiate: [inizio, v1, v2, ...] con valori assoluti. */
type Runs = number[][];

export interface SaveFile {
  formato: typeof FORMATO;
  versione: number;
  base: { id: string; impronta: string };
  era: string;
  seme: number;
  tick: number;
  rng: number;
  delta: { quota: Runs; acqua: Runs; suolo: Runs; vegetazione: Runs };
  comandiInSospeso: Command[];
  canali: import("./water").Canale[];
  /** riquadri d'acqua da calcolare al prossimo passo: senza, il ricaricamento non darebbe lo stesso risultato */
  acquaAttiva: number[];
  /** riquadri da ricalcolare al prossimo giro del passo in corso */
  acquaGiro: number[];
  /** strato delle opere rispetto a una griglia vuota, e stato delle paratoie (assenti prima della versione 4) */
  opere?: Runs;
  paratoie?: import("./works").Paratoia[];
  /** famiglie, scorte e posti di lavoro (dalla versione 5) */
  economia?: EconomiaSalvata;
  cantieriAttivi?: boolean;
  cantieri?: import("./cantieri_terra").CantiereSalvato[];
  edifici?: import("./edifici_mondo").EdificiSalvati;
  /** ponti (dalla versione 14; assente = nessuno) */
  ponti?: import("./ponti").PontiSalvati;
  /** chiatte del villaggio (dalla versione 19; assente = nessuna) */
  chiatte?: import("./chiatte").ChiatteSalvate;
  /** zone per abitazioni (salvataggi senza: nessuna) */
  quartieri?: { id: number; zona: [number, number][] }[]; nextQuartiere?: number;
  animali?: ReturnType<import("./animali_lavoro").AnimaliLavoro["serializza"]>;
  greggi?: { stato: object; mese: number; prodotti: { latte: number; lana: number; letame: number; carne: number } };
  colture?: { stato: object; mese: number; prodotti: { uvaKg: number; oliveKg: number; persoKg: number } };
  fauna?: { stato: object; mese: number };
  /** mercanti in viaggio e merci a bordo (dalla versione 15; assente = nessuno in strada) */
  carovana?: CarovanaSalvata;
  /** carovana dei metalli (dalla versione 18; assente = nessuna in strada) */
  carovanaMetalli?: CarovanaSalvata;
  /** bosco vero e a che punto è il suo mese (dalla versione 6) */
  bosco?: { stato: object; mese: number; parte: number };
  /** incendi in corso e cenere (dalla versione 6) */
  fuoco?: object;
  registro: EventoRegistro[];
  improntaStato: string;
}

export function baseFingerprint(g: Grid): string {
  return hex(fnv1a([g.height, g.water, g.soil, g.veg]));
}

function diffRuns(base: ArrayLike<number>, cur: ArrayLike<number>): Runs {
  const runs: Runs = [];
  let run: number[] | null = null;
  for (let i = 0; i < cur.length; i++) {
    if (cur[i] !== base[i]) {
      if (!run) { run = [i]; runs.push(run); }
      run.push(cur[i]);
    } else run = null;
  }
  return runs;
}

function applyRuns(target: { [i: number]: number; length: number }, runs: Runs): void {
  for (const r of runs) {
    const start = r[0];
    if (!Number.isInteger(start) || start < 0 || start + r.length - 1 > target.length) throw new Error("Delta fuori dalla griglia");
    for (let k = 1; k < r.length; k++) target[start + k - 1] = r[k];
  }
}

/** il bosco cambia in quasi ogni cella ogni mese (crescita): un delta non risparmia nulla, si salva intero (~720 KB per 3×3 km) */
function caricaBosco(w: World, sb: NonNullable<SaveFile["bosco"]>, dati: import("./bosco").DatiBosco): void {
  const b = Bosco.deserializza(sb.stato, dati);
  if (b.nx !== w.bosco!.nx || b.ny !== w.bosco!.ny) throw new Error("Bosco del salvataggio di misura diversa");
  w.bosco = b;
  w.boscoMese = sb.mese | 0; w.boscoParte = Math.max(0, Math.min(PARTI_MESE_BOSCO, sb.parte | 0));
}

export function saveWorld(w: World, baseId: string): SaveFile {
  return {
    formato: FORMATO,
    versione: VERSIONE,
    base: { id: baseId, impronta: baseFingerprint(w.base) },
    era: w.era.id,
    seme: w.seed,
    tick: w.tick,
    rng: w.rng.state,
    delta: {
      quota: diffRuns(w.base.height, w.height),
      acqua: diffRuns(w.base.water, w.water),
      suolo: diffRuns(w.base.soil, w.soil),
      vegetazione: diffRuns(w.base.veg, w.veg),
    },
    comandiInSospeso: w.pendingCommands().map((c) => ({ ...c })),
    canali: w.waterSim.canali.map((c) => ({ ...c, a: [...c.a] as [number, number], b: [...c.b] as [number, number], ...(c.chiavica ? { chiavica: { ...c.chiavica } } : {}) })),
    acquaAttiva: w.waterSim.activeList(),
    acquaGiro: w.waterSim.subList(),
    opere: diffRuns(new Uint8Array(w.opera.length), w.opera),
    paratoie: w.paratoie.map((g) => ({ ...g, celle: [...g.celle], orig: [...g.orig] })),
    ...(w.economia ? { economia: w.economia.toJSON() } : {}),
    ...(w.bosco ? { bosco: { stato: w.bosco.serializza(), mese: w.boscoMese, parte: w.boscoParte } } : {}),
    ...(w.fuoco ? { fuoco: w.fuoco.serializza() } : {}),
    ...(w.cantieriAttivi || w.cantieri.size ? { cantieriAttivi: w.cantieriAttivi, cantieri: [...w.cantieri.values()].map(salvaCantiere) } : {}),
    ...(w.ponti && (w.ponti.lista.length || w.ponti.next > 1) ? { ponti: w.ponti.salva() } : {}),
    ...(w.chiatte && (w.chiatte.lista.length || w.chiatte.next > 1) ? { chiatte: w.chiatte.salva() } : {}),
    ...(w.greggi ? { greggi: { stato: w.greggi.serializza(), mese: w.greggiMese, prodotti: { ...w.prodottiGreggi } } } : {}),
    ...(w.carovana ? { carovana: w.carovana.salva() } : {}),
    ...(w.carovanaMetalli ? { carovanaMetalli: w.carovanaMetalli.salva() } : {}),
    ...(w.fauna ? { fauna: { stato: w.fauna.serializza(), mese: w.faunaMese } } : {}),
    ...(w.colture?.colture.length ? { colture: { stato: w.colture.serializza(), mese: w.coltureMese, prodotti: { ...w.prodottiColture } } } : {}),
    ...(w.animali && (w.animali.assegnati.size || w.animali.cavalliDaSoma) ? { animali: w.animali.serializza() } : {}),
    ...(w.edifici && (w.edifici.lista.length || w.edifici.next > 1) ? { edifici: w.edifici.salva() } : {}),
    ...(w.quartieri.length || w.nextQuartiere > 1 ? { quartieri: w.quartieri.map((q) => ({ id: q.id, zona: q.zona.map(([x, y]) => [x, y] as [number, number]) })), nextQuartiere: w.nextQuartiere } : {}),
    registro: w.registro.map((e) => ({ ...e })),
    improntaStato: w.stateHash(),
  };
}

/** Porta un salvataggio di versione precedente a quella attuale. */
export function migrate(raw: unknown): SaveFile {
  const o = raw as Partial<SaveFile> | null;
  if (!o || o.formato !== FORMATO) throw new Error("Non è un salvataggio di Roma");
  if (typeof o.versione !== "number") throw new Error("Salvataggio senza versione");
  if (o.versione > VERSIONE) throw new Error(`Salvataggio di una versione più recente (${o.versione})`);
  // versione 1 (fase 0): acqua in cm, senza flussi. Non si converte: la fase 1 ha cambiato
  // anche il terreno di base (soglia del Velabro), quindi l'impronta non coinciderebbe comunque.
  if (o.versione < 2) throw new Error("Salvataggio della fase 0: non compatibile con l'acqua della fase 1");
  // versione 3 → 4: le opere non esistevano; nulla da convertire
  if (o.versione < 3) throw new Error("Salvataggio delle versioni 4-5 della pagina: l'acqua ora si calcola a giri, non si può continuare");
  return o as SaveFile;
}

export function loadWorld(raw: unknown, base: Grid, era: EraData, baseId: string, acque?: AcqueData): World {
  const s = migrate(raw);
  if (s.base.id !== baseId || s.base.impronta !== baseFingerprint(base)) {
    throw new Error("Il salvataggio è stato fatto su un terreno di base diverso");
  }
  if (s.era !== era.id) throw new Error(`Era del salvataggio non disponibile: ${s.era}`);
  const w = new World(base, era, s.seme, acque);
  applyRuns(w.height, s.delta.quota);
  applyRuns(w.water, s.delta.acqua);
  applyRuns(w.soil, s.delta.suolo);
  w.veg.set(w.base.veg); // il delta è rispetto alla base: così vale anche se un mondo nuovo parte diverso dalla base (radura)
  applyRuns(w.veg, s.delta.vegetazione);
  w.tick = s.tick;
  w.rng.state = s.rng >>> 0;
  for (const c of s.comandiInSospeso) w.enqueue(c);
  w.registro.push(...s.registro);
  w.waterSim.canali.push(...(s.canali ?? []));
  applyRuns(w.opera, s.opere ?? []);
  for (const g of s.paratoie ?? []) {
    if (!Array.isArray(g.celle) || !Array.isArray(g.orig) || g.celle.length !== g.orig.length || g.celle.some((i) => !Number.isInteger(i) || i < 0 || i >= w.opera.length))
      throw new Error("Paratoia non valida nel salvataggio");
    w.paratoie.push({ id: g.id | 0, celle: [...g.celle], orig: [...g.orig], cima: g.cima | 0, aperta: !!g.aperta });
  }
  if (w.economia && era.economia) {
    if (s.economia) w.economia = Economia.fromJSON(era.economia, s.economia);
    else {
      // salvataggi fino alla versione 4: niente economia. Si riparte con la comunità iniziale, portata al giorno del salvataggio.
      // Nota: dalla versione 5 la partita comincia il 21 aprile, quindi il calendario dei vecchi salvataggi si sposta di 110 giorni.
      // la comunità iniziale è quella del mondo nuovo (con le zone dei campi di partenza); il bosco vero non si tocca qui
      const e = w.economia, P = era.economia.passiPerAnno, d = w.giorniPassati(), br = e.boscoReale;
      e.boscoReale = null;
      while (Math.floor(e.passo / P) * 365 + Math.floor((((e.passo % P) + 1) * 365) / P) <= d) e.step();
      e.boscoReale = br;
    }
  }
  // salvataggi fino alla versione 10: tutto in comune. Le famiglie ricevono adesso i loro campi, come a inizio partita
  if (w.economia && s.economia) {
    if (s.economia.terra && era.terra) w.economia.terra = Terra.fromJSON(era.terra, s.economia.terra, w.economia);
    else w.nuovaTerra();
  }
  // salvataggi fino alla versione 9: niente filiera, si parte con gli attrezzi e le merci dell'inizio
  if (w.economia && s.economia) {
    if (s.economia.filiera && era.filiera && era.mestieri) w.economia.filiera = Filiera.fromJSON(era.filiera, era.mestieri, s.economia.filiera);
    else w.nuovaFiliera();
    if (s.economia.mercato && era.mercato && era.filiera) w.economia.mercato = Mercato.fromJSON(era.mercato, era.filiera.commercio.valore, s.economia.mercato);
    else w.nuovoMercato();
    for (const p of w.economia.posti) if (p.tipo === "bottega") {
      const M = era.mestieri?.mestieri[p.mestiere!];
      if (!M || (p.ricetta && !Object.hasOwn(M.ricette, p.ricetta))) throw new Error("Salvataggio danneggiato: bottega sconosciuta");
    }
  }
  if (w.economia) w.economia.acqua = null; // la rimettono le righe in fondo: serve sapere chi abita dove
  if (s.carovanaMetalli) {
    const F = w.economia?.filiera, D = F?.dati.commercio.metalli;
    if (!F || !D) throw new Error("Salvataggio con carovana dei metalli in un'era che non l'ha");
    w.carovanaMetalli = Carovana.carica(D.viaggio, s.carovanaMetalli, (k) => Object.hasOwn(F.mestieri.merci, k), era.chiatte);
  }
  if (s.carovana) {
    const F = w.economia?.filiera;
    if (!F) throw new Error("Salvataggio con carovana in un'era senza scambi");
    w.carovana = Carovana.carica(F.dati.commercio.viaggio, s.carovana, (k) => Object.hasOwn(F.mestieri.merci, k), era.chiatte);
  }
  w.cantieriAttivi = !!s.cantieriAttivi;
  for (const c of s.cantieri ?? []) {
    const k = caricaCantiere(c, w.size);
    if (!w.economia?.posti.some((p) => p.id === k.posto && p.cantiere)) throw new Error("Salvataggio danneggiato: cantiere senza posto di lavoro");
    w.cantieri.set(k.posto, k);
  }
  if (s.greggi && era.greggi) {
    w.greggi = Greggi.deserializza(s.greggi.stato, era.greggi);
    w.greggiMese = s.greggi.mese | 0;
    const P = s.greggi.prodotti ?? {};
    w.prodottiGreggi = { latte: Number(P.latte) || 0, lana: Number(P.lana) || 0, letame: Number(P.letame) || 0, carne: Number(P.carne) || 0 };
  } else if (w.greggi) w.greggiMese = w.meseAssoluto(w.tick); // salvataggi senza greggi: le greggi di partenza ripartono da adesso
  if (s.fauna) {
    if (!era.fauna) throw new Error("Salvataggio con fauna non valido");
    w.fauna = Fauna.deserializza(s.fauna.stato, era.fauna, w.terrenoFauna());
    w.faunaMese = s.fauna.mese | 0;
  } else if (w.fauna) w.faunaMese = w.meseAssoluto(w.tick);
  if (s.colture) {
    if (!era.colture || !w.economia) throw new Error("Salvataggio con vigne e oliveti non valido");
    w.colture = Colture.deserializza(s.colture.stato, era.colture);
    w.coltureMese = s.colture.mese | 0;
    const P = s.colture.prodotti ?? {};
    w.prodottiColture = { uvaKg: Number(P.uvaKg) || 0, oliveKg: Number(P.oliveKg) || 0, persoKg: Number(P.persoKg) || 0 };
    for (const p of w.economia.posti) if (p.tipo === "coltura" && !w.colture.coltura(p.colturaId!)) throw new Error("Salvataggio danneggiato: vigna o oliveto senza piante");
  } else if (w.colture) {
    w.coltureMese = w.meseAssoluto(w.tick);
    if (w.economia?.posti.some((p) => p.tipo === "coltura")) throw new Error("Salvataggio danneggiato: vigna o oliveto senza piante");
  }
  if (s.animali) {
    if (!w.animali || !era.animaliLavoro || s.animali.v !== 1 || !Array.isArray(s.animali.posti)) throw new Error("Salvataggio con animali da lavoro non valido");
    const a = AnimaliLavoro.deserializza(era.animaliLavoro, s.animali);
    for (const [id, s2] of a.assegnati) {
      // chiave negativa = animali assegnati a un'aia (−id dell'edificio)
      if (id < 0 ? !w.economia?.aie.some((A) => A.id === -id) : !w.economia?.posti.some((p) => p.id === id)) throw new Error("Salvataggio danneggiato: animali su un posto che non c'è");
      if ([s2.bue, s2.asino, s2.cavallo].some((n) => !Number.isInteger(n) || n < 0)) throw new Error("Salvataggio danneggiato: numero di animali non valido");
    }
    w.animali = a; w.economia!.animali = a;
  }
  if (s.edifici) {
    if (!w.edifici) throw new Error("Salvataggio con edifici in un'era senza edifici");
    w.edifici.carica(s.edifici, w.size);
    for (const p of w.edifici.posto.values()) if (!w.economia?.posti.some((q) => q.id === p && q.cantiere)) throw new Error("Salvataggio danneggiato: edificio senza posto di lavoro");
  }
  if (s.ponti) {
    if (!w.ponti) throw new Error("Salvataggio con ponti in un'era senza ponti");
    w.ponti.carica(s.ponti, w.size);
    for (const p of w.ponti.posto.values()) if (!w.economia?.posti.some((q) => q.id === p && q.cantiere)) throw new Error("Salvataggio danneggiato: ponte senza posto di lavoro");
  }
  if (s.chiatte) {
    if (!w.chiatte) throw new Error("Salvataggio con chiatte in un'era senza chiatte");
    w.chiatte.carica(s.chiatte, w.size, w.economia?.posti ?? []);
  } else if (w.economia?.posti.some((p) => p.tipo === "traghetto")) throw new Error("Salvataggio danneggiato: traghettatori senza chiatta");
  for (const p of w.economia?.posti ?? []) if (p.tipo === "acqua" && !w.edifici?.lista.some((b) => b.id === p.edificio)) throw new Error("Salvataggio danneggiato: acquaioli senza cisterna");
  w.quartieri = []; w.nextQuartiere = 1;
  if (s.quartieri) {
    for (const q of s.quartieri) {
      const r = controllaPoligono(q.zona, w.size, { minCelle: 1, maxLato: w.size });
      if (!r.ok || !Number.isInteger(q.id) || q.id < 1) throw new Error("Salvataggio danneggiato: zona per abitazioni non valida");
      w.quartieri.push({ id: q.id, zona: r.p });
    }
    w.nextQuartiere = Math.max(Number(s.nextQuartiere) | 0, ...w.quartieri.map((q) => q.id + 1), 1);
  }
  if (w.bosco && era.bosco) {
    if (s.bosco) caricaBosco(w, s.bosco, era.bosco);
    if (w.fuoco && era.fuoco) {
      // salvataggi senza fuoco: nessun incendio in corso, vento del giorno ricalcolato
      if (s.fuoco) w.fuoco = Fuoco.deserializza(s.fuoco, era.fuoco);
      else { w.fuoco = new Fuoco(w.bosco!.nx, w.bosco!.ny, era.fuoco, s.seme); w.fuoco.nuovoGiorno(w.meseAnno()); }
    }
    else {
      // salvataggi fino alla versione 5: bosco dal terreno di base, senza la crescita dei mesi già passati
      w.boscoMese = w.meseAssoluto(w.tick); w.boscoParte = PARTI_MESE_BOSCO;
    }
    w.collegaBosco();
  }
  w.collegaColture(); // l'economia caricata è nuova: va ricollegata alle vigne e agli oliveti
  w.afterLoad(s.acquaAttiva, s.acquaGiro);
  if (w.economia && s.economia?.acqua && s.versione >= 25) { w.nuovaAcqua(); w.economia.acqua!.carica(s.economia.acqua); }
  // fino alla versione 4 l'impronta copriva solo il mondo fisico, la 5 anche l'economia
  const got = s.versione < 5 ? w.worldHash() : s.versione < 6 ? w.stateHashV5() : w.stateHash(s.versione >= 8, !!s.fauna, s.versione >= 10, s.versione >= 11, s.versione >= 13, s.versione >= 25); // salvataggi senza fauna: la fauna riparte da quella iniziale, fuori dall'impronta di controllo
  if (got !== s.improntaStato) throw new Error(`Salvataggio danneggiato: impronta ${got} invece di ${s.improntaStato}`);
  if (s.versione < 12) nuovoCalendario(w, s);
  if (s.versione < 13) w.aggiungiOrti(); // prima le capanne non avevano l'orto: lo riceve chi ha posto accanto
  if (s.versione < 26) w.acquaVecchiSalvataggi(); // cisterne a metà, pozzi con la loro falda
  if (s.versione < 25) w.nuovaAcqua(); // prima nessuno beveva: ognuno ha subito il suo punto d'acqua, nessuno parte assetato
  return w;
}

/**
 * Salvataggi fino alla versione 11: 148 tick al giorno, 30 passi l'anno, partenza il 21 aprile. Si tiene la stessa data
 * (la partita ora comincia un giorno prima) e si riparte dall'alba della giornata in cui cade.
 */
function nuovoCalendario(w: World, s: SaveFile): void {
  const era = w.era, e = w.economia, vecchi = Math.floor(s.tick / 148) + 1, prima = w.tick;
  let giorni = vecchi;
  if (e) {
    const P = e.dati.passiPerAnno, vecchio = e.passo, inizio = (k: number) => Math.floor(k / P) * 365 + Math.floor(((k % P) * 365) / P);
    let k = Math.floor((vecchi * P) / 365);
    while (inizio(k + 1) <= vecchi) k++;
    while (k > 0 && inizio(k) > vecchi) k--;
    e.passo = k; giorni = inizio(k);
    if (e.filiera) for (const a of e.filiera.attese) a.passo = k + Math.max(1, Math.ceil(((a.passo - vecchio) * P) / 30));
  }
  w.tick = giorni * era.tickPerGiorno;
  for (const c of w.pendingCommands()) c.tick = w.tick + Math.max(1, c.tick - prima);
  for (const v of w.registro) v.tick = Math.round((v.tick * era.tickPerGiorno) / 148);
  w.afterLoad(s.acquaAttiva, s.acquaGiro);
}
