// Variazione di colore della vegetazione a grande scala, condivisa da terreno ed erba:
// lo stesso punto del mondo ha la stessa "macchia" (prato più secco o più verde) sotto e sopra,
// così i ciuffi si fondono con il suolo invece di staccarsene. Solo aspetto: nessuna regola qui.

function h2(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valore(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** 0 = prato secco e chiaro, 1 = prato fitto e verde scuro; due scale (~70 m e ~18 m), coordinate in metri */
export function seccoVerde(xM: number, zM: number): number {
  return Math.min(1, Math.max(0, valore(xM / 70, zM / 70) * 0.7 + valore(xM / 18 + 31.7, zM / 18 - 11.3) * 0.3));
}

/** tinta da moltiplicare al colore del prato: secco = paglierino, verde = più scuro e saturo */
export function tintaPrato(f: number, out: [number, number, number]): [number, number, number] {
  out[0] = 1.12 - 0.3 * f; out[1] = 1.04 - 0.14 * f; out[2] = 0.98 - 0.26 * f;
  return out;
}

/** tinta di stagione per prato ed erba (giorno dell'anno, 0 = 1 gennaio): erba mediterranea, secca d'estate */
export function tintaStagione(giorno: number): [number, number, number] {
  const g = ((giorno % 365) + 365) % 365;
  // punti dell'anno: inverno spento, primavera piena, fine giugno ingiallisce, agosto paglia, ottobre rinverdisce
  const P: [number, [number, number, number]][] = [
    [0, [0.86, 0.9, 0.78]], [75, [0.95, 1.08, 0.85]], [125, [1, 1.1, 0.85]], [170, [1.08, 1.0, 0.78]],
    [215, [1.3, 1.02, 0.62]], [260, [1.22, 0.98, 0.64]], [300, [0.98, 1.02, 0.8]], [365, [0.86, 0.9, 0.78]],
  ];
  for (let i = 1; i < P.length; i++)
    if (g <= P[i][0]) {
      const [g0, a] = P[i - 1], [g1, b] = P[i], t = (g - g0) / (g1 - g0);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  return P[0][1];
}
