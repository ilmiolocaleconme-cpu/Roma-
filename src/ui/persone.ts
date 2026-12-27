// Pannello Magazzini (era Persone): scorte e capienze calcolate nel nucleo, avvisi, posti di lavoro (comandi nella scheda del tocco).
// Non simula nulla: legge solo il riassunto che arriva con lo stato.
import type { Contributo, RegolaGranaio } from "../core/terra";
import type { EconomiaInfo, ToWorker } from "../sim/protocol";

export const kg = (n: number) => n >= 10000 ? `${(n / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} t` : `${Math.round(n).toLocaleString("it-IT")} kg`;
export const ha = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ha`;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const dove = (p: EconomiaInfo["posti"][number]) => p.zona || p.cantiere
  ? `${Math.round(p.distanzaM).toLocaleString("it-IT")} m dal villaggio${p.resa < 0.995 ? ` (${p.tipo === "bosco" ? "rende" : "lavoro utile"} ${Math.round(p.resa * 100)}%)` : ""}`
  : "vicino al villaggio";
const NOMI: Record<string, string> = { farro: "Campo di farro", fave: "Campo di fave" };

/** buoi sui campi (a coppie, per arare), buoi a strascico e asini col basto sui tagli di legna; niente nei cantieri e nel debbio */
export function rigaAnimali(p: EconomiaInfo["posti"][number], e: EconomiaInfo): string {
  const A = e.animali;
  if (!A || (p.tipo === "cantiere" && !p.edificio && !p.portaTerra) || p.demolizione || p.tipo === "pascolo" || p.tipo === "fieno" || p.tipo === "coltura" || p.tipo === "traghetto" || p.tipo === "bottega" || (p.tipo === "bosco" && p.debbio)) return "";
  const liberi = (sp: "bue" | "asino" | "cavallo") => A.adulti[sp] - A.alLavoro[sp];
  const voce = (sp: "bue" | "asino" | "cavallo", passo: number, nome: string) =>
    `<button data-a="animale" data-sp="${sp}" data-d="${-passo}" data-id="${p.id}" aria-label="Meno ${nome}" ${p.animali[sp] <= 0 ? "disabled" : ""}>−${passo}</button><span>${p.animali[sp]} ${nome}</span><button data-a="animale" data-sp="${sp}" data-d="${passo}" data-id="${p.id}" aria-label="Più ${nome}" ${liberi(sp) < passo ? "disabled" : ""}>+${passo}</button>`;
  const voci = p.tipo === "campo" ? [voce("bue", 2, "buoi")] : [voce("bue", 1, "buoi"), voce("asino", 1, "asini"), ...(A.cavalliDaSoma ? [voce("cavallo", 1, "cavalli")] : [])];
  const nota = p.tipo === "campo" ? `una coppia col bifolco ara ${(0.25).toLocaleString("it-IT")} ha al giorno; per portare i covoni assegna gli animali all'aia (tocca l'aia)`
    : p.tipo === "acqua" ? "una persona guida tre asini con gli otri, o un bue con la slitta degli orci; chi resta senza bestie porta due brocche"
    : p.tipo === "cantiere" && p.portaTerra ? "buoi a strascico, asini col basto: portano la terra o le pietre dell'opera, le persone scavano, caricano e li guidano"
    : p.tipo === "cantiere" ? "buoi a strascico, asini col basto: portano argilla, pietre e paglia, le persone scavano, caricano e li guidano"
    : "buoi a strascico, asini col basto: portano la legna, le persone tagliano e li guidano";
  return `<div class="prow">${voci.join("")}</div><p class="pnota">${nota} · liberi: ${liberi("bue")} buoi, ${liberi("asino")} asini</p>`;
}

/** un posto di lavoro con i suoi comandi (persone, priorità, chiudi, animali): lo usa anche la scheda del tocco */
/** di quante persone cambia un posto a ogni tocco: i pastori sono pochi */
const passoPersone = (p: EconomiaInfo["posti"][number]) => (p.tipo === "pascolo" || p.tipo === "bottega" || p.tipo === "traghetto" || p.tipo === "acqua" ? 1 : 5);
const SPECIE_PL: Record<string, string> = { pecora: "pecore", capra: "capre", maiale: "maiali", bue: "buoi", asino: "asini", cavallo: "cavalli" };
/** riga di un pascolo: gregge, pastori al lavoro e consigliati, cibo */
function rigaPascolo(p: EconomiaInfo["posti"][number]): string {
  const g = p.pascolo;
  if (!g) return "<b>Pascolo</b>";
  return `<b>Pascolo</b> · ${g.adulti} ${SPECIE_PL[g.specie] ?? g.specie} adulti e ${g.giovani} giovani${g.cani ? ` · ${g.cani} cani` : ""} · ${ha(p.ettari)} di erba buona · pastori al lavoro ${g.pastori}, ne servono ${g.consigliati}${g.cani ? " (ogni cane vale mezzo pastore)" : ""} · cibo dell'ultimo mese ${Math.round(g.quotaCibo * 100)}%${doveBevono(g)}${g.stazzoCapi >= 0 ? ` · lo stazzo ne tiene ${g.stazzoCapi}` : ""} · priorità ${p.priorita}`;
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const LAVORO_VIGNA: Record<string, string> = { piantagione: "si pianta", cura: "potatura, legatura e zappatura", raccoltaFrutti: "raccolta" };
/** riga di una vigna o di un oliveto: piantagione, età, cura dell'anno, lavoro del mese */
function rigaVigna(p: EconomiaInfo["posti"][number]): string {
  const v = p.vigna, nome = p.tipo === "coltura" && v?.pianta === "olivo" ? "Oliveto" : "Vigna";
  if (!v) return `<b>${nome}</b>`;
  const pl = v.pianta === "vite" ? "viti" : "olivi";
  const stato = v.daPiantare > 0
    ? `da piantare: mancano ${v.daPiantare.toLocaleString("it-IT")} giornate su ${v.piantaTot.toLocaleString("it-IT")} (si pianta solo a ${v.mesiPianta.map((m) => MESI[m]).join(", ")})`
    : `${v.piante.toLocaleString("it-IT")} ${pl} di ${v.anni} anni${v.anni < v.primoFruttoAnni ? ` · frutto dal ${v.primoFruttoAnni}° anno` : ""} · cura dell'anno ${Math.round(v.cura * 100)}%${v.fruttoAppeso ? ` · ${kg(v.fruttoAppeso)} di ${v.pianta === "vite" ? "uva" : "olive"} ancora sulle piante` : ""}`;
  const mese = v.lavoroMese ? ` · questo mese: ${LAVORO_VIGNA[v.lavoroMese] ?? v.lavoroMese}, ${v.fatteMese.toLocaleString("it-IT")} giornate fatte su ${v.giornateMese.toLocaleString("it-IT")}` : " · questo mese niente da fare";
  return `<b>${nome}</b> · ${ha(p.ettari)} · ${stato}${mese} · raccolta a ${v.mesiRaccolta.map((m) => MESI[m]).join(" e ")}: quel che resta sulla pianta si perde · ${dove(p)} · priorità ${p.priorita}`;
}

