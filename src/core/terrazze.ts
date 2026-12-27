// Il lavoro cambia il terreno (richiesta utente 2026-12-26: «ogni lavoro si fa terraforming»).
// Campi e orti in pendenza diventano terrazzi bassi lungo la curva di livello: l'aratro tira la terra a valle e il ciglio la ferma.
// Edifici: attorno allo spiano la terra tolta e quella riportata fanno una scarpa, non un gradino.
// Funzioni pure, solo interi. Il terrazzo si calcola sempre dalla quota di partenza e si fa una volta sola per cella:
// niente stato in più da salvare. Terra tolta e terra messa si pareggiano. Numeri [Ipotesi].

/** dislivello fra due terrazzi, parte in piano (su 10), ritocco massimo per cella (cm): sotto i 30 il campo resta «non scavato» (area.ts) */
export const GRADINO_CM = 60, PIANO_DECIMI = 8, RITOCCO_MAX_CM = 28;
/** sotto questa salita su 12 m (cm) il campo è già in piano */
export const SALITA_MIN_CM = 50;
/** scarpa attorno agli edifici: quanto sale per cella da 2 m (cm) e quante celle si toccano al massimo */
export const SCARPA_CM = 90, SCARPA_CELLE = 5;

/** quota della cella dopo la terrazzatura, a partire dal terreno com'era */
export function quotaTerrazzo(base: ArrayLike<number>, i: number, S: number): number {
  const x = i % S, y = Math.floor(i / S);
  if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) return base[i];
  const dx = base[i + 3] - base[i - 3], dy = base[i + 3 * S] - base[i - 3 * S];
  if (dx * dx + dy * dy < SALITA_MIN_CM * SALITA_MIN_CM) return base[i];
  let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += base[i + b * S + a]; // senza la rugosità di pochi cm
  const h = Math.floor(s / 9), giu = Math.floor(h / GRADINO_CM) * GRADINO_CM, f = h - giu, piano = (GRADINO_CM * PIANO_DECIMI) / 10;
  // piano fino al ciglio, poi il ciglio sale; la media delle quote resta quella di prima
  const q = giu + piano / 2 + (f <= piano ? 0 : Math.floor(((f - piano) * GRADINO_CM) / (GRADINO_CM - piano)));
  return Math.max(base[i] - RITOCCO_MAX_CM, Math.min(base[i] + RITOCCO_MAX_CM, q));
}

/** Scarpa attorno a un rettangolo spianato a quota `q`: [cella, quota nuova]. `libera` = cella che si può toccare. */
export function scarpa(im: { x0: number; y0: number; w: number; h: number }, q: number, H: ArrayLike<number>, S: number, libera: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = [], R = SCARPA_CELLE;
  for (let y = Math.max(0, im.y0 - R); y < Math.min(S, im.y0 + im.h + R); y++) for (let x = Math.max(0, im.x0 - R); x < Math.min(S, im.x0 + im.w + R); x++) {
    const d = Math.max(im.x0 - x, x - (im.x0 + im.w - 1), im.y0 - y, y - (im.y0 + im.h - 1)); if (d <= 0 || d > R) continue;
    const i = y * S + x; if (!libera(i)) continue;
    // la prima fila resta in piano: ci si gira attorno
    const v = Math.max(q - (d - 1) * SCARPA_CM - 10, Math.min(q + (d - 1) * SCARPA_CM + 10, H[i]));
    if (v !== H[i]) out.push([i, v]);
  }
  return out;
}
