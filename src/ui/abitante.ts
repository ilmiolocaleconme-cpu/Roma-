// Scheda di un abitante toccato sulla mappa: chi è, dove lavora, e comandi di gestione diretta.
// Non simula nulla: chiede la scheda al nucleo e manda comandi "dirigi".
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
    const a = b.dataset.a;
    if (a === "posto") {
      const sel = body.querySelector<HTMLSelectElement>("#abposto");
      const posto = sel ? Number(sel.value) : 0;
      if (posto > 0) send({ t: "lavoro", op: { op: "dirigi", persona: id, posto } });
    }
    else if (a === "villaggio") send({ t: "lavoro", op: { op: "dirigi", persona: id, posto: 0 } });
    else if (a === "famiglia") send({ t: "lavoro", op: { op: "dirigi", persona: id, posto: null } });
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
      const chi = info.diretto ? "Deciso da te (gestione diretta)" : "Deciso dalla famiglia";
      const esp = info.mestiere ? `<p>Mestiere: ${esc(info.mestiere)} · esperienza della famiglia ${info.esperienza}/100</p>` : "";
      const opz = info.posti.map((p) => `<option value="${p.id}"${p.id === info.posto ? " selected" : ""}>${esc(p.nome)}${p.zona ? "" : " (senza zona sulla mappa)"}</option>`).join("");
      const comandi = !info.adulto ? "" : `
        <div class="prow">${info.posti.length ? `<select id="abposto">${opz}</select><button data-a="posto">Manda qui</button>` : "<span class=\"pnota\">Nessun posto di lavoro: creane uno da Costruisci → Lavoro</span>"}</div>
        <div class="prow"><button data-a="villaggio">Resta al villaggio</button>${info.diretto ? '<button data-a="famiglia">Decide la famiglia</button>' : ""}</div>
        <p class="pnota">Il comando cambia chi lavora dalla prossima giornata di lavoro (ogni ~12 giorni); la persona si mette in cammino subito.</p>`;
      body.innerHTML = `
        <p><b>${TIPI[info.tipo] ?? "Persona"}</b> della famiglia ${info.famiglia} (${info.famigliaPersone} persone)</p>
        <p>${cosa}</p>${info.adulto ? `<p class="pnota">${chi}</p>` : ""}${esp}${comandi}`;
    },
  };
}
