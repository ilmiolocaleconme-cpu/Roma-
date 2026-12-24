// Scheda della carovana toccata sulla mappa: cosa porta, da dove viene, dove va e quando arriva. Solo da leggere.
import type { CarovanaVista } from "../render/viaggiatori";
import { dataDelGiorno } from "./data";
import { esc } from "./persone";
import { prossimaTappa } from "./segui";

export function creaSchedaCarovana(segui: () => void) {
  const panel = document.getElementById("carovana")!, body = document.getElementById("carovanabody")!, btn = document.getElementById("carovanasegui")!;
  let c: CarovanaVista | null = null, firma = "";
  const chiudi = () => { panel.hidden = true; c = null; };
  document.getElementById("carovanaX")!.addEventListener("click", chiudi);
  btn.addEventListener("click", segui);
  return {
    apri(q: CarovanaVista) { c = q; firma = ""; panel.hidden = false; this.aggiorna(false); },
    chiudi,
    aggiorna(seguita: boolean) {
      if (!c) return;
      const i = c.info; if (!i) { chiudi(); return; }
      const km = (i.quota * c.via.lunghezza / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 }), merci = esc(i.carico || "niente");
      const testo = `<p>${i.fase === "andata" ? "Da <b>Veio</b> a <b>Roma</b>" : i.fase === "sosta" ? "Ferma a <b>Roma</b>, viene da <b>Veio</b>" : "Da <b>Roma</b> a <b>Veio</b>"} · ${i.fase === "sosta" ? "poi torna a Veio" : `a ${km} km da Roma`}</p>
        <p>${i.fase === "sosta" ? "Riparte" : "Arriva"} il ${dataDelGiorno(i.giornoFine)} · ${prossimaTappa(i)}</p>
        <p>${i.fase === "ritorno" ? "Riporta" : "Porta"}: ${merci}</p>
        ${i.fase === "andata" ? "" : `<p class="pnota">${i.preso ? `A Roma ha lasciato ${esc(i.preso)} e ha avuto ${esc(i.dato ?? "")}` : "A Roma nessuno scambio: non serviva niente o mancava con che pagare"}.</p>`}`;
      if (testo !== firma) { firma = testo; body.innerHTML = testo; }
      btn.hidden = seguita;
    },
  };
}
