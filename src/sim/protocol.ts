import type { QualeCarovana } from "../core/carovana";
// Messaggi tra interfaccia (thread principale) e nucleo (Web Worker).
export type ToWorker =
  | { t: "init"; base: ArrayBuffer; seed: number }
  | { t: "cmd"; kind: "scava" | "alza"; x: number; y: number; raggio: number; cm: number }
  | { t: "pause"; paused: boolean }
  /** punto guardato dalla telecamera, in celle: il worker muove la selvaggina lì intorno */
  | { t: "vista"; x: number; y: number }
  | { t: "save" }
  /** base = terreno di partenza del salvataggio, se non è quello già in uso; vecchio = quello fino alla versione 82 */
  | { t: "load"; json: string; base?: ArrayBuffer; vecchio?: boolean }
  | { t: "hash" }
  | { t: "crowd"; count: number }
  | { t: "crowdGo"; x: number; z: number }
  | { t: "fossato"; punti: [number, number][]; larghezzaCm: number; profonditaCm: number; fondoInizioCm?: number; fondoFineCm?: number }
  | { t: "speed"; x: number }
  /** si accompagna la carovana: ritmo = quota della velocità normale (0..1) finché è in cammino; null = tempo normale */
  | { t: "segui"; ritmo: number | null; quale: QualeCarovana }
  | { t: "opera"; punti: [number, number][]; tipo: "argine" | "palizzata" | "muro" | "paratoia" | "diga" | "chiavica"; altezzaCm: number; cimaCm?: number; boccaCm?: number }
  | { t: "paratoia"; x: number; y: number }
  /** fodera d'argilla lo scavo toccato */
  | { t: "rivesti"; x: number; y: number }
  | { t: "lavoro"; op: import("../core/world").ComandoLavoro }
  /** scheda di un abitante toccato sulla mappa */
  | { t: "abitante"; id: number }
  /** tocco sulla mappa in Guarda: cosa c'è nella cella (edificio o zona di un posto) */
  | { t: "tocca"; x: number; y: number; /** passaggio del mouse: solo evidenziare, niente scheda */ hover?: boolean }
  /** posa di un edificio: (x, y) cella da 2 m toccata = centro dell'impronta, rot 0..3 quarti di giro */
  | { t: "edificio"; tipo: string; x: number; y: number; rot: number; sostegno?: import("../core/sostegni").Sostegno }
  /** controllo della posa per l'anteprima (non cambia nulla) */
  | { t: "edificioProva"; tipo: string; x: number; y: number; rot: number; sostegno?: import("../core/sostegni").Sostegno }
  /** ampliamento a campate dell'edificio id; prova = solo controllo (per la scheda) */
  | { t: "amplia"; id: number; prova?: boolean }
  /** demolizione (cantiere al contrario) dell'edificio id */
  | { t: "demolisci"; id: number }
  /** il giocatore spegne (acceso false) o riaccende un falò o una fiaccola */
  | { t: "fuoco"; id: number; acceso: boolean }
  /** zona per abitazioni: prova = quante capanne ci stanno (non cambia nulla) */
  /** chiatta fra due rive: prova = proposta da mostrare */
  | { t: "chiatta"; prova: boolean; a: [number, number]; b: [number, number]; /** assente = la migliore che si sa fare */ barca?: string }
  /** ponte fra due rive (celle toccate): prova = proposta da mostrare (non cambia nulla); senza campate sceglie il nucleo */
  | { t: "ponte"; prova: boolean; a: [number, number]; b: [number, number]; campate?: number; larghezzaCm?: number; tipo?: string }
  /** toglie o rimette il piano di un ponte smontabile */
  | { t: "pianoPonte"; id: number; togli: boolean }
  | { t: "quartiere"; op: import("../core/world").ComandoQuartiere | { op: "prova"; zona: [number, number][] } };

