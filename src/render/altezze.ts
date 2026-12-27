// Le altezze della vista (richieste utente 2026-12-23 e 2026-12-24): lontanissimo (tutto da Roma a Veio), lontano, medio, vicino.
// Sono punti di arrivo comodi, non scatti: pizzicando si passa da una all'altra senza salti, e l'inclinazione segue la
// distanza (radente da vicino, più dall'alto da lontano) finché il giocatore non la cambia a mano. Numeri [Ipotesi].
export type Altezza = "lontanissimo" | "lontano" | "medio" | "vicino";
export const ALTEZZE: Record<Altezza, { dist: number; pitch: number }> = {
  lontanissimo: { dist: 19000, pitch: 1.15 }, // la distanza vera dipende dalla forma dello schermo: vedi inquadraRegione
  lontano: { dist: 2300, pitch: 0.42 },
  medio: { dist: 420, pitch: 0.36 },
  vicino: { dist: 26, pitch: 0.2 },
};
export const DIST_MIN = 10, DIST_MAX = 120000;

/** inclinazione naturale a una distanza: interpolata fra le altezze sul logaritmo della distanza */
export function inclinazione(dist: number): number {
  const { vicino: v, medio: m, lontano: l, lontanissimo: r } = ALTEZZE;
  const fra = (a: { dist: number; pitch: number }, b: typeof a) => a.pitch + (b.pitch - a.pitch) * Math.min(1, Math.max(0, Math.log(dist / a.dist) / Math.log(b.dist / a.dist)));
  return dist <= m.dist ? fra(v, m) : dist <= l.dist ? fra(m, l) : fra(l, r);
}

/** in quale altezza ci si trova: il confine è a metà strada (in proporzione) fra due punti di arrivo */
export function altezzaDi(dist: number): Altezza {
  if (dist < Math.sqrt(ALTEZZE.vicino.dist * ALTEZZE.medio.dist)) return "vicino";
  if (dist < Math.sqrt(ALTEZZE.medio.dist * ALTEZZE.lontano.dist)) return "medio";
  return dist < Math.sqrt(ALTEZZE.lontano.dist * ALTEZZE.lontanissimo.dist) ? "lontano" : "lontanissimo";
}

/** dove guardare per avere Roma in basso e Veio in alto, col nord in su: con lo schermo stretto ci si allontana di più */
export function inquadraRegione(aspetto: number): { x: number; z: number; yaw: number; dist: number } {
  const larga = 7000 / (0.466 * aspetto); // 0,466 = tangente di mezzo campo visivo verticale (50 gradi)
  return { x: aspetto < 1 ? -2300 : -4600, z: aspetto < 1 ? -9000 : -7300, yaw: Math.PI, dist: Math.min(38000, Math.max(ALTEZZE.lontanissimo.dist, larga)) };
}

/** tutto il territorio: dal mare alle miniere. In piedi si guarda verso nord-ovest, così Roma sta in basso e la Tolfa in alto */
export function inquadraTutto(aspetto: number): { x: number; z: number; yaw: number; dist: number } {
  return aspetto < 1 ? { x: -20500, z: -13800, yaw: Math.atan2(-48.5, -30), dist: Math.min(110000, 19000 / (0.466 * aspetto)) } : { x: -25500, z: -9000, yaw: Math.PI, dist: Math.min(110000, Math.max(62000, 34000 / (0.466 * aspetto))) };
}

