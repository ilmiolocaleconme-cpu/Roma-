// Bosco e canneti: alberi che nascono, crescono, si seminano da soli, si piantano e si tagliano.
//
// Due livelli (scelta raccomandata, in attesa di conferma dell'utente):
// - bosco naturale su celle di 10 m: per ogni cella una specie e quanti fusti ci sono per classe di età
//   (piantine, giovani, adulti, vecchi) più i ceppi lasciati dal taglio;
// - alberi piantati dal giocatore: oggetti singoli nel punto esatto in cui li mette (regola dell'utente).
//
// Il modulo non conosce il terreno: chi lo usa passa una funzione adatta(cella, specie) che dice se la specie
// può vivere lì (riva, colle, acqua bassa…). Tutto è intero e deterministico (stesso seme, stesso bosco).
// Le aree (taglio, rimboschimento) le disegna il giocatore a mano libera (decisione utente 2026-12-13): taglia() riceve
// le celle dell'area, celleInPoligono() le ricava dai vertici disegnati.
import { Rng } from "./rng";
import { fnv1a, hex } from "./hash";

export type Classe = "piantine" | "giovani" | "adulti" | "vecchi";
export const CLASSI: Classe[] = ["piantine", "giovani", "adulti", "vecchi"];

export interface SpecieBosco {
  id: string; tipo: "albero" | "canneto"; legname?: "duro" | "tenero";
  eta: { giovane: number; adulto: number; vecchio: number }; // anni a cui si passa alla classe
  maxPerCella: number; // adulti che stanno in una cella di 10 m (canneti: cespi)
  kg: { giovani: number; adulti: number; vecchi: number }; // legna (o canne) per fusto tagliato
  semiPerAdulto: number; // piantine nuove per adulto all'anno (canneti: allargamento per rizoma)
  ricaccia: boolean; // il ceppo rimette polloni (ceduo)
  luogo: string;
}
export interface DatiBosco {
  cellaM: number; meseSemina: number; meseRicaccio: number;
  spazio: Record<Classe, number>;
  mortalitaAnnua: Record<Classe | "ceppi", number>;
  quotaRamiArdere: number;
  specie: SpecieBosco[];
}

export interface AlberoPiantato { id: number; xCm: number; yCm: number; specie: number; mesi: number; tagliato: boolean }
export interface Raccolto { duro: number; tenero: number; ardere: number; canne: number; fusti: number }
export type Adatta = (cella: number, specie: number) => boolean;

const VUOTA = 255;

export class Bosco {
  readonly n: number;
  readonly specie: Uint8Array;  // indice in dati.specie, 255 = vuota
  readonly conta: Uint8Array[]; // fusti per classe (piantine, giovani, adulti, vecchi)
  readonly ceppi: Uint8Array;
  readonly piantati: AlberoPiantato[] = [];
  private prossimoId = 1;
  readonly rng: Rng;
  mese = 0; // mesi trascorsi

  constructor(readonly nx: number, readonly ny: number, readonly dati: DatiBosco, seme = 1) {
    this.n = nx * ny;
    this.specie = new Uint8Array(this.n).fill(VUOTA);
    this.conta = CLASSI.map(() => new Uint8Array(this.n));
    this.ceppi = new Uint8Array(this.n);
    this.rng = new Rng(seme);
  }

  idSpecie(nome: string): number {
    const i = this.dati.specie.findIndex((s) => s.id === nome);
    if (i < 0) throw new Error(`specie sconosciuta: ${nome}`);
    return i;
  }

  /** spazio occupato in una cella, in "adulti equivalenti" */
  spazioUsato(c: number): number {
    let s = 0;
    CLASSI.forEach((k, i) => (s += this.conta[i][c] * this.dati.spazio[k]));
    return s;
  }

  /** riempie una cella (generazione iniziale o test) */
  imposta(c: number, specie: number, conta: Partial<Record<Classe, number>>) {
    this.specie[c] = specie;
    CLASSI.forEach((k, i) => (this.conta[i][c] = Math.min(255, conta[k] ?? 0)));
  }

