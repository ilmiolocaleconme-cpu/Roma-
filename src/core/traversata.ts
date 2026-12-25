// Il passaggio del fiume con la chiatta, visto metro per metro: dove sta la chiatta e dove sta ognuno in una corsa.
// Solo geometria, senza stato: la corsa la decide il nucleo (Carovana.traversata), qui si dispongono persone e bestie.
import type { Percorso, Territorio } from "./territorio";

export const CHIATTA_M = { lunga: 9, larga: 4.6 };
/** parte della corsa in cui si sale (e poi si scende) */
const IMBARCO = 0.2;

export interface Punto { x: number; z: number }
/** una traversata nel verso di marcia: riva di partenza e d'arrivo sul bordo dell'acqua */
export interface Passo { via: Percorso; /** metri di strada delle due rive */ sDa: number; sA: number; /** +1 se la strada cresce nel verso di marcia */ verso: number; da: Punto; a: Punto; /** lunghezza della barca (m); assente = CHIATTA_M */ lunga?: number; /** quanto è lunga la fila (m) */ fila: number }
/** dove si sta a bordo [avanti, di lato] in metri: bestie in mezzo (a coppie se la barca è larga), uomini davanti e dietro (il primo davanti: a poppa c'è chi spinge). k = quale del gruppo, n = quante bestie nel gruppo */
export function postoABordo(k: number, n: number, asino: boolean, m: { lunga: number; larga: number }): [number, number] {
  if (asino) { const due = m.larga >= 4 ? 2 : 1, file = Math.ceil(n / due); return [(file - 1) * 1.2 - Math.floor(k / due) * 2.4, due === 2 ? (k % 2 ? 0.75 : -0.75) : 0]; }
  return [(k % 2 ? -1 : 1) * (m.lunga / 2 - 1.3), (k >> 1) ? -m.larga * 0.24 : m.larga * 0.09];
}
export interface InFila { dietro: number; lato: number }

const liscio = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** quanto è avanti la chiatta (0 = riva di partenza, 1 = d'arrivo) dopo `x` corse: pari cariche, dispari vuote indietro */
export function avantiChiatta(x: number): number {
  const c = Math.floor(x), k = liscio((x - c - IMBARCO) / (1 - 2 * IMBARCO));
  return c % 2 ? 1 - k : k;
}
/** mezzo della chiatta: attraccata sta tutta in acqua, con la punta sulla riva */
export function mezzoChiatta(da: Punto, a: Punto, u: number, lunga = CHIATTA_M.lunga): Punto & { dir: number } {
  const L = Math.hypot(a.x - da.x, a.z - da.z) || 1, ux = (a.x - da.x) / L, uz = (a.z - da.z) / L, m = Math.min(lunga / 2, L / 2), t = m + (L - 2 * m) * u;
  return { x: da.x + ux * t, z: da.z + uz * t, dir: Math.atan2(ux, uz) };
}
/** gruppo di chi è i-esimo su n (dal primo della fila): i gruppi sono pari fra loro */
export const gruppoDi = (i: number, n: number, gruppi: number) => Math.min(gruppi - 1, Math.floor((i * gruppi) / n));

/** posto in fila sulla strada: `testa` = metri di strada di chi è a dietro = 0 */
export function inFila(via: Percorso, testa: number, verso: number, m: InFila, out: Punto & { dir: number }) {
  via.punto(testa - m.dietro * verso, out); if (verso < 0) out.dir += Math.PI;
  out.x += Math.cos(out.dir) * m.lato; out.z -= Math.sin(out.dir) * m.lato; return out;
}
/** Dove sta uno dopo `x` corse. posto = [avanti, di lato] in metri sulla chiatta. Aspetta a riva, sale, passa, scende e si rimette in fila di là. */
export function inTraversata(P: Passo, x: number, gruppo: number, m: InFila, posto: [number, number], out: Punto & { dir: number }): "aspetta" | "cammina" | "abordo" | "passato" {
  const u = x - 2 * gruppo;
  if (u < 0) { inFila(P.via, P.sDa, P.verso, m, out); return "aspetta"; }
  if (u >= 1) { inFila(P.via, P.sA + P.verso * P.fila, P.verso, m, out); return "passato"; }
  const b = mezzoChiatta(P.da, P.a, avantiChiatta(x), P.lunga), s = Math.sin(b.dir), c = Math.cos(b.dir);
  const px = b.x + s * posto[0] + c * posto[1], pz = b.z + c * posto[0] - s * posto[1];
  const k = u < IMBARCO ? 1 - liscio(u / IMBARCO) : u > 1 - IMBARCO ? liscio((u - 1 + IMBARCO) / IMBARCO) : 0;
  if (k > 0) inFila(P.via, u < 0.5 ? P.sDa : P.sA + P.verso * P.fila, P.verso, m, out); else out.dir = b.dir;
  out.x = px + (out.x - px) * k; out.z = pz + (out.z - pz) * k; if (k === 0) { out.x = px; out.z = pz; }
  return k > 0 ? "cammina" : "abordo";
}

/** un punto dove si passa in chiatta: a e b = rive sul bordo dell'acqua, y = pelo dell'acqua (m) */
export interface Passaggio { chiave: string; a: Punto; b: Punto; y: number; /** barca; assente = CHIATTA_M */ misura?: { lunga: number; larga: number } }
/** bordo dell'acqua sulle due rive, lungo la linea fra due punti a terra */
export function rivaAcqua(a: [number, number], b: [number, number], terra: (x: number, z: number) => number, y: number): { a: Punto; b: Punto } {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, p = (s: number) => ({ x: a[0] + ((b[0] - a[0]) * s) / L, z: a[1] + ((b[1] - a[1]) * s) / L });
  let s0 = 0, s1 = L; const secco = (s: number) => { const q = p(s); return terra(q.x, q.z) > y - 0.35; };
  while (s0 < L / 2 && secco(s0)) s0 += 0.5; while (s1 > L / 2 && secco(s1)) s1 -= 0.5;
  return s1 - s0 > 4 ? { a: p(s0), b: p(s1) } : { a: p(0), b: p(L) };
}
/** dove le strade del territorio passano un fiume largo: a = riva dalla parte da cui parte la strada */
export function passaggiStrade(T: Territorio, oltreM: number): (Passaggio & { via: number; s0: number; s1: number })[] {
  const out: (Passaggio & { via: number; s0: number; s1: number })[] = [], p = { x: 0, z: 0, dir: 0 };
  T.strade.forEach((via, k) => {
    let da = -1, y = 0;
    for (let s = 0; s <= via.lunghezza; s += 1) {
      via.punto(s, p); const w = T.acqua(p.x, p.z), in_ = !!w && w.d < 0 && w.larg > oltreM && Math.max(Math.abs(p.x), Math.abs(p.z)) > 1500; if (in_) y = w!.y;
      if (in_ && da < 0) da = s;
      if (!in_ && da >= 0) {
        const a = via.punto(da), b = via.punto(s), A = { x: a.x, z: a.z }, B = { x: b.x, z: b.z };
        if (!out.some((q) => Math.hypot(q.a.x - A.x, q.a.z - A.z) < 60)) out.push({ chiave: `f${k}.${Math.round(da)}`, a: A, b: B, y, via: k, s0: da, s1: s });
        da = -1;
      }
    }
  });
  return out;
}
