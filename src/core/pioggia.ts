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
