// Scale e pianerottoli degli edifici che stanno sopra il terreno (tappa 2 dei pendii, punto 4; regola dell'utente 2026-12-28:
// in pietra dove c'è pietra, in legno dove i bordi sono di terra, scavate dove è roccia). La scala si ricava ogni volta da
// edificio e terreno: non entra nei salvataggi. Coordinate in celle (centro della cella = numero intero), quote in cm.
import type { Impronta, MaterialiKg, Rotazione } from "./edifici";
import type { Lotto } from "./orti";
import type { Sostegno } from "./sostegni";

export type TipoScala = "legno" | "pietra" | "roccia" | "pioli";
export type P2 = [number, number];
export interface Scala {
  tipo: TipoScala;
  /** lato della porta: 1 = davanti del modello (+Z), -1 = dietro (solo capanne: il modello si gira) */
  verso: 1 | -1;
  /** centro del bordo del pianerottolo da cui parte la scala, e piede sul terreno */
  cima: P2; piede: P2; quota: number; quotaPiede: number;
  /** alzate; 0 = si entra dal terreno, conta solo il lato della porta */
  n: number;
  /** pianerottolo davanti alla porta: centro del lato verso l'edificio, direzione in fuori, profondità e mezza larghezza (celle) */
  piano: { da: P2; dir: P2; prof: number; mezza: number };
  /** strada di chi sale, dal piede fin dentro la porta: gx, gy, quota */
  via: [number, number, number][];
}
export interface ScaleDati { alzataCm: number; minimoCm: number; lungoMaxM: number; pendenza: Record<"legno" | "pietra" | "roccia" | "pioli", number>; tipi: Record<TipoScala, { gradinoKg: MaterialiKg; gradinoGiornate: number }> }

