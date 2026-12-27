// Economia di base: famiglie aggregate, scorte (case + granaio comune), consumo di cibo e legna,
// nascite, morti e invecchiamento. Avanza a passi (giornate simboliche, ~30 per anno), separata
// dalla griglia dell'acqua: così il simulatore di bilanciamento può far girare 100 anni in pochi secondi.
// Nessun numero di gioco è scritto qui: arrivano tutti dal file dati dell'era (EconomiaDati).
import { Rng } from "./rng";
import { fnv1a } from "./hash";
import { dividi, distanzaCasaM, famigliaImmigrata, fattoreNascite, fattoreRiposo, immigrati, legnaFocolare, pesoFreddo, puoDividersi, tiraDivisione, type CaseDati, type FamigliaCasa, type Riparo } from "./case";
import { fattoreLuce } from "./giorno";
import type { Poligono } from "./poligono";
import type { Filiera, FilieraSalvata } from "./filiera";
import type { Partenza, Terra, TerraSalvata } from "./terra";
import { Mercato, type MercatoSalvato } from "./mercato";
import type { AcquaBere, AcquaSalvata } from "./acqua_bere";

export type Alimento = "farro" | "fave";
export const ALIMENTI: Alimento[] = ["farro", "fave"];
export type Gruppo = "uomini" | "donne" | "anziani" | "bambini";
export const GRUPPI: Gruppo[] = ["uomini", "donne", "anziani", "bambini"];

export interface EconomiaDati {
  passiPerAnno: number;
  giornoInizio: number; // giorno dell'anno (0 = 1 gennaio) in cui comincia la partita
  kcalGiorno: Record<Gruppo, number>;
  kcalKg: Record<Alimento, number>;
  quotaDieta: Record<Alimento, number>;
  legnaKgFamigliaGiorno: number[]; // per mese
  mesiFreddi: number[];
  tassiAnnui: {
    nascitePerDonna: number; morteBambini: number; morteAdulti: number; morteAnziani: number;
    bambiniDiventanoAdulti: number; adultiDiventanoAnziani: number;
  };
  fame: { morteExtraFragili: number; morteExtraAdulti: number; nasciteConFame: number };
  freddo: { morteExtraFragili: number; morteExtraAdulti: number };
  inizio: {
    famiglie: number; uomini: [number, number]; donne: [number, number]; anziani: [number, number]; bambini: [number, number];
    giorniDiCibo: number; giorniDiLegna: number; quotaNelleCase: number;
    /** campi pubblici già seminati l'autunno prima dell'inizio (DECISO utente 2026-12-13) */
    /** radura del villaggio a inizio partita (m, [Ipotesi]): la vegetazione moderna lo mette nel bosco */
    raduraVillaggioM?: number;
    campiSeminati?: Partial<Record<Alimento, { ettari: number; lavoratori: number }>>;
  };
  lavoro: LavoroDati;
  magazzini: MagazziniDati;
}

export interface MagazziniDati {
  /** parte delle scorte persa in un anno, per luogo e risorsa */
  perditaAnnua: { granaio: Record<keyof Scorte, number>; casa: Record<keyof Scorte, number> };
  moltiplicatoreMese: number[]; // perdite più alte d'estate (caldo, insetti)
  capienzaGranaioKg: number; // cibo (farro + fave) nel granaio comune
  capienzaCasaKgPerPersona: number; // cibo che una famiglia tiene in casa, per persona
  /** legna comune in catasta all'aperto oltre le legnaie: fin qui perdite normali, oltre si rovina di più ([Ipotesi]) */
  catastaApertaKg?: number; moltiplicatoreOltreCatasta?: number;
}

export interface ColturaDati {
  semina: [number, number]; mietitura: [number, number]; // finestre in giorni dell'anno (0..364), possono scavalcare capodanno
  lavoroSeminaHa: number; lavoroMietituraHa: number; // giornate-uomo per ettaro
  sementeKgHa: number; resaKgHa: number; mestiere: string;
  /** ciclo completo del campo: aratura prima della semina, sarchiatura durante la crescita, trebbiatura dei covoni */
  aratura: [number, number]; lavoroAraturaHa: number;
  /** lavori prima della semina, tutti nella finestra di aratura, come quote di lavoroAraturaHa (totale invariato).
   *  Assente = una sola aratura (vecchi dati e test). [Ipotesi] le quote; Varrone/Columella da verificare. */
  quoteAratura?: Partial<Record<FasePreparazione, number>>;
  sarchiatura: [number, number]; lavoroSarchiaturaHa: number;
  trebbiatura: [number, number]; lavoroTrebbiaturaHa: number;
}
export interface LavoroDati {
  giorniLavoroPerAdulto: number; // giornate di lavoro utili per adulto per giorno (il resto va alla casa)
  efficienzaBase: number; efficienzaEsperto: number;
  esperienzaGuadagnoPerPasso: number; esperienzaPerditaPerPasso: number;
  colture: Record<Alimento, ColturaDati>;
  malusSenzaSarchiatura: number; // parte della resa persa sulla terra non sarchiata
  bosco: { legnaKgPerGiornoLavoro: number; mestiere: string;
    /** disboscamento: giornate-uomo per cavare un ceppo (oltre al taglio) */
    giornatePerCeppo?: number;
    /** debbio: bruciare sul posto invece di portare via la legna */
    debbio?: { kgAbbattutiPerGiorno: number; quotaGiornateCeppo: number } };
  /** cammino tra il villaggio e il posto di lavoro; assente = tutto vicino (vecchi dati e test) */
  trasporto?: TrasportoDati;
  /** opere di terra fatte a mano: giornate-uomo per m³ o per cella ([Ipotesi]) */
  cantieri?: CantieriDati;
  /** covoni portati all'aia e trebbiati lì; senza aia si trebbia sul campo con perdite ([Ipotesi]); assente = come prima */
  aia?: AiaDati;
}
export interface AiaDati {
  /** kg di grano in un carico di covoni a spalla */
  granoKgViaggio: number;
  /** parte del grano persa trebbiando sul campo senza aia */
  perditaSenzaAia: number;
  /** kg di paglia per kg di grano trebbiato */
  pagliaKgPerKgGrano: number;
  /** grano lavorato insieme sull'aia (un'aiata) e quota delle giornate di trebbiatura per fase: stendere, battere, spagliare, ventilare */
  kgAiata?: number; quoteFasi?: [number, number, number, number];
  /** kg di pula per kg di grano, messa da parte ventilando */
  pulaKgPerKgGrano?: number;
  /** kg di covoni (spighe e paglia) per kg di grano: il peso che portano gli animali assegnati all'aia */
  covoneKgPerKgGrano?: number;
}
/** aiata in lavorazione: fase 1 stendere, 2 battere, 3 spagliare, 4 ventilare; fatto = giornate già spese nella fase */
export interface Aiata { coltura: Alimento; kg: number; fase: 1 | 2 | 3 | 4; fatto: number }
/** Un'aia finita (edificio del mondo, stesso id): covoni in attesa, grano trebbiato non ancora nel granaio, paglia. */
export interface Aia { id: number; covoni: Record<Alimento, number>; grano: Record<Alimento, number>; pagliaKg: number; pulaKg?: number; aiata?: Aiata }
export interface CantieriDati {
  mestiere: string; lavoratoriIniziali: number;
  /** esperienze che valgono anche per un altro mestiere: chi è carpentiere sa stare in cantiere (nota in data/mestieri) */
  valeCome?: Record<string, string[]>;
  m3ScavoGiornata: number; m3RiportoGiornata: number; m3MuroGiornata: number; giornatePalizzataCella: number;
  /** kg che un costruttore raccoglie e porta al cantiere in una giornata [Ipotesi]; il legno esce dalla legna in scorta */
  raccoltaKgGiornata?: { paglia: number; argilla: number; pietra: number };
  /** con animali sul cantiere: parte della giornata di raccolta che era solo trasporto (la fanno gli animali) e metri
   *  dal posto di raccolta [Ipotesi] */
  quotaTrasportoRaccolta?: number; distanzaRaccoltaM?: number;
  /** opere di terra con animali: parte della giornata che è trasporto per tipo d'opera, metri dalla cava di terra/pietre, densità [Ipotesi] */
  quotaTrasportoTerra?: Record<string, number>; distanzaTerraM?: number; kgM3Terra?: number; kgM3Pietra?: number;
  /** demolizione: giornate rispetto alla costruzione e parte del legno che torna nella scorta [Ipotesi] */
  demolizioneQuota?: number; recuperoLegno?: number;
}
export interface TrasportoDati {
  velocitaMh: number; // passo a piedi (m/ora)
  oreLavoro: number; // ore di una giornata di lavoro, cammino compreso
  caricoLegnaKg: number; // legna portata a spalla in un viaggio
  fattorePercorso: number; // percorso vero / linea d'aria (senza strade)
  /** punto del villaggio, in metri dal centro della mappa (est, nord) */
  villaggioM: [number, number];
}


/** lavori che preparano la terra, in ordine: pulizia, prima aratura, aratura incrociata, erpicatura (rottura zolle) */
export type FasePreparazione = "pulizia" | "aratura" | "aratura2" | "erpicatura";
export const FASI_PREPARAZIONE: FasePreparazione[] = ["pulizia", "aratura", "aratura2", "erpicatura"];
/** contatore in ettari di ogni lavoro di preparazione */
export const ETTARI_FASE = { pulizia: "pulitoHa", aratura: "aratoHa", aratura2: "arato2Ha", erpicatura: "erpicatoHa" } as const;

export type Fase = "pulizia" | "aratura2" | "erpicatura" | "aratura" | "semina" | "sarchiatura" | "mietitura" | "trebbiatura" | "taglio" | "cantiere" | "pascolo" | "fienagione" | "piantagione" | "cura" | "raccoltaFrutti" | "bottega" | "traghetto" | "acqua";

export type TipoPosto = "campo" | "bosco" | "cantiere" | "pascolo" | "fieno" | "coltura" | "bottega" | "traghetto" | "acqua";
/** Cantiere di un'opera di terra (scavo, riporto, fossato, argine, muro…): il lavoro che manca lo tiene il mondo. */
export interface StatoCantiere {
  /** giornate-uomo che mancano per finire */
  restaGiornate: number;
  /** giornate-uomo lavorate nell'ultima giornata simbolica e non ancora spese sul terreno, e quante spenderne al giorno */
  credito: number; perGiorno: number;
}
/** Un posto di lavoro deciso dal giocatore: un campo (terra pubblica), un taglio di bosco o un cantiere. */
export interface Posto {
  id: number;
  tipo: TipoPosto;
  coltura?: Alimento;
  ettari: number;
  lavoratoriVoluti: number;
  priorita: number;
  fissate: number[]; // famiglie messe qui dal giocatore (gestione diretta): vengono prima delle altre
  /** preparazione della terra: pulito, arato (prima aratura), arato di traverso, erpicato. Solo i lavori nelle quote della coltura */
  pulitoHa: number;
  aratoHa: number;
  arato2Ha: number;
  erpicatoHa: number;
  seminatoHa: number;
  sarchiatoHa: number;
  raccoltoHa: number;
  /** grano mietuto in covoni, da trebbiare (kg di grano) */
  covoniKg: number;
  /** metri di cammino dal villaggio (0 = sul posto: campi iniziali senza posizione) */
  distanzaM: number;
  /** posto oltre il fiume: metri di cammino in più per passare dal ponte (già dentro distanzaM); assente = stessa riva */
  extraPonteM?: number;
  /** solo traghetto: quanti traghettatori c'erano nell'ultimo passo */
  traghettatori?: number;
  /** solo traghetto: la famiglia che tiene la chiatta (resta a lei di padre in figlio) e quanto ha preso di pedaggio (valore in kg di farro) */
  famiglia?: number; pedaggio?: number;
  /** zona disegnata a mano sulla mappa (assente per i campi iniziali) */
  zona?: Poligono;
  /** solo bosco: disboscare (taglia tutto, cava i ceppi, lascia terra libera) invece di tagliare legna */
  disbosca?: boolean;
  /** disboscamento col fuoco: la legna brucia sul posto (più veloce, niente legna) */
  debbio?: boolean;
  /** disboscamento: giornate già lavorate sui ceppi della cella in corso */
  avanzoGiorni?: number;
  /** disboscamento fatto per il campo con questo id, sulla stessa zona: il campo ara il prato appena viene liberato (DECISO utente 2026-12-17/22) */
  perCampo?: number;
  /** disboscamento finito: niente più da fare */
  finito?: boolean;
  /** solo cantiere */
  cantiere?: StatoCantiere;
  /** solo pascolo: gregge custodito e pastori al lavoro nell'ultimo passo (li usa il passo mensile delle greggi) */
  gregge?: number;
  pastori?: number;
  /** solo fieno (prato da falciare): ettari già falciati in questa stagione */
  falciatoHa?: number;
  /** solo campo: ciclo finito, la terra non ancora riarata ha le stoppie (per il disegno del campo a celle) */
  stoppie?: boolean;
  /** solo coltura permanente (vigna, oliveto: src/core/colture.ts): pianta, id della coltura nel mondo,
   *  giornate date nel mese in corso (il mondo le passa alla coltura a fine mese) */
  pianta?: "vite" | "olivo";
  colturaId?: number;
  fattoMese?: number;
  /** bottega (filiera.ts): il suo mestiere. Cantiere di edifici e ponti: chi guida la fase in corso (assente = mestiere generico dei cantieri).
   *  Solo bottega: ricetta scelta dal giocatore (assente = decide la bottega),
   *  edificio e posti che ha (assenti = lavoro all'aperto: raccoglitori, carbonai) */
  mestiere?: string;
  ricetta?: string;
  edificio?: number;
  postiMax?: number;
  /** solo acqua (edificio = la cisterna da riempire): dove si va a prenderla, e litri versati ieri */
  fonte?: "tevere" | "fonte";
  litri?: number;
}

/** Vigne e oliveti: le tiene il mondo (colture.ts). L'economia chiede il lavoro del mese e manda le persone. */
export interface ColturePermanenti {
  /** fase del mese e giornate volute in tutto il mese (0 = niente da fare) */
  lavoroMese(p: Posto): { fase: "piantagione" | "cura" | "raccoltaFrutti"; voluto: number } | null;
}