  // ---------- piantare ----------

  /** piantine su un'area: restituisce quante ne sono state messe (le celle piene o di altra specie restano) */
  piantaArea(celle: number[], specie: number, quante: number, adatta?: Adatta): number {
    let messe = 0;
    const max = this.dati.specie[specie].maxPerCella;
    for (const c of celle) {
      if (messe >= quante) break;
      if (adatta && !adatta(c, specie)) continue;
      if (this.specie[c] !== VUOTA && this.specie[c] !== specie && this.spazioUsato(c) > 0) continue;
      this.specie[c] = specie;
      const libero = Math.floor((max - this.spazioUsato(c)) / this.dati.spazio.piantine);
      const k = Math.min(libero, quante - messe, 255 - this.conta[0][c]);
      if (k > 0) { this.conta[0][c] += k; messe += k; }
    }
    return messe;
  }

  /** un albero nel punto esatto scelto dal giocatore */
  piantaAlbero(xCm: number, yCm: number, specie: number): number {
    const a: AlberoPiantato = { id: this.prossimoId++, xCm: Math.round(xCm), yCm: Math.round(yCm), specie, mesi: 0, tagliato: false };
    this.piantati.push(a);
    return a.id;
  }

  /** fase da disegnare per un albero piantato */
  fasePiantato(a: AlberoPiantato): "piantina" | "giovane" | "adulto" | "vecchio" | "ceppo" {
    if (a.tagliato) return "ceppo";
    const e = this.dati.specie[a.specie].eta, anni = a.mesi / 12;
    return anni >= e.vecchio ? "vecchio" : anni >= e.adulto ? "adulto" : anni >= e.giovane ? "giovane" : "piantina";
  }

  // ---------- tempo ----------

  /** quanti su n succedono con probabilità p (per mille), senza virgola mobile nel conto finale */
  private quanti(n: number, pMille: number): number {
    if (n <= 0 || pMille <= 0) return 0;
    const atteso = n * pMille;
    let k = Math.floor(atteso / 1000);
    if (this.rng.int(1000) < atteso % 1000) k++;
    return Math.min(n, k);
  }

  /** un mese di vita del bosco in un colpo solo. meseAnno 0 = gennaio */
  passoMese(meseAnno: number, adatta: Adatta) {
    this.passoMeseParte(meseAnno, adatta, 0, 1);
  }

  /**
   * Un mese spezzato in "parti" (es. una parte per tick, per non bloccare il telefono): si chiamano le parti
   * 0..parti-1 in ordine; il mese si chiude (semina, età degli alberi piantati) con l'ultima.
   * Il risultato è identico a passoMese.
   */
  passoMeseParte(meseAnno: number, adatta: Adatta, parte: number, parti: number) {
    const D = this.dati;
    const da = Math.floor((this.n * parte) / parti), a = Math.floor((this.n * (parte + 1)) / parti);
    for (let c = da; c < a; c++) {
      const si = this.specie[c];
      if (si === VUOTA) continue;
      const sp = D.specie[si];
      const [P, G, A, V] = this.conta;
      // crescita: ogni mese passa alla classe dopo 1/(anni della classe * 12) dei fusti
      const pG = Math.round(1000 / (Math.max(0.1, sp.eta.giovane) * 12));
      const pA = Math.round(1000 / (Math.max(0.1, sp.eta.adulto - sp.eta.giovane) * 12));
      const pV = Math.round(1000 / (Math.max(0.1, sp.eta.vecchio - sp.eta.adulto) * 12));
      const aV = this.quanti(A[c], pV), gA = this.quanti(G[c], pA), pg = this.quanti(P[c], pG);
      // posto per crescere: se la cella è piena le piantine aspettano (e muoiono di più, sotto)
      const pieno = this.spazioUsato(c) >= sp.maxPerCella;
      V[c] = Math.min(255, V[c] + aV); A[c] -= aV;
      if (!pieno || sp.tipo === "canneto") { A[c] = Math.min(255, A[c] + gA); G[c] -= gA; G[c] = Math.min(255, G[c] + pg); P[c] -= pg; }
      // morte naturale (le piantine all'ombra muoiono tre volte di più)
      CLASSI.forEach((k, i) => {
        const m = Math.round((D.mortalitaAnnua[k] * 1000) / 12) * (k === "piantine" && pieno ? 3 : 1);
        this.conta[i][c] -= this.quanti(this.conta[i][c], m);
      });
      this.ceppi[c] -= this.quanti(this.ceppi[c], Math.round((D.mortalitaAnnua.ceppi * 1000) / 12));
      // ceduo: in primavera i ceppi rimettono polloni che diventano subito giovani
      if (meseAnno === D.meseRicaccio && sp.ricaccia && this.ceppi[c] > 0) {
        const k = Math.min(this.ceppi[c], 255 - G[c]);
        if (sp.tipo === "canneto") A[c] = Math.min(255, A[c] + k); else G[c] += k;
        this.ceppi[c] -= k;
      }
      if (this.spazioUsato(c) === 0 && this.ceppi[c] === 0) this.specie[c] = VUOTA;
    }
    if (parte !== parti - 1) return;
    this.mese++;
    if (meseAnno === D.meseSemina) this.semina(adatta);
    for (const al of this.piantati) if (!al.tagliato) al.mesi++;
  }

