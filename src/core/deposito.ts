/**
 * Depositi di tronchi: cataste che si costruiscono solo con appoggi accettati.
 *
 * Inventario, con questo invariante sempre vero: totale = posati + riserva + prelevati.
 *  - riserva: materiale disponibile ma non posato (in deposito o in attesa di sistemazione);
 *  - posati: tronchi che hanno superato i controlli e sono nella catasta;
 *  - prelevati: tronchi usciti dal deposito.
 * Un tronco che non trova posizione valida resta in riserva: non viene perso né sottratto.
 *
 * Funzione pura. Le posizioni sono "slot": estremi orizzontali A, B del tronco, in ordine di costruzione
 * (dal basso verso l'alto). Il terreno sotto ogni tronco è il terreno vero più i tronchi già posati.
 */
import { posaTronco, verificaPosa, type PosaTronco, type OpzioniPosa, type Punto3, TOLLERANZE } from "./posaTronco";

export type Terra = (x: number, z: number) => number;
export interface Slot { A: [number, number]; B: [number, number] }

export interface TroncoPosato { id: number; slot: number; p: Punto3; q: Punto3; R: number; esito: PosaTronco }

export interface Deposito {
  totale: number;
  posati: TroncoPosato[];
  riserva: number;
  prelevati: number;
}

export function nuovoDeposito(totale: number): Deposito {
  return { totale, posati: [], riserva: totale, prelevati: 0 };
}

/** conta: totale = posati + riserva + prelevati */
export function inventarioCoerente(d: Deposito): boolean {
  return d.posati.length + d.riserva + d.prelevati === d.totale && d.riserva >= 0;
}

/** il terreno vero più la cima dei tronchi posati (il tronco nuovo poggia anche sui tronchi sotto di lui) */
export function terraCon(terra: Terra, posati: TroncoPosato[]): Terra {
  return (X, Z) => {
    let h = terra(X, Z);
    for (const t of posati) h = Math.max(h, sopraTronco(t, X, Z));
    return h;
  };
}

/** quota della cima del tronco nel punto (X, Z), oppure -Infinity se il punto è fuori dal tronco */
/** tolleranza geometrica (m) con cui il bordo del tronco appartiene al corpo: un punto sul bordo è appoggio */
export const BORDO_CORPO = 1e-6;

export function sopraTronco(t: { p: Punto3; q: Punto3; R: number }, X: number, Z: number): number {
  const dx = t.q[0] - t.p[0], dz = t.q[2] - t.p[2], L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
  const s = ((X - t.p[0]) * dx + (Z - t.p[2]) * dz) / L2;
  // il bordo conta come corpo: senza questo, un punto esattamente sul bordo dipende dall'ultima cifra decimale
  if (s * L < -BORDO_CORPO || s * L > L + BORDO_CORPO) return -Infinity;
  const w = Math.hypot(X - (t.p[0] + s * dx), Z - (t.p[2] + s * dz));
  if (w > t.R + BORDO_CORPO) return -Infinity;
  return t.p[1] + s * (t.q[1] - t.p[1]) + Math.sqrt(t.R * t.R - w * w);
}

/**
 * Prova a posare tronchi dalla riserva negli slot liberi, nell'ordine dato.
 * Uno slot tentato e rifiutato resta libero: si può riprovare più tardi.
 */
export function sistema(d: Deposito, terra: Terra, slot: Slot[], R: number, opz: OpzioniPosa = {}, base = 0): Deposito {
  let { posati, riserva } = d;
  const occupati = new Set(posati.map((t) => t.slot));
  let prossimoId = posati.reduce((m, t) => Math.max(m, t.id), 0) + 1;
  for (let k = 0; k < slot.length && riserva > 0; k++) {
    if (occupati.has(base + k)) continue;
    const sotto = terraCon(terra, posati);
    const e = posaTronco(sotto, slot[k].A, slot[k].B, R, opz);
    if (!e.accettato) continue;
    posati = [...posati, { id: prossimoId++, slot: base + k, p: e.p, q: e.q, R, esito: e }];
    occupati.add(base + k);
    riserva--;
  }
  return { ...d, posati, riserva };
}

/** Controlla che ogni tronco regga con i tronchi che gli stanno sotto (in ordine di posa). Restituisce gli id dei tronchi che non reggono. */
export function verifica(posati: TroncoPosato[], terra: Terra, opz: OpzioniPosa = {}): number[] {
  const sbagliati: number[] = [];
  for (let i = 0; i < posati.length; i++) {
    const t = posati[i];
    const sotto = terraCon(terra, posati.slice(0, i));
    const e = verificaPosa(sotto, t.p, t.q, t.R, opz);
    if (!e.accettato) sbagliati.push(t.id);
  }
  return sbagliati;
}

/**
 * Preleva dalla cima un tronco, senza destabilizzare quelli che restano.
 * Prova i tronchi dal più alto in giù: il primo la cui rimozione non fa cadere nessun altro.
 * Nessun tronco rimosso se nessuno è prelevabile.
 */
export function preleva(d: Deposito, terra: Terra, opz: OpzioniPosa = {}): Deposito {
  const ordine = [...d.posati].map((t, i) => ({ t, i })).sort((a, b) => b.t.q[1] + b.t.p[1] - (a.t.q[1] + a.t.p[1]));
  for (const { t } of ordine) {
    const rimasti = d.posati.filter((x) => x.id !== t.id);
    if (verifica(rimasti, terra, opz).length === 0) return { ...d, posati: rimasti, prelevati: d.prelevati + 1 };
  }
  return d;
}

export { TOLLERANZE };

/**
 * Dopo una modifica del terreno: i tronchi che non reggono più tornano in riserva (non si perdono),
 * poi si riprova a posarli negli slot liberi. Restituisce il deposito e gli id dei tronchi tolti.
 */
export function aggiornaDopoTerreno(d: Deposito, terra: Terra, slot: Slot[], R: number, opz: OpzioniPosa = {}): { deposito: Deposito; tolti: number[] } {
  const tolti = verifica(d.posati, terra, opz);
  const tenuti = d.posati.filter((t) => !tolti.includes(t.id));
  const dopo = sistema({ ...d, posati: tenuti, riserva: d.riserva + tolti.length }, terra, slot, R, opz, 0);
  return { deposito: dopo, tolti };
}

/** Più cataste o depositi: si riempiono in ordine, ciascuno con i propri slot. Il materiale avanza finché c'è spazio. */
export function sistemaSiti(d: Deposito, terra: Terra, siti: { slot: Slot[]; R: number }[], opz: OpzioniPosa = {}): Deposito {
  let cur = d, base = 0;
  for (const sito of siti) { cur = sistema(cur, terra, sito.slot, sito.R, opz, base); base += sito.slot.length; }
  return cur;
}
