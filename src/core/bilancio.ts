// Simulatore di bilanciamento senza grafica (passo 4 del piano economia).
// Fa giocare l'economia da sola con strategie fisse e cerca i problemi di bilanciamento.
// Non cambia nessun numero: misura e segnala.
import { ALIMENTI, Alimento, Economia, EconomiaDati, giorniInFinestra } from "./economy";

export type Strategia = "inerte" | "prudente" | "avida" | "campi";
export const STRATEGIE: Record<Strategia, string> = {
  inerte: "non tocca niente dopo la partenza",
  prudente: "campi e legna per il fabbisogno con un margine (cibo ×1,4, legna ×1,3)",
  avida: "campi grandi (cibo ×2,5), legna appena sufficiente",
  campi: "tutti sui campi (cibo ×1,4), nessun boscaiolo",
};
const GIORNI_MESE = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** fabbisogni annui della comunità com'è adesso */
function fabbisogni(e: Economia) {
  const D = e.dati;
  let kcal = 0;
  for (const f of e.famiglie) kcal += e.kcalFamiglia(f) * 365;
  const cibo = Object.fromEntries(ALIMENTI.map((a) => [a, (kcal * D.quotaDieta[a]) / D.kcalKg[a]])) as Record<Alimento, number>;
  const legnaFam = D.legnaKgFamigliaGiorno.reduce((s, v, m) => s + v * GIORNI_MESE[m], 0);
  return { cibo, legna: legnaFam * e.famiglie.length };
}

/** quante persone servono per seminare e per mietere `ha` ettari dentro le finestre */
function personePerCampo(e: Economia, a: Alimento, ha: number, cammino = 1): number {
  const L = e.dati.lavoro, C = L.colture[a];
  const fin = (w: [number, number]) => giorniInFinestra(w[0], 365, w);
  const g = L.giorniLavoroPerAdulto * L.efficienzaBase * Math.max(0.05, cammino);
  // la fase più stretta decide (aratura e semina si sommano: si ara anche in finestra di semina)
  const fasi = [
    (ha * (C.lavoroAraturaHa + C.lavoroSeminaHa)) / (fin(C.aratura) * g),
    (ha * C.lavoroSarchiaturaHa) / (fin(C.sarchiatura) * g),
    (ha * (C.lavoroMietituraHa + C.lavoroTrebbiaturaHa)) / (fin(C.mietitura) * g),
  ];
  return Math.ceil(Math.max(...fasi) * 1.15);
}

/** decide prima di ogni passo, come farebbe un giocatore con quella strategia */
export function gioca(e: Economia, s: Strategia, distanzaM = 0): void {
  // posti nuovi a `distanzaM` dal villaggio (la zona è finta: al simulatore serve solo la distanza)
  const luogo = distanzaM > 0 ? { zona: [[0, 0], [1, 0], [0, 1]] as [number, number][], distanzaM } : undefined;
  if (s === "inerte") return;
  const margineCibo = s === "avida" ? 2.5 : 1.4, margineLegna = s === "prudente" ? 1.3 : s === "avida" ? 1.0 : 0;
  const F = fabbisogni(e), L = e.dati.lavoro;
  const adulti = e.famiglie.reduce((t, f) => t + f.uomini + f.donne, 0);
  for (const a of ALIMENTI) {
    const C = L.colture[a];
    const voluti = (F.cibo[a] * margineCibo) / (C.resaKgHa - C.sementeKgHa);
    // una volta l'anno, prima della semina, quando i campi di quella coltura sono vuoti: un solo campo della misura voluta
    const campi = e.posti.filter((p) => p.tipo === "campo" && p.coltura === a);
    const { giorno, giorni } = e.giorniPasso();
    if (giorniInFinestra(giorno, giorni, [C.aratura[0], C.aratura[0] + 20]) > 0 && campi.every((p) => p.seminatoHa === 0 && p.pulitoHa === 0 && p.aratoHa === 0)) {
      if (campi.length === 0) e.creaPosto("campo", voluti, 0, a, 1, luogo);
      else { e.setEttari(campi[0].id, voluti); for (const p of campi.slice(1)) e.chiudiPosto(p.id); }
    }
    for (const p of e.posti) if (p.tipo === "campo" && p.coltura === a)
      e.setLavoratori(p.id, s === "campi" ? adulti : personePerCampo(e, a, p.ettari, e.fattoreCammino(p)));
  }
  let bosco = e.posti.find((p) => p.tipo === "bosco");
  if (!bosco && margineLegna > 0) bosco = e.creaPosto("bosco", 0, 0, undefined, 0, luogo);
  if (bosco) e.setLavoratori(bosco.id, Math.ceil((F.legna * margineLegna) / (e.legnaPerGiorno(bosco) * L.giorniLavoroPerAdulto * 0.8 * 365)));
}

