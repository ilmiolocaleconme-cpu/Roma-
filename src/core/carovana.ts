// Carovane: un viaggio vero, con le sue merci. Partono cariche, arrivano a Roma, barattano, tornano. Sono due: i mercanti di
// Veio e la carovana dei metalli, dalle miniere della Tolfa per Caere e Veio. Stesso codice, merci e durate diverse.
//
// È stato del nucleo: avanza di un tick alla volta, si salva ed entra nell'impronta. Qui non c'è la strada in metri (è nel
// pacchetto del territorio, che il nucleo non carica): la posizione è una quota della strada, 0 = Roma, 1 = il paese di partenza.
// Le merci stanno in un posto solo: o sulla carovana o nei magazzini (Filiera.scambia le sposta). Quando la carovana torna
// a casa escono dal gioco: Veio e la Tolfa non sono ancora simulate. Durate in data/filiera, commercio.viaggio e metalli.viaggio.
import type { MerciKg } from "./mestieri";
import type { Scambio } from "./filiera";
import type { ChiatteDati, Passaggio, TipoPassaggio } from "./chiatte";

export interface ViaggioDati { andataTick: number; sostaTick: number; ritornoTick: number;
  /** quanti sono: decide quante corse di chiatta servono */ persone: number; asini: number;
  /** a che punto della strada c'è il vecchio guado sul Tevere (0 = Roma) */ quotaFiume: number;
  /** strada intera passando dal ponte o dalla chiatta del villaggio (m) */ stradaVillaggioM: number }
/** Il fiume si passa a gruppi: corsa pari = chiatta carica, dispari = torna vuota a prendere gli altri. t = 0..1 dentro la corsa. */
export interface Traversata { corsa: number; gruppi: number; t: number }
export type QualeCarovana = "veio" | "metalli";
export type FaseCarovana = "andata" | "sosta" | "ritorno";
const FASI: FaseCarovana[] = ["andata", "sosta", "ritorno"];
export interface CarovanaSalvata { fase: FaseCarovana; fatto: number; carico: MerciKg; scambio: Scambio | null; /** assente = chiatta di Veio */ passaggio?: Passaggio }

export class Carovana {
  fase: FaseCarovana = "andata";
  /** tick già passati nella fase in corso */
  fatto = 0;
  /** com'è andato il baratto a Roma; null = non ancora arrivata, o nessuno scambio */
  scambio: Scambio | null = null;
  /** ferma sulla riva ad aspettare l'alba: di notte i traghettatori dormono (si ricava a ogni tick, non è stato) */
  aspetta = false;
  constructor(readonly dati: ViaggioDati, /** merci a bordo adesso */ readonly carico: MerciKg, readonly chiatte?: ChiatteDati, /** dove passa il Tevere, scelto alla partenza */ readonly passaggio: Passaggio = { tipo: "veio", id: 0 }) {}

  durata(f: FaseCarovana = this.fase): number {
    if (f === "sosta") return this.dati.sostaTick;
    return Math.round((f === "andata" ? this.dati.andataTick : this.dati.ritornoTick) * (this.mezzo?.tempo ?? 1));
  }
  /** a che punto della strada passa il Tevere: la chiatta del villaggio è molto più vicina a Roma del vecchio guado */
  get quotaFiume(): number { return this.passaggio.quota ?? this.dati.quotaFiume; }
  /** la barca del villaggio con cui passa, se passa da lì (nei salvataggi vecchi: la chiatta con la fune) */
  private get barca() { return this.passaggio.tipo === "chiatta" ? this.chiatte?.barche.find((b) => b.id === (this.passaggio.barca ?? "chiatta")) : undefined; }
  private get mezzo() { return this.passaggio.tipo === "chiatta" ? this.barca?.carovane : this.chiatte?.carovane[this.passaggio.tipo]; }
  /** cosa porta una corsa e quanti tick dura */
  get corsa() { return this.barca?.corsa ?? this.chiatte?.corsa; }
  /** quanti gruppi servono per passare con la chiatta; 0 = c'è un ponte, si passa tutti in fila */
  gruppi(): number {
    const C = this.corsa; if (!C || this.passaggio.tipo === "ponte") return 0;
    return Math.max(1, Math.ceil(this.dati.asini / C.asini), Math.ceil(this.dati.persone / C.persone));
  }
  /** tick fermi sul fiume (dentro la durata del viaggio) e tick di cammino prima di arrivarci */
  private fiume(): { prima: number; fermi: number } {
    const n = this.gruppi(), T = this.durata(), fermi = n ? Math.min(Math.floor(T * 0.5), (2 * n - 1) * this.corsa!.tick) : 0, q = this.quotaFiume;
    return { prima: Math.round((T - fermi) * (this.fase === "andata" ? 1 - q : q)), fermi };
  }
  /** sta passando il fiume con la chiatta? */
  traversata(): Traversata | null {
    if (this.fase === "sosta") return null;
    const { prima, fermi } = this.fiume(), k = this.fatto - prima; if (!fermi || k < 0 || k >= fermi) return null;
    const corse = 2 * this.gruppi() - 1, v = (k * corse) / fermi, corsa = Math.min(corse - 1, Math.floor(v));
    return { corsa, gruppi: this.gruppi(), t: v - corsa };
  }
  /** tick che mancano alla fine della fase (arrivo a Roma, partenza, arrivo a Veio) */
  resta(): number { return this.durata() - this.fatto; }
  /** dove si trova sulla strada: 0 = Roma, 1 = Veio */
  quota(): number {
    if (this.fase === "sosta") return 0;
    const { prima, fermi } = this.fiume(), fatto = this.fatto <= prima ? this.fatto : Math.max(prima, this.fatto - fermi), v = fatto / (this.durata() - fermi);
    return this.fase === "andata" ? 1 - v : v;
  }
  /** quota di strada per tick quando cammina */
  passo(): number { return this.fase === "sosta" ? 0 : 1 / (this.durata() - this.fiume().fermi); }

