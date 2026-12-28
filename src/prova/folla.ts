/** il punto (x, z a coppie, metri) con più vicini entro 14 m e meno alberi intorno (le chiome coprono la vista): lì si porta la vista per far vedere gente e animali */
export function folla(p: number[], alberi: (x: number, z: number) => number): { x: number; z: number } | null {
  let m = -Infinity, k = -1;
  for (let i = 0; i < p.length; i += 2) {
    let n = 0; for (let j = 0; j < p.length; j += 2) if ((p[i] - p[j]) ** 2 + (p[i + 1] - p[j + 1]) ** 2 < 196) n++;
    n = Math.min(n, 12) - 2 * alberi(p[i], p[i + 1]);
    if (n > m) { m = n; k = i; }
  }
  return k < 0 ? null : { x: p[k], z: p[k + 1] };
}
