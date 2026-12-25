// Pannello del ponte (BB-01): due tocchi sulle rive, proposta del nucleo, piccole modifiche, Costruisci.
// Non calcola niente: mostra la scheda che arriva dal nucleo (PonteScheda) e rimanda le scelte del giocatore.
import type { ChiattaScheda } from "../core/chiatte";
import type { PonteInfo, PonteScheda } from "../core/ponti";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const t = (kg: number) => `${(kg / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} t`;
/** "Ponte a puntoni" → "A puntoni": nei pulsanti lo spazio è poco */
const breve = (n: string) => { const s = n.replace(/^Ponte /, ""); return s[0].toUpperCase() + s.slice(1); };
const COLORE = { stabile: "#cfe8b8", conLimiti: "#f0d890", aRischio: "#f2b27a", nonRegge: "#f2a08f" };
const CSS = `
#ponti{position:fixed;left:76px;right:8px;bottom:max(8px,env(safe-area-inset-bottom));z-index:20;pointer-events:none;font:12px/1.4 system-ui,sans-serif;color:#f2ead8}
#ponti .str{pointer-events:auto;background:rgba(28,24,18,.8);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);border:1px solid rgba(138,117,86,.55);border-radius:12px;padding:8px;max-width:560px;margin:0 auto}
#ponti button{font:inherit;color:inherit;background:rgba(40,34,26,.7);border:1px solid rgba(138,117,86,.7);border-radius:9px;min-width:40px;min-height:40px;padding:3px 9px;touch-action:manipulation}
#ponti button:disabled{opacity:.4}
#ponti .on{background:#8a5a2b;border-color:#c89a62}
#ponti .r{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px}
#ponti b{font-size:13px}
#ponti ul{list-style:none;margin:4px 0 0;padding:0}
#ponti .av{color:#f0d890;margin-top:4px}
#ponti .sp{flex:1}
`;

export interface PannelloPonti { apri(): void; /** proposta di una chiatta */ chiatta(s: ChiattaScheda): void; chiudi(): void; esito(s: PonteScheda): void; messaggio(t: string): void }

