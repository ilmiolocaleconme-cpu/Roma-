// Merci in uscita dalle botteghe e viaggi fino al deposito. Qui si CALCOLA soltanto: il disegno (src/render/officine.ts) legge
// questo stato e non lo cambia mai. Una merce fatta in un edificio sta nel suo piazzale, parte a spalla, con l'asino o col
// carro, e diventa una scorta usabile quando arriva: così si conta una volta sola e non sparisce niente.
// Quello che la stessa bottega riusa (cuoio, ferro, filato…) resta lì e non viaggia. Numeri in data/filiera, "trasporto".
import type { MerciKg } from "./mestieri";

export type Mezzo = "persona" | "asino" | "carro";
/** nei cantieri dei ponti anche un bue che trascina i tronchi */
export type MezzoVisto = Mezzo | "bue";
export interface TrasportoDati {
  /** kg portati in un viaggio disegnato, che vale i viaggi veri di qualche giorno */
  portataKg: Record<Mezzo, number>;
  velocitaMs: Record<Mezzo, number>;
  /** kg di un pezzo, per le merci a pezzi (chi manca pesa pesoPezzo.altro) */
  pesoPezzo: Record<string, number>;
  /** ora della giornata simbolica da cui si parte: prima si lavora */
  oraPartenza: number;
  minTick: number; maxTick: number;
}
export interface ScavoDati { sogliaKg: number[]; cm: number }

export interface Viaggio {
  posto: number;
  mezzo: Mezzo;
  /** merci a bordo; vuoto = scaricato, si torna */
  merci: MerciKg;
  parte: number; arriva: number; torna: number;
  /** celle della strada, dalla bottega al deposito */
  via: [number, number][];
}
export interface TrasportiSalvati { piazzali: [number, MerciKg][]; viaggi: Viaggio[]; scavo: [number, { kg: number; livello: number }][] }

const EPS = 1e-9;
export class Trasporti {
  /** id del posto → merci pronte che aspettano di partire */
  piazzali = new Map<number, MerciKg>();
  viaggi: Viaggio[] = [];
  /** id dell'edificio (cave) → kg cavati e di quanti gradini si è già abbassata */
  scavo = new Map<number, { kg: number; livello: number }>();
  constructor(readonly pezzi: (m: string) => boolean, readonly dati?: TrasportoDati) {}

  metti(posto: number, m: string, q: number) {
    if (!(q > 0)) return;
    let p = this.piazzali.get(posto); if (!p) this.piazzali.set(posto, p = {});
    p[m] = (p[m] ?? 0) + q;
  }
  /** quanto ce n'è fra piazzali e strada (le botteghe lo contano, così non ne fanno troppo) */
  inUscita(m: string): number {
    let t = 0;
    for (const p of this.piazzali.values()) t += p[m] ?? 0;
    for (const v of this.viaggi) t += v.merci[m] ?? 0;
    return t;
  }
  peso(m: string): number { return this.pezzi(m) ? this.dati?.pesoPezzo[m] ?? this.dati?.pesoPezzo.altro ?? 2 : 1; }
  pesoDi(o: MerciKg): number { return Object.entries(o).reduce((t, [m, q]) => t + q * this.peso(m), 0); }

  /** toglie dal piazzale un carico di al massimo `kg` */
  carica(posto: number, kg: number): MerciKg {
    const p = this.piazzali.get(posto), out: MerciKg = {}; if (!p) return out;
    let resta = kg;
    for (const m of Object.keys(p).sort()) {
      const w = this.peso(m); let q = Math.min(p[m], resta / w);
      if (this.pezzi(m)) { q = Math.floor(q + EPS); if (q < 1 && resta === kg) q = Math.min(1, p[m]); } // un pezzo più pesante della portata si porta lo stesso
      if (q <= EPS) continue;
      out[m] = q; resta -= q * w; p[m] -= q; if (p[m] <= EPS) delete p[m];
      if (resta <= EPS) break;
    }
    if (!Object.keys(p).length) this.piazzali.delete(posto);
    return out;
  }
  /** la bottega non c'è più: quello che resta nel piazzale */
  svuota(posto: number): MerciKg { const p = this.piazzali.get(posto) ?? {}; this.piazzali.delete(posto); return p; }