/** riga di una bottega: cosa ha fatto o perché è ferma, e la scelta di cosa fare */
function rigaBottega(p: EconomiaInfo["posti"][number]): string {
  const b = p.bottega;
  if (!b) return "<b>Bottega</b>";
  const stato = b.ferma ? `<b>ferma</b>: ${esc(b.ferma)}` : b.ultima ? `ultima giornata: ${esc(b.ultima)}` : p.voluti ? "nessuno al lavoro nell'ultima giornata" : "senza persone";
  return `<b>${esc(b.nome)}</b> · ${stato}${b.max !== null ? ` · posti ${b.max}` : ""} · priorità ${p.priorita}`;
}
function sceltaBottega(p: EconomiaInfo["posti"][number]): string {
  const b = p.bottega;
  if (!b) return "";
  const v = (id: string, nome: string, si: boolean) => `<button data-a="ricetta" data-id="${p.id}" data-r="${id}" aria-pressed="${si}" ${si ? "disabled" : ""}>${si ? "✓ " : ""}${esc(nome)}</button>`;
  return `<div class="prow" style="flex-wrap:wrap">${v("", "Decide la bottega", b.ricetta === null)}${b.ricette.map((r) => v(r.id, r.nome, b.ricetta === r.id)).join("")}</div><p class="pnota">"Decide la bottega" fa quello che manca di più e si ferma quando le scorte bastano. Una ricetta scelta da te va avanti finché ci sono le materie.</p>`;
}

const maiu = (s: string) => s[0].toUpperCase() + s.slice(1);
const portata = (b: { asini: number; persone: number; capi: number }) => `${b.asini ? `${b.asini} ${b.asini > 1 ? "asini" : "asino"} e ${b.persone} persone, o ${b.capi} pecore` : `${b.persone} persone, niente bestie`} a corsa`;
/** la barca che c'è e quelle più grandi, con l'esperienza che manca */
function rigaBarche(p: EconomiaInfo["posti"][number]): string {
  const t = p.traghetto!, riga = (b: (typeof t.altre)[number]) => `<div class="prow" style="flex-wrap:wrap"><span><b>${esc(maiu(b.nome))}</b> · ${portata(b)}<br>${b.ok ? `${kg(b.legnaKg)} di legna, circa ${b.giorniStimati} giorni con 8 persone` : `manca esperienza: ${esc(b.manca)}`}</span>${b.ok && !t.nuova ? `<button data-a="barcaNuova" data-id="${p.id}" data-b="${b.id}">Costruisci</button>` : ""}</div>`;
  return `<p>Porta ${portata(t.barca)}.${t.nuova ? ` In cantiere: ${esc(t.nuova.nome)}, fatta al ${Math.round(t.nuova.fatto * 100)}%; intanto questa continua.` : ""}</p>${t.altre.length ? `<p class="pnota">Barche più grandi (esperienza della famiglia che traghetta e dei carpentieri migliori). I carpentieri imparano nella loro bottega, anche riparando questa barca, e nei cantieri in legno:</p>${t.altre.map(riga).join("")}` : ""}`;
}

