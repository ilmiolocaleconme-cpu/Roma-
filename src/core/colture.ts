// Colture permanenti dell'età regia: vigne e oliveti (DECISO utente 2026-12-11: vite e ulivo come progressi,
// colture con anni di attesa e bersaglio di guerra). Il giocatore disegna la zona e pianta; le piante crescono con
// gli anni (primo frutto, pieno, vecchiaia), chiedono lavoro di cura nei mesi giusti (potatura, zappatura) e lavoro
// di raccolta nei mesi della vendemmia o della brucatura: la raccolta non finita nei suoi mesi è persa (regola
// utente del lavoro proporzionale). La cura dell'ultimo anno alza o abbassa il raccolto; anni di abbandono le
// rovinano. Il nucleo dà frutto (uva, olive); vino e olio con vinoDaUva/olioDaOlive (il torchio lo decide
// l'economia). Le persone le assegna l'economia (posto con zona): qui si chiede solo quante giornate servono.
// Numeri e fonti in data/colture/eta_regia.json.
import { fnv1a, hex } from "./hash";
import { poligonoInCelle, type Poligono } from "./poligono";

export type TipoColtura = "vite" | "olivo";
export const TIPI_COLTURA: TipoColtura[] = ["vite", "olivo"];

export interface DatiTipoColtura {
  piantePerHa: number;
  anniPrimoFrutto: number; anniPieno: number; anniVecchia: number; anniFine: number;
  fruttoKgHa: number;                 // raccolto pieno per ettaro (uva, olive), con cura piena
  alternanza: number;                 // ±quota tra anno carico (pari) e scarico (dispari)
  giornateCuraHa: number;             // lavoro di cura all'anno per ettaro (senza raccolta)
  mesiCura: Record<string, number>;   // quota delle giornate di cura per mese
  mesiRaccolta: number[];
  giornateRaccoltaHa: number;         // a raccolto pieno; scala con il raccolto
  prodotto: string; resaProdotto: number; unita: string;
  /** piantagione: giornate per ettaro (scasso, buche, talee o polloni) e mesi in cui si pianta */
  giornatePiantaHa?: number; mesiPianta?: number[];
  /** primo anno (negativo = a.C.) in cui la coltura si può piantare nel Lazio */
  daAnno?: number;
}
export interface DatiColture { vite: DatiTipoColtura; olivo: DatiTipoColtura; senzaCura: number; abbandonoAnni: number }

export interface Coltura {
  id: number; tipo: TipoColtura;
  zona: Poligono;
  ha: number;
  piante: number;
  mesi: number;              // età delle piante in mesi
  curaFatta: number;         // giornate di cura fatte negli ultimi 12 mesi
  curaVoluta: number;        // giornate di cura chieste negli ultimi 12 mesi
  anniSenzaCura: number;     // anni consecutivi con meno di un quarto della cura
  fruttoAppeso: number;      // kg ancora da raccogliere nei mesi di raccolta
  /** giornate di piantagione che mancano (solo se piantata dal giocatore: finché non è 0 le piante non crescono) */
  daPiantare?: number;
}
export interface EsitoMeseColture { fruttoKg: Record<TipoColtura, number>; persoKg: number; giornateCura: number; giornateRaccolta: number; giornatePianta: number; piantate: number[] }

const HA_CELLA_2M = 0.0004;

export class Colture {
  readonly colture: Coltura[] = [];
  private prossimoId = 1;

  constructor(readonly dati: DatiColture) {}

  /** pianta una vigna o un oliveto nella zona disegnata (celle 2 m); n = lato della griglia.
   *  opz.ha = ettari utili (la terra adatta della zona, se il mondo la conosce); opz.conLavoro = la piantagione
   *  costa giornate (giornatePiantaHa) prima che le piante comincino a crescere. */
  pianta(tipo: TipoColtura, zona: Poligono, n: number, opz: { ha?: number; conLavoro?: boolean } = {}): Coltura {
    const ha = opz.ha ?? poligonoInCelle(zona, n).length * HA_CELLA_2M;
    const c: Coltura = { id: this.prossimoId++, tipo, zona: zona.map((p) => [p[0], p[1]] as [number, number]), ha, piante: Math.round(ha * this.dati[tipo].piantePerHa), mesi: 0, curaFatta: 0, curaVoluta: 0, anniSenzaCura: 0, fruttoAppeso: 0 };
    const g = this.dati[tipo].giornatePiantaHa ?? 0;
    if (opz.conLavoro && g > 0) c.daPiantare = Math.round(ha * g * 100) / 100;
    this.colture.push(c);
    return c;
  }
  coltura(id: number): Coltura | undefined { return this.colture.find((c) => c.id === id); }
  /** si può piantare nell'anno dato (negativo = a.C.)? */
  disponibile(tipo: TipoColtura, anno: number): boolean { const d = this.dati[tipo].daAnno; return d === undefined || anno >= d; }
  togli(id: number) { const i = this.colture.findIndex((c) => c.id === id); if (i >= 0) this.colture.splice(i, 1); }