  /** semina naturale: gli adulti mettono piantine nella propria cella e nelle otto vicine adatte e libere */
  private semina(adatta: Adatta) {
    const D = this.dati, nx = this.nx, ny = this.ny;
    const nuove: [number, number, number][] = [];
    for (let c = 0; c < this.n; c++) {
      const si = this.specie[c]; if (si === VUOTA) continue;
      const sp = D.specie[si];
      const madri = this.conta[2][c] + this.conta[3][c];
      if (!madri) continue;
      const semi = this.quanti(madri * 10, Math.round(sp.semiPerAdulto * 100));
      if (!semi) continue;
      const x = c % nx, y = (c / nx) | 0;
      for (let s = 0; s < semi; s++) {
        const dx = this.rng.int(3) - 1, dy = this.rng.int(3) - 1;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue;
        nuove.push([yy * nx + xx, si, 1]);
      }
    }
    for (const [c, si] of nuove) {
      if (this.specie[c] !== VUOTA && this.specie[c] !== si) continue;
      if (!adatta(c, si)) continue;
      const sp = D.specie[si];
      if (this.spazioUsato(c) + D.spazio.piantine > sp.maxPerCella) continue;
      this.specie[c] = si;
      if (sp.tipo === "canneto") this.conta[2][c] = Math.min(255, this.conta[2][c] + 1); // il rizoma allarga il cespo
      else this.conta[0][c] = Math.min(255, this.conta[0][c] + 1);
    }
  }

  // ---------- taglio ----------

  /** legna (o canne) che si può prendere da un'area, senza tagliare */
  disponibile(celle: number[]): Raccolto {
    const r: Raccolto = { duro: 0, tenero: 0, ardere: 0, canne: 0, fusti: 0 };
    for (const c of celle) for (const k of ["vecchi", "adulti", "giovani"] as const) this.aggiungi(r, c, k, this.conta[CLASSI.indexOf(k)][c]);
    return r;
  }

  private aggiungi(r: Raccolto, c: number, k: "giovani" | "adulti" | "vecchi", n: number) {
    if (!n) return;
    const sp = this.dati.specie[this.specie[c]];
    const kg = sp.kg[k] * n;
    r.fusti += n;
    if (sp.tipo === "canneto") { r.canne += kg; return; }
    if (k === "giovani") { r.ardere += kg; return; }
    const rami = Math.round(kg * this.dati.quotaRamiArdere);
    r.ardere += rami;
    if (sp.legname === "duro") r.duro += kg - rami; else r.tenero += kg - rami;
  }

