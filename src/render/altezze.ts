// Le tre altezze della vista (richiesta utente 2026-12-23): lontano, medio, vicino.
// Sono punti di arrivo comodi, non scatti: pizzicando si passa da una all'altra senza salti, e l'inclinazione segue la
// distanza (radente da vicino, più dall'alto da lontano) finché il giocatore non la cambia a mano. Numeri [Ipotesi].
export type Altezza = "lontano" | "medio" | "vicino";
export const ALTEZZE: Record<Altezza, { dist: number; pitch: number }> = {
  lontano: { dist: 2300, pitch: 0.5 },
  medio: { dist: 420, pitch: 0.48 },
  vicino: { dist: 26, pitch: 0.2 },
};
export const DIST_MIN = 10, DIST_MAX = 3500;

/** inclinazione naturale a una distanza: interpolata fra le tre altezze sul logaritmo della distanza */
export function inclinazione(dist: number): number {
  const { vicino: v, medio: m, lontano: l } = ALTEZZE;
  const t = (a: number, b: number) => Math.min(1, Math.max(0, Math.log(dist / a) / Math.log(b / a)));
  return dist <= m.dist ? v.pitch + (m.pitch - v.pitch) * t(v.dist, m.dist) : m.pitch + (l.pitch - m.pitch) * t(m.dist, l.dist);
}

/** in quale altezza ci si trova: il confine è a metà strada (in proporzione) fra due punti di arrivo */
export function altezzaDi(dist: number): Altezza {
  if (dist < Math.sqrt(ALTEZZE.vicino.dist * ALTEZZE.medio.dist)) return "vicino";
  return dist < Math.sqrt(ALTEZZE.medio.dist * ALTEZZE.lontano.dist) ? "medio" : "lontano";
}