  /** quota del raccolto pieno per l'età (0 prima del primo frutto, sale fino al pieno, cala da vecchia) */
  quotaEta(c: Coltura): number {
    const D = this.dati[c.tipo], a = c.mesi / 12;
    if (a < D.anniPrimoFrutto || a >= D.anniFine) return 0;
    if (a < D.anniPieno) return 0.2 + 0.8 * (a - D.anniPrimoFrutto) / (D.anniPieno - D.anniPrimoFrutto);
    if (a < D.anniVecchia) return 1;
    return Math.max(0.3, 1 - 0.7 * (a - D.anniVecchia) / (D.anniFine - D.anniVecchia));
  }

  /** quota di cura dell'ultimo anno (1 = tutta) */
  quotaCura(c: Coltura): number { return c.curaVoluta > 0 ? Math.min(1, c.curaFatta / c.curaVoluta) : 1; }

  /** giornate che la coltura chiede questo mese (cura, più raccolta del frutto ancora appeso) */
  giornateVolute(c: Coltura, mese: number): { cura: number; raccolta: number; pianta: number } {
    const D = this.dati[c.tipo];
    if (c.daPiantare) return { cura: 0, raccolta: 0, pianta: (D.mesiPianta ?? []).includes(mese) ? c.daPiantare : 0 };
    const cura = c.ha * D.giornateCuraHa * (D.mesiCura[String(mese)] ?? 0);
    const raccolta = D.mesiRaccolta.includes(mese) && c.fruttoAppeso > 0 ? this.giornatePerKg(c) * c.fruttoAppeso / this.rimastiMesiRaccolta(c, mese) : 0;
    return { cura, raccolta, pianta: 0 };
  }

  private giornatePerKg(c: Coltura): number { const D = this.dati[c.tipo]; return D.giornateRaccoltaHa / D.fruttoKgHa; }
  private rimastiMesiRaccolta(c: Coltura, mese: number): number { const m = this.dati[c.tipo].mesiRaccolta; return m.length - m.indexOf(mese); }

  /**
   * Un mese. giornate(c, voluto) = giornate di lavoro date davvero alla coltura (le assegna l'economia).
   * Si fa prima la raccolta (nei suoi mesi), poi la cura. Il frutto matura il primo mese di raccolta.
   * anno = anni dall'inizio della partita (per l'alternanza degli olivi: anni pari carichi).
   */
  passoMese(mese: number, anno: number, giornate: (c: Coltura, voluto: number) => number = (_c, v) => v): EsitoMeseColture {
    const e: EsitoMeseColture = { fruttoKg: { vite: 0, olivo: 0 }, persoKg: 0, giornateCura: 0, giornateRaccolta: 0, giornatePianta: 0, piantate: [] };
    for (const c of this.colture) {
      const D = this.dati[c.tipo];
      if (c.daPiantare) {
        // ancora da piantare: le giornate del mese vanno nello scasso e nella messa a dimora, le piante non invecchiano
        const v = this.giornateVolute(c, mese).pianta;
        const date = v > 0 ? Math.max(0, Math.min(v, giornate(c, v))) : 0;
        c.daPiantare = Math.max(0, Math.round((c.daPiantare - date) * 100) / 100);
        e.giornatePianta += date;
        if (c.daPiantare <= 1e-6) { delete c.daPiantare; e.piantate.push(c.id); }
        continue;
      }
      if (mese === D.mesiRaccolta[0]) {
        // matura il raccolto dell'anno: età × cura dell'ultimo anno × alternanza
        const cura = this.dati.senzaCura + (1 - this.dati.senzaCura) * this.quotaCura(c);
        const alt = D.alternanza ? 1 + (anno % 2 === 0 ? D.alternanza : -D.alternanza) : 1;
        const vive = c.ha > 0 ? Math.min(1, c.piante / (c.ha * D.piantePerHa)) : 0; // piante morte per abbandono
        c.fruttoAppeso = Math.round(c.ha * D.fruttoKgHa * this.quotaEta(c) * cura * alt * vive);
      }
      const v = this.giornateVolute(c, mese), voluto = v.cura + v.raccolta;
      const date = voluto > 0 ? Math.max(0, Math.min(voluto, giornate(c, voluto))) : 0;
      // la raccolta ha la precedenza (il frutto non aspetta)
      const gR = Math.min(date, v.raccolta), gC = date - gR;
      if (gR > 0) {
        const kg = Math.min(c.fruttoAppeso, Math.round(gR / this.giornatePerKg(c)));
        c.fruttoAppeso -= kg; e.fruttoKg[c.tipo] += kg; e.giornateRaccolta += gR;
      }
      c.curaVoluta += v.cura; c.curaFatta += gC; e.giornateCura += gC;
      // finita la stagione, quel che resta sulla pianta è perso
      if (mese === D.mesiRaccolta[D.mesiRaccolta.length - 1] && c.fruttoAppeso > 0) { e.persoKg += c.fruttoAppeso; c.fruttoAppeso = 0; }
      c.mesi++;
      // a fine anno (dicembre): la cura si azzera; anni di abbandono fanno morire le piante
      if (mese === 11) {
        if (this.quotaCura(c) < 0.25) c.anniSenzaCura++; else c.anniSenzaCura = 0;
        if (c.anniSenzaCura >= this.dati.abbandonoAnni) c.piante = Math.floor(c.piante * 0.8); // [Ipotesi] rovi, polloni, secchi
        if (c.mesi / 12 >= D.anniFine) c.piante = 0;
        c.curaFatta = 0; c.curaVoluta = 0;
      }
    }
    return e;
  }

