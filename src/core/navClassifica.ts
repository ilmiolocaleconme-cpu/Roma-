/**
 * Classificazione delle modifiche del terreno rispetto alla percorribilità della navmesh.
 *
 * Lavora su una finestra di celle prima e dopo la modifica (quote in cm, griglia di lato cellaCm).
 * Un lato fra due celle vicine è bloccato se il dislivello supera `salitaMaxCm`
 * oppure se la pendenza (dislivello / lato) supera `pendenzaMax`.
 *
 * Tipi (in ordine di precedenza):
 *  - ostacolo:  un lato percorribile diventa bloccato per dislivello (scavo, muro, fossato);
 *  - pendenza:  un lato diventa bloccato per pendenza soltanto;
 *  - apertura:  un lato bloccato diventa percorribile (riporto, taglio di una scarpata);
 *  - invariato.
 * Urgente = un percorso può diventare immediatamente invalido (ostacolo o pendenza nuova).
 *
 * Funzione pura: non tocca la navmesh.
 */
export interface Finestra { dimensione: number; prima: ArrayLike<number>; dopo: ArrayLike<number> }
export interface ParametriNav { cellaCm: number; salitaMaxCm: number; pendenzaMax: number }
export type TipoModifica = "ostacolo" | "apertura" | "pendenza" | "invariato";
export interface Esito { tipo: TipoModifica; lati: number; urgente: boolean }

/** per ogni lato (destra e sotto) della griglia: dislivello e causa del blocco (0 libero, 1 dislivello, 2 pendenza) */
function lati(H: ArrayLike<number>, n: number, p: ParametriNav): Uint8Array {
  const causa = new Uint8Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    for (const [di, dj, k] of [[1, 0, 0], [0, 1, 1]] as const) {
      const i2 = i + di, j2 = j + dj; if (i2 >= n || j2 >= n) continue;
      const dh = Math.abs(H[j2 * n + i2] - H[j * n + i]);
      causa[(j * n + i) * 2 + k] = dh > p.salitaMaxCm ? 1 : dh / p.cellaCm > p.pendenzaMax ? 2 : 0;
    }
  }
  return causa;
}

export function classificaModifica(f: Finestra, p: ParametriNav): Esito {
  const n = f.dimensione;
  const a = lati(f.prima, n, p), b = lati(f.dopo, n, p);
  let ostacoli = 0, pendenze = 0, aperture = 0;
  for (let c = 0; c < a.length; c++) {
    if (a[c] === b[c]) continue;
    if (a[c] === 0 && b[c] === 1) ostacoli++;
    else if (a[c] === 0 && b[c] === 2) pendenze++;
    else if (a[c] !== 0 && b[c] === 0) aperture++;
    else if (b[c] === 1) ostacoli++; // da pendenza a dislivello: peggiora
    else if (b[c] === 2) pendenze++;
    else aperture++;
  }
  const lati_ = ostacoli + pendenze + aperture;
  if (lati_ === 0) return { tipo: "invariato", lati: 0, urgente: false };
  if (ostacoli > 0) return { tipo: "ostacolo", lati: ostacoli, urgente: true };
  if (pendenze > 0) return { tipo: "pendenza", lati: pendenze, urgente: true };
  return { tipo: "apertura", lati: aperture, urgente: false };
}
