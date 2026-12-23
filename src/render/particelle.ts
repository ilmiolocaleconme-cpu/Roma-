// Appezzamenti dentro i campi: solo aspetto, nessuna regola di gioco.
// Un campo grande si legge come un mosaico di strisce di famiglia, con una fascia d'erba fra l'una e l'altra.
// Misure e disposizione sono [Ipotesi]: la terra di ogni famiglia sta nel nucleo come quantità (src/core/terra.ts), non
// come posizione. La stessa formula serve allo shader del terreno e alle piante (campi.ts): un test controlla che coincidano.
export const LUNGA_M = 52, LARGA_M = 31;
/** mezza larghezza della fascia d'erba fra due appezzamenti (m) */
export const CIGLIO_M = 0.9;

/** lungo = metri lungo il solco, tra = metri di traverso. bordo = distanza dal ciglio più vicino, tinta 0..1 */
export function appezzamento(lungo: number, tra: number): { bordo: number; tinta: number } {
  tra += 1.8 * Math.sin(lungo / 41) + 0.9 * Math.sin(lungo / 17); // cigli un po' storti, tracciati a occhio e non a squadra
  const r = Math.floor(tra / LARGA_M), u = lungo + fr(r * 0.381966) * LUNGA_M, c = Math.floor(u / LUNGA_M);
  const a = u - c * LUNGA_M, b = tra - r * LARGA_M;
  const sin = unito(r, c), des = unito(r, c + 1); // senza ciglio verso il vicino: due appezzamenti di uno
  return { bordo: Math.min(sin ? 99 : a, des ? 99 : LUNGA_M - a, b, LARGA_M - b), tinta: fr(r * 0.618034 + (c - (sin ? 1 : 0)) * 0.414214) };
}
/** l'appezzamento c è un tutt'uno con c - 1? Circa uno su quattro: le strisce non sono mattoni tutti uguali */
const meta = (r: number, c: number) => fr(r * 0.754878 + c * 0.569840) < 0.38;
const unito = (r: number, c: number) => meta(r, c) && !meta(r, c - 1);
const fr = (v: number) => v - Math.floor(v);

export const GLSL_APPEZZAMENTO = /* glsl */ `
bool apMeta(float r, float c) { return fract(r * 0.754878 + c * 0.569840) < 0.38; }
vec2 appezzamento(float lungo, float tra) {
  tra += 1.8 * sin(lungo / 41.0) + 0.9 * sin(lungo / 17.0);
  float r = floor(tra / ${LARGA_M.toFixed(1)}), u = lungo + fract(r * 0.381966) * ${LUNGA_M.toFixed(1)}, c = floor(u / ${LUNGA_M.toFixed(1)});
  float a = u - c * ${LUNGA_M.toFixed(1)}, b = tra - r * ${LARGA_M.toFixed(1)};
  bool sin_ = apMeta(r, c) && !apMeta(r, c - 1.0), des = apMeta(r, c + 1.0) && !apMeta(r, c);
  return vec2(min(min(sin_ ? 99.0 : a, des ? 99.0 : ${LUNGA_M.toFixed(1)} - a), min(b, ${LARGA_M.toFixed(1)} - b)), fract(r * 0.618034 + (sin_ ? c - 1.0 : c) * 0.414214));
}`;
