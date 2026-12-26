// Quanto regge un ponte di legno (BB-001, modulo BB-02). Funzione pura: stesso progetto, stesso risultato.
// MODELLO DI GIOCO semplificato e prudenziale: non è un software di calcolo per ponti veri.
//
// Ogni verifica dà U = carico / (portata / sicurezza). U cresce in linea retta col carico, quindi "quanto può passare"
// si ricava senza tentativi. Quando il carico supera la portata intera il pezzo cede, e si sa quale e perché.
// Solo somme, prodotti, divisioni e Math.sqrt (esatta ovunque): niente seni o potenze, identico su ogni dispositivo.
//
// Non verificati, perché il gioco non ha i dati: scalzamento dei pali (niente corrente) e cedimento lento del terreno.
import type { Suolo } from "./ponti_sito";

export type Classe = "aPiedi" | "bestiame" | "carro" | "colonna";
export const CLASSI: Classe[] = ["aPiedi", "bestiame", "carro", "colonna"];

export interface CaricoDati { nome: string;
  /** folla o bestiame su tutto il piano */ kgM2?: number;
  /** peso fermo a metà campata, parte che ne prende la trave più carica, peso di una ruota sulle tavole */
  kgInMezzo?: number; quotaTrave?: number; kgRuota?: number }

export interface CalcoloPontiDati {
  gravita: number;
  soglie: { stabile: number; limiti: number };
  sicurezza: { legno: number; collegamenti: number; fondazioni: number; laterale: number; deformazione: number };
  legno: { densitaKgM3: number; flessioneMPa: number; compressioneMPa: number; elasticitaMPa: number };
  collegamentoKN: number; frecciaMaxSuLuce: number; tavolaLarghezzaCm: number;
  spintaLaterale: number; controventoBraccio: number; resiAZero: number;
  suoli: Record<Suolo, { fiancoKPa: number; puntaKPa: number } | null>;
  carichi: Record<Classe, CaricoDati>;
}

/** fila di pali fra due campate */
export interface FilaPali { pali: number; diametroCm: number; /** dal letto al piano */ altezzaCm: number; infissoCm: number; suolo: Suolo;
  /** acqua più alta nei mesi in cui si piantano i pali (cm): dice se serve la zattera d'opera; non entra nel calcolo */ acquaCm?: number }

export interface ProgettoPonte {
  larghezzaCm: number;
  /** luce di ogni campata, da una riva all'altra */
  campateCm: number[];
  /** una fila fra ogni campata e la successiva: campate − 1 (le estremità poggiano sulle rive) */
  file: FilaPali[];
  travi: { numero: number; diametroCm: number };
  traversaCm: number;
  pianoCm: number;
  controventi: boolean;
  /** travi oblique che sorreggono ogni trave a un terzo della campata, da tutti e due gli appoggi (ponte a puntoni) */
  puntoni?: { diametroCm: number; /** quanto più in basso del piano partono */ scesaCm: number; /** parte della campata che la trave porta da sola */ luceRidotta: number };
  /** 0..100: legno consumato regge meno; assente = nuovo */
  condizione?: number;
}

export type Prova = "flessioneTrave" | "deformazione" | "flessionePiano" | "flessioneTraversa" | "collegamento" | "compressionePalo" | "portanzaPalo" | "stabilitaLaterale" | "puntone";
export type Verdetto = "stabile" | "conLimiti" | "aRischio" | "nonRegge";

export interface Verifica {
  prova: Prova;
  /** campata (travi, piano) o fila di pali, da 0 */
  dove: { campata: number } | { fila: number };
  U: number;
  /** carico e portata intera (senza sicurezza), nella stessa unità */
  carico: number; portata: number; unita: "kN" | "kNm" | "cm"; sicurezza: number;
  /** il carico supera la portata intera: il pezzo cede (la deformazione non rompe mai) */
  cede: boolean;
}
export interface EsitoClasse { classe: Classe; verdetto: Verdetto; peggiore: Verifica; causa: string; verifiche: Verifica[] }
export interface EsitoPonte {
  /** verdetto per ogni tipo di passaggio */
  classi: Record<Classe, EsitoClasse>;
  /** chi passa: verdetto stabile o con limiti */
  ammesse: Classe[];
  /** peso più alto a metà campata (kg) e folla più fitta (kg/m²) con U non oltre 1; 0 = non regge nemmeno sé stesso */
  portataMezzoKg: number; portataFollaKgM2: number;
  nonVerificate: string[];
}

