// Animali da lavoro: buoi che arano e trascinano tronchi, asini (e cavalli, se la scelta lo permette) che portano
// merce col basto. Questo modulo tiene CHI è assegnato a quale posto e calcola QUANTO rende il lavoro con gli
// animali; l'economia (src/core/economy.ts, thread Palatino) lo usa al posto dei conti "solo a braccia".
// Gli animali vengono dalle greggi (src/core/greggi.ts): un capo assegnato non pascola con il gregge nei giorni
// di lavoro e mangia di più. Tutti i numeri sono nei dati (data/animali_lavoro/eta_regia.json), quasi tutti [Ipotesi].
import type { SpecieGregge } from "./greggi";

export type SpecieLavoro = "bue" | "asino" | "cavallo";
export const SPECIE_LAVORO: SpecieLavoro[] = ["bue", "asino", "cavallo"];

export interface DatiAnimaliLavoro {
  aratura: { haGiornoCoppia: number; buoiPerCoppia: number; personePerCoppia: number };
  traino: { kgViaggioBue: number; velocitaMh: number; personePerBue: number };
  soma: { asino: { kgViaggio: number; velocitaMh: number }; cavallo: { kgViaggio: number; velocitaMh: number }; animaliPerPersona: number };
  fatica: { giorniLavoroMese: number; ciboInPiuLavoro: number };
}
/** trasporto a piedi dell'economia (lavoro.trasporto): serve per i viaggi */
export interface TrasportoBase { oreLavoro: number; fattorePercorso: number }

export type Squadra = Record<SpecieLavoro, number>;
const vuota = (): Squadra => ({ bue: 0, asino: 0, cavallo: 0 });

export class AnimaliLavoro {
  /** posto (id dell'economia) → animali assegnati */
  readonly assegnati = new Map<number, Squadra>();
  /** se false (scelta del giocatore sui cavalli) i cavalli non portano merce */
  cavalliDaSoma = false;

  constructor(readonly dati: DatiAnimaliLavoro) {}

  /** quanti capi adulti di una specie sono già al lavoro (in tutti i posti) */
  alLavoro(sp: SpecieLavoro): number {
    let n = 0; for (const s of this.assegnati.values()) n += s[sp]; return n;
  }

  /** assegna n capi a un posto, limitato ai capi adulti liberi; restituisce quanti ne sono stati assegnati */
  assegna(posto: number, sp: SpecieLavoro, n: number, adultiTotali: number): number {
    const s = this.assegnati.get(posto) ?? vuota();
    const liberi = adultiTotali - (this.alLavoro(sp) - s[sp]);
    s[sp] = Math.max(0, Math.min(Math.floor(n), liberi));
    if (s.bue + s.asino + s.cavallo === 0) this.assegnati.delete(posto); else this.assegnati.set(posto, s);
    return s[sp];
  }

  /** se le greggi perdono capi (morti, macellati) le squadre si accorciano: prima i posti con più animali */
  adegua(adulti: Partial<Record<SpecieGregge, number>>) {
    for (const sp of SPECIE_LAVORO) {
      let troppi = this.alLavoro(sp) - (adulti[sp] ?? 0);
      const posti = [...this.assegnati.entries()].sort((a, b) => b[1][sp] - a[1][sp] || a[0] - b[0]);
      for (const [id, s] of posti) {
        if (troppi <= 0) break;
        const via = Math.min(troppi, s[sp]); s[sp] -= via; troppi -= via;
        if (s.bue + s.asino + s.cavallo === 0) this.assegnati.delete(id);
      }
    }
  }

  togliPosto(posto: number) { this.assegnati.delete(posto); }

  /** ettari arati in una giornata: coppie di buoi aggiogate, ognuna con il suo bifolco */
  araturaHaGiorno(posto: number, persone: number): number {
    const A = this.dati.aratura, b = this.assegnati.get(posto)?.bue ?? 0;
    const coppie = Math.min(Math.floor(b / A.buoiPerCoppia), Math.floor(persone / A.personePerCoppia));
    return coppie * A.haGiornoCoppia;
  }
  /** persone che servono a guidare le coppie (le altre zappano come prima) */
  personeAratura(posto: number, persone: number): number {
    const A = this.dati.aratura, b = this.assegnati.get(posto)?.bue ?? 0;
    return Math.min(Math.floor(b / A.buoiPerCoppia), Math.floor(persone / A.personePerCoppia)) * A.personePerCoppia;
  }

  /**
   * kg portati al villaggio in una giornata dagli animali del posto, a distanzaM (linea d'aria) e con quante persone
   * a guidarli: buoi a strascico (legna, tronchi), asini e cavalli col basto. Restituisce anche le persone impegnate.
   */
  trasportoGiorno(posto: number, distanzaM: number, persone: number, T: TrasportoBase): { kg: number; persone: number } {
    const s = this.assegnati.get(posto); if (!s) return { kg: 0, persone: 0 };
    const D = this.dati, percorso = 2 * Math.max(1, distanzaM) * T.fattorePercorso; // andata e ritorno
    const viaggi = (vel: number) => (T.oreLavoro * vel) / percorso; // anche frazioni: viaggi lunghi su più giorni
    let restano = persone, kg = 0, usate = 0;
    // buoi: una persona per bue
    const buoi = Math.min(s.bue, Math.floor(restano / D.traino.personePerBue));
    kg += buoi * D.traino.kgViaggioBue * viaggi(D.traino.velocitaMh);
    usate += buoi * D.traino.personePerBue; restano -= buoi * D.traino.personePerBue;
    // animali da soma: una persona ogni animaliPerPersona, in fila
    const soma: ("asino" | "cavallo")[] = this.cavalliDaSoma ? ["cavallo", "asino"] : ["asino"];
    for (const sp of soma) {
      const n = Math.min(s[sp], restano * D.soma.animaliPerPersona);
      const guide = Math.ceil(n / D.soma.animaliPerPersona);
      kg += n * D.soma[sp].kgViaggio * viaggi(D.soma[sp].velocitaMh);
      usate += guide; restano -= guide;
    }
    return { kg, persone: usate };
  }

  /** cibo in più del mese per gli animali al lavoro (kg di sostanza secca), dato il fabbisogno giornaliero al pascolo */
  ciboInPiuMeseKg(pascoloKgGiorno: Record<SpecieLavoro, number>): number {
    const F = this.dati.fatica; let kg = 0;
    for (const sp of SPECIE_LAVORO) kg += this.alLavoro(sp) * pascoloKgGiorno[sp] * F.ciboInPiuLavoro * F.giorniLavoroMese;
    return kg;
  }

  serializza(): { v: 1; cavalliDaSoma: boolean; posti: [number, number, number, number][] } {
    const posti = [...this.assegnati.entries()].sort((a, b) => a[0] - b[0]).map(([id, s]) => [id, s.bue, s.asino, s.cavallo] as [number, number, number, number]);
    return { v: 1, cavalliDaSoma: this.cavalliDaSoma, posti };
  }
  static deserializza(dati: DatiAnimaliLavoro, o: ReturnType<AnimaliLavoro["serializza"]>): AnimaliLavoro {
    const a = new AnimaliLavoro(dati); a.cavalliDaSoma = o.cavalliDaSoma;
    for (const [id, bue, asino, cavallo] of o.posti) a.assegnati.set(id, { bue, asino, cavallo });
    return a;
  }
  impronta(): string { return JSON.stringify(this.serializza()); }
}