/** quanto è lontana l'acqua di un gregge e quanto gli costa */
export function doveBevono(g: { acquaM?: number; quotaAcqua?: number }): string {
  if (g.acquaM === undefined) return ""; const meno = Math.round((1 - (g.quotaAcqua ?? 1)) * 100);
  return ` · ${g.acquaM < 0 ? "<b>niente acqua vicina</b>" : `bevono a ${g.acquaM} m`}${meno >= 1 ? `: <b>latte e nascite ${meno}% in meno</b>` : ""}`;
}
/** com'è l'acqua, in parole: buona, torbida, cattiva; e il motivo */
const MOTIVO: Record<string, string> = { pioggia: "torbida per la pioggia", case: "case troppo vicine", bestie: "bestie troppo vicine", palude: "palude vicina", "acqua versata": "ci è stata versata acqua sporca" };
export function comeAcqua(a: { qualita: number; sicura: number; perche: string[] }): string {
  const perche = a.perche.map((p) => MOTIVO[p] ?? `sporcata dalla ${p}`).join(", ");
  return `${a.qualita < a.sicura ? "<b>⚠ cattiva</b>" : a.qualita < 85 ? "discreta" : "buona"}${perche ? ` (${esc(perche)})` : ""}`;
}
/** divieti chiesti e rifiutati perché qualcuno resterebbe senz'acqua: il secondo tocco vieta comunque */
const chiesti = new Set<string>();
export function bottoneVieta(a: { chiave: string; vietato: boolean }): string {
  if (a.vietato) chiesti.delete(a.chiave);
  return `<button data-a="vietaAcqua" data-k="${esc(a.chiave)}" data-v="${a.vietato ? 0 : 1}">${a.vietato ? "Permetti" : chiesti.has(a.chiave) ? "Vieta comunque" : "Vieta"}</button>`;
}
/** acquaioli: dove vanno, quanta acqua portano, e la scelta fra Tevere e fonte */
function rigaAcquaioli(p: EconomiaInfo["posti"][number]): string {
  const a = p.acqua; if (!a) return "<b>Acquaioli</b>"; const n = (x: number) => x.toLocaleString("it-IT"), v = (f: "tevere" | "fonte", nome: string) => `<button data-a="fonteAcqua" data-c="${a.cisterna}" data-f="${f}" aria-pressed="${a.fonte === f}" ${a.fonte === f ? "disabled" : ""}>${a.fonte === f ? "✓ " : ""}${nome}</button>`;
  const chi = [a.guide ? `${a.guide} con ${[a.asini ? `${a.asini} ${a.asini === 1 ? "asino" : "asini"}` : "", a.buoi ? `${a.buoi} ${a.buoi === 1 ? "bue" : "buoi"}` : ""].filter(Boolean).join(" e ")}` : "", a.aSpalla ? `${a.aSpalla} a spalla` : ""].filter(Boolean).join(", ");
  return `<b>Acquaioli</b> · ${!a.nome ? "<b>nessuna acqua raggiungibile</b>" : a.piena ? `cisterna piena: fanno altro` : chi ? `${chi}: portano <b>${n(a.litri)} litri</b> al giorno da ${esc(a.nome)}, ${n(a.m)} m, un giro in ${a.minuti} minuti` : `nessuno al lavoro; l'acqua sta a ${n(a.m)} m, ${esc(a.nome)}`} · priorità ${p.priorita}${a.nome ? `<br>Acqua che portano: ${comeAcqua(a)}` : ""}<div class="prow">${v("tevere", "Dal Tevere")}${v("fonte", "Dalla fonte vicina")}</div>`;
}