  vuoto(): boolean { return !this.piazzali.size && !this.viaggi.length && !this.scavo.size; }
  impronta(): number[] {
    if (this.vuoto()) return [];
    const v = [-50], testo = (s: string) => { v.push(s.length); for (let i = 0; i < s.length; i++) v.push(s.charCodeAt(i)); };
    const merci = (o: MerciKg) => { for (const m of Object.keys(o).sort()) { testo(m); v.push(Math.round(o[m] * 1e5)); } };
    for (const [id, p] of [...this.piazzali].sort((a, b) => a[0] - b[0])) { v.push(-51, id); merci(p); }
    for (const x of this.viaggi) { v.push(-52, x.posto, x.parte, x.arriva, x.torna); testo(x.mezzo); merci(x.merci); }
    for (const [id, s] of [...this.scavo].sort((a, b) => a[0] - b[0])) v.push(-53, id, Math.round(s.kg), s.livello);
    return v;
  }
  toJSON(): TrasportiSalvati {
    return { piazzali: [...this.piazzali].map(([k, p]) => [k, { ...p }]), viaggi: this.viaggi.map((v) => ({ ...v, merci: { ...v.merci }, via: v.via.map(([x, y]) => [x, y]) })), scavo: [...this.scavo].map(([k, s]) => [k, { ...s }]) };
  }
  leggi(s: TrasportiSalvati | undefined, note: (m: string) => boolean) {
    if (!s) return;
    const male = (): never => { throw new Error("Salvataggio dei trasporti non valido"); };
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : male());
    const merci = (o: MerciKg) => Object.fromEntries(Object.entries(o ?? {}).map(([m, q]) => [note(m) ? m : male(), num(q)]));
    this.piazzali = new Map((s.piazzali ?? []).map(([k, p]) => [num(k), merci(p)]));
    this.viaggi = (s.viaggi ?? []).map((v) => ({ posto: num(v.posto), mezzo: v.mezzo === "asino" || v.mezzo === "carro" ? v.mezzo : "persona", merci: merci(v.merci),
      parte: num(v.parte), arriva: num(v.arriva), torna: num(v.torna), via: (v.via ?? []).map((p) => [num(p[0]), num(p[1])] as [number, number]) }));
    this.scavo = new Map((s.scavo ?? []).map(([k, x]) => [num(k), { kg: num(x.kg), livello: num(x.livello) }]));
  }
}

/**
 * Strada fra due celle che gira attorno a case, opere e acqua (A* a passi di 2 celle, 8 direzioni). Se non c'è, linea dritta.
 * libera(i) = la cella si calpesta; i due estremi valgono sempre. fatica(i) >= 1 = quanto pesa passarci (nel bosco di più).
 */