/** @param chiedi nuova proposta con altre campate o larghezza; @param costruisci conferma; @param chiuso torna a Guarda */
export function creaPannelloPonti(chiedi: (campate: number | undefined, larghezzaCm: number | undefined, tipo: string) => void, costruisci: (campate: number, larghezzaCm: number, tipo: string) => void, chiuso: () => void, traghetto: (barca: string, prova: boolean) => void): PannelloPonti {
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const el = document.createElement("div"); el.id = "ponti"; el.hidden = true; document.body.appendChild(el);
  let s: PonteScheda | null = null, c: ChiattaScheda | null = null, msg = "";
  const disegna = () => {
    let h = `<div class="str">`;
    if (c && (c.ok || c.barche.length && c.motivo?.startsWith("per la "))) {
      const b = c.barche.find((q) => q.id === c!.barca)!;
      h += `<b>Traghetto per ${c.lunghezzaM.toLocaleString("it-IT")} m di fiume</b><div class="r">${c.barche.map((q) => `<button data-a="barca" data-b="${q.id}" class="${q.id === b.id ? "on" : ""}" ${q.ok ? "" : `style="opacity:.55"`}>${esc(q.nome[0].toUpperCase() + q.nome.slice(1))}</button>`).join("")}</div>
      <div>A corsa: ${b.asini ? `${b.asini} ${b.asini > 1 ? "asini" : "asino"} e ${b.persone} persone, o ${b.capi} pecore, capre o maiali` : `${b.persone} persone. Le bestie non salgono: le carovane passano ancora dalla chiatta di Antemnae`}. Vuole ${b.uomini} ${b.uomini > 1 ? "traghettatori" : "traghettatore"} sempre.</div>
      <div>${t(c.legnaKg)} di legna${c.traviKg ? ` (con ${t(c.traviKg)} di travi)` : ""} · ${t(c.pietraKg)} di pietra · circa ${c.giorniStimati} giorni con 8 persone, approdi e ${c.vicino ? "falò compresi. Vicino alle case niente capanna: i traghettatori dormono a casa" : "capanna compresi"}</div>
      ${b.ok ? `<div class="av">Con la piena si ferma (${esc(c.mesiPiena)}): chi lavora di là resta a casa.</div>` : `<div class="av">Non la sapete ancora fare: ${esc(b.manca)}. Si impara traghettando e lavorando da carpentieri; poi la ordini dalla scheda del traghetto.</div>`}
      <div class="r"><span class="sp"></span><button data-a="chiatta" class="on" ${c.ok ? "" : "disabled"}>Costruisci</button><button data-a="x" aria-label="Chiudi">✕</button></div>`;
    } else if (c) h += `<div>${esc(`Qui non si può: ${c.motivo}. Tocca di nuovo la prima riva.`)}</div><div class="r"><span class="sp"></span><button data-a="x" aria-label="Chiudi">✕</button></div>`;
    else if (!s || !s.campate) h += `<div>${esc(s?.motivo ? `Qui non si può: ${s.motivo}. Tocca di nuovo la prima riva.` : msg)}</div><div class="r"><span class="sp"></span><button data-a="x" aria-label="Chiudi">✕</button></div>`;
    else {
      if (s.tipi.length > 1) h += `<div class="r" role="group" aria-label="Tipo di ponte" style="margin:0 0 6px">${s.tipi.map((q) => `<button data-a="tipo" data-t="${q.id}" class="${q.id === s!.tipo ? "on" : ""}" aria-pressed="${q.id === s!.tipo}">${esc(breve(q.nome))}</button>`).join("")}</div>`;
      h += `<div>${esc(s.descrizione)}</div><b>${esc(s.nome)}, ${s.lunghezzaM.toLocaleString("it-IT")} m</b><div>${s.campate} ${s.campate === 1 ? "campata" : "campate"} da ${s.luceM.toLocaleString("it-IT")} m · ${t(s.legnoKg)} di legna (con ${t(s.traviKg)} di travi) · ${t(s.pietraKg)} di pietra · ${s.giornate.toLocaleString("it-IT")} giornate (circa ${s.giorniStimati} giorni con le 20 persone più esperte, senza soste), in ${s.fasi} fasi</div>`;
      h += `<ul>${s.classi.map((c) => `<li>${esc(c.nome[0].toUpperCase() + c.nome.slice(1))}: <span style="color:${COLORE[c.verdetto]}">${c.testo}</span>${c.verdetto === "stabile" ? "" : ` · ${esc(c.causa)}`}</li>`).join("")}</ul>`;
      if (s.mesiPali !== "tutto l'anno") h += `<div>Pali nel fiume: ${esc(s.mesiPali)}</div>`;
      for (const a of s.avvisi) h += `<div class="av">${esc(a[0].toUpperCase() + a.slice(1))}</div>`;
      if (!s.ok && s.motivo) h += `<div style="color:${COLORE.nonRegge}">Non si può costruire: ${esc(s.motivo)}</div>`;
      h += `<div class="r"><span>Campate</span><button data-a="meno" aria-label="Meno campate" ${s.campate <= s.campateMin ? "disabled" : ""}>−</button><button data-a="piu" aria-label="Più campate" ${s.campate >= s.campateMax ? "disabled" : ""}>+</button>` +
        s.larghezzeCm.map((l) => `<button data-a="larg" data-l="${l}" class="${s!.larghezzaCm === l ? "on" : ""}" aria-label="Largo ${(l / 100).toLocaleString("it-IT")} metri">${(l / 100).toLocaleString("it-IT")} m</button>`).join("") +
        `<span class="sp"></span><button data-a="ok" class="on" ${s.ok ? "" : "disabled"}>Costruisci</button><button data-a="x" aria-label="Chiudi">✕</button></div><details style="opacity:.85;margin-top:4px"><summary style="min-height:28px;cursor:pointer">Da dove viene</summary>${esc(s.fonte)} Modello di gioco, non un calcolo per ponti veri. Numeri [Ipotesi].</details>`;
    }
    el.innerHTML = h + "</div>";
  };
  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button"); if (!b || b.disabled) return;
    if (b.dataset.a === "x") { api.chiudi(); chiuso(); return; }
    if (b.dataset.a === "chiatta") { if (c) traghetto(c.barca, false); return; }
    if (b.dataset.a === "barca") { traghetto(b.dataset.b!, true); return; }
    if (!s) return;
    if (b.dataset.a === "meno" || b.dataset.a === "piu") chiedi(s.campate + (b.dataset.a === "piu" ? 1 : -1), s.larghezzaCm, s.tipo);
    else if (b.dataset.a === "tipo") chiedi(undefined, undefined, b.dataset.t!);
    else if (b.dataset.a === "larg") chiedi(undefined, Number(b.dataset.l), s.tipo);
    else if (b.dataset.a === "ok") costruisci(s.campate, s.larghezzaCm, s.tipo);
  });
  const api: PannelloPonti = {
    apri() { s = null; c = null; msg = "Tocca la prima riva, sulla terra asciutta vicino all'acqua."; el.hidden = false; disegna(); },
    chiudi() { el.hidden = true; s = null; c = null; },
    chiatta(x) { c = x; s = null; if (!el.hidden) disegna(); },
    esito(x) { s = x; c = null; if (!el.hidden) disegna(); },
    messaggio(x) { s = null; c = null; msg = x; if (!el.hidden) disegna(); },
  };
  return api;
}