  /**
   * Taglia fusti nell'area finché non raggiunge kgVoluti (prima i vecchi, poi gli adulti; i giovani solo se
   * conGiovani). Ogni fusto tagliato lascia un ceppo. Le piantine restano: il bosco ricresce.
   */
  taglia(celle: number[], kgVoluti: number, conGiovani = false): Raccolto {
    const r: Raccolto = { duro: 0, tenero: 0, ardere: 0, canne: 0, fusti: 0 };
    const classi: ("vecchi" | "adulti" | "giovani")[] = conGiovani ? ["vecchi", "adulti", "giovani"] : ["vecchi", "adulti"];
    const tot = () => r.duro + r.tenero + r.ardere + r.canne;
    for (const k of classi) {
      const i = CLASSI.indexOf(k);
      for (const c of celle) {
        if (this.specie[c] === VUOTA) continue;
        const sp = this.dati.specie[this.specie[c]];
        while (this.conta[i][c] > 0 && tot() < kgVoluti) {
          this.conta[i][c]--; this.aggiungi(r, c, k, 1);
          this.ceppi[c] = Math.min(255, this.ceppi[c] + 1);
          if (sp.tipo === "canneto") continue;
        }
        if (tot() >= kgVoluti) return r;
      }
    }
    // alberi piantati nell'area (stessa cella)
    for (const a of this.piantati) {
      if (a.tagliato || tot() >= kgVoluti) continue;
      const c = this.cellaDi(a.xCm, a.yCm);
      if (!celle.includes(c)) continue;
      const f = this.fasePiantato(a);
      if (f === "piantina" || (f === "giovane" && !conGiovani)) continue;
      const k = f === "vecchio" ? "vecchi" : f === "adulto" ? "adulti" : "giovani";
      const sp = this.dati.specie[a.specie];
      const kg = sp.kg[k]; const rami = Math.round(kg * this.dati.quotaRamiArdere);
      r.fusti++; a.tagliato = true;
      if (k === "giovani") r.ardere += kg; else { r.ardere += rami; if (sp.legname === "duro") r.duro += kg - rami; else r.tenero += kg - rami; }
    }
    return r;
  }

  /**
   * Disboscare per fare spazio (campi, case): taglia tutto, giovani compresi, toglie piantine e ceppi
   * e libera le celle. Restituisce la legna; il lavoro in più per cavare i ceppi lo conta chi chiama
   * (ceppiCavati).
   */
  disbosca(celle: number[]): Raccolto & { ceppiCavati: number } {
    const r = this.taglia(celle, Infinity, true);
    let ceppi = 0;
    for (const c of celle) {
      ceppi += this.ceppi[c];
      this.ceppi[c] = 0; this.conta[0][c] = 0; this.specie[c] = VUOTA;
    }
    for (const al of this.piantati) if (al.tagliato && celle.includes(this.cellaDi(al.xCm, al.yCm))) ceppi++;
    this.piantati.splice(0, this.piantati.length, ...this.piantati.filter((al) => !(al.tagliato && celle.includes(this.cellaDi(al.xCm, al.yCm)))));
    return { ...r, ceppiCavati: ceppi };
  }

  /** la cella non ha alberi né ceppi: si può arare o costruire */
  libera(c: number): boolean { return this.specie[c] === VUOTA && this.ceppi[c] === 0; }

  cellaDi(xCm: number, yCm: number): number {
    const s = this.dati.cellaM * 100;
    const x = Math.min(this.nx - 1, Math.max(0, Math.floor(xCm / s))), y = Math.min(this.ny - 1, Math.max(0, Math.floor(yCm / s)));
    return y * this.nx + x;
  }