export function strada(size: number, da: [number, number], a: [number, number], libera: (i: number) => boolean, quota: ArrayLike<number>, fatica: (i: number) => number = () => 1): { via: [number, number][]; celle: number } {
  const P = 2, M = 60, dritta = { via: [da, a], celle: Math.hypot(a[0] - da[0], a[1] - da[1]) * 1.15 };
  const x0 = Math.max(0, Math.min(da[0], a[0]) - M), y0 = Math.max(0, Math.min(da[1], a[1]) - M);
  const w = Math.floor((Math.min(size - 1, Math.max(da[0], a[0]) + M) - x0) / P) + 1, h = Math.floor((Math.min(size - 1, Math.max(da[1], a[1]) + M) - y0) / P) + 1;
  if (w * h > 400_000) return dritta;
  const nodo = (p: [number, number]) => Math.round((p[1] - y0) / P) * w + Math.round((p[0] - x0) / P);
  const cella = (n: number) => (y0 + Math.floor(n / w) * P) * size + x0 + (n % w) * P;
  const S = Math.min(w * h - 1, nodo(da)), G = Math.min(w * h - 1, nodo(a)), costo = new Float64Array(w * h).fill(Infinity), prima = new Int32Array(w * h).fill(-1), chiuso = new Uint8Array(w * h);
  const gx = G % w, gy = Math.floor(G / w), stima = (n: number) => Math.hypot((n % w) - gx, Math.floor(n / w) - gy);
  // coda a mucchio (stima, nodo): a parità vince il nodo più piccolo, così il risultato è sempre lo stesso
  const H: [number, number][] = [], meno = (p: [number, number], q: [number, number]) => p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]);
  const metti = (e: [number, number]) => { let i = H.push(e) - 1; while (i > 0) { const g = (i - 1) >> 1; if (!meno(H[i], H[g])) break; [H[i], H[g]] = [H[g], H[i]]; i = g; } };
  const togli = () => { const t = H[0], u = H.pop()!; if (H.length) { H[0] = u; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= H.length) break; if (k + 1 < H.length && meno(H[k + 1], H[k])) k++; if (!meno(H[k], H[i])) break; [H[i], H[k]] = [H[k], H[i]]; i = k; } } return t; };
  costo[S] = 0; metti([stima(S), S]);
  const vicino = (n: number, m: number) => Math.hypot((n % w) - (m % w), Math.floor(n / w) - Math.floor(m / w)) < 5; // attorno agli estremi ci sono i loro edifici
  while (H.length) {
    const [, n] = togli(); if (chiuso[n]) continue; chiuso[n] = 1; if (n === G) break;
    const x = n % w, y = Math.floor(n / w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
      const m = (y + dy) * w + x + dx, i = cella(m);
      if (chiuso[m] || (!libera(i) && !vicino(m, S) && !vicino(m, G))) continue;
      const passo = Math.hypot(dx, dy), salita = Math.abs(quota[i] - quota[cella(n)]) / (passo * 400), c = costo[n] + passo * (fatica(i) + 4 * salita);
      if (c + 1e-9 < costo[m]) { costo[m] = c; prima[m] = n; metti([c + stima(m), m]); }
    }
  }
  if (!chiuso[G]) return dritta;
  const nodi: [number, number][] = [a]; let lung = 0;
  for (let n = prima[G]; n >= 0 && n !== S; n = prima[n]) nodi.push([x0 + (n % w) * P, y0 + Math.floor(n / w) * P]);
  nodi.push(da); nodi.reverse();
  for (let i = 1; i < nodi.length; i++) lung += Math.hypot(nodi[i][0] - nodi[i - 1][0], nodi[i][1] - nodi[i - 1][1]);
  // si tengono solo le svolte
  const via = nodi.filter((p, i) => i === 0 || i === nodi.length - 1 || (p[0] - nodi[i - 1][0]) * (nodi[i + 1][1] - p[1]) !== (p[1] - nodi[i - 1][1]) * (nodi[i + 1][0] - p[0]));
  return { via, celle: lung };
}

/** posizione lungo la strada (0 = inizio, 1 = fine), in celle, e verso di marcia */
export function sullaVia(via: [number, number][], q: number): { x: number; y: number; dx: number; dy: number } {
  if (via.length < 2) return { x: via[0]?.[0] ?? 0, y: via[0]?.[1] ?? 0, dx: 1, dy: 0 };
  let tot = 0; const L: number[] = [];
  for (let i = 1; i < via.length; i++) { const l = Math.hypot(via[i][0] - via[i - 1][0], via[i][1] - via[i - 1][1]); L.push(l); tot += l; }
  let s = Math.min(1, Math.max(0, q)) * tot;
  for (let i = 0; i < L.length; i++) {
    if (s <= L[i] || i === L.length - 1) { const [ax, ay] = via[i], [bx, by] = via[i + 1], f = L[i] ? Math.min(1, s / L[i]) : 0; return { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, dx: (bx - ax) / (L[i] || 1), dy: (by - ay) / (L[i] || 1) }; }
    s -= L[i];
  }
  return { x: via[0][0], y: via[0][1], dx: 1, dy: 0 };
}
