// Abitanti come persone singole, ricavate dalle famiglie aggregate dell'economia.
// Funzione pura: dice chi c'è, di che tipo è e in quale posto lavora (o se sta al villaggio).
// Dove si trova ogni persona lo decide la folla (src/sim), che segue queste assegnazioni.
import { Economia, Fase, idPersona } from "./economy";

export const TIPO_UOMO = 0, TIPO_DONNA = 1, TIPO_ANZIANO = 2, TIPO_BAMBINO = 3;

export interface Abitante {
  id: number; famiglia: number; tipo: number;
  /** posto in cui lavora in questa giornata (0 = nessuno) */
  posto: number;
  /** fase del lavoro nel posto (null = non c'è lavoro da fare lì in questa giornata) */
  fase: Fase | null;
  /** gestione diretta: deciso dal giocatore (posto, oppure tenuto al villaggio) */
  diretto: boolean;
  /** ripara la capanna della sua famiglia */
  ripara?: boolean;
}

/** Elenco in ordine stabile (famiglia, tipo, indice). Ogni famiglia riempie i posti scelti con i suoi adulti, uomini prima. */
export function elencaAbitanti(e: Economia): Abitante[] {
  const out: Abitante[] = [];
  const fase = new Map(e.fasi.map((x) => [x.posto, x.fase]));
  const auto = new Map<number, { posto: number; n: number }[]>();
  for (const a of e.assegnati) { const l = auto.get(a.famiglia) ?? []; l.push({ posto: a.posto, n: a.n }); auto.set(a.famiglia, l); }
  for (const f of e.famiglie) {
    const adulti: Abitante[] = [];
    const conta: [number, number][] = [[TIPO_UOMO, f.uomini], [TIPO_DONNA, f.donne], [TIPO_ANZIANO, f.anziani], [TIPO_BAMBINO, f.bambini]];
    for (const [tipo, n] of conta)
      for (let k = 0; k < Math.min(n, 64); k++) {
        const id = idPersona(f.id, tipo, k), d = e.diretti.get(id);
        const ab: Abitante = { id, famiglia: f.id, tipo, posto: 0, fase: null, diretto: false };
        if (tipo <= TIPO_DONNA) {
          if (d !== undefined) { ab.diretto = true; ab.posto = d; ab.fase = d > 0 ? fase.get(d) ?? null : null; }
          else adulti.push(ab);
        }
        out.push(ab);
      }
    let i = 0;
    for (const { posto, n } of auto.get(f.id) ?? [])
      for (let k = 0; k < n && i < adulti.length; k++, i++) { adulti[i].posto = posto; adulti[i].fase = fase.get(posto) ?? null; }
    for (let k = e.riparatori.get(f.id) ?? 0; k > 0 && i < adulti.length; k--, i++) adulti[i].ripara = true;
  }
  return out;
}