/** Il bosco vero (alberi che finiscono e ricrescono) lo tiene il mondo; senza, il bosco è infinito (simulatore, vecchi test). */
export interface BoscoReale {
  /** taglia fino a kgVoluti nella zona del posto; restituisce i kg di legna presi */
  taglia(p: Posto, kgVoluti: number): number;
  /** disbosca con `giornate` di lavoro: legna presa e se la zona è tutta libera */
  disbosca(p: Posto, giornate: number, legnaPerGiorno: number, quotaCeppo: number, bruciaLegna: boolean): { kg: number; finito: boolean };
}

export interface EsitoLavoro {
  adulti: number; occupati: number;
  aratoHa: number; seminatoHa: number; sarchiatoHa: number; raccoltoKg: number; trebbiatoKg: number; persoHa: number; persoCovoniKg: number; legnaKg: number; sementeMancante: boolean;
  /** grano perso trebbiando sul campo senza aia */
  persoSenzaAiaKg: number;
  /** posti di taglio che non hanno trovato legna (bosco finito nella zona) */
  boscoVuoto: number;
  /** fieno secco falciato nel passo (kg) */
  fienoKg?: number;
  /** giornate-uomo spese a camminare e a portare la legna (non lavorate) */
  camminoGiorni: number;
  /** persone che servivano nei posti con lavoro da fare ma non c'erano (braccia mancanti) */
  mancanti: number;
}

export interface Scorte { farro: number; fave: number; legna: number } // kg interi
const RISORSE: (keyof Scorte)[] = ["farro", "fave", "legna"];

export interface Famiglia {
  id: number;
  uomini: number; donne: number; anziani: number; bambini: number;
  scorte: Scorte;
  /** esperienza per mestiere, 0..100 (usata dai posti di lavoro) */
  esperienza: Record<string, number>;
}

/** Cosa è successo in un passo: serve all'interfaccia e al simulatore di bilanciamento. */
export interface EsitoPasso {
  giorni: number;
  copertura: number; // 0..1 parte del fabbisogno di cibo coperta (tutta la comunità)
  freddo: boolean; // qualcuno senza legna in un mese freddo
  nati: number; morti: number; mortiFame: number; mortiFreddo: number; mortiSete: number; mortiAcqua: number;
  lavoro: EsitoLavoro;
  /** kg persi nelle scorte (topi, umidità…) e kg di raccolto buttati perché il granaio era pieno */
  perditeKg: Scorte; fuoriCapienzaKg: number;
  /** famiglie andate via per malcontento (terra.ts) */
  partenze?: Partenza[];
}

const MESE_INIZIO = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** quanti dei giorni g..g+n-1 (anno di 365 giorni) cadono nella finestra [a,b] (estremi compresi, può scavalcare capodanno) */
export function giorniInFinestra(g: number, n: number, [a, b]: [number, number]): number {
  let c = 0;
  for (let k = 0; k < n; k++) { const d = (g + k) % 365; if (a <= b ? d >= a && d <= b : d >= a || d <= b) c++; }
  return c;
}
/** l'ultimo giorno della finestra cade dentro g..g+n-1? */
const finisceNelPasso = (g: number, n: number, b: number) => ((b - g + 365) % 365) < n;
const adultiDi = (f: Famiglia) => f.uomini + f.donne;
const meseDi = (giorno: number) => { let m = 0; while (m < 11 && giorno >= MESE_INIZIO[m + 1]) m++; return m; };

/** animali da lavoro (src/core/animali_lavoro.ts): li tiene il mondo; senza, si lavora solo a braccia */
export type AnimaliDelPosto = Pick<import("./animali_lavoro").AnimaliLavoro, "assegnati" | "dati" | "trasportoGiorno">;

const ARANO = (f: Fase | null) => f === "aratura" || f === "aratura2"; // lavori fatti con l'aratro (buoi)

export class Economia {
  famiglie: Famiglia[] = [];
  granaio: Scorte = { farro: 0, fave: 0, legna: 0 };
  /** capienza di cibo e moltiplicatore delle perdite dei granai costruiti (li imposta il World dagli edifici finiti; non è stato) */
  capienzaEdifici = { ciboKg: 0, moltiplicatorePerditeCibo: 1, legnaKg: 0, moltiplicatorePerditeLegna: 1 };
  /** semente messa da parte al raccolto per la semina dopo: nel granaio, ma non si mangia */
  semente: Record<Alimento, number> = { farro: 0, fave: 0 };
  posti: Posto[] = [];
  /** gestione diretta delle singole persone (id da abitanti.ts): id → posto, oppure 0 = resta al villaggio */
  diretti = new Map<number, number>();
  /** ultima giornata di lavoro: adulti scelti dalle famiglie per ogni posto (senza i diretti) e fase del posto.
   *  Serve a mostrare chi lavora dove; si ricalcola a ogni passo (non entra nell'impronta). */
  assegnati: { posto: number; famiglia: number; n: number }[] = [];
  fasi: { posto: number; fase: Fase }[] = [];
  /** qualcosa è cambiato nei posti (aperti, chiusi, finiti, persone volute): a fine tick il mondo chiama riassegna */
  daRiassegnare = false;
  /** cresce a ogni cambio di assegnazione dentro la giornata: serve solo al disegno per sapere quando aggiornare la folla */
  revisione = 0;
  /** adulti che in questa giornata riparano la loro capanna (si salva, ma non entra nell'impronta) */
  riparatori = new Map<number, number>();
  /** bosco vero, messo dal mondo (non fa parte dello stato dell'economia) */
  boscoReale: BoscoReale | null = null;
  colturePermanenti: ColturePermanenti | null = null;
  /** vino (L) e olio (kg) in scorta: dal frutto delle vigne e degli oliveti (non ancora nella dieta) */
  vinoL = 0;
  olioKg = 0;
  /** animali da lavoro assegnati ai posti, messi dal mondo (non fanno parte dello stato dell'economia) */
  animali: AnimaliDelPosto | null = null;
  /** quanta merce aspettano i cantieri aperti (travi dei ponti): le botteghe la fanno oltre alla scorta solita. Messo dal mondo, non è stato */
  chiestoDaiCantieri: ((merce: string) => number) | null = null;
  /** posto oltre un fiume che oggi non si passa (piena, chiatta senza traghettatori): nessuno ci lavora. Messo dal mondo, non è stato */
  isolato: ((p: Posto) => boolean) | null = null;
  /** la cisterna di questi acquaioli è piena: oggi fanno altro. Messo dal mondo, non è stato */
  cisternaPiena: ((p: Posto) => boolean) | null = null;
  /** il Tevere è in piena: i traghettatori tornano a casa e fanno altro. Messo dal mondo, non è stato */
  piena: (() => boolean) | null = null;
  /** cantieri con fasi guidate da un mestiere (edifici, ponti): l'esperienza la dà il mondo giorno per giorno con `pratica`,
   *  non il passo. Messo dal mondo, non è stato; null = nessuno */
  cantiereGuidato: ((posto: number) => boolean) | null = null;
  /** merci, attrezzi, botteghe e consumi (stato); null = economia senza filiera (simulatore, vecchi test) */
  filiera: Filiera | null = null;
  /** proprietà dei campi, contributo, regola del granaio e malcontento (stato); null = tutto in comune (simulatore, vecchi test) */
  terra: Terra | null = null;
  /** orti, paga in merci e mercato tra famiglie (stato); null = economia senza mercato */
  mercato: Mercato | null = null;
  /** acqua da bere (stato): la sistema il mondo prima di ogni passo; null = nessuno ha sete (simulatore, vecchi test) */
  acqua: AcquaBere | null = null;
  /** quanto rende il lavoro di una famiglia dopo la notte e dopo i viaggi dell'acqua */
  private inForze(f: Famiglia): number { return (this.caseDati ? fattoreRiposo(this.riparoDi(f.id), this.caseDati) : 1) * (this.acqua?.resa(f, this.dati.lavoro.giorniLavoroPerAdulto) ?? 1); }
  /** giornate che restano per il lavoro di casa nell'ultimo passo (le usa la filiera) */
  private giornateCasa = 0;
  /** aie finite (stato): le aggiunge il mondo quando un'aia è costruita */
  aie: Aia[] = [];
  /** paglia trebbiata sul campo senza aia (scorta comune, kg) */
  pagliaKg = 0;
  /** fieno secco nella scorta comune (kg): lo mangiano le greggi d'inverno */
  fienoKg = 0;
  /** riparo di ogni famiglia (messo dal mondo prima del passo, non è stato): senza voce = senza casa */
  ripari = new Map<number, Riparo>();
  /** capanne da riparare (messe dal mondo): giornate e legna che la famiglia ci mette; riparate = famiglie che l'hanno fatto nel passo */
  riparazioni = new Map<number, { giornate: number; legnaKg: number }>();
  riparate: number[] = [];
  /** fienagione (dati delle greggi, messi dal mondo; non sono stato): mesi 0..11, kg/ha, giornate/ha */
  fienagione: { mesi: number[]; kgHa: number; giornateHa: number } | null = null;
  /** campo → aia più vicina e metri da percorrere coi covoni (li mette il mondo a ogni passo; non è stato) */
  aiaDelPosto = new Map<number, { aia: number; m: number }>();
  /** casa delle famiglie (thread casa), impostata dal World prima di ogni passo; NON è stato (si ricalcola dagli edifici).
   *  vuota = niente case in questo mondo (simulatore, vecchi test): nascite e cammino come prima. */
  case = new Map<number, { x: number; y: number; personeMax: number }>();
  caseDati: CaseDati | null = null;
  /** metri per cella della griglia fine (per il cammino da casa) */
  cellM = 2;
  /** aie i cui animali hanno già portato i covoni di un campo in questo passo (un campo per passo, il primo per priorità) */
  private aieConAnimali = new Set<number>();
  passo = 0; // passi dall'inizio della partita
  rng: Rng;
  private nextId = 1;
  private nextPosto = 1;

  constructor(public dati: EconomiaDati, seed: number) {
    this.rng = new Rng(seed ^ 0x5eed);
  }

  /** Comunità iniziale: famiglie a caso negli intervalli dei dati, scorte per `giorniDiCibo` giorni. */
  static nuova(dati: EconomiaDati, seed: number): Economia {
    const e = new Economia(dati, seed);
    const I = dati.inizio, r = e.rng;
    const tra = ([a, b]: [number, number]) => a + r.int(b - a + 1);
    for (let k = 0; k < I.famiglie; k++)
      e.famiglie.push({ id: e.nextId++, uomini: tra(I.uomini), donne: tra(I.donne), anziani: tra(I.anziani), bambini: tra(I.bambini),
        scorte: { farro: 0, fave: 0, legna: 0 }, esperienza: {} });
    // scorte: una parte nelle case (in proporzione al fabbisogno di ogni famiglia), il resto nel granaio comune
    let totKcal = 0;
    const fab = e.famiglie.map((f) => { const k = e.kcalFamiglia(f); totKcal += k; return k; });
    for (const a of ALIMENTI) {
      const totKg = Math.round((totKcal * I.giorniDiCibo * dati.quotaDieta[a]) / dati.kcalKg[a]);
      let messo = 0;
      e.famiglie.forEach((f, i) => { const q = Math.floor((totKg * I.quotaNelleCase * fab[i]) / totKcal); f.scorte[a] = q; messo += q; });
      e.granaio[a] = totKg - messo;
    }
    const legnaMedia = dati.legnaKgFamigliaGiorno.reduce((s, v) => s + v, 0) / 12;
    const legnaTot = Math.round(legnaMedia * I.giorniDiLegna * e.famiglie.length);
    let messa = 0;
    for (const f of e.famiglie) { const q = Math.floor((legnaTot * I.quotaNelleCase) / e.famiglie.length); f.scorte.legna = q; messa += q; }
    e.granaio.legna = legnaTot - messa;
    for (const a of ALIMENTI) {
      const c = I.campiSeminati?.[a];
      if (!c || c.ettari <= 0) continue;
      const p = e.creaPosto("campo", c.ettari, c.lavoratori, a, 1);
      p.pulitoHa = p.aratoHa = p.arato2Ha = p.erpicatoHa = p.seminatoHa = p.sarchiatoHa = c.ettari; // campi curati l'anno prima
    }
    return e;
  }

  // ---------- calendario ----------
  /** primo giorno (0..364) e numero di giorni del passo corrente */
  giorniPasso(p = this.passo): { giorno: number; giorni: number; anno: number } {
    const P = this.dati.passiPerAnno;
    // i passi iniziano dal giorno di inizio partita; ogni anno ha esattamente P passi che coprono 365 giorni
    const k = p % P, anno = Math.floor(p / P);
    const a = Math.floor((k * 365) / P), b = Math.floor(((k + 1) * 365) / P);
    return { giorno: (this.dati.giornoInizio + a) % 365, giorni: b - a, anno };
  }

  // ---------- conteggi ----------
  kcalFamiglia(f: Famiglia): number {
    const K = this.dati.kcalGiorno;
    return f.uomini * K.uomini + f.donne * K.donne + f.anziani * K.anziani + f.bambini * K.bambini;
  }
  popolazione(): number { let n = 0; for (const f of this.famiglie) n += f.uomini + f.donne + f.anziani + f.bambini; return n; }
  scorteTotali(): Scorte {
    const t = { ...this.granaio };
    for (const a of ALIMENTI) t[a] += this.semente[a];
    for (const f of this.famiglie) for (const r of RISORSE) t[r] += f.scorte[r];
    return t;
  }

