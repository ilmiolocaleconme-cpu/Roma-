// Quota e pendenza della superficie del terreno: l'unica formula, per la simulazione e per il disegno.
//
// Il terreno disegnato (src/render/terrain.ts, `build` e `indexFor`) è fatto di due triangoli per cella, coi vertici nei
// centri delle celle della griglia: (0,0) (1,0) (0,1) e (1,0) (1,1) (0,1). La diagonale va da (1,0) a (0,1). Qui si legge
// proprio quella superficie: né la cella più vicina (gradini fino a due metri sui pendii) né la media bilineare, che non
// coincide coi triangoli. Nei centri delle celle il valore è quello della griglia.
//
// Funzioni pure e senza origine fissa: ricevono la griglia, quindi valgono per qualunque riquadro del mondo.
// Coordinate in celle (numero intero = centro della cella), x verso est, y verso nord. Chi cambia la diagonale o i vertici del
// terreno disegnato cambia anche qui: lo controlla tests/superficie_geometria.test.ts.

export interface GrigliaQuote {
  /** celle per lato */
  size: number;
  /** lato della cella (cm) */
  cellCm: number;
  /** quote nei centri delle celle (cm), riga per riga da sud */
  height: ArrayLike<number>;
}

/** Quota (m) della superficie disegnata nel punto (gx, gy). Oltre l'ultimo vertice il terreno resta piatto, come nel disegno. */
export function quotaSuperficie(g: GrigliaQuote, gx: number, gy: number): number {
  const S = g.size, H = g.height, F = S - 1;
  const x = gx <= 0 ? 0 : gx >= F ? F : gx, y = gy <= 0 ? 0 : gy >= F ? F : gy;
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const o = j * S + i, dx = i < F ? 1 : 0, dy = j < F ? S : 0;
  const b = H[o + dx], c = H[o + dy];
  if (u + v <= 1) { const a = H[o]; return (a + (b - a) * u + (c - a) * v) / 100; }
  const d = H[o + dx + dy]; return (d + (c - d) * (1 - u) + (b - d) * (1 - v)) / 100;
}

/**
 * Normale (lunga 1) del triangolo disegnato nel punto (gx, gy), negli assi della scena: x = est, y = alto, z = sud.
 * È la faccia vera, non quella sfumata che il disegno usa per la luce.
 */
export function normaleSuperficie(g: GrigliaQuote, gx: number, gy: number): [number, number, number] {
  const S = g.size, H = g.height, F = S - 1, fuoriX = gx < 0 || gx > F, fuoriY = gy < 0 || gy > F;
  // sull'ultimo vertice vale il triangolo appena dentro
  const x = gx <= 0 ? 0 : gx >= F ? F : gx, y = gy <= 0 ? 0 : gy >= F ? F : gy;
  const i = Math.max(0, Math.min(F - 1, Math.floor(x))), j = Math.max(0, Math.min(F - 1, Math.floor(y))), sotto = x - i + (y - j) <= 1;
  const o = j * S + i, a = H[o], b = H[o + 1], c = H[o + S], d = H[o + S + 1];
  const est = fuoriX ? 0 : (sotto ? b - a : d - c) / g.cellCm, nord = fuoriY ? 0 : (sotto ? c - a : d - b) / g.cellCm; // salita per metro
  const l = Math.sqrt(est * est + 1 + nord * nord);
  return [-est / l, 1 / l, nord / l];
}
