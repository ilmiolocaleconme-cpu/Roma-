// Giorno e notte (thread casa, DECISO utente 2026-12-11 e 2026-12-15).
// Una giornata simbolica (giorno + notte) dura quanto un passo dell'economia (~3 minuti reali, ~12 giorni di
// calendario). La notte segue la stagione come a Roma: ~9 ore d'estate, ~15 d'inverno (su 3 minuti: ~1:10 e ~2:00).
// Solo funzioni pure e intere dove servono al nucleo: stesso risultato su ogni dispositivo.
// Chi le usa: il nucleo (ore di luce per il lavoro), la folla (rientro serale a casa), il disegno (luce del cielo).

export interface GiornoDati {
  /** latitudine in gradi (Roma, Palatino) */
  latitudine: number;
  /** ore prima del tramonto in cui chi lavora lontano si avvia verso casa (il rientro serale della folla) */
  rientroOreFisse: number;
  /** ore di crepuscolo (luce che sale e scende) prima dell'alba e dopo il tramonto, solo per il disegno */
  crepuscoloOre: number;
  /** quante volte più in fretta passano le ore di notte nella giornata simbolica (1 = come quelle di giorno; utente 2026-12-22: notte più corta) */
  notteVeloce?: number;
  /** ore di lavoro per ora di luce: la giornata di lavoro è (ore di luce − pause) × questo, entro i limiti */
  lavoro: { pauseOre: number; minOre: number; maxOre: number };
}

/** Ore di luce del giorno dell'anno (0 = 1 gennaio) alla latitudine data. Formula astronomica semplice (declinazione di Cooper). */
export function oreDiLuce(giorno: number, latitudine: number): number {
  const decl = (23.44 * Math.PI / 180) * Math.sin((2 * Math.PI * (284 + giorno + 1)) / 365);
  const lat = (latitudine * Math.PI) / 180;
  const x = Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(decl)));
  return (24 * Math.acos(x)) / Math.PI;
}

/** Alba e tramonto in ore (mezzogiorno alle 12, niente fusi). */
export function albaTramonto(giorno: number, D: GiornoDati): { alba: number; tramonto: number } {
  const l = oreDiLuce(giorno, D.latitudine);
  return { alba: 12 - l / 2, tramonto: 12 + l / 2 };
}

/**
 * Ora del giorno (0..24) a un certo tick dentro la giornata simbolica.
 * La giornata comincia a mezzanotte quando comincia il passo dell'economia: i lavori del passo si fanno di giorno,
 * la notte si dorme. tickNelPasso in [0, tickPerPasso).
 */
export function oraDelGiorno(tickNelPasso: number, tickPerPasso: number): number {
  return (24 * (((tickNelPasso % tickPerPasso) + tickPerPasso) % tickPerPasso)) / tickPerPasso;
}

/**
 * Come oraDelGiorno, ma le ore di notte (dal tramonto all'alba) passano `k` volte più in fretta: la notte dura meno
 * tempo vero e il giorno di più, alba e tramonto restano alle ore astronomiche. Solo orologio e disegno (nessuno stato).
 */
export function oraDelGiornoNotteVeloce(tickNelPasso: number, tickPerPasso: number, giorno: number, D: GiornoDati): number {
  const k = Math.max(1, D.notteVeloce ?? 1);
  const f = (((tickNelPasso % tickPerPasso) + tickPerPasso) % tickPerPasso) / tickPerPasso;
  if (k === 1) return 24 * f;
  const { alba, tramonto } = albaTramonto(giorno, D), L = tramonto - alba;
  const W = alba / k + L + (24 - tramonto) / k;
  let w = f * W;
  if (w < alba / k) return w * k;
  w -= alba / k;
  if (w < L) return alba + w;
  return tramonto + (w - L) * k;
}

export type Momento = "notte" | "alba" | "giorno" | "rientro" | "sera";

/**
 * Cosa fa la gente a quest'ora: notte = tutti in casa; alba = escono; giorno = al lavoro;
 * rientro = chi è al lavoro torna a casa; sera = in casa ma svegli (focolare acceso).
 */
export function momento(ora: number, giorno: number, D: GiornoDati): Momento {
  const { alba, tramonto } = albaTramonto(giorno, D);
  if (ora < alba - 0.5) return "notte";
  if (ora < alba + 0.5) return "alba";
  if (ora < tramonto - D.rientroOreFisse) return "giorno";
  if (ora < tramonto) return "rientro";
  if (ora < tramonto + 2) return "sera";
  return "notte";
}

/** Luce del cielo 0..1 (0 notte piena, 1 giorno), con crepuscolo lineare: solo per il disegno, non entra nel nucleo. */
export function luce(ora: number, giorno: number, D: GiornoDati): number {
  const { alba, tramonto } = albaTramonto(giorno, D), c = D.crepuscoloOre;
  if (ora <= alba - c || ora >= tramonto + c) return 0;
  if (ora < alba + c) return (ora - (alba - c)) / (2 * c);
  if (ora > tramonto - c) return ((tramonto + c) - ora) / (2 * c);
  return 1;
}

/**
 * Ore di lavoro di una giornata in quel giorno dell'anno: luce meno le pause, entro i limiti.
 * D'inverno si lavora meno perché fa buio prima. Media sui giorni del passo (giorno..giorno+giorni-1).
 */
export function oreLavoro(giorno: number, giorni: number, D: GiornoDati): number {
  let s = 0;
  for (let k = 0; k < giorni; k++) {
    const l = oreDiLuce((giorno + k) % 365, D.latitudine) - D.lavoro.pauseOre;
    s += Math.max(D.lavoro.minOre, Math.min(D.lavoro.maxOre, l));
  }
  return giorni > 0 ? s / giorni : D.lavoro.maxOre;
}

/**
 * Moltiplicatore del lavoro del passo per la luce: ore di lavoro del passo diviso la media dell'anno.
 * La media dell'anno resta 1 (il bilanciamento non cambia nel complesso): d'estate si fa di più, d'inverno di meno.
 */
export function fattoreLuce(giorno: number, giorni: number, D: GiornoDati): number {
  return oreLavoro(giorno, giorni, D) / oreLavoro(0, 365, D);
}