  // ---------- passo ----------
  // ---------- posti di lavoro (decisi dal giocatore) ----------
  creaPosto(tipo: TipoPosto, ettari: number, lavoratoriVoluti: number, coltura?: Alimento, priorita = 0,
    luogo?: { zona: Poligono; distanzaM: number; extraPonteM?: number }, disbosca: false | "porta" | "debbio" = false): Posto {
    if (tipo === "campo" && !coltura) throw new Error("Un campo ha bisogno di una coltura");
    if (!(ettari >= 0) || !Number.isInteger(lavoratoriVoluti) || lavoratoriVoluti < 0) throw new Error("Posto non valido");
    const p: Posto = { id: this.nextPosto++, tipo, coltura: tipo === "campo" ? coltura : undefined, ettari, lavoratoriVoluti,
      priorita, fissate: [], pulitoHa: 0, aratoHa: 0, arato2Ha: 0, erpicatoHa: 0, seminatoHa: 0, sarchiatoHa: 0, raccoltoHa: 0, covoniKg: 0, distanzaM: 0 };
    if (luogo) {
      if (!(luogo.distanzaM >= 0)) throw new Error("Distanza non valida");
      p.distanzaM = luogo.distanzaM; p.zona = luogo.zona.map(([x, y]) => [x, y] as [number, number]);
      if (luogo.extraPonteM) p.extraPonteM = luogo.extraPonteM;
    }
    if (disbosca && tipo === "bosco") { p.disbosca = true; p.debbio = disbosca === "debbio"; p.avanzoGiorni = 0; p.finito = false; }
    if (tipo === "cantiere") p.cantiere = { restaGiornate: 0, credito: 0, perGiorno: 0 };
    if (tipo === "pascolo") p.pastori = 0;
    if (tipo === "fieno") p.falciatoHa = 0;
    if (tipo === "coltura") p.fattoMese = 0;
    this.posti.push(p);
    this.daRiassegnare = true;
    return p;
  }
  private posto(id: number): Posto { const p = this.posti.find((q) => q.id === id); if (!p) throw new Error(`Posto ${id} inesistente`); return p; }
  setLavoratori(id: number, n: number) { if (!Number.isInteger(n) || n < 0) throw new Error("Numero non valido"); this.posto(id).lavoratoriVoluti = n; this.libera(id, n); this.daRiassegnare = true; }
  /** cambia gli ettari di un campo; se si riduce sotto il seminato, la parte tolta va persa */
  setEttari(id: number, ha: number) {
    if (!(ha >= 0)) throw new Error("Ettari non validi");
    const p = this.posto(id); p.ettari = ha;
    for (const f of FASI_PREPARAZIONE) p[ETTARI_FASE[f]] = Math.min(p[ETTARI_FASE[f]], ha);
    if (p.seminatoHa > ha) { p.seminatoHa = ha; p.sarchiatoHa = Math.min(p.sarchiatoHa, ha); p.raccoltoHa = Math.min(p.raccoltoHa, ha); }
    this.terra?.aggiornaCampo(this, id);
  }
  setPriorita(id: number, p: number) { this.posto(id).priorita = p; }
  /** gestione diretta: la famiglia lavora qui per prima (una famiglia può essere fissata in un solo posto) */
  fissaFamiglia(id: number, famiglia: number, fissa = true) {
    for (const p of this.posti) p.fissate = p.fissate.filter((f) => f !== famiglia);
    if (fissa) this.posto(id).fissate.push(famiglia);
  }
  /** chiude il posto: quello che è seminato e non ancora raccolto va perso */
  chiudiPosto(id: number) {
    this.posto(id); this.posti = this.posti.filter((p) => p.id !== id);
    this.libera(id, 0); this.fasi = this.fasi.filter((f) => f.posto !== id); this.daRiassegnare = true;
    this.terra?.aggiornaCampo(this, id);
  }

  /** nel posto restano al massimo `max` persone scelte dalle famiglie: le altre sono subito disponibili */
  private libera(id: number, max: number) {
    let prima = 0, resta = max;
    this.assegnati = this.assegnati.filter((a) => {
      if (a.posto !== id) return true;
      prima += a.n; a.n = Math.min(a.n, resta); resta -= a.n;
      return a.n > 0;
    });
    // il cantiere ha già in conto le giornate di tutti: chi se ne va porta via le sue
    const c = this.posti.find((p) => p.id === id)?.cantiere;
    if (c && prima > max) { c.credito *= max / prima; c.perGiorno *= max / prima; }
  }

  /** adulti senza lavoro in questa giornata, per famiglia (chi è in gestione diretta non conta) */
  adultiLiberi(): Map<number, number> {
    const liberi = new Map(this.famiglie.map((f) => [f.id, adultiDi(f)]));
    const togli = (fam: number, n: number) => { if (liberi.has(fam)) liberi.set(fam, Math.max(0, liberi.get(fam)! - n)); };
    for (const pid of this.diretti.keys()) togli(famigliaDiPersona(pid), 1);
    for (const a of this.assegnati) togli(a.famiglia, a.n);
    for (const [fam, n] of this.riparatori) togli(fam, n);
    return liberi;
  }
  /** chi lavora in un posto adesso (anche i mandati dal giocatore) e le giornate utili che fa in un giorno: esperienza, luce, riposo e acqua compresi */
  forzaPosto(p: Posto): { persone: number; giornate: number } {
    const L = this.dati.lavoro, m = this.mestiereDi(p), { giorno, giorni } = this.giorniPasso(), luce = this.caseDati?.giorno ? fattoreLuce(giorno, giorni, this.caseDati.giorno) : 1; let persone = 0, giornate = 0;
    if (!this.fasi.some((f) => f.posto === p.id)) return { persone, giornate };
    const conta = (fam: number, n: number) => { const f = this.famiglie.find((q) => q.id === fam); if (!f) return; persone += n; giornate += n * L.giorniLavoroPerAdulto * this.efficienza(f, m) * luce * this.inForze(f); };
    for (const a of this.assegnati) if (a.posto === p.id) conta(a.famiglia, a.n);
    for (const [pid, posto] of this.diretti) if (posto === p.id) conta(famigliaDiPersona(pid), 1);
    return { persone, giornate };
  }
  /** persone al lavoro adesso (cambia anche dentro la giornata, quando un lavoro finisce o comincia) */
  occupatiOra(): number {
    const attivi = new Set(this.fasi.map((f) => f.posto));
    let n = 0;
    for (const a of this.assegnati) n += a.n;
    for (const posto of this.diretti.values()) if (attivi.has(posto)) n++;
    return n;
  }

  /**
   * Dentro la giornata (richiesta utente 2026-12-22): chi ha finito un lavoro è subito disponibile e va dove manca gente,
   * senza aspettare il passo dopo. `restano` = giorni che mancano alla fine della giornata simbolica.
   * I cantieri ricevono subito le giornate di chi arriva; per gli altri posti il lavoro si conta a fine passo, come sempre.
   */
  riassegna(restano: number): void {
    this.daRiassegnare = false;
    const { giorno, giorni } = this.giorniPasso(), L = this.dati.lavoro;
    const luce = this.caseDati?.giorno ? fattoreLuce(giorno, giorni, this.caseDati.giorno) : 1;
    const liberi = this.adultiLiberi(), FI = this.filiera;
    // gli attrezzi si contano da quelli che ci sono (stato salvato); l'usura di queste giornate in più non si conta [semplificazione]
    FI?.attrezziLiberi();
    const calzari = FI ? FI.fattoreCalzari(this) : 1;
    this.revisione++;
    for (const p of [...this.posti].sort((a, b) => b.priorita - a.priorita || a.id - b.id)) {
      const { fase, utili, resta } = this.daFare(p, giorno, giorni);
      if (!fase || resta <= 0 || (p.tipo !== "pascolo" && this.isolato?.(p))) continue;
      const cantiere = fase === "cantiere", giorniLavoro = cantiere ? Math.min(utili, restano) : utili;
      const diretti = [...this.diretti.values()].some((x) => x === p.id);
      if (diretti && !this.fasi.some((f) => f.posto === p.id)) this.fasi.push({ posto: p.id, fase });
      const cammino = fase === "taglio" || fase === "pascolo" ? 1 : this.fattoreCammino(p);
      const rende = luce * calzari * (FI ? FI.attrezziPer(fase, Math.max(1, p.lavoratoriVoluti)) : 1);
      const perPersona = giorniLavoro * L.giorniLavoroPerAdulto * L.efficienzaBase * cammino * rende;
      if (perPersona <= 0) continue;
      const presenti = this.assegnati.reduce((n, a) => n + (a.posto === p.id ? a.n : 0), 0);
      const servono = ARANO(fase) ? this.servonoAratura(p, fase, resta, perPersona) : Math.ceil(resta / perPersona - 1e-9);
      // il resto di un cantiere è già al netto delle giornate di chi c'è; negli altri posti no
      let mancano = Math.min(this.voluti(p) - presenti, (p.postiMax ?? Infinity) - presenti, cantiere ? servono : servono - presenti), giornate = 0;
      const mestiere = this.mestiereDi(p), soloUomini = this.soloUomini(p);
      for (const f of this.candidati(p, mestiere)) {
        if (mancano <= 0) break;
        const gia = this.assegnati.find((a) => a.posto === p.id && a.famiglia === f.id);
        const n = Math.min(liberi.get(f.id) ?? 0, mancano, soloUomini ? f.uomini - (gia?.n ?? 0) : Infinity);
        if (n <= 0) continue;
        liberi.set(f.id, liberi.get(f.id)! - n); mancano -= n;
        if (gia) gia.n += n; else this.assegnati.push({ posto: p.id, famiglia: f.id, n });
        if (!this.fasi.some((x) => x.posto === p.id)) this.fasi.push({ posto: p.id, fase });
        if (cantiere) { const g = n * giorniLavoro * L.giorniLavoroPerAdulto; this.terra?.segnaComune(f.id, g); this.mercato?.segna(f.id, "cantiere", g); }
        giornate += n * giorniLavoro * L.giorniLavoroPerAdulto * this.efficienza(f, mestiere) * rende
          * this.inForze(f) * (this.case.size ? this.fattoreCammino(p, f.id) : cammino);
      }
      if (cantiere && giornate > 0) {
        const c = p.cantiere!;
        c.credito += Math.min(giornate, resta); c.perGiorno = Math.max(c.credito, c.perGiorno * restano + giornate) / Math.max(1, restano);
      }
    }
  }
  /** persone volute in un posto: sulla loro terra le famiglie ci vanno anche oltre il numero del giocatore, se il campo non è fermo */
  private voluti(p: Posto): number {
    const T = this.terra, n = p.lavoratoriVoluti;
    return T && n > 0 && p.tipo === "campo" ? Math.max(n, Math.ceil(((p.ettari * 10_000 - T.comuneM2(p)) / 10_000) * T.dati.lavoratoriHaFamiglia - 1e-6)) : n;
  }
  /** mestieri da uomini (fabbro, conciatore…): dalla famiglia non vengono più persone dei suoi uomini */
  private soloUomini(p: Posto): boolean {
    if (p.tipo === "traghetto") return true;
    const chi = p.tipo === "bottega" ? this.filiera?.mestieri.mestieri[p.mestiere!]?.chi : undefined;
    return !!chi && !chi.includes("donne");
  }
  /** famiglie in ordine di scelta per un posto: fissate dal giocatore, chi ci ha la sua terra, chi ha poche scorte (terra.ts), poi le più esperte, poi le più vicine */
  private candidati(p: Posto, mestiere: string): Famiglia[] {
    if (p.tipo === "traghetto") { // la famiglia della chiatta, poi chi il giocatore ha messo qui, poi chi aiuta
      const L = this.perChiatta(p), sua = L.filter((f) => f.id === p.famiglia), messe = L.filter((f) => f.id !== p.famiglia && p.fissate.includes(f.id));
      return [...sua, ...messe, ...L.filter((f) => !sua.includes(f) && !messe.includes(f))];
    }
    const mia = this.terra?.quote.get(p.id), sua = (f: Famiglia) => (mia?.has(f.id) ? 1 : 0);
    // chi ha la dispensa quasi vuota si fa avanti per primo: nei campi si guadagna il raccolto, altrove il cibo del tesoro
    const povere = new Set(this.terra && p.tipo !== "bottega" ? this.famiglie.filter((f) => this.terra!.bisognosa(this, f)).map((f) => f.id) : []);
    const povera = (f: Famiglia) => (povere.has(f.id) ? 1 : 0);
    return [
      ...p.fissate.map((id) => this.famiglie.find((f) => f.id === id)).filter((f): f is Famiglia => !!f),
      ...this.famiglie.filter((f) => !p.fissate.includes(f.id))
        .sort((a, b) => sua(b) - sua(a) || povera(b) - povera(a) || this.esperienzaDi(b, mestiere) - this.esperienzaDi(a, mestiere)
          || (this.case.size ? this.distanzaDa(p, a.id) - this.distanzaDa(p, b.id) : 0) || a.id - b.id), // a pari esperienza, chi abita più vicino
    ];
  }

  /** famiglie adatte alla chiatta: prima chi ha abbastanza uomini, poi le più esperte, poi le più vicine */
  private perChiatta(p: Posto): Famiglia[] {
    const n = p.postiMax ?? 2, basta = (f: Famiglia) => (f.uomini >= n ? 1 : 0), d = (f: Famiglia) => (this.case.size ? this.distanzaDa(p, f.id) : 0);
    return this.famiglie.filter((f) => f.uomini > 0).sort((a, b) => basta(b) - basta(a) || this.esperienzaDi(b, "traghettatore") - this.esperienzaDi(a, "traghettatore") || d(a) - d(b) || a.id - b.id);
  }
  /** Una chiatta è di una famiglia sola, e resta sua finché la famiglia c'è (anche se per un po' non ha uomini). */
  private famigliaDellaChiatta(p: Posto) {
    if (p.famiglia !== undefined && this.famiglie.some((f) => f.id === p.famiglia)) return;
    const altre = new Set(this.posti.map((q) => (q !== p && q.tipo === "traghetto" ? q.famiglia : undefined))), L = this.perChiatta(p), f = L.find((q) => !altre.has(q.id)) ?? L[0];
    if (f) p.famiglia = f.id; else delete p.famiglia;
    delete p.pedaggio;
  }
  /** il giocatore dà la chiatta a un'altra famiglia: la prossima in ordine di uomini e vicinanza */
  cambiaFamigliaChiatta(id: number): number | null {
    const p = this.posto(id); if (p.tipo !== "traghetto") throw new Error("Questo posto non è una chiatta");
    const L = this.perChiatta(p).sort((a, b) => a.id - b.id), adatte = L.filter((f) => f.uomini >= (p.postiMax ?? 2)), giro = adatte.length > 1 ? adatte : L;
    const f = giro.find((q) => q.id > (p.famiglia ?? -1)) ?? giro[0]; if (!f || f.id === p.famiglia) return null;
    p.famiglia = f.id; delete p.pedaggio; this.libera(id, 0); this.daRiassegnare = true; return f.id;
  }

