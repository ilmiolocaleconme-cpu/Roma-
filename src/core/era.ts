// Dati dell'era: nessuna regola scritta fissa nel codice.
import type { EconomiaDati } from "./economy";
import type { PioggiaDati } from "./pioggia";
import acquaBereEtaRegia from "../../data/acqua/eta_regia.json";
import type { AcquaBereDati } from "./acqua_bere";
import economiaEtaRegia from "../../data/economia/eta_regia.json";
import boscoEtaRegia from "../../data/bosco/specie_eta_regia.json";
import type { DatiBosco } from "./bosco";
import type { DatiFuoco } from "./fuoco";
import fuocoEtaRegia from "../../data/fuoco/eta_regia.json";
import edificiEtaRegia from "../../data/edifici/eta_regia.json";
import caseEtaRegia from "../../data/case/eta_regia.json";
import type { CaseDati } from "./case";
import greggiEtaRegia from "../../data/greggi/eta_regia.json";
import type { DatiGreggi } from "./greggi";
import animaliLavoroEtaRegia from "../../data/animali_lavoro/eta_regia.json";
import type { DatiAnimaliLavoro } from "./animali_lavoro";
import type { EdificiDati } from "./edifici";
import coltureEtaRegia from "../../data/colture/eta_regia.json";
import type { DatiColture } from "./colture";
import faunaEtaRegia from "../../data/fauna/eta_regia.json";
import type { DatiFauna } from "./fauna";
import mestieriEtaRegia from "../../data/mestieri/eta_regia.json";
import type { MestieriDati } from "./mestieri";
import filieraEtaRegia from "../../data/filiera/eta_regia.json";
import type { FilieraDati } from "./filiera";
import terraEtaRegia from "../../data/terra/eta_regia.json";
import type { TerraDati } from "./terra";
import mercatoEtaRegia from "../../data/mercato/eta_regia.json";
import type { MercatoDati } from "./mercato";
import pontiEtaRegia from "../../data/ponti/eta_regia.json";
import tipiPonte from "../../data/ponti/tipi.json";
import cantierePonte from "../../data/ponti/cantiere.json";
import type { PontiDati } from "./ponti";
import chiatteEtaRegia from "../../data/ponti/chiatte.json";
import type { ChiatteDati } from "./chiatte";

export interface EraData {
  id: string;
  nome: string;
  annoInizio: number; // negativo = a.C.
  tickPerSecondo: number;
  tickPerGiorno: number; // ~26 s reali per giorno di calendario: 7 giorni = una giornata visibile di 3 minuti
  giorniPerAnno: number;
  /** giorno dell'anno (0 = 1 gennaio) in cui comincia la partita; deve coincidere con quello dell'economia */
  giornoInizio: number;
  /** economia dell'era (famiglie, scorte, lavoro); assente = mondo senza persone (alcuni test) */
  economia?: EconomiaDati;
  /** specie e crescita del bosco; assente = bosco infinito (alcuni test) */
  bosco?: DatiBosco;
  /** greggi domestiche (pecore, capre, maiali, buoi); assente = niente greggi */
  greggi?: DatiGreggi;
  /** buoi, asini e cavalli al lavoro nei posti (con le greggi); assente = si lavora solo a braccia */
  animaliLavoro?: DatiAnimaliLavoro;
  /** fauna selvatica per zone di 500 m e branco di lupi esterno (fauna.ts); assente = niente selvaggina */
  fauna?: DatiFauna;
  /** vigne e oliveti piantati dal giocatore (colture.ts); assente = niente colture permanenti */
  colture?: DatiColture;
  /** mestieri e filiera (merci, attrezzi, consumi, scambi); assenti = le botteghe non producono */
  mestieri?: MestieriDati;
  filiera?: FilieraDati;
  /** campi di famiglia, contributo, granaio e malcontento (terra.ts); assente = tutto in comune */
  terra?: TerraDati;
  /** orti di casa, paga in merci e mercato tra famiglie (mercato.ts); serve la filiera */
  mercato?: MercatoDati;
  /** ponti (BB-001): ponti.ts, con ponti_sito.ts e ponti_solver.ts; assente = niente ponti */
  ponti?: PontiDati;
  /** chiatte (chiatte.ts); vogliono anche i ponti */
  chiatte?: ChiatteDati;
  /** edifici costruibili (capanne, granai…); assente = niente edifici */
  edifici?: EdificiDati;
  /** casa degli abitanti (thread casa): capanne per famiglia, nascite col tetto, divisioni, immigrati; assente = niente case */
  case?: CaseDati;
  /** fuoco che si propaga (con il bosco); assente = niente incendi */
  fuoco?: DatiFuoco & { combustibile: { kgPieno: number; sottobosco: number; prato: number; macchia: number; canneto: number };
    /** falò e fiaccole accesi: moltiplicatore dei capi presi dai lupi vicino a un fuoco acceso */
    fuochiAccesi?: { lupiVicinoAlFuoco: number } };
  /** acqua da bere: bisogno, viaggi, sete (acqua_bere.ts); assente = nessuno ha sete */
  acquaBere?: AcquaBereDati;
  acqua: {
    tickPerPasso: number; // durata di un passo di scorrimento in tick: un giro per tick (lavoro spalmato)
    sottopassi: number; // giri di livellamento per passo: più giri, acqua più veloce, più calcolo
    pendenzaMinimaMm: number; // sotto questa differenza di livello (mm) l'acqua resta ferma
    livelloTevereCm: number[]; // livello del Tevere per mese, gennaio..dicembre [Ipotesi]
    evaporazioneMmGiorno: number[]; // per mese, sulle celle bagnate fuori dal fiume [Ipotesi]
    /** pioggia e suolo che assorbe (pioggia.ts); assente = clima fermo */
    pioggia?: PioggiaDati;
  };
}

