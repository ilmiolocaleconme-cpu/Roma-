/**
 * Disposizione delle cataste adattata al terreno.
 *
 * Non usa rettangoli fissi. Per ogni orientamento candidato dell'area (ogni 15°) genera le file
 * di tronchi, le fa passare per il solver di appoggio e sceglie l'orientamento che accetta più
 * posizioni. Le file sono parallele o trasversali alla pendenza a seconda di come scelgono i conti.
 * I corridoi di passaggio (per lavoratori, rampe, manovra) sono file saltate ogni `corridoioOgni`.
 * Gli interdetti (rampe, passaggi, zone di montaggio) escludono ogni tronco che li tocca.
 * Non genera nulla se nessun orientamento permette una posizione stabile.
 */
import { posaTronco, type OpzioniPosa } from "./posaTronco";
import { type Slot } from "./deposito";
import { type Area, type SuperficieAppoggio, puntoArea, inArea } from "./appoggio";
import { type TroncoPosato, terraCon } from "./deposito";

export interface Regole {
  /** lunghezza del materiale lungo l'asse (m) */
  lunghezza: number;
  /** diametro del materiale (m); per materiali squadrati, la dimensione in sezione */
  diametro: number;
  /** distanza minima fra tronchi della stessa fila (m) */
  intervallo?: number;
  /** ogni quante file lasciare un corridoio di passaggio (0 = nessuno) */
  corridoioOgni?: number;
  /** larghezza minima del corridoio (m) */
  corridoioM?: number;
  /** aree da non occupare */
  interdetti?: Area[];
  /** livello della catasta (0 = primo strato, 1 = sopra, ...): sfasa le file di mezzo passo */
  livello?: number;
  /** se dato, usa solo questo orientamento (rad) invece di scegliere dal terreno */
  angoloFisso?: number;
}

export interface Disposizione { ang: number; slot: Slot[]; scartati: number }

const OPZ: OpzioniPosa = { cerca: false, lato: 0, lungo: 0.4, imbardata: 0.2 };

function generaPer(s: SuperficieAppoggio, r: Area, reg: Regole, ang: number, sotto: TroncoPosato[]): { slot: Slot[]; buoni: boolean[]; ok: number; tot: number } {
  const R = reg.diametro / 2, passo = reg.diametro * 1.05;
  const mezzo = (reg.livello ?? 0) % 2 === 1 ? passo / 2 : 0;
  const skip = reg.corridoioOgni && reg.corridoioM ? Math.ceil(reg.corridoioM / passo) : 0;
  const intervallo = reg.intervallo ?? 0.1;
  const terra = terraCon(s.quota, sotto);
  const rad = { ...r, ang };
  const slot: Slot[] = [], buoni: boolean[] = [];
  let ok = 0, tot = 0, riga = 0;
  for (let v = -r.b + R + mezzo; v <= r.b - R + 1e-9; v += passo, riga++) {
    if (reg.corridoioOgni && skip && riga > 0 && riga % reg.corridoioOgni === 0) { v += passo * (skip - 1); continue; }
    for (let u = -r.a + reg.lunghezza / 2; u + reg.lunghezza / 2 <= r.a + 1e-9; u += reg.lunghezza + intervallo) {
      const A = puntoArea(rad, u - reg.lunghezza / 2, v), B = puntoArea(rad, u + reg.lunghezza / 2, v);
      // un tronco che tocca un interdetto è escluso intero
      const toccaInt = (reg.interdetti ?? []).some((q) => {
        for (let k = 0; k <= 8; k++) {
          const t = k / 8, x = A[0] + (B[0] - A[0]) * t, z = A[1] + (B[1] - A[1]) * t;
          if (inArea(q, x, z)) return true;
        }
        return false;
      });
      if (toccaInt) continue;
      tot++;
      const e = posaTronco(terra, A, B, R, OPZ);
      if (e.accettato) ok++;
      slot.push({ A, B }); buoni.push(e.accettato);
    }
  }
  return { slot, buoni, ok, tot };
}

/**
 * Sceglie l'orientamento migliore e restituisce gli slot. I tronchi restano in ordine: prima quelli
 * accettati dal solver, poi gli altri (che `sistema` rifiuterà di nuovo). Vuoto = nessuno spazio stabile.
 */
export function generaDisposizione(s: SuperficieAppoggio, r: Area, reg: Regole, sotto: TroncoPosato[] = []): Disposizione {
  let best: { ang: number; slot: Slot[]; buoni: boolean[]; ok: number; tot: number } | null = null;
  const angoli = reg.angoloFisso !== undefined ? [reg.angoloFisso] : Array.from({ length: 12 }, (_, k) => (k * 15 * Math.PI) / 180);
  for (const ang of angoli) {
    const c = generaPer(s, r, reg, ang, sotto);
    if (!best || c.ok > best.ok) best = { ang, ...c };
  }
  if (!best || best.ok === 0) return { ang: best?.ang ?? 0, slot: [], scartati: best?.tot ?? 0 };
  // ordina: accettati per primi, così il riempimento parte dalle posizioni buone
  const ord = best.slot.map((_sl, i) => i).sort((p, q) => Number(best!.buoni[q]) - Number(best!.buoni[p]) || p - q);
  const slot = ord.map((i) => best!.slot[i]);
  return { ang: best.ang, slot, scartati: best.tot - best.ok };
}