  /** parte della giornata che resta per lavorare dopo andata e ritorno (minimo 0) */
  fattoreCammino(p: Posto, famiglia?: number): number {
    const T = this.dati.lavoro.trasporto;
    const d = famiglia !== undefined ? this.distanzaDa(p, famiglia) : p.distanzaM;
    if (!T || d <= 0) return 1;
    return Math.max(0, 1 - (2 * d) / (T.velocitaMh * T.oreLavoro));
  }
  /** metri di cammino dal posto: dalla capanna della famiglia se ce l'ha (thread casa), altrimenti dal villaggio */
  distanzaDa(p: Posto, famiglia: number): number {
    const c = this.case.get(famiglia), T = this.dati.lavoro.trasporto;
    if (!c || !T || p.distanzaM <= 0) return p.distanzaM;
    const m = distanzaCasaM(c, p.zona, this.cellM, T.fattorePercorso);
    return m === null || m === undefined ? p.distanzaM : m + (p.extraPonteM ?? 0);
  }
  /** legna portata al villaggio per giornata-uomo: tagliare + viaggi a spalla (andata e ritorno per ogni carico) */
  legnaPerGiorno(p: Posto): number {
    const L = this.dati.lavoro, T = L.trasporto, k = L.bosco.legnaKgPerGiornoLavoro;
    if (!T || p.distanzaM <= 0) return k;
    const viaggioGiorni = (2 * p.distanzaM) / (T.velocitaMh * T.oreLavoro);
    return 1 / (1 / k + viaggioGiorni / T.caricoLegnaKg);
  }

  /** coppie di buoi aggiogate in un posto (servono anche i bifolchi: uno per coppia) */
  private coppieBuoi(p: Posto): number {
    const A = this.animali; if (!A) return 0;
    const n = Math.floor((A.assegnati.get(p.id)?.bue ?? 0) / A.dati.aratura.buoiPerCoppia);
    return this.filiera ? Math.min(n, this.filiera.coppiePossibili()) : n; // un aratro e un giogo per coppia
  }
  /** quante giornate di zappa vale una giornata di bifolco con la sua coppia (Plinio: uno iugero al giorno) */
  private moltBifolco(p: Posto, fase: Fase): number {
    const A = this.animali!, C = this.dati.lavoro.colture[p.coltura!];
    const quota = this.fasiPreparazione(p.coltura!).find((f) => f.fase === fase)?.quota ?? 1;
    // una coppia fa un passaggio d'aratro su 0,25 ha al giorno: vale le giornate di zappa di quel solo lavoro
    return Math.max(1, (A.dati.aratura.haGiornoCoppia * C.lavoroAraturaHa * quota) / A.dati.aratura.personePerCoppia);
  }
  /** persone che servono per arare `resta` giornate di zappa, se ognuna rende `perPersona`: prima i bifolchi con i buoi */
  private servonoAratura(p: Posto, fase: Fase, resta: number, perPersona: number): number {
    const k = this.coppieBuoi(p) * (this.animali?.dati.aratura.personePerCoppia ?? 0);
    if (k <= 0 || perPersona <= 0) return Math.ceil(resta / perPersona - 1e-9);
    const m = this.moltBifolco(p, fase);
    if (resta <= k * m * perPersona) return Math.ceil(resta / (m * perPersona) - 1e-9);
    return k + Math.ceil((resta - k * m * perPersona) / perPersona - 1e-9);
  }
  /** legna per giornata-uomo con gli animali del posto: buoi a strascico e asini col basto portano, le persone tagliano e guidano.
   *  Senza animali (o senza trasporto) è legnaPerGiorno. lavoro = giornate-uomo del passo, utili = giorni del passo. */
  legnaPerGiornoConAnimali(p: Posto, presi: number, lavoro: number, utili: number): number {
    const base = this.legnaPerGiorno(p), A = this.animali, T = this.dati.lavoro.trasporto;
    if (!A || !T || presi <= 0 || lavoro <= 0 || p.distanzaM <= 0 || !A.assegnati.has(p.id)) return base;
    const t = A.trasportoGiorno(p.id, p.distanzaM, presi, T);
    if (t.kg <= 0) return base;
    const k = this.dati.lavoro.bosco.legnaKgPerGiornoLavoro;
    const carri = this.filiera?.bonusCarri(A.assegnati.get(p.id)!.bue, utili, true) ?? 1;
    const portabili = t.kg * carri * utili * (A.dati.fatica.giorniLavoroMese / 30); // gli animali riposano qualche giorno
    const taglio = Math.max(0, lavoro - (t.persone / presi) * lavoro); // le guide non tagliano
    // quel che gli animali non riescono a portare lo portano a spalla i tagliatori
    const kg = taglio * k <= portabili ? taglio * k : portabili + (taglio - portabili / k) * base;
    return kg / lavoro;
  }

  mestiereDi(p: Posto): string {
    if (p.tipo === "bottega") return p.mestiere!;
    if (p.tipo === "cantiere") return p.mestiere ?? this.mestiereCantieri();
    if (p.tipo === "traghetto") return "traghettatore";
    if (p.tipo === "acqua") return "acquaiolo";
    if (p.tipo === "pascolo") return "pastore";
    if (p.tipo === "fieno" || p.tipo === "coltura") return this.dati.lavoro.colture.farro.mestiere; // falciare, potare, vendemmiare: contadini
    return p.tipo === "bosco" ? this.dati.lavoro.bosco.mestiere : this.dati.lavoro.colture[p.coltura!].mestiere;
  }
  /** mestiere generico dei cantieri */
  mestiereCantieri(): string { return this.dati.lavoro.cantieri?.mestiere ?? "costruttore"; }
  /** esperienza 0..100 che conta in un mestiere: la sua, o quella di un mestiere che vale altrettanto (cantieri.valeCome) */
  esperienzaDi(f: Famiglia, mestiere: string): number {
    let v = f.esperienza[mestiere] ?? 0;
    for (const m of this.dati.lavoro.cantieri?.valeCome?.[mestiere] ?? []) v = Math.max(v, f.esperienza[m] ?? 0);
    return v;
  }
  private resaDi(esperienza: number): number {
    const L = this.dati.lavoro;
    return L.efficienzaBase + (esperienza / 100) * (L.efficienzaEsperto - L.efficienzaBase);
  }
  efficienza(f: Famiglia, mestiere: string): number { return this.resaDi(this.esperienzaDi(f, mestiere)); }

  // ---------- cantieri guidati da un mestiere (edifici.ts, ponti.ts) ----------
  /** chi lavora adesso in un posto: famiglia → adulti (anche quelli mandati a mano) */
  squadra(id: number): Map<number, number> {
    const s = new Map<number, number>(), piu = (f: number, n: number) => s.set(f, (s.get(f) ?? 0) + n);
    for (const a of this.assegnati) if (a.posto === id) piu(a.famiglia, a.n);
    for (const [pid, posto] of this.diretti) if (posto === id) piu(famigliaDiPersona(pid), 1);
    return s;
  }
  /** esperienza media di chi lavora adesso in un posto; null = nessuno */
  esperienzaSquadra(id: number, mestiere: string): number | null {
    let n = 0, tot = 0;
    for (const [fam, k] of this.squadra(id)) { const f = this.famiglie.find((q) => q.id === fam); if (f) { n += k; tot += k * this.esperienzaDi(f, mestiere); } }
    return n ? tot / n : null;
  }
  /** comincia una fase di un altro mestiere: le giornate già in conto rendono secondo l'esperienza della squadra in quello nuovo */
  guidaCantiere(p: Posto, mestiere: string): void {
    const prima = this.mestiereDi(p);
    if (mestiere === prima) return;
    const a = this.esperienzaSquadra(p.id, prima), b = this.esperienzaSquadra(p.id, mestiere), c = p.cantiere;
    if (c && a !== null && b !== null) { const k = this.resaDi(b) / this.resaDi(a); c.credito *= k; c.perGiorno *= k; }
    if (mestiere === this.mestiereCantieri()) delete p.mestiere; else p.mestiere = mestiere;
  }
  /** un giorno di lavoro vero in un cantiere guidato: impara chi c'è, nel mestiere della fase. `quota` = parte della giornata lavorata */
  pratica(p: Posto, quota: number): void {
    if (!(quota > 0)) return;
    const g = (this.dati.lavoro.esperienzaGuadagnoPerPasso * this.dati.passiPerAnno / 365) * Math.min(1, quota), m = this.mestiereDi(p);
    for (const [fam, n] of this.squadra(p.id)) {
      const f = this.famiglie.find((q) => q.id === fam);
      if (f) f.esperienza[m] = Math.min(100, (f.esperienza[m] ?? 0) + g * Math.min(1, n / Math.max(1, adultiDi(f))));
    }
  }
  /** esperienza della famiglia più brava in un mestiere: il capomastro che c'è al villaggio */
  migliore(mestiere: string): number { return this.famiglie.reduce((v, f) => (adultiDi(f) > 0 ? Math.max(v, this.esperienzaDi(f, mestiere)) : v), 0); }
  /** resa media dei `n` adulti più esperti: per stimare i giorni di un cantiere prima di aprirlo */
  resaMigliori(mestiere: string, n: number): number {
    let resta = n, tot = 0;
    for (const f of [...this.famiglie].sort((a, b) => this.esperienzaDi(b, mestiere) - this.esperienzaDi(a, mestiere) || a.id - b.id)) {
      const k = Math.min(resta, adultiDi(f)); tot += k * this.efficienza(f, mestiere); resta -= k;
      if (resta <= 0) break;
    }
    return n > resta ? tot / (n - resta) : this.resaDi(0);
  }

  /** lavori di preparazione della coltura con la loro quota delle giornate di aratura (senza quote: una sola aratura) */
  fasiPreparazione(c: Alimento): { fase: FasePreparazione; quota: number }[] {
    const q = this.dati.lavoro.colture[c].quoteAratura;
    if (!q) return [{ fase: "aratura", quota: 1 }];
    return FASI_PREPARAZIONE.filter((f) => (q[f] ?? 0) > 0).map((f) => ({ fase: f, quota: q[f]! }));
  }
  /** ettari pronti per la semina (finito l'ultimo lavoro di preparazione) */
  prontoHa(p: Posto): number { const f = this.fasiPreparazione(p.coltura!); return p[ETTARI_FASE[f[f.length - 1].fase]]; }
  /** il prossimo lavoro di preparazione: ognuno va solo dove è finito il precedente (a strisce, uno dietro l'altro) */
  private prossimaPreparazione(p: Posto): { fase: FasePreparazione; quota: number; resta: number; lim: number } | null {
    let lim = p.ettari;
    for (const f of this.fasiPreparazione(p.coltura!)) {
      const v = p[ETTARI_FASE[f.fase]];
      if (v < lim - 1e-9) return { ...f, resta: lim - v, lim };
      lim = v;
    }
    return null;
  }

  /** aia dove si portano i covoni di questo campo (null = si trebbia sul campo) */
  aiaDi(p: Posto): Aia | null {
    if (!this.dati.lavoro.aia) return null;
    const r = this.aiaDelPosto.get(p.id);
    return r ? this.aie.find((a) => a.id === r.aia) ?? null : null;
  }
  /** giornate-uomo per portare 1 kg di grano in covoni dal campo all'aia (andata e ritorno per ogni carico) */
  giornatePortaKg(p: Posto): number {
    const D = this.dati.lavoro.aia, T = this.dati.lavoro.trasporto, r = this.aiaDelPosto.get(p.id);
    if (!D || !T || !r || r.m <= 0) return 0;
    return (2 * r.m) / (T.velocitaMh * T.oreLavoro) / D.granoKgViaggio;
  }
  /** paglia disponibile per i cantieri: prima quella sulle aie, poi quella sciolta */
  /** giornate di ogni fase per un'aiata di `kg` (quote dai dati; senza quote tutto in una fase) */
  giornateFaseAiata(t: Aiata): number {
    const C = this.dati.lavoro.colture[t.coltura], q = this.dati.lavoro.aia?.quoteFasi ?? [0, 1, 0, 0];
    return (t.kg / C.resaKgHa) * C.lavoroTrebbiaturaHa * q[t.fase - 1];
  }
  /** quanto manca dell'aiata in corso, in giornate */
  private restaAiata(t: Aiata): number {
    let r = this.giornateFaseAiata(t) - t.fatto;
    for (let f = t.fase + 1; f <= 4; f++) r += this.giornateFaseAiata({ ...t, fase: f as Aiata["fase"] });
    return Math.max(0, r);
  }
  /** Lavoro sull'aia: un'aiata alla volta, fase dopo fase (stendere, battere, spagliare, ventilare). Si comincia un'aiata nuova
   *  solo coi covoni della coltura `a`; l'aiata già stesa si finisce comunque. Ritorna le giornate avanzate. */
  private lavoraAia(A: Aia, a: Alimento, lavoro: number, trebbiato: (col: Alimento, kg: number) => void): number {
    const D = this.dati.lavoro.aia!;
    for (let giri = 0; lavoro > 1e-9 && giri < 100_000; giri++) {
      if (!A.aiata) {
        if (A.covoni[a] <= 0) break;
        const kg = Math.min(A.covoni[a], D.kgAiata ?? A.covoni[a]);
        A.covoni[a] -= kg; A.aiata = { coltura: a, kg, fase: 1, fatto: 0 };
      }
      const t = A.aiata, serve = this.giornateFaseAiata(t), d = Math.min(lavoro, serve - t.fatto);
      t.fatto += d; lavoro -= d;
      if (t.fatto < serve - 1e-9) break;
      if (t.fase === 3) A.pagliaKg += Math.round(t.kg * D.pagliaKgPerKgGrano);
      if (t.fase === 4) {
        A.pulaKg = (A.pulaKg ?? 0) + Math.round(t.kg * (D.pulaKgPerKgGrano ?? 0));
        delete A.aiata; trebbiato(t.coltura, t.kg);
      } else { t.fase = (t.fase + 1) as Aiata["fase"]; t.fatto = 0; }
    }
    return lavoro;
  }
  pagliaDisponibile(): number { return this.pagliaKg + this.aie.reduce((t, a) => t + a.pagliaKg, 0); }
  /** materiale raccolto prima e pronto per i cantieri: paglia (aie), argilla e pietra (raccoglitori) */
  materialePronto(m: string): number { return m === "paglia" ? this.pagliaDisponibile() + this.canneDaTetto() : this.filiera?.merci[m] ?? 0; }
  prendiMateriale(m: string, kg: number): number {
    if (m !== "paglia") return this.filiera?.prendi(this, m, kg) ?? 0;
    const p = this.prendiPaglia(kg);
    return p + (kg > p ? this.filiera?.prendi(this, "canne", Math.min(kg - p, this.canneDaTetto())) ?? 0 : 0); // finita la paglia, tetti di canne
  }
  /** canne oltre la scorta per i cesti: coprono i tetti quando manca la paglia */
  private canneDaTetto(): number { const F = this.filiera; return F ? Math.max(0, Math.floor((F.merci.canne ?? 0) - F.obiettivo(this, "canne"))) : 0; }
  prendiPaglia(kg: number): number {
    let preso = 0;
    for (const a of this.aie) { const d = Math.min(a.pagliaKg, kg - preso); a.pagliaKg -= d; preso += d; }
    const d = Math.min(this.pagliaKg, kg - preso); this.pagliaKg -= d; preso += d;
    return preso;
  }

