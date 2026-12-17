// Coda di eventi ordinata per tempo di gioco (giorni), poi per identificativo: due eventi nello stesso giorno
// si risolvono sempre nello stesso ordine (determinismo). Ogni evento esce dalla coda una sola volta; la coda
// è parte del salvataggio, quindi dopo un caricamento nessun evento si ripete o si perde.
export interface Evento<T = unknown> { t: number; id: number; dati: T }

export class Coda<T = unknown> {
  heap: Evento<T>[] = [];
  prossimoId = 1;

  metti(t: number, dati: T): number {
    const e: Evento<T> = { t, id: this.prossimoId++, dati };
    const h = this.heap;
    h.push(e);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!prima(h[i], h[p])) break;
      [h[i], h[p]] = [h[p], h[i]];
      i = p;
    }
    return e.id;
  }

  /** Il primo evento se cade entro il tempo dato (compreso), tolto dalla coda; altrimenti undefined. */
  prendiEntro(t: number): Evento<T> | undefined {
    const h = this.heap;
    if (!h.length || h[0].t > t) return undefined;
    const top = h[0], last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && prima(h[l], h[m])) m = l;
        if (r < h.length && prima(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }

  get lunghezza() { return this.heap.length; }
}

const prima = (a: Evento, b: Evento) => a.t < b.t || (a.t === b.t && a.id < b.id);
