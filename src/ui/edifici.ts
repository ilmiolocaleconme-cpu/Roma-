// Pannello di posa degli edifici: scegli il tipo, tocca il punto sulla mappa, ruota, Costruisci.
// Non simula niente: mostra i dati del tipo (materiali, lavoro) e manda le scelte a chi lo usa (main.ts), che
// manda il comando al nucleo e riporta l'esito. Il pannello crea da solo i suoi elementi (niente da aggiungere a index.html).
//
// Forma (richiesta utente: il pannello non deve coprire la vista): striscia bassa e semitrasparente, come nei city builder
// per telefono. Due stati:
//  - scelta: una riga di tessere (icona + nome corto) che scorre in orizzontale, alta ~80 px;
//  - posa (tipo scelto): una sola riga con il tipo, i dati in breve e i pulsanti Ruota / Costruisci / ✕; il tocco sul
//    nome riapre la scelta, "i" mostra i materiali. Il centro dello schermo resta libero per l'anteprima.
// Il contenitore lascia passare i tocchi (pointer-events:none) tranne sulla striscia stessa.
import datiEdifici from "../../data/edifici/eta_regia.json";
import type { EdificiDati, Materiale } from "../core/edifici";

const DATI = datiEdifici as unknown as EdificiDati;
const NOMI_MAT: Record<Materiale, string> = { legnoDuro: "legno duro", legnoTenero: "legno tenero", paglia: "paglia", argilla: "argilla", travi: "travi squadrate", pietra: "pietra" };
const kg = (n: number) => n >= 1000 ? `${(n / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} t` : `${Math.round(n)} kg`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** nome corto per le tessere (il nome intero resta nel title e nella riga di posa) */
const CORTI: Record<string, string> = { capanna_ovale: "Ovale", capanna_rettangolare: "Rettangolare", capanna_grande: "Del capo",
  granaio_pali: "Granaio", fosse_granarie: "Fosse", legnaia: "Legnaia", aia: "Aia", stazzo: "Stazzo", stalla_buoi: "Stalla", fienile: "Fienile",
  fucina: "Fucina", fornace: "Fornace", conceria: "Conceria", bottega_carpentiere: "Carpentiere", tintoria: "Tintoria",
  cava_tufo: "Cava tufo", cava_argilla: "Cava argilla", canestraio: "Canestraio", caseificio: "Casaro", torchio: "Torchio", tessitoria: "Telaio", carbonaia: "Carbonaia", deposito: "Deposito",
  mercato: "Mercato", pozzo: "Pozzo", cisterna: "Cisterna", falo: "Falò", fiaccola: "Fiaccola" };

export interface PannelloEdifici {
  apri(): void;
  chiudi(): void;
  aperto(): boolean;
  /** tipo scelto (null = nessuno) e rotazione 0..3 */
  scelta(): { tipo: string | null; rot: number };
  /** esito del controllo di posa o del comando, scritto nella striscia */
  esito(ok: boolean, testo: string): void;
  /** icone arrivate dopo la creazione (EdificiRenderer.icone() quando carica() ha finito) */
  impostaIcone(i: Record<string, string>): void;
}

const CSS = `
#edifici{position:fixed;left:76px;right:8px;bottom:max(8px,env(safe-area-inset-bottom));z-index:20;pointer-events:none;
  font:12px/1.35 system-ui,sans-serif;color:#f2ead8}
#edifici .str{pointer-events:auto;background:rgba(28,24,18,.58);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);
  border:1px solid rgba(138,117,86,.55);border-radius:12px;padding:6px;max-width:640px;margin:0 auto}
#edifici .riga{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch;scrollbar-width:none}
#edifici .riga::-webkit-scrollbar{display:none}
#edifici button{font:inherit;color:inherit;background:rgba(40,34,26,.7);border:1px solid rgba(138,117,86,.7);border-radius:9px;
  min-height:40px;padding:3px 9px;flex:none;touch-action:manipulation}
#edifici .t{width:68px;height:68px;padding:2px;display:flex;flex-direction:column;align-items:center;justify-content:center;
  scroll-snap-align:start;font-size:11px;white-space:nowrap}
#edifici .t img{width:42px;height:42px;pointer-events:none}
#edifici .on{background:#8a5a2b;border-color:#c89a62}
#edifici .pos{display:flex;align-items:center;gap:6px}
#edifici .pos>button:not(.nome){min-width:40px;padding:3px 8px}
#edifici .ok{font-size:18px;min-width:52px!important}
#edifici .nome{flex:1 1 auto;min-width:96px;text-align:left;display:flex;align-items:center;gap:4px;padding:3px 6px;overflow:hidden}
#edifici .nome img{width:28px;height:28px;flex:none}
#edifici .nome span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#edifici .nome small{display:block;opacity:.8;font-size:11px}
#edifici .msg{padding:3px 4px 0;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#edifici .info{padding:3px 4px 0;font-size:11px}
`;