  /** Cosa c'è da fare in un posto in questo passo: fase, giorni utili e giornate-uomo che mancano (Infinity = senza fine).
   *  Una fase per passo, in ordine di urgenza: mietitura, trebbiatura, semina, aratura, sarchiatura. */
  private daFare(p: Posto, giorno: number, giorni: number): { fase: Fase | null; utili: number; resta: number } {
    if (p.tipo === "cantiere") { const r = Math.max(0, (p.cantiere?.restaGiornate ?? 0) - (p.cantiere?.credito ?? 0)); return r > 1e-9 ? { fase: "cantiere", utili: giorni, resta: r } : { fase: null, utili: 0, resta: 0 }; }
    if (p.tipo === "traghetto") return this.piena?.() ? { fase: null, utili: 0, resta: 0 } : { fase: "traghetto", utili: giorni, resta: Infinity };
    if (p.tipo === "acqua") return this.cisternaPiena?.(p) ? { fase: null, utili: 0, resta: 0 } : { fase: "acqua", utili: giorni, resta: Infinity };
    // pastori: tutto l'anno, quanti ne chiede il giocatore (il gregge senza custodi perde capi: greggi.ts)
    if (p.tipo === "pascolo") return p.gregge !== undefined ? { fase: "pascolo", utili: giorni, resta: Infinity } : { fase: null, utili: 0, resta: 0 };
    if (p.tipo === "fieno") {
      const F = this.fienagione;
      if (!F || !F.mesi.length) return { fase: null, utili: 0, resta: 0 };
      const a = Math.min(...F.mesi), b = Math.max(...F.mesi), u = giorniInFinestra(giorno, giorni, [MESE_INIZIO[a], b < 11 ? MESE_INIZIO[b + 1] - 1 : 364]);
      const r = (p.ettari - (p.falciatoHa ?? 0)) * F.giornateHa;
      return u > 0 && r > 1e-9 ? { fase: "fienagione", utili: u, resta: r } : { fase: null, utili: 0, resta: 0 };
    }
    if (p.tipo === "bosco") return p.finito ? { fase: null, utili: 0, resta: 0 } : { fase: "taglio", utili: giorni, resta: Infinity };
    if (p.tipo === "coltura") {
      const m = this.colturePermanenti?.lavoroMese(p), r = m ? m.voluto - (p.fattoMese ?? 0) : 0;
      return m && r > 1e-9 ? { fase: m.fase, utili: giorni, resta: r } : { fase: null, utili: 0, resta: 0 };
    }
    if (p.tipo === "bottega") {
      const r = this.filiera && (p.lavoratoriVoluti > 0 || [...this.diretti.values()].includes(p.id)) ? this.filiera.restaGiornate(this, p) : 0;
      return r > 1e-9 ? { fase: "bottega", utili: giorni, resta: r } : { fase: null, utili: 0, resta: 0 };
    }
    const C = this.dati.lavoro.colture[p.coltura!];
    const fin = (w: [number, number]) => giorniInFinestra(giorno, giorni, w);
    let u = fin(C.mietitura);
    if (u > 0 && p.seminatoHa > p.raccoltoHa) return { fase: "mietitura", utili: u, resta: (p.seminatoHa - p.raccoltoHa) * C.lavoroMietituraHa };
    u = fin(C.trebbiatura);
    if (u > 0) {
      const A = this.aiaDi(p), sullAia = A ? A.covoni[p.coltura!] : 0, inCorso = A?.aiata ? this.restaAiata(A.aiata) : 0;
      if (p.covoniKg > 0 || sullAia > 0 || inCorso > 0)
        return { fase: "trebbiatura", utili: u, resta: p.covoniKg * this.giornatePortaKg(p) + ((p.covoniKg + sullAia) / C.resaKgHa) * C.lavoroTrebbiaturaHa + inCorso };
    }
    u = fin(C.semina);
    const pronto = this.prontoHa(p), prep = this.prossimaPreparazione(p);
    if (u > 0 && p.raccoltoHa === 0 && p.seminatoHa < pronto) return { fase: "semina", utili: u, resta: (pronto - p.seminatoHa) * C.lavoroSeminaHa };
    u = fin(C.aratura);
    if (u > 0 && p.raccoltoHa === 0 && p.seminatoHa === 0 && prep) return { fase: prep.fase, utili: u, resta: prep.resta * C.lavoroAraturaHa * prep.quota };
    // si prepara la terra anche durante la semina, se quella pronta non basta
    u = fin(C.semina);
    if (u > 0 && p.raccoltoHa === 0 && prep) return { fase: prep.fase, utili: u, resta: prep.resta * C.lavoroAraturaHa * prep.quota };
    u = fin(C.sarchiatura);
    if (u > 0 && p.sarchiatoHa < p.seminatoHa) return { fase: "sarchiatura", utili: u, resta: (p.seminatoHa - p.sarchiatoHa) * C.lavoroSarchiaturaHa };
    return { fase: null, utili: 0, resta: 0 };
  }