const NOME: Record<Prova, string> = {
  flessioneTrave: "le travi si piegano troppo", deformazione: "il piano si abbassa troppo a metà campata", flessionePiano: "le tavole del piano non reggono la ruota",
  flessioneTraversa: "la traversa sopra i pali si piega troppo", collegamento: "gli appoggi legati delle travi non tengono", compressionePalo: "i pali si piegano sotto il peso",
  portanzaPalo: "il letto del fiume non tiene i pali", stabilitaLaterale: "la fila di pali ondeggia di lato",
  puntone: "i puntoni si piegano sotto il peso",
};
export const NOME_VERDETTO: Record<Verdetto, string> = { stabile: "stabile", conLimiti: "con limiti", aRischio: "a rischio", nonRegge: "non regge" };

const PI = 3.141592653589793;
/** modulo di resistenza (m³), inerzia (m⁴) e area (m²) di un tondo; diametro in m */
const tondoW = (d: number) => (PI * d * d * d) / 32, tondoI = (d: number) => (PI * d * d * d * d) / 64, tondoA = (d: number) => (PI * d * d) / 4;

function controlla(p: ProgettoPonte, D: CalcoloPontiDati): void {
  const pos = (v: number) => Number.isFinite(v) && v > 0;
  const c = p.condizione ?? 100;
  if (!p.campateCm.length || !p.campateCm.every(pos)) throw new Error("Ponte senza campate valide");
  if (p.file.length !== p.campateCm.length - 1) throw new Error(`Servono ${p.campateCm.length - 1} file di pali per ${p.campateCm.length} campate, non ${p.file.length}`);
  if (![p.larghezzaCm, p.travi.diametroCm, p.traversaCm, p.pianoCm].every(pos) || !Number.isInteger(p.travi.numero) || p.travi.numero < 2) throw new Error("Misure del ponte non valide (almeno due travi)");
  for (const f of p.file) if (!Number.isInteger(f.pali) || f.pali < 2 || ![f.diametroCm, f.altezzaCm].every(pos) || !(f.infissoCm >= 0) || D.suoli[f.suolo] === undefined) throw new Error("Fila di pali non valida (almeno due pali)");
  if (p.puntoni && (![p.puntoni.diametroCm, p.puntoni.scesaCm].every(pos) || !(p.puntoni.luceRidotta > 0 && p.puntoni.luceRidotta <= 1))) throw new Error("Puntoni non validi");
  if (!(c >= 0 && c <= 100)) throw new Error("Condizione del ponte fuori da 0..100");
}