  /** celle il cui centro cade dentro un poligono qualsiasi (vertici in metri): la zona disegnata a mano libera */
  celleInPoligono(punti: { x: number; y: number }[]): number[] {
    const s = this.dati.cellaM;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of punti) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const out: number[] = [];
    for (let cy = Math.max(0, Math.floor(y0 / s)); cy <= Math.min(this.ny - 1, Math.floor(y1 / s)); cy++)
      for (let cx = Math.max(0, Math.floor(x0 / s)); cx <= Math.min(this.nx - 1, Math.floor(x1 / s)); cx++) {
        const px = (cx + 0.5) * s, py = (cy + 0.5) * s;
        let dentro = false;
        for (let i = 0, j = punti.length - 1; i < punti.length; j = i++) {
          const a = punti[i], b = punti[j];
          if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
        }
        if (dentro) out.push(cy * this.nx + cx);
      }
    return out;
  }

  // ---------- salvataggio ----------

  serializza(): object {
    return {
      v: 1, nx: this.nx, ny: this.ny, mese: this.mese, rng: this.rng.state, prossimoId: this.prossimoId,
      specie: b64(this.specie), conta: this.conta.map(b64), ceppi: b64(this.ceppi),
      piantati: this.piantati.map((a) => [a.id, a.xCm, a.yCm, a.specie, a.mesi, a.tagliato ? 1 : 0]),
    };
  }

  static deserializza(o: any, dati: DatiBosco): Bosco {
    if (o.v !== 1) throw new Error(`bosco: versione ${o.v} non supportata`);
    const b = new Bosco(o.nx, o.ny, dati, 1);
    b.rng.state = o.rng >>> 0; b.mese = o.mese; b.prossimoId = o.prossimoId;
    b.specie.set(unb64(o.specie, b.n)); o.conta.forEach((s: string, i: number) => b.conta[i].set(unb64(s, b.n))); b.ceppi.set(unb64(o.ceppi, b.n));
    for (const [id, xCm, yCm, specie, mesi, t] of o.piantati) b.piantati.push({ id, xCm, yCm, specie, mesi, tagliato: !!t });
    return b;
  }

  impronta(): string {
    const p = new Int32Array(this.piantati.flatMap((a) => [a.id, a.xCm, a.yCm, a.specie, a.mesi, a.tagliato ? 1 : 0]));
    return hex(fnv1a([this.specie, ...this.conta, this.ceppi, p, new Uint32Array([this.mese, this.rng.state])]));
  }
}

function b64(a: Uint8Array): string {
  let s = ""; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
}
function unb64(s: string, n: number): Uint8Array {
  const t = atob(s); const a = new Uint8Array(n);
  for (let i = 0; i < Math.min(n, t.length); i++) a[i] = t.charCodeAt(i);
  return a;
}

// ---------- generazione iniziale dal livello vegetazione del terreno ----------

/** classi del livello vegetazione (tools/terrain/build_base.py) */
export const VEG = { nessuna: 0, prato: 1, macchia: 2, bosco: 3, canneto: 4 } as const;

export interface TerrenoBosco {
  n: number;           // lato della griglia fine (celle)
  cellCm: number;      // lato della cella fine (cm), es. 200
  veg: Uint8Array;     // classe vegetazione per cella fine
  acquaMm: Uint16Array; // acqua sopra il suolo per cella fine (mm)
}

/** riassunto di una cella di bosco: quota di celle fini con acqua, con acqua vicino, e classe prevalente */
function riassunto(t: TerrenoBosco, cellaM: number) {
  const k = Math.max(1, Math.round((cellaM * 100) / t.cellCm));
  const nx = Math.ceil(t.n / k);
  const n = nx * nx;
  const acqua = new Uint8Array(n), prevalente = new Uint8Array(n);
  const conta = new Uint16Array(5);
  for (let cy = 0; cy < nx; cy++) for (let cx = 0; cx < nx; cx++) {
    conta.fill(0); let bagnate = 0, tot = 0;
    for (let y = cy * k; y < Math.min(t.n, cy * k + k); y++) for (let x = cx * k; x < Math.min(t.n, cx * k + k); x++) {
      const i = y * t.n + x; tot++;
      if (t.acquaMm[i] > 0) bagnate++;
      conta[Math.min(4, t.veg[i])]++;
    }
    let best = 0; for (let v = 1; v < 5; v++) if (conta[v] > conta[best]) best = v;
    const c = cy * nx + cx;
    prevalente[c] = best; acqua[c] = tot ? Math.round((bagnate * 100) / tot) : 0;
  }
  // vicino all'acqua: questa cella o una delle otto intorno ha acqua
  const riva = new Uint8Array(n);
  for (let cy = 0; cy < nx; cy++) for (let cx = 0; cx < nx; cx++) {
    let r = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x >= 0 && y >= 0 && x < nx && y < nx && acqua[y * nx + x] > 0) r = 1;
    }
    riva[cy * nx + cx] = r;
  }
  return { nx, acqua, prevalente, riva };
}