  /** fase del modello da disegnare (stessi nomi delle fasi degli alberi: piantina, giovane, adulto, vecchio) */
  fase(c: Coltura): string {
    const D = this.dati[c.tipo], a = c.mesi / 12;
    if (c.daPiantare !== undefined) return "piantina";
    return a < 1 ? "piantina" : a < D.anniPrimoFrutto ? "giovane" : a < D.anniVecchia ? "adulto" : "vecchio";
  }

  /**
   * Piante da disegnare, in filari dentro la zona (solo disegno: posizioni stabili, in cm). Gli olivi si disegnano
   * tutti (10 m l'uno dall'altro); le viti sono ~3000 per ettaro, troppe per il telefono: se ne disegna una ogni
   * passoViteM lungo filari distanti filareViteM (la vigna resta piena alla vista, il conto vero resta nel nucleo).
   */
  perDisegno(c: Coltura, n: number, cellCm: number, opz: { passoViteM?: number; filareViteM?: number } = {}): { xCm: number; yCm: number }[] {
    const celle = poligonoInCelle(c.zona, n);
    if (!celle.length || c.piante <= 0) return [];
    const passoM = c.tipo === "olivo" ? 10 : opz.passoViteM ?? 2.5, filareM = c.tipo === "olivo" ? 10 : opz.filareViteM ?? 3;
    const cellaM = cellCm / 100, dentro = new Set(celle);
    const out: { xCm: number; yCm: number }[] = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of celle) { const x = k % n, y = (k / n) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const vive = Math.min(1, c.piante / Math.max(1, c.ha * this.dati[c.tipo].piantePerHa));
    // durante la piantagione si vedono solo i filari già messi a dimora, uno dopo l'altro
    const tot = c.ha * (this.dati[c.tipo].giornatePiantaHa ?? 0);
    const fatti = c.daPiantare && tot > 0 ? Math.max(0, 1 - c.daPiantare / tot) : 1;
    let i = 0, posti = 0;
    for (let ym = y0 * cellaM + filareM / 2; ym <= (y1 + 1) * cellaM; ym += filareM)
      for (let xm = x0 * cellaM + passoM / 2; xm <= (x1 + 1) * cellaM; xm += passoM)
        if (dentro.has(Math.floor(ym / cellaM) * n + Math.floor(xm / cellaM))) posti++;
    const limite = Math.floor(posti * fatti);
    let k = 0;
    for (let ym = y0 * cellaM + filareM / 2; ym <= (y1 + 1) * cellaM; ym += filareM)
      for (let xm = x0 * cellaM + passoM / 2; xm <= (x1 + 1) * cellaM; xm += passoM) {
        const gx = Math.floor(xm / cellaM), gy = Math.floor(ym / cellaM);
        if (!dentro.has(gy * n + gx)) continue;
        if (k++ >= limite) return out;
        // piante morte per abbandono: si salta un posto ogni tanto, sempre lo stesso
        if (((Math.imul(i++ + c.id * 7919, 0x9e3779b1) >>> 8) & 0xffff) / 65536 >= vive) continue;
        out.push({ xCm: Math.round(xm * 100), yCm: Math.round(ym * 100) });
      }
    return out;
  }

  /** prodotto dal frutto raccolto: vino (L) dall'uva, olio (kg) dalle olive */
  vinoDaUva(kg: number): number { return Math.round(kg * this.dati.vite.resaProdotto); }
  olioDaOlive(kg: number): number { return Math.round(kg * this.dati.olivo.resaProdotto); }

  // ---------- salvataggio ----------
  serializza(): object { return { v: 1, prossimoId: this.prossimoId, colture: this.colture.map((c) => ({ ...c, zona: c.zona.map((p) => [p[0], p[1]]) })) }; }
  static deserializza(o: any, dati: DatiColture): Colture {
    if (o.v !== 1) throw new Error(`colture: versione ${o.v} non supportata`);
    const C = new Colture(dati); C.prossimoId = o.prossimoId;
    for (const x of o.colture) C.colture.push({ ...x, zona: x.zona.map((p: number[]) => [p[0], p[1]]) });
    return C;
  }
  impronta(): string {
    const v: number[] = [this.prossimoId];
    for (const c of this.colture) {
      v.push(c.id, TIPI_COLTURA.indexOf(c.tipo), c.piante, c.mesi, Math.round(c.curaFatta * 100), Math.round(c.curaVoluta * 100), c.anniSenzaCura, c.fruttoAppeso, Math.round(c.ha * 10000));
      if (c.daPiantare) v.push(-1, Math.round(c.daPiantare * 100));
      for (const p of c.zona) v.push(p[0], p[1]);
    }
    return hex(fnv1a([new Int32Array(v)]));
  }
}
