// Rete dei percorsi del banco strategico: tappe tra luoghi vicini che non attraversano i fiumi, guadi, traghetti
// e ponti per passare il fiume, strade battute più veloci, rotte per mare tra luoghi della costa.
// I giorni di viaggio sono il percorso più breve (Dijkstra) sulla rete: merci, eserciti e migranti fanno
// più tappe e passano il Tevere solo dove si può. I guadi in piena (dicembre-maggio) costano molto di più.
// Tutto deterministico: costi con sole operazioni aritmetiche, a parità di costo vince il nodo con indice minore.
import type { Contesto, Stato } from "./mondo";
import { distanzaKm, haStrada } from "./mondo";

export interface Punto { x: number; y: number }
export interface PassaggioDati { nome: string; tipo: "guado" | "traghetto"; x: number; y: number; fiume: string; nota?: string }
export interface FiumeDati { nome: string; punti: Punto[] }

interface Arco { a: number; costo: number }
interface Rete { archi: Arco[][]; memo: Map<number, { dist: Float64Array; prev: Int32Array; entro: number }> }

// ---------------------------------------------------------------- geometria
/** proiezione di p sulla spezzata: il punto più vicino */
export function aggancia(p: Punto, punti: Punto[]): Punto {
  let best = punti[0], bd = Infinity;
  for (let k = 0; k + 1 < punti.length; k++) {
    const a = punti[k], b = punti[k + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = { x: a.x + t * dx, y: a.y + t * dy }, d = distanzaKm(p, q);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}
const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;
/** il segmento a-b taglia il fiume? Si ignorano i tagli a meno di `vicinoKm` dal punto `salvo` (il guado d'arrivo). */
export function attraversa(a: Punto, b: Punto, fiumi: FiumeDati[], salvo?: Punto, vicinoKm = 0.3): boolean {
  for (const f of fiumi) for (let k = 0; k + 1 < f.punti.length; k++) {
    const p = f.punti[k], q = f.punti[k + 1];
    const rx = b.x - a.x, ry = b.y - a.y, sx = q.x - p.x, sy = q.y - p.y, den = cross(rx, ry, sx, sy);
    if (den === 0) continue;
    const t = cross(p.x - a.x, p.y - a.y, sx, sy) / den, u = cross(p.x - a.x, p.y - a.y, rx, ry) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    if (salvo && distanzaKm({ x: a.x + t * rx, y: a.y + t * ry }, salvo) < vicinoKm) continue;
    return true;
  }
  return false;
}
/** da che parte del fiume sta il punto (+1 / −1), rispetto al tratto più vicino */
export function riva(p: Punto, f: FiumeDati): number {
  let bd = Infinity, s = 0;
  for (let k = 0; k + 1 < f.punti.length; k++) {
    const a = f.punti[k], b = f.punti[k + 1], q = aggancia(p, [a, b]), d = distanzaKm(p, q);
    if (d < bd) { bd = d; s = Math.sign(cross(b.x - a.x, b.y - a.y, p.x - a.x, p.y - a.y)); }
  }
  return s;
}

// ---------------------------------------------------------------- costruzione della rete
export function inPiena(S: Stato, C: Contesto) {
  const giorno = (C.giornoInizio + S.t) % 365;
  return C.R.rete.mesiPiena.includes(Math.min(11, Math.floor((giorno * 12) / 365)));
}
export const haPonte = (S: Stato, k: number) => S.passaggi[k].ponte >= 0.5;

const reti = new WeakMap<Stato, { firma: number; mappe: Map<string, Rete> }>();
/** la rete cambia solo quando si apre una strada o un ponte entra o esce dall'uso (S.reteVersione) */
const firma = (S: Stato) => S.reteVersione;

function costruisci(S: Stato, C: Contesto, kmGiorno: number, piena: boolean): Rete {
  const V = C.R.viaggio, St = C.R.opere.strade, Rr = C.R.rete, N = S.ins.length, P = C.passaggi.length;
  const archi: Arco[][] = Array.from({ length: N + P }, () => []);
  const unisci = (i: number, j: number, c: number) => { archi[i].push({ a: j, costo: c }); archi[j].push({ a: i, costo: c }); };
  // coppie vicine trovate con una griglia di celle grandi quanto la tappa massima (non tutte le coppie)
  const cella = Rr.maxTappaKm, griglia = new Map<string, number[]>();
  const cl = (v: number) => Math.floor(v / cella);
  for (let i = 0; i < N; i++) { const k = `${cl(S.ins[i].x)},${cl(S.ins[i].y)}`; (griglia.get(k) ?? griglia.set(k, []).get(k)!).push(i); }
  const vicini = (p: Punto) => { const out: number[] = []; const cx = cl(p.x), cy = cl(p.y); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(...(griglia.get(`${cx + dx},${cy + dy}`) ?? [])); return out.sort((x, y) => x - y); };
  const costa = S.ins.filter((x) => x.costa).map((x) => x.id);
  for (let i = 0; i < N; i++) for (const j of new Set([...vicini(S.ins[i]), ...(S.ins[i].costa ? costa : [])])) {
    if (j <= i) continue;
    const a = S.ins[i], b = S.ins[j], d = distanzaKm(a, b);
    let c = Infinity;
    if (d <= Rr.maxTappaKm && !attraversa(a, b, C.fiumi))
      c = haStrada(S, i, j) ? (d * St.fattore) / (kmGiorno * St.velocita) : (d * V.fattoreTerra) / kmGiorno;
    if (a.costa && b.costa) c = Math.min(c, (d * V.fattoreMare) / V.mareKmGiorno + V.giorniImbarco);
    if (c < Infinity) unisci(i, j, c);
  }
  for (let k = 0; k < P; k++) {
    const g = C.passaggi[k], tipo = haPonte(S, k) ? "ponte" : g.tipo;
    const passa = Rr.giorniPassaggio[tipo][piena ? "piena" : "magra"] / 2; // metà entrando, metà uscendo
    for (const i of vicini(g)) {
      const a = S.ins[i], d = distanzaKm(a, g);
      if (d <= Rr.maxTappaKm && !attraversa(a, g, C.fiumi, g)) unisci(i, N + k, (d * V.fattoreTerra) / kmGiorno + passa);
    }
  }
  for (const l of archi) l.sort((x, y) => x.a - y.a); // ordine fisso
  return { archi, memo: new Map() };
}

function rete(S: Stato, C: Contesto, kmGiorno: number): Rete {
  const f = firma(S), piena = inPiena(S, C);
  let r = reti.get(S);
  if (!r || r.firma !== f) { r = { firma: f, mappe: new Map() }; reti.set(S, r); }
  const k = `${kmGiorno}|${piena}`;
  let x = r.mappe.get(k);
  if (!x) { x = costruisci(S, C, kmGiorno, piena); r.mappe.set(k, x); }
  return x;
}

/** Percorsi più brevi da src; con `entro` ci si ferma oltre quei giorni (i nodi più lontani restano Infinity). */
function dijkstra(R: Rete, src: number, entro = Infinity) {
  let m = R.memo.get(src);
  if (m && m.entro >= entro) return m;
  // si allarga il raggio a passi ampi, così richieste con limiti diversi non ricalcolano ogni volta
  if (entro < Infinity) entro = Math.max(entro, 24, m ? m.entro * 4 : 0);
  const n = R.archi.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), fatto = new Uint8Array(n);
  // coda a heap binario di [costo, nodo]
  const h: [number, number][] = [];
  const su = (i: number) => { while (i > 0) { const p = (i - 1) >> 1; if (meno(h[i], h[p])) { [h[i], h[p]] = [h[p], h[i]]; i = p; } else break; } };
  const giu = (i: number) => { for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; if (l < h.length && meno(h[l], h[s])) s = l; if (r < h.length && meno(h[r], h[s])) s = r; if (s === i) break; [h[i], h[s]] = [h[s], h[i]]; i = s; } };
  dist[src] = 0; h.push([0, src]);
  while (h.length) {
    const top = h[0], last = h.pop()!; if (h.length) { h[0] = last; giu(0); }
    const [d, u] = top; if (fatto[u]) continue;
    if (d > entro) break;
    fatto[u] = 1;
    for (const e of R.archi[u]) {
      const nd = d + e.costo;
      if (nd < dist[e.a] || (nd === dist[e.a] && u < prev[e.a])) { dist[e.a] = nd; prev[e.a] = u; h.push([nd, e.a]); su(h.length - 1); }
    }
  }
  if (entro < Infinity) for (let i = 0; i < n; i++) if (!fatto[i]) { dist[i] = Infinity; prev[i] = -1; }
  m = { dist, prev, entro };
  R.memo.set(src, m);
  return m;
}
const meno = (a: [number, number], b: [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

/** Giorni di viaggio tra due insediamenti sulla rete (almeno 1); Infinity se non c'è percorso. */
export function giorniRete(S: Stato, C: Contesto, a: number, b: number, kmGiorno: number, entro = Infinity): number {
  if (a === b) return 1;
  const d = dijkstra(rete(S, C, kmGiorno), a, entro).dist[b];
  return d === Infinity ? Infinity : Math.max(1, Math.ceil(d - 1e-9));
}
/** Passaggi sul fiume usati dal percorso più breve (indici in C.passaggi). */
export function passaggiUsati(S: Stato, C: Contesto, a: number, b: number, kmGiorno: number): number[] {
  const { prev } = dijkstra(rete(S, C, kmGiorno), a), N = S.ins.length, out: number[] = [];
  for (let u = b; u !== -1 && u !== a; u = prev[u]) if (u >= N) out.push(u - N);
  return out;
}
