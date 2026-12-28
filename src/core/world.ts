// Nucleo di simulazione della fase 0. TypeScript puro: nessuna dipendenza grafica,
// gira nel Web Worker del browser e in Node.js per i test.
import { Grid, SOIL } from "./base";
import { EraData } from "./era";
import { fnv1a, hex } from "./hash";
import { Rng } from "./rng";
import { AcqueData, WaterSim } from "./water";
import { ALIMENTI, Alimento, Economia, ETTARI_FASE, EsitoPasso, type FasePreparazione, Posto } from "./economy";
import { Adatta, Bosco, creaAdatta, daVegetazione } from "./bosco";
import { Fuoco } from "./fuoco";
import { campiIniziali } from "./campi_iniziali";
import { EdificiMondo, MondoPerEdifici } from "./edifici_mondo";
import { FIENO_TUTTO_ANNO, Greggi, VEG_PASCOLO_INIZIO, type EsitoMeseGreggi, type SpecieGregge, type Gregge } from "./greggi";
import { AnimaliLavoro, SPECIE_LAVORO, type SpecieLavoro } from "./animali_lavoro";
import { Colture, TIPI_COLTURA, type TipoColtura } from "./colture";
import { Filiera } from "./filiera";
import { strada, type Viaggio } from "./trasporti";
import { Carovana, type ViaggioDati, type QualeCarovana } from "./carovana";
import { vincoliPosto } from "./mestieri";
import { Mercato } from "./mercato";
import { PontiMondo, Sponde, type MezzoCantiere, type MondoPerPonti } from "./ponti";
import { ChiatteMondo, type Attraversamento, type Passaggio, type PassoGreggi } from "./chiatte";
import { contestoSito } from "./ponti_sito";
import { celleLotto, posaConLotti, type Lotto } from "./orti";
import { Fauna, type EsitoMeseFauna } from "./fauna";
import { faldaM, type Edificio, capienze, capiStazzo, celleImpronta, contestoPosto, costoRiparazione, impronta, posaNelQuartiere, usura, type Rotazione } from "./edifici";
import { assegnaCase, daRiparare, incendiFocolari } from "./case";
import { luce, momento, oraDelGiorno, oraDelGiornoNotteVeloce, type Momento } from "./giorno";
import { CantiereTerra, costoCella, improntaCantiere, NOME_CANTIERE, quotaStrato, quotaTrasportoTerra, restaGiornate, stratiCantiere } from "./cantieri_terra";
import { cellaAdatta, distanzaCelle, ettariCelle, MAX_LATO_AREA, MIN_CELLE_ZONA, SCAVO_MAX_CAMPO_CM } from "./area";
import { preparaCelleCampo, statiCelle, type CelleCampo } from "./campo_celle";
import { quotaTerrazzo, SCARPA_CELLE } from "./terrazze";
import { gonfioRuscelli, pioggiaDelGiorno, faseLuna, fulminiDelGiorno, nuvoleDelGiorno, TEMPORALE_MM, type Fulmine } from "./pioggia";
import { AcquaBere, giroAcqua, quantoSporca, type Bonta, type GiroAcqua, type PuntoAcqua, type Sporco } from "./acqua_bere";
import { celleSiToccano, controllaPoligono, inMetri, Poligono, poligonoInCelle } from "./poligono";
import { CONTRIBUTI, REGOLE_GRANAIO, Terra, type Causa, type Contributo, type RegolaGranaio } from "./terra";
import { codiceBotola, lineCells, MAX_DIGA_CM, OPERA, Paratoia, TipoOpera } from "./works";

export type Command =
  | { tick: number; kind: "scava" | "alza"; x: number; y: number; raggio: number; cm: number }
  /** fodera d'argilla lo scavo che contiene la cella: tiene l'acqua */
  | { tick: number; kind: "rivesti"; x: number; y: number }
  /** Fossato lungo una linea: fondo in leggera discesa dal primo all'ultimo punto. */
  | { tick: number; kind: "fossato"; punti: [number, number][]; larghezzaCm: number; profonditaCm: number;
      /** quote del fondo scelte dal giocatore (cm); se mancano, il fondo parte a `profonditaCm` sotto l'inizio e scende */
      fondoInizioCm?: number; fondoFineCm?: number }
  /** Opera lungo una linea: argine di terra, palizzata, muro in pietra grezza o paratoia. */
  | { tick: number; kind: "opera"; punti: [number, number][]; tipo: TipoOpera; altezzaCm: number;
      /** solo diga: quota orizzontale della cima (cm) */
      cimaCm?: number;
      /** solo chiavica: larghezza della bocca (cm) */
      boccaCm?: number }
  /** Apre o chiude la paratoia più vicina al punto (entro 4 celle). */
  | { tick: number; kind: "paratoia"; x: number; y: number }
  /** Posti di lavoro (economia): il giocatore decide dove e quante persone. */
  | { tick: number; kind: "lavoro"; op: ComandoLavoro }
  /** Edificio posato dal giocatore: (x, y) = cella toccata, centro dell'impronta; rot in quarti di giro. Diventa un cantiere. */
  | { tick: number; kind: "edificio"; tipo: string; x: number; y: number; rot: number; /** sostegno scelto dal giocatore; assente = decidono gli abitanti */ sostegno?: import("./sostegni").Sostegno }
  | { tick: number; kind: "amplia"; id: number }
  | { tick: number; kind: "demolisci"; id: number }
  | { tick: number; kind: "fuoco"; id: number; acceso: boolean }
  /** zona per abitazioni (richiesta utente 2026-12-15): disegnata come i campi; dentro le capanne le posa posaNelQuartiere, ognuna è un cantiere */
  | { tick: number; kind: "quartiere"; op: ComandoQuartiere }
  /** ponte fra due rive (celle toccate); senza campate lo sceglie il nucleo. Diventa un cantiere */
  | { tick: number; kind: "ponte"; a: [number, number]; b: [number, number]; campate?: number; larghezzaCm?: number; /** assente = ponte su pali */ tipo?: string }
  /** toglie o rimette il piano di un ponte smontabile */
  | { tick: number; kind: "pianoPonte"; id: number; togli: boolean }
  /** chiatta fra due rive (celle toccate). Diventa un cantiere */
  | { tick: number; kind: "chiatta"; a: [number, number]; b: [number, number]; /** barca (data/ponti/chiatte.json); assente = la migliore che si sa fare */ barca?: string };

export type ComandoQuartiere =
  | { op: "crea"; zona: Poligono; capanne: number }
  | { op: "capanne"; id: number; n: number }
  | { op: "togli"; id: number };

export interface Quartiere { id: number; zona: Poligono }

export type ComandoLavoro =
  /** con `zona` (disegnata a mano sulla mappa, vertici in celle) gli ettari si contano dalla terra adatta e `ettari` è ignorato */
  | { op: "crea"; tipo: "campo" | "bosco" | "fieno" | "coltura"; pianta?: TipoColtura; coltura?: Alimento; ettari?: number; lavoratori: number; priorita?: number; zona?: Poligono;
      /** solo bosco: disboscare la zona (tutto tagliato, ceppi cavati, terra libera per i campi); debbio = la legna si brucia sul posto */
      disbosca?: boolean; debbio?: boolean }
  | { op: "lavoratori"; id: number; n: number }
  /** ridisegna la zona di un campo, di un taglio o di un prato da fieno (richiesta utente 2026-12-22) */
  | { op: "zona"; id: number; zona: Poligono }
  | { op: "priorita"; id: number; p: number }
  | { op: "fissa"; id: number; famiglia: number; fissa: boolean }
  /** dà la chiatta a un'altra famiglia */
  | { op: "famigliaChiatta"; id: number }
  /** ordina una barca più grande per un traghetto */
  | { op: "barcaNuova"; id: number; barca: string }
  | { op: "chiudi"; id: number }
  /** gente che riempie una cisterna: apre il posto (o cambia dove si prende l'acqua) */
  /** vieta (o permette di nuovo) di bere da un punto d'acqua; senza `comunque` è rifiutato se qualcuno resta senza */
  | { op: "vietaAcqua"; chiave: string; vieta: boolean; comunque?: boolean }
  | { op: "acquaioli"; edificio: number; lavoratori?: number; fonte?: "tevere" | "fonte" }
  /** posto all'aperto di un mestiere senza edificio (raccoglitori, carbonai); le botteghe nascono da sole con l'edificio finito */
  | { op: "mestiere"; mestiere: string; lavoratori: number }
  /** cosa fa una bottega: una ricetta, oppure null = decide lei quello che manca di più */
  | { op: "ricetta"; id: number; ricetta: string | null }
  | { op: "commercio"; attivo: boolean }
  /** cosa coltiva una famiglia nel suo orto (mercato.ts) */
  | { op: "orto"; famiglia: number; prodotto: string }
  /** quanto versano le famiglie al tesoro, e quanto aiuta il granaio comune chi ha finito le scorte (terra.ts) */
  | { op: "contributo"; livello: Contributo }
  | { op: "granaio"; regola: RegolaGranaio }
  /** terra comune di un campo alle famiglie che ne hanno meno di mezzo ettaro */
  | { op: "assegnaTerra"; id: number }
  /** macellare n adulti di un gregge: carne e pelli */
  | { op: "macella"; gregge: number; n: number }
  /** gestione diretta di una persona (id da abitanti.ts): posto > 0 lavora lì, 0 resta al villaggio, null decide la famiglia */
  | { op: "dirigi"; persona: number; posto: number | null }
  /** animali da lavoro su un posto: buoi (aratura, legna a strascico), asini e cavalli (basto); n = quanti in tutto */
  | { op: "animali"; id: number; specie: SpecieLavoro; n: number; /** aia toccata (id dell'edificio) al posto del posto di lavoro */ edificio?: number };

export interface EventoRegistro { tick: number; testo: string }

export interface DirtyRect { x0: number; y0: number; x1: number; y1: number } // estremi inclusi

