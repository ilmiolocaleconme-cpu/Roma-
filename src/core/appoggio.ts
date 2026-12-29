/**
 * Superfici di appoggio esplicite.
 *
 * Ogni deposito dichiara su quale superficie appoggia. Il terreno naturale si estende ovunque;
 * le superfici costruite (piano di cantiere, impalcato, struttura) valgono solo dentro la loro
 * impronta. Un deposito non cerca mai la quota del terreno sotto un impalcato: usa quella
 * dell'impalcato, oppure rifiuta l'area.
 */
export type TipoSuperficie = "naturale" | "piano_cantiere" | "impalcato" | "struttura";

export interface SuperficieAppoggio {
  tipo: TipoSuperficie;
  /** quota (m) della superficie in (x, z); -Infinity fuori dall'impronta */
  quota: (x: number, z: number) => number;
}

/** Area rettangolare orientata: centro, semilato lungo u (asse del tronco), semilato lungo v, angolo (rad). */
export interface Area { cx: number; cz: number; a: number; b: number; ang: number }

export function naturale(terra: (x: number, z: number) => number): SuperficieAppoggio {
  return { tipo: "naturale", quota: terra };
}

/** superficie costruita: quota solo dentro `dentro`, altrimenti -Infinity */
export function costruita(tipo: Exclude<TipoSuperficie, "naturale">, quota: (x: number, z: number) => number, dentro: (x: number, z: number) => boolean): SuperficieAppoggio {
  return { tipo, quota: (x, z) => (dentro(x, z) ? quota(x, z) : -Infinity) };
}

/** punto di un'area in coordinate di mondo, con (u, v) locali */
export function puntoArea(r: Area, u: number, v: number): [number, number] {
  const c = Math.cos(r.ang), s = Math.sin(r.ang);
  return [r.cx + c * u - s * v, r.cz + s * u + c * v];
}

/** vero se (x, z) cade nell'area */
export function inArea(r: Area, x: number, z: number): boolean {
  const dx = x - r.cx, dz = z - r.cz, c = Math.cos(r.ang), s = Math.sin(r.ang);
  const u = c * dx + s * dz, v = -s * dx + c * dz;
  return Math.abs(u) <= r.a && Math.abs(v) <= r.b;
}

/**
 * Controllo di copertura: la superficie deve avere una quota finita in ogni punto dell'area,
 * altrimenti l'area non è un deposito valido (un impalcato non copre tutta la piazzola, per esempio).
 */
export function copre(s: SuperficieAppoggio, r: Area, passo = 0.5): boolean {
  for (let u = -r.a; u <= r.a + 1e-9; u += passo) for (let v = -r.b; v <= r.b + 1e-9; v += passo) {
    const [x, z] = puntoArea(r, u, v);
    if (!Number.isFinite(s.quota(x, z))) return false;
  }
  return true;
}