export const ETA_REGIA: EraData = {
  id: "eta_regia",
  nome: "Età regia",
  annoInizio: -753,
  tickPerSecondo: 10,
  tickPerGiorno: 257, // 7 giorni in 1.799 tick = 3 minuti a 10 tick/s; un anno = 2 ore e 36 minuti (utente 2026-12-23)
  giorniPerAnno: 365,
  giornoInizio: 109, // 20 aprile, all'alba (utente 2026-12-23): la vigilia del Natale di Roma
  economia: economiaEtaRegia as unknown as EconomiaDati,
  bosco: boscoEtaRegia as unknown as DatiBosco,
  fuoco: fuocoEtaRegia,
  edifici: edificiEtaRegia as unknown as EdificiDati,
  case: caseEtaRegia as unknown as CaseDati,
  greggi: greggiEtaRegia as unknown as DatiGreggi,
  animaliLavoro: animaliLavoroEtaRegia as unknown as DatiAnimaliLavoro,
  colture: coltureEtaRegia as unknown as DatiColture,
  fauna: faunaEtaRegia as unknown as DatiFauna,
  mestieri: mestieriEtaRegia as unknown as MestieriDati,
  filiera: filieraEtaRegia as unknown as FilieraDati,
  terra: terraEtaRegia as unknown as TerraDati,
  mercato: mercatoEtaRegia as unknown as MercatoDati,
  ponti: { ...pontiEtaRegia, tipi: tipiPonte, cantiere: cantierePonte } as unknown as PontiDati,
  chiatte: chiatteEtaRegia as unknown as ChiatteDati,
  acquaBere: acquaBereEtaRegia as unknown as AcquaBereDati,
  acqua: {
    tickPerPasso: 10,
    sottopassi: 8,
    pendenzaMinimaMm: 4,
    // piene in inverno e primavera, magra d'estate; valori indicativi, non misurati
    livelloTevereCm: [650, 700, 680, 640, 610, 590, 580, 580, 590, 610, 650, 680],
    evaporazioneMmGiorno: [0, 0, 1, 2, 4, 6, 7, 6, 4, 2, 1, 0], // circa 1 m all'anno, ordine di grandezza del clima di Roma
    pioggia: { mmMese: [70, 70, 60, 65, 50, 30, 18, 30, 72, 100, 115, 88], giorniMese: [8, 8, 7, 8, 6, 4, 2, 3, 6, 8, 10, 9], scoloDecimi: 24, assorbeMmGiorno: [4, 1, 6, 1, 15] },
  },
};