/**
 * Dove può vivere ogni specie, letto dal terreno (luogo nei dati):
 * acqua = acqua bassa in parte della cella; umido/riva = acqua nella cella o accanto, ma non tutta allagata;
 * colle/piano = cella senza acqua (per ora colle e piano non si distinguono per quota).
 */
export function creaAdatta(t: TerrenoBosco, dati: DatiBosco): Adatta {
  const r = riassunto(t, dati.cellaM);
  return (c, s) => {
    const luogo = dati.specie[s].luogo, a = r.acqua[c];
    if (luogo === "acqua") return a > 0 && a < 90;
    if (luogo === "umido" || luogo === "riva") return r.riva[c] === 1 && a < 50;
    return a === 0;
  };
}

/**
 * Bosco iniziale dal livello vegetazione: bosco → querce e lecci (salici, pioppi, ontani se vicino all'acqua),
 * macchia → corniolo e fico radi con giovani lecci, canneto → canna palustre (tifa dove c'è più acqua, giunco ai bordi).
 * Le proporzioni sono [Ipotesi] di gioco.
 */
export function daVegetazione(t: TerrenoBosco, dati: DatiBosco, seme = 1): Bosco {
  const r = riassunto(t, dati.cellaM);
  const b = new Bosco(r.nx, r.nx, dati, seme);
  const rng = new Rng(seme ^ 0x5bd1e995);
  const id = (s: string) => b.idSpecie(s);
  const pesca = (lista: string[]) => id(lista[rng.int(lista.length)]);
  const frazione = (max: number, minPct: number, maxPct: number) => Math.round((max * (minPct + rng.int(maxPct - minPct + 1))) / 100);
  for (let c = 0; c < b.n; c++) {
    const v = r.prevalente[c];
    if (v === VEG.canneto || (r.acqua[c] > 0 && r.acqua[c] < 90)) { // acqua bassa: canneto anche dentro il prato
      const s = r.acqua[c] > 50 ? id("tifa") : r.acqua[c] > 0 ? id("canna_palustre") : id("giunco");
      if (v !== VEG.canneto && (c * 7 + (c / r.nx | 0) * 3) % 5 !== 0) continue; // ruscelli nel prato: un ciuffo ogni tanto, sennò l'acqua non si vede più
      if (r.riva[c]) b.imposta(c, s, { adulti: frazione(dati.specie[s].maxPerCella, 60, 100) });
      continue;
    }
    if (r.acqua[c] > 0) continue;
    if (v === VEG.bosco) {
      const s = r.riva[c] ? pesca(["salice", "pioppo", "ontano", "olmo"]) : pesca(["quercia", "quercia", "leccio", "leccio", "olmo"]);
      const m = dati.specie[s].maxPerCella;
      b.imposta(c, s, { adulti: frazione(m, 40, 80), vecchi: rng.int(2), giovani: frazione(m, 0, 60), piantine: rng.int(6) });
    } else if (v === VEG.macchia) {
      const s = pesca(["corniolo", "corniolo", "fico", "leccio"]);
      const m = dati.specie[s].maxPerCella;
      b.imposta(c, s, { adulti: frazione(m, 10, 40), giovani: frazione(m, 10, 50), piantine: rng.int(4) });
    }
  }
  return b;
}
