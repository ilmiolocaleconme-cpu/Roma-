// Carovane: un viaggio vero, con le sue merci. Partono cariche, arrivano a Roma, barattano, tornano. Sono due: i mercanti di
// Veio e la carovana dei metalli, dalle miniere della Tolfa per Caere e Veio. Stesso codice, merci e durate diverse.
//
// È stato del nucleo: avanza di un tick alla volta, si salva ed entra nell'impronta. Qui non c'è la strada in metri (è nel
// pacchetto del territorio, che il nucleo non carica): la posizione è una quota della strada, 0 = Roma, 1 = il paese di partenza.
// Le merci stanno in un posto solo: o sulla carovana o nei magazzini (Filiera.scambia le sposta). Quando la carovana torna
// a casa escono dal gioco: Veio e la Tolfa non sono ancora simulate. Durate in data/filiera, commercio.viaggio e metalli.viaggio.
import type { MerciKg } from "./mestieri";
import type { Scambio } from "./filiera";

export interface ViaggioDati { andataTick: number; sostaTick: number; ritornoTick: number }
export type QualeCarovana = "veio" | "metalli";
export type FaseCarovana = "andata" | "sosta" | "ritorno";
const FASI: FaseCarovana[] = ["andata", "sosta", "ritorno"];
export interface CarovanaSalvata { fase: FaseCarovana; fatto: number; carico: MerciKg; scambio: Scambio | null }

export class Carovana {
  fase: FaseCarovana = "andata";
  /** tick già passati nella fase in corso */
  fatto = 0;
  /** com'è andato il baratto a Roma; null = non ancora arrivata, o nessuno scambio */
  scambio: Scambio | null = null;
  constructor(readonly dati: ViaggioDati, /** merci a bordo adesso */ readonly carico: MerciKg) {}

  durata(f: FaseCarovana = this.fase): number { return f === "andata" ? this.dati.andataTick : f === "sosta" ? this.dati.sostaTick : this.dati.ritornoTick; }
  /** tick che mancano alla fine della fase (arrivo a Roma, partenza, arrivo a Veio) */
  resta(): number { return this.durata() - this.fatto; }
  /** dove si trova sulla strada: 0 = Roma, 1 = Veio */
  quota(): number { return this.fase === "sosta" ? 0 : this.fase === "andata" ? 1 - this.fatto / this.durata() : this.fatto / this.durata(); }

  /** un tick di viaggio; dice se in questo tick è arrivata a Roma, è ripartita o è tornata a casa */
  avanza(): null | "arrivata" | "ripartita" | "tornata" {
    if (++this.fatto < this.durata()) return null;
    if (this.fase === "ritorno") return "tornata";
    const prima = this.fase; this.fatto = 0; this.fase = prima === "andata" ? "sosta" : "ritorno";
    return prima === "andata" ? "arrivata" : "ripartita";
  }

  impronta(): number[] {
    const v = [0xca50, FASI.indexOf(this.fase), this.fatto];
    const merci = (o: MerciKg) => { v.push(-1); for (const k of Object.keys(o).sort()) { for (let i = 0; i < k.length; i++) v.push(k.charCodeAt(i)); v.push(Math.round(o[k] * 1e6)); } };
    merci(this.carico); if (this.scambio) { merci(this.scambio.comprato); merci(this.scambio.venduto); }
    return v;
  }
  salva(): CarovanaSalvata {
    return { fase: this.fase, fatto: this.fatto, carico: { ...this.carico }, scambio: this.scambio && { comprato: { ...this.scambio.comprato }, venduto: { ...this.scambio.venduto } } };
  }
  static carica(dati: ViaggioDati, s: CarovanaSalvata, nota: (merce: string) => boolean): Carovana {
    const male = () => new Error("Salvataggio danneggiato: carovana non valida");
    const merci = (o: MerciKg): MerciKg => {
      if (!o || typeof o !== "object") throw male();
      for (const [k, q] of Object.entries(o)) if (!nota(k) || typeof q !== "number" || !Number.isFinite(q) || q < 0) throw male();
      return { ...o };
    };
    const c = new Carovana(dati, merci(s.carico));
    if (!FASI.includes(s.fase)) throw male();
    c.fase = s.fase;
    if (!Number.isInteger(s.fatto) || s.fatto < 0 || s.fatto >= c.durata()) throw male();
    c.fatto = s.fatto;
    if (s.scambio) c.scambio = { comprato: merci(s.scambio.comprato), venduto: merci(s.scambio.venduto) };
    return c;
  }
}
