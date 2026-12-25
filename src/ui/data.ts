/** giorno dell'anno (1..365) → "21 apr" */
export function dataDelGiorno(g: number): string {
  const L = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], M = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
  let d = g, m = 0;
  while (m < 11 && d > L[m]) { d -= L[m]; m++; }
  return `${d} ${M[m]}`;
}