/**
 * @param scegli  chiamata quando cambia tipo o rotazione (per l'anteprima sulla mappa)
 * @param costruisci  chiamata col tipo e la rotazione quando si preme Costruisci (la cella è quella toccata, la tiene main.ts)
 * @param icone  tipo → immagine (data URL) per i pulsanti; facoltative (si possono passare anche dopo con impostaIcone)
 * @param chiuso  chiamata quando l'utente chiude il pannello con ✕ (per tornare alla modalità Guarda)
 */
export function creaPannelloEdifici(scegli: (tipo: string | null, rot: number) => void, costruisci: (tipo: string, rot: number) => void,
  icone: Record<string, string> = {}, chiuso?: () => void): PannelloEdifici {
  if (!document.getElementById("edifici-css")) {
    const st = document.createElement("style"); st.id = "edifici-css"; st.textContent = CSS; document.head.appendChild(st);
  }
  const el = document.createElement("div");
  el.id = "edifici";
  el.hidden = true;
  document.body.appendChild(el);
  let tipo: string | null = null, rot = 0, lista = true, info = false;
  let msg = "Scegli un edificio, poi tocca il punto sulla mappa.", msgOk = true;
  let scorri = 0; // posizione orizzontale della riga di tessere, tenuta tra un ridisegno e l'altro

  const tipi = Object.keys(DATI.edifici);
  const img = (t: string) => icone[t] ? `<img src="${icone[t]}" alt="">` : "";
  function disegna() {
    const vecchia = el.querySelector(".riga"); if (vecchia) scorri = vecchia.scrollLeft;
    const d = tipo ? DATI.edifici[tipo] : null;
    let h = `<div class="str">`;
    if (lista || !d) {
      h += `<div class="riga">` + tipi.map((t) => `<button class="t${t === tipo ? " on" : ""}" data-a="tipo" data-t="${t}" title="${esc(DATI.edifici[t].nome)}">` +
        `${img(t)}<span>${esc(CORTI[t] ?? DATI.edifici[t].nome)}</span></button>`).join("") +
        `<button class="t" data-a="x" title="Chiudi" aria-label="Chiudi">✕</button></div>`;
    } else {
      const gg = d.fasi.reduce((a, f) => a + f.giornate, 0);
      h += `<div class="pos"><button class="nome" data-a="lista" title="${esc(d.nome)}: tocca per cambiare">${img(tipo!)}<span>${esc(CORTI[tipo!] ?? d.nome)}` +
        `<small>~${gg} gg</small></span></button>` +
        `<button data-a="info" class="${info ? "on" : ""}" aria-label="Materiali">i</button>` +
        `<button data-a="ruota" aria-label="Ruota">⟳</button>` +
        `<button data-a="costruisci" class="on ok" aria-label="Costruisci" title="Costruisci">✓</button>` +
        `<button data-a="annulla" aria-label="Annulla">✕</button></div>`;
      if (info) h += `<div class="info">${esc(d.nome)} · ${d.impronta[0] * 2}×${d.impronta[1] * 2} m · ${d.fasi.length} fasi. Materiali: ${(Object.entries(d.materialiKg) as [Materiale, number][]).filter(([, v]) => v)
        .map(([m, v]) => `${NOMI_MAT[m]} ${kg(v)}`).join(", ")}</div>`;
    }
    h += `<div class="msg" style="color:${msgOk ? "#cfe8b8" : "#f2a08f"}">${esc(msg)}</div></div>`;
    el.innerHTML = h;
    const riga = el.querySelector(".riga"); if (riga) riga.scrollLeft = scorri;
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button"); if (!b) return;
    switch (b.dataset.a) {
      case "x": api.chiudi(); chiuso?.(); return;
      case "tipo": tipo = b.dataset.t!; lista = false; msg = "Tocca il punto sulla mappa: il tocco è il centro dell'edificio."; msgOk = true; break;
      case "lista": lista = true; break;
      case "info": info = !info; break;
      case "ruota": rot = (rot + 1) & 3; break;
      case "annulla": tipo = null; lista = true; msg = "Scegli un edificio, poi tocca il punto sulla mappa."; msgOk = true; break;
      case "costruisci": if (tipo) costruisci(tipo, rot); return;
    }
    scegli(tipo, rot); disegna();
  });

  const api: PannelloEdifici = {
    apri() { el.hidden = false; disegna(); scegli(tipo, rot); },
    chiudi() { el.hidden = true; scegli(null, rot); },
    aperto: () => !el.hidden,
    scelta: () => ({ tipo, rot }),
    esito(ok, testo) { msgOk = ok; msg = testo; if (!el.hidden) disegna(); },
    impostaIcone(i) { icone = i; if (!el.hidden) disegna(); },
  };
  return api;
}
