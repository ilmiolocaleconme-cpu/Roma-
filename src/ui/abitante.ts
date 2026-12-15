// Scheda di un abitante toccato sulla mappa: chi è e dove lavora, solo da leggere.
// DECISO utente 2026-12-15: gli abitanti non hanno comandi propri; persone e animali si assegnano dalla scheda della zona
// (campo, taglio, cantiere, aia...). I comandi singoli resteranno per soldati, prefetti e personaggi particolari.
// Unica eccezione: chi era stato mandato a mano in un salvataggio vecchio si può restituire alla famiglia.
import type { AbitanteInfo, ToWorker } from "../sim/protocol";

const TIPI = ["Uomo", "Donna", "Anziano", "Bambino"];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function creaSchedaAbitante(send: (m: ToWorker) => void, chiusa: () => void) {
  const panel = document.getElementById("abitante")!;
  const body = document.getElementById("abitantebody")!;
  let id: number | null = null;
  let timer = 0;
  let firma = "";

  const chiudi = () => { panel.hidden = true; id = null; clearInterval(timer); chiusa(); };
  document.getElementById("abitanteX")!.addEventListener("click", chiudi);

  body.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b || id === null) return;
    if (b.dataset.a === "famiglia") send({ t: "lavoro", op: { op: "dirigi", persona: id, posto: null } });
    firma = "";
    setTimeout(() => id !== null && send({ t: "abitante", id }), 150);
  });

  return {
    apri(nuovo: number) {
      id = nuovo; firma = ""; panel.hidden = false;
      body.innerHTML = "<p>…</p>";
      send({ t: "abitante", id });
      clearInterval(timer);
      timer = window.setInterval(() => id !== null && send({ t: "abitante", id }), 1000);
    },
    chiudi,
    get aperta() { return id; },
    mostra(info: AbitanteInfo | null) {
      if (id === null) return;
      if (!info || info.id !== id) { if (!info) { body.innerHTML = "<p>Questa persona non c'è più.</p>"; } return; }
      const f = JSON.stringify(info);
      if (f === firma) return;
      firma = f;
      const cosa = !info.adulto ? (info.tipo === 3 ? "Gioca e aiuta in casa, al villaggio." : "Resta al villaggio, non lavora nei posti.")
        : info.alVillaggio ? "Resta al villaggio: l'hai tenuto fuori dal lavoro."
        : info.posto === 0 ? "Al villaggio: in questa giornata la famiglia non l'ha mandato a lavorare."
        : info.fase ? `Lavora: ${info.fase} — ${esc(info.postoNome)}.`
        : `Mandato a ${esc(info.postoNome)}, ma in questa giornata lì non c'è lavoro.`;
      const chi = info.diretto ? "Mandato a mano in una partita vecchia" : "Decide la famiglia, secondo le persone che hai chiesto nelle zone di lavoro";
      const esp = info.mestiere ? `<p>Mestiere: ${esc(info.mestiere)} · esperienza della famiglia ${info.esperienza}/100</p>` : "";
      const comandi = info.adulto && info.diretto ? '<div class="prow"><button data-a="famiglia">Restituisci alla famiglia</button></div>' : "";
      body.innerHTML = `
        <p><b>${TIPI[info.tipo] ?? "Persona"}</b> della famiglia ${info.famiglia} (${info.famigliaPersone} persone)</p>
        <p>${cosa}</p>${info.adulto ? `<p class="pnota">${chi}</p>` : ""}${esp}${comandi}`;
    },
  };
}
