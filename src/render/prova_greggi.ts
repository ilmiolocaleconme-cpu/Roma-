// PROVVISORIO, solo per vedere gli animali prima dell'aggancio al nucleo: fa girare il movimento delle greggi
// (src/sim/greggi_moto.ts) nella pagina invece che nel worker, con 4 greggi di partenza al pascolo attorno a un punto.
// Niente nascite, morti né prodotti qui: quelli sono in src/core/greggi.ts e arriveranno col messaggio {t:"greggi"}
// quando il nucleo li aggancia. Da togliere (con il pulsante ☰ → Greggi di prova) a quel punto.
import { MotoGreggi, type GreggeDaMuovere } from "../sim/greggi_moto";
import type { SpecieGregge } from "../core/greggi";
import datiJson from "../../data/greggi/eta_regia.json";
import type { AnimaliRenderer } from "./animali";

type Dati = { specie: Record<SpecieGregge, { velocitaMs: number; raggioM: number }>; inizio: { specie: SpecieGregge; adulti: number; giovani: number }[] };
const dati = datiJson as unknown as Dati;

export class ProvaGreggi {
  private moto: MotoGreggi;
  private acc = 0; private ticks = 0;
  constructor(size: number, cellaM: number, centro: [number, number], private animali: AnimaliRenderer) {
    this.moto = new MotoGreggi(size, cellaM, dati.specie);
    const lista: GreggeDaMuovere[] = dati.inizio.map((g, i) => {
      // ogni gregge ha un prato tondo di 35 m di raggio, a 60 m dal punto in 4 direzioni; recinto al punto
      const a = (i / dati.inizio.length) * Math.PI * 2, r = 60 / cellaM, rz = 35 / cellaM;
      const zx = centro[0] + Math.cos(a) * r, zy = centro[1] + Math.sin(a) * r;
      const celle: number[] = [];
      for (let y = Math.floor(zy - rz); y <= zy + rz; y++) for (let x = Math.floor(zx - rz); x <= zx + rz; x++)
        if (x >= 0 && y >= 0 && x < size && y < size && Math.hypot(x - zx, y - zy) <= rz) celle.push(y * size + x);
      return { id: i + 1, specie: g.specie, capi: g.adulti + g.giovani, celleZona: Int32Array.from(celle), recinto: centro, alPascolo: true };
    });
    this.moto.imposta(lista);
    for (let t = 0; t < 400; t++) this.moto.tick(); // già sparsi un po' quando si accende
    this.animali.imposta(this.moto.stato());
  }
  /** dt in secondi reali, ritmo = velocità del gioco */
  aggiorna(dt: number, ritmo: number) {
    this.acc += Math.min(0.5, dt) * 10 * ritmo;
    while (this.acc >= 1) {
      this.acc--; this.moto.tick();
      if (++this.ticks % 10 === 0) this.animali.imposta(this.moto.stato());
    }
  }
}