  /** Assegna gli adulti ai posti (priorità, poi famiglie fissate, poi i più esperti) e fa il lavoro del passo. */
  private lavora(giorno: number, giorni: number): EsitoLavoro {
    const L = this.dati.lavoro;
    const es: EsitoLavoro = { adulti: 0, occupati: 0, aratoHa: 0, seminatoHa: 0, sarchiatoHa: 0, raccoltoKg: 0, trebbiatoKg: 0, persoHa: 0, persoCovoniKg: 0, persoSenzaAiaKg: 0, legnaKg: 0, sementeMancante: false, boscoVuoto: 0, camminoGiorni: 0, mancanti: 0 };
    const liberi = new Map<number, number>();
    for (const f of this.famiglie) { liberi.set(f.id, adultiDi(f)); es.adulti += adultiDi(f); }
    // gestione diretta: chi è mandato in un posto o tenuto al villaggio non è più disponibile per le scelte delle famiglie
    const forzati = new Map<number, number[]>(); // posto → famiglie (una voce per persona)
    for (const [pid, posto] of this.diretti) {
      const fam = famigliaDiPersona(pid);
      if (!liberi.has(fam) || (liberi.get(fam) ?? 0) <= 0) continue;
      liberi.set(fam, (liberi.get(fam) ?? 0) - 1);
      if (posto > 0) { const l = forzati.get(posto) ?? []; l.push(fam); forzati.set(posto, l); }
    }
    this.assegnati = []; this.fasi = []; this.aieConAnimali.clear();
    const FI = this.filiera;
    FI?.inizioPasso(this);
    this.terra?.inizioPasso(this);
    const calzari = FI ? FI.fattoreCalzari(this) : 1; // scalzi si lavora e si cammina peggio
    // il grano trebbiato sulle aie nel passo prima arriva al granaio
    for (const A of this.aie) for (const a of ALIMENTI) { if (this.terra) this.terra.distribuisci(this, a, A.grano[a]); else this.granaio[a] += A.grano[a]; A.grano[a] = 0; }
    const lavorato = new Map<number, Map<string, number>>(); // famiglia → mestiere → adulti impiegati
    for (const p of this.posti) if (p.tipo === "pascolo") p.pastori = 0; else if (p.tipo === "traghetto") p.traghettatori = 0;
    // luce: d'inverno le giornate sono corte e si lavora meno (media dell'anno 1, thread casa: giorno.ts)
    const luce = this.caseDati?.giorno ? fattoreLuce(giorno, giorni, this.caseDati.giorno) : 1;
    // riparazioni delle capanne: la famiglia ci mette le sue braccia e la sua legna prima di andare al lavoro
    this.riparate = []; this.riparatori.clear();
    for (const [fid, r] of [...this.riparazioni].sort((a, b) => a[0] - b[0])) {
      const f = this.famiglie.find((q) => q.id === fid), per = giorni * L.giorniLavoroPerAdulto * luce;
      if (!f || per <= 0) continue;
      const n = Math.ceil(r.giornate / per - 1e-9);
      if (n > (liberi.get(fid) ?? 0) || f.scorte.legna < r.legnaKg) continue;
      liberi.set(fid, (liberi.get(fid) ?? 0) - n); f.scorte.legna -= r.legnaKg; this.riparate.push(fid); this.riparatori.set(fid, n);
    }
    // prato falciato: l'erba ricresce, la stagione dopo si rifalcia tutto
    if (this.fienagione && !this.fienagione.mesi.includes(meseDi(giorno % 365))) for (const p of this.posti) if (p.tipo === "fieno" && p.falciatoHa) p.falciatoHa = 0;
    for (const p of this.posti) if (p.tipo === "traghetto") this.famigliaDellaChiatta(p);
    const ordine = [...this.posti].sort((a, b) => b.priorita - a.priorita || a.id - b.id);
    const perId = new Map(this.famiglie.map((f) => [f.id, f]));
    for (const p of ordine) {
      const { fase, utili, resta } = this.daFare(p, giorno, giorni);
      const diretti = forzati.get(p.id) ?? [];
      if (!fase || (p.lavoratoriVoluti === 0 && diretti.length === 0) || resta <= 0) continue;
      if (p.tipo !== "pascolo" && this.isolato?.(p)) continue; // i pastori restano di là col gregge
      const mestiere = this.mestiereDi(p);
      // il cammino per arrivare al campo toglie ore di lavoro (la legna invece paga i viaggi col carico, più sotto)
      const cammino = fase === "taglio" || fase === "pascolo" ? 1 : this.fattoreCammino(p); // i pastori stanno col gregge
      if (cammino <= 0) continue;
      // non prendere più persone di quante servono (stima con l'efficienza più bassa), così restano braccia per gli altri posti
      const perPersona = utili * L.giorniLavoroPerAdulto * L.efficienzaBase * cammino * luce * calzari * (FI ? FI.attrezziPer(fase, Math.max(1, p.lavoratoriVoluti)) : 1);
      const servono = Math.min(this.voluti(p), p.postiMax ?? Infinity, ARANO(fase) ? this.servonoAratura(p, fase!, resta, perPersona) : Math.ceil(resta / perPersona - 1e-9));
      const candidati = this.candidati(p, mestiere), guidato = fase === "cantiere" && !!this.cantiereGuidato?.(p.id);
      let presi = 0, lavoro = 0, esperti = 0;
      const soloUomini = this.soloUomini(p);
      const giornate = new Map<number, number>(); // famiglia → giornate in questo posto (per il raccolto e il lavoro dovuto)
      const lavora1 = (f: Famiglia, n: number) => {
        const g = n * utili * L.giorniLavoroPerAdulto * (p.tipo === "bottega" ? 1 : this.efficienza(f, mestiere)) * luce * calzari * this.inForze(f);
        // con le case il cammino si conta dalla capanna di ogni famiglia
        const cf = fase === "taglio" || fase === "pascolo" || !this.case.size ? cammino : this.fattoreCammino(p, f.id);
        lavoro += g * cf; es.camminoGiorni += g * (1 - cf); esperti += n * this.esperienzaDi(f, mestiere);
        giornate.set(f.id, (giornate.get(f.id) ?? 0) + n * utili * L.giorniLavoroPerAdulto);
        if (guidato) return; // la dà il mondo nei giorni in cui si lavora davvero, al mestiere della fase
        const m = lavorato.get(f.id) ?? new Map<string, number>(); m.set(mestiere, (m.get(mestiere) ?? 0) + n); lavorato.set(f.id, m);
      };
      // i mandati dal giocatore lavorano comunque, anche oltre il numero voluto
      let auto = 0;
      for (const fam of diretti) { const f = perId.get(fam); if (f) { lavora1(f, 1); presi++; } }
      for (const f of candidati) {
        if (auto >= servono) break;
        const n = Math.min(liberi.get(f.id) ?? 0, servono - auto, soloUomini ? f.uomini : Infinity);
        if (n <= 0) continue;
        liberi.set(f.id, (liberi.get(f.id) ?? 0) - n); presi += n; auto += n;
        lavora1(f, n);
        this.assegnati.push({ posto: p.id, famiglia: f.id, n });
      }
      if (presi > 0) this.fasi.push({ posto: p.id, fase });
      es.occupati += presi; es.mancanti += servono - auto;
      // quello che non è nei campi è lavoro per la comunità; se manca poco da fare si contano solo le giornate che servivano
      const quotaVera = fase === "pascolo" || fase === "bottega" || fase === "traghetto" || fase === "acqua" ? 1 : Math.min(1, resta / Math.max(1e-9, lavoro));
      if (this.terra) for (const [fam, g] of giornate) if (p.tipo === "campo") this.terra.segnaCampo(p.id, fam, g * quotaVera); else { this.terra.segnaComune(fam, g * quotaVera); this.mercato?.segna(fam, Mercato.lavoroDi(p, fase), g * quotaVera); }
      if (fase === "pascolo") { p.pastori = presi; continue; }
      if (fase === "traghetto") { p.traghettatori = presi; continue; }
      if (fase === "acqua") continue; // i litri li versa il mondo, giorno per giorno
      if (fase === "bottega") { FI!.lavoraBottega(this, p, lavoro, esperti / Math.max(1, presi), presi); continue; }
      // aratura coi buoi: i primi (una persona per coppia) arano come un bifolco, gli altri zappano
      if (ARANO(fase) && presi > 0) {
        const b = Math.min(presi, this.coppieBuoi(p) * (this.animali?.dati.aratura.personePerCoppia ?? 0));
        // con la filiera: chi zappa rende secondo la sua zappa, il bifolco secondo il vomere
        const fz = FI ? FI.attrezziPer(fase, presi - b) : 1, fv = FI && b > 0 ? FI.attrezziAratro(b) : 1, prima = lavoro;
        if (b > 0) lavoro *= (b / presi) * this.moltBifolco(p, fase!) * fv + (1 - b / presi) * fz;
        else lavoro *= fz;
        const parte = Math.min(1, resta / Math.max(1e-9, lavoro));
        if (b > 0) FI?.usaAratri(b, (prima * parte * b) / presi);
        FI?.usaAttrezzi(fase, presi - b, (prima * parte * (presi - b)) / presi);
      } else if (FI && presi > 0) {
        const prima = lavoro; lavoro *= FI.attrezziPer(fase, presi);
        FI.usaAttrezzi(fase, presi, prima * Math.min(1, resta / Math.max(1e-9, lavoro)));
      }
      const legnaAnimali = fase === "taglio" && !(p.disbosca && p.debbio) ? this.legnaPerGiornoConAnimali(p, presi, lavoro, utili) : 0;
      const pieno = lavoro; // giornate che le persone prese farebbero nel passo, se ci fosse lavoro
      lavoro = Math.min(lavoro, resta);
      if (fase === "cantiere") {
        // il mondo spende queste giornate sul terreno un giorno alla volta
        const c = p.cantiere!;
        // al ritmo delle persone prese: se manca poco si finisce in pochi giorni, non spalmato su tutto il passo
        c.credito += lavoro; c.perGiorno = Math.max(c.credito, pieno) / giorni;
      } else if (fase === "taglio") {
        const perGiorno = legnaAnimali || this.legnaPerGiorno(p);
        let kg = Math.floor(lavoro * perGiorno);
        if (this.boscoReale && p.zona) {
          if (p.disbosca) {
            const D = L.bosco.debbio, fuoco = !!p.debbio && !!D;
            // col debbio non si porta nulla: conta solo il cammino fino alla zona
            const r = fuoco ? this.boscoReale.disbosca(p, lavoro, D!.kgAbbattutiPerGiorno * Math.max(0.05, this.fattoreCammino(p)), D!.quotaGiornateCeppo, true)
              : this.boscoReale.disbosca(p, lavoro, perGiorno, 1, false);
            kg = r.kg; if (r.finito) p.finito = true;
          }
          else { kg = this.boscoReale.taglia(p, kg); if (kg === 0 && lavoro > 0) es.boscoVuoto++; }
        }
        es.camminoGiorni += lavoro * (1 - perGiorno / L.bosco.legnaKgPerGiornoLavoro);
        this.granaio.legna += kg; es.legnaKg += kg;
      } else if (fase === "pulizia" || fase === "aratura" || fase === "aratura2" || fase === "erpicatura") {
        const C = L.colture[p.coltura!], prep = this.prossimaPreparazione(p);
        if (prep && prep.fase === fase) {
          const ha = Math.min(prep.resta, lavoro / (C.lavoroAraturaHa * prep.quota));
          // finito il lavoro sulla terra del lavoro prima: esattamente quegli ettari (niente resti di arrotondamento)
          p[ETTARI_FASE[fase]] = prep.resta - ha < 1e-9 ? prep.lim : p[ETTARI_FASE[fase]] + ha;
          if (fase === "aratura") es.aratoHa += ha;
        }
      } else if (fase === "piantagione" || fase === "cura" || fase === "raccoltaFrutti") {
        p.fattoMese = (p.fattoMese ?? 0) + lavoro; // il mondo le dà alla coltura a fine mese
      } else if (fase === "fienagione") {
        const F = this.fienagione!, ha = Math.min(p.ettari - (p.falciatoHa ?? 0), lavoro / F.giornateHa);
        p.falciatoHa = (p.falciatoHa ?? 0) + ha;
        const kg = Math.round(ha * F.kgHa);
        this.fienoKg += kg; es.fienoKg = (es.fienoKg ?? 0) + kg;
      } else if (fase === "sarchiatura") {
        const C = L.colture[p.coltura!], ha = Math.min(p.seminatoHa - p.sarchiatoHa, lavoro / C.lavoroSarchiaturaHa);
        p.sarchiatoHa += ha; es.sarchiatoHa += ha;
      } else if (fase === "semina") {
        const C = L.colture[p.coltura!];
        let ha = Math.min(p.aratoHa - p.seminatoHa, lavoro / C.lavoroSeminaHa);
        // la semente si prende prima dalla riserva, poi dal granaio comune (i campi sono terra pubblica)
        const a = p.coltura!;
        const maxHa = (this.semente[a] + this.granaio[a]) / C.sementeKgHa;
        if (ha > maxHa) { ha = maxHa; es.sementeMancante = true; }
        let kg = Math.ceil(ha * C.sementeKgHa - 1e-9);
        const daRiserva = Math.min(kg, this.semente[a]); this.semente[a] -= daRiserva; kg -= daRiserva;
        this.granaio[a] -= Math.min(kg, this.granaio[a]);
        p.seminatoHa = Math.min(p.ettari, p.seminatoHa + ha); es.seminatoHa += ha;
        if (ha > 0 && p.stoppie) delete p.stoppie;
      } else if (fase === "mietitura") {
        const C = L.colture[p.coltura!];
        const ha = lavoro / C.lavoroMietituraHa;
        // la resa cala sulla parte non sarchiata
        const resa = C.resaKgHa * (this.terra?.fattoreResa(p) ?? 1) * (1 - L.malusSenzaSarchiatura * (1 - (p.seminatoHa > 0 ? Math.min(1, p.sarchiatoHa / p.seminatoHa) : 0)));
        const prima = p.raccoltoHa;
        p.raccoltoHa = Math.min(p.seminatoHa, p.raccoltoHa + ha);
        const kg = Math.floor(p.raccoltoHa * resa) - Math.floor(prima * resa); // per non perdere i decimali passo dopo passo
        p.covoniKg += kg; es.raccoltoKg += kg;
        this.terra?.mietuto(p, kg);
      } else {
        // trebbiatura: prima si mette da parte la semente per riseminare lo stesso campo, il resto va al granaio
        const C = L.colture[p.coltura!], a = p.coltura!, A = this.aiaDi(p), D = L.aia;
        const trebbia = (kg: number, buono: number): number => {
          es.trebbiatoKg += buono;
          const serve = Math.max(0, Math.ceil(p.ettari * C.sementeKgHa) - this.semente[a]);
          const riserva = Math.min(buono, serve);
          this.semente[a] += riserva;
          const paglia = Math.round(kg * (D?.pagliaKgPerKgGrano ?? 0));
          this.pagliaKg += paglia;
          return buono - riserva;
        };
        if (A) {
          // con l'aia: si lavorano i covoni già sull'aia (portati nei passi prima, si asciugano lì) un'aiata alla volta,
          // poi si portano a spalla quelli del campo; il grano ventilato resta sull'aia fino al passo dopo
          const resto = this.lavoraAia(A, a, lavoro, (col, kg) => {
            es.trebbiatoKg += kg;
            // come sul campo: si mette da parte la semente per riseminare il campo che lavora (aiate di un'altra coltura: il più grande)
            const ha = col === a ? p.ettari : this.posti.reduce((t, q) => Math.max(t, q.tipo === "campo" && q.coltura === col ? q.ettari : 0), 0);
            const riserva = Math.min(kg, Math.max(0, Math.ceil(ha * L.colture[col].sementeKgHa) - this.semente[col]));
            this.semente[col] += riserva; A.grano[col] += kg - riserva;
          });
          const g = this.giornatePortaKg(p);
          // animali assegnati all'aia (chiave −id dell'aia): asini col basto e buoi a strascico portano i covoni, le persone li guidano
          let daAnimali = 0, guide = 0;
          const An = this.animali, T = L.trasporto, r = this.aiaDelPosto.get(p.id);
          if (An && T && D && r && r.m > 0 && resto > 0 && presi > 0 && p.covoniKg > 0 && An.assegnati.has(-A.id) && !this.aieConAnimali.has(A.id)) {
            this.aieConAnimali.add(A.id);
            const t = An.trasportoGiorno(-A.id, r.m / T.fattorePercorso, presi, T);
            guide = Math.min(resto, (t.persone / presi) * lavoro);
            const scala = t.persone > 0 ? guide / ((t.persone / presi) * lavoro) : 1;
            const carri = this.filiera?.bonusCarri(An.assegnati.get(-A.id)!.bue, utili, true) ?? 1;
            const capKg = ((t.kg * carri) / (D.covoneKgPerKgGrano ?? 2.4)) * utili * (An.dati.fatica.giorniLavoroMese / 30) * scala;
            daAnimali = Math.min(p.covoniKg, Math.floor(capKg));
          }
          const spalla = Math.min(p.covoniKg - daAnimali, g > 0 ? Math.floor((resto - guide) / g) : p.covoniKg - daAnimali);
          const portati = daAnimali + spalla;
          p.covoniKg -= portati; A.covoni[a] += portati;
          es.camminoGiorni += guide + spalla * g;
        } else {
          // senza aia: si batte sulla terra del campo e una parte del grano si perde
          const kg = Math.min(p.covoniKg, Math.floor((lavoro / C.lavoroTrebbiaturaHa) * C.resaKgHa));
          const perso = D ? Math.round(kg * D.perditaSenzaAia) : 0;
          p.covoniKg -= kg; es.persoSenzaAiaKg += perso;
          const netto = trebbia(kg, kg - perso);
          if (this.terra) this.terra.distribuisci(this, a, netto); else this.granaio[a] += netto;
        }
      }
    }
    // fine della trebbiatura: i covoni rimasti marciscono
    for (const p of this.posti) {
      if (p.tipo !== "campo" || p.covoniKg <= 0) continue;
      if (!finisceNelPasso(giorno, giorni, L.colture[p.coltura!].trebbiatura[1])) continue;
      es.persoCovoniKg += p.covoniKg; p.covoniKg = 0;
    }
    for (const A of this.aie) for (const a of ALIMENTI) {
      if (A.covoni[a] <= 0 || !finisceNelPasso(giorno, giorni, L.colture[a].trebbiatura[1])) continue;
      es.persoCovoniKg += A.covoni[a]; A.covoni[a] = 0;
      if (A.aiata?.coltura === a) { es.persoCovoniKg += A.aiata.kg; delete A.aiata; }
    }
    // fine della mietitura: quello che non è stato raccolto marcisce nel campo; il campo torna vuoto
    for (const p of this.posti) {
      if (p.tipo !== "campo" || p.seminatoHa <= 0) continue;
      const C = L.colture[p.coltura!];
      if (!finisceNelPasso(giorno, giorni, C.mietitura[1])) continue;
      es.persoHa += p.seminatoHa - p.raccoltoHa;
      if (p.raccoltoHa > 0) p.stoppie = true;
      p.pulitoHa = 0; p.aratoHa = 0; p.arato2Ha = 0; p.erpicatoHa = 0; p.seminatoHa = 0; p.sarchiatoHa = 0; p.raccoltoHa = 0;
      this.terra?.lavoro.delete(p.id); // ciclo finito: i conti del raccolto dopo ripartono da zero
    }
    this.terra?.chiudiRaccolto(this);
    // esperienza: cresce con la parte della famiglia che ha fatto quel mestiere, cala piano se non lo fa
    for (const f of this.famiglie) {
      const m = lavorato.get(f.id), ad = Math.max(1, adultiDi(f));
      const mestieri = new Set([...Object.keys(f.esperienza), ...(m?.keys() ?? [])]);
      for (const k of mestieri) {
        const n = m?.get(k) ?? 0;
        const v = (f.esperienza[k] ?? 0) + (n > 0 ? L.esperienzaGuadagnoPerPasso * (n / ad) : -L.esperienzaPerditaPerPasso);
        f.esperienza[k] = Math.max(0, Math.min(100, v));
      }
    }
    if (FI) {
      const K = FI.dati.casa;
      this.giornateCasa = giorni * this.famiglie.reduce((t, f) => t + ((liberi.get(f.id) ?? 0) * f.donne / Math.max(1, adultiDi(f))) * K.quotaDonneLibere + f.donne * K.quotaDonne + f.anziani * K.quotaAnziani, 0);
    }
    return es;
  }

  /** Avanza di una giornata simbolica. */
  step(): EsitoPasso {
    const D = this.dati;
    const { giorno, giorni } = this.giorniPasso();
    const mese = meseDi(giorno);
    const frazioneAnno = giorni / 365;
    this.pulisciDiretti();
    const esito: EsitoPasso = { giorni, copertura: 1, freddo: false, nati: 0, morti: 0, mortiFame: 0, mortiFreddo: 0, mortiSete: 0, mortiAcqua: 0,
      lavoro: this.lavora(giorno, giorni), perditeKg: { farro: 0, fave: 0, legna: 0 }, fuoriCapienzaKg: 0 };
    let kcalChieste = 0, kcalAvute = 0;
    const T = this.terra, nonPagato = T?.paga(this);
    const freddoMese = D.mesiFreddi.includes(mese);
    const FI = this.filiera;
    const MK = this.mercato;
    if (MK) {
      this.giornateCasa = Math.max(0, this.giornateCasa - MK.orti(this, giorni, mese));
      this.giornateCasa = Math.max(0, this.giornateCasa - MK.passo(this, mese));
    }
    if (FI) FI.dopoLavoro(this, giorni, mese, this.giornateCasa, this.famiglie.reduce((t, f) => t + this.kcalFamiglia(f), 0) * giorni);

    for (const f of this.famiglie) {
      // cibo: ogni alimento nella sua quota della dieta; se manca, si sostituisce con l'altro; prima casa, poi granaio
      const chieste = this.kcalFamiglia(f) * giorni;
      let mancano = chieste - (FI ? Math.round(chieste * FI.quotaCompanatico) : 0); // latte, carne, formaggio, olio, vino
      if (MK) mancano -= Math.min(mancano, Math.round(MK.mangia(f, chieste)));
      const cereali = mancano;
      this.razioneKcal = T ? T.razione(cereali) : Infinity;
      for (const a of ALIMENTI) mancano -= this.mangia(f, a, Math.round(cereali * D.quotaDieta[a]));
      for (const a of ALIMENTI) if (mancano > 0) mancano -= this.mangia(f, a, mancano);
      const avute = chieste - Math.max(0, mancano);
      kcalChieste += chieste; kcalAvute += avute;
      const cop = chieste > 0 ? avute / chieste : 1;
      T?.aggiornaMalcontento(this, f, cop, nonPagato!.get(f.id) ?? 0, frazioneAnno);
      // legna: cucina tutto l'anno, riscaldamento d'inverno
      // con le case (thread casa): senza capanna o con la capanna rovinata il focolare chiede più legna e fa freddo lo stesso
      const R = this.riparoDi(f.id), CD = this.caseDati;
      const legnaChiesta = Math.round(D.legnaKgFamigliaGiorno[mese] * giorni * (CD ? legnaFocolare(R, freddoMese, CD) : 1));
      const legnaAvuta = this.preleva(f, "legna", legnaChiesta);
      const coperturaLegna = legnaChiesta > 0 ? legnaAvuta / legnaChiesta : 1;
      const alFreddo = freddoMese && legnaAvuta < legnaChiesta;
      const pesoCasa = CD ? pesoFreddo(R, freddoMese, coperturaLegna, CD) : alFreddo ? 1 - coperturaLegna : 0;
      const peso = FI && freddoMese ? Math.min(1, pesoCasa + FI.freddoVesti(this)) : pesoCasa; // poche vesti = più freddo
      if (pesoCasa > 0) esito.freddo = true;
      this.demografia(f, cop, peso, frazioneAnno, esito);
      MK?.fineGiornata(this, f, giorni, frazioneAnno);
    }
    this.famiglie = this.famiglie.filter((f) => f.uomini + f.donne + f.anziani + f.bambini > 0);
    MK?.pulisci(this);
    if (T) { T.pulisci(this); esito.partenze = T.partenze(this, frazioneAnno); }
    this.conserva(mese, frazioneAnno, esito);
    esito.copertura = kcalChieste > 0 ? kcalAvute / kcalChieste : 1;
    this.passo++;
    return esito;
  }

