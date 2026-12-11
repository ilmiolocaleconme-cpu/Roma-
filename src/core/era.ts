// Dati dell'era: nessuna regola scritta fissa nel codice. Nella fase 0 serve solo il calendario.
export interface EraData {
  id: string;
  nome: string;
  annoInizio: number; // negativo = a.C.
  tickPerSecondo: number;
  tickPerGiorno: number; // 1 anno = 1,5 ore reali => ~15 s per giorno
  giorniPerAnno: number;
}

export const ETA_REGIA: EraData = {
  id: "eta_regia",
  nome: "Età regia",
  annoInizio: -753,
  tickPerSecondo: 10,
  tickPerGiorno: 148, // 54.000 tick per anno (1,5 h a 10 tick/s) / 365 giorni
  giorniPerAnno: 365,
};