export interface Anno {
  anno: number; popolazione: number; famiglie: number; copertura: number; mortiFame: number; mortiFreddo: number; nati: number; morti: number;
  scorte: { farro: number; fave: number; legna: number }; anniDiScorta: { cibo: number; legna: number };
  occupazione: number; mancanti: number; persoHa: number; raccoltoKg: number; legnaKg: number;
}
export interface Partita { strategia: Strategia; seme: number; anni: Anno[]; estinta: boolean }

export function partita(dati: EconomiaDati, s: Strategia, seme: number, anni: number, distanzaM = 0): Partita {
  const e = Economia.nuova(dati, seme), P = dati.passiPerAnno, out: Anno[] = [];
  for (let y = 0; y < anni; y++) {
    let cop = 0, n = 0, mf = 0, mfr = 0, nati = 0, morti = 0, occ = 0, ad = 0, man = 0, perso = 0, racc = 0, leg = 0;
    for (let k = 0; k < P; k++) {
      if (e.famiglie.length === 0) break;
      gioca(e, s, distanzaM);
      const r = e.step();
      cop += r.copertura; n++; mf += r.mortiFame; mfr += r.mortiFreddo; nati += r.nati; morti += r.morti;
      occ += r.lavoro.occupati; ad += r.lavoro.adulti; man += r.lavoro.mancanti; perso += r.lavoro.persoHa; racc += r.lavoro.raccoltoKg; leg += r.lavoro.legnaKg;
    }
    const sc = e.scorteTotali(), F = fabbisogni(e);
    const ciboAnno = F.cibo.farro + F.cibo.fave;
    out.push({ anno: y + 1, popolazione: e.popolazione(), famiglie: e.famiglie.length, copertura: n ? cop / n : 0, mortiFame: mf, mortiFreddo: mfr, nati, morti,
      scorte: sc, anniDiScorta: { cibo: ciboAnno > 0 ? (sc.farro + sc.fave) / ciboAnno : 0, legna: F.legna > 0 ? sc.legna / F.legna : 0 },
      occupazione: ad ? occ / ad : 0, mancanti: n ? man / n : 0, persoHa: perso, raccoltoKg: racc, legnaKg: leg });
    if (e.famiglie.length === 0) { for (let z = y + 1; z < anni; z++) out.push({ ...out[y], anno: z + 1, popolazione: 0, famiglie: 0 }); break; }
  }
  return { strategia: s, seme: seme, anni: out, estinta: e.famiglie.length === 0 };
}

export interface Segnale { tipo: string; testo: string }
/** i rilevatori del piano: carestia lunga, crescita esplosiva, risorse inutili, braccia mancanti, estinzione */
export function rileva(p: Partita): Segnale[] {
  const s: Segnale[] = [], A = p.anni;
  const corsa = (ok: (a: Anno) => boolean) => { let best = 0, cur = 0, inizio = 0, bi = 0; A.forEach((a, i) => { if (ok(a)) { if (!cur) inizio = i; cur++; if (cur > best) { best = cur; bi = inizio; } } else cur = 0; }); return { lung: best, da: bi + 1 }; };
  const fame = corsa((a) => a.popolazione > 0 && a.copertura < 0.8);
  if (fame.lung >= 5) s.push({ tipo: "carestia", testo: `fame oltre il 20% per ${fame.lung} anni di fila (dall'anno ${fame.da})` });
  let crescita = 0, maxC = 0;
  for (let i = 1; i < A.length; i++) { if (A[i - 1].popolazione > 0 && A[i].popolazione > A[i - 1].popolazione * 1.1) crescita++; else crescita = 0; maxC = Math.max(maxC, crescita); }
  if (maxC >= 20) s.push({ tipo: "esplosione", testo: `crescita oltre il 10% l'anno per ${maxC} anni` });
  const legnaInutile = corsa((a) => a.anniDiScorta.legna > 5), ciboInutile = corsa((a) => a.anniDiScorta.cibo > 5);
  if (legnaInutile.lung >= 20) s.push({ tipo: "inutile", testo: `legna accumulata oltre 5 anni di consumo per ${legnaInutile.lung} anni: braccia sprecate` });
  if (ciboInutile.lung >= 20) s.push({ tipo: "inutile", testo: `cibo accumulato oltre 5 anni di consumo per ${ciboInutile.lung} anni` });
  const fave = A.filter((a) => a.popolazione > 0 && a.scorte.fave === 0).length;
  if (fave >= 20) s.push({ tipo: "inutile", testo: `fave a zero per ${fave} anni: la dieta si regge sul solo farro` });
  const braccia = A.filter((a) => a.popolazione > 0 && a.mancanti > 0.5).length;
  if (braccia >= 30) s.push({ tipo: "braccia", testo: `posti scoperti per mancanza di persone in ${braccia} anni su ${A.length}` });
  const ozio = A.filter((a) => a.popolazione > 0 && a.occupazione < 0.25).length;
  if (ozio >= 50) s.push({ tipo: "ozio", testo: `meno di un adulto su 4 al lavoro (media) in ${ozio} anni: poco da fare` });
  if (p.estinta) s.push({ tipo: "estinzione", testo: `comunità estinta all'anno ${A.findIndex((a) => a.popolazione === 0) + 1}` });
  return s;
}