/** Scheda di un abitante (solo lettura). */
export interface AbitanteInfo {
  id: number; tipo: number; famiglia: number; famigliaPersone: number;
  /** posto in cui lavora (0 = nessuno), suo nome e fase del lavoro (null = niente da fare lì in questa giornata) */
  posto: number; postoNome: string; fase: string | null;
  /** deciso dal giocatore (gestione diretta) e se è tenuto al villaggio */
  diretto: boolean; alVillaggio: boolean;
  mestiere: string | null; esperienza: number | null;
  /** può lavorare (adulto) */
  adulto: boolean;
  /** posti a cui si può mandare */
  posti: { id: number; nome: string; zona: boolean }[];
}

/** Riassunto dell'economia per il pannello Persone (solo lettura: l'interfaccia non simula nulla). */
export interface EconomiaInfo {
  /** zone per abitazioni: capanne (finite, in cantiere), abitate, libere */
  quartieri?: { id: number; capanne: number; inCantiere: number; abitate: number; libere: number }[];
  /** capanne che servirebbero adesso (case.ts capanneServono) */
  caseServono?: { senzaCasa: number; coppiePronte: number; libere: number; totale: number };
  passo: number; giorniPasso: number;
  popolazione: number; famiglie: number; adulti: number; occupati: number;
  uomini: number; donne: number; anziani: number; bambini: number;
  scorte: { farro: number; fave: number; legna: number }; granaio: { farro: number; fave: number; legna: number };
  /** paglia della trebbiatura (aie + scorta comune) e grano ancora sulle aie, kg; aie finite */
  paglia: number; granoSulleAie: number;
  /** aie finite: animali assegnati (portano i covoni), campi che ci portano i covoni, cosa c'è sopra */
  aie: { id: number; animali: { bue: number; asino: number; cavallo: number }; campi: number; covoniKg: number; granoKg: number; pagliaKg: number }[];
  giorniDiCibo: number; // a questo ritmo di consumo
  /** totali dei magazzini: dove sta ogni cosa e quanto ci sta (kg) */
  magazzini: {
    cibo: { case: number; capCase: number; comune: number; semente: number; capComune: number; granaiEdifici: number };
    legna: { case: number; coperta: number; capCoperta: number; aperta: number; capAperta: number; oltre: number };
    paglia: { aie: number; sciolta: number }; pula: number; covoniSulleAie: number;
    /** fieno in scorta e quanto ne tengono i fienili (al coperto si guasta poco) */
    fieno: { kg: number; capFienili: number };
    /** vino (L) e olio (kg) dalle vigne e dagli oliveti */
    vino: number; olio: number;
  };
  posti: { id: number; tipo: "campo" | "bosco" | "cantiere" | "pascolo" | "fieno" | "coltura" | "bottega" | "traghetto" | "acqua"; /** solo acquaioli: cisterna, dove prendono l'acqua, quanta ne portano al giorno e con chi */ acqua?: { cisterna: number; fonte: "tevere" | "fonte"; nome: string | null; m: number; litri: number; versati: number; minuti: number; guide: number; aSpalla: number; asini: number; buoi: number; piena: boolean; max: number; /** l'acqua che portano oggi: qualità 0..100 e perché è peggiore */ qualita: number; perche: string[]; sicura: number }; /** oltre il fiume, e oggi non si passa */ isolato?: boolean; /** solo traghetto */ traghetto?: { /** barca che c'è, quelle più grandi, quella in cantiere */ barca: import("../core/chiatte").BarcaScelta; altre: import("../core/chiatte").BarcaScelta[]; nuova: import("../core/chiatte").ChiattaInfo["nuova"]; /** chi tiene la chiatta, chi le dà una mano, valore del pedaggio avuto (kg di farro), focolari accesi di notte */ famiglia: number | null; aiutano: number[]; pedaggio: number; accesi: boolean; presenti: number; ferma: string | null }; /** solo fieno: ettari falciati in questa stagione */ falciatoHa?: number;
    /** solo vigna/oliveto: stato delle piante e del lavoro */
    vigna?: { pianta: "vite" | "olivo"; piante: number; anni: number; fase: string; daPiantare: number; piantaTot: number; cura: number; fruttoAppeso: number; lavoroMese: string | null; giornateMese: number; fatteMese: number; primoFruttoAnni: number; mesiPianta: number[]; mesiRaccolta: number[] }; coltura?: string; ettari: number; voluti: number; priorita: number; pulitoHa: number; aratoHa: number; arato2Ha: number; erpicatoHa: number; seminatoHa: number; sarchiatoHa: number; raccoltoHa: number; covoniKg: number;
    /** metri dal villaggio, zona disegnata sulla mappa (vertici in celle), parte del lavoro che resta dopo il cammino (0..1) */
    distanzaM: number; zona?: [number, number][]; resa: number;
    /** solo bosco: disboscamento, e legna ancora in piedi nella zona (kg; null = bosco infinito) */
    disbosca: boolean; debbio: boolean; legnaRestaKg: number | null;
    /** disboscamento fatto per questo campo (stessa zona) */
    perCampo?: number;
    /** solo cantiere: che opera è, quanto è fatto (0..1), giornate-uomo che mancano, linea tracciata (celle) */
    cantiere?: { nome: string; fatto: number; strato: number; strati: number; restaGiornate: number; traccia: [number, number][]; chiusa: boolean;
      /** mestiere che guida la fase ed esperienza media (0-100) di chi ci lavora; assente = opere di terra e demolizioni */ guida?: string; esperienza?: number };
    /** animali da lavoro sul posto */
    animali: { bue: number; asino: number; cavallo: number };
    /** cantiere di un edificio: id dell'edificio (gli animali possono portare i materiali) */
    edificio: number | null;
    /** opera di terra dove gli animali portano terra o pietre (riporto, argine, diga, muro) */
    portaTerra?: boolean;
    /** solo pascolo: il gregge, i pastori consigliati (greggi.pastoriVoluti) e quelli al lavoro nell'ultimo passo */
    pascolo?: { gregge: number; specie: string; adulti: number; giovani: number; cani: number; consigliati: number; pastori: number; acquaM?: number; quotaAcqua?: number; quotaCibo: number; stazzoCapi: number;
      /** dove dorme di notte: nome del riparo costruito, o null = recinto di frasche al margine del pascolo; distanza dal pascolo (m) */
      riparo: string | null; riparoM: number; /** dorme oltre il fiume: per il ponte, o in barca a turni */ passa: { ponte: boolean; capi: number; corse: number } | null;
      /** come cresce il gregge: quando nascono i piccoli, a che età diventano adulti, perché non nascono */
      allevamento: string };
    /** solo bottega: mestiere, ricetta scelta (null = decide la bottega), cosa ha fatto nell'ultima giornata o perché è ferma */
    bottega?: { nome: string; edificio: number | null; max: number | null; ricetta: string | null; ricette: { id: string; nome: string }[]; ultima: string; ferma: string | null };
    /** solo campo: terra di famiglie e comune (ha), quante famiglie ne hanno qui, quante in tutto ne hanno meno della misura */
    terra?: { famiglieHa: number; comuneHa: number; famiglie: number; daDare: number };
    /** cantiere di una demolizione (niente animali: il legno recuperato va alla scorta alla fine) */
    demolizione?: boolean }[];
  /** greggi (per la scheda del pascolo toccato) */
  greggi?: { id: number; specie: string; adulti: number; giovani: number; cani: number; stazzoCapi: number; quotaCibo: number; alPascolo: boolean; /** metri dall'acqua (-1 = nessuna) e resa di latte e nascite 0..1 */ acquaM?: number; quotaAcqua?: number }[];
  /** animali da lavoro: adulti nelle greggi e quanti sono già su un posto; null = l'era non li ha */
  animali: null | { adulti: { bue: number; asino: number; cavallo: number }; alLavoro: { bue: number; asino: number; cavallo: number }; cavalliDaSoma: boolean };
  /** contributo, granaio comune e malcontento (terra.ts); null = l'era non li ha */
  terra: null | { contributo: import("../core/terra").Contributo; granaio: import("../core/terra").RegolaGranaio; percento: Record<import("../core/terra").Contributo, number>; famiglieHa: number; comuneHa: number; misuraHa: number; poveraDiTerra: number;
    /** malcontento medio 0..100, famiglie molto scontente e soglia delle partenze, causa che pesa di più */
    malcontento: number; scontente: number; soglia: number; causa: string | null; giornateDovute: number;
    /** quante volte rende il campo di famiglia rispetto a quello comune */ resaFamiglia: number };
  /** paga in merci, mercato del mese e tenore di vita delle famiglie (mercato.ts); null = l'era non li ha */
  mercato: null | { scambi: string; pagatoKg: number; tenore: number; livelli: { nome: string; n: number }[]; valoreGiornata: number };
  /** merci, attrezzi, beni in uso e scambi; null = l'era non ha la filiera */
  filiera: null | {
    /** gruppo = titolo della sezione nel pannello */
    merci: { gruppo: string; nome: string; n: number; unita: "kg" | "pezzi"; arrivo: number; obiettivo: number }[];
    attrezzi: { nome: string; n: number; stato: number; servono: number }[];
    uso: { nome: string; copertura: number }[];
    /** parte del farro macinata in casa e parte delle calorie da latte, carne, formaggio, olio e vino */
    macinato: number; companatico: number;
    casa: string; commercio: boolean; scambio: string | null;
    /** armi e scudi del villaggio, pastori al lavoro e parte dei capi salvata dai lupi */
    armi: { armi: number; scudi: number; dipinti: number; uomini: number; pastori: number; lupiMeno: number } | null;
    /** mestieri all'aperto che si possono ancora avviare */
    daAvviare: { id: string; nome: string }[];
  };
  /** acqua da bere (acqua_bere.ts): bisogno e acqua portata al giorno (litri), ore che ci va in media una famiglia, punti in uso; null = l'era non l'ha */
  acqua: null | { bisognoL: number; bestieL: number; portataL: number; ore: number; /** lavoro perso o guadagnato, % */ lavoro: number; assetate: number; /** giorni di fila senz'acqua, il caso peggiore */ giorniSenza: number;
    /** acqua nelle cisterne: litri, capienza, per quanti giorni basterebbe a tutti; pozzi con poca acqua */ cisterne: number; scortaL: number; scortaCapL: number; scortaGiorni: number; pozziBassi: number;
    punti: { nome: string; tipo: import("../core/acqua_bere").TipoPunto; famiglie: number; litri: number; /** -1 = quanta se ne vuole */ dal: number; chiave: string; vietato: boolean; /** qualità 0..100, la peggiore fra le case che ci vanno, e perché */ qualita: number; perche: string[] }[];
    /** famiglie malate per l'acqua cattiva; sotto questa qualità (0..100) l'acqua fa male */ malate: number; sicura: number };
  /** incendi: celle da 10 m che bruciano ora, ettari bruciati fuori dalle zone di debbio dall'inizio */
  fuoco: { accese: number; fuoriZonaHa: number } | null;
  ultimo: null | { copertura: number; freddo: boolean; nati: number; morti: number; mortiFame: number; mortiFreddo: number; mortiSete: number; mortiAcqua: number;
    seminatoHa: number; raccoltoKg: number; persoHa: number; legnaKg: number; sementeMancante: boolean;
    aratoHa: number; sarchiatoHa: number; trebbiatoKg: number; persoCovoniKg: number; persoSenzaAiaKg: number; perditeKg: number; fuoriCapienzaKg: number; camminoGiorni: number; boscoVuoto: number };
}

