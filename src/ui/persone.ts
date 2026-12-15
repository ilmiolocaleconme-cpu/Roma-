// Pannello Persone: mostra l'economia calcolata nel nucleo e manda i comandi sui posti di lavoro.
// Non simula nulla: legge solo il riassunto che arriva con lo stato.
import type { EconomiaInfo, ToWorker } from "../sim/protocol";

const kg = (n: number) => n >= 10000 ? `${(n / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} t` : `${Math.round(n).toLocaleString("it-IT")} kg`;
const ha = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ha`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const dove = (p: EconomiaInfo["posti"][number]) => p.zona || p.cantiere
  ? `${Math.round(p.distanzaM).toLocaleString("it-IT")} m dal villaggio${p.resa < 0.995 ? ` (${p.tipo === "bosco" ? "rende" : "lavoro utile"} ${Math.round(p.resa * 100)}%)` : ""}`
  : "vicino al villaggio";
const NOMI: Record<string, string> = { farro: "Campo di farro", fave: "Campo di fave" };

/** buoi sui campi (a coppie, per arare), buoi a strascico e asini col basto sui tagli di legna; niente nei cantieri e nel debbio */
function rigaAnimali(p: EconomiaInfo["posti"][number], e: EconomiaInfo): string {
  const A = e.animali;
  if (!A || p.tipo === "cantiere" || (p.tipo === "bosco" && p.debbio)) return "";
  const liberi = (sp: "bue" | "asino" | "cavallo") => A.adulti[sp] - A.alLavoro[sp];
  const voce = (sp: "bue" | "asino" | "cavallo", passo: number, nome: string) =>
    `<button data-a="animale" data-sp="${sp}" data-d="${-passo}" data-id="${p.id}" aria-label="Meno ${nome}" ${p.animali[sp] <= 0 ? "disabled" : ""}>−${passo}</button><span>${p.animali[sp]} ${nome}</span><button data-a="animale" data-sp="${sp}" data-d="${passo}" data-id="${p.id}" aria-label="Più ${nome}" ${liberi(sp) < passo ? "disabled" : ""}>+${passo}</button>`;
  const voci = p.tipo === "campo" ? [voce("bue", 2, "buoi")] : [voce("bue", 1, "buoi"), voce("asino", 1, "asini"), ...(A.cavalliDaSoma ? [voce("cavallo", 1, "cavalli")] : [])];
  const nota = p.tipo === "campo" ? `una coppia col bifolco ara ${(0.25).toLocaleString("it-IT")} ha al giorno` : "buoi a strascico, asini col basto: portano la legna, le persone tagliano e li guidano";
  return `<div class="prow">${voci.join("")}</div><p class="pnota">${nota} · liberi: ${liberi("bue")} buoi, ${liberi("asino")} asini</p>`;
}

export function creaPannelloPersone(send: (m: ToWorker) => void, disegnaSullaMappa: (tipo: "farro" | "fave" | "bosco" | "disbosca" | "debbio") => void) {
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
      case "animale": if (p) {
        const sp = b.dataset.sp as "bue" | "asino" | "cavallo", d = Number(b.dataset.d);
        send({ t: "lavoro", op: { op: "animali", id, specie: sp, n: Math.max(0, p.animali[sp] + d) } });
      } break;
      case "nuovo": disegnaSullaMappa(b.dataset.tipo as "farro" | "fave" | "bosco" | "disbosca" | "debbio"); break;
    }
  });

  function disegna() {
    const e = ultimo;
    if (panel.hidden) return;
    if (!e) { body.innerHTML = "<p>Questa era non ha ancora l'economia.</p>"; return; }
    // ridisegna solo se qualcosa è cambiato, così il modulo per un posto nuovo non si svuota mentre si scrive
    const f = JSON.stringify(e);
    if (f === firma) return;
    firma = f;
    const u = e.ultimo;
    const avvisi: string[] = [];
    if (e.giorniDiCibo < 60) avvisi.push(`⚠ Cibo per ${e.giorniDiCibo} giorni`);
    if (u && u.copertura < 0.999) avvisi.push(`⚠ Fame: mangiato il ${Math.round(u.copertura * 100)}% del necessario`);
    if (u?.freddo) avvisi.push("⚠ Famiglie al freddo senza legna");
    if (u && u.persoHa > 0.05) avvisi.push(`⚠ Raccolto perso nei campi: ${ha(u.persoHa)}`);
    if (u?.sementeMancante) avvisi.push("⚠ Manca la semente nel granaio");
    if (u && u.persoCovoniKg > 0) avvisi.push(`⚠ Covoni non trebbiati, marciti: ${kg(u.persoCovoniKg)}`);
    if (e.fuoco && e.fuoco.accese > 0) avvisi.push(`🔥 Fuoco acceso: ${e.fuoco.accese} celle da 10 m bruciano adesso`);
    if (e.fuoco && e.fuoco.fuoriZonaHa > 0) avvisi.push(`⚠ Il fuoco è uscito dalle zone di debbio: ${ha(e.fuoco.fuoriZonaHa)} di bosco bruciati in tutto`);
    const lontani = e.posti.filter((p) => p.voluti > 0 && p.resa < 0.75);
    if (lontani.length) avvisi.push(`⚠ ${lontani.length === 1 ? "Un posto è lontano" : `${lontani.length} posti sono lontani`}: più di un quarto della giornata se ne va in cammino`);
    if (u && u.boscoVuoto > 0) avvisi.push("⚠ Taglio senza legna: gli alberi della zona sono finiti, disegna un taglio altrove o aspetta che ricresca");
    if (u && u.fuoriCapienzaKg > 0) avvisi.push(`⚠ Granaio pieno: buttati ${kg(u.fuoriCapienzaKg)}`);
    body.innerHTML = `
      <p><b>${e.popolazione}</b> persone in ${e.famiglie} famiglie: ${e.uomini} uomini, ${e.donne} donne, ${e.anziani} anziani, ${e.bambini} bambini.</p>
      <p>Adulti al lavoro nell'ultima giornata: <b>${e.occupati}</b> su ${e.adulti}.</p>
      <p>Scorte (case + granaio): farro ${kg(e.scorte.farro)}, fave ${kg(e.scorte.fave)}, legna ${kg(e.scorte.legna)} · cibo per <b>${e.giorniDiCibo}</b> giorni.</p>
      ${u ? `<p class="pu">Ultima giornata (${e.giorniPasso} giorni): nati ${u.nati}, morti ${u.morti}${u.mortiFame ? ` (di fame ${u.mortiFame})` : ""}${u.mortiFreddo ? ` (di freddo ${u.mortiFreddo})` : ""}${u.aratoHa > 0.05 ? ` · arati ${ha(u.aratoHa)}` : ""}${u.seminatoHa > 0.05 ? ` · seminati ${ha(u.seminatoHa)}` : ""}${u.sarchiatoHa > 0.05 ? ` · sarchiati ${ha(u.sarchiatoHa)}` : ""}${u.raccoltoKg ? ` · mietuti ${kg(u.raccoltoKg)}` : ""}${u.trebbiatoKg ? ` · trebbiati ${kg(u.trebbiatoKg)}` : ""}${u.perditeKg ? ` · rovinati in magazzino ${kg(u.perditeKg)}` : ""}${u.legnaKg ? ` · legna ${kg(u.legnaKg)}` : ""}${u.camminoGiorni ? ` · ${u.camminoGiorni} giornate-uomo in cammino e trasporto` : ""}</p>` : "<p class=\"pu\">La prima giornata non è ancora finita.</p>"}
      ${avvisi.map((a) => `<p class="pavv">${esc(a)}</p>`).join("")}
      <h3>Posti di lavoro</h3>
      ${e.posti.length ? "" : "<p>Nessuno: tutti gli adulti restano a casa.</p>"}
      ${e.posti.map((p) => `<div class="pposto">
        <div>${p.cantiere ? `<b>Cantiere: ${esc(p.cantiere.nome)}</b> · fatto ${Math.round(p.cantiere.fatto * 100)}%${p.cantiere.strati > 1 ? ` · strato ${p.cantiere.strato} di ${p.cantiere.strati}` : ""} · mancano ${p.cantiere.restaGiornate.toLocaleString("it-IT")} giornate-uomo · ${dove(p)} · priorità ${p.priorita}</div>` : `<b>${p.tipo === "bosco" ? (p.disbosca ? (p.debbio ? "Debbio" : "Disboscamento") : "Taglio del bosco") : esc(NOMI[p.coltura ?? ""] ?? "Campo")}</b>${p.tipo === "campo" ? ` · ${ha(p.ettari)} · puliti ${ha(p.pulitoHa)}, arati ${ha(p.aratoHa)}${p.coltura === "farro" ? `, arati di traverso ${ha(p.arato2Ha)}` : ""}, erpicati ${ha(p.erpicatoHa)}, seminati ${ha(p.seminatoHa)}, sarchiati ${ha(p.sarchiatoHa)}${p.raccoltoHa ? `, mietuti ${ha(p.raccoltoHa)}` : ""}${p.covoniKg ? `, covoni ${kg(p.covoniKg)}` : ""}` : ` · ${ha(p.ettari)} di bosco${p.legnaRestaKg !== null ? ` · legna in piedi ${kg(p.legnaRestaKg)}` : ""}`} · ${dove(p)} · priorità ${p.priorita}</div>`}
        <div class="prow"><button data-a="meno" data-id="${p.id}" aria-label="Meno persone">−5</button><span>${p.voluti} persone</span><button data-a="piu" data-id="${p.id}" aria-label="Più persone">+5</button>
        <button data-a="su" data-id="${p.id}" aria-label="Priorità più alta">▲</button><button data-a="giu" data-id="${p.id}" aria-label="Priorità più bassa">▼</button>
        <button data-a="chiudi" data-id="${p.id}">Chiudi</button></div>${rigaAnimali(p, e)}</div>`).join("")}
      <h3>Nuovo posto: disegnalo sulla mappa</h3>
      <div class="prow"><button data-a="nuovo" data-tipo="farro">Campo di farro</button><button data-a="nuovo" data-tipo="fave">Campo di fave</button><button data-a="nuovo" data-tipo="bosco">Taglio del bosco</button><button data-a="nuovo" data-tipo="disbosca">Disbosca, porta la legna</button><button data-a="nuovo" data-tipo="debbio">Debbio, brucia</button></div>
      <p class="pnota">Disegna col dito il contorno della zona sulla mappa: i campi contano solo la terra libera e asciutta (prato), il taglio solo bosco e macchia. Il cammino dal villaggio sul Palatino toglie ore di lavoro; la legna si porta a spalla, un carico per viaggio. Il taglio prende gli alberi vecchi e adulti e lascia i ceppi: il bosco ricresce. Disbosca taglia tutto, porta a casa la legna e cava i ceppi (lento); il debbio brucia tutto sul posto (molto più veloce, niente legna). A lavoro finito il posto si chiude e la terra è libera per un campo. I campi seminati di partenza sono sulla terra libera più vicina al villaggio. Scavi, riporti, fossati e opere sono cantieri: la terra cambia man mano che le persone ci lavorano (1,5 m³ di scavo, 1 m³ di riporto, 0,5 m³ di muro per giornata, 1,5 giornate per 2 m di palizzata, [Ipotesi]). Prima della semina, nella finestra di aratura, si fa in ordine: pulizia, prima aratura, aratura di traverso (solo farro), erpicatura; ogni lavoro va solo dove è finito il precedente. Farro: aratura ago–nov, semina ott–nov, sarchiatura gen–mar, mietitura giu–lug, trebbiatura fino a set. Fave: aratura lug–nov, semina nov–gen, sarchiatura feb–apr, mietitura mag–giu, trebbiatura fino ad ago. Numeri [Ipotesi].</p>`;
  }

  return {
    aggiorna(e: EconomiaInfo | null) { ultimo = e; disegna(); },
  };
}