/** scavo massimo di un fossato sotto il terreno alle estremità (cm) */
export const MAX_SCAVO_CM = 1500;
/** in quanti tick si spezza il mese del bosco (39 ms su 3×3 km in un colpo solo: troppo per un tick sul telefono) */
/** rettangolo intorno a un gruppo di celle (vertici in celle), per disegnare dove lavora uno scavo */
function riquadroCelle(celle: number[], S: number): [number, number][] {
  let x0 = S, y0 = S, x1 = 0, y1 = 0;
  for (const i of celle) { const x = i % S, y = Math.floor(i / S); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [[x0, y0], [x1 + 1, y0], [x1 + 1, y1 + 1], [x0, y1 + 1]];
}
/** pennellate di scavo o riporto entro tanti tick dalla prima finiscono nello stesso cantiere (10 s) */
/** specie che a bordo contano come un asino */
const GRANDI: SpecieGregge[] = ["bue", "asino", "cavallo"];
const TICK_UNISCI_PENNELLATE = 100;
export const PARTI_MESE_BOSCO = 40;
const MESE_INIZIO = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** come si disbosca la zona di un campo disegnato nel bosco: si porta via la legna (manca sempre) [scelta di Claude, cambiabile] */
const DISBOSCO_PER_CAMPO: "porta" | "debbio" = "porta";
const meseDi = (g: number) => { let m = 0; while (m < 11 && g >= MESE_INIZIO[m + 1]) m++; return m; };

/** perché una famiglia è scontenta, in parole */
export const CAUSA_TESTO: Record<Causa, string> = { contributo: "il contributo è troppo alto", fame: "ha fame", granaioChiuso: "ha fame e il granaio pieno non la aiuta", lavoroNonPagato: "ha lavorato per la comunità senza ricevere cibo" };

/** punti di un tracciato (uno ogni ~8 m: circa 2 km) */
export const MAX_PUNTI_FOSSATO = 256;

export class World {
  readonly size: number;
  readonly cellCm: number;
  readonly height: Int32Array;
  readonly water: Uint16Array;
  readonly soil: Uint8Array;
  readonly veg: Uint8Array;
  tick = 0;
  readonly rng: Rng;
  readonly registro: EventoRegistro[] = [];
  private pending: Command[] = [];
  /** zone modificate dall'ultimo prelievo, per la grafica */
  private dirty: DirtyRect[] = [];
  readonly waterSim: WaterSim;
  /** di che cosa è fatta ogni cella costruita (vedi OPERA); 0 = terreno naturale */
  readonly opera: Uint8Array;
  readonly paratoie: Paratoia[] = [];
  /** famiglie, scorte e lavoro; null se l'era non ha dati di economia */
  economia: Economia | null;
  /** esito dell'ultimo passo di economia (per l'interfaccia; non fa parte dello stato) */
  ultimoEsito: EsitoPasso | null = null;
  /** alberi veri su celle di 10 m (src/core/bosco.ts); null = bosco infinito */
  bosco: Bosco | null = null;
  private adattaBosco: Adatta | null = null;

  /** ultimo mese (contato dall'anno 0 della partita) il cui passo del bosco è cominciato */
  boscoMese = 0;
  /** parte del mese del bosco da fare al prossimo tick; PARTI_MESE_BOSCO = nessun mese in corso */
  boscoParte = PARTI_MESE_BOSCO;
  /** incendi (celle da 10 m come il bosco); null = niente fuoco */
  fuoco: Fuoco | null = null;
  /** celle bruciate fuori dalle zone di debbio nell'ultimo giorno (per gli avvisi; non fa parte dello stato) */
  ultimoIncendio = { accese: 0, fuoriZona: 0 };
  /** opere di terra come cantieri fatti dalle persone (il gioco); spento = opere istantanee (prove del nucleo, vecchi salvataggi) */
  cantieriAttivi = false;
  /** cantieri delle opere di terra, per posto di lavoro */
  readonly cantieri = new Map<number, CantiereTerra>();
  /** greggi domestiche (conteggi, pascoli, recinto); null se l'era non ha greggi */
  greggi: Greggi | null = null;
  /** mese assoluto dell'ultimo passo delle greggi */
  greggiMese = 0;
  /** fauna selvatica (fauna.ts): passo mensile, prima delle greggi (i lupi del mese valgono anche per loro) */
  fauna: Fauna | null = null;
  faunaMese = 0;
  ultimoMeseFauna: EsitoMeseFauna | null = null;
  /** vigne e oliveti (colture.ts): il passo è mensile, come le greggi */
  colture: Colture | null = null;
  coltureMese = 0;
  /** frutto e prodotti delle colture dall'inizio (uva e olive raccolte, kg persi sulla pianta) */
  prodottiColture = { uvaKg: 0, oliveKg: 0, persoKg: 0 };
  /** prodotti delle greggi accumulati dall'inizio (kg; latte in litri). Per ora solo contati: entrano nella dieta in un passo successivo */
  prodottiGreggi = { latte: 0, lana: 0, letame: 0, carne: 0 };
  /** esito dell'ultimo mese delle greggi (per l'interfaccia; non è stato) */
  ultimoMeseGreggi: EsitoMeseGreggi | null = null;
  /** buoi, asini e cavalli assegnati ai posti di lavoro (escono dalle greggi); null se l'era non li ha */
  animali: AnimaliLavoro | null = null;
  /** edifici e loro cantieri; null se l'era non ha dati di edifici */
  edifici: EdificiMondo | null = null;
  /** mercanti di Veio in viaggio con le loro merci; null = nessuno in strada */
  carovana: Carovana | null = null;
  /** carovana dei metalli, dalle miniere della Tolfa */
  carovanaMetalli: Carovana | null = null;
  /** ponti e loro cantieri; null se l'era non ne ha */
  ponti: PontiMondo | null = null;
  /** chiatte del villaggio; null se l'era non ne ha */
  chiatte: ChiatteMondo | null = null;
  private _sponde: Sponde | null = null;
  /** zone per abitazioni; la prima è la radura del villaggio di partenza */
  quartieri: Quartiere[] = [];
  nextQuartiere = 1;

  constructor(readonly base: Grid, readonly era: EraData, readonly seed: number, readonly acque: AcqueData = { sorgenti: [] }) {
    this.size = base.size;
    this.cellCm = base.cellCm;
    this.height = base.height.slice();
    this.water = base.water.slice();
    this.soil = base.soil.slice();
    this.veg = base.veg.slice();
    this.rng = new Rng(seed);
    this.opera = new Uint8Array(this.size * this.size);
    this.waterSim = new WaterSim(this.size, this.height, this.water, base.water, era, acque, this.cellCm);
    this.waterSim.setRiverLevelFor(this.calendar().giorno); this.aggiornaGonfio();
    if (era.economia && era.economia.giornoInizio !== era.giornoInizio) throw new Error("Economia e calendario dell'era partono da giorni diversi");
    this.economia = era.economia ? Economia.nuova(era.economia, seed) : null;
    if (era.bosco) {
      const t = { n: this.size, cellCm: this.cellCm, veg: base.veg, acquaMm: base.water };
      this.bosco = daVegetazione(t, era.bosco, seed);
      this.adattaBosco = creaAdatta(t, era.bosco);
      this.boscoMese = this.meseAssoluto(0);
      if (era.fuoco) { this.fuoco = new Fuoco(this.bosco.nx, this.bosco.ny, era.fuoco, seed); this.fuoco.nuovoGiorno(this.meseAnno()); }
    }
    if (era.edifici) this.edifici = new EdificiMondo(era.edifici, this.size);
    if (era.ponti) this.ponti = new PontiMondo(era.ponti);
    if (era.ponti && era.chiatte) this.chiatte = new ChiatteMondo(era.chiatte, era.ponti);
    this.collegaBosco();
    this.raduraVillaggio();
    this.capanneIniziali();
    this.mercatoIniziale();
    this.zoneCampiIniziali();
    this.greggiIniziali();
    if (era.animaliLavoro && this.greggi && this.economia) { this.animali = new AnimaliLavoro(era.animaliLavoro); this.economia.animali = this.animali; }
    if (era.colture && this.economia) { this.colture = new Colture(era.colture); this.coltureMese = this.meseAssoluto(0); }
    if (era.fauna) { this.fauna = Fauna.iniziale(era.fauna, this.terrenoFauna(), seed); this.faunaMese = this.meseAssoluto(0); }
    this.collegaColture();
    this.nuovaFiliera();
    this.nuovaTerra();
    this.nuovoMercato();
    if (this.economia?.filiera) {
      const n = this.era.filiera!.inizio.raccoglitori;
      if (n > 0) this.economia.creaPosto("bottega", 0, n).mestiere = "raccoglitore"; // qualcuno porta già argilla e canne
    }
    this.nuovaAcqua();
  }

  /** Merci, attrezzi e botteghe di partenza (anche per i salvataggi fino alla versione 9, che non li avevano). */
  nuovaFiliera(): void {
    const e = this.economia, D = this.era;
    if (e && D.filiera && D.mestieri) e.filiera = Filiera.nuova(D.filiera, D.mestieri, e);
  }
  /** Campi di famiglia, contributo e granaio di partenza (anche per i salvataggi fino alla versione 10). */
  nuovaTerra(): void {
    const e = this.economia, D = this.era.terra;
    if (e && D) e.terra = Terra.nuova(D, e);
  }
  /** Orti, paga in merci e mercato (anche per i salvataggi fino alla versione 11, che non li avevano). */
  nuovoMercato(): void {
    const e = this.economia, D = this.era;
    if (e && D.mercato && D.filiera && D.mestieri) e.mercato = Mercato.nuovo(D.mercato, D.filiera.commercio.valore, e);
  }
  /** Acqua da bere: ognuno ha già il suo punto dal primo giorno (anche i salvataggi fino alla versione 24, che non l'avevano). */
  nuovaAcqua(): void {
    const e = this.economia, T = e?.dati.lavoro.trasporto;
    if (!e || !T || !this.era.acquaBere) return;
    e.acqua = new AcquaBere(this.era.acquaBere, T); this.aggiornaAcqua(0);
  }
  private aggiornaAcqua(giorni: number): void {
    const e = this.economia, A = e?.acqua; if (!e || !A) return;
    const v = this.centroVillaggio(); const M = this.era.acquaBere!.sporca.malattia, gravi = () => { let n = 0; for (const f of A.famiglie.values()) if ((f.male ?? 0) >= M.gravi) n++; return n; }, prima = gravi();
    A.passo(e.famiglie, (id) => e.case.get(id) ?? v, this.puntiAcqua(Math.max(1, giorni)), giorni);
    const ora = gravi(); if (!prima && ora) this.registro.push({ tick: this.tick, testo: `acqua cattiva: ${ora === 1 ? "una famiglia si è ammalata" : `${ora} famiglie si sono ammalate`} per quello che beve. Lavora meno, e se dura qualcuno può morire` });
  }
  /** quanto è torbida l'acqua che scorre, 0..1: media degli ultimi `giorni` (oggi compreso). Funzione di seme e giorno. */
  torbida(giorni = 1): number {
    const P = this.era.acqua.pioggia, T = this.era.acquaBere?.sporca.torbida; if (!P || !T) return 0; const g = this.giornoAssoluto(); let t = 0;
    for (let k = 0; k < giorni; k++) t += Math.max(0, Math.min(1, (gonfioRuscelli(P, this.seed, g - k, this.era.giorniPerAnno) - T.daGonfio) / (T.pienoGonfio - T.daGonfio)));
    return t / giorni;
  }
  /** chi sporca l'acqua oggi: botteghe che inquinano, case abitate, recinti delle bestie */
  private sporchi(): Sporco[] {
    const F = this.era.acquaBere!.sporca.fonti, S = this.size, H = this.height, E = this.edifici, out: Sporco[] = [], M = this.era.mestieri?.mestieri;
    const metti = (x: number, y: number, forza: number, siVede: boolean, nome: string) => { x = Math.max(0, Math.min(S - 1, Math.round(x))); y = Math.max(0, Math.min(S - 1, Math.round(y))); if (forza > 0) out.push({ x, y, quota: H[y * S + x], forza, siVede, nome }); };
    for (const b of E?.lista ?? []) {
      if (b.cantiere || b.stato <= 0) continue;
      const m = this.mestiereDiEdificio(b.tipo), sp = m && M?.[m].inquinaAcqua;
      if (sp) metti(b.x, b.y, sp === "infetta" ? F.infetta : F.intorbida, true, E!.dati.edifici[b.tipo].nome.toLowerCase());
      else if (b.famiglia !== undefined) metti(b.x, b.y, F.casa, false, "case");
    }
    for (const g of this.greggi?.greggi ?? []) metti(g.recinto[0], g.recinto[1], (g.adulti + g.giovani * 0.5) * (F.bestia[g.specie] ?? 0), false, "bestie");
    return out;
  }
  /** celle della riva del Tevere: non cambiano mai */
  private _riva: number[] | null = null;
  private get rivaTevere(): number[] {
    if (this._riva) return this._riva;
    const R = this.waterSim.river, S = this.size, out: number[] = [];
    for (let i = S; i < S * S - S; i++) if (R[i] && !(R[i - 1] && R[i + 1] && R[i - S] && R[i + S])) out.push(i);
    return (this._riva = out);
  }
  /**
   * Dove si può prendere acqua da bere: fonti e ruscelli (acqua che scorre), Tevere, pozzi e cisterne finiti. Palude e fossi no: acqua ferma.
   * Funzione dello stato di adesso, senza memoria: una partita ricaricata trova gli stessi punti.
   */
  puntiAcqua(giorni = 1): (PuntoAcqua & { bonta(casa: { x: number; y: number }): Bonta } & { cella(casa: { x: number; y: number }): [number, number] | null })[] {
    const D = this.era.acquaBere; if (!D) return [];
    const S = this.size, m = this.cellCm / 100, H = this.height, W = this.water, E = this.edifici, sponde = this.sponde;
    const N = D.sporca, sporchi = this.sporchi(), torbida = this.torbida(giorni), dove = (i: number) => ({ x: i % S, y: Math.floor(i / S), quota: H[i] });
    const punto = (chiave: string, tipo: PuntoAcqua["tipo"], nome: string, litriGiorno: number, celle: readonly number[], base = D.punti[tipo].qualita, difetto = "") => {
      // chi arriva vicino a questo corso d'acqua: pochi, si trovano una volta sola. Il Tevere scende verso y minori (la mappa ha il nord in alto)
      let via: { x: number; y: number; quota: number }[] | null = null, vicini: Sporco[] | null = null; const gia = new Map<number, Bonta>();
      const bonta = (casa: { x: number; y: number }): Bonta => {
        const c = cella(casa); if (!c || tipo === "cisterna") return { qualita: base, vista: base, perche: difetto ? [difetto] : [] };
        const i = c[1] * S + c[0], pronta = gia.get(i); if (pronta) return pronta;
        if (!vicini) {
          if (tipo === "ruscello") via = celle.map(dove);
          const R = N.raggioM[tipo] / m; vicini = sporchi.filter((s) => celle.some((j) => (j % S - s.x) ** 2 + (Math.floor(j / S) - s.y) ** 2 < R * R));
          if (tipo === "tevere" && vicini.length) via = celle.map(dove).sort((a, b) => b.y - a.y || a.x - b.x);
        }
        const perche = new Set<string>(); let visto = 0, nascosto = 0;
        for (const s of vicini) { const q = quantoSporca(N, s, tipo, dove(i), via, m); if (q <= 0) continue; if (s.siVede) visto += q; else nascosto += q; if (q >= 0.02) perche.add(s.nome); }
        const t = torbida * N.torbida.peso[tipo], pulita = base * (1 - t) * (1 - Math.min(N.massimo, visto));
        const out: Bonta = { qualita: pulita * (1 - Math.min(N.massimo, nascosto)), vista: pulita, perche: [...(difetto ? [difetto] : []), ...(t >= 0.05 ? ["pioggia"] : []), ...[...perche].sort()] };
        gia.set(i, out); return out;
      };
      const cella = (casa: { x: number; y: number }): [number, number] | null => {
        const riva = sponde.di([casa.x, casa.y]); let b = -1, bd = Infinity;
        for (const i of celle) { const d = (i % S - casa.x) ** 2 + (Math.floor(i / S) - casa.y) ** 2; if (d < bd && (tipo === "tevere" || sponde.diCella(i) === riva)) { bd = d; b = i; } }
        return b < 0 ? null : [b % S, Math.floor(b / S)];
      };
      return { chiave, tipo, nome, litriGiorno, cella, qualita: base, bonta, strada: (casa: { x: number; y: number }) => { const c = cella(casa); return c && { m: Math.hypot(c[0] - casa.x, c[1] - casa.y) * m, salitaM: (H[casa.y * S + casa.x] - H[c[1] * S + c[0]] - W[c[1] * S + c[0]] / 10) / 100 }; } };
    };
    const out: (ReturnType<typeof punto> & Pick<PuntoAcqua, "riempiMin" | "carico" | "di">)[] = [], polle = new Map<string, { celle: number[]; litri: number; fonte: boolean }>();
    for (const s of this.acque.sorgenti) {
      const i = s.y * S + s.x; if (this.opera[i] !== 0 || E?.cella[i]) continue; // chiusa da un'opera o da un edificio
      let q = polle.get(s.nome); if (!q) polle.set(s.nome, q = { celle: [], litri: 0, fonte: !s.mese });
      q.celle.push(i); q.litri += this.waterSim.litriSorgente(s) * this.era.tickPerGiorno;
    }
    for (const [nome, q] of polle) out.push(punto(`s:${nome}`, q.fonte ? "fonte" : "ruscello", nome, Math.floor(q.litri), q.celle));
    const fiume = this.rivaTevere.length ? punto("tevere", "tevere", "Tevere", 1e9, this.rivaTevere) : null; if (fiume) out.push(fiume);
    for (const b of E?.lista ?? []) {
      const F = E!.dati.edifici[b.tipo]; if (b.cantiere || b.stato <= 0 || E!.inDemolizione(b.id)) continue;
      if (F.funzione.acquaLitriGiorno) {
        if (!b.pozzo) continue; // finito oggi: la canna si misura all'alba
        const c = this.cannaPozzo(b); out.push(punto(`e${b.id}`, "pozzo", F.nome, Math.floor(F.funzione.acquaLitriGiorno * Math.min(1, c.acquaCm / D.pozzo.colonnaPienaCm)), [b.y * S + b.x], c.cattiva ? D.pozzo.qualitaPalude : undefined, c.cattiva ? "palude" : ""));
      } else if (F.funzione.discesaTevere) {
        const c = this.rivaVicina(b.x, b.y); if (!c || !fiume) continue; const q = punto(`e${b.id}`, "tevere", F.nome, 1e9, [c[1] * S + c[0]]), riva = sponde.di([b.x, b.y]);
        // stessa acqua del Tevere lì davanti; serve solo chi sta sulla sua riva
        out.push({ ...q, riempiMin: D.discesa.riempiMin, carico: D.discesa.carico, di: "tevere", bonta: () => fiume.bonta({ x: c[0], y: c[1] }), strada: (casa) => (sponde.di([casa.x, casa.y]) === riva ? q.strada(casa) : null) });
      } else if (F.funzione.acquaLitri) out.push(punto(`e${b.id}`, "cisterna", F.nome, Math.floor(Math.max(0, (b.acquaL ?? 0) - D.cisterna.riservaL) / D.cisterna.giorniScorta) + Math.min(this.acquaioliDi(b.id)?.litri ?? 0, Math.max(0, (b.acquaL ?? 0) - D.cisterna.riservaL)), [b.y * S + b.x], (b.acquaQ ?? D.punti.cisterna.qualita * 1000) / 1000, (b.acquaQ ?? 1000) < N.sicura * 1000 ? "acqua versata" : ""));
    }
    return out;
  }
  /** la cella d'acqua del Tevere più vicina, se sta a non più di `acquaM` metri: dove si può fare una discesa */
  private rivaVicina(x: number, y: number): [number, number] | null {
    const S = this.size, D = this.era.acquaBere?.discesa; if (!D) return null; let b = -1, bd = (D.acquaM / (this.cellCm / 100)) ** 2 + 0.01;
    for (const i of this.rivaTevere) { const d = (i % S - x) ** 2 + (Math.floor(i / S) - y) ** 2; if (d < bd) { bd = d; b = i; } }
    return b < 0 ? null : [b % S, Math.floor(b / S)];
  }
  /** una discesa al fiume si mette da sola sul punto di riva libero più vicino al tocco, girata verso l'acqua; gli altri edifici restano dove sono */
  aggancia(tipo: string, x: number, y: number, rot: Rotazione): { x: number; y: number; rot: Rotazione } {
    const D = this.era.acquaBere?.discesa, E = this.edifici, S = this.size; if (E?.dati.edifici[tipo]?.rupe) return E.versoRoccia(this.mondoEdifici(), tipo, x, y, rot);
    if (!D || !E?.dati.edifici[tipo]?.funzione.discesaTevere) return { x, y, rot };
    const R = D.agganciaM / (this.cellCm / 100), fiume = this.waterSim.river, prove: { x: number; y: number; rot: Rotazione; d: number }[] = [], m = this.mondoEdifici();
    for (const i of this.rivaTevere) {
      const a = i % S, b = Math.floor(i / S); if (Math.hypot(a - x, b - y) > R) continue;
      // verso l'acqua: rot 0 = y in giù, 1 = x in giù, 2 = y in su, 3 = x in su (edifici.ts, posa)
      for (const [r, dx, dy] of [[0, 0, -1], [1, -1, 0], [2, 0, 1], [3, 1, 0]] as const) {
        if (fiume[(b - dy) * S + a - dx]) continue; // di là c'è ancora fiume: non è la riva da questo lato
        for (const k of [4, 5]) { const u = a - dx * k, v = b - dy * k; prove.push({ x: u, y: v, rot: r, d: Math.hypot(u - x, v - y) }); }
      }
    }
    for (const p of prove.sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y || a.rot - b.rot)) if (E.prova(m, tipo, p.x, p.y, p.rot).ok) return { x: p.x, y: p.y, rot: p.rot };
    return { x, y, rot };
  }
  /**
   * Dove beve un gregge: l'acqua ferma o corrente più vicina al centro del pascolo (o al recinto), se ne ha per qualche giorno.
   * Funzione dello stato di adesso. null = niente acqua entro lontanoM.
   */
  acquaGregge(g: Gregge): { m: number; cella: [number, number] } | null {
    const A = this.era.acquaBere, B = A?.bestie; if (!A || !B) return null;
    const S = this.size, W = this.water, cm = this.cellCm / 100, R = Math.floor(B.lontanoM / cm), serve = (g.adulti + g.giovani * 0.5) * (A.bisogno.bestia[g.specie] ?? 0) * B.scortaGiorni;
    let x = g.recinto[0], y = g.recinto[1];
    if (g.zona) { const c = poligonoInCelle(g.zona, S); if (c.length) { let sx = 0, sy = 0; for (const i of c) { sx += i % S; sy += Math.floor(i / S); } x = Math.round(sx / c.length); y = Math.round(sy / c.length); } }
    const secche = new Set<number>(), litri = (da: number) => { // quanta ce n'è in quella pozza, fino a che basta
      const coda = [da], viste = new Set(coda); let l = 0;
      for (let k = 0; k < coda.length; k++) { const i = coda[k]; l += W[i] * cm * cm; if (l >= serve) return true; for (const j of [i - 1, i + 1, i - S, i + S]) if (j >= 0 && j < S * S && W[j] >= B.minMm && !viste.has(j)) { viste.add(j); coda.push(j); } }
      for (const i of coda) secche.add(i); return false;
    };
    let best: { d: number; i: number } | null = null;
    for (let r = 0; r <= R && !(best && best.d <= r); r++) { // cornici quadrate sempre più larghe
      const prova: { d: number; i: number }[] = [], vedi = (u: number, v: number) => { if (u < 0 || v < 0 || u >= S || v >= S) return; const i = v * S + u; if (W[i] >= B.minMm) { const d = Math.hypot(u - x, v - y); if (d <= R && (!best || d < best.d)) prova.push({ d, i }); } };
      for (let k = -r; k <= r; k++) { vedi(x + k, y - r); if (r) vedi(x + k, y + r); } for (let k = -r + 1; k < r; k++) { vedi(x - r, y + k); vedi(x + r, y + k); }
      for (const p of prova.sort((a, b) => a.d - b.d || a.i - b.i)) if (!secche.has(p.i) && litri(p.i)) { best = p; break; }
    }
    return best && { m: Math.round(best.d * cm), cella: [best.i % S, Math.floor(best.i / S)] };
  }
  /** misura l'acqua di ogni gregge: serve al mese che si chiude (greggi.ts) e ai pannelli */
  private abbevera(): void {
    const B = this.era.acquaBere?.bestie; if (!B || !this.greggi) return;
    for (const g of this.greggi.greggi) { const a = this.acquaGregge(g), m = a ? a.m : B.lontanoM; g.acquaM = a ? a.m : -1; g.quotaAcqua = Math.round((1 - (1 - B.resaMinima) * Math.max(0, Math.min(1, (m - B.vicinoM) / (B.lontanoM - B.vicinoM)))) * 1000) / 1000; }
  }
  /** quanto sta sopra o sotto la media la falda oggi (cm): segue la pioggia degli ultimi mesi, funzione di seme e giorno */
  scartoFaldaCm(): number {
    const P = this.era.acqua.pioggia, D = this.era.acquaBere?.pozzo; if (!P || !D) return 0;
    const g = this.giornoAssoluto(); let mm = 0; for (let k = 0; k < D.giorniPioggia; k++) mm += pioggiaDelGiorno(P, this.seed, g - k, this.era.giorniPerAnno);
    return Math.round(Math.max(D.scartoMinCm, Math.min(D.scartoMaxCm, (mm - D.mmNormali) * D.cmPerMm)));
  }
  /** un pozzo finito: profondità, acqua sul fondo oggi, e se la palude vicina la guasta */
  cannaPozzo(b: Edificio): { profondoM: number; acquaCm: number; cattiva: boolean } {
    const D = this.era.acquaBere!.pozzo, S = this.size, R = Math.round((D.paludeM * 100) / this.cellCm), p = b.pozzo; let cattiva = false;
    for (let y = Math.max(0, b.y - R); y <= Math.min(S - 1, b.y + R) && !cattiva; y++) for (let x = Math.max(0, b.x - R); x <= Math.min(S - 1, b.x + R); x++) {
      const i = y * S + x; if (this.water[i] >= 100 && !this.waterSim.river[i] && SOIL[this.soil[i]] === "fango" && (x - b.x) ** 2 + (y - b.y) ** 2 <= R * R) { cattiva = true; break; }
    }
    return p ? { profondoM: Math.max(0, (this.height[b.y * S + b.x] - p.fondoCm) / 100), acquaCm: Math.max(0, p.faldaCm + this.scartoFaldaCm() - p.fondoCm), cattiva } : { profondoM: 0, acquaCm: 0, cattiva };
  }
  private cisterne(): Edificio[] { const E = this.edifici; return E ? E.lista.filter((b) => !b.cantiere && b.stato > 0 && !!E.dati.edifici[b.tipo].funzione.acquaLitri && !E.inDemolizione(b.id)) : []; }
  /** m² che mandano acqua in una cisterna: il cerchio attorno, ma ogni pezzo di terra va solo alla cisterna più vicina */
  raccoltaM2(b: Edificio, tutte = this.cisterne()): number {
    const m2 = (this.cellCm / 100) ** 2, S = this.size, r2 = this.edifici!.dati.edifici[b.tipo].funzione.raccoltaM2! / m2 / Math.PI, R = Math.ceil(Math.sqrt(r2)); let n = 0;
    const altre = tutte.filter((q) => q.id !== b.id && Math.abs(q.x - b.x) <= 2 * R && Math.abs(q.y - b.y) <= 2 * R);
    for (let y = Math.max(0, b.y - R); y <= Math.min(S - 1, b.y + R); y++) for (let x = Math.max(0, b.x - R); x <= Math.min(S - 1, b.x + R); x++) {
      const d = (x - b.x) ** 2 + (y - b.y) ** 2; if (d > r2 || this.water[y * S + x] >= 100) continue;
      if (altre.every((q) => { const e = (x - q.x) ** 2 + (y - q.y) ** 2; return e > d || (e === d && q.id > b.id); })) n++;
    }
    return n * m2;
  }
  /** Ogni giorno: la pioggia entra nelle cisterne, chi beve le svuota; un pozzo appena finito trova la sua falda. */
  private avanzaVasche(): void {
    const E = this.edifici, D = this.era.acquaBere; if (!E || !D) return;
    this.misuraPozzi();
    const C = this.cisterne(); if (!C.length) return;
    const mm = this.pioggiaOggi(), A = this.economia?.acqua;
    if (this.economia?.posti.some((p) => p.tipo === "acqua")) this.preparaRipari(); // il riparo conta sulle forze e non si salva: si rilegge ogni giorno dagli edifici
    for (const b of C) {
      const cap = E.dati.edifici[b.tipo].funzione.acquaLitri!, prima = b.acquaL ?? 0;
      const dentro = mm ? Math.floor(mm * this.raccoltaM2(b, C) * D.punti.raccoltaCisterna) : 0;
      const p = this.acquaioliDi(b.id), beve = A?.presi(`e${b.id}`) ?? 0, piove = Math.min(cap, prima + dentro);
      // gli acquaioli versano quello che ci sta, contando quello che intanto si beve
      const versati = p ? Math.max(0, Math.min(this.giroAcquaioli(p)?.litri ?? 0, cap - piove + beve)) : 0; if (p) p.litri = versati;
      // la qualità si mescola: la pioggia è pulita, quella portata vale quanto il punto dove l'hanno presa oggi
      const pioggiaQ = D.punti.cisterna.qualita * 1000, entra = piove - prima, f = versati ? this.fonteAcquaioli(p!) : null, tot = prima + entra + versati;
      if (tot > 0 && (versati || b.acquaQ !== undefined)) b.acquaQ = Math.max(0, Math.min(1000, Math.round((prima * (b.acquaQ ?? pioggiaQ) + entra * pioggiaQ + versati * (f?.punto.bonta(b).qualita ?? 1) * 1000) / tot)));
      b.acquaL = Math.max(0, Math.min(cap, piove + versati - beve));
      const poca = cap * D.cisterna.quotaAvviso; // l'avviso parte quando si scende sotto, non ogni giorno
      if (prima >= poca && b.acquaL < poca) this.registro.push({ tick: this.tick, testo: `cisterna quasi vuota (n. ${b.id}): restano ${b.acquaL.toLocaleString("it-IT")} litri, chi ci andava torna alle fonti` });
      if (prima < cap && b.acquaL >= cap) this.registro.push({ tick: this.tick, testo: `cisterna piena (n. ${b.id})` });
    }
  }
  /** il posto degli acquaioli di una cisterna */
  acquaioliDi(edificio: number): Posto | undefined { return this.economia?.posti.find((p) => p.tipo === "acqua" && p.edificio === edificio); }
  /** dove prendono l'acqua: il Tevere, o la fonte o il ruscello più comodo dalla cisterna */
  fonteAcquaioli(p: Posto): { punto: ReturnType<World["puntiAcqua"]>[number]; cella: [number, number]; m: number; salitaM: number } | null {
    const b = this.edifici?.lista.find((q) => q.id === p.edificio), A = this.economia?.acqua, T = this.economia?.dati.lavoro.trasporto; if (!b || !A || !T) return null;
    const D = this.era.acquaBere!; let best: { punto: ReturnType<World["puntiAcqua"]>[number]; min: number } | null = null;
    for (const q of this.puntiAcqua()) { if (p.fonte === "fonte" ? q.tipo !== "fonte" && q.tipo !== "ruscello" : q.tipo !== "tevere") continue; const min = A.minuti(q, b); if (min === null) continue; const tot = min + (q.carico ?? 1) * D.acquaioli.caricoMin.persona; if (!best || tot < best.min) best = { punto: q, min: tot }; }
    const s = best?.punto.strada(b), cella = best?.punto.cella(b); return best && s && cella ? { punto: best.punto, cella, m: s.m * T.fattorePercorso, salitaM: s.salitaM } : null;
  }
  /** quanto portano al giorno, con chi e con che bestie c'è adesso; dalla fonte non più di quella che le famiglie lasciano */
  giroAcquaioli(p: Posto): (GiroAcqua & { m: number; nome: string }) | null {
    const e = this.economia, f = this.fonteAcquaioli(p), T = e?.dati.lavoro.trasporto; if (!e || !f || !T) return null;
    const { persone, giornate } = e.forzaPosto(p), S = this.animali?.assegnati.get(p.id), g = giroAcqua(this.era.acquaBere!, persone, giornate, { asino: S?.asino ?? 0, cavallo: this.animali?.cavalliDaSoma ? S?.cavallo ?? 0 : 0, bue: S?.bue ?? 0 }, { m: f.m, salitaM: f.salitaM, carico: f.punto.carico }, T.oreLavoro, this.animali?.dati ?? null, T.velocitaMh);
    const altri = e.posti.reduce((n, q) => n + (q !== p && q.id < p.id && q.tipo === "acqua" && q.fonte === p.fonte ? q.litri ?? 0 : 0), 0);
    return { ...g, litri: Math.min(g.litri, Math.max(0, f.punto.litriGiorno - (e.acqua?.presi(f.punto.chiave) ?? 0) - altri)), m: Math.round(f.m), nome: f.punto.nome };
  }
  /** cisterna sparita o in demolizione: gli acquaioli smettono */
  private aggiornaAcquaioli(): void {
    const e = this.economia; if (!e) return; const vive = new Set(this.cisterne().map((b) => b.id));
    for (const p of [...e.posti]) if (p.tipo === "acqua" && !vive.has(p.edificio!)) { this.animali?.togliPosto(p.id); e.chiudiPosto(p.id); e.pulisciDiretti(); }
  }
  /** strada degli acquaioli per il disegno: dalla cisterna alla riva */
  viaAcquaioli(p: Posto): [number, number][] | null {
    const f = this.fonteAcquaioli(p), b = this.edifici?.lista.find((q) => q.id === p.edificio); if (!f || !b) return null;
    // non si passa per orti e campi: si scende al fiume dove la riva è libera, lì vicino
    const S = this.size, no = new Uint8Array(S * S); for (const q of this.edifici!.lista) if (q.lotto) for (const i of celleLotto(q.lotto, S)) no[i] = 1;
    for (const q of this.economia!.posti) if (q.tipo === "campo" && q.zona) for (const i of this.celleDelPosto(q)) no[i] = 1;
    const orlo = (c: [number, number]): [number, number] => { const L = Math.hypot(b.x - c[0], b.y - c[1]), via = (k: number): [number, number] => [Math.round(c[0] + ((b.x - c[0]) * k) / Math.max(1, L)), Math.round(c[1] + ((b.y - c[1]) * k) / Math.max(1, L))]; let k = 0; while (k < L - 3 && this.water[via(k)[1] * S + via(k)[0]] >= 100) k++; return via(k + 1); };
    const libero = ([x, y]: [number, number]) => { for (let v = -4; v <= 4; v += 2) for (let u = -4; u <= 4; u += 2) { const i = (y + v) * S + x + u; if (no[i]) return false; } return true; };
    let a = orlo(f.cella);
    if (f.punto.tipo === "tevere" && !f.punto.di && !libero(a)) for (const c of this.rivaTevere.map((i): [number, number] => [i % S, Math.floor(i / S)]).filter((c) => Math.hypot(c[0] - f.cella[0], c[1] - f.cella[1]) < 150).sort((p, q) => Math.hypot(p[0] - f.cella[0], p[1] - f.cella[1]) - Math.hypot(q[0] - f.cella[0], q[1] - f.cella[1]))) { const q = orlo(c); if (libero(q)) { a = q; break; } }
    return this.stradaLibera([b.x, b.y], a, (i) => no[i] === 1).via;
  }
  private misuraPozzi(): void {
    const E = this.edifici, D = this.era.acquaBere?.pozzo; if (!E || !D) return;
    for (const b of E.lista) {
      const F = E.dati.edifici[b.tipo]; if (b.pozzo || b.cantiere || b.stato <= 0 || !F.funzione.acquaLitriGiorno) continue;
      const im = impronta(F, b.x, b.y, b.rot), giu = faldaM(E.dati, im, this); if (!isFinite(giu)) continue;
      let q = 0, n = 0; for (const i of celleImpronta(im, this.size)) { q += this.height[i]; n++; }
      const faldaCm = Math.round(q / n - giu * 100); b.pozzo = { faldaCm, fondoCm: faldaCm + this.scartoFaldaCm() - D.sottoFaldaCm };
    }
  }
  /** salvataggi fino alla versione 25: pozzi e cisterne c'erano, ma senza la loro acqua */
  acquaVecchiSalvataggi(): void { this.misuraPozzi(); for (const b of this.cisterne()) b.acquaL ??= Math.floor(this.edifici!.dati.edifici[b.tipo].funzione.acquaLitri! / 2); }

  /** Fodera d'argilla: tutto lo scavo che contiene la cella toccata. Coi cantieri attivi lo fanno le persone. */
  private rivesti(x: number, y: number): void {
    const D = this.era.acquaBere?.rivestimento, S = this.size, H = this.height, B = this.base.height, argilla = SOIL.indexOf("argilla"); if (!D) return;
    const no = (m: string) => { this.registro.push({ tick: this.tick, testo: `rivestimento rifiutato: ${m}` }); };
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const scavo = (i: number) => H[i] <= B[i] - 30 && !this.waterSim.river[i] && this.opera[i] === 0 && !this.edifici?.cella[i], da = y * S + x;
    if (!scavo(da)) { no("qui non c'è uno scavo. Prima scava la vasca, poi toccala"); return; }
    if ([...this.cantieri.values()].some((k) => k.celle.includes(da))) { no("qui c'è già un cantiere: aspetta che finisca"); return; }
    const viste = new Set([da]), pila = [da];
    while (pila.length && viste.size <= D.maxCelle) { const i = pila.pop()!, a = i % S; for (const j of [a ? i - 1 : -1, a < S - 1 ? i + 1 : -1, i - S, i + S]) if (j >= 0 && j < S * S && !viste.has(j) && scavo(j)) { viste.add(j); pila.push(j); } }
    if (viste.size > D.maxCelle) { no(`lo scavo è troppo grande (oltre ${Math.round((D.maxCelle * (this.cellCm / 100) ** 2) / 100) * 100} m²)`); return; }
    const celle = [...viste].filter((i) => this.soil[i] !== argilla).sort((a, b) => H[a] - H[b] || a - b); // dal fondo ai bordi
    if (!celle.length) { no("è già foderato d'argilla"); return; }
    const e = this.economia, L = e?.dati.lavoro.cantieri;
    if (!this.cantieriAttivi || !e || !L) { for (const i of celle) { this.soil[i] = argilla; this.veg[i] = 0; } this.sporcaCelle(celle); return; }
    const n = celle.length, prima = Int32Array.from(celle, (i) => H[i]), p = e.creaPosto("cantiere", 0, L.lavoratoriIniziali, undefined, 1), tot = n * D.giornateCella;
    p.cantiere!.restaGiornate = tot; p.distanzaM = this.distanzaLavoro(celle).distanzaM;
    this.cantieri.set(p.id, { posto: p.id, tipo: "rivesti", creato: this.tick, celle: Int32Array.from(celle), prima, quota: prima.slice(), veg: new Uint8Array(n), opera: new Uint8Array(n), costo: new Float64Array(n).fill(D.giornateCella),
      strati: 1, fatte: 0, parziale: 0, canali: [], paratoie: [], traccia: riquadroCelle(celle, S), testo: `vasca foderata d'argilla, ${n * (this.cellCm / 100) ** 2} m²` });
    this.registro.push({ tick: this.tick, testo: `cantiere ${p.id}: vasca da foderare d'argilla — ${Math.ceil(tot)} giornate di lavoro` });
  }
  private sporcaCelle(celle: number[]): void { const r = riquadroCelle(celle, this.size), xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); this.dirty.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }); }
  /** Capanne senza orto (salvataggi vecchi): ne ricevono uno se accanto c'è posto. */
  aggiungiOrti(): void {
    const E = this.edifici; if (!E?.dati.quartiere.lotto) return;
    const w = this.mondoEdifici();
    for (const b of E.lista) if (!b.lotto && !b.cantiere) { const l = E.lottoPer(w, b.tipo, b.x, b.y, b.rot); if (l) { b.lotto = l; this.liberaTerra(l); } }
  }
  /** mestiere che si fa in un tipo di edificio */
  mestiereDiEdificio(tipo: string): string | undefined {
    return Object.entries(this.era.mestieri?.mestieri ?? {}).find(([, m]) => m.luogo.tipo === "edificio" && m.luogo.edificio === tipo)?.[0];
  }
  /** Ogni bottega finita ha il suo posto di lavoro; se l'edificio sparisce o si demolisce, il posto si chiude. */
  private aggiornaBotteghe(): void {
    const e = this.economia, E = this.edifici;
    if (!e?.filiera || !E) return;
    const vive = new Map<number, string>();
    for (const b of E.lista) { const m = this.mestiereDiEdificio(b.tipo); if (m && !b.cantiere && b.stato > 0 && !E.inDemolizione(b.id)) vive.set(b.id, m); }
    for (const p of [...e.posti]) if (p.tipo === "bottega" && p.edificio !== undefined && !vive.has(p.edificio)) { e.chiudiPosto(p.id); e.pulisciDiretti(); }
    for (const [id, m] of vive) {
      if (e.posti.some((p) => p.edificio === id)) continue;
      const n = E.dati.edifici[E.lista.find((b) => b.id === id)!.tipo].funzione.posti ?? 1, p = e.creaPosto("bottega", 0, n, undefined, 1);
      p.mestiere = m; p.edificio = id; p.postiMax = n;
      this.registro.push({ tick: this.tick, testo: `${e.filiera.mestieri.mestieri[m].nome}: bottega aperta, ${n} persone` });
    }
  }

  /** L'economia manda le persone nelle vigne e negli oliveti: il lavoro del mese lo chiede la coltura. */
  collegaColture(): void {
    const e = this.economia;
    if (!e) return;
    e.colturePermanenti = {
      lavoroMese: (p) => {
        const c = p.colturaId !== undefined ? this.colture?.coltura(p.colturaId) : undefined;
        if (!c) return null;
        const v = this.colture!.giornateVolute(c, this.meseAnno());
        if (v.pianta > 0) return { fase: "piantagione", voluto: v.pianta };
        if (v.raccolta > 0) return { fase: "raccoltaFrutti", voluto: v.raccolta + v.cura };
        return v.cura > 0 ? { fase: "cura", voluto: v.cura } : null;
      },
    };
  }

  terrenoFauna() { return { n: this.size, cellCm: this.cellCm, veg: this.veg }; }

  /**
   * Fine mese: la selvaggina nasce, muore, si sposta; il villaggio la disturba; i lupi passano (e valgono per le greggi);
   * caprioli, cinghiali e cervi mangiano i campi seminati delle loro zone.
   */
  private avanzaFauna(): void {
    const F = this.fauna;
    if (!F || this.meseAssoluto(this.tick) <= this.faunaMese) return;
    const mese = this.faunaMese % 12, t = this.terrenoFauna();
    this.faunaMese++;
    F.aggiornaHabitat(t); // disboscamenti e campi cambiano il bosco
    const Z = F.nz * F.nz, L = F.celleZona, nz = F.nz, haCella = (this.cellCm / 100) ** 2 / 10000;
    const zonaCella = (c: number) => ((((c / this.size) | 0) / L) | 0) * nz + (((c % this.size) / L) | 0);
    const occupato = new Float32Array(Z), campiHa = new Float32Array(Z), campiZona = new Map<number, Float32Array>();
    const e = this.economia;
    // disturbo [Ipotesi]: quota della zona occupata da campi, cantieri, vigne, ×3; ogni edificio +0,03
    for (const p of e?.posti ?? []) {
      if (!p.zona || p.tipo === "pascolo") continue;
      const celle = this.celleDelPosto(p), perZona = new Float32Array(Z);
      for (const c of celle) perZona[zonaCella(c)] += haCella;
      for (let z = 0; z < Z; z++) occupato[z] += perZona[z];
      if (p.tipo === "campo" && p.seminatoHa > p.raccoltoHa) {
        const q = (p.seminatoHa - p.raccoltoHa) / Math.max(1e-9, celle.length * haCella);
        for (let z = 0; z < Z; z++) campiHa[z] += perZona[z] * q;
        campiZona.set(p.id, perZona);
      }
    }
    const disturbo = new Float32Array(Z);
    for (let z = 0; z < Z; z++) disturbo[z] = F.haZona[z] > 0 ? Math.min(1, (3 * occupato[z]) / F.haZona[z]) : 0;
    for (const b of this.edifici?.lista ?? []) { const z = zonaCella(b.y * this.size + b.x); disturbo[z] = Math.min(1, disturbo[z] + 0.03); }
    const r = F.passoMese(mese, t, { disturbo, campiHa });
    this.ultimoMeseFauna = r;
    // danni: grano mangiato in piedi, tolto dagli ettari seminati in proporzione (resa del campo)
    if (e && r.dannoTotaleKg > 0) {
      let persoHa = 0;
      for (const p of e.posti) {
        const pz = campiZona.get(p.id); if (!pz) continue;
        const resa = e.dati.lavoro.colture[p.coltura!].resaKgHa * (e.terra?.fattoreResa(p) ?? 1);
        let kg = 0;
        for (let z = 0; z < Z; z++) if (pz[z] > 0 && campiHa[z] > 0) kg += r.dannoCampiKg[z] * Math.min(1, (pz[z] * (p.seminatoHa - p.raccoltoHa) / Math.max(1e-9, p.ettari)) / campiHa[z]);
        const ha = Math.min(p.seminatoHa - p.raccoltoHa, kg / resa);
        if (ha > 0) { p.seminatoHa -= ha; p.sarchiatoHa = Math.min(p.sarchiatoHa, p.seminatoHa); persoHa += ha; }
      }
      if (persoHa > 0.01) this.registro.push({ tick: this.tick, testo: `selvaggina nei campi: ${Math.round(r.dannoTotaleKg)} kg di grano mangiati in piedi (${Math.round(persoHa * 100) / 100} ha)` });
    }
    if (r.lupiPresenti) this.registro.push({ tick: this.tick, testo: `lupi nei dintorni questo mese${r.predeDeiLupi ? ` (${r.predeDeiLupi} capi di selvaggina presi)` : ""}: greggi fuori dallo stazzo in pericolo` });
  }

  /** Fine mese: le giornate date a vigne e oliveti passano alle colture; frutto raccolto → vino e olio in scorta. */
  private avanzaColture(): void {
    const C = this.colture, e = this.economia;
    if (!C || !e || this.meseAssoluto(this.tick) <= this.coltureMese) return;
    const mese = this.coltureMese % 12, anno = Math.floor(this.coltureMese / 12);
    this.coltureMese++;
    const posto = new Map<number, Posto>();
    for (const p of e.posti) if (p.tipo === "coltura" && p.colturaId !== undefined) posto.set(p.colturaId, p);
    const r = C.passoMese(mese, anno, (c) => posto.get(c.id)?.fattoMese ?? 0);
    for (const p of posto.values()) p.fattoMese = 0;
    // uva e olive entrano nelle merci e si pigiano in casa (filiera.ts); senza filiera diventano subito vino e olio
    const FI = e.filiera;
    if (r.fruttoKg.vite) { if (FI) FI.aggiungi("uva", r.fruttoKg.vite); else e.vinoL += C.vinoDaUva(r.fruttoKg.vite); this.prodottiColture.uvaKg += r.fruttoKg.vite; }
    if (r.fruttoKg.olivo) { if (FI) FI.aggiungi("olive", r.fruttoKg.olivo); else e.olioKg += C.olioDaOlive(r.fruttoKg.olivo); this.prodottiColture.oliveKg += r.fruttoKg.olivo; }
    this.prodottiColture.persoKg += r.persoKg;
    for (const id of r.piantate) { const c = C.coltura(id)!; this.registro.push({ tick: this.tick, testo: `${c.tipo === "vite" ? "vigna" : "oliveto"} piantato: ${c.piante} piante` }); }
    if (r.persoKg > 0) this.registro.push({ tick: this.tick, testo: `colture: ${r.persoKg} kg di frutto rimasti sulla pianta (raccolta non finita)` });
  }

  /**
   * Greggi di partenza (DECISO utente 2026-12-11): recinto al villaggio e un pascolo per gregge sul prato libero più vicino,
   * fuori dai campi [Ipotesi: il giocatore può ridisegnarlo]. Ettari = fabbisogno sull'erba dei mesi magri (d'inverno c'è il fieno).
   * Una zona sola per gregge. Il prato va a chi mangia solo erba (pecore, buoi, cavalli); capre e asini stanno nella macchia, i maiali nel bosco.
   */
  private greggiIniziali(): void {
    const D = this.era.greggi, T = this.economia?.dati.lavoro.trasporto;
    if (!D) return;
    const m = this.cellCm / 100, half = (this.size * m) / 2;
    const v = T ? { gx: Math.round((T.villaggioM[0] + half) / m), gy: Math.round((half - T.villaggioM[1]) / m) } : { gx: this.size >> 1, gy: this.size >> 1 };
    this.greggi = Greggi.iniziali(D, [v.gx, v.gy], this.seed);
    this.greggiMese = this.meseAssoluto(0);
    // i campi non sono pascolo: si tolgono dalle celle libere prima di cercare
    // allargati di un blocco (19 celle): così nessun blocco di pascolo tocca un campo
    const S = this.size, occupato = this.operaEOrti().slice(), campo = new Uint8Array(S * S), riga = new Uint8Array(S * S), R = 19;
    for (const p of this.economia?.posti ?? []) if (p.zona) for (const c of this.celleDelPosto(p)) campo[c] = 1;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (campo[y * S + x]) for (let k = Math.max(0, x - R); k <= Math.min(S - 1, x + R); k++) riga[y * S + k] = 1;
    for (let x = 0; x < S; x++) for (let y = 0; y < S; y++) if (riga[y * S + x]) for (let k = Math.max(0, y - R); k <= Math.min(S - 1, y + R); k++) occupato[k * S + x] = 1;
    const magri = D.mesiMagri ?? D.pascoloKgHaGiorno.map((_, m) => m);
    const erba = magri.reduce((a, m) => a + D.pascoloKgHaGiorno[m], 0) / magri.length;
    const richiesti = this.greggi.greggi.map((g) => ({ coltura: String(g.id), veg: VEG_PASCOLO_INIZIO[g.specie], unaZona: true,
      ettari: ((g.adulti + g.giovani * 0.5) * D.specie[g.specie].pascoloKgGiorno) / erba }));
    const r = this.economia?.dati.inizio.raduraVillaggioM ?? 0;
    const zone = campiIniziali(this.size, this.cellCm, occupato, this.veg, this.water, v, richiesti, (r + 40) / m);
    for (const g of this.greggi.greggi) {
      const z = zone.find((q) => q.coltura === String(g.id));
      if (z) this.greggi.impostaZona(g.id, z.zona);
      // al via (20 aprile) le greggi stanno già al pascolo, se ne hanno uno
      g.alPascolo = !!z && !D.mesiFieno.includes(this.greggiMese % 12);
    }
    // pastori (richiesta utente 2026-12-15: ogni zona ha le sue persone ±): un posto "pascolo" per gregge, quanti ne servono
    this.aggiornaPascoli(true); this.abbevera();
  }

  /**
   * Un posto di lavoro "pascolo" per ogni gregge con una zona: la sua zona è il pascolo, le persone sono i pastori.
   * Nuova partita: tanti pastori quanti ne servono (greggi.pastoriVoluti); salvataggi vecchi: 0 (come prima), li mette il giocatore.
   */
  private aggiornaPascoli(nuova = false): void {
    const G = this.greggi, e = this.economia;
    if (!G || !e) return;
    const t = { n: this.size, veg: this.veg, acquaMm: this.water };
    for (const p of [...e.posti]) if (p.tipo === "pascolo" && !G.greggi.some((g) => g.id === p.gregge && g.zona)) { e.chiudiPosto(p.id); e.pulisciDiretti(); }
    for (const g of G.greggi) {
      if (!g.zona) continue;
      let p = e.posti.find((q) => q.tipo === "pascolo" && q.gregge === g.id);
      if (!p) {
        p = e.creaPosto("pascolo", 0, nuova ? G.pastoriVoluti(g) : 0, undefined, 1, { zona: g.zona, distanzaM: 0 });
        p.gregge = g.id;
      } else if (JSON.stringify(p.zona) !== JSON.stringify(g.zona)) p.zona = g.zona.map(([x, y]) => [x, y] as [number, number]);
      p.ettari = G.ettariPascolo(g, t);
    }
    this.ripariGreggi();
  }

  /**
   * Dove dorme ogni gregge (richiesta utente 2026-12-22: di notte gli animali vanno in stalle e recinti).
   * Si sceglie lo stazzo o la stalla finita più vicina al pascolo che ha posto per quella specie (a turno per id di gregge);
   * senza ripari costruiti il gregge dorme nel recinto di frasche al margine del pascolo, dal lato del villaggio [Ipotesi].
   * Il riparo può stare oltre il fiume (utente 2026-12-25) se c'è un ponte, o se la barca ce la fa in poche corse: ogni barca ha
   * turniMaxSera corse la sera per tutte le greggi insieme. Se no il gregge dorme sulla riva del pascolo.
   * Cambia solo il punto (g.recinto), non stazzoCapi né i lupi [semplificazione: i conti dei lupi restano quelli di prima].
   */
  private ripariGreggi(): void {
    const G = this.greggi;
    if (!G) return;
    const S = this.size, ED = this.edifici, T = this.economia?.dati.lavoro.trasporto, m = this.cellCm / 100, half = (S * m) / 2;
    const vx = T ? Math.round((T.villaggioM[0] + half) / m) : S >> 1, vy = T ? Math.round((half - T.villaggioM[1]) / m) : S >> 1;
    const usati = new Map<number, number>(), passi = this.ponti ? this.passiGreggi() : [], corse = new Map<string, number>(), max = this.chiatte?.dati.turniMaxSera ?? 0;
    for (const g of [...G.greggi].sort((a, b) => a.id - b.id)) {
      if (!g.zona) continue;
      const celle = poligonoInCelle(g.zona, S);
      if (!celle.length) continue;
      let cx = 0, cy = 0; for (const c of celle) { cx += c % S; cy += Math.floor(c / S); } cx /= celle.length; cy /= celle.length;
      const riva = this.ponti ? this.sponde.diCella(celle[celle.length >> 1]) : 0;
      const capi = g.adulti + g.giovani;
      let meglio: { id: number; x: number; y: number; d: number; cap: number; via?: PassoGreggi } | null = null;
      const grande = GRANDI.includes(g.specie), turni = (p: PassoGreggi) => (p.ponte ? 0 : Math.ceil(capi / Math.max(1, grande ? p.grandi : p.capi)));
      for (const ed of ED?.lista ?? []) {
        if (ed.cantiere || ed.stato <= 0) continue;
        let via: PassoGreggi | undefined;
        if (riva) { const la = this.sponde.di([ed.x, ed.y]); if (la !== riva) { via = passi.find((p) => { const a = this.sponde.di(p.a), b = this.sponde.di(p.b); return ((a === riva && b === la) || (a === la && b === riva)) && (p.ponte || (corse.get(p.chiave) ?? 0) + turni(p) <= max); }); if (!via) continue; } }
        const cap = capiStazzo(ED!.dati, ed, g.specie) + (grande ? capienze(ED!.dati, [ed]).capiBovini : 0) - (usati.get(ed.id) ?? 0);
        if (cap <= 0) continue;
        const d = Math.hypot(ed.x - cx, ed.y - cy);
        if (!meglio || (!via && meglio.via) || (!via === !meglio.via && d < meglio.d)) meglio = { id: ed.id, x: ed.x, y: ed.y, d, cap, via }; // prima chi sta sulla stessa riva
      }
      if (meglio) { g.recinto = [meglio.x, meglio.y]; usati.set(meglio.id, (usati.get(meglio.id) ?? 0) + Math.min(capi, meglio.cap)); if (meglio.via) corse.set(meglio.via.chiave, (corse.get(meglio.via.chiave) ?? 0) + turni(meglio.via)); continue; }
      let b = celle[0], bd = Infinity;
      for (const c of celle) { if (riva && this.sponde.diCella(c) !== riva) continue; const d = Math.hypot(c % S - vx, Math.floor(c / S) - vy); if (d < bd) { bd = d; b = c; } }
      g.recinto = [b % S, Math.floor(b / S)];
    }
  }
  /** Ogni nuovo mese: pascolo, nascite, morti e prodotti delle greggi (conteggi interi, deterministico). */
  private avanzaGreggi(): void {
    const G = this.greggi;
    if (!G || this.meseAssoluto(this.tick) <= this.greggiMese) return;
    this.greggiMese++;
    const mese = this.greggiMese % 12, t = { n: this.size, veg: this.veg, acquaMm: this.water };
    // i capi al lavoro mangiano di più: il cibo in più si chiede al pascolo del loro gregge (il primo della specie)
    const A = this.animali, primo = new Map<SpecieGregge, number>();
    for (const g of G.greggi) if (!primo.has(g.specie)) primo.set(g.specie, g.id);
    const extra = (g: { id: number; specie: SpecieGregge }) => {
      if (!A || primo.get(g.specie) !== g.id || !(SPECIE_LAVORO as string[]).includes(g.specie)) return 0;
      const sp = g.specie as SpecieLavoro, F = A.dati.fatica;
      return A.alLavoro(sp) * G.dati.specie[sp].pascoloKgGiorno * F.ciboInPiuLavoro * F.giorniLavoroMese;
    };
    // pastori: le persone del posto "pascolo" di ogni gregge nell'ultimo passo dell'economia
    const ec = this.economia;
    const pastori = (g: { id: number }) => ec ? ec.posti.reduce((n, p) => n + (p.tipo === "pascolo" && p.gregge === g.id ? p.pastori ?? 0 : 0), 0) : 0;
    // fieno dalla scorta comune, ai greggi in ordine, finché ce n'è (greggi.ts lo chiede solo d'inverno o senza erba)
    // ordine (allevamento deciso dall'utente 2026-12-22): prima i cavalli, che si tengono da parte il fieno fino a febbraio;
    // poi buoi e asini, col fieno del mese; pecore, capre e maiali prendono quello che avanza
    // [Probabile: Catone 30 e 54, fieno e fronde ai buoi]
    const GRANDI = FIENO_TUTTO_ANNO;
    // quanto fieno mancherà a un gregge nel mese m (stesso conto di greggi.ts: bisogno meno erba)
    const bisogno = (g: Gregge, m = mese) =>
      Math.max(0, Math.round(G.fabbisognoKg(g, m, extra(g)) - G.ettariPascolo(g, t) * G.dati.pascoloKgHaGiorno[m] * 30));
    // mesi da coprire coi cavalli: questo e, se si è già in autunno o inverno, anche i seguenti fino a febbraio
    const mesiCavalli = [mese];
    if (mese >= 8 || mese < 1) for (let m = mese; m !== 1;) { m = (m + 1) % 12; mesiCavalli.push(m); }
    let perCavalli = 0, perGrandi = 0;
    for (const g of G.greggi) {
      if (g.specie === "cavallo") for (const m of mesiCavalli) perCavalli += bisogno(g, m);
      else if (GRANDI.includes(g.specie)) perGrandi += bisogno(g);
    }
    const fienoDato = (g: Gregge, kg: number) => {
      if (!ec) return 0;
      const cavallo = g.specie === "cavallo", grande = GRANDI.includes(g.specie);
      if (cavallo) perCavalli -= bisogno(g); else if (grande) perGrandi -= bisogno(g);
      const daParte = cavallo ? 0 : Math.max(0, perCavalli) + (grande ? 0 : Math.max(0, perGrandi));
      const d = Math.max(0, Math.min(Math.floor(kg), ec.fienoKg - daParte));
      ec.fienoKg -= d; return d;
    };
    // lupi: con la fauna vera passano solo in certi mesi (fattore 0 o più di 1, media 1); senza, media fissa 1
    // fuochi accesi vicino allo stazzo: i lupi stanno alla larga (fuochiAccesi.lupiVicinoAlFuoco)
    // pastori con lancia o spada: ne prendono meno
    const F = this.fauna, armi = ec?.filiera?.fattoreLupi(ec.posti.reduce((n, p) => n + (p.tipo === "pascolo" ? p.pastori ?? 0 : 0), 0)) ?? 1;
    const lupi = F || armi < 1 || this.edifici?.accesi.size ? (g: Gregge) => (F ? F.fattoreLupi : 1) * armi * this.lupiFuoco(g) : undefined;
    this.abbevera();
    const e = G.passoMese(mese, t, pastori, fienoDato, extra, lupi);
    // il fieno in scorta si guasta: poco nei fienili (fino alla loro capienza), di più all'aperto
    if (ec && ec.fienoKg > 0) {
      const cap = this.edifici ? this.edifici.capienze().fienoKg : 0, sotto = Math.min(ec.fienoKg, cap);
      ec.fienoKg = G.fienoDopoMese(sotto, true) + G.fienoDopoMese(ec.fienoKg - sotto, false);
    }
    // maiali: crescono di ~3 volte l'anno; a novembre (mese della ghianda finita) si macella quello che il pascolo non regge [Ipotesi]
    if (mese === 10) {
      const erbaMedia = G.dati.pascoloKgHaGiorno.reduce((a, b) => a + b, 0) / 12;
      for (const g of G.greggi) {
        if (g.specie !== "maiale") continue;
        const s = G.dati.specie.maiale, regge = Math.floor((G.ettariPascolo(g, t) * erbaMedia) / s.pascoloKgGiorno - g.giovani * 0.5);
        const via = g.adulti - Math.max(0, regge);
        if (via > 0) {
          const kg = G.macella(g.id, via); e.prodotti.carne += kg;
          this.registro.push({ tick: this.tick, testo: `maiali: ${via} macellati a novembre (il pascolo ne regge ${Math.max(0, regge)}), ${kg} kg di carne` });
        }
      }
      const m = G.passoMeseFine().pelli; e.pelli.bovine += m.bovine; e.pelli.ovine += m.ovine; // la carne è già nell'esito del mese
    }
    // morti e macellati: le squadre al lavoro si accorciano
    if (A) {
      const adulti: Partial<Record<SpecieGregge, number>> = {};
      for (const g of G.greggi) adulti[g.specie] = (adulti[g.specie] ?? 0) + g.adulti;
      A.adegua(adulti);
    }
    for (const k of ["latte", "lana", "letame", "carne"] as const) this.prodottiGreggi[k] += e.prodotti[k];
    this.ultimoMeseGreggi = e;
    // latte, carne, lana e pelli entrano nelle merci: si mangiano, si filano, si conciano (filiera.ts)
    const FI = ec?.filiera;
    if (FI) for (const [m, kg] of [["latte", e.prodotti.latte], ["carne", e.prodotti.carne], ["lana", e.prodotti.lana], ["pelliBovine", e.pelli.bovine], ["pelliOvine", e.pelli.ovine]] as const) FI.aggiungi(m, kg);
    if (e.mortiDiFame > 0) this.registro.push({ tick: this.tick, testo: `greggi: ${e.mortiDiFame} capi morti di fame (pascolo scarso o niente fieno)` });
  }

  /** I campi seminati di partenza diventano zone sulla terra libera più vicina al villaggio (DECISO utente 2026-12-14). */
  private zoneCampiIniziali(): void {
    const e = this.economia, I = e?.dati.inizio, T = e?.dati.lavoro.trasporto;
    if (!e || !I?.campiSeminati || !T) return;
    const m = this.cellCm / 100, half = (this.size * m) / 2;
    const villaggio = { gx: (T.villaggioM[0] + half) / m, gy: (half - T.villaggioM[1]) / m };
    const vecchi = e.posti.filter((p) => p.tipo === "campo" && !p.zona && p.coltura && I.campiSeminati![p.coltura]);
    if (!vecchi.length) return;
    const richiesti = vecchi.map((p) => ({ coltura: p.coltura!, ettari: p.seminatoHa }));
    const zone = campiIniziali(this.size, this.cellCm, this.operaEOrti(), this.veg, this.water, villaggio, richiesti, ((I.raduraVillaggioM ?? 0) + 40) / m);
    for (const v of vecchi) {
      const mie = zone.filter((z) => z.coltura === v.coltura);
      if (!mie.length) continue; // niente terra libera: resta il campo senza zona
      e.chiudiPosto(v.id);
      let resta = v.seminatoHa, persone = v.lavoratoriVoluti;
      mie.forEach((z, k) => {
        const celle = poligonoInCelle(z.zona, this.size);
        const ha = this.ettariCelle("campo", celle);
        const quota = k === mie.length - 1 ? persone : Math.round((v.lavoratoriVoluti * ha) / v.seminatoHa);
        const p = e.creaPosto("campo", ha, Math.max(0, Math.min(persone, quota)), v.coltura, v.priorita,
          { zona: z.zona, distanzaM: distanzaCelle(celle, this.size, this.cellCm, T) });
        persone -= p.lavoratoriVoluti;
        const sem = Math.min(ha, Math.max(0, resta)); resta -= sem;
        p.pulitoHa = p.aratoHa = p.arato2Ha = p.erpicatoHa = p.seminatoHa = p.sarchiatoHa = sem;
        this.celleZone.set(p.id, celle);
      });
    }
  }

  /** A inizio partita il villaggio sta in una radura (dato [Ipotesi] dell'economia): alberi tolti, terra a prato. */
  /**
   * Capanne di partenza (thread casa, DECISO utente 2026-12-15): una capanna finita per famiglia nella radura del villaggio,
   * posate come farebbero le famiglie nel quartiere (posaNelQuartiere: 6 m tra capanne, terra più piana prima).
   */
  private capanneIniziali(): void {
    const E = this.edifici, e = this.economia, T = e?.dati.lavoro.trasporto, r = e?.dati.inizio.raduraVillaggioM;
    if (!E || !e || !T || !r || !this.era.case) return;
    const m = this.cellCm / 100, half = (this.size * m) / 2, S = this.size;
    const vx = (T.villaggioM[0] + half) / m, vy = (half - T.villaggioM[1]) / m, rc = r / m;
    const fam = [...e.famiglie].sort((a, b) => a.id - b.id), L = E.dati.quartiere.lotto;
    // il primo quartiere è un poligono di 16 lati, così si tocca e si allarga come le zone disegnate
    const cerchio = (raggio: number) => {
      const poli: Poligono = [];
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        poli.push([Math.max(0, Math.min(S - 1, Math.round(vx + raggio * Math.cos(a)))), Math.max(0, Math.min(S - 1, Math.round(vy + raggio * Math.sin(a))))]);
      }
      return poli;
    };
    if (L) {
      // ogni famiglia ha capanna e orto recintato (DECISO utente 2026-12-22), attorno allo spiazzo del mercato
      const sp = (L.spiazzoM / m) ** 2, vicina = new Uint8Array(S * S), pila = [Math.round(vy) * S + Math.round(vx)]; vicina[pila[0]] = 1;
      while (pila.length) { // solo terra raggiungibile a piedi dal centro senza attraversare acqua
        const i = pila.pop()!, x = i % S, y = (i / S) | 0;
        for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (a >= 0 && b >= 0 && a < S && b < S && !vicina[b * S + a] && this.water[b * S + a] <= L.acquaMaxMm) { vicina[b * S + a] = 1; pila.push(b * S + a); }
      }
      const fuori = (i: number) => !vicina[i] || (i % S - vx) ** 2 + (Math.floor(i / S) - vy) ** 2 < sp;
      let poli: Poligono = [], pose: ReturnType<typeof posaConLotti> = [];
      for (let R = r; R <= 400; R += 10) {
        poli = cerchio(R / m);
        pose = posaConLotti(E.dati, L, poligonoInCelle(poli, S), fam.length, E.contesto(this.mondoEdifici()), this.cellCm, new Rng((this.seed ^ 0xca5e) >>> 0), { x: vx, y: vy }, fuori);
        if (pose.length >= fam.length) break;
      }
      this.quartieri.push({ id: this.nextQuartiere++, zona: poli });
      pose.forEach((q, k) => {
        const ed = E.posaFinita(this.mondoEdifici(), q.tipo, q.x, q.y, q.rot, fam[k].id); if (!ed) return;
        ed.lotto = q.lotto;
        const im = impronta(E.dati.edifici[q.tipo], q.x, q.y, q.rot);
        this.liberaTerra([im.x0 - 1, im.y0 - 1, im.w + 2, im.h + 2]); this.liberaTerra(q.lotto);
      });
      this.aggiornaCase();
      return;
    }
    const poli = cerchio(rc);
    this.quartieri.push({ id: this.nextQuartiere++, zona: poli });
    const pose = posaNelQuartiere(E.dati, poligonoInCelle(poli, S), fam.length, E.contesto(this.mondoEdifici()), new Rng((this.seed ^ 0xca5e) >>> 0));
    pose.forEach((q, k) => E.posaFinita(this.mondoEdifici(), q.tipo, q.x, q.y, q.rot, fam[k].id));
    this.aggiornaCase();
  }

  /** opere più i blocchi da 20 celle che contengono un orto: campi e pascoli di partenza ne stanno fuori */
  private operaEOrti() {
    const o = this.opera.slice(), S = this.size, B = 20;
    for (const b of this.edifici?.lista ?? []) if (b.lotto) {
      const [x0, y0, w, h] = b.lotto;
      for (let y = Math.max(0, Math.floor((y0 - 2) / B) * B); y < Math.min(S, Math.ceil((y0 + h + 2) / B) * B); y++) for (let x = Math.max(0, Math.floor((x0 - 2) / B) * B); x < Math.min(S, Math.ceil((x0 + w + 2) / B) * B); x++) o[y * S + x] = 1;
    }
    return o;
  }
  /** toglie alberi e macchia da un rettangolo (terra già curata da chi ci abita) */
  private liberaTerra([x0, y0, w, h]: Lotto): void {
    const b = this.bosco; if (!b) return;
    const k = Math.round((b.dati.cellaM * 100) / this.cellCm);
    for (let cy = Math.floor(y0 / k); cy <= Math.floor((y0 + h - 1) / k); cy++) for (let cx = Math.floor(x0 / k); cx <= Math.floor((x0 + w - 1) / k); cx++) {
      const c = cy * b.nx + cx;
      if (!b.libera(c)) b.disbosca([c]);
      this.liberaCelleFini(c);
    }
  }
  /** Gli orti restano puliti (chi ci abita toglie le piantine) e ogni famiglia ha quello della sua capanna. */
  private aggiornaOrti(): void {
    const e = this.economia, E = this.edifici, m2 = (this.cellCm / 100) ** 2;
    if (!e?.mercato || !E) return;
    e.mercato.ortoM2.clear();
    for (const b of E.lista) if (b.lotto && !b.cantiere && b.famiglia !== undefined && b.stato > 0) {
      this.liberaTerra(b.lotto);
      let asciutte = 0; for (const i of celleLotto(b.lotto, this.size)) if (this.opera[i] === 0 && this.water[i] <= E.dati.quartiere.lotto!.acquaMaxMm) asciutte++;
      e.mercato.ortoM2.set(b.famiglia, asciutte * m2);
    }
    // mercato comune: aperto se ce n'è uno finito e in piedi; ognuno ci va da casa sua (chi non ha casa, dal centro del villaggio)
    const M = this.mercatoComune(), cm = this.cellCm / 100;
    e.mercato.strada = M ? new Map(e.famiglie.map((f) => { const c = e.case.get(f.id) ?? this.centroVillaggio(); return [f.id, Math.hypot(c.x - M.x, c.y - M.y) * cm]; })) : null;
  }
  /** il mercato comune in uso: il primo finito, in piedi e non in demolizione */
  mercatoComune() { return this.edifici?.lista.find((b) => !!this.edifici!.dati.edifici[b.tipo]?.funzione.banchi && !b.cantiere && b.stato > 0 && !this.edifici!.inDemolizione(b.id)) ?? null; }
  /** centro del villaggio in celle */
  centroVillaggio(): { x: number; y: number } {
    const V = this.economia?.dati.lavoro.trasporto?.villaggioM ?? [0, 0], m = this.cellCm / 100;
    return { x: Math.round(this.size / 2 + V[0] / m), y: Math.round(this.size / 2 - V[1] / m) };
  }
  /** Il villaggio di partenza ha già il suo mercato nello spiazzo lasciato libero tra gli orti (utente 2026-12-25): nel punto più piano e asciutto. */
  private mercatoIniziale(): void {
    const E = this.edifici, D = E?.dati.edifici.mercato, L = E?.dati.quartiere.lotto;
    if (!E || !D || !L || !this.era.mercato || !this.economia) return;
    const c = this.centroVillaggio(), m = this.cellCm / 100, w = this.mondoEdifici(), R = Math.floor(L.spiazzoM / m); let best: [number, number, number, 0 | 1] | null = null;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) for (const rot of [0, 1] as const) {
      const im = impronta(D, c.x + dx, c.y + dy, rot);
      if ([[im.x0, im.y0], [im.x0 + im.w, im.y0], [im.x0, im.y0 + im.h], [im.x0 + im.w, im.y0 + im.h]].some(([x, y]) => Math.hypot(x - c.x, y - c.y) > R + 2)) continue;
      let hi = -Infinity, lo = Infinity, ok = true;
      for (let y = im.y0; y < im.y0 + im.h && ok; y++) for (let x = im.x0; x < im.x0 + im.w; x++) { const i = y * this.size + x; if (E.cella[i] || this.opera[i] || this.water[i] > L.acquaMaxMm) { ok = false; break; } hi = Math.max(hi, this.height[i]); lo = Math.min(lo, this.height[i]); }
      const voto = hi - lo + Math.hypot(dx, dy) * 2; // cm di dislivello, più un poco per stare in centro
      if (ok && (!best || voto < best[0])) best = [voto, c.x + dx, c.y + dy, rot];
    }
    if (!best || !E.posaFinita(w, "mercato", best[1], best[2], best[3])) return;
    const im = impronta(D, best[1], best[2], best[3]); this.liberaTerra([im.x0, im.y0, im.w, im.h]);
  }

  /** Prima del passo: riparo di ogni famiglia (buono, danneggiato, nessuno) e capanne da riparare (thread casa). */
  private preparaRipari(): void {
    const E = this.edifici, e = this.economia, D = this.era.case;
    if (!e) return;
    e.ripari.clear(); e.riparazioni.clear();
    if (!E || !D || !e.caseDati) return;
    const soglia = E.dati.manutenzione.sogliaDanno;
    for (const ed of E.lista) {
      if (ed.famiglia === undefined || ed.cantiere || ed.stato <= 0) continue;
      e.ripari.set(ed.famiglia, ed.stato < soglia ? "danneggiato" : "buono");
      if (daRiparare(ed.stato, D)) {
        const c = costoRiparazione(E.dati, ed);
        e.riparazioni.set(ed.famiglia, { giornate: c.giornate, legnaKg: Math.ceil((c.materialiKg.legnoDuro ?? 0) + (c.materialiKg.legnoTenero ?? 0)) });
      }
    }
  }
  /** Falò e fiaccole: ogni notte del passo bruciano la legna comune; senza legna restano spenti (niente fuoco finto). */
  private bruciaFuochi(notti: number): void {
    const E = this.edifici, e = this.economia;
    if (!E || !e) return;
    const prima = E.accesi.size, legna = { kg: e.granaio.legna };
    const r = E.bruciaNotti(notti, legna);
    e.granaio.legna = legna.kg; this.legnaFuochiKg = r.kg + (this.chiatte?.bruciaNotti(notti, e, this.waterSim.riverLevel) ?? 0);
    if (r.senzaLegna && (prima > E.accesi.size || !this.avvisoFuochi)) this.registro.push({ tick: this.tick, testo: `${r.senzaLegna === 1 ? "Un fuoco è rimasto spento" : `${r.senzaLegna} fuochi sono rimasti spenti`}: non c'è legna comune per la notte` });
    this.avvisoFuochi = r.senzaLegna > 0;
  }
  /** legna bruciata dai fuochi nell'ultimo passo (kg), per i pannelli */
  legnaFuochiKg = 0;
  private avvisoFuochi = false;

  /** Moltiplicatore dei lupi per un gregge: più basso se un fuoco acceso illumina il suo stazzo. */
  private lupiFuoco(g: { recinto: [number, number] }): number {
    const E = this.edifici, k = this.era.fuoco?.fuochiAccesi?.lupiVicinoAlFuoco;
    if (!E || k === undefined || !E.accesi.size) return 1;
    const m = this.cellCm / 100;
    for (const l of E.luci(m)) if (l.acceso && Math.hypot(l.x - g.recinto[0], l.y - g.recinto[1]) * m <= l.raggioM) return k;
    return 1;
  }

  /** Dopo il passo: capanne riparate, usura di tutti gli edifici, incendi dei focolari (thread casa). */
  private dopoPassoCase(giorni: number): void {
    const E = this.edifici, e = this.economia, D = this.era.case;
    if (!E || !e) return;
    const casaDi = new Map(E.lista.filter((ed) => ed.famiglia !== undefined).map((ed) => [ed.famiglia!, ed]));
    for (const f of e.riparate) { const ed = casaDi.get(f); if (ed) ed.stato = 1; }
    if (e.riparate.length) this.registro.push({ tick: this.tick, testo: `${e.riparate.length} famiglie hanno riparato la loro capanna` });
    let crollati = 0;
    for (const ed of E.lista) if (!E.demol.has(ed.id) && usura(E.dati, ed, giorni).crollato) crollati++;
    if (crollati) this.registro.push({ tick: this.tick, testo: `${crollati} edifici crollati per l'usura: restano le macerie (demoliscili per ricostruire)` });
    if (!D || !e.caseDati) return;
    // focolari: ogni capanna abitata può prendere fuoco, e il fuoco passa alle vicine
    // i fuochi accesi all'aperto (falò, fiaccole) sono focolari anche loro: non bruciano, ma passano il fuoco alle capanne vicine
    const abitate = E.lista.filter((ed) => (ed.famiglia !== undefined || E.accesi.has(ed.id)) && !ed.cantiere && ed.stato > 0).map((ed) => {
      const d = E.dati.edifici[ed.tipo];
      return { id: ed.id, x: ed.x, y: ed.y, rischioAnno: d.rischioFuocoAnno, distanzaFuocoM: d.distanzaFuocoM };
    });
    const mese = this.meseAnno(), rng = new Rng((this.seed ^ 0xf0c0 ^ Math.imul(e.passo, 0x9e3779b1)) >>> 0);
    const bruciate = incendiFocolari(abitate, mese, giorni / 365, this.cellCm / 100, D, rng).filter((id) => !E.accesi.has(id));
    for (const id of bruciate) {
      const ed = E.lista.find((q) => q.id === id)!;
      ed.stato = 0;
      const f = e.famiglie.find((q) => q.id === ed.famiglia);
      if (f) { f.scorte.farro = 0; f.scorte.fave = 0; f.scorte.legna = 0; }
    }
    if (bruciate.length) {
      this.registro.push({ tick: this.tick, testo: `🔥 ${bruciate.length === 1 ? "Una capanna è bruciata" : `${bruciate.length} capanne sono bruciate`} dal focolare: la famiglia ha perso la dispensa e cerca un'altra capanna` });
      this.aggiornaCase();
    }
  }

  /** Chi abita dove (case.ts): Edificio.famiglia e, per l'economia, capanna e posti letto di ogni famiglia. */
  private aggiornaCase(): void {
    const E = this.edifici, e = this.economia;
    if (!E || !e || !this.era.case || !E.haCapanne()) { if (e) { e.case.clear(); e.caseDati = null; } return; }
    e.caseDati = this.era.case; e.cellM = this.cellCm / 100;
    const capanne = E.capanneAbitabili();
    const vecchie = new Map<number, { x: number; y: number }>();
    for (const [f, c] of e.case) vecchie.set(f, { x: c.x, y: c.y });
    const a = assegnaCase(e.famiglie, capanne, vecchie);
    const perId = new Map(capanne.map((c) => [c.id, c]));
    const abitata = new Map([...a].map(([f, c]) => [c, f]));
    for (const ed of E.lista) {
      if (!perId.has(ed.id)) { delete ed.famiglia; continue; } // crollata, bruciata o in demolizione: non ci abita più nessuno
      const f = abitata.get(ed.id);
      if (f === undefined) delete ed.famiglia; else ed.famiglia = f;
    }
    e.case.clear();
    for (const [f, cid] of a) { const c = perId.get(cid)!; e.case.set(f, { x: c.x, y: c.y, personeMax: c.personeMax }); }
  }

  /** Dove possono andare `quante` capanne nuove nella zona (senza posarle). */
  poseNelQuartiere(zona: Poligono, quante: number): { tipo: string; x: number; y: number; rot: Rotazione; lotto?: Lotto }[] {
    const E = this.edifici, L = E?.dati.quartiere.lotto;
    if (!E) return [];
    if (L) {
      const S = this.size, x = zona.reduce((t, p) => t + p[0], 0) / zona.length, y = zona.reduce((t, p) => t + p[1], 0) / zona.length;
      // lo spiazzo al centro del villaggio resta libero anche per le capanne nuove
      const T = this.economia?.dati.lavoro.trasporto, m = this.cellCm / 100, half = (S * m) / 2, sp = (L.spiazzoM / m) ** 2;
      const vx = T ? (T.villaggioM[0] + half) / m : -1e9, vy = T ? (half - T.villaggioM[1]) / m : -1e9;
      return posaConLotti(E.dati, L, poligonoInCelle(zona, S), quante, E.contesto(this.mondoEdifici()), this.cellCm, new Rng((this.seed ^ 0xca5e ^ this.tick) >>> 0), { x, y },
        (i) => (i % S - vx) ** 2 + (Math.floor(i / S) - vy) ** 2 < sp, E.lista.filter((b) => b.lotto).map((b) => b.lotto!));
    }
    return posaNelQuartiere(E.dati, poligonoInCelle(zona, this.size), quante, E.contesto(this.mondoEdifici()), new Rng((this.seed ^ 0xca5e ^ this.tick) >>> 0));
  }
  /** Zona per abitazioni valida: poligono come le altre zone. Si può disegnare sopra i campi, ma lì le capanne non vanno. */
  provaQuartiere(raw: unknown): { ok: true; zona: Poligono; entrano: number } | { ok: false; motivo: string } {
    if (!this.edifici || !this.era.case) return { ok: false, motivo: "in quest'era non ci sono case" };
    const r = controllaPoligono(raw, this.size, { minCelle: MIN_CELLE_ZONA, maxLato: MAX_LATO_AREA });
    if (!r.ok) return { ok: false, motivo: r.motivo };
    const fiume = this.oltreFiume(r.celle); if (fiume) return { ok: false, motivo: `la zona ${fiume}` };
    return { ok: true, zona: r.p, entrano: this.poseNelQuartiere(r.p, 500).length };
  }
  /** capanne (finite e in cantiere) con il centro nella zona del quartiere */
  capanneDelQuartiere(q: Quartiere): { id: number; finita: boolean; famiglia?: number }[] {
    const E = this.edifici;
    if (!E) return [];
    const celle = new Set(poligonoInCelle(q.zona, this.size));
    return E.lista.filter((ed) => E.dati.edifici[ed.tipo]?.funzione?.famiglie && celle.has(ed.y * this.size + ed.x))
      .map((ed) => ({ id: ed.id, finita: !ed.cantiere && !E.demol.has(ed.id), ...(ed.famiglia !== undefined ? { famiglia: ed.famiglia } : {}) }));
  }
  private applyQuartiere(op: ComandoQuartiere): void {
    const E = this.edifici;
    if (!E) return;
    const posa = (zona: Poligono, n: number) => {
      let fatte = 0;
      for (const q of this.poseNelQuartiere(zona, Math.max(0, Math.min(100, n | 0)))) if (E.posa(this.mondoEdifici(), q.tipo, q.x, q.y, q.rot, q.lotto).ok) fatte++;
      return fatte;
    };
    if (op.op === "crea") {
      const r = this.provaQuartiere(op.zona);
      if (!r.ok) { this.registro.push({ tick: this.tick, testo: `Zona per abitazioni non valida: ${r.motivo}` }); return; }
      const q = { id: this.nextQuartiere++, zona: r.zona };
      this.quartieri.push(q);
      const n = posa(q.zona, op.capanne);
      this.registro.push({ tick: this.tick, testo: `Zona per abitazioni: ${n} capanne in cantiere${n < (op.capanne | 0) ? ` (ne entravano solo ${n})` : ""}` });
    } else if (op.op === "capanne") {
      const q = this.quartieri.find((k) => k.id === op.id);
      if (!q) return;
      const n = posa(q.zona, op.n);
      this.registro.push({ tick: this.tick, testo: `Quartiere ${q.id}: ${n} capanne nuove in cantiere` });
    } else if (op.op === "togli") {
      // si toglie solo la zona: le capanne restano dove sono
      this.quartieri = this.quartieri.filter((k) => k.id !== op.id);
    }
  }

  private raduraVillaggio(): void {
    const r = this.economia?.dati.inizio.raduraVillaggioM, T = this.economia?.dati.lavoro.trasporto, b = this.bosco;
    if (!r || !T || !b) return;
    const m = b.dati.cellaM, half = (this.size * this.cellCm) / 200;
    for (let cy = 0; cy < b.ny; cy++)
      for (let cx = 0; cx < b.nx; cx++) {
        const x = (cx + 0.5) * m - half, z = half - (cy + 0.5) * m;
        if (Math.hypot(x - T.villaggioM[0], z - T.villaggioM[1]) > r) continue;
        const c = cy * b.nx + cx;
        b.disbosca([c]); this.liberaCelleFini(c);
      }
  }

  meseAnno(): number { return meseDi((Math.floor(this.tick / this.era.tickPerGiorno) + this.era.giornoInizio) % 365); }
  /** combustibile di una cella da 10 m (0..1000): alberi, poi sottobosco, erba, macchia, canneto; niente su acqua e opere */
  combustibile(c: number): number {
    const b = this.bosco!, C = this.era.fuoco!.combustibile, k = Math.round((b.dati.cellaM * 100) / this.cellCm);
    const x = (c % b.nx) * k + (k >> 1), y = Math.floor(c / b.nx) * k + (k >> 1);
    if (x >= this.size || y >= this.size) return 0;
    const i = y * this.size + x;
    if (this.water[i] > 0 || this.opera[i] !== 0) return 0;
    const r = b.disponibile([c]), legna = r.duro + r.tenero + r.ardere + r.canne;
    const v = this.veg[i];
    const erba = v === 1 ? C.prato : v === 2 ? C.macchia : v === 4 ? C.canneto : 0;
    return Math.min(1000, Math.round((legna * 1000) / C.kgPieno) + (legna > 0 ? C.sottobosco : erba));
  }
  /** celle di bosco delle zone di debbio in corso: il fuoco lì dentro è voluto */
  private zoneDebbio(): Set<number> {
    const s = new Set<number>();
    for (const p of this.economia?.posti ?? []) if (p.debbio) for (const c of this.celleBoscoDelPosto(p)) s.add(c);
    return s;
  }
  private avanzaFuoco(): void {
    const f = this.fuoco, b = this.bosco;
    if (!f || !b) return;
    if (this.tick % this.era.tickPerGiorno === 0) f.nuovoGiorno(this.meseAnno());
    if (this.tick % f.dati.tickPerPasso !== 0) return;
    const bagnato = this.pioggiaOggi() >= 2; // sotto la pioggia il fuoco stenta
    const spente = f.passo(this.meseAnno(), (c) => (bagnato ? Math.floor(this.combustibile(c) / 4) : this.combustibile(c)));
    if (!spente.length) return;
    const zona = this.zoneDebbio();
    let fuori = 0;
    for (const c of spente) {
      // il fuoco uccide alberi e piantine; restano i ceppi, che ricacciano
      b.taglia([c], Infinity, true); b.conta[0][c] = 0;
      if (!zona.has(c)) fuori++;
    }
    if (fuori > 0) {
      const ha = (fuori * b.dati.cellaM * b.dati.cellaM) / 10000;
      this.ultimoIncendio.fuoriZona += fuori;
      this.registro.push({ tick: this.tick, testo: `incendio: bruciati ${Math.round(ha * 100) / 100} ha fuori dalle zone di debbio` });
    }
  }

  /** mesi passati dall'anno di inizio, al tick dato */
  meseAssoluto(tick: number): number {
    const g = Math.floor(tick / this.era.tickPerGiorno) + this.era.giornoInizio;
    return Math.floor(g / 365) * 12 + meseDi(g % 365);
  }
  /** Ogni mese il bosco cresce, muore, si semina: un pezzo per tick, così nessun tick si blocca. */
  private avanzaBosco(): void {
    const b = this.bosco;
    if (!b) return;
    if (this.boscoParte >= PARTI_MESE_BOSCO) {
      if (this.meseAssoluto(this.tick) <= this.boscoMese) return;
      this.boscoMese++; this.boscoParte = 0;
      this.fuoco?.nuovoMese();
    }
    b.passoMeseParte(this.boscoMese % 12, this.adattaBosco!, this.boscoParte, PARTI_MESE_BOSCO);
    this.boscoParte++;
  }

  /** celle di 10 m del bosco dentro la zona di un posto */
  private celleBosco = new Map<number, number[]>();
  celleBoscoDelPosto(p: Posto): number[] {
    let c = this.celleBosco.get(p.id);
    if (!c) { c = p.zona && this.bosco ? this.bosco.celleInPoligono(inMetri(p.zona, this.cellCm / 100)) : []; this.celleBosco.set(p.id, c); }
    return c;
  }
  /** legna (kg) ancora in piedi nella zona di un posto */
  legnaNellaZona(p: Posto): number {
    if (!this.bosco) return Infinity;
    const r = this.bosco.disponibile(this.celleBoscoDelPosto(p));
    return r.duro + r.tenero + r.ardere;
  }
  /** Le celle fini di una cella di bosco ripulita tornano terra libera (prato), così ci si può fare un campo. */
  private liberaCelleFini(c: number): void {
    const b = this.bosco!, k = Math.round((b.dati.cellaM * 100) / this.cellCm), S = this.size;
    const x0 = (c % b.nx) * k, y0 = Math.floor(c / b.nx) * k;
    let cambiate = 0;
    for (let y = y0; y < Math.min(S, y0 + k); y++)
      for (let x = x0, i = y * S + x0; x < Math.min(S, x0 + k); x++, i++) {
        const v = this.veg[i];
        if (v === 2 || v === 3 || (v === 4 && this.water[i] === 0)) { this.veg[i] = 1; cambiate++; }
      }
    if (cambiate) this.dirty.push({ x0, y0, x1: Math.min(S - 1, x0 + k - 1), y1: Math.min(S - 1, y0 + k - 1) });
  }
  /** L'economia taglia e disbosca sugli alberi veri. */
  collegaBosco(): void {
    const e = this.economia, b = this.bosco;
    if (!e || !b) return;
    const legna = (r: { duro: number; tenero: number; ardere: number }) => r.duro + r.tenero + r.ardere;
    e.boscoReale = {
      taglia: (p, kg) => kg > 0 ? legna(b.taglia(this.celleBoscoDelPosto(p), kg)) : 0,
      disbosca: (p, giornate, perGiorno, quotaCeppo, brucia) => {
        const gpc = e.dati.lavoro.bosco.giornatePerCeppo ?? 2;
        let budget = giornate + (p.avanzoGiorni ?? 0), kg = 0, finito = true;
        for (const c of this.celleBoscoDelPosto(p)) {
          // senza alberi veri resta la macchia bassa: si sterpa insieme al resto, senza conto a parte [semplificazione]
          if (b.libera(c)) { this.liberaCelleFini(c); continue; }
          const d = b.disponibile([c]);
          const costo = legna(d) / perGiorno + (b.ceppi[c] + d.fusti) * gpc * quotaCeppo;
          if (budget >= costo) {
            const r = legna(b.disbosca([c])); if (!brucia) kg += r; budget -= costo; this.liberaCelleFini(c);
            if (brucia) this.fuoco?.accendi(c); // il debbio è fuoco vero: può passare alle celle vicine
            continue;
          }
          finito = false;
          // non basta per tutta la cella: si abbatte quello che si può, i ceppi restano per il passo dopo
          const taglio = Math.floor(budget * perGiorno);
          if (legna(d) > 0 && taglio > 0) { const r = legna(b.taglia([c], taglio, true)); if (!brucia) kg += r; budget = 0; }
          break;
        }
        p.avanzoGiorni = finito ? 0 : budget;
        return { kg, finito };
      },
    };
  }

  /** Aie finite → Economia.aie (stato, una volta sola) e, per ogni campo, l'aia più vicina con i metri da fare coi covoni. */
  private aggiornaAie(): void {
    const e = this.economia, E = this.edifici;
    if (!e || !E || !e.dati.lavoro.aia) return;
    const m = this.cellCm / 100, f = e.dati.lavoro.trasporto?.fattorePercorso ?? 1, centri: { id: number; x: number; y: number }[] = [];
    for (const ed of E.lista) {
      if (ed.tipo !== "aia" || ed.cantiere || E.inDemolizione(ed.id)) continue;
      if (!e.aie.some((a) => a.id === ed.id)) e.aie.push({ id: ed.id, covoni: { farro: 0, fave: 0 }, grano: { farro: 0, fave: 0 }, pagliaKg: 0 });
      const im = impronta(E.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot);
      centri.push({ id: ed.id, x: im.x0 + im.w / 2, y: im.y0 + im.h / 2 });
    }
    e.aiaDelPosto.clear();
    if (!centri.length) return;
    for (const p of e.posti) {
      if (p.tipo !== "campo" || !p.zona?.length) continue;
      let cx = 0, cy = 0;
      for (const [x, y] of p.zona) { cx += x; cy += y; }
      cx /= p.zona.length; cy /= p.zona.length;
      let best = centri[0], d = Infinity;
      for (const c of centri) { const q = Math.hypot(c.x - cx, c.y - cy); if (q < d) { d = q; best = c; } }
      e.aiaDelPosto.set(p.id, { aia: best.id, m: Math.round(d * m * f) });
    }
  }

  /** giorni interi passati dall'inizio della partita */
  giorniPassati(): number { return Math.floor(this.tick / this.era.tickPerGiorno); }

  /** Ora (0..24) della giornata simbolica: un passo dell'economia va da un'alba alla successiva (thread casa, giorno.ts). */
  oraDelGiorno(): number {
    const [t, T] = this.giornata(), G = this.era.case?.giorno; if (!T) return 12;
    return G ? oraDelGiornoNotteVeloce(t, T, this.calendar().giorno, G) : oraDelGiorno(t, T);
  }
  /** tick passati dall'alba di questa giornata simbolica, e quanti ne dura; 0, 0 = mondo senza persone */
  giornata(): [number, number] {
    const e = this.economia;
    if (!e) return [0, 0];
    const P = e.dati.passiPerAnno, k = e.passo % P, anno = Math.floor(e.passo / P), T = this.era.tickPerGiorno;
    const t0 = (anno * 365 + Math.floor((k * 365) / P)) * T, t1 = (anno * 365 + Math.floor(((k + 1) * 365) / P)) * T;
    return [this.tick - t0, Math.max(1, t1 - t0)];
  }
  /** cosa fa la gente adesso (notte, alba, giorno, rientro, sera) e luce del cielo 0..1; null se l'era non ha il giorno */
  momentoDelGiorno(): null | { ora: number; momento: Momento; luce: number } {
    const G = this.era.case?.giorno;
    if (!G || !this.economia) return null;
    const ora = this.oraDelGiorno(), g = this.calendar().giorno;
    return { ora, momento: momento(ora, g, G), luce: luce(ora, g, G) };
  }

  private depositiMerci() { const E = this.edifici; return E ? E.lista.filter((b) => !b.cantiere && b.stato > 0 && !E.inDemolizione(b.id) && E.dati.edifici[b.tipo]?.funzione.depositoMerci) : []; }
  /**
   * Merci dalle botteghe al deposito più vicino (senza deposito: al centro del villaggio). Solo conti: chi parte, con cosa e quando
   * arriva. Quello che è a bordo diventa scorta all'arrivo. Le cave si abbassano col materiale cavato.
   */
  private avanzaTrasporti(): void {
    const e = this.economia, F = e?.filiera, E = this.edifici, D = F?.dati.trasporto;
    if (!e || !F || !E || !D) return;
    const T = F.trasporti;
    for (const v of T.viaggi) if (this.tick >= v.arriva && Object.keys(v.merci).length) { F.consegna(e, v.merci); v.merci = {}; }
    if (T.viaggi.some((v) => this.tick >= v.torna)) T.viaggi = T.viaggi.filter((v) => this.tick < v.torna);
    if (this.tick % 10 !== 0) return;
    if (T.scavo.size) this.abbassaCave();
    if (!T.piazzali.size) return;
    const md = this.momentoDelGiorno();
    if (md && (md.momento !== "giorno" || md.ora < D.oraPartenza)) return;
    const S = this.size, m = this.cellCm / 100, dep = this.depositiMerci(), villa = this.cellaVillaggio();
    const centro = (b: { tipo: string; x: number; y: number; rot: Rotazione }): [number, number] => { const im = impronta(E.dati.edifici[b.tipo], b.x, b.y, b.rot); return [Math.round(im.x0 + (im.w - 1) / 2), Math.round(im.y0 + (im.h - 1) / 2)]; };
    const capi = (sp: "asino" | "bue") => (this.greggi?.greggi.reduce((n, g) => n + (g.specie === sp ? g.adulti : 0), 0) ?? 0) - (this.animali?.alLavoro(sp) ?? 0);
    const inGiro = (z: Viaggio["mezzo"]) => T.viaggi.filter((v) => v.mezzo === z).length + this.mezziAiCantieri(z) + (z === "carro" ? this.mezziAiCantieri("bue") : 0);
    let orti: Set<number> | null = null; // i recinti degli orti non si attraversano
    const recintata = (i: number) => (orti ??= new Set(E.lista.flatMap((b) => (b.lotto ? celleImpronta({ x0: b.lotto[0], y0: b.lotto[1], w: b.lotto[2], h: b.lotto[3] }, S) : [])))).has(i);
    for (const id of [...T.piazzali.keys()].sort((a, b) => a - b)) {
      if (T.viaggi.some((v) => v.posto === id)) continue;
      const p = e.posti.find((q) => q.id === id), b = p && E.lista.find((q) => q.id === p.edificio); if (!b) continue;
      const da = centro(b), kg = T.pesoDi(T.piazzali.get(id)!);
      let a = villa ?? da, d2 = Infinity;
      const oggi = this.passaggi(true); let via = this.sponde.cammino(da, a, oggi); if (via) d2 = dep.length ? Infinity : 0;
      for (const q of dep) { const c = centro(q), r = this.sponde.cammino(da, c, oggi); if (r && r.celle < d2) { d2 = r.celle; a = c; via = r; } }
      if (!via && this.sponde.di(da) && this.sponde.di(a)) continue; // di là dal fiume e oggi non si passa: la merce aspetta nel piazzale
      const mezzo = kg > D.portataKg.asino && (F.merci.carro ?? 0) - inGiro("carro") >= 0.5 && capi("bue") - inGiro("carro") >= 1 ? "carro" : kg > D.portataKg.persona && capi("asino") - inGiro("asino") >= 1 ? "asino" : "persona";
      // a tratti: fino alla riva, sul ponte o sulla chiatta, e di nuovo a terra
      const tappe = [da, ...(via?.passi ?? []), a], v = { via: [] as [number, number][], celle: 0 };
      for (let k = 0; k + 1 < tappe.length; k += 2) {
        const t = this.stradaLibera(tappe[k], tappe[k + 1], recintata); v.via.push(...t.via); v.celle += t.celle;
        if (k + 2 < tappe.length) v.celle += Math.hypot(tappe[k + 2][0] - tappe[k + 1][0], tappe[k + 2][1] - tappe[k + 1][1]) + (oggi.find((q) => [q.a, q.b].includes(tappe[k + 1]))?.extra ?? 0);
      }
      const dura = Math.round(Math.min(D.maxTick, Math.max(D.minTick, ((v.celle * m) / D.velocitaMs[mezzo]) * this.era.tickPerSecondo)));
      T.viaggi.push({ posto: id, mezzo, merci: T.carica(id, D.portataKg[mezzo]), parte: this.tick, arriva: this.tick + dura, torna: this.tick + 2 * dura, via: v.via });
    }
  }
  // ---------- materiali per i cantieri dei ponti ----------
  private mezziAiCantieri(z: MezzoCantiere): number { return this.ponti?.lista.reduce((t, p) => t + (p.viaggi?.filter((v) => v.mezzo === z).length ?? 0), 0) ?? 0; }
  /** Dove ammucchiare: dietro la riva di partenza e di fianco alla rampa, sull'asciutto anche col fiume alto se si può, lontano da case e opere. */
  private piazzalePonte(a: [number, number], b: [number, number], largM: number, rampaM: number): [number, number] {
    const S = this.size, m = this.cellCm / 100, L = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, alto = Math.max(...this.era.acqua.livelloTevereCm), casa = this.sponde.di(a);
    let best: [number, number] = [a[0], a[1]], voto = Infinity;
    for (let d = 6; d <= 34; d += 2) for (const s of [-1, 1]) for (let l = largM / 2 + 5; l <= largM / 2 + 17; l += 2) {
      const x = Math.round(a[0] + (-ux * d - uy * s * l) / m), y = Math.round(a[1] + (-uy * d + ux * s * l) / m); let v = d * 0.5 + l * 0.4 + Math.abs(d - Math.min(rampaM, 12)) * 0.2, min = Infinity, max = -Infinity;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const X = x + i, Y = y + j, k = Y * S + X; if (X < 0 || Y < 0 || X >= S || Y >= S) { v += 1000; continue; }
        const h = this.height[k]; min = Math.min(min, h); max = Math.max(max, h);
        if (this.water[k] > 30 || this.sponde.di([X, Y]) !== casa) v += 60; else if (h < alto) v += 0.6;
        if (this.opera[k] !== 0 || (this.edifici?.cella[k] ?? 0) !== 0) v += 60; if (this.veg[k] === 3) v += 1;
      }
      v += (max - min) * 0.02; if (v < voto) { voto = v; best = [x, y]; }
    }
    return best;
  }
  /** Da dove viene un materiale: i tronchi dal taglio del bosco dove si lavora, se no dalla legnaia; le travi dalla bottega del carpentiere; la pietra dal deposito. Se non c'è niente, dal villaggio. */
  private origineMateriale(m: "legnoDuro" | "travi" | "pietra", a: [number, number], sassi = false): { da: [number, number]; nome: string; r: { celle: number; passi: [number, number][] } } | null {
    const e = this.economia!, E = this.edifici, oggi = this.passaggi(true);
    const vivi = (tipo: string) => (E?.lista ?? []).filter((b) => b.tipo === tipo && !b.cantiere && b.stato > 0 && !E!.inDemolizione(b.id)).map((b) => { const im = impronta(E!.dati.edifici[b.tipo], b.x, b.y, b.rot); return [Math.round(im.x0 + (im.w - 1) / 2), Math.round(im.y0 + (im.h - 1) / 2)] as [number, number]; });
    const tagli = () => e.posti.filter((p) => p.tipo === "bosco" && !p.finito && !p.debbio && e.assegnati.some((q) => q.posto === p.id && q.n > 0)).map((p) => this.cellaPosto(p)).filter((c): c is [number, number] => !!c);
    const v = this.cellaVillaggio(), gruppi: [string, () => [number, number][]][] = m === "legnoDuro" ? [["dal taglio del bosco", tagli], ["dalla legnaia", () => vivi("legnaia")]] : m === "travi" ? [["dalla bottega del carpentiere", () => vivi("bottega_carpentiere")]] : sassi ? [["dalla cava di tufo", () => vivi("cava_tufo")], ["dalla roccia affiorante", () => this.rocciaVicina(a)]] : [["dal deposito", () => vivi("deposito")]];
    gruppi.push(["dal villaggio", () => (v ? [v] : [])]);
    for (const [nome, celle] of gruppi) {
      let best: { da: [number, number]; nome: string; r: { celle: number; passi: [number, number][] } } | null = null;
      for (const c of celle()) { const r = this.sponde.cammino(c, a, oggi); if (r && (!best || r.celle < best.r.celle)) best = { da: c, nome, r }; }
      if (best) return best;
    }
    return null;
  }
  /** il tufo in superficie più vicino, sulla stessa riva, entro 1 km: lì si raccolgono le pietre se in magazzino non ce ne sono */
  private rocciaVicina(a: [number, number]): [number, number][] {
    const S = this.size, casa = this.sponde.di(a);
    for (let r = 4; r <= 500; r += 4) {
      let best: [number, number] | null = null, d2 = Infinity;
      for (let i = -r; i <= r; i += 4) for (const [x, y] of [[a[0] + i, a[1] - r], [a[0] + i, a[1] + r], [a[0] - r, a[1] + i], [a[0] + r, a[1] + i]] as [number, number][]) {
        if (x < 0 || y < 0 || x >= S || y >= S) continue; const k = y * S + x, d = (x - a[0]) ** 2 + (y - a[1]) ** 2;
        if (d < d2 && this.soil[k] === 0 && this.water[k] === 0 && (this.edifici?.cella[k] ?? 0) === 0 && this.sponde.di([x, y]) === casa) { best = [x, y]; d2 = d; }
      }
      if (best) return [best];
    }
    return [];
  }
  /** I materiali vanno al piazzale di ogni ponte in cantiere. Solo conti: escono dalla scorta alla partenza, si possono adoperare quando arrivano; il disegno legge i viaggi. */
  private avanzaRifornimenti(): void {
    const P = this.ponti, e = this.economia, C = P?.dati.cantiere; if (!P || !e || !C || !P.posto.size) return;
    const D = C.trasporto, F = e.filiera;
    for (const p of P.lista) if (p.pila) {
      for (const v of p.viaggi!) if (this.tick >= v.arriva && v.kg > 0) { p.pila[v.m] += v.kg; if (v.raccolta) p.pila.raccolta = (p.pila.raccolta ?? 0) + v.kg; v.kg = 0; }
      if (p.viaggi!.some((v) => this.tick >= v.torna)) p.viaggi = p.viaggi!.filter((v) => this.tick < v.torna);
    }
    if (this.tick % 10 !== 0) return;
    const md = this.momentoDelGiorno(); if (md && md.momento !== "giorno") return;
    const capi = (sp: "asino" | "bue") => (this.greggi?.greggi.reduce((n, g) => n + (g.specie === sp ? g.adulti : 0), 0) ?? 0) - (this.animali?.alLavoro(sp) ?? 0);
    const usati = (z: MezzoCantiere) => this.mezziAiCantieri(z) + (z === "bue" ? 0 : F?.trasporti.viaggi.filter((v) => v.mezzo === z).length ?? 0);
    for (const p of P.lista) {
      if (!p.pila || p.viaggi!.length >= D.viaggiInsieme) continue;
      const q = e.posti.find((x) => x.id === P.posto.get(p.id)); if (!q?.cantiere) continue;
      const serve = P.fabbisogno(p, e), libera = Math.floor(e.granaio.legna - (F?.dati.riservaLegnaKgFamiglia ?? 0) * e.famiglie.length);
      serve.legnoDuro = Math.min(serve.legnoDuro, D.scortaPiazzaleKg - p.pila.legnoDuro - p.viaggi!.reduce((t, v) => t + (v.m === "legnoDuro" ? v.kg : 0), 0));
      const sassi = serve.pietra < 1 && (serve.raccolta ?? 0) >= 1; if (sassi) serve.pietra = serve.raccolta!;
      const m = (["pietra", "travi", "legnoDuro"] as const).find((k) => (k === "legnoDuro" ? Math.min(serve[k], libera) >= Math.max(1, Math.min(serve[k], D.caricoMinKg)) : serve[k] >= 1 && (k !== "pietra" || !p.viaggi!.some((v) => v.m === k && v.kg > 0)))); if (!m) continue;
      const quanto = m === "legnoDuro" ? Math.min(serve[m], libera) : serve[m], buoi = capi("bue") - usati("bue") - usati("carro");
      const mezzo: MezzoCantiere = quanto > D.portataKg.bue && buoi >= 1 && (F?.merci.carro ?? 0) - usati("carro") >= 0.5 ? "carro" : m !== "pietra" && quanto > D.portataKg.asino && buoi >= 1 ? "bue" : m === "pietra" && capi("asino") - usati("asino") >= 1 ? "asino" : "persona";
      const o = this.origineMateriale(m, p.piazza!, sassi); if (!o) continue;
      const kg = Math.floor(Math.min(quanto, D.portataKg[mezzo])), tappe = [o.da, ...o.r.passi, p.piazza!], via: [number, number][] = []; let celle = 0;
      for (let k = 0; k + 1 < tappe.length; k += 2) { const t = this.stradaLibera(tappe[k], tappe[k + 1]); via.push(...t.via); celle += t.celle; }
      if (m === "legnoDuro") e.granaio.legna -= kg; else if (!(sassi && m === "pietra")) e.prendiMateriale(m, kg);
      const dura = Math.round(Math.min(D.maxTick, Math.max(D.minTick, ((celle * this.cellCm) / 100 / D.velocitaMs[mezzo]) * this.era.tickPerSecondo)));
      p.viaggi!.push({ n: p.nViaggio!++, m, ...(sassi && m === "pietra" ? { raccolta: true } : {}), kg, mezzo, da: o.nome, parte: this.tick, arriva: this.tick + dura, torna: this.tick + 2 * dura, via });
    }
  }
  private abbassaCave(): void {
    const E = this.edifici!, F = this.economia!.filiera!, D = F.dati.scavo; if (!D) return;
    for (const [id, s] of F.trasporti.scavo) {
      const b = E.lista.find((q) => q.id === id); if (!b) { F.trasporti.scavo.delete(id); continue; }
      const voluto = D.sogliaKg.filter((k) => s.kg >= k).length; if (voluto <= s.livello) continue;
      s.livello++;
      const im = impronta(E.dati.edifici[b.tipo], b.x, b.y, b.rot), S = this.size;
      // si scava dentro il bordo, solo nella metà dietro (lato opposto al piazzale di carico)
      for (const i of celleImpronta({ x0: im.x0 + 1, y0: im.y0 + 1, w: im.w - 2, h: im.h - 2 }, S)) {
        const dx = (i % S) - (im.x0 + (im.w - 1) / 2), dy = Math.floor(i / S) - (im.y0 + (im.h - 1) / 2), dietro = [dy, dx, -dy, -dx][b.rot & 3];
        if (dietro > 0) this.height[i] -= D.cm;
      }
      this.dirty.push({ x0: im.x0, y0: im.y0, x1: im.x0 + im.w - 1, y1: im.y0 + im.h - 1 }); this.waterSim.wakeRect(im.x0, im.y0, im.x0 + im.w - 1, im.y0 + im.h - 1);
      this.registro.push({ tick: this.tick, testo: `${E.dati.edifici[b.tipo].nome}: il fondo è sceso di ${Math.round(D.cm * s.livello) / 100} m, cavati ${Math.round(s.kg / 1000)} t` });
    }
  }

  /** quello che l'economia legge dal mondo e non salva: si ricalcola prima di ogni assegnazione, così dopo un caricamento è uguale */
  private preparaEconomia(): void {
    if (this.economia!.filiera) this.economia!.filiera.depositi = this.depositiMerci().length;
    this.economia!.chiestoDaiCantieri ??= (m) => (m === "travi" ? (this.ponti?.traviMancanti() ?? 0) + (this.chiatte?.traviMancanti() ?? 0) : 0);
    this.economia!.isolato ??= (p) => this.isolato(p);
    this.economia!.cisternaPiena ??= (p) => { const b = this.edifici?.lista.find((q) => q.id === p.edificio); return !b || (b.acquaL ?? 0) >= (this.edifici!.dati.edifici[b.tipo].funzione.acquaLitri ?? 0); };
    this.economia!.piena ??= () => !!this.chiatte?.piena(this.waterSim.riverLevel);
    this.economia!.cantiereGuidato ??= (id) => { const ed = this.edifici?.edificioDelPosto(id); return ed ? !this.edifici!.inDemolizione(ed.id) : !!this.ponti?.delPosto(id) || !!this.chiatte?.delPosto(id); };
    this.aggiornaAie();
    this.aggiornaCase();
    this.economia!.fienagione = this.greggi ? this.greggi.dati.fienagione : null;
    this.preparaRipari();
  }

  /** giorni che mancano alla fine della giornata simbolica in corso */
  private giorniAlPasso(): number {
    const e = this.economia!, P = e.dati.passiPerAnno;
    return Math.max(0, Math.floor(e.passo / P) * 365 + Math.floor((((e.passo % P) + 1) * 365) / P) - this.giorniPassati());
  }

  /** Fa i passi di economia i cui giorni sono finiti (un passo = una giornata simbolica, 7 giorni del calendario). */
  private avanzaEconomia(): void {
    const e = this.economia;
    if (!e) return;
    const d = this.giorniPassati();
    for (;;) {
      const P = e.dati.passiPerAnno, k = e.passo % P, anno = Math.floor(e.passo / P);
      const fine = anno * 365 + Math.floor(((k + 1) * 365) / P);
      if (d < fine) break;
      this.aggiornaAree();
      if (this.edifici) { const c = this.edifici.capienze(); e.capienzaEdifici = { ciboKg: c.ciboKg, moltiplicatorePerditeCibo: c.moltiplicatorePerditeCibo, legnaKg: c.legnaKg, moltiplicatorePerditeLegna: c.moltiplicatorePerditeLegna }; }
      this.aggiornaPascoli();
      this.preparaEconomia();
      this.aggiornaOrti();
      this.aggiornaBotteghe(); this.aggiornaAcquaioli();
      this.aggiornaAcqua(e.giorniPasso().giorni);
      this.ultimoEsito = e.step();
      if (this.ultimoEsito.mortiSete) this.registro.push({ tick: this.tick, testo: `${this.ultimoEsito.mortiSete === 1 ? "Una persona è morta" : `${this.ultimoEsito.mortiSete} persone sono morte`} di sete: l'acqua manca da troppi giorni` });
      if (this.ultimoEsito.mortiAcqua) this.registro.push({ tick: this.tick, testo: `acqua cattiva: ${this.ultimoEsito.mortiAcqua === 1 ? "una persona è morta" : `${this.ultimoEsito.mortiAcqua} persone sono morte`} per aver bevuto male a lungo` });
      if (e.filiera?.mercantiAttesi) { e.filiera.mercantiAttesi = false; this.partonoMercanti(); }
      if (e.filiera && this.passoMetalli(e.passo - 1) && e.filiera.commercioAttivo && e.filiera.haFabbro(e)) this.partonoMetalli();
      for (const v of this.ultimoEsito.partenze ?? []) this.registro.push({ tick: this.tick, testo: `una famiglia se ne va (${v.persone} persone): ${CAUSA_TESTO[v.causa]}` });
      this.bruciaFuochi(this.ultimoEsito.giorni);
      this.chiatte?.ripara(this.ultimoEsito.giorni, e);
      this.dopoPassoCase(this.ultimoEsito.giorni);
      // case: famiglie che si dividono o arrivano, se ci sono capanne libere
      if (e.caseDati) {
        const libere = this.edifici!.capanneAbitabili().length - e.case.size;
        const nuove = e.caseDopoPasso(libere, this.ultimoEsito.giorni / 365, this.ultimoEsito.copertura);
        if (nuove.length) { this.aggiornaCase(); this.registro.push({ tick: this.tick, testo: `${nuove.length} famiglie nuove nelle capanne libere (coppie che si sposano o immigrati)` }); }
      }
      // ogni famiglia ha il suo mezzo ettaro finché c'è terra comune (DECISO utente 2026-12-22): anche chi arriva o si sposa
      e.terra?.assegna(e, e.posti.filter((p) => p.tipo === "campo"));
      // disboscamenti finiti: il posto si chiude da solo, la terra è libera per un campo
      for (const p of e.posti.filter((q) => q.finito)) {
        // disboscamento per un campo: le sue persone passano al campo
        const c = p.perCampo !== undefined ? e.posti.find((q) => q.id === p.perCampo) : undefined;
        if (c) e.setLavoratori(c.id, c.lavoratoriVoluti + p.lavoratoriVoluti);
        e.chiudiPosto(p.id);
        this.registro.push({ tick: this.tick, testo: c ? `disboscamento finito: tutta la zona è campo di ${c.coltura}, le persone passano ad arare` : `disboscamento finito (posto ${p.id}): terra libera per un campo` });
      }
      // posti chiusi (disboscamenti e cantieri finiti): gli animali tornano al gregge
      if (this.animali) for (const id of [...this.animali.assegnati.keys()]) if (id < 0 ? !e.aie.some((A) => A.id === -id) : !e.posti.some((q) => q.id === id)) this.animali.togliPosto(id);
    }
  }

  // ---------- carovana dei mercanti di Veio (carovana.ts) ----------
  /** "12 kg di ferro, 3 cesti" */
  private vociMerci(o: Record<string, number>): string {
    const M = this.economia!.filiera!.mestieri.merci;
    return Object.entries(o).map(([k, v]) => `${Math.round(v * 10) / 10} ${M[k].unita === "kg" ? "kg di " : ""}${M[k].nome.replace(/ \(.*\)/, "")}`).join(", ");
  }
  private partonoMercanti(): void {
    const f = this.economia!.filiera!;
    if (this.carovana) return; // un viaggio dura molto meno di un mese: qui non si arriva mai con le durate di oggi
    this.carovana = this.nuovaCarovana(f.dati.commercio.viaggio, f.caricoMercanti());
    this.registro.push({ tick: this.tick, testo: `mercanti in viaggio da Veio con ${this.vociMerci(this.carovana.carico)}` });
  }
  private partonoMetalli(): void {
    const f = this.economia!.filiera!, D = f.dati.commercio.metalli!;
    if (this.carovanaMetalli) return;
    this.carovanaMetalli = this.nuovaCarovana(D.viaggio, D.maxPerVisita);
    this.registro.push({ tick: this.tick, testo: `mercanti in viaggio dalla Tolfa con ${this.vociMerci(this.carovanaMetalli.carico)}` });
  }
  carovanaDi(q: QualeCarovana): Carovana | null { return q === "veio" ? this.carovana : this.carovanaMetalli; }
  private avanzaCarovana(q: QualeCarovana): void {
    const c = this.carovanaDi(q), e = this.economia, f = e?.filiera;
    if (!c || !e || !f) return;
    const md = this.momentoDelGiorno()?.momento, ev = c.avanza(md === "notte" || md === "sera"), da = q === "veio" ? "da Veio" : "dalla Tolfa";
    if (ev === "imbarca") this.pagaPedaggio(c);
    else if (ev === "arrivata") {
      c.scambio = f.commercioAttivo ? f.scambia(e, c.carico) : null; // scambi fermati mentre era in strada: torna com'è venuta
      this.registro.push({ tick: this.tick, testo: c.scambio ? `mercanti ${da}: presi ${this.vociMerci(c.scambio.comprato)} in cambio di ${this.vociMerci(c.scambio.venduto)}` : `mercanti ${da}: nessuno scambio` });
    } else if (ev === "tornata") { if (q === "veio") this.carovana = null; else this.carovanaMetalli = null; }
  }
  /** Ripartendo da Roma la carovana paga la chiatta del villaggio con le merci appena avute. La chiatta di Antemnae la pagano fuori dal gioco. */
  private pagaPedaggio(c: Carovana): void {
    const e = this.economia!, C = this.chiatte; if (c.fase !== "ritorno" || c.passaggio.tipo !== "chiatta" || !C || !e.mercato) return;
    const id = C.lista.find((q) => q.id === c.passaggio.id)?.posto, p = e.posti.find((q) => q.id === id), f = e.famiglie.find((q) => q.id === p?.famiglia); if (!p || !f) return;
    const v = e.mercato.pedaggio(e, f, c.carico, C.dati.pedaggio); if (v > 0) p.pedaggio = (p.pedaggio ?? 0) + v;
  }
  /** primo giorno (dall'inizio) del passo di economia k */
  private inizioPasso(k: number): number { const P = this.economia!.dati.passiPerAnno; return Math.floor(k / P) * 365 + Math.floor(((k % P) * 365) / P); }
  /** nel passo k cade il giorno del mese in cui parte la carovana dei metalli? Si ricava dal calendario: niente da salvare */
  private passoMetalli(k: number): boolean {
    const D = this.economia?.filiera?.dati.commercio.metalli; if (!D) return false;
    const a = this.inizioPasso(k), n = this.inizioPasso(k + 1) - a;
    for (let i = 0; i < n; i++) { const g = (a + i + this.era.giornoInizio) % 365, m = meseDi(g); if (g - MESE_INIZIO[m] + 1 === D.giornoDelMese) return D.mesi.includes(m); }
    return false;
  }
  /** tick in cui partirà la prossima carovana dei metalli; null = scambi fermi o nessun fabbro a Roma */
  prossimaMetalli(): number | null {
    const e = this.economia, f = e?.filiera;
    if (!e || !f?.commercioAttivo || !f.haFabbro(e)) return null;
    for (let k = e.passo; k <= e.passo + e.dati.passiPerAnno; k++) if (this.passoMetalli(k)) return this.inizioPasso(k + 1) * this.era.tickPerGiorno;
    return null;
  }
  /** tick in cui partirà la prossima carovana, se niente cambia; null = scambi fermi o niente commercio nell'era */
  prossimaCarovana(): number | null {
    const e = this.economia, f = e?.filiera;
    if (!e || !f?.commercioAttivo) return null;
    const P = e.dati.passiPerAnno, inizio = (k: number) => this.inizioPasso(k);
    let visto = f.meseMercato;
    for (let k = e.passo; k <= e.passo + P; k++) {
      const mese = meseDi((inizio(k) + this.era.giornoInizio) % 365);
      if (mese !== visto && f.dati.commercio.mesi.includes(mese)) return inizio(k + 1) * this.era.tickPerGiorno;
      visto = mese;
    }
    return null;
  }

  /** celle di ogni zona dei posti (si ricalcolano dal poligono, non vanno nel salvataggio) */
  private celleZone = new Map<number, Int32Array>();
  celleDelPosto(p: Posto): Int32Array {
    const k = this.cantieri.get(p.id);
    if (k) { const a = Math.min(k.fatte % k.celle.length, k.celle.length - 1); return k.celle.subarray(a, Math.min(k.celle.length, a + 300)); }
    let c = this.celleZone.get(p.id);
    if (!c) { c = poligonoInCelle(p.zona ?? [], this.size); this.celleZone.set(p.id, c); }
    return c;
  }
  /** celle da 10 m dei campi (cache per posto; si rifanno quando cambiano gli ettari, cioè il terreno sotto il campo) */
  private celleCampi = new Map<number, { ha: number; c: CelleCampo }>();
  celleCampo(p: Posto): CelleCampo {
    const v = this.celleCampi.get(p.id);
    if (v && v.ha === p.ettari) return v.c;
    const H = this.height, B = this.base.height;
    const c = preparaCelleCampo(this.celleDelPosto(p), this.size, this.cellCm,
      (i) => cellaAdatta("campo", this.opera[i], this.veg[i], this.water[i]) && B[i] - H[i] <= SCAVO_MAX_CAMPO_CM);
    this.celleCampi.set(p.id, { ha: p.ettari, c });
    return c;
  }
  /** campo a celle: stato di ogni cella da 10 m e covoni per cella (piano "Campi visibili", passo 1) */
  statoCampo(p: Posto): (CelleCampo & ReturnType<typeof statiCelle>) | null {
    if (p.tipo !== "campo" || !p.zona || !p.coltura || !this.economia) return null;
    const c = this.celleCampo(p), C = this.economia.dati.lavoro.colture[p.coltura];
    return { ...c, ...statiCelle(c, { pulitoHa: p.pulitoHa, aratoHa: p.aratoHa, arato2Ha: p.arato2Ha, erpicatoHa: p.erpicatoHa, seminatoHa: p.seminatoHa, sarchiatoHa: p.sarchiatoHa, raccoltoHa: p.raccoltoHa,
      // stessa resa della mietitura (cala sulla parte non sarchiata): così i covoni coprono la terra giusta
      covoniKg: p.covoniKg, resaKgHa: C.resaKgHa * (this.economia.terra?.fattoreResa(p) ?? 1) * (1 - this.economia.dati.lavoro.malusSenzaSarchiatura * (1 - (p.seminatoHa > 0 ? Math.min(1, p.sarchiatoHa / p.seminatoHa) : 0))),
      stoppie: !!p.stoppie }) };
  }
  /** Celle fini della striscia in corso per la fase del campo (piano "Campi visibili", passo 3): le prossime celle da 10 m
   *  dopo il punto a cui è arrivato quel lavoro, nell'ordine delle strisce. null = nessuna (si usa tutta la zona). */
  celleFronte(p: Posto, fase: string, quante = 8): Int32Array | null {
    if (p.tipo !== "campo" || !p.zona || !this.economia) return null;
    const c = this.celleCampo(p);
    if (!c.ordine.length) return null;
    let scelte: number[] = [];
    if (fase === "trebbiatura") {
      const s = this.statoCampo(p)!;
      scelte = [...c.ordine].filter((j) => s.stati[j] === 8).slice(0, quante);
    } else {
      const fatto = fase === "semina" ? p.seminatoHa : fase === "sarchiatura" ? p.sarchiatoHa : fase === "mietitura" ? p.raccoltoHa
        : fase in ETTARI_FASE ? p[ETTARI_FASE[fase as FasePreparazione]] : null;
      if (fatto === null) return null;
      let W = 0, q = 0;
      while (q < c.ordine.length && W + c.peso[c.ordine[q]] / 2 <= fatto) { W += c.peso[c.ordine[q]]; q++; }
      scelte = [...c.ordine.slice(q, q + quante)];
    }
    if (!scelte.length) return null;
    const zona = new Set(this.celleDelPosto(p)), out: number[] = [];
    for (const j of scelte) {
      const gx = (c.x0 + (j % c.w)) * c.k, gy = (c.y0 + Math.floor(j / c.w)) * c.k;
      for (let y = gy; y < gy + c.k && y < this.size; y++) for (let x = gx; x < gx + c.k && x < this.size; x++) if (zona.has(y * this.size + x)) out.push(y * this.size + x);
    }
    return out.length ? Int32Array.from(out) : null;
  }
  ettariCelle(tipo: "campo" | "bosco" | "fieno" | "coltura", celle: Int32Array): number {
    // il prato da fieno, le vigne e gli oliveti stanno sulla stessa terra dei campi: prato libero, asciutto, senza opere
    return ettariCelle(tipo === "fieno" || tipo === "coltura" ? "campo" : tipo, celle, this.cellCm, this.opera, this.veg, this.water, { ora: this.height, base: this.base.height });
  }
  /** Prima di ogni passo: gli ettari seguono il terreno (un fossato o l'acqua dentro un campo lo riducono). */
  private aggiornaAree(): void {
    const e = this.economia!;
    for (const p of e.posti) {
      if (!p.zona || p.tipo === "cantiere" || p.tipo === "pascolo" || p.tipo === "coltura" || p.tipo === "bottega" || p.tipo === "traghetto" || p.tipo === "acqua") continue; // le piante non si spostano
      const ha = this.ettariCelle(p.tipo, this.celleDelPosto(p));
      if (ha === p.ettari) continue;
      if (p.tipo === "campo") e.setEttari(p.id, ha); else p.ettari = ha;
    }
  }
  /**
   * Nuova zona per un posto già tracciato. Il lavoro fatto resta sugli ettari che restano (setEttari); un campo e il suo
   * disboscamento cambiano insieme, e se la zona nuova di un campo tocca alberi nasce il disboscamento che serve.
   */
  private ridisegnaZona(id: number, raw: unknown): void {
    const e = this.economia!, p = e.posti.find((q) => q.id === id);
    if (p?.tipo === "pascolo" && p.zona && this.greggi && p.gregge !== undefined) {
      // pascolo spostato dove vuole il giocatore (richiesta utente 2026-12-22): non tocca campi né altri posti, deve avere erba
      const G = this.greggi, g = G.greggi.find((q) => q.id === p.gregge);
      if (!g) throw new Error("gregge inesistente");
      const z = this.controllaZona(raw, e.posti.filter((q) => q !== p), p.tipo === "pascolo");
      const prima = g.zona;
      G.impostaZona(g.id, z.zona);
      if (G.ettariPascolo(g, { n: this.size, veg: this.veg, acquaMm: this.water }) <= 0) { G.impostaZona(g.id, prima); throw new Error("nella zona nuova non c'è erba (prato o macchia libera)"); }
      this.abbevera();
      this.aggiornaPascoli();
      this.registro.push({ tick: this.tick, testo: `zona ridisegnata (pascolo del gregge ${g.id})` });
      return;
    }
    if (!p || !p.zona || (p.tipo !== "campo" && p.tipo !== "bosco" && p.tipo !== "fieno")) throw new Error("questa zona non si può ridisegnare");
    const campo = p.tipo === "campo" ? p : p.perCampo !== undefined ? e.posti.find((q) => q.id === p.perCampo) : undefined;
    const disb = campo ? e.posti.find((q) => q.perCampo === campo.id) : undefined;
    const z = this.controllaZona(raw, e.posti.filter((q) => q !== campo && q !== disb && q !== p));
    const celle = z.celle, dist = this.distanzaLavoro(celle);
    const imposta = (q: Posto) => { q.zona = z.zona; q.distanzaM = dist.distanzaM; if (dist.extraPonteM) q.extraPonteM = dist.extraPonteM; else delete q.extraPonteM; this.celleZone.set(q.id, celle); this.celleBosco.delete(q.id); this.celleCampi.delete(q.id); };
    if (!campo) {
      const ha = this.ettariCelle(p.tipo as "bosco" | "fieno", celle);
      if (ha <= 0) throw new Error(p.tipo === "bosco" ? "nessun bosco nella zona nuova" : "nessuna terra libera e asciutta nella zona nuova");
      imposta(p); p.ettari = ha; if (p.disbosca) p.finito = false;
    } else {
      const ha = this.ettariCelle("campo", celle), haB = this.ettariCelle("bosco", celle);
      if (ha <= 0 && haB <= 0) throw new Error("nessuna terra libera e asciutta nella zona nuova");
      imposta(campo); e.setEttari(campo.id, ha);
      if (disb && haB > 0) { imposta(disb); disb.ettari = haB; disb.finito = false; }
      else if (disb) { e.setLavoratori(campo.id, campo.lavoratoriVoluti + disb.lavoratoriVoluti); e.chiudiPosto(disb.id); }
      else if (haB > 0) {
        const nb = Math.ceil(campo.lavoratoriVoluti / 2);
        const d = e.creaPosto("bosco", haB, nb, undefined, campo.priorita, { zona: z.zona, ...dist }, DISBOSCO_PER_CAMPO);
        d.perCampo = campo.id; this.celleZone.set(d.id, celle); e.setLavoratori(campo.id, campo.lavoratoriVoluti - nb);
      }
    }
    this.registro.push({ tick: this.tick, testo: `zona ridisegnata (posto ${id})` });
  }

  /** zona valida (vedi controllaPoligono) che non tocca la zona di un altro posto */
  private controllaZona(raw: unknown, posti: Posto[], bestie = false): { zona: Poligono; celle: Int32Array } {
    const r = controllaPoligono(raw, this.size, { minCelle: MIN_CELLE_ZONA, maxLato: MAX_LATO_AREA });
    if (!r.ok) throw new Error(r.motivo);
    // i pascoli no: per ora si possono sovrapporre (si ridisegnano più avanti)
    for (const p of posti) if (p.zona && p.tipo !== "pascolo" && celleSiToccano(r.celle, this.celleDelPosto(p))) throw new Error(`la zona tocca il posto ${p.id}`);
    for (const b of this.edifici?.lista ?? []) if (b.lotto && celleSiToccano(r.celle, celleLotto(b.lotto, this.size))) throw new Error("la zona tocca l'orto di una capanna");
    const fiume = this.oltreFiume(r.celle, bestie); if (fiume) throw new Error(`la zona ${fiume}`);
    return { zona: r.p, celle: r.celle };
  }

  /** Dopo aver ripristinato uno stato salvato. */
  afterLoad(attivi?: number[], giro?: number[]) {
    this.waterSim.setRiverLevelFor(this.calendar().giorno); this.aggiornaGonfio();
    this.aggiornaCase(); // chi abita dove non è salvato: serve subito alle schede
    this.preparaRipari();
    if (attivi) this.waterSim.setActive(attivi, giro ?? []); else this.waterSim.wakeAllWet();
  }

  /** Accoda un comando; viene eseguito all'inizio del suo tick, in ordine di arrivo. */
  enqueue(cmd: Command): void {
    if (cmd.tick <= this.tick) throw new Error(`Comando per un tick già passato (${cmd.tick} <= ${this.tick})`);
    this.pending.push(cmd);
  }

  pendingCommands(): readonly Command[] { return this.pending; }

  /** Campi arati e orti recintati in pendenza diventano terrazzi (terrazze.ts): cambia il terreno vero, una striscia alla volta come avanza l'aratro. */
  private terrazza(): void {
    const S = this.size, H = this.height, B = this.base.height, E = this.edifici, lavori: number[][] = [];
    for (const p of this.economia?.posti ?? []) {
      if (p.tipo !== "campo") continue;
      // quanta parte è arata si legge dai contatori salvati: così una partita ricaricata fa lo stesso terreno di una mai chiusa
      const zona = this.celleDelPosto(p), fino = p.ettari > 0 ? Math.min(zona.length, Math.floor((zona.length * p.aratoHa) / p.ettari)) : 0, celle: number[] = [];
      for (let k = 0; k < fino; k++) { const i = zona[k]; if (H[i] === B[i] && cellaAdatta("campo", 0, this.veg[i], 0)) celle.push(i); } // il resto è già lavorato
      lavori.push(celle);
    }
    for (const b of E?.lista ?? []) if (b.lotto && !b.cantiere) lavori.push([...celleLotto(b.lotto, S)]);
    for (const celle of lavori) {
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      for (const i of celle) {
        if (H[i] !== B[i] || this.opera[i] !== 0 || this.water[i] > 0 || (E?.cella[i] ?? 0) !== 0) continue; // già lavorata, costruita o bagnata
        const q = quotaTerrazzo(B, i, S); if (q === H[i]) continue;
        H[i] = q; const x = i % S, y = Math.floor(i / S);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 >= 0) { this.dirty.push({ x0, y0, x1, y1 }); this.waterSim.wakeRect(x0, y0, x1, y1); }
    }
  }

  /** giorno contato dal 1 gennaio dell'anno di inizio */
  private giornoAssoluto(): number { return Math.floor(this.tick / this.era.tickPerGiorno) + this.era.giornoInizio; }
  /** mm di pioggia di oggi (0 = asciutto) */
  pioggiaOggi(): number { const P = this.era.acqua.pioggia; return P ? pioggiaDelGiorno(P, this.seed, this.giornoAssoluto(), this.era.giorniPerAnno) : 0; }
  /** cielo di oggi, solo da vedere: quanto è coperto (0..1), se c'è il temporale, i fulmini del giorno, la luna */
  cieloOggi(): { nuvole: number; temporale: boolean; fulmini: Fulmine[]; luna: number } {
    const P = this.era.acqua.pioggia, g = this.giornoAssoluto(), a = this.era.giorniPerAnno, T = this.era.tickPerGiorno, luna = faseLuna(g + (this.tick % T) / T);
    return P ? { nuvole: nuvoleDelGiorno(P, this.seed, g, a) / 100, temporale: pioggiaDelGiorno(P, this.seed, g, a) >= TEMPORALE_MM, fulmini: fulminiDelGiorno(P, this.seed, g, a, T), luna } : { nuvole: 0, temporale: false, fulmini: [], luna };
  }
  private aggiornaGonfio(): void { const P = this.era.acqua.pioggia; if (P) this.waterSim.impostaGonfio(gonfioRuscelli(P, this.seed, this.giornoAssoluto(), this.era.giorniPerAnno)); }
  private avanzaCielo(): void {
    if (!this.era.acqua.pioggia) return;
    this.aggiornaGonfio();
    // attorno agli edifici la terra è stata tagliata per spianare, ma ha lo scolo: lì non si raccoglie niente
    const mm = this.pioggiaOggi(), S = this.size, E = this.edifici;
    let no: Uint8Array | null = null;
    if (mm) {
      no = new Uint8Array(S * S); const O = this.opera;
      for (let i = 0; i < no.length; i++) if (O[i] !== 0 && O[i] !== OPERA.canaletto) no[i] = 1;
      if (E) for (const b of E.lista) {
        const im = impronta(E.dati.edifici[b.tipo], b.x, b.y, b.rot), R = SCARPA_CELLE + 1 + 12 * (b.campate ?? 0), x0 = Math.max(0, im.x0 - R), x1 = Math.min(S, im.x0 + im.w + R);
        for (let y = Math.max(0, im.y0 - R); y < Math.min(S, im.y0 + im.h + R); y++) no.fill(1, y * S + x0, y * S + x1);
      }
    }
    this.waterSim.cieloESuolo(mm, this.soil, this.base, no);
  }

  /** Un passo fisso di simulazione. */
  step(): void {
    this.tick++;
    if (this.pending.length) {
      const now: Command[] = [];
      const later: Command[] = [];
      for (const c of this.pending) (c.tick === this.tick ? now : later).push(c);
      this.pending = later;
      for (const c of now) this.apply(c);
    }
    this.avanzaCarovana("veio"); this.avanzaCarovana("metalli");
    this.avanzaTrasporti(); this.avanzaRifornimenti();
    if (this.tick % this.era.tickPerGiorno === 0) { this.avanzaCielo(); this.avanzaVasche(); this.waterSim.onNewDay(this.calendar().giorno); this.avanzaEconomia(); this.avanzaCantieri(); this.terrazza(); this.avanzaFauna(); this.avanzaGreggi(); this.avanzaColture(); this.edifici?.giorno(this.mondoEdifici(), (Math.floor(this.tick / this.era.tickPerGiorno) + this.era.giornoInizio) % 365);
      const G = (Math.floor(this.tick / this.era.tickPerGiorno) + this.era.giornoInizio) % 365, prima = this.ponti?.versione;
      if (this.ponti?.posto.size) this.ponti.giorno(this.mondoPonti(), G);
      const chiatta = !!this.chiatte?.lista.length && this.chiatte.giorno(this.mondoPonti(), G);
      if (chiatta || this.ponti?.versione !== prima) this.nuovoPassaggio(); }
    // un lavoro è finito o è cominciato in questo tick: chi è libero va subito dove serve
    if (this.economia?.daRiassegnare) { this.preparaEconomia(); this.economia.riassegna(this.giorniAlPasso()); }
    this.avanzaBosco();
    this.avanzaFuoco();
    this.waterSim.tickStep(this.tick % this.era.acqua.tickPerPasso);
    // Il generatore avanza a ogni tick, così il determinismo è verificato anche su di lui.
    this.rng.nextU32();
  }

  private apply(c: Command): void {
    if (c.kind === "amplia") { this.edifici?.amplia(this.mondoEdifici(), c.id | 0); return; }
    if (c.kind === "demolisci") { this.edifici?.demolisci(this.mondoEdifici(), c.id | 0); return; }
    if (c.kind === "fuoco") { this.edifici?.accendi(c.id | 0, !!c.acceso); return; }
    if (c.kind === "quartiere") { this.applyQuartiere(c.op); return; }
    if (c.kind === "ponte") { this.ponti?.posa(this.mondoPonti(), [c.a[0] | 0, c.a[1] | 0], [c.b[0] | 0, c.b[1] | 0], { campate: c.campate, larghezzaCm: c.larghezzaCm, tipo: c.tipo }); return; }
    if (c.kind === "pianoPonte") { this.ponti?.piano(this, c.id | 0, !!c.togli, this.ponteInUso(c.id | 0)); return; }
    if (c.kind === "chiatta") { this.chiatte?.posa(this.mondoPonti(), [c.a[0] | 0, c.a[1] | 0], [c.b[0] | 0, c.b[1] | 0], c.barca === undefined ? undefined : String(c.barca)); return; }
    if (c.kind === "edificio") { const q = this.aggancia(String(c.tipo), c.x | 0, c.y | 0, ((c.rot | 0) & 3) as Rotazione); this.edifici?.posa(this.mondoEdifici(), String(c.tipo), q.x, q.y, q.rot, undefined, c.sostegno); return; }
    if ((c.kind === "scava" || c.kind === "alza" || c.kind === "fossato" || c.kind === "opera") && this.cantieriAttivi && this.economia?.dati.lavoro.cantieri) { this.creaCantiere(c); return; }
    this.applyNow(c);
  }

  // ---------- fiume e ponti ----------
  private get sponde(): Sponde { return (this._sponde ??= new Sponde(this.waterSim.river, this.size)); }
  /** cella del villaggio, da cui parte chi lavora; null = mondo senza persone */
  private cellaVillaggio(): [number, number] | null {
    const T = this.economia?.dati.lavoro.trasporto; if (!T) return null;
    const m = this.cellCm / 100, half = (this.size * m) / 2;
    return [Math.floor((T.villaggioM[0] + half) / m), Math.floor((half - T.villaggioM[1]) / m)];
  }
  /** cammino dal villaggio a un punto passando dai ponti aperti: null = oltre il fiume, non ci si arriva */
  camminoDalVillaggio(c: [number, number], bestie = false) {
    const v = this.cellaVillaggio();
    return v ? this.sponde.cammino(v, c, this.passaggi(false, bestie)) : null;
  }
  /** ponti e barche finiti; soloOggi = senza i ponti col piano tolto e le barche ferme (piena, niente traghettatori); bestie = solo dove passano gli animali */
  passaggi(soloOggi = false, bestie = false): Attraversamento[] {
    const C = this.chiatte, P = this.ponti, l = this.waterSim.riverLevel;
    return [...((soloOggi ? P?.aperti() : P?.finiti()) ?? []).filter((p) => !bestie || P!.esito(p).ammesse.includes("bestiame")), ...(C?.aperte().filter((c) => !soloOggi || !C.ferma(c, this.economia, l)).filter((c) => !bestie || C.barca(c.tipo).corsa.asini > 0).map((c) => ({ a: c.a, b: c.b, extra: C.barca(c.tipo).attesaM / (this.cellCm / 100) })) ?? [])];
  }
  /** il posto è oltre un fiume che oggi non si passa? */
  private isolato(p: Posto): boolean {
    if (!this.chiatte?.lista.length && !this.ponti?.lista.some((q) => q.smontato)) return false; // solo ponti interi: quello che è aperto resta aperto
    const v = this.cellaVillaggio(), c = this.cellaPosto(p); if (!v || !c) return false;
    const t = this.sponde.di(c); if (!t || t === this.sponde.di(v)) return false;
    return !this.sponde.cammino(v, c, this.passaggi(true));
  }
  /** una cella di terra del posto: il suo edificio o il mezzo della zona */
  private cellaPosto(p: Posto): [number, number] | null {
    const b = p.tipo === "cantiere" ? this.edifici?.edificioDelPosto(p.id) : p.edificio !== undefined ? this.edifici?.lista.find((q) => q.id === p.edificio) : undefined;
    if (b) return [b.x, b.y];
    const ps = this.cantieri.get(p.id)?.celle ?? (p.zona ? this.celleDelPosto(p) : null); if (!ps?.length) return null;
    const k = ps[ps.length >> 1]; return [k % this.size, Math.floor(k / this.size)];
  }
  /** si è aperto un ponte o una chiatta: i posti oltre il fiume prendono la strada più corta */
  private nuovoPassaggio(): void {
    for (const p of this.economia?.posti ?? []) if (p.extraPonteM && p.zona) {
      const d = this.distanzaLavoro(this.celleDelPosto(p)); p.distanzaM = d.distanzaM;
      if (d.extraPonteM) p.extraPonteM = d.extraPonteM; else delete p.extraPonteM;
    }
    this.ripariGreggi();
  }
  /** una carovana in viaggio conta su questo ponte (andata, sosta o ritorno) */
  private ponteInUso(id: number): boolean { return [this.carovana, this.carovanaMetalli].some((c) => c?.passaggio.tipo === "ponte" && c.passaggio.id === id); }
  /** dove passano il Tevere le carovane che partono adesso: un ponte che regge gli asini, se no la chiatta del villaggio, se no quella di Veio */
  passaggioCarovane(): Passaggio {
    const v = this.cellaVillaggio(), veio: Passaggio = { tipo: "veio", id: 0 }; if (!v || !this.chiatte) return veio;
    const casa = this.sponde.di(v), la = this.sponde.diFronte(casa);
    const unisce = (p: { a: [number, number]; b: [number, number] }) => { const a = this.sponde.di(p.a), b = this.sponde.di(p.b); return (a === casa && b === la) || (a === la && b === casa); };
    const ponte = this.ponti?.aperti().find((p) => unisce(p) && this.ponti!.esito(p).ammesse.includes("bestiame")); if (ponte) return { tipo: "ponte", id: ponte.id };
    const c = this.chiatte.aperte().find((q) => unisce(q) && this.chiatte!.barca(q.tipo).corsa.asini > 0 && !this.chiatte!.ferma(q, this.economia, this.waterSim.riverLevel));
    return c ? { tipo: "chiatta", id: c.id, barca: c.tipo } : veio;
  }
  private nuovaCarovana(viaggio: ViaggioDati, merci: Record<string, number>): Carovana {
    const p = this.passaggioCarovane(), qua = this.viaCarovane(p)?.qua;
    if (qua) { // metri dal villaggio alla riva, sulla strada intera
      let m = 0; for (let i = 1; i < qua.length; i++) m += Math.hypot(qua[i][0] - qua[i - 1][0], qua[i][1] - qua[i - 1][1]) * (this.cellCm / 100);
      p.quota = Math.round(Math.min(0.9, Math.max(0.002, m / viaggio.stradaVillaggioM)) * 1e4) / 1e4;
    }
    const k = (p.tipo === "chiatta" ? this.chiatte!.barca(p.barca!).carovane : this.era.chiatte?.carovane[p.tipo])?.carico ?? 1, M = this.economia!.filiera!.mestieri.merci;
    return new Carovana(viaggio, Object.fromEntries(Object.entries(merci).map(([m, q]) => [m, M[m]?.unita === "pezzi" ? Math.floor(q * k) : q * k])), this.era.chiatte, p);
  }
  /** strada delle carovane dentro la mappa (celle), quando non passano da Veio: dal villaggio alla riva, e dall'altra riva al bordo ovest.
   *  Serve al disegno, e la prima parte dice quanto è lontano il fiume. */
  viaCarovane(p: Passaggio): { qua: [number, number][]; la: [number, number][] } | null {
    const q = p.tipo === "ponte" ? this.ponti?.lista.find((x) => x.id === p.id) : p.tipo === "chiatta" ? this.chiatte?.lista.find((x) => x.id === p.id) : undefined, v = this.cellaVillaggio();
    if (!q || !v) return null;
    const S = this.size, casa = this.sponde.di(v), [a, b] = this.sponde.di(q.a) === casa ? [q.a, q.b] : [q.b, q.a], t = this.sponde.di(b);
    let y = S - 1; while (y > 0 && this.sponde.diCella(y * S) !== t) y--; // dove la riva di là tocca il bordo ovest, più a nord che si può
    const esce: [number, number] = [0, Math.max(0, y - 25)];
    return { qua: this.stradaLibera(v, a).via, la: this.stradaLibera(b, esce).via };
  }
  private stradaLibera(da: [number, number], a: [number, number], recintata: (i: number) => boolean = () => false) {
    const E = this.edifici;
    return strada(this.size, da, a, (i) => (E?.cella[i] ?? 0) === 0 && this.opera[i] === 0 && this.water[i] < 300 && !recintata(i), this.height, (i) => (this.veg[i] === 3 ? 3 : this.veg[i] === 2 || this.veg[i] === 4 ? 2 : 1));
  }
  /** motivo per cui non si lavora su queste celle (oltre il Tevere senza ponte); null = si può */
  oltreFiume(celle: ArrayLike<number>, bestie = false): string | null {
    const v = this.cellaVillaggio();
    if (!this.ponti || !v) return null;
    const S = this.size, casa = this.sponde.di(v), viste = new Set<number>();
    if (!casa) return null;
    for (let k = 0; k < celle.length; k++) {
      const t = this.sponde.diCella(celle[k]);
      if (t === casa || t === 0 || viste.has(t)) continue;
      viste.add(t);
      if (!this.camminoDalVillaggio([celle[k] % S, Math.floor(celle[k] / S)], bestie)) return bestie && this.passaggi().length ? "è oltre il Tevere, e in piroga o sulla passerella le bestie non passano: serve almeno una zattera o un ponte largo" : "è oltre il Tevere: serve prima un ponte o una chiatta";
    }
    return null;
  }
  /** distanza di lavoro (m, col fattore del percorso) passando dal ponte se serve, e quanto è più lunga della linea d'aria */
  private distanzaLavoro(celle: ArrayLike<number>): { distanzaM: number; extraPonteM?: number } {
    const T = this.economia?.dati.lavoro.trasporto, dritta = distanzaCelle(celle, this.size, this.cellCm, T);
    if (!T || !(this.ponti?.lista.length || this.chiatte?.lista.length) || !celle.length) return { distanzaM: dritta };
    const S = this.size, k = celle[celle.length >> 1], r = this.camminoDalVillaggio([k % S, Math.floor(k / S)]);
    if (!r?.ultimo) return { distanzaM: dritta };
    const extra = Math.max(0, Math.round((r.celle * this.cellCm / 100) * T.fattorePercorso) - distanzaCelle([k], S, this.cellCm, T));
    return { distanzaM: dritta + extra, ...(extra ? { extraPonteM: extra } : {}) };
  }
  /** metri dalla capanna abitata più vicina (senza capanne: dal villaggio) */
  private casaVicinaM(c: [number, number]): number {
    const v = this.cellaVillaggio(); let d = Infinity;
    for (const q of this.economia?.case.values() ?? []) d = Math.min(d, Math.hypot(q.x - c[0], q.y - c[1]));
    if (d === Infinity && v) d = Math.hypot(v[0] - c[0], v[1] - c[1]);
    return (d * this.cellCm) / 100;
  }
  /** dove possono passare le greggi oggi: ponti che reggono il bestiame, e barche che portano bestie (a turni) */
  passiGreggi(): PassoGreggi[] {
    const P = this.ponti, C = this.chiatte, l = this.waterSim.riverLevel, misura = { lunga: 0, larga: 0 };
    return [...(P?.aperti() ?? []).filter((p) => P!.esito(p).ammesse.includes("bestiame")).map((p) => ({ chiave: `p${p.id}`, ponte: true, a: p.a, b: p.b, capi: Infinity, grandi: Infinity, misura, tick: 0 })),
      ...(C?.aperte() ?? []).filter((c) => !C!.ferma(c, this.economia, l) && C!.barca(c.tipo).corsa.asini > 0).map((c) => { const b = C!.barca(c.tipo); return { chiave: `v${c.id}`, ponte: false, a: c.a, b: c.b, capi: b.corsa.capi, grandi: b.corsa.asini, misura: b.misura, tick: C!.dati.tickCorsaGreggi }; })];
  }
  /** la terra (riva) di una cella; 0 = nel fiume */
  rivaDi(c: [number, number]): number { return this.sponde.di(c); }

  /** Vista del mondo per i ponti. */
  mondoPonti(): MondoPerPonti {
    const w = this;
    return { get tick() { return w.tick; }, economia: w.economia, registro: w.registro, sito: () => contestoSito(w),
      raggiunta: (c) => !!w.camminoDalVillaggio(c), distanzaM: (c) => w.distanzaLavoro([c[1] * w.size + c[0]]).distanzaM, casaM: (c) => w.casaVicinaM(c), piazzale: (a, b, l, r) => w.piazzalePonte(a, b, l, r), altri: () => [...(w.ponti?.lista ?? []), ...(w.chiatte?.lista ?? [])] };
  }

  /** Vista del mondo per gli edifici (posa, taglio, spianamento). */
  mondoEdifici(): MondoPerEdifici {
    const w = this;
    return {
      size: w.size, cellCm: w.cellCm, get tick() { return w.tick; }, height: w.height, water: w.water, soil: w.soil, veg: w.veg, opera: w.opera, base: w.base,
      economia: w.economia, dirty: w.dirty, registro: w.registro, waterSim: w.waterSim,
      celleOccupate: () => {
        const out: Int32Array[] = [];
        for (const p of w.economia?.posti ?? []) if (p.tipo !== "cantiere" && p.tipo !== "pascolo" && p.zona) out.push(w.celleDelPosto(p));
        for (const k of w.cantieri.values()) out.push(Int32Array.from(k.celle).sort());
        for (const b of w.edifici?.lista ?? []) if (b.lotto) out.push(celleLotto(b.lotto, w.size)); // orti di casa
        return out;
      },
      tagliaAlberi: (celle) => {
        const b = w.bosco;
        if (!b) return null;
        const k = Math.round((b.dati.cellaM * 100) / w.cellCm), S = w.size, viste = new Set<number>();
        for (const i of celle) { const cx = Math.floor((i % S) / k), cy = Math.floor(Math.floor(i / S) / k); if (cx < b.nx && cy < b.ny) viste.add(cy * b.nx + cx); }
        let kg = 0;
        for (const c of [...viste].sort((a, z) => a - z)) { if (b.libera(c)) continue; const r = b.disbosca([c]); kg += r.duro + r.tenero + r.ardere; this.liberaCelleFini(c); }
        return kg;
      },
      vincoloBottega: (tipo, im) => {
        if (w.edifici?.dati.edifici[tipo]?.funzione.discesaTevere) { const c = celleImpronta(im, w.size); let sx = 0, sy = 0; for (const i of c) { sx += i % w.size; sy += Math.floor(i / w.size); } return w.rivaVicina(sx / c.length, sy / c.length) ? null : `va sulla riva del Tevere, a non più di ${w.era.acquaBere?.discesa.acquaM ?? 12} m dall'acqua`; }
        const m = w.mestiereDiEdificio(tipo);
        if (!m || !w.edifici) return null;
        const suoli: Record<string, number> = {}, cs = celleImpronta(im, w.size);
        for (const i of cs) suoli[SOIL[w.soil[i]]] = (suoli[SOIL[w.soil[i]]] ?? 0) + 1 / cs.length;
        const v = vincoliPosto(w.era.mestieri!, m, { ...contestoPosto(w.edifici.dati, im, w, w.edifici.lista, w.cellCm / 100), suoli });
        return v.ok ? null : v.motivo!;
      },
      distanzaM: (celle) => w.distanzaLavoro(celle).distanzaM,
      oltreFiume: (celle) => w.oltreFiume(celle),
    };
  }

  /** Un'opera di terra diventa un cantiere: si calcola il risultato finale, poi il terreno torna com'era e cambia cella per cella col lavoro. */
  private creaCantiere(c: Extract<Command, { kind: "scava" | "alza" | "fossato" | "opera" }>): void {
    const e = this.economia!, D = e.dati.lavoro.cantieri!, S = this.size;
    const tipo = c.kind === "opera" ? c.tipo : c.kind;
    // pennellate di scavo o riporto una dopo l'altra (trascinando il dito): un solo cantiere, che si somma
    let unisci: CantiereTerra | null = null;
    if (c.kind === "scava" || c.kind === "alza")
      for (const k of this.cantieri.values())
        if (k.tipo === tipo && k.fatte === 0 && k.parziale === 0 && this.tick - k.creato <= TICK_UNISCI_PENNELLATE && k.celle.length < 40000) unisci = k;
    const H = this.height.slice(), W = this.water.slice(), V = this.veg.slice(), O = this.opera.slice();
    // il cantiere da unire si mette giù per finta, così la nuova pennellata si somma alla vecchia
    if (unisci) for (let j = 0; j < unisci.celle.length; j++) { const i = unisci.celle[j]; this.height[i] = unisci.quota[j]; this.veg[i] = unisci.veg[j]; this.opera[i] = unisci.opera[j]; }
    const nCan = this.waterSim.canali.length, nPar = this.paratoie.length, nDirty = this.dirty.length, nReg = this.registro.length;
    this.applyNow(c);
    const rects = this.dirty.splice(nDirty), canali = this.waterSim.canali.splice(nCan), paratoie = this.paratoie.splice(nPar);
    const testo = this.registro.slice(nReg).map((r) => r.testo).join("; ");
    this.registro.length = nReg;
    const viste = new Set<number>(unisci ? unisci.celle : []), celle: number[] = unisci ? [...unisci.celle] : [];
    const fin = new Map<number, [number, number, number]>();
    for (const r of rects)
      for (let y = r.y0; y <= r.y1; y++)
        for (let x = r.x0, i = y * S + x; x <= r.x1; x++, i++) if (!viste.has(i)) { viste.add(i); celle.push(i); }
    const tengo: number[] = [];
    for (const i of celle) {
      if (this.height[i] !== H[i] || this.veg[i] !== V[i] || this.opera[i] !== O[i]) { tengo.push(i); fin.set(i, [this.height[i], this.veg[i], this.opera[i]]); }
      // il terreno resta com'era finché qualcuno non ci lavora
      this.height[i] = H[i]; this.water[i] = W[i]; this.veg[i] = V[i]; this.opera[i] = O[i];
    }
    if (!tengo.length) { if (!unisci) this.registro.push({ tick: this.tick, testo: `${NOME_CANTIERE[tipo] ?? tipo}: niente da fare qui` }); return; }
    // si comincia dal primo punto tracciato (o dal centro del primo scavo)
    const o = unisci ? [unisci.celle[0] % S, Math.floor(unisci.celle[0] / S)] : c.kind === "fossato" || c.kind === "opera" ? c.punti[0] : [c.x, c.y];
    const d2 = (i: number) => (i % S - o[0]) ** 2 + (Math.floor(i / S) - o[1]) ** 2;
    tengo.sort((a, b) => d2(a) - d2(b) || a - b);
    const n = tengo.length, cellM2 = (this.cellCm / 100) ** 2;
    const k: CantiereTerra = { posto: unisci?.posto ?? 0, tipo, creato: this.tick, celle: Int32Array.from(tengo), prima: new Int32Array(n), quota: new Int32Array(n), veg: new Uint8Array(n), opera: new Uint8Array(n),
      costo: new Float64Array(n), strati: 1, fatte: 0, parziale: 0, canali, paratoie, testo: unisci ? unisci.testo : testo,
      traccia: c.kind === "fossato" || c.kind === "opera" ? c.punti.map(([x, y]) => [x | 0, y | 0] as [number, number])
        : riquadroCelle(tengo, S) };
    let tot = 0;
    for (let j = 0; j < n; j++) {
      const i = tengo[j];
      k.prima[j] = this.height[i];
      const [fh, fv, fo] = fin.get(i)!;
      k.quota[j] = fh; k.veg[j] = fv; k.opera[j] = fo;
      k.costo[j] = costoCella(D, tipo, k.prima[j], k.quota[j], k.opera[j] !== this.opera[i], cellM2);
      tot += k.costo[j];
    }
    k.strati = stratiCantiere(tipo, k.prima, k.quota);
    const p = unisci ? e.posti.find((q) => q.id === unisci!.posto)! : e.creaPosto("cantiere", 0, D.lavoratoriIniziali, undefined, 1);
    k.posto = p.id;
    p.cantiere!.restaGiornate = tot;
    p.distanzaM = this.distanzaLavoro(k.celle).distanzaM;
    this.cantieri.set(p.id, k);
    if (!unisci) this.registro.push({ tick: this.tick, testo: `cantiere ${p.id}: ${testo} — ${Math.ceil(tot)} giornate di lavoro` });
  }

  /**
   * Animali su un'opera di terra (richiesta utente 2026-12-15: ogni trasporto si fa con gli animali se assegnati).
   * Una parte della giornata del riporto (terra presa vicino) o del muro (pietre) è trasporto; con buoi a strascico e asini col basto
   * le persone scavano e caricano soltanto, le guide non scavano. Restituisce le giornate "equivalenti" del costo dell'opera:
   * mai meno di quelle lavorate (se gli animali non convengono, si lavora come prima). [Ipotesi] nei dati lavoro.cantieri.
   */
  private conAnimaliTerra(pid: number, k: CantiereTerra, g: number): number {
    const e = this.economia, An = this.animali, T = e?.dati.lavoro.trasporto, CD = e?.dati.lavoro.cantieri;
    if (!e || !An || !T || !CD || g <= 1e-9 || !An.assegnati.has(pid)) return g;
    const q = Math.min(0.9, quotaTrasportoTerra(e.dati, k.tipo));
    if (q <= 0) return g;
    const muro = k.tipo === "muro", kgM3 = muro ? CD.kgM3Pietra ?? 2000 : CD.kgM3Terra ?? 1600;
    const r = (muro ? CD.m3MuroGiornata : CD.m3RiportoGiornata) * kgM3, r2 = r / (1 - q); // kg per giornata: a mano, e solo scavo+carico
    const t = An.trasportoGiorno(pid, CD.distanzaTerraM ?? 60, Math.max(1, Math.floor(g)), T);
    const cap = t.kg * (An.dati.fatica.giorniLavoroMese / 30);
    if (cap <= 0) return g;
    const kg = (g * r2) / (1 + (t.persone * r2) / cap);
    return Math.max(g, kg / r);
  }

  /** Ogni giorno i cantieri spendono le giornate lavorate: le celle cambiano in ordine. */
  private avanzaCantieri(): void {
    const e = this.economia;
    if (!e || !this.cantieri.size) return;
    const S = this.size;
    for (const p of [...e.posti]) {
      const k = this.cantieri.get(p.id), c = p.cantiere;
      if (!k || !c) continue;
      let spesa = Math.min(c.credito, c.perGiorno);
      c.credito -= spesa;
      spesa = this.conAnimaliTerra(p.id, k, spesa);
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      const n = k.celle.length, tot = n * k.strati;
      while (spesa > 1e-9 && k.fatte < tot) {
        const j = k.fatte % n, st = Math.floor(k.fatte / n), manca = k.costo[j] / k.strati - k.parziale;
        if (spesa + 1e-9 < manca) { k.parziale += spesa; spesa = 0; break; }
        spesa -= manca; k.parziale = 0; k.fatte++;
        // strato per strato: tutta l'opera sale (o scende) insieme, ciò che regge prima di ciò che ci poggia
        const i = k.celle[j], prima = this.height[i], q = quotaStrato(k, j, st);
        const h = k.quota[j] < k.prima[j] ? Math.min(prima, q) : Math.max(prima, q);
        this.height[i] = h;
        if (this.water[i] > 0) this.water[i] = Math.max(0, Math.min(65535, this.water[i] - (h - prima) * 10));
        if (st === 0) { this.veg[i] = k.veg[j]; this.opera[i] = k.opera[j]; if (k.tipo === "rivesti") this.soil[i] = SOIL.indexOf("argilla"); }
        const x = i % S, y = Math.floor(i / S);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      c.credito += spesa; // quello che avanza (cantiere finito) non si perde nel conto
      c.restaGiornate = restaGiornate(k);
      if (x1 >= 0) { this.dirty.push({ x0, y0, x1, y1 }); this.waterSim.wakeRect(x0, y0, x1, y1); }
      if (k.fatte >= tot) {
        for (const ch of k.canali) this.waterSim.canali.push({ ...ch, id: this.waterSim.canali.length + 1 });
        for (const g of k.paratoie) this.paratoie.push({ ...g, id: this.paratoie.length + 1 });
        this.cantieri.delete(p.id);
        e.chiudiPosto(p.id); e.pulisciDiretti();
        this.registro.push({ tick: this.tick, testo: `cantiere ${p.id} finito: ${k.testo}` });
      }
    }
  }

  private applyNow(c: Command): void {
    if (c.kind === "fossato") { this.applyDitch(c); return; }
    if (c.kind === "opera") { this.applyWork(c); return; }
    if (c.kind === "paratoia") { this.toggleGate(c.x | 0, c.y | 0); return; }
    if (c.kind === "lavoro") { this.applyLavoro(c.op); return; }
    if (c.kind === "rivesti") { this.rivesti(c.x | 0, c.y | 0); return; }
    if (c.kind === "edificio" || c.kind === "amplia" || c.kind === "demolisci" || c.kind === "fuoco" || c.kind === "quartiere" || c.kind === "ponte" || c.kind === "pianoPonte" || c.kind === "chiatta") return;
    const r = Math.max(1, Math.min(40, c.raggio | 0));
    const amount = Math.max(1, Math.min(500, c.cm | 0)) * (c.kind === "scava" ? -1 : 1);
    const r2 = r * r;
    const x0 = Math.max(0, c.x - r), x1 = Math.min(this.size - 1, c.x + r);
    const y0 = Math.max(0, c.y - r), y1 = Math.min(this.size - 1, c.y + r);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d2 = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
        if (d2 > r2) continue;
        // profilo morbido: (r² - d²)² / r⁴, tutto intero
        const k = r2 - d2;
        const dh = Math.trunc((amount * k * k) / (r2 * r2));
        if (dh === 0) continue;
        const i = y * this.size + x;
        this.height[i] += dh;
        // acqua statica: la superficie resta dov'era
        if (this.water[i] > 0) this.water[i] = Math.max(0, Math.min(65535, this.water[i] - dh * 10));
        if (c.kind === "scava" && this.veg[i] !== 0) this.veg[i] = 0;
      }
    }
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    this.registro.push({ tick: this.tick, testo: `${c.kind} a (${c.x}, ${c.y}) r=${r} ${Math.abs(amount)} cm` });
  }

  private applyDitch(c: Extract<Command, { kind: "fossato" }>): void {
    const S = this.size;
    const pts = c.punti.slice(0, MAX_PUNTI_FOSSATO).map(([x, y]) => [Math.max(0, Math.min(S - 1, x | 0)), Math.max(0, Math.min(S - 1, y | 0))] as [number, number]);
    if (pts.length < 2) return;
    const halfW = Math.max(1, Math.min(10, Math.round(c.larghezzaCm / this.cellCm / 2))); // in celle
    const depth = Math.max(20, Math.min(400, c.profonditaCm | 0));
    // lunghezza progressiva (in celle, intera approssimata)
    const acc = [0];
    for (let k = 1; k < pts.length; k++) acc.push(acc[k - 1] + Math.round(Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])));
    const len = Math.max(1, acc[acc.length - 1]);
    const h0 = this.height[pts[0][1] * S + pts[0][0]];
    const hEnd = this.height[pts[pts.length - 1][1] * S + pts[pts.length - 1][0]];
    const scelto = Number.isInteger(c.fondoInizioCm) && Number.isInteger(c.fondoFineCm);
    // fondo scelto: almeno 20 cm e al massimo 15 m sotto il terreno di ciascuna estremità
    const clampBed = (b: number, h: number) => Math.max(h - MAX_SCAVO_CM, Math.min(h - 20, b));
    const bedStart = scelto ? clampBed(c.fondoInizioCm!, h0) : h0 - depth;
    // senza scelta il fondo scende almeno di 1 cm ogni 10 m (5 celle) verso l'ultimo punto
    const bedEnd = scelto ? clampBed(c.fondoFineCm!, hEnd) : Math.min(hEnd - depth, bedStart - Math.ceil(len / 5));
    let x0 = S, y0 = S, x1 = 0, y1 = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const ex = Math.min(ax, bx) - halfW, fx = Math.max(ax, bx) + halfW, ey = Math.min(ay, by) - halfW, fy = Math.max(ay, by) + halfW;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, ey); y <= Math.min(S - 1, fy); y++)
        for (let x = Math.max(0, ex); x <= Math.min(S - 1, fx); x++) {
          // proiezione sul segmento in millesimi, tutto intero
          let t = Math.floor((((x - ax) * dx + (y - ay) * dy) * 1000) / l2);
          if (t < 0) t = 0; else if (t > 1000) t = 1000;
          const px = ax * 1000 + dx * t, py = ay * 1000 + dy * t;
          const ddx = x * 1000 - px, ddy = y * 1000 - py;
          const rr = halfW * 1000 + 500;
          if (ddx * ddx + ddy * ddy > rr * rr) continue;
          const along = acc[k - 1] * 1000 + Math.floor((acc[k] - acc[k - 1]) * t);
          const bed = bedStart + Math.floor(((bedEnd - bedStart) * along) / (len * 1000));
          const i = y * S + x;
          if (this.height[i] > bed) {
            const dh = this.height[i] - bed;
            this.height[i] = bed;
            if (this.water[i] > 0) this.water[i] = Math.min(65535, this.water[i] + dh * 10);
            this.veg[i] = 0;
            if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
          }
        }
    }
    if (x1 < x0) return;
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    // ogni fossato diventa una catena di tratti della rete costruita, con un nodo ogni ~20 m:
    // l'acqua entra nel fossato lungo tutto il percorso e lo percorre in un passo, in discesa
    const PASSO = 10; // celle tra due nodi
    const nodes: { p: [number, number]; bed: number }[] = [];
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const segLen = acc[k] - acc[k - 1];
      const n = Math.max(1, Math.round(segLen / PASSO));
      for (let j = k === 1 ? 0 : 1; j <= n; j++) {
        const x = ax + Math.round(((bx - ax) * j) / n), y = ay + Math.round(((by - ay) * j) / n);
        const along = acc[k - 1] + Math.floor((segLen * j) / n);
        nodes.push({ p: [x, y], bed: bedStart + Math.floor(((bedEnd - bedStart) * along) / len) });
      }
    }
    const pend = Math.floor(((bedStart - bedEnd) * 10) / (len * (this.cellCm / 100)));
    for (let k = 1; k < nodes.length; k++) {
      this.waterSim.canali.push({
        id: this.waterSim.canali.length + 1,
        a: nodes[k - 1].p, b: nodes[k].p, raggio: halfW + 2,
        fondoA: nodes[k - 1].bed, fondoB: nodes[k].bed, larghezza: 2 * halfW + 1,
        pendenzaPerMille: pend,
      });
    }
    this.registro.push({ tick: this.tick, testo: `fossato di ${pts.length} punti, largo ${c.larghezzaCm} cm, ${scelto ? `fondo da ${bedStart} a ${bedEnd} cm` : `profondo ${depth} cm`}` });
  }

  private applyWork(c: Extract<Command, { kind: "opera" }>): void {
    const S = this.size, H = this.height;
    const pts = c.punti.slice(0, MAX_PUNTI_FOSSATO).map(([x, y]) => [Math.max(0, Math.min(S - 1, x | 0)), Math.max(0, Math.min(S - 1, y | 0))] as [number, number]);
    if (pts.length < 2) return;
    const tipo: TipoOpera = (["argine", "palizzata", "muro", "paratoia", "diga", "chiavica"] as const).includes(c.tipo) ? c.tipo : "argine";
    if (tipo === "chiavica") { this.applyCulvert(pts, c.boccaCm ?? 100); return; }
    const alt = Math.max(50, Math.min(tipo === "argine" ? 400 : 300, c.altezzaCm | 0));
    const line = lineCells(pts, S);
    // cima di ogni cella della linea: terreno + altezza, livellata a tratti lisci (media mobile di 5 celle)
    const ground = line.map((i) => H[i]);
    let top = ground.map((_, k) => {
      let sum = 0, n = 0;
      for (let j = Math.max(0, k - 2); j <= Math.min(ground.length - 1, k + 2); j++) { sum += ground[j]; n++; }
      return Math.floor(sum / n) + alt;
    });
    let cimaDiga = 0;
    if (tipo === "diga") {
      // cima orizzontale: tutta la linea alla stessa quota, al massimo MAX_DIGA_CM sopra il punto più basso
      const lo = Math.min(...ground);
      cimaDiga = Number.isInteger(c.cimaCm) ? Math.max(lo + 50, Math.min(lo + MAX_DIGA_CM, c.cimaCm!)) : Math.min(ground[0], ground[ground.length - 1]);
      top = ground.map(() => cimaDiga);
    }
    let x0 = S, y0 = S, x1 = 0, y1 = 0;
    const touch = (i: number) => { const x = i % S, y = (i / S) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
    const raise = (i: number, h: number, kind: number) => {
      if (H[i] < h) { H[i] = h; this.water[i] = 0; } // l'acqua che stava lì viene spostata dal riempimento (si perde)
      this.opera[i] = kind; this.veg[i] = 0; touch(i);
    };
    if (tipo === "argine" || tipo === "diga") {
      // terrapieno: cima larga una cella (diga: tre), scarpate 1:2 (scende 1 m ogni 2 m)
      const crest = tipo === "diga" ? 1 : 0;
      const r = Math.ceil(Math.max(...top.map((t, k) => t - ground[k]), 50) / 100) + crest;
      const kind = tipo === "diga" ? OPERA.diga : OPERA.argine;
      const best = new Map<number, number>();
      line.forEach((i, k) => {
        const cx = i % S, cy = (i / S) | 0;
        for (let y = Math.max(0, cy - r); y <= Math.min(S - 1, cy + r); y++)
          for (let x = Math.max(0, cx - r); x <= Math.min(S - 1, cx + r); x++) {
            const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
            const h = top[k] - Math.max(0, d - crest) * 100;
            const j = y * S + x;
            if ((best.get(j) ?? -Infinity) < h) best.set(j, h);
          }
      });
      for (const [j, h] of [...best.entries()].sort((a, b) => a[0] - b[0])) if (H[j] < h) raise(j, h, kind);
    } else if (tipo === "paratoia") {
      const cima = Math.max(...top);
      const g: Paratoia = { id: this.paratoie.length + 1, celle: line, orig: line.map((i) => H[i]), cima, aperta: false };
      this.paratoie.push(g);
      for (const i of line) raise(i, cima, OPERA.paratoiaChiusa);
    } else {
      line.forEach((i, k) => raise(i, top[k], tipo === "muro" ? OPERA.muro : OPERA.palizzata));
    }
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    this.registro.push({ tick: this.tick, testo: tipo === "diga" ? `diga di ${pts.length} punti, cima a ${cimaDiga} cm` : `${tipo} di ${pts.length} punti, alto ${alt} cm` });
  }

  /**
   * Chiavica: bocca con botola che attraversa un'opera da un lato all'altro. È un tratto della rete
   * costruita con il fondo alla soglia (la quota più bassa delle due estremità); nasce chiusa.
   */
  private applyCulvert(pts: [number, number][], boccaCm: number): void {
    const S = this.size, H = this.height, O = this.opera;
    // la botola va ESATTAMENTE nel punto toccato per primo; il trascinamento dice solo verso dove passa l'acqua.
    // Tolleranza: se il punto toccato è appena fuori da un'opera costruita (muro o palizzata larghi una cella),
    // si aggancia alla prima opera entro 2 celle lungo il trascinamento.
    const p0 = pts[0], pl = pts[pts.length - 1];
    let ux = pl[0] - p0[0], uy = pl[1] - p0[1];
    const n = Math.hypot(ux, uy) || 1; ux /= n; uy /= n;
    const costruita = (i: number) => O[i] === OPERA.argine || O[i] === OPERA.muro || O[i] === OPERA.diga || O[i] === OPERA.palizzata;
    const at = (k: number): number => {
      const x = Math.round(p0[0] + ux * k), y = Math.round(p0[1] + uy * k);
      return x < 0 || y < 0 || x >= S || y >= S ? -1 : y * S + x;
    };
    let cella = at(0);
    if (!costruita(cella)) for (let k = 1; k <= 2; k++) { const j = at(k); if (j >= 0 && costruita(j)) { cella = j; break; } }
    const kc = Math.round(Math.hypot((cella % S) - p0[0], ((cella / S) | 0) - p0[1]));
    // la bocca attraversa tutto lo sbarramento: da ogni lato prosegue finché è dentro un'opera costruita
    // o il terreno scende ancora (fianco di terra alzata); si ferma al piede, al massimo 20 celle
    const lato = (dir: 1 | -1): number => {
      let last = cella;
      for (let k = 1; k <= 20; k++) {
        const j = at(kc + dir * k);
        if (j < 0) break;
        last = j;
        if (costruita(j)) continue;
        // piede raggiunto: il terreno non scende più ed è vicino al più basso dei prossimi 8 m di quel lato
        let lo = H[j];
        for (let q = 1; q <= 4; q++) { const t = at(kc + dir * (k + q)); if (t >= 0) lo = Math.min(lo, H[t]); }
        const nx = at(kc + dir * (k + 1));
        if (nx < 0 || (H[nx] > H[j] - 20 && H[j] < lo + 50)) break;
      }
      return last;
    };
    const ia = lato(-1), ib = lato(1);
    const a: [number, number] = [ia % S, (ia / S) | 0], b: [number, number] = [ib % S, (ib / S) | 0];
    const larghezza = Math.max(1, Math.min(3, Math.round(boccaCm / this.cellCm)));
    const codice = codiceBotola(O[cella]);
    // la bocca è netta e stretta: dal piede fino alla faccia della botola si scava un canaletto largo una cella
    // (anche dentro il fianco dell'argine); la cima sopra la bocca resta intera. Dall'altro lato lo stesso fino
    // all'uscita, alla stessa altezza del fianco. Oltre i piedi il canaletto prosegue 3 celle. Fondo 40 cm sotto la soglia.
    const soglia = Math.min(H[ia], H[ib]);
    const fondo = soglia - 40;
    const kA = -Math.round(Math.hypot(a[0] - p0[0], a[1] - p0[1])), kB = Math.round(Math.hypot(b[0] - p0[0], b[1] - p0[1]));
    // uscita (solo nella terra): oltre il punto più alto, la prima cella che scende alla quota della botola
    let uscita: number | undefined;
    let kU = kc;
    if (codice === OPERA.chiavicaChiusa) {
      let kMax = kc;
      for (let k = kc + 1; k < kB; k++) { const j = at(k); if (j >= 0 && H[j] > H[at(kMax)]) kMax = k; }
      kU = kB - 1;
      for (let k = kMax + 1; k < kB; k++) { const j = at(k); if (j >= 0 && H[j] <= H[cella]) { kU = k; break; } }
      if (kU > kc) uscita = at(kU); else kU = kc;
    }
    const scavabile = (j: number) => O[j] === 0 || O[j] === OPERA.argine || O[j] === OPERA.diga || O[j] === OPERA.canaletto;
    const scavate: number[] = [];
    const scava = (k: number) => {
      const j = at(k);
      if (j < 0 || j === cella || j === uscita || !scavabile(j)) return;
      if (H[j] > fondo) H[j] = fondo;
      O[j] = OPERA.canaletto; this.veg[j] = 0; scavate.push(j);
    };
    for (let k = kc - 1; k >= kA - 3; k--) scava(k);
    for (let k = kU + 1; k <= kB + 3; k++) scava(k);
    this.waterSim.canali.push({
      id: this.waterSim.canali.length + 1, a, b, raggio: 1, fondoA: fondo, fondoB: fondo,
      larghezza, pendenzaPerMille: 1, chiavica: { aperta: false, cella, codice, ...(uscita !== undefined ? { uscita } : {}) },
    });
    O[cella] = codice;
    if (uscita !== undefined) O[uscita] = OPERA.uscitaChiusa;
    for (const j of [cella, ...scavate, ...(uscita !== undefined ? [uscita] : [])]) {
      const x = j % S, y = (j / S) | 0;
      this.dirty.push({ x0: x, y0: y, x1: x, y1: y });
    }
    this.waterSim.wakeRect(Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.max(a[0], b[0]) + 2, Math.max(a[1], b[1]) + 2);
    this.registro.push({ tick: this.tick, testo: `chiavica da (${a[0]}, ${a[1]}) a (${b[0]}, ${b[1]}), soglia ${soglia} cm, bocca ${larghezza} celle` });
  }

  private toggleGate(x: number, y: number): void {
    const S = this.size;
    let best: Paratoia | null = null, bd = 17; // entro 4 celle
    for (const g of this.paratoie)
      for (const i of g.celle) {
        const d = (i % S - x) ** 2 + (((i / S) | 0) - y) ** 2;
        if (d < bd) { bd = d; best = g; }
      }
    // una chiavica più vicina vince sulla paratoia
    let culvert: import("./water").Canale | null = null;
    for (const c of this.waterSim.canali) {
      if (!c.chiavica) continue;
      const i = c.chiavica.cella, d = (i % S - x) ** 2 + (((i / S) | 0) - y) ** 2;
      if (d < bd) { bd = d; culvert = c; }
    }
    if (culvert) {
      const ch = culvert.chiavica!;
      ch.aperta = !ch.aperta;
      const base = ch.codice ?? OPERA.chiavicaChiusa;
      this.opera[ch.cella] = ch.aperta ? base + 1 : base;
      for (const j of [ch.cella, ...(ch.uscita !== undefined ? [ch.uscita] : [])]) {
        if (j === ch.uscita) this.opera[j] = ch.aperta ? OPERA.uscitaAperta : OPERA.uscitaChiusa;
        const cx = j % S, cy = (j / S) | 0;
        this.dirty.push({ x0: cx, y0: cy, x1: cx, y1: cy });
      }
      this.waterSim.wakeRect(culvert.a[0], culvert.a[1], culvert.a[0], culvert.a[1]);
      this.waterSim.wakeRect(culvert.b[0], culvert.b[1], culvert.b[0], culvert.b[1]);
      this.registro.push({ tick: this.tick, testo: `chiavica ${culvert.id} ${ch.aperta ? "aperta" : "chiusa"}` });
      return;
    }
    if (!best) return;
    best.aperta = !best.aperta;
    let x0 = S, y0 = S, x1 = 0, y1 = 0;
    best.celle.forEach((i, k) => {
      const h = best!.aperta ? best!.orig[k] : best!.cima;
      if (!best!.aperta && this.height[i] < h) this.water[i] = 0;
      this.height[i] = h;
      this.opera[i] = best!.aperta ? OPERA.paratoiaAperta : OPERA.paratoiaChiusa;
      const cx = i % S, cy = (i / S) | 0;
      if (cx < x0) x0 = cx; if (cy < y0) y0 = cy; if (cx > x1) x1 = cx; if (cy > y1) y1 = cy;
    });
    this.dirty.push({ x0, y0, x1, y1 });
    this.waterSim.wakeRect(x0, y0, x1, y1);
    this.registro.push({ tick: this.tick, testo: `paratoia ${best.id} ${best.aperta ? "aperta" : "chiusa"}` });
  }

  takeDirty(): DirtyRect[] { const d = this.dirty; this.dirty = []; return d; }

  /** Comandi sui posti di lavoro. Un comando sbagliato non ferma il mondo: finisce nel registro. */
  private applyLavoro(o: ComandoLavoro): void {
    const e = this.economia;
    if (!e) return;
    try {
      switch (o.op) {
        case "crea": {
          if (o.tipo !== "campo" && o.tipo !== "bosco" && o.tipo !== "fieno" && o.tipo !== "coltura") throw new Error("tipo di posto sconosciuto");
          if (o.tipo === "coltura") {
            const C = this.colture, tipo = o.pianta;
            if (!C || o.zona === undefined) throw new Error("niente vigne e oliveti in quest'era");
            if (!tipo || !TIPI_COLTURA.includes(tipo)) throw new Error("pianta sconosciuta");
            const anno = this.calendar().anno;
            if (!C.disponibile(tipo, anno)) throw new Error(`l'olivo non è ancora arrivato nel Lazio (dal ${-C.dati[tipo].daAnno!} a.C.)`);
          }
          if (o.tipo === "fieno" && (!this.greggi || o.zona === undefined)) throw new Error("niente fienagione in quest'era");
          let ettari = Math.max(0, Math.min(1000, Number(o.ettari) || 0)), luogo: { zona: Poligono; distanzaM: number; extraPonteM?: number } | undefined, celle: Int32Array | null = null;
          if (o.zona !== undefined) {
            const z = this.controllaZona(o.zona, e.posti);
            celle = z.celle;
            ettari = this.ettariCelle(o.tipo, celle);
            // campo su alberi o macchia (DECISO utente 2026-12-17): la gente disbosca la zona e intanto il campo ara il prato
            // man mano che viene liberato (utente 2026-12-22: non aspettare la fine del disboscamento). Due posti, stessa zona.
            if (o.tipo === "campo" && o.coltura && ALIMENTI.includes(o.coltura) && this.ettariCelle("bosco", celle) > 0) {
              const luogoC = { zona: z.zona, ...this.distanzaLavoro(celle) };
              const n = Math.max(0, Math.min(5000, o.lavoratori | 0)), nb = Math.ceil(n / 2);
              const c = e.creaPosto("campo", ettari, n - nb, o.coltura, Number(o.priorita) || 0, luogoC);
              const d = e.creaPosto("bosco", this.ettariCelle("bosco", celle), nb, undefined, Number(o.priorita) || 0, luogoC, DISBOSCO_PER_CAMPO);
              d.perCampo = c.id;
              this.celleZone.set(c.id, celle); this.celleZone.set(d.id, celle);
              this.registro.push({ tick: this.tick, testo: `campo di ${o.coltura} nel bosco: ${nb} persone disboscano ${Math.round(d.ettari * 100) / 100} ha, le altre arano il prato man mano che si libera (${Math.round(ettari * 100) / 100} ha già liberi)` });
              break;
            }
            if (ettari <= 0) throw new Error(o.tipo === "bosco" ? "nessun bosco nella zona" : "nessuna terra libera e asciutta nella zona (acqua, opere o edifici)");
            luogo = { zona: z.zona, ...this.distanzaLavoro(celle) };
          }
          const p = e.creaPosto(o.tipo, ettari, Math.max(0, Math.min(5000, o.lavoratori | 0)),
            o.tipo === "campo" ? o.coltura : undefined, Number(o.priorita) || 0, luogo, o.tipo === "bosco" && !!o.disbosca && !!luogo ? (o.debbio ? "debbio" : "porta") : false);
          if (celle) this.celleZone.set(p.id, celle);
          if (o.tipo === "coltura") {
            const c = this.colture!.pianta(o.pianta!, luogo!.zona, this.size, { ha: ettari, conLavoro: true });
            p.pianta = o.pianta; p.colturaId = c.id;
          }
          const dove = luogo ? `, a ${luogo.distanzaM} m dal villaggio` : "";
          this.registro.push({ tick: this.tick, testo: p.tipo === "coltura" ? `${p.pianta === "vite" ? "vigna" : "oliveto"} da piantare, ${Math.round(p.ettari * 100) / 100} ha, ${p.lavoratoriVoluti} persone${dove}` : p.tipo === "fieno" ? `prato da fieno, ${Math.round(p.ettari * 100) / 100} ha, ${p.lavoratoriVoluti} persone${dove}` : p.tipo === "campo" ? `campo di ${p.coltura}, ${Math.round(p.ettari * 100) / 100} ha, ${p.lavoratoriVoluti} persone${dove}` : `${p.disbosca ? (p.debbio ? "debbio" : "disboscamento") : "taglio del bosco"}, ${Math.round(p.ettari * 100) / 100} ha, ${p.lavoratoriVoluti} persone${dove}` });
          break;
        }
        case "lavoratori": e.setLavoratori(o.id | 0, Math.max(0, Math.min(e.posti.find((q) => q.id === (o.id | 0))?.postiMax ?? 5000, o.n | 0))); break;
        case "mestiere": {
          const M = e.filiera?.mestieri.mestieri[o.mestiere];
          if (!M || M.luogo.tipo !== "zona") throw new Error("questo mestiere non si fa all'aperto");
          if (e.posti.some((q) => q.tipo === "bottega" && q.mestiere === o.mestiere)) throw new Error(`${M.nome}: ci sono già, cambia quante persone`);
          e.creaPosto("bottega", 0, Math.max(0, Math.min(500, o.lavoratori | 0))).mestiere = o.mestiere;
          this.registro.push({ tick: this.tick, testo: `${M.nome}: ${o.lavoratori | 0} persone` });
          break;
        }
        case "vietaAcqua": {
          const A = e.acqua, k = String(o.chiave), punti = this.puntiAcqua(), p = punti.find((q) => q.chiave === k), v = this.centroVillaggio(); if (!A || (!p && !A.vietati.has(k))) throw new Error("questo punto d'acqua non c'è");
          if (o.vieta && !A.vietati.has(k)) {
            const n = o.comunque ? 0 : A.senzaDi(k, e.famiglie, (id) => e.case.get(id) ?? v, punti);
            if (n) throw new Error(`senza ${p!.nome} ${n === 1 ? "una famiglia resta" : `${n} famiglie restano`} senza abbastanza acqua. Dai prima un altro punto, o vieta comunque`);
            A.vietati.add(k);
          } else if (!o.vieta) A.vietati.delete(k);
          this.aggiornaAcqua(0); this.registro.push({ tick: this.tick, testo: `${p?.nome ?? "punto d'acqua"}: ${o.vieta ? "vietato berci" : "si può bere di nuovo"}` });
          break;
        }
        case "acquaioli": {
          const b = this.cisterne().find((q) => q.id === (o.edificio | 0)), D = this.era.acquaBere; if (!b || !D || !e.acqua) throw new Error("gli acquaioli riempiono solo una cisterna finita");
          let p = this.acquaioliDi(b.id);
          if (!p) { p = e.creaPosto("acqua", 0, Math.max(0, Math.min(D.acquaioli.posti, (o.lavoratori ?? 2) | 0)), undefined, 1); p.edificio = b.id; p.postiMax = D.acquaioli.posti; p.fonte = "tevere"; p.litri = 0; e.daRiassegnare = true; }
          if (o.fonte === "tevere" || o.fonte === "fonte") p.fonte = o.fonte;
          const f = this.fonteAcquaioli(p); this.registro.push({ tick: this.tick, testo: f ? `acquaioli della cisterna ${b.id}: prendono l'acqua da ${f.punto.nome}, ${Math.round(f.m)} m di strada` : `acquaioli della cisterna ${b.id}: nessuna acqua raggiungibile da qui` });
          break;
        }
        case "ricetta": {
          const p = e.posti.find((q) => q.id === (o.id | 0));
          if (p?.tipo !== "bottega" || !e.filiera) throw new Error("non è una bottega");
          if (o.ricetta !== null && !Object.hasOwn(e.filiera.mestieri.mestieri[p.mestiere!].ricette, o.ricetta)) throw new Error("ricetta sconosciuta");
          if (o.ricetta === null) delete p.ricetta; else p.ricetta = o.ricetta;
          break;
        }
        case "contributo": if (!e.terra) throw new Error("niente contributo in quest'era"); if (!CONTRIBUTI.includes(o.livello)) throw new Error("contributo sconosciuto"); e.terra.contributo = o.livello; break;
        case "granaio": if (!e.terra) throw new Error("niente regole del granaio in quest'era"); if (!REGOLE_GRANAIO.includes(o.regola)) throw new Error("regola sconosciuta"); e.terra.granaio = o.regola; break;
        case "assegnaTerra": {
          const p = e.posti.find((q) => q.id === o.id);
          if (!e.terra || p?.tipo !== "campo") throw new Error("la terra si assegna solo da un campo");
          if (e.terra.comuneM2(p) <= 0) throw new Error("questo campo è già tutto delle famiglie");
          const r = e.terra.assegna(e, [p]);
          if (!r.famiglie) throw new Error("tutte le famiglie hanno già il loro mezzo ettaro");
          this.registro.push({ tick: this.tick, testo: `terra assegnata: ${(r.m2 / 10000).toFixed(1).replace(".", ",")} ha a ${r.famiglie} famiglie` });
          break;
        }
        case "orto": {
          if (!e.mercato || !e.famiglie.some((f) => f.id === o.famiglia)) throw new Error("famiglia inesistente");
          if (!Object.hasOwn(e.mercato.dati.orto.prodotti, o.prodotto)) throw new Error("prodotto dell'orto sconosciuto");
          if (e.mercato.casa(o.famiglia).prodotto !== o.prodotto && e.mercato.postiLiberi(o.prodotto, this.era.annoInizio + Math.floor(this.giorniPassati() / 365), e.famiglie.length) <= 0) throw new Error(`${e.mercato.dati.orto.prodotti[o.prodotto].nome.toLowerCase()}: per ora lo fanno solo poche famiglie, e ci sono già`);
          e.mercato.casa(o.famiglia).prodotto = o.prodotto; break;
        }
        case "commercio": if (!e.filiera) throw new Error("niente scambi in quest'era"); e.filiera.commercioAttivo = !!o.attivo; break;
        case "macella": {
          const g = this.greggi?.trova(o.gregge | 0), G = this.greggi;
          if (!g || !G) throw new Error("gregge inesistente");
          // i capi al lavoro non si macellano
          const occupati = (SPECIE_LAVORO as string[]).includes(g.specie) ? this.animali?.alLavoro(g.specie as SpecieLavoro) ?? 0 : 0;
          const n = Math.max(0, Math.min(o.n | 0, g.adulti - occupati));
          const kg = G.macella(g.id, n);
          if (e.filiera) {
            // carne e pelli subito in magazzino, senza aspettare la fine del mese
            const m = G.passoMeseFine();
            e.filiera.aggiungi("carne", m.prodotti.carne); e.filiera.aggiungi("pelliBovine", m.pelli.bovine); e.filiera.aggiungi("pelliOvine", m.pelli.ovine);
            this.prodottiGreggi.carne += m.prodotti.carne;
          }
          this.registro.push({ tick: this.tick, testo: `macellati ${n} capi (${g.specie}): ${kg} kg di carne` });
          break;
        }
        case "zona": this.ridisegnaZona(o.id | 0, o.zona); break;
        case "priorita": e.setPriorita(o.id | 0, Number(o.p) || 0); break;
        case "fissa": e.fissaFamiglia(o.id | 0, o.famiglia | 0, !!o.fissa); break;
        case "barcaNuova": { const no = this.chiatte ? this.chiatte.ordina(this.mondoPonti(), o.id | 0, String(o.barca)) : "niente barche in quest'era"; if (no) throw new Error(no); break; }
        case "famigliaChiatta": if (e.cambiaFamigliaChiatta(o.id | 0) === null) throw new Error("nessun'altra famiglia ha uomini per la chiatta"); break;
        case "chiudi": {
          // chiudere una vigna o un oliveto vuol dire estirparlo (per lasciarlo senza cura basta 0 persone)
          const pc = e.posti.find((q) => q.id === (o.id | 0));
          if (pc?.tipo === "bottega" && pc.edificio !== undefined) throw new Error("la bottega resta finché c'è l'edificio: metti 0 persone o demoliscilo");
          if (pc?.tipo === "coltura" && pc.colturaId !== undefined) this.colture?.togli(pc.colturaId);
          // chiudere un campo nel bosco chiude anche il suo disboscamento
          for (const d of e.posti.filter((q) => q.perCampo !== undefined && q.perCampo === pc?.id)) e.chiudiPosto(d.id);
        }
          e.chiudiPosto(o.id | 0); e.pulisciDiretti(); this.cantieri.delete(o.id | 0); this.edifici?.chiudiPosto(o.id | 0); this.ponti?.chiudiPosto(o.id | 0, e); this.chiatte?.chiudiPosto(o.id | 0, e); this.animali?.togliPosto(o.id | 0); this.registro.push({ tick: this.tick, testo: `posto ${o.id | 0} chiuso` }); break;
        case "dirigi": e.dirigi(o.persona | 0, o.posto === null ? null : Math.max(0, o.posto | 0)); break;
        case "animali": {
          const A = this.animali, sp = o.specie, p = e.posti.find((q) => q.id === (o.id | 0));
          if (!A || !this.greggi) throw new Error("niente animali da lavoro in quest'era");
          if (!SPECIE_LAVORO.includes(sp)) throw new Error("specie da lavoro sconosciuta");
          // un'aia si sceglie toccando l'edificio: chiave −id; gli animali portano lì i covoni dei campi vicini
          const aia = o.edificio !== undefined ? e.aie.find((A) => A.id === (o.edificio! | 0)) : undefined;
          if (o.edificio !== undefined && !aia) throw new Error("gli animali si assegnano solo a un'aia finita");
          if (!aia && !p) throw new Error("posto inesistente");
          if (p?.tipo === "campo" && sp !== "bue") throw new Error("ad arare servono i buoi");
          if (p?.tipo === "bottega") throw new Error("in bottega gli animali non servono");
          if (p?.tipo === "pascolo") throw new Error("al pascolo gli animali da lavoro non servono");
          if (p?.tipo === "cantiere" && !this.edifici?.edificioDelPosto(p.id) && !(this.cantieri.get(p.id) && quotaTrasportoTerra(this.economia!.dati, this.cantieri.get(p.id)!.tipo) > 0))
            throw new Error("qui non c'è niente da portare: la terra scavata resta a lato del fosso");
          if (sp === "cavallo" && !A.cavalliDaSoma && (aia || p?.tipo === "cantiere" || p?.tipo === "acqua")) throw new Error("i cavalli non portano carichi in quest'era");
          let adulti = 0; for (const g of this.greggi.greggi) if (g.specie === sp) adulti += g.adulti;
          const n = A.assegna(aia ? -aia.id : p!.id, sp, Math.max(0, Math.min(1000, o.n | 0)), adulti);
          this.registro.push({ tick: this.tick, testo: `${aia ? `aia ${aia.id}` : `posto ${p!.id}`}: ${n} ${sp === "bue" ? "buoi" : sp === "asino" ? "asini" : "cavalli"} al lavoro` });
          break;
        }
      }
    } catch (err) {
      this.registro.push({ tick: this.tick, testo: `comando lavoro rifiutato: ${(err as Error).message}` });
    }
  }

  /** Giorno e anno del calendario dell'era (la partita comincia a `giornoInizio`). */
  calendar(): { anno: number; giorno: number } {
    const giorni = Math.floor(this.tick / this.era.tickPerGiorno) + (this.era.giornoInizio ?? 0);
    const anniPassati = Math.floor(giorni / this.era.giorniPerAnno);
    let anno = this.era.annoInizio + anniPassati;
    if (this.era.annoInizio < 0 && anno >= 0) anno += 1; // non esiste l'anno 0
    return { anno, giorno: (giorni % this.era.giorniPerAnno) + 1 };
  }

  /** Impronta dell'intero stato: uguale se e solo se (salvo collisioni) lo stato è uguale. */
  /** conGreggi = false: impronta dei salvataggi fino alla versione 7 (le greggi non c'erano) */
  stateHash(conGreggi = true, conFauna = true, conFiliera = true, conTerra = true, conMercato = true, conAcqua = true): string {
    const w = this.worldHash();
    const parti = [parseInt(w, 16) >>> 0];
    if (this.economia) parti.push(this.economia.stateHash(conFiliera, conTerra, conMercato, conAcqua) >>> 0);
    if (this.bosco) parti.push(parseInt(this.bosco.impronta(), 16) >>> 0, this.boscoMese, this.boscoParte);
    if (this.fuoco) parti.push(parseInt(this.fuoco.impronta(), 16) >>> 0);
    if (this.cantieriAttivi || this.cantieri.size) {
      parti.push(0xca7, this.cantieriAttivi ? 1 : 0);
      for (const id of [...this.cantieri.keys()].sort((a, b) => a - b)) parti.push(...improntaCantiere(this.cantieri.get(id)!));
    }
    if (this.edifici?.lista.length || (this.edifici?.next ?? 1) > 1) parti.push(...this.edifici!.impronta());
    // ponti: solo se ce ne sono (salvataggi vecchi: impronta uguale)
    if (this.ponti && (this.ponti.lista.length || this.ponti.next > 1)) parti.push(...this.ponti.impronta());
    if (this.chiatte && (this.chiatte.lista.length || this.chiatte.next > 1)) parti.push(...this.chiatte.impronta());
    if (this.quartieri.length || this.nextQuartiere > 1) { parti.push(0x7175, this.nextQuartiere, this.quartieri.length); for (const q of this.quartieri) { parti.push(q.id, q.zona.length); for (const [x, y] of q.zona) parti.push(x, y); } }
    if (this.animali && (this.animali.assegnati.size || this.animali.cavalliDaSoma)) parti.push(0xa1a7, parseInt(hex(fnv1a([new TextEncoder().encode(this.animali.impronta())])), 16) >>> 0);
    if (this.greggi && conGreggi) { const P = this.prodottiGreggi; parti.push(0x6e66, parseInt(this.greggi.impronta(), 16) >>> 0, this.greggiMese, P.latte, P.lana, P.letame, P.carne); }
    // colture: nell'impronta solo quando ce n'è una (salvataggi senza vigne restano uguali)
    if (this.fauna && conFauna) parti.push(0xfa07, parseInt(this.fauna.impronta(), 16) >>> 0, this.faunaMese);
    if (this.colture?.colture.length) { const P = this.prodottiColture; parti.push(0xc017, parseInt(this.colture.impronta(), 16) >>> 0, this.coltureMese, P.uvaKg, P.oliveKg, P.persoKg); }
    if (this.carovana) parti.push(...this.carovana.impronta());
    if (this.carovanaMetalli) parti.push(0x3e7a, ...this.carovanaMetalli.impronta());
    return parti.length === 1 ? w : hex(fnv1a([new Uint32Array(parti.map((v) => v >>> 0))]));
  }
  /** impronta dei salvataggi di versione 5 (mondo + economia, senza bosco) */
  stateHashV5(): string {
    const w = this.worldHash();
    return this.economia ? hex(fnv1a([new Uint32Array([parseInt(w, 16) >>> 0, this.economia.stateHash(false, false, false) >>> 0])])) : w;
  }

  /** Impronta del solo mondo fisico (terreno, acqua, opere): quella dei salvataggi fino alla versione 4. */
  worldHash(): string {
    const can: number[] = [];
    for (const c of this.waterSim.canali) can.push(c.id, c.a[0], c.a[1], c.b[0], c.b[1], c.raggio, c.fondoA, c.fondoB, c.larghezza, c.pendenzaPerMille,
      c.chiavica ? (c.chiavica.aperta ? 2 : 1) : 0, c.chiavica?.cella ?? -1, c.chiavica?.codice ?? 0, c.chiavica?.uscita ?? -1);
    const gates: number[] = [];
    for (const g of this.paratoie) gates.push(g.id, g.cima, g.aperta ? 1 : 0, g.celle.length, ...g.celle, ...g.orig);
    const meta = new Int32Array([this.tick, this.rng.state | 0, this.pending.length, ...can, ...gates]);
    return hex(fnv1a([meta, ...this.waterSim.flagsForHash, this.height, this.water, this.soil, this.veg, this.opera]));
  }

  memoryBytes(): number {
    return this.height.byteLength + this.water.byteLength + this.soil.byteLength + this.veg.byteLength
      + this.waterSim.river.byteLength + this.opera.byteLength + this.size * this.size * 4;
  }
}