/** Stato del bosco per la grafica (thread grafica: AlberiRenderer.imposta). Mandato all'avvio, dopo ogni giornata di lavoro e a fine mese. */
export interface StatoBosco {
  nx: number; ny: number; cellaM: number; specieIds: string[];
  specie: Uint8Array; conta: Uint8Array[]; ceppi: Uint8Array;
  piantati: { xCm: number; yCm: number; specie: number; fase: string }[];
}

export interface FullState {
  size: number; cellCm: number;
  height: Int32Array; water: Uint16Array; soil: Uint8Array; veg: Uint8Array; opera: Uint8Array;
}

/** Campo a celle da 10 m (src/core/campo_celle.ts). stati: codici STATO_CELLA per cella (w*h, riga per riga dall'angolo x0,y0
 *  in celle da 10 m; 0 = fuori); covoniKg: kg di grano in covoni sulla cella (solo stato 8). Cella grossa (x, y) = celle fini
 *  da x·k a x·k+k-1 con k = cellaM / 2. Mandato all'avvio e a ogni giornata in cui un campo cambia. */
export interface CampoCelle {
  posto: number; coltura: string; fase: string | null;
  x0: number; y0: number; w: number; h: number; cellaM: number;
  stati: Uint8Array; covoniKg: Float32Array;
}