  /** Magazzini: perdite del passo, poi capienza (le case passano l'eccesso al granaio; oltre il granaio si perde). */
  private conserva(mese: number, fa: number, esito: EsitoPasso) {
    const M = this.dati.magazzini;
    if (!M) return;
    const k = fa * (M.moltiplicatoreMese[mese] ?? 1);
    const perdi = (s: Scorte, tassi: Record<keyof Scorte, number>) => {
      for (const r of RISORSE) { const q = Math.min(s[r], Math.round(s[r] * tassi[r] * k)); s[r] -= q; esito.perditeKg[r] += q; }
    };
    // granai costruiti: più posto e perdite pesate sulla capienza (quello di partenza conta come granaio comune)
    const CE = this.capienzaEdifici, capGranaio = M.capienzaGranaioKg + CE.ciboKg;
    const kg = (M.capienzaGranaioKg + CE.ciboKg * CE.moltiplicatorePerditeCibo) / Math.max(1, capGranaio);
    const tassiG = { ...M.perditaAnnua.granaio };
    for (const a of ALIMENTI) tassiG[a] *= kg;
    // legna comune: al coperto nelle legnaie (perdite ridotte), poi in catasta all'aperto, oltre la catasta si rovina di più
    const L = this.legnaComune();
    if (L.coperta > 0 || L.oltre > 0) {
      const tot = Math.max(1, this.granaio.legna);
      tassiG.legna *= (L.coperta * (CE.moltiplicatorePerditeLegna ?? 1) + L.aperta + L.oltre * (M.moltiplicatoreOltreCatasta ?? 1)) / tot;
    }
    perdi(this.granaio, tassiG);
    for (const a of ALIMENTI) { const q = Math.min(this.semente[a], Math.round(this.semente[a] * tassiG[a] * k)); this.semente[a] -= q; esito.perditeKg[a] += q; }
    // senza vasi e cesti il cibo di casa si guasta di più
    const fc = this.filiera?.fattorePerdite(this) ?? 1, tassiC = { ...M.perditaAnnua.casa };
    for (const a of ALIMENTI) tassiC[a] *= fc;
    for (const f of this.famiglie) {
      perdi(f.scorte, tassiC);
      const cap = (f.uomini + f.donne + f.anziani + f.bambini) * M.capienzaCasaKgPerPersona;
      for (const a of ALIMENTI) {
        const tot = f.scorte.farro + f.scorte.fave;
        if (tot <= cap) break;
        const via = Math.min(f.scorte[a], tot - cap);
        f.scorte[a] -= via; this.granaio[a] += via;
      }
    }
    let cibo = this.granaio.farro + this.granaio.fave + this.semente.farro + this.semente.fave;
    for (const a of [...ALIMENTI].reverse()) { // si butta prima l'alimento che si conserva peggio (fave)
      if (cibo <= capGranaio) break;
      const via = Math.min(this.granaio[a], cibo - capGranaio);
      this.granaio[a] -= via; cibo -= via; esito.fuoriCapienzaKg += via;
    }
  }

  /** dove sta la legna del granaio comune: legnaie, catasta all'aperto, oltre la catasta */
  legnaComune(): { coperta: number; aperta: number; oltre: number; capCoperta: number; capAperta: number } {
    const M = this.dati.magazzini, capC = this.capienzaEdifici.legnaKg ?? 0, capA = M?.catastaApertaKg ?? Infinity, l = this.granaio.legna;
    const coperta = Math.min(l, capC), aperta = Math.min(l - coperta, capA);
    return { coperta, aperta, oltre: l - coperta - aperta, capCoperta: capC, capAperta: capA };
  }

  /** consuma kcal di un alimento (casa, poi granaio); restituisce le kcal ottenute */
  private mangia(f: Famiglia, a: Alimento, kcal: number): number {
    if (kcal <= 0) return 0;
    // farro non macinato (mancano le braccia in casa): nutre meno
    const FI = this.filiera, k = this.dati.kcalKg[a] * (FI && a === "farro" ? 1 - FI.dati.casa.malusFarroIntero * (1 - FI.macinato) : 1);
    const kg = Math.ceil(kcal / k), daCasa = Math.min(kg, f.scorte[a]);
    // il granaio comune dà solo quello che la regola scelta dal giocatore permette (terra.ts)
    const daGranaio = Math.min(kg - daCasa, this.granaio[a], this.razioneKcal === Infinity ? Infinity : Math.floor(this.razioneKcal / k));
    f.scorte[a] -= daCasa; this.granaio[a] -= daGranaio; this.razioneKcal -= daGranaio * k;
    return Math.min(kcal, (daCasa + daGranaio) * k);
  }
  /** kcal che il granaio può ancora dare alla famiglia che sta mangiando (dentro il passo) */
  private razioneKcal = Infinity;

  /** riparo della famiglia: senza il sistema delle case tutti hanno una casa buona (come prima) */
  riparoDi(id: number): Riparo { return this.caseDati ? this.ripari.get(id) ?? "nessuno" : "buono"; }
  private preleva(f: Famiglia, r: keyof Scorte, kg: number): number {
    const daCasa = Math.min(kg, f.scorte[r]);
    f.scorte[r] -= daCasa;
    const daGranaio = Math.min(kg - daCasa, this.granaio[r]);
    this.granaio[r] -= daGranaio;
    return daCasa + daGranaio;
  }

  /** quanti su n con probabilità annua `tasso` in questo passo: parte intera + resto tirato a sorte (deterministico) */
  private quanti(n: number, tasso: number, frazioneAnno: number): number {
    if (n <= 0 || tasso <= 0) return 0;
    const atteso = Math.min(n, n * tasso * frazioneAnno);
    const intero = Math.floor(atteso);
    return Math.min(n, intero + (this.rng.int(1_000_000) < Math.round((atteso - intero) * 1_000_000) ? 1 : 0));
  }

  private demografia(f: Famiglia, cop: number, senzaLegna: number, fa: number, esito: EsitoPasso) {
    const T = this.dati.tassiAnnui, F = this.dati.fame, C = this.dati.freddo, S = this.acqua?.dati.sete, M = this.acqua?.dati.sporca.malattia;
    const fame = 1 - cop;
    // morti normali
    const mortiB = this.quanti(f.bambini, T.morteBambini * (this.mercato?.morteBambini(f.id) ?? 1), fa), mortiA = this.quanti(f.anziani, T.morteAnziani, fa);
    const mortiU = this.quanti(f.uomini, T.morteAdulti, fa), mortiD = this.quanti(f.donne, T.morteAdulti, fa);
    f.bambini -= mortiB; f.anziani -= mortiA; f.uomini -= mortiU; f.donne -= mortiD;
    esito.morti += mortiB + mortiA + mortiU + mortiD;
    // fame e freddo colpiscono prima i fragili (bambini e anziani)
    for (const [peso, fragili, adulti, chiave] of [
      [fame, F.morteExtraFragili, F.morteExtraAdulti, "mortiFame"],
      [senzaLegna, C.morteExtraFragili, C.morteExtraAdulti, "mortiFreddo"],
      [this.acqua?.muore(f.id) ? 1 : 0, S?.morteExtraFragili ?? 0, S?.morteExtraAdulti ?? 0, "mortiSete"],
      [this.acqua?.muoreDiAcqua(f.id) ?? 0, M?.morteExtraFragili ?? 0, M?.morteExtraAdulti ?? 0, "mortiAcqua"],
    ] as const) {
      if (peso <= 0) continue;
      const b = this.quanti(f.bambini, fragili * peso, fa), a = this.quanti(f.anziani, fragili * peso, fa);
      const u = this.quanti(f.uomini, adulti * peso, fa), d = this.quanti(f.donne, adulti * peso, fa);
      f.bambini -= b; f.anziani -= a; f.uomini -= u; f.donne -= d;
      const tot = b + a + u + d;
      esito.morti += tot; esito[chiave] += tot;
    }
    // invecchiamento
    const crescono = this.quanti(f.bambini, T.bambiniDiventanoAdulti, fa);
    f.bambini -= crescono;
    const maschi = Math.floor(crescono / 2) + (crescono % 2 === 1 && this.rng.int(2) === 0 ? 1 : 0);
    f.uomini += maschi; f.donne += crescono - maschi;
    const invU = this.quanti(f.uomini, T.adultiDiventanoAnziani, fa), invD = this.quanti(f.donne, T.adultiDiventanoAnziani, fa);
    f.uomini -= invU; f.donne -= invD; f.anziani += invU + invD;
    // nascite: con la fame calano; con le case, una famiglia stretta o senza capanna ne fa meno (case.ts)
    const casa = this.case.get(f.id), tetto = this.caseDati ? fattoreNascite(f.uomini + f.donne + f.anziani + f.bambini, casa ? casa.personeMax : null, this.caseDati) : 1;
    const nati = this.quanti(f.donne, T.nascitePerDonna * (1 - fame * (1 - F.nasciteConFame)) * tetto * (this.mercato?.nascite(f.id) ?? 1), fa);
    f.bambini += nati; esito.nati += nati;
  }

  /**
   * Dopo il passo (thread casa): le famiglie strette si dividono se c'è una capanna libera, poi arrivano immigrati
   * se restano capanne libere e il cibo bastava. `libere` = capanne abitabili senza famiglia. Restituisce le famiglie nuove.
   */
  caseDopoPasso(libere: number, fa: number, copertura: number): number[] {
    const D = this.caseDati;
    if (!D || libere <= 0) return [];
    const nuove: number[] = [];
    for (const f of [...this.famiglie].sort((a, b) => a.id - b.id)) {
      if (libere <= 0) break;
      const casa = this.case.get(f.id);
      const fc = f as unknown as FamigliaCasa;
      if (!casa || !puoDividersi(fc, casa.personeMax, D) || !tiraDivisione(fa, D, this.rng)) continue;
      const tot = f.uomini + f.donne + f.anziani + f.bambini;
      const n = dividi(fc, this.nextId++, D) as unknown as Famiglia;
      this.mercato?.eredita(f.id, n.id, 2, tot); this.terra?.eredita(f.id, n.id, 2, tot); // la coppia porta via la stessa parte di scorte e di terra
      for (const r of RISORSE) n.scorte[r] = n.scorte[r] ?? 0;
      this.famiglie.push(n); nuove.push(n.id); libere--;
    }
    const k = immigrati(libere, copertura, fa, D, this.rng);
    for (let i = 0; i < k; i++) { const n = famigliaImmigrata(this.nextId++, D, this.rng, RISORSE) as unknown as Famiglia; this.famiglie.push(n); nuove.push(n.id); }
    return nuove;
  }

  // ---------- impronta e salvataggio ----------
  /** conFiliera = false: impronta dei salvataggi fino alla versione 9; conTerra = false: fino alla 10 */
  stateHash(conFiliera = true, conTerra = true, conMercato = true, conAcqua = true): number {
    const v: number[] = [this.passo, this.rng.state, this.nextId, ...RISORSE.map((r) => this.granaio[r]), this.semente.farro, this.semente.fave];
    for (const f of this.famiglie) {
      v.push(f.id, f.uomini, f.donne, f.anziani, f.bambini, ...RISORSE.map((r) => f.scorte[r]));
      for (const k of Object.keys(f.esperienza).sort()) v.push(k.length, Math.round(f.esperienza[k] * 1000));
    }
    v.push(this.nextPosto);
    for (const p of this.posti) {
      v.push(p.id, p.tipo === "campo" ? 1 : p.tipo === "bosco" ? 2 : p.tipo === "cantiere" ? 3 : p.tipo === "fieno" ? 5 : p.tipo === "coltura" ? 6 : p.tipo === "bottega" ? 7 : p.tipo === "traghetto" ? 8 : p.tipo === "acqua" ? 9 : 4, p.coltura ? ALIMENTI.indexOf(p.coltura) : -1, Math.round(p.ettari * 1e4), p.lavoratoriVoluti,
        p.priorita, Math.round(p.aratoHa * 1e6), Math.round(p.seminatoHa * 1e6), Math.round(p.sarchiatoHa * 1e6), Math.round(p.raccoltoHa * 1e6), p.covoniKg, p.fissate.length, ...p.fissate);
      if (p.zona) { v.push(-7, Math.round(p.distanzaM * 100), p.zona.length); for (const [x, y] of p.zona) v.push(x, y); }
      if (p.extraPonteM) v.push(-19, Math.round(p.extraPonteM * 100));
      if (p.disbosca) v.push(-8, Math.round((p.avanzoGiorni ?? 0) * 1e6), p.finito ? 1 : 0, p.debbio ? 1 : 0);
      if (p.perCampo !== undefined) v.push(-21, p.perCampo);
      if (p.stoppie) v.push(-11);
      // preparazione a più lavori: entra nell'impronta solo se diversa dall'aratura (salvataggi fino alla 8 non l'avevano)
      if (p.tipo === "campo" && (p.pulitoHa !== p.aratoHa || p.arato2Ha !== p.aratoHa || p.erpicatoHa !== p.aratoHa))
        v.push(-12, Math.round(p.pulitoHa * 1e6), Math.round(p.arato2Ha * 1e6), Math.round(p.erpicatoHa * 1e6));
      if (p.tipo === "pascolo") v.push(-16, p.gregge ?? -1, p.pastori ?? 0);
      if (p.tipo === "traghetto") v.push(-23, p.traghettatori ?? 0, p.postiMax ?? -1, p.famiglia ?? -1, Math.round((p.pedaggio ?? 0) * 1e3));
      if (p.tipo === "acqua") v.push(-24, p.edificio ?? -1, p.postiMax ?? -1, p.fonte === "fonte" ? 1 : 0, p.litri ?? 0);
      if (p.tipo === "fieno") v.push(-17, Math.round((p.falciatoHa ?? 0) * 1e6));
      if (p.tipo === "coltura") v.push(-19, p.pianta === "olivo" ? 1 : 0, p.colturaId ?? -1, Math.round((p.fattoMese ?? 0) * 1e6));
      if (p.tipo === "bottega") { v.push(-21, p.edificio ?? -1, p.postiMax ?? -1); for (const c of `${p.mestiere}.${p.ricetta ?? ""}`) v.push(c.charCodeAt(0)); }
      if (p.tipo === "cantiere" && p.mestiere) { v.push(-22); for (const c of p.mestiere) v.push(c.charCodeAt(0)); }
      if (p.cantiere) v.push(-10, Math.round(p.cantiere.restaGiornate * 1e6), Math.round(p.cantiere.credito * 1e6), Math.round(p.cantiere.perGiorno * 1e6));
    }
    if (this.aie.length || this.pagliaKg) {
      v.push(-13, this.pagliaKg, this.aie.length);
      for (const A of this.aie) {
        v.push(A.id, A.covoni.farro, A.covoni.fave, A.grano.farro, A.grano.fave, A.pagliaKg, A.pulaKg ?? 0);
        if (A.aiata) v.push(-14, ALIMENTI.indexOf(A.aiata.coltura), A.aiata.kg, A.aiata.fase, Math.round(A.aiata.fatto * 1e6));
      }
    }
    if (this.fienoKg) v.push(-18, this.fienoKg);
    if (this.vinoL || this.olioKg) v.push(-20, this.vinoL, this.olioKg);
    if (this.diretti.size) { v.push(-9); for (const [pid, posto] of [...this.diretti].sort((a, b) => a[0] - b[0])) v.push(pid, posto); }
    if (this.filiera && conFiliera) for (const x of this.filiera.impronta()) v.push(x);
    if (this.terra && conTerra) for (const x of this.terra.impronta()) v.push(x);
    if (this.mercato && conMercato) for (const x of this.mercato.impronta()) v.push(x);
    if (this.acqua && conAcqua) for (const x of this.acqua.impronta()) v.push(x);
    return fnv1a([new Float64Array(v)]);
  }

