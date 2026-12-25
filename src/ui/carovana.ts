// Scheda della carovana (mercanti di Veio o metalli della Tolfa) toccata sulla mappa: cosa porta, da dove viene, dove va e quando arriva. Solo da leggere.
import type { CarovanaVista } from "../render/viaggiatori";
import { dataDelGiorno } from "./data";
import { esc } from "./persone";
import { traQuanto } from "./segui";

export function creaSchedaCarovana(segui: (c: CarovanaVista) => void) {
  const panel = document.getElementById("carovana")!, body = document.getElementById("carovanabody")!, btn = document.getElementById("carovanasegui")!;
  let c: CarovanaVista | null = null, firma = "";
  const chiudi = () => { panel.hidden = true; c = null; };
  document.getElementById("carovanaX")!.addEventListener("click", chiudi);
  btn.addEventListener("click", () => { if (c) segui(c); });
  return {
    apri(q: CarovanaVista) { c = q; firma = ""; panel.hidden = false; document.getElementById("carovananome")!.textContent = q.nome; panel.setAttribute("aria-label", q.nome); this.aggiorna(null); },
    chiudi,
    aggiorna(seguita: CarovanaVista | null) {
      if (!c) return;
      const i = c.info; if (!i) { chiudi(); return; }
      const km = (i.quota * c.via.lunghezza / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 }), merci = esc(i.carico || "niente");
      const tr = i.traversata, dove = i.passaggio.tipo === "ponte" ? "dal ponte di Roma" : i.passaggio.tipo === "chiatta" ? "con la chiatta di Roma" : "con la chiatta di Veio";
      const fiume = tr ? `<p>Passa il Tevere ${dove}: ${tr.corsa % 2 ? "la chiatta torna vuota" : `passa il gruppo ${tr.corsa / 2 + 1} di ${tr.gruppi}`}</p>` : `<p>Passa il Tevere ${dove}</p>`;
      const testo = `<p>${i.fase === "andata" ? `${c.casa.da} a Roma` : i.fase === "sosta" ? "Ferma a Roma" : `Da Roma ${c.casa.a}`} · ${i.fase === "sosta" ? `poi torna ${c.casa.a}` : `a ${km} km da Roma`}</p>
        <p>${i.fase === "sosta" ? "Riparte" : "Arriva"} il ${dataDelGiorno(i.giornoFine)} · ${traQuanto(i)}</p>
        ${fiume}
        <p>${i.fase === "ritorno" ? "Riporta" : "Porta"}: ${merci}</p>
        ${i.fase === "andata" ? "" : `<p class="pnota">${i.preso ? `A Roma ha lasciato ${esc(i.preso)} e ha avuto ${esc(i.dato ?? "")}` : "A Roma nessuno scambio: non serviva niente o mancava con che pagare"}.</p>`}`;
      if (testo !== firma) { firma = testo; body.innerHTML = testo; }
      btn.hidden = seguita === c;
    },
  };
}