/** Una carovana (src/core/carovana.ts): dov'è, cosa porta, quando arriva. */
/** uomini = persone del villaggio che ci lavorano oggi */
export type ChiattaVista = import("../core/chiatte").ChiattaInfo & { uomini: number[] };
export interface CarovanaInfo {
  fase: "andata" | "sosta" | "ritorno";
  /** posto sulla strada (0 = Roma, 1 = il paese di partenza), quanto cambia al secondo vero, e quota di strada al secondo a 1× */
  quota: number; velQuota: number; velNormale: number;
  /** dove passa il Tevere; via = strada nella mappa di Roma (celle), assente con la chiatta di Veio */
  passaggio: import("../core/chiatte").Passaggio & { via: { qua: [number, number][]; la: [number, number][] } | null; quotaFiume: number };
  /** sta passando il fiume a gruppi: vel = corse al secondo adesso, velNormale = a velocità normale */
  traversata: (import("../core/carovana").Traversata & { /** è notte: aspetta l'alba sulla riva */ aspetta: boolean; vel: number; velNormale: number }) | null;
  /** secondi veri alla fine della fase al ritmo di adesso (null = pausa) e giorno dell'anno (1..365) in cui finisce */
  restaS: number | null; giornoFine: number;
  carico: string; preso: string | null; dato: string | null;
}

