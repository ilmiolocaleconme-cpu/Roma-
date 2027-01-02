/**
 * Quando ricostruire la navmesh degli abitanti.
 *
 * - "no":     niente da fare (il terreno è pulito, oppure non è cambiato il passo dell'economia)
 * - "passo":  il terreno è cambiato e l'economia è passata al passo nuovo: si ricostruisce ora
 * - "subito": un ponte è stato messo o tolto: si ricostruisce senza aspettare il passo
 *
 * Funzione pura: il worker la chiama a ogni tick, i test la verificano senza worker.
 */
export type DecisioneNav = "no" | "passo" | "subito";

export interface StatoNav {
  /** il terreno (o un ponte) è cambiato dall'ultima costruzione */
  sporca: boolean;
  /** un ponte è stato messo o tolto dall'ultima costruzione */
  pontiCambiati: boolean;
  /** economia.passo adesso */
  passoAttuale: number;
  /** economia.passo quando è stata costruita l'ultima navmesh; null se mai costruita */
  passoUltimo: number | null;
}

export function decidiRicostruzioneNav(s: StatoNav): DecisioneNav {
  if (!s.sporca) return "no";
  if (s.pontiCambiati) return "subito";
  if (s.passoUltimo === null || s.passoAttuale !== s.passoUltimo) return "passo";
  return "no";
}