/** numero fisso da due interi: sceglie varianti e lato della porta, sempre gli stessi per id (anche nel disegno, poderi.ts) */
export const hashDue = (a: number, b: number) => { let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
/** davanti (+Z) del modello nella griglia, per rotazione */
const DAVANTI: P2[] = [[0, -1], [-1, 0], [0, 1], [1, 0]];
const centro = (p: Impronta): P2 => [p.x0 + (p.w - 1) / 2, p.y0 + (p.h - 1) / 2];

/** lato della porta di una capanna imposto dall'orto (la porta guarda dalla parte opposta); null = l'orto è di fianco o non c'è */
export function portaDaOrto(im: Impronta, rot: number, lotto?: Lotto): 1 | -1 | null {
  if (!lotto) return null; const [cx, cy] = centro(im), d = DAVANTI[rot & 3];
  const s = ((lotto[0] + (lotto[2] - 1) / 2 - cx) * d[0] + (lotto[1] + (lotto[3] - 1) / 2 - cy) * d[1]) * 2;
  return Math.abs(s) > 6 ? (s > 0 ? -1 : 1) : null;
}
export const portaDaId = (id: number): 1 | -1 => ((hashDue(id, 5) & 1) === 1 ? -1 : 1);

const c2 = (v: number) => Math.round(v * 100) / 100;
const TIPO: Record<Sostegno, TipoScala | null> = { appoggio: null, pali: "legno", pietre: "pietra", terrazzoLegno: "legno", terrazzoPietra: "pietra", roccia: "roccia" };

/**
 * La scala più corta che arriva a terra: dritta davanti, o lungo la facciata a destra o a sinistra del pianerottolo.
 * Se lo spazio non basta (pendio che scappa via, orto o casa accanto) una scala a pioli. n = 0 o null: si entra dal terreno.
 */
export function scalaPer(D: ScaleDati, o: { im: Impronta; rot: Rotazione; quota: number; sostegno: Sostegno; casa: boolean; lotto?: Lotto; id?: number; /** case nella roccia: si arriva a piedi nel cortile in piano, poi `dentro` celle fino alla stanza, con la porta a `porta` celle dal centro */ cortile?: { dentro: number; porta: number } },
  c: { size: number; height: (i: number) => number; tufo?: (i: number) => boolean; libera?: (i: number) => boolean }): Scala | null {
  const S = c.size, cella = (x: number, y: number) => Math.max(0, Math.min(S - 1, Math.round(y))) * S + Math.max(0, Math.min(S - 1, Math.round(x)));
  const terra = (x: number, y: number) => { // quota fra le celle, come la superficie disegnata
    const gx = Math.max(0, Math.min(S - 1.001, x)), gy = Math.max(0, Math.min(S - 1.001, y)), i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, k = j * S + i;
    return (c.height(k) * (1 - u) + c.height(k + 1) * u) * (1 - v) + (c.height(k + S) * (1 - u) + c.height(k + S + 1) * u) * v;
  };
  const im = o.im, [cx, cy] = centro(im), grande = im.w * im.h > 8, prof = grande ? 0.8 : 0.65, mezza = grande ? 0.95 : 0.65;
  const dentro = 0.6, mia = (x: number, y: number) => { const a = Math.round(x), b = Math.round(y); return a >= im.x0 && a < im.x0 + im.w && b >= im.y0 && b < im.y0 + im.h; };
  if (o.cortile) { // il cortile è già il pianerottolo: niente scala, il pendio davanti resta com'è
    const d = DAVANTI[o.rot & 3], mz = (d[0] !== 0 ? im.w : im.h) / 2, lz = (d[0] !== 0 ? im.h : im.w) / 2, P = (f: number, l: number): P2 => [c2(cx + d[0] * f + d[1] * l), c2(cy + d[1] * f - d[0] * l)];
    const a = P(mz - 0.5, 0), b = P(mz - o.cortile.dentro + 0.7, o.cortile.porta), e = P(mz - o.cortile.dentro, o.cortile.porta), q = o.quota;
    // si entra dal lato dove il terreno è più vicino alla quota del cortile: davanti, o di fianco lungo la costa
    const [piede, h] = [P(mz + 1, 0), P(mz - 0.5, lz + 1), P(mz - 0.5, -lz - 1)].map((p, k) => [p, Math.round(terra(p[0], p[1])), k] as const).sort((x, y) => Math.abs(x[1] - q) - Math.abs(y[1] - q) || x[2] - y[2])[0];
    return { tipo: "roccia", verso: 1, cima: a, piede, quota: q, quotaPiede: h, n: 0, piano: { da: P(mz, 0), dir: d, prof, mezza }, via: [[...piede, h], [...a, q], [...b, q], [...e, q]] };
  }
  const passa = (x: number, y: number) => mia(x, y) || !c.libera || c.libera(cella(x, y));
  const orto = o.casa ? portaDaOrto(im, o.rot, o.lotto) : 1, base = o.casa ? portaDaId(o.id ?? 0) : 1;
  let best: { costo: number; s: Scala } | null = null;
  for (const verso of orto !== null ? [orto] : ([base, -base] as (1 | -1)[])) {
    const d = DAVANTI[o.rot & 3].map((v) => v * verso) as P2, l: P2 = [-d[1], d[0]], mz = (d[0] !== 0 ? im.w : im.h) / 2;
    const da: P2 = [cx + d[0] * mz, cy + d[1] * mz], fuori: P2 = [da[0] + d[0] * prof, da[1] + d[1] * prof], mezzo: P2 = [da[0] + d[0] * prof / 2, da[1] + d[1] * prof / 2];
    const alto = o.quota - Math.min(terra(fuori[0], fuori[1]), terra(da[0], da[1]));
    const ex = verso === base ? 0 : 0.2; // a parità si tiene il lato di sempre
    if (alto < D.minimoCm) { // si entra dal terreno; una porta contro la terra più alta vale solo se non c'è di meglio
      if (!o.casa) return null;
      const h = Math.round(terra(fuori[0], fuori[1])), costo = ex + Math.max(0, h - o.quota - 40) / 15;
      if (!best || costo < best.costo) best = { costo, s: { tipo: "legno", verso, cima: [c2(fuori[0]), c2(fuori[1])], piede: [c2(fuori[0]), c2(fuori[1])], quota: o.quota, quotaPiede: h, n: 0, piano: { da: [c2(da[0]), c2(da[1])], dir: d, prof, mezza },
        via: [[c2(fuori[0]), c2(fuori[1]), h], [c2(da[0]), c2(da[1]), Math.max(h, o.quota)], [c2(da[0] - d[0] * dentro), c2(da[1] - d[1] * dentro), o.quota]] } };
      continue;
    }
    const tipo = TIPO[o.sostegno] ?? (c.tufo?.(cella(fuori[0], fuori[1])) ? "pietra" : "legno");
    const prova = (t: TipoScala, cima: P2, v: P2, extra: number, svolta: boolean, comunque: boolean) => {
      const k = D.pendenza[t] * 200, max = D.lungoMaxM / 2; // cm per cella
      for (let L = 0.1; L <= max; L += 0.05) {
        const x = cima[0] + v[0] * L, y = cima[1] + v[1] * L; if (!comunque && !passa(x, y)) return;
        const h = terra(x, y); if (o.quota - L * k > h) continue;
        const costo = L + extra; if (best && best.costo <= costo) return;
        const q = Math.round(h), n = Math.max(1, Math.round((o.quota - q) / (t === "pioli" ? 32 : D.alzataCm)));
        best = { costo, s: { tipo: t, verso, cima: [c2(cima[0]), c2(cima[1])], piede: [c2(x), c2(y)], quota: o.quota, quotaPiede: q, n, piano: { da: [c2(da[0]), c2(da[1])], dir: d, prof, mezza },
          via: [[c2(x), c2(y), q], [c2(cima[0]), c2(cima[1]), o.quota], ...(svolta ? [[c2(mezzo[0]), c2(mezzo[1]), o.quota] as [number, number, number]] : []), [c2(da[0] - d[0] * dentro), c2(da[1] - d[1] * dentro), o.quota]] } };
        return;
      }
    };
    prova(tipo, fuori, d, ex, false, false);
    for (const g of [1, -1]) prova(tipo, [mezzo[0] + l[0] * g * mezza, mezzo[1] + l[1] * g * mezza], [l[0] * g, l[1] * g], ex + 0.3, true, false);
    prova("pioli", fuori, d, ex + 20, false, true); // solo se non c'è altro
  }
  return (best as { s: Scala } | null)?.s ?? null;
}

/** materiali e giornate di una scala col suo pianerottolo (che vale tre gradini) */
export function costoScala(D: ScaleDati, s: Scala | null): { kg: MaterialiKg; giornate: number } {
  if (!s?.n) return { kg: {}, giornate: 0 }; const T = D.tipi[s.tipo], n = s.n + 3, kg: MaterialiKg = {};
  for (const [m, v] of Object.entries(T.gradinoKg)) kg[m as keyof MaterialiKg] = (v as number) * n;
  return { kg, giornate: T.gradinoGiornate * n };
}