  toJSON(): EconomiaSalvata {
    return { passo: this.passo, rng: this.rng.state, nextId: this.nextId, granaio: { ...this.granaio }, semente: { ...this.semente },
      famiglie: this.famiglie.map((f) => ({ ...f, scorte: { ...f.scorte }, esperienza: { ...f.esperienza } })),
      nextPosto: this.nextPosto, posti: this.posti.map((p) => ({ ...p, fissate: [...p.fissate], ...(p.cantiere ? { cantiere: { ...p.cantiere } } : {}), ...(p.zona ? { zona: p.zona.map(([x, y]) => [x, y] as [number, number]) } : {}) })),
      ...(this.aie.length ? { aie: this.aie.map((A) => ({ id: A.id, covoni: { ...A.covoni }, grano: { ...A.grano }, pagliaKg: A.pagliaKg,
        ...(A.pulaKg ? { pulaKg: A.pulaKg } : {}), ...(A.aiata ? { aiata: { ...A.aiata } } : {}) })) } : {}),
      ...(this.pagliaKg ? { pagliaKg: this.pagliaKg } : {}),
      ...(this.fienoKg ? { fienoKg: this.fienoKg } : {}),
      ...(this.vinoL ? { vinoL: this.vinoL } : {}), ...(this.olioKg ? { olioKg: this.olioKg } : {}),
      ...(this.diretti.size ? { diretti: [...this.diretti].sort((a, b) => a[0] - b[0]) } : {}),
      ...(this.riparatori.size ? { riparatori: [...this.riparatori].sort((a, b) => a[0] - b[0]) } : {}),
      ...(this.filiera ? { filiera: this.filiera.toJSON() } : {}),
      ...(this.terra ? { terra: this.terra.toJSON() } : {}),
      ...(this.mercato ? { mercato: this.mercato.toJSON() } : {}),
      ...(this.acqua ? { acqua: this.acqua.toJSON() } : {}),
      assegnati: this.assegnati.map((a) => ({ ...a })), fasi: this.fasi.map((a) => ({ ...a })) };
  }

  static fromJSON(dati: EconomiaDati, s: EconomiaSalvata): Economia {
    const e = new Economia(dati, 0);
    const intero = (x: unknown) => { if (!Number.isInteger(x) || (x as number) < 0) throw new Error("Salvataggio economia non valido"); return x as number; };
    e.passo = intero(s.passo); e.rng.state = (s.rng >>> 0); e.nextId = intero(s.nextId);
    for (const r of RISORSE) e.granaio[r] = intero(s.granaio[r]);
    for (const a of ALIMENTI) e.semente[a] = s.semente ? intero(s.semente[a]) : 0;
    e.famiglie = s.famiglie.map((f) => ({
      id: intero(f.id), uomini: intero(f.uomini), donne: intero(f.donne), anziani: intero(f.anziani), bambini: intero(f.bambini),
      scorte: { farro: intero(f.scorte.farro), fave: intero(f.scorte.fave), legna: intero(f.scorte.legna) },
      esperienza: Object.fromEntries(Object.entries(f.esperienza ?? {}).map(([k, v]) => [k, Math.max(0, Math.min(100, Number(v) || 0))])),
    }));
    // salvataggi del passo 1 non hanno posti di lavoro
    const num = (x: unknown) => { if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new Error("Salvataggio economia non valido"); return x; };
    e.nextPosto = s.nextPosto === undefined ? 1 : intero(s.nextPosto);
    e.posti = (s.posti ?? []).map((p) => {
      if ((p.tipo !== "campo" && p.tipo !== "bosco" && p.tipo !== "cantiere" && p.tipo !== "pascolo" && p.tipo !== "fieno" && p.tipo !== "coltura" && p.tipo !== "bottega" && p.tipo !== "traghetto" && p.tipo !== "acqua") || (p.tipo === "campo" && !ALIMENTI.includes(p.coltura!))) throw new Error("Salvataggio economia non valido");
      return { id: intero(p.id), tipo: p.tipo, coltura: p.tipo === "campo" ? p.coltura : undefined, ettari: num(p.ettari),
        lavoratoriVoluti: intero(p.lavoratoriVoluti), priorita: Number.isFinite(p.priorita) ? p.priorita : 0,
        fissate: (p.fissate ?? []).map(intero),
        // salvataggi senza il ciclo completo: la terra seminata era anche arata e curata
        // salvataggi con una sola aratura: la terra arata era anche pulita ed erpicata (stesso ordine delle chiavi di creaPosto)
        pulitoHa: p.pulitoHa === undefined ? num(p.aratoHa ?? p.seminatoHa) : num(p.pulitoHa),
        aratoHa: p.aratoHa === undefined ? num(p.seminatoHa) : num(p.aratoHa),
        arato2Ha: p.arato2Ha === undefined ? num(p.aratoHa ?? p.seminatoHa) : num(p.arato2Ha),
        erpicatoHa: p.erpicatoHa === undefined ? num(p.aratoHa ?? p.seminatoHa) : num(p.erpicatoHa),
        seminatoHa: num(p.seminatoHa),
        sarchiatoHa: p.sarchiatoHa === undefined ? num(p.seminatoHa) : num(p.sarchiatoHa), raccoltoHa: num(p.raccoltoHa),
        covoniKg: p.covoniKg === undefined ? 0 : intero(p.covoniKg), distanzaM: p.distanzaM === undefined ? 0 : num(p.distanzaM),
        ...(p.extraPonteM ? { extraPonteM: num(p.extraPonteM) } : {}),
        ...(p.zona ? { zona: p.zona.map((q) => { if (!Array.isArray(q)) throw new Error("Salvataggio economia non valido"); return [intero(q[0]), intero(q[1])] as [number, number]; }) } : {}),
        ...(p.tipo === "bosco" && p.disbosca ? { disbosca: true, debbio: !!p.debbio, avanzoGiorni: num(p.avanzoGiorni ?? 0), finito: !!p.finito } : {}),
        ...(p.tipo === "bosco" && p.disbosca && p.perCampo !== undefined ? { perCampo: intero(p.perCampo) } : {}),
        ...(p.tipo === "campo" && p.stoppie ? { stoppie: true } : {}),
        ...(p.tipo === "cantiere" ? { cantiere: { restaGiornate: num(p.cantiere?.restaGiornate), credito: num(p.cantiere?.credito), perGiorno: num(p.cantiere?.perGiorno) }, ...(p.mestiere ? { mestiere: String(p.mestiere) } : {}) } : {}),
        ...(p.tipo === "pascolo" ? { pastori: intero(p.pastori ?? 0), gregge: intero(p.gregge) } : {}),
        ...(p.tipo === "traghetto" ? { traghettatori: intero(p.traghettatori ?? 0), postiMax: intero(p.postiMax), ...(p.famiglia !== undefined ? { famiglia: intero(p.famiglia) } : {}), ...(p.pedaggio ? { pedaggio: Math.max(0, Number(p.pedaggio) || 0) } : {}) } : {}),
        ...(p.tipo === "acqua" ? { edificio: intero(p.edificio), postiMax: intero(p.postiMax), fonte: p.fonte === "fonte" ? "fonte" as const : "tevere" as const, litri: intero(p.litri ?? 0) } : {}),
        ...(p.tipo === "fieno" ? { falciatoHa: num(p.falciatoHa ?? 0) } : {}),
        ...(p.tipo === "coltura" ? { pianta: p.pianta === "olivo" ? "olivo" as const : "vite" as const, colturaId: intero(p.colturaId), fattoMese: num(p.fattoMese ?? 0) } : {}),
        ...(p.tipo === "bottega" ? { mestiere: String(p.mestiere), ...(p.ricetta ? { ricetta: String(p.ricetta) } : {}), ...(p.edificio !== undefined ? { edificio: intero(p.edificio), postiMax: intero(p.postiMax) } : {}) } : {}) };
    });
    e.aie = (s.aie ?? []).map((A) => ({ id: intero(A.id), covoni: { farro: intero(A.covoni?.farro), fave: intero(A.covoni?.fave) },
      grano: { farro: intero(A.grano?.farro), fave: intero(A.grano?.fave) }, pagliaKg: num(A.pagliaKg),
      ...(A.pulaKg ? { pulaKg: intero(A.pulaKg) } : {}),
      ...(A.aiata ? { aiata: { coltura: ALIMENTI.includes(A.aiata.coltura) ? A.aiata.coltura : (() => { throw new Error("Salvataggio economia non valido"); })(),
        kg: intero(A.aiata.kg), fase: ([1, 2, 3, 4].includes(A.aiata.fase) ? A.aiata.fase : 1) as Aiata["fase"], fatto: num(A.aiata.fatto) } } : {}) }));
    e.pagliaKg = s.pagliaKg === undefined ? 0 : num(s.pagliaKg);
    e.fienoKg = s.fienoKg === undefined ? 0 : intero(s.fienoKg);
    e.vinoL = s.vinoL === undefined ? 0 : intero(s.vinoL); e.olioKg = s.olioKg === undefined ? 0 : intero(s.olioKg);
    for (const d of s.diretti ?? []) { if (!Array.isArray(d)) throw new Error("Salvataggio economia non valido"); e.diretti.set(intero(d[0]), intero(d[1])); }
    for (const r of s.riparatori ?? []) e.riparatori.set(intero(r?.[0]), intero(r?.[1]));
    e.assegnati = (s.assegnati ?? []).map((a) => ({ posto: intero(a.posto), famiglia: intero(a.famiglia), n: intero(a.n) }));
    e.fasi = (s.fasi ?? []).map((a) => ({ posto: intero(a.posto), fase: a.fase }));
    return e;
  }

  /** gestione diretta di una persona: posto > 0 = lavora lì, 0 = resta al villaggio, null = decide la famiglia */
  dirigi(persona: number, posto: number | null) {
    const f = this.famiglie.find((q) => q.id === famigliaDiPersona(persona));
    const { tipo, indice } = partiPersona(persona);
    if (!f || tipo > 1 || indice >= (tipo === 0 ? f.uomini : f.donne)) throw new Error("persona inesistente o non adulta");
    if (posto !== null && posto > 0) this.posto(posto);
    if (posto === null) this.diretti.delete(persona); else this.diretti.set(persona, posto);
    this.daRiassegnare = true;
  }
  /** toglie i diretti di persone che non ci sono più (morte, invecchiate) e quelli verso posti chiusi */
  pulisciDiretti() {
    for (const [pid, posto] of [...this.diretti]) {
      const f = this.famiglie.find((q) => q.id === famigliaDiPersona(pid)), { tipo, indice } = partiPersona(pid);
      const vivo = !!f && tipo <= 1 && indice < (tipo === 0 ? f.uomini : f.donne);
      if (!vivo || (posto > 0 && !this.posti.some((p) => p.id === posto))) this.diretti.delete(pid);
    }
  }
}

/** Id stabile di una persona: famiglia × 256 + tipo × 64 + indice (tipo 0 uomo, 1 donna, 2 anziano, 3 bambino).
 *  Le famiglie sono aggregate: quando il numero cala sparisce l'indice più alto (non si segue chi muore davvero). */
export const idPersona = (famiglia: number, tipo: number, indice: number) => famiglia * 256 + tipo * 64 + indice;
export const famigliaDiPersona = (id: number) => Math.floor(id / 256);
export const partiPersona = (id: number) => ({ tipo: Math.floor((id % 256) / 64), indice: id % 64 });

export interface EconomiaSalvata {
  passo: number; rng: number; nextId: number; granaio: Scorte; semente?: Record<Alimento, number>; famiglie: Famiglia[];
  nextPosto?: number; posti?: Posto[];
  aie?: Aia[]; pagliaKg?: number; fienoKg?: number; vinoL?: number; olioKg?: number; filiera?: FilieraSalvata; terra?: TerraSalvata; mercato?: MercatoSalvato; acqua?: AcquaSalvata;
  diretti?: [number, number][]; riparatori?: [number, number][]; assegnati?: { posto: number; famiglia: number; n: number }[]; fasi?: { posto: number; fase: Fase }[];
}