/** scheda di un ponte finito, per il riquadro del luogo toccato */
/** cantiere di un ponte: a che punto è ogni tappa, che cosa c'è sul piazzale, che cosa arriva e da dove */
export function testoCantierePonte(p: PonteInfo): string {
  const c = p.cant; if (!c) return "";
  const kg = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} t` : `${Math.round(v)} kg`);
  const nomi = { legnoDuro: "tronchi", travi: "travi", pietra: "pietra" } as const, ora = c.tappe.findIndex((t) => t.q < 1);
  const righe = c.tappe.map((t, i) => `<div style="display:flex;align-items:center;gap:8px;margin:3px 0;opacity:${t.q > 0 || i === ora ? 1 : 0.55}"><span style="flex:0 0 46%">${i + 1}. ${esc(t.nome)}</span><span style="flex:1;height:6px;border-radius:3px;background:rgba(128,128,128,.35);overflow:hidden"><span style="display:block;height:100%;width:${Math.round(t.q * 100)}%;background:${t.q >= 1 ? "#7fae5a" : "#d9a441"}"></span></span><span style="flex:0 0 3em;text-align:right">${t.q >= 1 ? "fatto" : `${Math.floor(t.q * 100)}%`}</span></div>`).join("");
  const pila = (["legnoDuro", "travi", "pietra"] as const).filter((m) => c.pila[m] > 0).map((m) => `${kg(c.pila[m])} di ${nomi[m]}`).join(", ") || "vuoto";
  const mezzi = { persona: "a spalla", asino: "con l'asino", bue: "trascinati dal bue", carro: "col carro" } as const;
  const arrivi = c.inViaggio.map((v) => `${kg(v.kg)} di ${nomi[v.m]} ${v.da} ${mezzi[v.mezzo]}`);
  return `<p><b>Adesso:</b> ${esc(p.fase)}${p.fermo.length ? ` · fermo: ${esc(p.fermo.join(", "))}` : ""}</p>${righe}<p><b>Sul piazzale:</b> ${pila}.<br><b>In arrivo:</b> ${arrivi.length ? esc(arrivi.slice(0, 2).join("; ")) + (arrivi.length > 2 ? ` e altri ${arrivi.length - 2} viaggi` : "") : "niente"}.<br><b>Legno ancora da mettere in opera:</b> ${kg(c.serveLegnoKg)}.</p>`;
}
export function testoPonte(p: PonteInfo, nomi: Record<string, string>): string {
  const piano = p.smontato ? `<p><b>Piano tolto:</b> nessuno passa. Chi lavora di là resta a casa.</p><div class="prow"><button data-a="pianoPonte" data-id="${p.id}" data-togli="0">Rimetti il piano</button></div>`
    : p.smontabile ? `<div class="prow"><button data-a="pianoPonte" data-id="${p.id}" data-togli="1">Togli il piano</button></div><p class="pnota">Chiude il Tevere: non passano più lavoratori, bestie e carovane finché non lo rimetti.</p>` : "";
  return piano + `<p>${Math.round(p.lunghezzaCm / 100)} m, ${p.campateCm.length} ${p.campateCm.length === 1 ? "campata" : "campate"}, largo ${(p.larghezzaCm / 100).toLocaleString("it-IT")} m.</p><p>Passano: ${p.ammesse.map((c) => esc(nomi[c] ?? c)).join(", ") || "nessuno"}.</p>
    <p class="pnota">La riva di là ora si può lavorare: disegna campi, tagli e pascoli. Il cammino passa dal ponte e toglie ore di lavoro. Il ponte non si consuma ancora (prototipo).</p>`;
}
