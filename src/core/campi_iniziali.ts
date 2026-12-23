// Campi già seminati a inizio partita (DECISO utente 2026-12-14: sulla terra libera più vicina al villaggio).
// Funzione pura: dalla mappa ricava zone disegnate (poligoni in celle) fatte di blocchi di terra libera,
// i più vicini al villaggio, finché gli ettari bastano. Ogni gruppo di blocchi che si toccano diventa un campo.
import { ACQUA_MAX_CAMPO_MM, cellaAdatta } from "./area";
import { MAX_VERTICI, Poligono, semplifica } from "./poligono";

/** lato di un blocco in celle (20 celle da 2 m = 40 m) e parte di terra libera che un blocco deve avere */
const BLOCCO = 20, MIN_LIBERO = 0.6, MIN_CAMPO_HA = 1.5;

export interface CampoIniziale { coltura: string; zona: Poligono; ettariLiberi: number }

/** una zona da trovare; senza `veg` è un campo (prato libero e asciutto) */
export interface ZonaRichiesta {
  coltura: string; ettari: number;
  /** pascoli: codici di vegetazione buoni per questa specie */ veg?: number[];
  /** pascoli: una zona sola (il gregge ne ha una): il gruppo più vicino che basta, altrimenti il più grande */ unaZona?: boolean;
}

