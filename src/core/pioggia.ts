// Pioggia (richiesta utente 2026-12-27). Il tempo di ogni giorno esce dal seme della partita e dal numero del giorno, senza memoria:
// non c'è niente da salvare e una partita ricaricata ha lo stesso cielo. Solo interi.
// Medie di Roma: circa 800 mm l'anno, autunno piovoso ed estate asciutta [Probabile: clima di oggi, usato anche per il 753 a.C.].

export interface PioggiaDati {
  /** mm caduti in un mese medio e giorni in cui piove, gennaio..dicembre */
  mmMese: number[]; giorniMese: number[];
  /** acqua che scorre dai bordi dentro uno scavo: decimi di pioggia in più per cella [Ipotesi] */
  scoloDecimi: number;
  /** quanto beve il suolo (mm al giorno), nell'ordine di SOIL: tufo, argilla, alluvionale, fango, sabbia [Ipotesi, accorciate per il gioco] */
  assorbeMmGiorno: number[];
}

function caso(seme: number, giorno: number, k: number): number { // 0..999
  let h = Math.imul(seme ^ 0x9e3779b9, 374761393) ^ Math.imul(giorno | 0, 668265263) ^ Math.imul(k, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) % 1000;
}
/** mese (0-11) di un giorno contato dal 1 gennaio dell'anno di inizio */
const meseDi = (giorno: number, perAnno: number) => Math.min(11, Math.floor(((((giorno % perAnno) + perAnno) % perAnno) * 12) / perAnno));

/** mm di pioggia nel giorno assoluto */
export function pioggiaDelGiorno(D: PioggiaDati, seme: number, giorno: number, perAnno: number): number {
  const m = meseDi(giorno, perAnno), g = D.giorniMese[m];
  // la pioggia viene a gruppi: metà della probabilità la decide il blocco di tre giorni
  const p = Math.floor((g * 1000 * 12) / perAnno), blocco = caso(seme, Math.floor(giorno / 3), 1) < 500, soglia = blocco ? Math.min(1000, Math.floor((p * 16) / 10)) : Math.floor((p * 4) / 10);
  if (caso(seme, giorno, 2) >= soglia) return 0;
  const c = caso(seme, giorno, 3), forza = 30 + Math.floor((c * c * 210) / 1000000); // tante piogge deboli, pochi temporali: media 100 su 100
  return Math.max(1, Math.floor((D.mmMese[m] * forza) / (g * 100)));
}
/** portata dei ruscelli in % di quella del mese: si gonfiano nei giorni dopo la pioggia e poi calano */
export function gonfioRuscelli(D: PioggiaDati, seme: number, giorno: number, perAnno: number): number {
  let u = 0; for (let k = 0; k < 4; k++) u += pioggiaDelGiorno(D, seme, giorno - k, perAnno) * (4 - k);
  return Math.min(220, 65 + Math.floor((u * 16) / 10));
}

// ---------- cielo (richiesta utente 2026-12-28): nuvole, fulmini e luna escono anche loro da seme e giorno. Per ora solo da vedere: nessuna regola li usa ----------

/** mm al giorno da cui c'è il temporale [Ipotesi: circa 15 giorni l'anno] */
export const TEMPORALE_MM = 14;
/** quanto è coperto il cielo nel giorno, 0..100 */
export function nuvoleDelGiorno(D: PioggiaDati, seme: number, giorno: number, perAnno: number): number {
  const mm = pioggiaDelGiorno(D, seme, giorno, perAnno); if (mm > 0) return Math.min(100, 78 + mm);
  const vicino = pioggiaDelGiorno(D, seme, giorno - 1, perAnno) + pioggiaDelGiorno(D, seme, giorno + 1, perAnno) > 0;
  return (vicino ? 35 : 5) + Math.floor((caso(seme, giorno, 5) * (18 + 2 * D.giorniMese[meseDi(giorno, perAnno)])) / 1000);
}
export interface Fulmine { /** tick dentro il giorno */ t: number; /** dove cade, millesimi del lato della mappa */ x: number; y: number }
/** i fulmini di un giorno di temporale, in ordine di tempo; mai due a meno di 16 tick (1,6 secondi: niente lampeggio fitto) */
export function fulminiDelGiorno(D: PioggiaDati, seme: number, giorno: number, perAnno: number, tick: number): Fulmine[] {
  const mm = pioggiaDelGiorno(D, seme, giorno, perAnno); if (mm < TEMPORALE_MM) return [];
  const n = Math.min(10, 3 + Math.floor((mm - TEMPORALE_MM) / 2)), passo = Math.floor(tick / n);
  return Array.from({ length: n }, (_, k) => ({ t: k * passo + Math.floor((caso(seme, giorno, 20 + k * 3) * Math.max(1, passo - 16)) / 1000), x: caso(seme, giorno, 21 + k * 3), y: caso(seme, giorno, 22 + k * 3) }));
}
/** fase della luna, 0..1: 0 nuova, 0,5 piena. Mese di 29,53 giorni; quale notte è piena nel 753 a.C. è una scelta [Ipotesi] */
export function faseLuna(giorno: number): number { const f = ((giorno - 95) / 29.53 + 0.5) % 1; return f < 0 ? f + 1 : f; }
