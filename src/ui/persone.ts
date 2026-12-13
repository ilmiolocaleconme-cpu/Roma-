// Pannello Persone: mostra l'economia calcolata nel nucleo e manda i comandi sui posti di lavoro.
// Non simula nulla: legge solo il riassunto che arriva con lo stato.
import type { EconomiaInfo, ToWorker } from "../sim/protocol";

const kg = (n: number) => n >= 10000 ? `${(n / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} t` : `${Math.round(n).toLocaleString("it-IT")} kg`;
const ha = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ha`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const NOMI: Record<string, string> = { farro: "Campo di farro", fave: "Campo di fave" };

export function creaPannelloPersone(send: (m: ToWorker) => void) {
  const panel = document.getElementById("persone")!;
  const body = document.getElementById("personebody")!;
  let ultimo: EconomiaInfo | null = null;
  let firma = "";

  document.getElementById("personeBtn")!.addEventListener("click", () => { panel.hidden = !panel.hidden; firma = ""; disegna(); });
  document.getElementById("personeX")!.addEventListener("click", () => { panel.hidden = true; });

  body.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b || !ultimo) return;
    const id = Number(b.dataset.id);
    const p = ultimo.posti.find((q) => q.id === id);
    switch (b.dataset.a) {
      case "piu": if (p) send({ t: "lavoro", op: { op: "lavoratori", id, n: p.voluti + 5 } }); break;
      case "meno": if (p) send({ t: "lavoro", op: { op: "lavoratori", id, n: Math.max(0, p.voluti - 5) } }); break;
      case "su": if (p) send({ t: "lavoro", op: { op: "priorita", id, p: p.priorita + 1 } }); break;
      case "giu": if (p) send({ t: "lavoro", op: { op: "priorita", id, p: p.priorita - 1 } }); break;
      case "chiudi": if (p) send({ t: "lavoro", op: { op: "chiudi", id } }); break;
      case "nuovo": {
        const tipo = (body.querySelector("#pnTipo") as HTMLSelectElement).value;
        const ettari = Number((body.querySelector("#pnHa") as HTMLInputElement).value) || 0;
        const n = Number((body.querySelector("#pnN") as HTMLInputElement).value) | 0;
        if (tipo === "bosco") send({ t: "lavoro", op: { op: "crea", tipo: "bosco", ettari: 0, lavoratori: n } });
        else send({ t: "lavoro", op: { op: "crea", tipo: "campo", coltura: tipo as "farro" | "fave", ettari, lavoratori: n } });
        break;
      }
    }
  });

  function disegna() {
    const e = ultimo;
    if (panel.hidden) return;
    if (!e) { body.innerHTML = "<p>Questa era non ha ancora l'economia.</p>"; return; }
    // ridisegna solo se qualcosa è cambiato, così il modulo per un posto nuovo non si svuota mentre si scrive
    const f = JSON.stringify(e);
    if (f === firma) return;
    const attivo = document.activeElement;
    if (attivo && body.contains(attivo) && attivo.tagName !== "BUTTON") return;
    firma = f;
    const u = e.ultimo;
    const avvisi: string[] = [];
    if (e.giorniDiCibo < 60) avvisi.push(`⚠ Cibo per ${e.giorniDiCibo} giorni`);
    if (u && u.copertura < 0.999) avvisi.push(`⚠ Fame: mangiato il ${Math.round(u.copertura * 100)}% del necessario`);
    if (u?.freddo) avvisi.push("⚠ Famiglie al freddo senza legna");
    if (u && u.persoHa > 0.05) avvisi.push(`⚠ Raccolto perso nei campi: ${ha(u.persoHa)}`);
    if (u?.sementeMancante) avvisi.push("⚠ Manca la semente nel granaio");
    if (u && u.persoCovoniKg > 0) avvisi.push(`⚠ Covoni non trebbiati, marciti: ${kg(u.persoCovoniKg)}`);
    if (u && u.fuoriCapienzaKg > 0) avvisi.push(`⚠ Granaio pieno: buttati ${kg(u.fuoriCapienzaKg)}`);
    body.innerHTML = `
      <p><b>${e.popolazione}</b> persone in ${e.famiglie} famiglie: ${e.uomini} uomini, ${e.donne} donne, ${e.anziani} anziani, ${e.bambini} bambini.</p>
      <p>Adulti al lavoro nell'ultima giornata: <b>${e.occupati}</b> su ${e.adulti}.</p>
      <p>Scorte (case + granaio): farro ${kg(e.scorte.farro)}, fave ${kg(e.scorte.fave)}, legna ${kg(e.scorte.legna)} · cibo per <b>${e.giorniDiCibo}</b> giorni.</p>
      ${u ? `<p class="pu">Ultima giornata (${e.giorniPasso} giorni): nati ${u.nati}, morti ${u.morti}${u.mortiFame ? ` (di fame ${u.mortiFame})` : ""}${u.mortiFreddo ? ` (di freddo ${u.mortiFreddo})` : ""}${u.aratoHa > 0.05 ? ` · arati ${ha(u.aratoHa)}` : ""}${u.seminatoHa > 0.05 ? ` · seminati ${ha(u.seminatoHa)}` : ""}${u.sarchiatoHa > 0.05 ? ` · sarchiati ${ha(u.sarchiatoHa)}` : ""}${u.raccoltoKg ? ` · mietuti ${kg(u.raccoltoKg)}` : ""}${u.trebbiatoKg ? ` · trebbiati ${kg(u.trebbiatoKg)}` : ""}${u.perditeKg ? ` · rovinati in magazzino ${kg(u.perditeKg)}` : ""}${u.legnaKg ? ` · legna ${kg(u.legnaKg)}` : ""}</p>` : "<p class=\"pu\">La prima giornata non è ancora finita.</p>"}
      ${avvisi.map((a) => `<p class="pavv">${esc(a)}</p>`).join("")}
      <h3>Posti di lavoro</h3>
      ${e.posti.length ? "" : "<p>Nessuno: tutti gli adulti restano a casa.</p>"}
      ${e.posti.map((p) => `<div class="pposto">
        <div><b>${p.tipo === "bosco" ? "Taglio del bosco" : esc(NOMI[p.coltura ?? ""] ?? "Campo")}</b>${p.tipo === "campo" ? ` · ${ha(p.ettari)} · arati ${ha(p.aratoHa)}, seminati ${ha(p.seminatoHa)}, sarchiati ${ha(p.sarchiatoHa)}${p.raccoltoHa ? `, mietuti ${ha(p.raccoltoHa)}` : ""}${p.covoniKg ? `, covoni ${kg(p.covoniKg)}` : ""}` : ""} · priorità ${p.priorita}</div>
        <div class="prow"><button data-a="meno" data-id="${p.id}" aria-label="Meno persone">−5</button><span>${p.voluti} persone</span><button data-a="piu" data-id="${p.id}" aria-label="Più persone">+5</button>
        <button data-a="su" data-id="${p.id}" aria-label="Priorità più alta">▲</button><button data-a="giu" data-id="${p.id}" aria-label="Priorità più bassa">▼</button>
        <button data-a="chiudi" data-id="${p.id}">Chiudi</button></div></div>`).join("")}
      <h3>Nuovo posto</h3>
      <div class="prow"><select id="pnTipo" aria-label="Tipo"><option value="farro">Campo di farro</option><option value="fave">Campo di fave</option><option value="bosco">Taglio del bosco</option></select>
      <label>ettari <input id="pnHa" type="number" min="0" max="1000" step="1" value="10" inputmode="numeric"></label>
      <label>persone <input id="pnN" type="number" min="0" max="5000" step="1" value="10" inputmode="numeric"></label>
      <button data-a="nuovo">Crea</button></div>
      <p class="pnota">I campi non sono ancora disegnati sulla mappa: per ora contano solo ettari e persone. Farro: aratura ago–nov, semina ott–nov, sarchiatura gen–mar, mietitura giu–lug, trebbiatura fino a set. Fave: aratura lug–nov, semina nov–gen, sarchiatura feb–apr, mietitura mag–giu, trebbiatura fino ad ago. Numeri [Ipotesi].</p>`;
  }

  return {
    aggiorna(e: EconomiaInfo | null) { ultimo = e; disegna(); },
  };
}