export function bloccoPosto(p: EconomiaInfo["posti"][number], e: EconomiaInfo): string {
  return `<div class="pposto">
        <div>${p.isolato ? `<p class="pavv">⚠ Oltre il fiume: oggi non si passa, qui non lavora nessuno.</p>` : ""}${p.tipo === "acqua" ? rigaAcquaioli(p) : p.tipo === "traghetto" ? `<b>${esc(maiu(p.traghetto?.barca.nome ?? "Traghetto"))}</b> · ${p.traghetto?.ferma ? `ferma: ${esc(p.traghetto.ferma)}` : "traghetta"} · ${p.traghetto?.presenti ?? 0} traghettatori al lavoro${p.traghetto?.famiglia != null ? `<br>Di Roma: la tiene la famiglia ${p.traghetto.famiglia}${p.traghetto.aiutano.length ? `, aiutata dalla famiglia ${p.traghetto.aiutano.join(" e ")}` : ""} · pedaggio avuto finora: ${p.traghetto.pedaggio ? `merci per ${kg(p.traghetto.pedaggio)} di farro` : "niente"}${p.traghetto.ferma ? "" : ` · di notte focolari ${p.traghetto.accesi ? "accesi" : "spenti: manca la legna comune"}`}` : ""}` : p.tipo === "bottega" ? rigaBottega(p) : p.tipo === "coltura" ? rigaVigna(p) : p.tipo === "pascolo" ? rigaPascolo(p) : p.tipo === "fieno" ? `<b>Prato da fieno</b> · ${ha(p.ettari)} di prato · falciati quest'anno ${ha(p.falciatoHa ?? 0)} (si falcia a maggio e giugno, ~1500 kg di fieno secco per ettaro [Ipotesi]) · ${dove(p)} · priorità ${p.priorita}` : p.cantiere ? `<b>Cantiere: ${esc(p.cantiere.nome)}</b> · fatto ${Math.round(p.cantiere.fatto * 100)}%${p.cantiere.strati > 1 ? ` · ${p.cantiere.nome.startsWith("Ponte") || p.cantiere.nome.startsWith("Passerella") ? "fase" : "strato"} ${p.cantiere.strato} di ${p.cantiere.strati}` : ""} · mancano ${p.cantiere.restaGiornate.toLocaleString("it-IT")} giornate-uomo${p.cantiere.guida ? ` · guida: ${esc(p.cantiere.guida)}${p.cantiere.esperienza !== undefined ? `, esperienza media ${p.cantiere.esperienza}/100` : ""}` : ""} · ${dove(p)} · priorità ${p.priorita}</div>` : `<b>${p.tipo === "bosco" ? (p.disbosca ? (p.debbio ? "Debbio" : "Disboscamento") : "Taglio del bosco") : esc(NOMI[p.coltura ?? ""] ?? "Campo")}</b>${p.tipo === "campo" ? ` · ${ha(p.ettari)} · puliti ${ha(p.pulitoHa)}, arati ${ha(p.aratoHa)}${p.coltura === "farro" ? `, arati di traverso ${ha(p.arato2Ha)}` : ""}, erpicati ${ha(p.erpicatoHa)}, seminati ${ha(p.seminatoHa)}, sarchiati ${ha(p.sarchiatoHa)}${p.raccoltoHa ? `, mietuti ${ha(p.raccoltoHa)}` : ""}${p.covoniKg ? `, covoni ${kg(p.covoniKg)}` : ""}` : ` · ${ha(p.ettari)} di bosco${p.legnaRestaKg !== null ? ` · legna in piedi ${kg(p.legnaRestaKg)}` : ""}`} · ${dove(p)} · priorità ${p.priorita}</div>`}
        <div class="prow"><button data-a="meno" data-id="${p.id}" data-passo="${passoPersone(p)}" aria-label="Meno persone">−${passoPersone(p)}</button><span>${p.voluti} ${p.tipo === "pascolo" ? "pastori" : p.tipo === "traghetto" ? "traghettatori" : p.tipo === "acqua" ? "acquaioli" : "persone"}</span><button data-a="piu" data-id="${p.id}" data-passo="${passoPersone(p)}" aria-label="Più persone">+${passoPersone(p)}</button>
        <button data-a="su" data-id="${p.id}" aria-label="Priorità più alta">▲</button><button data-a="giu" data-id="${p.id}" aria-label="Priorità più bassa">▼</button>
        ${p.tipo === "pascolo" || (p.bottega && p.bottega.edificio !== null) ? "" : `<button data-a="chiudi" data-id="${p.id}">${p.tipo === "coltura" ? "Estirpa" : p.tipo === "traghetto" ? "Smonta il traghetto" : "Chiudi"}</button>`}${p.tipo === "traghetto" ? `<button data-a="famigliaChiatta" data-id="${p.id}">Cambia famiglia</button>` : ""}</div>${p.traghetto ? rigaBarche(p) : ""}${p.tipo === "traghetto" ? `<p class="pnota">Con 0 traghettatori non si passa e chi lavora di là resta a casa. Smontandola il legno si perde. Le carovane che ripartono lasciano un ventesimo delle merci alla famiglia; per le giornate oltre il dovuto paga il granaio. Con la piena tornano a casa.</p>` : ""}${p.tipo === "coltura" ? `<p class="pnota">Con 0 persone resta senza cura: rende meno e dopo 5 anni le piante cominciano a morire. Estirpa toglie le piante.</p>` : ""}${p.tipo === "bottega" ? sceltaBottega(p) : ""}${p.pascolo && e.filiera ? `<div class="prow"><button data-a="macella" data-g="${p.pascolo.gregge}" data-n="1" ${p.pascolo.adulti < 1 ? "disabled" : ""}>Macella 1</button><button data-a="macella" data-g="${p.pascolo.gregge}" data-n="5" ${p.pascolo.adulti < 5 ? "disabled" : ""}>Macella 5</button></div><p class="pnota">Carne e pelli vanno subito in magazzino; la carne si guasta in un mese.</p>` : ""}${rigaTerra(p, e)}${rigaAnimali(p, e)}</div>`;
}

/** comandi dei pulsanti di bloccoPosto e degli animali dell'aia (data-ed) */
export function azionePosto(b: HTMLButtonElement, e: EconomiaInfo, send: (m: ToWorker) => void): boolean {
  const id = Number(b.dataset.id), p = e.posti.find((q) => q.id === id);
  switch (b.dataset.a) {
    case "piu": if (p) send({ t: "lavoro", op: { op: "lavoratori", id, n: p.voluti + Number(b.dataset.passo ?? 5) } }); return true;
    case "meno": if (p) send({ t: "lavoro", op: { op: "lavoratori", id, n: Math.max(0, p.voluti - Number(b.dataset.passo ?? 5)) } }); return true;
    case "su": if (p) send({ t: "lavoro", op: { op: "priorita", id, p: p.priorita + 1 } }); return true;
    case "giu": if (p) send({ t: "lavoro", op: { op: "priorita", id, p: p.priorita - 1 } }); return true;
    case "ricetta": if (p) send({ t: "lavoro", op: { op: "ricetta", id, ricetta: b.dataset.r || null } }); return true;
    case "acquaioli": send({ t: "lavoro", op: { op: "acquaioli", edificio: Number(b.dataset.c), lavoratori: 2 } }); b.disabled = true; return true;
    case "fonteAcqua": send({ t: "lavoro", op: { op: "acquaioli", edificio: Number(b.dataset.c), fonte: b.dataset.f as "tevere" | "fonte" } }); b.disabled = true; return true;
    case "vietaAcqua": { const k = b.dataset.k!, vieta = b.dataset.v === "1"; send({ t: "lavoro", op: { op: "vietaAcqua", chiave: k, vieta, comunque: chiesti.has(k) } }); if (vieta) chiesti.add(k); else chiesti.delete(k); b.disabled = true; return true; }
    case "macella": send({ t: "lavoro", op: { op: "macella", gregge: Number(b.dataset.g), n: Number(b.dataset.n) } }); b.disabled = true; return true;
    case "mestiere": send({ t: "lavoro", op: { op: "mestiere", mestiere: b.dataset.m!, lavoratori: 3 } }); b.disabled = true; return true;
    case "contributo": send({ t: "lavoro", op: { op: "contributo", livello: b.dataset.v as Contributo } }); b.disabled = true; return true;
    case "granaio": send({ t: "lavoro", op: { op: "granaio", regola: b.dataset.v as RegolaGranaio } }); b.disabled = true; return true;
    case "assegnaTerra": send({ t: "lavoro", op: { op: "assegnaTerra", id } }); b.disabled = true; return true;
    case "commercio": send({ t: "lavoro", op: { op: "commercio", attivo: b.dataset.on === "1" } }); b.disabled = true; return true;
    case "barcaNuova": send({ t: "lavoro", op: { op: "barcaNuova", id, barca: b.dataset.b! } }); b.disabled = true; return true;
    case "famigliaChiatta": send({ t: "lavoro", op: { op: "famigliaChiatta", id } }); b.disabled = true; return true;
    case "chiudi": if (p) send({ t: "lavoro", op: { op: "chiudi", id } }); return true;
    case "animale": {
      const sp = b.dataset.sp as "bue" | "asino" | "cavallo", d = Number(b.dataset.d);
      if (b.dataset.ed) {
        const ed = Number(b.dataset.ed), A = e.aie.find((q) => q.id === ed);
        if (A) send({ t: "lavoro", op: { op: "animali", id: 0, edificio: ed, specie: sp, n: Math.max(0, A.animali[sp] + d) } });
      } else if (p) send({ t: "lavoro", op: { op: "animali", id, specie: sp, n: Math.max(0, p.animali[sp] + d) } });
      return true;
    }
  }
  return false;
}

/** contributo, regola del granaio e malcontento: le due scelte del giocatore sul tesoro */
const UMORE = (m: number, soglia: number) => (m < 20 ? "contente" : m < 40 ? "un po' scontente" : m < soglia ? "scontente" : "pronte a partire");
const NOMI_CONTRIBUTO: Record<Contributo, string> = { nessuno: "Nessuno", leggero: "Leggero", medio: "Medio", pesante: "Pesante" };
const NOMI_GRANAIO: Record<RegolaGranaio, string> = { aperto: "Aperto", mezza: "Mezza razione", chiuso: "Chiuso" };
const ha2 = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 2 })} ha`;
function bloccoTerra(e: EconomiaInfo): string {
  const t = e.terra;
  if (!t) return "";
  const scelta = (a: string, v: string, nome: string, si: boolean) => `<button data-a="${a}" data-v="${v}" aria-pressed="${si}" ${si ? "disabled" : ""}>${si ? "✓ " : ""}${nome}</button>`;
  return `<h3>Contributo e granaio</h3>
      <p>Le famiglie sono <b>${UMORE(t.malcontento, t.soglia)}</b> (malcontento medio ${t.malcontento} su 100)${t.causa && t.malcontento >= 20 ? `: ${esc(t.causa)}` : ""}.${t.scontente ? ` <b>${t.scontente} ${t.scontente === 1 ? "famiglia può andarsene" : "famiglie possono andarsene"}.</b>` : ""}</p>
      <p>Parte del raccolto versata al granaio comune:</p>
      <div class="prow" style="flex-wrap:wrap">${(Object.keys(NOMI_CONTRIBUTO) as Contributo[]).map((k) => scelta("contributo", k, `${NOMI_CONTRIBUTO[k]} ${t.percento[k]}%`, k === t.contributo)).join("")}</div>
      <p>Granaio comune, per chi ha finito le scorte:</p>
      <div class="prow" style="flex-wrap:wrap">${(Object.keys(NOMI_GRANAIO) as RegolaGranaio[]).map((k) => scelta("granaio", k, NOMI_GRANAIO[k], k === t.granaio)).join("")}</div>
      <p class="pnota">Terra delle famiglie ${ha(t.famiglieHa)}, terra comune ${ha(t.comuneHa)}${t.poveraDiTerra ? ` · ${t.poveraDiTerra} famiglie hanno meno di ${ha2(t.misuraHa)}: tocca un campo per dargliene` : ""}. ${t.giornateDovute ? `Ogni adulto deve ${t.giornateDovute} giornate l'anno alla comunità; quelle in più si pagano.` : "Il lavoro fuori casa si paga tutto."} Il mezzo ettaro di famiglia, curato ogni giorno, rende ${t.resaFamiglia.toLocaleString("it-IT")} volte la terra comune e dà circa l'80% del pane; sulla loro terra le famiglie mandano fino a 2 persone, anche oltre il numero che metti tu (con 0 il campo resta fermo). Percentuali e soglie sono [Ipotesi] di gioco.</p>`;
}
/** paga in merci, scambi del mese, come vivono le famiglie */
function bloccoMercato(e: EconomiaInfo): string {
  const m = e.mercato;
  if (!m) return "";
  return `<h3>Paga e mercato</h3>
      <p>Tenore di vita medio <b>${m.tenore} su 100</b>: ${m.livelli.filter((l) => l.n).map((l) => `${l.n} ${l.n === 1 ? "famiglia" : "famiglie"} ${esc(l.n === 1 ? l.nome : l.nome.replace(/a$/, "e").replace(/te$/, "ti"))}`).join(", ")}.</p>
      <p>Paga dell'ultima giornata: merci per ${kg(m.pagatoKg)} di farro. Ultimo mercato: ${m.scambi ? `passati di mano ${esc(m.scambi)}` : "nessuno scambio"}.</p>
      <p class="pnota">Una giornata fuori casa vale ${m.valoreGiornata.toLocaleString("it-IT")} kg di farro [Ipotesi]: fino a metà in prodotti di quel lavoro, poi grano e fave, poi altre merci. Nei campi la paga è la parte di raccolto. Una volta al mese chi ha merce in più la porta al mercato comune e la scambia lì; senza un mercato si baratta tra vicini. Chi vive meglio è più contento e ha più figli che crescono.</p>`;
}
/** padroni di un campo e pulsante per dare terra comune a chi ne ha poca */
function rigaTerra(p: EconomiaInfo["posti"][number], e: EconomiaInfo): string {
  const t = p.terra;
  if (!t || !e.terra) return "";
  return `<p>Di chi è: ${t.famiglie ? `${ha(t.famiglieHa)} di ${t.famiglie} famiglie, ` : ""}${ha(t.comuneHa)} della comunità. Il raccolto delle strisce di famiglia va ai padroni, quello comune a chi ha lavorato il campo, meno il contributo.</p>${t.daDare && t.comuneHa > 0 ? `<div class="prow"><button data-a="assegnaTerra" data-id="${p.id}">Dai terra a chi ne ha poca</button></div><p class="pnota">${t.daDare} famiglie hanno meno di ${ha2(e.terra.misuraHa)}: ricevono da questo campo quello che manca, finché basta la terra comune.</p>` : ""}`;
}

/** acqua da bere: quanta ne serve, da dove viene, quanto lavoro costa */
function bloccoAcqua(e: EconomiaInfo): string {
  const a = e.acqua; if (!a) return "";
  const l = (n: number) => `${Math.round(n).toLocaleString("it-IT")} litri`, ore = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ore`;
  return `<h3>Acqua da bere</h3>
      <p>Servono <b>${l(a.bisognoL)}</b> al giorno, ne arrivano a casa <b>${l(a.portataL)}</b>. Ogni famiglia ci mette in media ${ore(a.ore)} al giorno${a.lavoro ? `: il lavoro ${a.lavoro < 0 ? `perde il ${-a.lavoro}%` : `guadagna il ${a.lavoro}%`}` : ""}.</p>
      ${a.punti.length ? `<table class="mtab"><tr><th></th><th>famiglie</th><th>presi al giorno</th><th>ne dà</th></tr>${a.punti.map((p) => `<tr><td>${esc(p.nome)}${p.vietato ? " <b>· vietato</b>" : ""}<br><small>${comeAcqua({ ...p, sicura: a.sicura })}</small><br>${bottoneVieta(p)}</td><td>${p.famiglie}</td><td>${l(p.litri)}</td><td>${p.dal < 0 ? "quanta se ne vuole" : l(p.dal)}</td></tr>`).join("")}</table>` : "<p><b>Nessun punto d'acqua raggiungibile.</b></p>"}
      ${a.cisterne ? `<p>Nelle cisterne <b>${l(a.scortaL)}</b> su ${l(a.scortaCapL)}: da sole basterebbero a tutti per <b>${a.scortaGiorni} giorni</b>.</p>` : "<p>Nessuna cisterna: niente scorta se le fonti mancano.</p>"}
      <p class="pnota">Chi beve acqua cattiva si ammala e lavora meno; oltre un mese qualcuno può morire. Fiumi e ruscelli si intorbidano dopo le piogge, e la gente li evita. Di case e recinti troppo vicini all'acqua invece non si accorge: lì serve il tuo divieto. Sul colle la falda è profonda: cisterna nel tufo; in basso, lontano dalla palude, pozzo. Le bestie (${l(a.bestieL)} al giorno) per ora bevono al pascolo.</p>`;
}
/** merci, attrezzi, beni in uso e scambi con Veio */
function bloccoFiliera(e: EconomiaInfo): string {
  const f = e.filiera;
  if (!f) return "";
  const n = (x: number, u: string) => (u === "kg" ? kg(x) : Math.round(x).toLocaleString("it-IT")), pc = (x: number) => `${Math.round(x * 100)}%`;
  return `<h3>Attrezzi</h3>
      <table class="mtab"><tr><th></th><th>ci sono</th><th>servono</th><th>stato</th></tr>
      ${f.attrezzi.map((a) => `<tr><td>${esc(a.nome)}</td><td>${a.n}</td><td>${a.servono}</td><td>${a.n ? pc(a.stato) : "—"}</td></tr>`).join("")}</table>
      <p class="pnota">Senza attrezzo si lavora a metà. Li fa e li ripara il fabbro (fucina, ferro, carbone); senza fabbro si comprano dai mercanti, pochi e cari.</p>
      <h3>Merci</h3>
      <table class="mtab"><tr><th></th><th>c'è</th><th>in arrivo</th><th>obiettivo</th></tr>
      ${[...new Set(f.merci.map((m) => m.gruppo))].sort((a, b) => a.localeCompare(b, "it")).map((g) => `<tr><th colspan="4">${esc(g)}</th></tr>${f.merci.filter((m) => m.gruppo === g).map((m) => `<tr><td>${esc(m.nome)}</td><td>${n(m.n, m.unita)}</td><td>${m.arrivo ? n(m.arrivo, m.unita) : "—"}</td><td>${m.obiettivo ? n(m.obiettivo, m.unita) : "—"}</td></tr>`).join("")}`).join("")}</table>
      ${f.armi ? `<p>Armi ${f.armi.armi} · scudi ${f.armi.scudi}${f.armi.dipinti ? ` (${f.armi.dipinti} dipinti)` : ""} · uomini ${f.armi.uomini}</p><p class="pnota">${f.armi.lupiMeno > 0 ? `I ${f.armi.pastori} pastori sono armati: i lupi prendono il ${Math.round(f.armi.lupiMeno * 100)}% di capi in meno.` : "Con lance o spade i pastori tengono lontani i lupi: le fa il fabbro."} Gli scudi li fa il carpentiere, li dipinge il tintore; quelli dipinti si danno anche ai mercanti.</p>` : ""}
      <h3>Vita di casa</h3>
      <p>${f.uso.map((u) => `${esc(u.nome)} ${pc(u.copertura)}`).join(" · ")} · farro macinato ${pc(f.macinato)} · da latte, carne, formaggio, olio e vino ${pc(f.companatico)} del cibo</p>
      <p class="pnota">In casa si lavora con le braccia che restano libere${f.casa ? `: ${esc(f.casa)}` : ""}. Poche vesti = più morti di freddo; scalzi si lavora peggio; senza vasi e cesti il cibo di casa si guasta di più.</p>
      ${f.daAvviare.length ? `<p class="pnota">Cave, canestrai, casaro, torchio, telaio, carbonaia e deposito si costruiscono da Costruisci → Edifici. I minatori partono per la Tolfa: rendono poco perché il viaggio è lungo, e servono solo se c'è una fucina.</p><div class="prow" style="flex-wrap:wrap">${f.daAvviare.map((m) => `<button data-a="mestiere" data-m="${m.id}">+ ${esc(m.nome)}</button>`).join("")}</div>` : ""}
      <div class="prow"><button data-a="commercio" data-on="${f.commercio ? 0 : 1}">${f.commercio ? "Ferma gli scambi coi mercanti" : "Riprendi gli scambi coi mercanti"}</button></div>
      <p class="pnota">Da aprile a ottobre vengono ogni mese i mercanti di Veio (attrezzi, stagno, poco ferro) e, se c'è un fabbro, a metà mese la carovana dei metalli dalle miniere della Tolfa (ferro e rame).</p>
      ${f.scambio ? `<p class="pnota">Ultimo mercante: ${esc(f.scambio)}.</p>` : ""}`;
}

/** Pannello Magazzini (era Persone): totali di scorte e capienze, avvisi, elenco dei posti con "Mostra" sulla mappa. */
export function creaPannelloPersone(send: (m: ToWorker) => void, mostra: (id: number) => void) {
  const panel = document.getElementById("persone")!;
  const body = document.getElementById("personebody")!;
  let ultimo: EconomiaInfo | null = null;
  let firma = "";

  document.getElementById("personeBtn")!.addEventListener("click", () => { panel.hidden = !panel.hidden; firma = ""; disegna(); });
  document.getElementById("personeX")!.addEventListener("click", () => { panel.hidden = true; });

  body.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b || !ultimo) return;
    if (azionePosto(b, ultimo, send)) return;
    if (b.dataset.a === "mostra") mostra(Number(b.dataset.id));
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
    if (e.acqua?.assetate) avvisi.push(e.acqua.giorniSenza ? `⚠ Sete: c'è chi è senz'acqua da ${e.acqua.giorniSenza} giorni e rischia di morire` : `⚠ Poca acqua: ${e.acqua.assetate === 1 ? "una famiglia non ne porta" : `${e.acqua.assetate} famiglie non ne portano`} a casa abbastanza`);
    if (e.acqua?.malate) avvisi.push(`⚠ Acqua cattiva: ${e.acqua.malate === 1 ? "una famiglia è malata e lavora" : `${e.acqua.malate} famiglie sono malate e lavorano`} meno`);
    if (e.acqua?.cisterne && e.acqua.scortaL < e.acqua.scortaCapL * 0.25) avvisi.push(`⚠ Cisterne basse: ${Math.round((e.acqua.scortaL / Math.max(1, e.acqua.scortaCapL)) * 100)}% della capienza`);
    if (e.acqua?.pozziBassi) avvisi.push(`⚠ ${e.acqua.pozziBassi === 1 ? "Un pozzo è quasi secco" : `${e.acqua.pozziBassi} pozzi sono quasi secchi`}: la falda è bassa`);
    if (u?.freddo) avvisi.push("⚠ Famiglie al freddo senza legna");
    if (u && u.persoHa > 0.05) avvisi.push(`⚠ Raccolto perso nei campi: ${ha(u.persoHa)}`);
    if (u?.sementeMancante) avvisi.push("⚠ Manca la semente nel granaio");
    if (u && u.persoSenzaAiaKg > 0) avvisi.push(`⚠ Trebbiato sul campo senza aia: persi ${kg(u.persoSenzaAiaKg)} di grano (costruisci un'aia vicino ai campi)`);
    if (u && u.persoCovoniKg > 0) avvisi.push(`⚠ Covoni non trebbiati, marciti: ${kg(u.persoCovoniKg)}`);
    if (e.fuoco && e.fuoco.accese > 0) avvisi.push(`🔥 Fuoco acceso: ${e.fuoco.accese} celle da 10 m bruciano adesso`);
    if (e.fuoco && e.fuoco.fuoriZonaHa > 0) avvisi.push(`⚠ Il fuoco è uscito dalle zone di debbio: ${ha(e.fuoco.fuoriZonaHa)} di bosco bruciati in tutto`);
    const lontani = e.posti.filter((p) => p.voluti > 0 && p.resa < 0.75);
    if (lontani.length) avvisi.push(`⚠ ${lontani.length === 1 ? "Un posto è lontano" : `${lontani.length} posti sono lontani`}: più di un quarto della giornata se ne va in cammino`);
    if (u && u.boscoVuoto > 0) avvisi.push("⚠ Taglio senza legna: gli alberi della zona sono finiti, disegna un taglio altrove o aspetta che ricresca");
    const affamate = (e.greggi ?? []).filter((g) => g.quotaCibo < 0.8);
    const assetate = (e.greggi ?? []).filter((g) => (g.quotaAcqua ?? 1) < 0.95 && g.adulti + g.giovani > 0);
    if (assetate.length) avvisi.push(`⚠ Greggi lontane dall'acqua (${assetate.map((g) => `${SPECIE_PL[g.specie] ?? g.specie} ${g.acquaM === -1 ? "senz'acqua" : `${g.acquaM} m`}`).join(", ")}): meno latte e meno nascite. Sposta il pascolo, o scava lì una vasca e foderala d'argilla`);
    if (affamate.length) avvisi.push(`⚠ Greggi che non mangiano abbastanza (${affamate.map((g) => `${SPECIE_PL[g.specie] ?? g.specie} ${Math.round(g.quotaCibo * 100)}%`).join(", ")}): d'inverno l'erba non basta, serve fieno. Disegna un prato da fieno (Costruisci → Lavoro) e falcialo a maggio-giugno`);
    if (u && u.fuoriCapienzaKg > 0) avvisi.push(`⚠ Granaio pieno: buttati ${kg(u.fuoriCapienzaKg)}`);
    for (const a of e.filiera?.attrezzi ?? []) if (a.servono && a.n * a.stato < a.servono * 0.5) avvisi.push(`⚠ Pochi attrezzi: ${a.nome} (${a.n} su ${a.servono}, stato ${Math.round(a.stato * 100)}%)`);
    for (const u of e.filiera?.uso ?? []) if (u.copertura < 0.6) avvisi.push(`⚠ ${u.nome}: ce n'è per il ${Math.round(u.copertura * 100)}% della gente`);
    if (e.terra?.scontente) avvisi.push(`⚠ ${e.terra.scontente === 1 ? "Una famiglia molto scontenta può andarsene" : `${e.terra.scontente} famiglie molto scontente possono andarsene`}${e.terra.causa ? `: ${e.terra.causa}` : ""}`);
    const M = e.magazzini, cap = (n: number) => (n < 0 ? "senza limite" : kg(n));
    const nomePosto = (p: EconomiaInfo["posti"][number]) => p.bottega ? `${esc(p.bottega.nome)}${p.bottega.ferma ? " (ferma)" : ""}` : p.cantiere ? `Cantiere: ${esc(p.cantiere.nome)}`
      : p.tipo === "acqua" ? "Acquaioli" : p.tipo === "traghetto" ? "Traghetto" : p.tipo === "pascolo" ? "Pascolo" : p.tipo === "fieno" ? "Prato da fieno" : p.tipo === "coltura" ? (p.vigna?.pianta === "olivo" ? "Oliveto" : "Vigna")
      : p.tipo === "bosco" ? (p.disbosca ? (p.debbio ? "Debbio" : "Disboscamento") : "Taglio del bosco") : esc(NOMI[p.coltura ?? ""] ?? "Campo");
    body.innerHTML = `
      <p><b>${e.popolazione}</b> persone in ${e.famiglie} famiglie: ${e.uomini} uomini, ${e.donne} donne, ${e.anziani} anziani, ${e.bambini} bambini. Adulti al lavoro nell'ultima giornata: <b>${e.occupati}</b> su ${e.adulti}.</p>
      ${avvisi.map((a) => `<p class="pavv">${esc(a)}</p>`).join("")}
      <h3>Magazzini</h3>
      <table class="mtab">
        <tr><th></th><th>c'è</th><th>ci sta</th></tr>
        <tr><td>Cibo nelle case</td><td>${kg(M.cibo.case)}</td><td>${kg(M.cibo.capCase)}</td></tr>
        <tr><td>Cibo nel granaio comune${M.cibo.granaiEdifici ? " e nei granai" : ""}</td><td>${kg(M.cibo.comune + M.cibo.semente)}${M.cibo.semente ? ` (semente ${kg(M.cibo.semente)})` : ""}</td><td>${kg(M.cibo.capComune)}</td></tr>
        <tr><td>Legna nelle case</td><td>${kg(M.legna.case)}</td><td>—</td></tr>
        <tr><td>Legna nelle legnaie</td><td>${kg(M.legna.coperta)}</td><td>${kg(M.legna.capCoperta)}</td></tr>
        <tr><td>Legna in catasta all'aperto</td><td>${kg(M.legna.aperta)}${M.legna.oltre > 0 ? ` <b>+ ${kg(M.legna.oltre)} ammucchiata male</b>` : ""}</td><td>${cap(M.legna.capAperta)}</td></tr>
        <tr><td>Fieno (per le greggi d'inverno)</td><td>${kg(M.fieno.kg)}</td><td>${M.fieno.capFienili ? `${kg(M.fieno.capFienili)} al coperto` : "nessun fienile"}</td></tr>
        ${M.vino || M.olio || e.posti.some((p) => p.tipo === "coltura") ? `<tr><td>Vino e olio (uva e olive si pigiano in casa)</td><td>${Math.round(M.vino).toLocaleString("it-IT")} L · ${kg(M.olio)}</td><td>—</td></tr>` : ""}
        <tr><td>Paglia (aie e sciolta)</td><td>${kg(M.paglia.aie + M.paglia.sciolta)}</td><td>—</td></tr>
        ${M.covoniSulleAie || M.pula ? `<tr><td>Sulle aie: covoni, grano, pula</td><td>${kg(M.covoniSulleAie)} · ${kg(e.granoSulleAie)} · ${kg(M.pula)}</td><td>—</td></tr>` : ""}
      </table>
      <p class="pnota">Cibo per <b>${e.giorniDiCibo}</b> giorni. Oltre la capienza il cibo delle case va al granaio e oltre il granaio si butta; la legna oltre legnaie e catasta si rovina tre volte più in fretta [Ipotesi]. Per avere più posto costruisci granai e legnaie o allungali a campate.</p>
      ${u ? `<p class="pu">Ultima giornata (${e.giorniPasso} giorni): nati ${u.nati}, morti ${u.morti}${u.mortiFame ? ` (di fame ${u.mortiFame})` : ""}${u.mortiFreddo ? ` (di freddo ${u.mortiFreddo})` : ""}${u.mortiSete ? ` (di sete ${u.mortiSete})` : ""}${u.mortiAcqua ? ` (di acqua cattiva ${u.mortiAcqua})` : ""}${u.aratoHa > 0.05 ? ` · arati ${ha(u.aratoHa)}` : ""}${u.seminatoHa > 0.05 ? ` · seminati ${ha(u.seminatoHa)}` : ""}${u.sarchiatoHa > 0.05 ? ` · sarchiati ${ha(u.sarchiatoHa)}` : ""}${u.raccoltoKg ? ` · mietuti ${kg(u.raccoltoKg)}` : ""}${u.trebbiatoKg ? ` · trebbiati ${kg(u.trebbiatoKg)}` : ""}${u.perditeKg ? ` · rovinati in magazzino ${kg(u.perditeKg)}` : ""}${u.legnaKg ? ` · legna ${kg(u.legnaKg)}` : ""}${u.camminoGiorni ? ` · ${u.camminoGiorni} giornate-uomo in cammino e trasporto` : ""}</p>` : "<p class=\"pu\">La prima giornata non è ancora finita.</p>"}
      ${bloccoAcqua(e)}${bloccoTerra(e)}${bloccoMercato(e)}
      ${bloccoFiliera(e)}
      <h3>Posti di lavoro</h3>
      ${e.posti.length ? "" : "<p>Nessuno: tutti gli adulti restano a casa. Disegnane uno da Costruisci → Lavoro.</p>"}
      ${e.posti.map((p) => `<div class="prow"><button data-a="mostra" data-id="${p.id}" aria-label="Mostra sulla mappa">Mostra</button><span>${nomePosto(p)} · ${p.voluti} persone${p.animali.bue + p.animali.asino + p.animali.cavallo ? ` · ${p.animali.bue + p.animali.asino + p.animali.cavallo} animali` : ""}</span></div>`).join("")}
      <p class="pnota">Persone e animali si danno toccando il posto o l'edificio sulla mappa.</p>`;
  }

  return {
    aggiorna(e: EconomiaInfo | null) { ultimo = e; disegna(); },
  };
}