/** Tutte le verifiche con una folla di `kgM2` su tutto il piano e `kgMezzo` fermo dove fa più danno. */
function verifica(p: ProgettoPonte, D: CalcoloPontiDati, kgM2: number, kgMezzo: number, quotaTrave: number, kgRuota: number): Verifica[] {
  const g = D.gravita / 1000; // kg → kN
  const L = D.legno, stato = D.resiAZero + (1 - D.resiAZero) * ((p.condizione ?? 100) / 100);
  const fm = L.flessioneMPa * 1000 * stato, fc = L.compressioneMPa * 1000 * stato, E = L.elasticitaMPa * 1000; // kPa
  const larg = p.larghezzaCm / 100, n = p.travi.numero, d = p.travi.diametroCm / 100, h = p.pianoCm / 100, passo = larg / n;
  const out: Verifica[] = [];
  const metti = (prova: Prova, dove: Verifica["dove"], carico: number, portata: number, unita: Verifica["unita"], sicurezza: number) =>
    out.push({ prova, dove, U: portata > 0 ? (carico * sicurezza) / portata : Infinity, carico, portata, unita, sicurezza, cede: prova !== "deformazione" && carico >= portata });

  // peso proprio di un metro di trave con la sua striscia di piano, e folla sulla stessa striscia (kN/m)
  const proprio = (passo * h + tondoA(d)) * L.densitaKgM3 * g, folla = passo * kgM2 * g, P = kgMezzo * quotaTrave * g;
  p.campateCm.forEach((cm, k) => {
    const intera = cm / 100, l = intera * (p.puntoni?.luceRidotta ?? 1), w = proprio + folla, EI = E * tondoI(d), dove = { campata: k };
    metti("flessioneTrave", dove, (w * l * l) / 8 + (P * l) / 4, fm * tondoW(d), "kNm", D.sicurezza.legno);
    metti("deformazione", dove, 100 * ((5 * w * l * l * l * l) / (384 * EI) + (P * l * l * l) / (48 * EI)), 100 * l * D.frecciaMaxSuLuce, "cm", D.sicurezza.deformazione);
    metti("collegamento", dove, (w * l) / 2 + P, D.collegamentoKN * stato, "kN", D.sicurezza.collegamenti); // carro sull'appoggio
    if (p.puntoni) {
      // ogni puntone regge un terzo della campata più il carro tutto sopra di lui; più è coricato, più spinge
      const Q = p.puntoni, dq = Q.diametroCm / 100, giu = Q.scesaCm / 100, oriz = intera / 3, lungo = Math.sqrt(oriz * oriz + giu * giu);
      const N = ((w * intera) / 3 + P) * (lungo / giu), eulero = (PI * PI * E * stato * tondoI(dq)) / (lungo * lungo), schiaccia = fc * tondoA(dq);
      metti("puntone", dove, N, (schiaccia * eulero) / (schiaccia + eulero), "kN", D.sicurezza.legno);
    }
    // tavole appoggiate su due travi: ruota nel mezzo, oppure folla
    const b = D.tavolaLarghezzaCm / 100, wt = b * (h * L.densitaKgM3 + kgM2) * g;
    metti("flessionePiano", dove, (wt * passo * passo) / 8 + (kgRuota * g * passo) / 4, (fm * b * h * h) / 6, "kNm", D.sicurezza.legno);
  });

  const dt = p.traversaCm / 100;
  p.file.forEach((f, k) => {
    const dove = { fila: k }, dp = f.diametroCm / 100, alt = f.altezzaCm / 100;
    // ogni fila porta mezza campata per lato
    const area = ((p.campateCm[k] + p.campateCm[k + 1]) / 200) * larg, mobile = area * kgM2 * g + kgMezzo * g;
    const fisso = proprio * n * ((p.campateCm[k] + p.campateCm[k + 1]) / 200) + tondoA(dt) * larg * L.densitaKgM3 * g;
    const tot = fisso + mobile, luce = larg / (f.pali - 1);
    metti("flessioneTraversa", dove, ((tot / larg) * luce * luce) / 8, fm * tondoW(dt), "kNm", D.sicurezza.legno);
    // il palo più carico: la sua parte, più un terzo del carro in più rispetto a una divisione in parti uguali
    const suPalo = tot / f.pali + (kgMezzo * g) / (3 * f.pali) + tondoA(dp) * (alt + f.infissoCm / 100) * L.densitaKgM3 * g;
    // palo snello: schiacciamento e sbandamento insieme (Rankine); senza croci la testa è libera di spostarsi
    const lib = p.controventi ? alt : 2 * alt, eulero = (PI * PI * E * stato * tondoI(dp)) / (lib * lib), schiaccia = fc * tondoA(dp);
    metti("compressionePalo", dove, suPalo, (schiaccia * eulero) / (schiaccia + eulero), "kN", D.sicurezza.legno);
    const s = D.suoli[f.suolo];
    metti("portanzaPalo", dove, suPalo, s ? PI * dp * (f.infissoCm / 100) * s.fiancoKPa + (f.infissoCm > 0 ? tondoA(dp) * s.puntaKPa : 0) : 0, "kN", D.sicurezza.fondazioni);
    const braccio = alt * (p.controventi ? D.controventoBraccio : 1);
    metti("stabilitaLaterale", dove, (mobile * D.spintaLaterale * braccio) / f.pali, fm * tondoW(dp), "kNm", D.sicurezza.laterale);
  });
  return out;
}