export type FromWorker =
  /** quando è in strada circa 10 volte al secondo; null = nessuno in viaggio, col giorno in cui parte la prossima */
  | { t: "carovana"; quale: QualeCarovana; stato: CarovanaInfo | null; prossimaGiorno: number | null; /** non viene perché a Roma non c'è un fabbro */ senzaFabbro: boolean }
  | ({ t: "ready" | "loaded" } & FullState)
  | { t: "patch"; x0: number; y0: number; w: number; h: number; height: Int32Array; water: Uint16Array; veg: Uint8Array; opera: Uint8Array; soil: Uint8Array }
  | { t: "water"; x0: number; y0: number; w: number; h: number; water: Uint16Array }
  | { t: "status"; tick: number; anno: number; giorno: number; stepMs: number; memBytes: number; paused: boolean;
      acquaMs: number; acquaMax: number; zone: number; tratti: number; tevereCm: number; /** mm di pioggia di oggi */ pioggia: number; /** cielo coperto 0..1 e temporale */ nuvole: number; temporale: boolean; /** quanto sono torbidi Tevere e ruscelli, 0..1 */ torbida: number; speed: number; foro: { ora: number; inizio: number }; acquaPersaM3: number;
      economia: EconomiaInfo | null }
  /** produzioni a passi (piene quanto dice il nucleo) e viaggi delle merci: officine.ts */
  | { t: "officine"; lista: import("./officine").OfficinaInfo[] }
  /** zattere d'opera dei ponti in cantiere */
  | { t: "zattereOpera"; lista: import("./cantiere_ponte").ZatteraInfo[] }
  | { t: "trasporti"; lista: import("./officine").TrasportoInfo[] }
  | { t: "bosco"; stato: StatoBosco }
  /** edifici (finiti e in cantiere); si manda quando cambia qualcosa */
  /** capi delle greggi da disegnare (posizioni in celle), ogni 10 tick */
  | { t: "greggi"; stato: import("./greggi_moto").StatoMotoGreggi }
  /** selvaggina vicina al punto guardato (src/sim/fauna_moto.ts), ogni 10 tick: specie = indice di FAUNA_DISEGNO */
  | { t: "fauna"; stato: import("./greggi_moto").StatoMotoGreggi }
  /** fuochi all'aperto (falò, fiaccole): x, y in celle, zM altezza della fiamma, raggioM della luce; quando cambiano (thread villaggio) */
  | { t: "fuochi"; lista: import("../render/luci").FuocoDisegno[] }
  /** buoi, asini e cavalli al lavoro (posizioni in celle; stato: 0 va al posto, 1 ara, 2 traina, 3 basto carico, 4 basto vuoto, 5 riposo), ogni 10 tick */
  | { t: "campi"; lista: CampoCelle[] }
  | { t: "animaliLavoro"; lista: import("./animali_lavoro_moto").AnimaleAlLavoro[] }
  | { t: "edifici"; lista: import("../core/edifici_mondo").EdificioInfo[] }
  /** risposta a edificio (posa accettata o motivo del rifiuto) e a edificioProva */
  | { t: "edificioEsito"; prova: boolean; tipo: string; x: number; y: number; rot: number; /** dove finisce davvero: la discesa si aggancia alla riva */ qui?: { x: number; y: number; rot: number }; ok: boolean; motivo?: string; sostegno?: import("../core/sostegni").SceltaSostegno }
  | { t: "ampliaEsito"; id: number; prova: boolean; ok: boolean; motivo?: string }
  /** ponti finiti e in cantiere, quando cambia qualcosa; e risposta a "ponte" */
  | { t: "ponti"; lista: import("../core/ponti").PonteInfo[] }
  | { t: "chiatte"; lista: ChiattaVista[]; /** quota del pelo del Tevere (cm) */ livelloCm: number; /** quanti adulti lavorano oltre il fiume */ diLa: number }
  | { t: "chiattaEsito"; prova: boolean; scheda: import("../core/chiatte").ChiattaScheda }
  | { t: "ponteEsito"; prova: boolean; scheda: import("../core/ponti").PonteScheda }
  /** un comando che il nucleo ha rifiutato, col motivo (dal registro) */
  | { t: "avviso"; testo: string }
  | { t: "demolisciEsito"; id: number; ok: boolean; motivo?: string }
  /** risposta alla prova della zona per abitazioni: capanne che ci stanno e quante ne servono adesso */
  | { t: "quartiereEsito"; ok: boolean; entrano: number; servono: number; motivo?: string }
  /** giorno e notte: ora della giornata simbolica (0..24), giorno dell'anno, cosa fa la gente; ogni ~10 tick */
  | { t: "giorno"; ora: number; giornoAnno: number; momento: string; /** fase della luna 0..1 (0,5 piena) */ luna: number }
  /** cade un fulmine (celle) */ | { t: "fulmine"; x: number; y: number }
  | { t: "saved"; json: string; bytes: number }
  | { t: "hash"; hash: string; tick: number }
  | { t: "error"; msg: string }
  | { t: "agents"; data: Float32Array; count: number }
  | { t: "crowdInfo"; count: number; buildMs: number; tris: number; tiles: number; stepMs: number; loading?: boolean }
  /** abitanti per il disegno (thread personaggi: AbitantiRenderer.imposta), 5 volte al secondo.
   *  xz = coppie x, z in metri di scena; stato 0 fermo, 1 cammina, 2 lavora, 3 corre, 4 cammina portando un carico (legna); tipo 0 uomo, 1 donna, 2 anziano, 3 bambino;
   *  dir = angolo di marcia (NaN = fermo) */
  | { t: "abitanti"; n: number; id: Uint32Array; xz: Float32Array; y: Float32Array; stato: Uint8Array; tipo: Uint8Array; dir: Float32Array; mestiere: Uint8Array; lavoro: Uint8Array; stepMs: number }
  | { t: "info"; msg: string }
  | { t: "abitanteInfo"; info: AbitanteInfo | null }
  /** risposta a "tocca": edificio (id) o posto di lavoro (id) nella cella toccata, null = niente */
  /** celle (indici size×size) da evidenziare: solo al tocco o quando la zona sotto il mouse cambia */
  | { t: "toccato"; cosa: null | { kind: "edificio" | "posto" | "gregge" | "quartiere" | "ponte"; id: number }; hover?: boolean; celle?: Int32Array; size?: number };