export function campiIniziali(
  size: number, cellCm: number, opera: ArrayLike<number>, veg: ArrayLike<number>, water: ArrayLike<number>,
  villaggio: { gx: number; gy: number }, richiesti: ZonaRichiesta[],
  /** niente campi a meno di tante celle dal villaggio (radura delle capanne) */ escludiCelle = 0,
): CampoIniziale[] {
  const nb = Math.floor(size / BLOCCO), haCella = (cellCm / 100) ** 2 / 10000;
  const preso = new Uint8Array(nb * nb); // blocchi già dati a una zona
  /** celle buone per blocco, secondo la vegetazione cercata */
  const conta = (buone?: number[]) => {
    const libere = new Float64Array(nb * nb);
    for (let by = 0; by < nb; by++)
      for (let bx = 0; bx < nb; bx++) {
        let n = 0;
        for (let y = by * BLOCCO; y < (by + 1) * BLOCCO; y++)
          for (let x = bx * BLOCCO, i = y * size + x; x < (bx + 1) * BLOCCO; x++, i++) if (buone ? opera[i] === 0 && water[i] < ACQUA_MAX_CAMPO_MM && buone.includes(veg[i]) : cellaAdatta("campo", opera[i], veg[i], water[i])) n++;
        libere[by * nb + bx] = n;
      }
    return libere;
  };
  const dist = (b: number) => Math.hypot((b % nb + 0.5) * BLOCCO - villaggio.gx, (Math.floor(b / nb) + 0.5) * BLOCCO - villaggio.gy);
  let libere = new Float64Array(0), libero = new Uint8Array(0); // libero: 1 = candidato non ancora preso
  const prepara = (buone?: number[]) => {
    libere = conta(buone); libero = new Uint8Array(nb * nb);
    for (let b = 0; b < nb * nb; b++) if (!preso[b] && libere[b] >= MIN_LIBERO * BLOCCO * BLOCCO && dist(b) > escludiCelle) libero[b] = 1;
  };
  const vicini = (b: number) => {
    const bx = b % nb, by = Math.floor(b / nb), v: number[] = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = bx + dx, y = by + dy; if (x >= 0 && y >= 0 && x < nb && y < nb) v.push(y * nb + x); }
    return v;
  };
  /** gruppi di blocchi liberi che si toccano, con i loro ettari */
  const gruppi = () => {
    const visto = new Uint8Array(nb * nb), g: { blocchi: number[]; ha: number; d: number }[] = [];
    for (let b0 = 0; b0 < nb * nb; b0++) {
      if (!libero[b0] || visto[b0]) continue;
      const blocchi: number[] = [], pila = [b0]; visto[b0] = 1;
      let ha = 0, d = Infinity;
      while (pila.length) {
        const b = pila.pop()!; blocchi.push(b); ha += libere[b] * haCella; d = Math.min(d, dist(b));
        for (const c of vicini(b)) if (libero[c] && !visto[c]) { visto[c] = 1; pila.push(c); }
      }
      if (ha >= MIN_CAMPO_HA) g.push({ blocchi, ha, d });
    }
    return g.sort((a, b) => a.d - b.d || a.blocchi[0] - b.blocchi[0]);
  };
  const out: CampoIniziale[] = [];
  for (const r of richiesti) {
    let manca = r.ettari;
    prepara(r.veg);
    while (manca > 0.01) {
      const tutti = gruppi();
      const g = r.unaZona ? tutti.find((q) => q.ha >= manca) ?? tutti.reduce<(typeof tutti)[number] | undefined>((a, q) => (!a || q.ha > a.ha ? q : a), undefined) : tutti[0];
      if (!g) break;
      // dal blocco più vicino al villaggio si allarga il campo, sempre dal blocco libero più vicino che tocca quelli presi
      const dentro = new Set(g.blocchi), presi = new Set<number>();
      let bordo = [g.blocchi.reduce((a, b) => (dist(b) < dist(a) ? b : a))];
      let ha = 0;
      while (bordo.length && ha < manca) {
        bordo.sort((a, b) => dist(a) - dist(b) || a - b);
        const b = bordo.shift()!;
        if (presi.has(b)) continue;
        presi.add(b); libero[b] = 0; preso[b] = 1; ha += libere[b] * haCella;
        for (const c of vicini(b)) if (dentro.has(c) && !presi.has(c) && libero[c]) bordo.push(c);
      }
      // quello che resta del gruppo, se è troppo piccolo, non serve più a nessuno
      const zona = contorno(presi, nb);
      if (!zona) continue;
      out.push({ coltura: r.coltura, zona, ettariLiberi: ha });
      if (r.unaZona) break;
      manca -= ha;
    }
  }
  return out;
}
/** contorno esterno di un gruppo di blocchi (vertici in celle), semplificato fino a MAX_VERTICI */
function contorno(blocchi: Set<number>, nb: number): Poligono | null {
  // lati di bordo orientati (il gruppo resta a sinistra), da vertice a vertice della griglia dei blocchi
  const lati = new Map<number, number[]>();
  const V = (x: number, y: number) => y * (nb + 1) + x;
  const aggiungi = (a: number, b: number) => { const l = lati.get(a) ?? []; l.push(b); lati.set(a, l); };
  for (const b of blocchi) {
    const x = b % nb, y = Math.floor(b / nb);
    const c = (dx: number, dy: number) => { const xx = x + dx, yy = y + dy; return xx >= 0 && yy >= 0 && xx < nb && yy < nb && blocchi.has(yy * nb + xx); };
    if (!c(0, -1)) aggiungi(V(x, y), V(x + 1, y));
    if (!c(1, 0)) aggiungi(V(x + 1, y), V(x + 1, y + 1));
    if (!c(0, 1)) aggiungi(V(x + 1, y + 1), V(x, y + 1));
    if (!c(-1, 0)) aggiungi(V(x, y + 1), V(x, y));
  }
  // anelli: si tiene il più lungo (il contorno esterno; gli altri sono buchi)
  let migliore: number[] = [];
  const usati = new Set<string>();
  for (const [a0, fuori] of lati)
    for (const b0 of fuori) {
      if (usati.has(`${a0}>${b0}`)) continue;
      const anello = [a0];
      let a = a0, b = b0, giri = 0;
      while (giri++ < 100000) {
        usati.add(`${a}>${b}`);
        if (b === a0) break;
        anello.push(b);
        const prossimi = (lati.get(b) ?? []).filter((c) => !usati.has(`${b}>${c}`));
        if (!prossimi.length) break;
        a = b; b = prossimi[0];
      }
      if (anello.length > migliore.length) migliore = anello;
    }
  if (migliore.length < 3) return null;
  let punti: Poligono = migliore.map((v) => [(v % (nb + 1)) * BLOCCO, Math.floor(v / (nb + 1)) * BLOCCO] as [number, number]);
  // via i vertici in mezzo a un lato dritto
  punti = punti.filter((p, i) => {
    const a = punti[(i + punti.length - 1) % punti.length], c = punti[(i + 1) % punti.length];
    return (c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]) !== 0;
  });
  if (punti.length > MAX_VERTICI) punti = semplifica(punti, BLOCCO * 0.3);
  return punti.length >= 3 ? punti : null;
}