  /** un tick di viaggio; dice se in questo tick comincia a passare il fiume, è arrivata a Roma, è ripartita o è tornata a casa */
  avanza(buio = false): null | "imbarca" | "arrivata" | "ripartita" | "tornata" {
    this.aspetta = false; let imbarca = false;
    if (this.fase !== "sosta") {
      const { prima, fermi } = this.fiume();
      if (fermi && this.fatto === prima) { if (buio) { this.aspetta = true; return null; } imbarca = true; }
    }
    if (++this.fatto < this.durata()) return imbarca ? "imbarca" : null;
    if (this.fase === "ritorno") return "tornata";
    const prima = this.fase; this.fatto = 0; this.fase = prima === "andata" ? "sosta" : "ritorno";
    return prima === "andata" ? "arrivata" : "ripartita";
  }

  impronta(): number[] {
    const v = [0xca50, FASI.indexOf(this.fase), this.fatto];
    const merci = (o: MerciKg) => { v.push(-1); for (const k of Object.keys(o).sort()) { for (let i = 0; i < k.length; i++) v.push(k.charCodeAt(i)); v.push(Math.round(o[k] * 1e6)); } };
    if (this.passaggio.tipo !== "veio") v.push(-2, this.passaggio.tipo === "ponte" ? 1 : 2, this.passaggio.id, Math.round(this.quotaFiume * 1e4), ...(this.barca ? [this.chiatte!.barche.indexOf(this.barca)] : []));
    merci(this.carico); if (this.scambio) { merci(this.scambio.comprato); merci(this.scambio.venduto); }
    return v;
  }
  salva(): CarovanaSalvata {
    return { fase: this.fase, fatto: this.fatto, carico: { ...this.carico }, scambio: this.scambio && { comprato: { ...this.scambio.comprato }, venduto: { ...this.scambio.venduto } },
      ...(this.passaggio.tipo !== "veio" ? { passaggio: { ...this.passaggio } } : {}) };
  }
  static carica(dati: ViaggioDati, s: CarovanaSalvata, nota: (merce: string) => boolean, chiatte?: ChiatteDati): Carovana {
    const male = () => new Error("Salvataggio danneggiato: carovana non valida");
    const merci = (o: MerciKg): MerciKg => {
      if (!o || typeof o !== "object") throw male();
      for (const [k, q] of Object.entries(o)) if (!nota(k) || typeof q !== "number" || !Number.isFinite(q) || q < 0) throw male();
      return { ...o };
    };
    const p = s.passaggio, tipi: TipoPassaggio[] = ["ponte", "chiatta"];
    if (p && (!chiatte || !tipi.includes(p.tipo) || !Number.isInteger(p.id) || (p.quota !== undefined && !(p.quota > 0 && p.quota < 1)) || (p.barca !== undefined && !chiatte.barche.some((b) => b.id === p.barca && b.corsa.asini > 0)))) throw male();
    const c = new Carovana(dati, merci(s.carico), chiatte, p ? { ...p } : undefined);
    if (!FASI.includes(s.fase)) throw male();
    c.fase = s.fase;
    if (!Number.isInteger(s.fatto) || s.fatto < 0 || s.fatto >= c.durata()) throw male();
    c.fatto = s.fatto;
    if (s.scambio) c.scambio = { comprato: merci(s.scambio.comprato), venduto: merci(s.scambio.venduto) };
    return c;
  }
}