const peggiore = (v: Verifica[]) => v.reduce((a, b) => (Number(b.cede) - Number(a.cede) || b.U - a.U) > 0 ? b : a);
export function verdettoDi(v: Verifica, D: CalcoloPontiDati): Verdetto {
  return v.cede ? "nonRegge" : v.U > D.soglie.limiti ? "aRischio" : v.U > D.soglie.stabile ? "conLimiti" : "stabile";
}
const num = (v: number) => (Number.isFinite(v) ? (Math.round(v * 100) / 100).toString().replace(".", ",") : "infinito");

function testo(v: Verifica): string {
  const dove = "campata" in v.dove ? `campata ${v.dove.campata + 1}` : `fila di pali ${v.dove.fila + 1}`;
  if (v.prova === "portanzaPalo" && v.portata === 0) return `${dove}: qui i pali non si piantano, serve un appoggio di pietra`;
  return `${dove}: ${NOME[v.prova]} (${num(v.carico)} ${v.unita} su ${num(v.portata / v.sicurezza)} ammessi)`;
}

/** Il ponte regge? Verdetto per ogni tipo di passaggio, con il punto più debole e il motivo in parole. */
export function calcolaPonte(p: ProgettoPonte, D: CalcoloPontiDati): EsitoPonte {
  controlla(p, D);
  const classi = {} as Record<Classe, EsitoClasse>;
  for (const c of CLASSI) {
    const K = D.carichi[c], verifiche = verifica(p, D, K.kgM2 ?? 0, K.kgInMezzo ?? 0, K.quotaTrave ?? 0, K.kgRuota ?? 0), w = peggiore(verifiche);
    classi[c] = { classe: c, verdetto: verdettoDi(w, D), peggiore: w, causa: testo(w), verifiche };
  }
  // U è una retta nel carico: bastano il ponte vuoto e un carico di prova
  const vuoto = verifica(p, D, 0, 0, 0, 0), C = D.carichi.carro, prova = 1000;
  const massimo = (carico: Verifica[]) => {
    let m = Infinity;
    vuoto.forEach((v, i) => { const u = carico[i].U - v.U; m = Math.min(m, !(v.U < 1) ? 0 : u > 0 ? ((1 - v.U) / u) * prova : Infinity); });
    return Math.floor(m);
  };
  return { classi, ammesse: CLASSI.filter((c) => classi[c].verdetto === "stabile" || classi[c].verdetto === "conLimiti"),
    portataMezzoKg: massimo(verifica(p, D, 0, prova, C.quotaTrave ?? 0, ((C.kgRuota ?? 0) / (C.kgInMezzo || 1)) * prova)),
    portataFollaKgM2: massimo(verifica(p, D, prova, 0, 0, 0)),
    nonVerificate: ["scalzamento dei pali: il gioco non ha la corrente del fiume", "cedimento lento del terreno: si conosce solo il suolo in superficie",
      ...(p.puntoni ? ["spinta di lato dei puntoni su rive e pali quando è carica una campata sola"] : [])] };
}

/** Luce più lunga (cm, a passi di 50) che con questi pezzi resta entro i limiti per quel passaggio; 0 = nessuna.
 *  Serve a proporre un'alternativa quando una campata è troppo lunga. */
export function luceMassimaCm(p: ProgettoPonte, D: CalcoloPontiDati, classe: Classe): number {
  let ok = 0;
  for (let l = 100; l <= 3000; l += 50) {
    const v = calcolaPonte({ ...p, campateCm: p.campateCm.map(() => l) }, D).classi[classe].verdetto;
    if (v !== "stabile" && v !== "conLimiti") break;
    ok = l;
  }
  return ok;
}
