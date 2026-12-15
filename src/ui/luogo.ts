// Scheda di un luogo toccato sulla mappa in Guarda: un edificio (cantiere, aia, magazzino…) o la zona di un posto di lavoro.
// Da qui si assegnano persone e animali (animali all'aia: portano i covoni; al cantiere: portano i materiali).
// Non simula nulla: chiede al nucleo cosa c'è nella cella e mostra il riassunto che arriva con lo stato.
import datiEdifici from "../../data/edifici/eta_regia.json";
import { capienzaEdificio, type EdificiDati, type Edificio, type Rotazione } from "../core/edifici";
import type { EdificioInfo } from "../core/edifici_mondo";
import type { EconomiaInfo, ToWorker } from "../sim/protocol";
import { azionePosto, bloccoPosto, esc, kg } from "./persone";

const DATI = datiEdifici as unknown as EdificiDati;
const NOMI_MAT: Record<string, string> = { legnoDuro: "legno duro", legnoTenero: "legno tenero", paglia: "paglia", argilla: "argilla", pietra: "pietra" };
const FASI_AIA = ["", "si stende", "si batte", "si spaglia", "si ventila"];

const NOMI_SPECIE: Record<string, string> = { pecora: "pecore", capra: "capre", maiale: "maiali", bue: "buoi", asino: "asini", cavallo: "cavalli" };

export function creaSchedaLuogo(send: (m: ToWorker) => void, alChiudere: () => void = () => {}) {
  const panel = document.getElementById("luogo")!;
  const body = document.getElementById("luogobody")!;
  const titolo = document.getElementById("luogotitolo")!;
  let cosa: null | { kind: "edificio" | "posto" | "gregge"; id: number } = null;
  let eco: EconomiaInfo | null = null, edifici: EdificioInfo[] = [];
  let firma = "", firmaProva = "", confermaDemol = 0;
  /** risposta del nucleo alla prova di ampliamento, per edificio */
  let amplia: null | { id: number; ok: boolean; motivo?: string } = null;

  const chiudi = () => { panel.hidden = true; cosa = null; alChiudere(); };
  document.getElementById("luogoX")!.addEventListener("click", chiudi);
  body.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.dataset.a === "amplia") { send({ t: "amplia", id: Number(b.dataset.id) }); b.disabled = true; return; }
    // demolire non si annulla senza perdere il lavoro: serve un secondo tocco di conferma
    if (b.dataset.a === "demolisci") { confermaDemol = Number(b.dataset.id); firma = ""; disegna(); return; }
    if (b.dataset.a === "demolisciOk") { send({ t: "demolisci", id: Number(b.dataset.id) }); confermaDemol = 0; b.disabled = true; return; }
    if (b.dataset.a === "demolisciNo") { confermaDemol = 0; firma = ""; disegna(); return; }
    if (!eco) return;
    if (azionePosto(b, eco, send)) { if (b.dataset.a === "chiudi") chiudi(); }
  });

  function rigaAnimaliAia(id: number, e: EconomiaInfo): string {
    const A = e.aie.find((q) => q.id === id), An = e.animali;
    if (!A || !An) return "";
    const liberi = (sp: "bue" | "asino" | "cavallo") => An.adulti[sp] - An.alLavoro[sp];
    const voce = (sp: "bue" | "asino", nome: string) =>
      `<button data-a="animale" data-sp="${sp}" data-d="-1" data-ed="${id}" aria-label="Meno ${nome}" ${A.animali[sp] <= 0 ? "disabled" : ""}>−1</button><span>${A.animali[sp]} ${nome}</span><button data-a="animale" data-sp="${sp}" data-d="1" data-ed="${id}" aria-label="Più ${nome}" ${liberi(sp) < 1 ? "disabled" : ""}>+1</button>`;
    return `<div class="prow">${voce("asino", "asini")}${voce("bue", "buoi")}</div>
      <p class="pnota">Portano i covoni dai campi all'aia (asino 80 kg col basto, bue 500 kg a strascico [Ipotesi]); le persone del campo li guidano e caricano. Campi che portano qui: ${A.campi}. Liberi: ${liberi("asino")} asini, ${liberi("bue")} buoi.</p>`;
  }

  /** ampliamento a campate: quante, la campata in cantiere col suo posto, o il pulsante Amplia */
  function bloccoCampate(ed: EdificioInfo, e: EconomiaInfo): string {
    const c = DATI.edifici[ed.tipo]?.campata;
    if (!c) return "";
    const n = ed.campate ?? 0, per: string[] = [];
    const fz = c.funzione as Record<string, number>;
    if (fz.ciboKg) per.push(`+${kg(fz.ciboKg)} di cibo`);
    if (fz.legnaKg) per.push(`+${kg(fz.legnaKg)} di legna`);
    if (fz.fienoKg) per.push(`+${kg(fz.fienoKg)} di fieno`);
    if (fz.capiBovini) per.push(`+${fz.capiBovini} buoi`);
    let h = `<p>Campate in più: ${n} di ${c.max}${per.length ? ` · ognuna ${per.join(", ")}` : ""}</p>`;
    if (ed.campataCant) {
      const k = ed.campataCant, p = e.posti.find((q) => q.edificio === ed.id);
      return h + `<p>Campata ${n + 1} in cantiere: fase ${k.fase + 1} di ${k.nFasi} (${esc(k.nome)}), ${Math.round(k.quota * 100)}%${k.fermo.length ? ` · fermo: ${esc(k.fermo.join(", "))}` : ""}</p>${p ? bloccoPosto(p, e) : ""}`;
    }
    if (n >= c.max) return h;
    const a = amplia && amplia.id === ed.id ? amplia : null;
    const kgM = Object.entries(c.materialiKg).filter(([, v]) => (v ?? 0) > 0).map(([m, v]) => `${kg(v as number)} di ${NOMI_MAT[m] ?? m}`).join(", ");
    const giornate = Math.ceil(c.fasi.reduce((t, f) => t + f.giornate, 0));
    h += `<div class="prow"><button data-a="amplia" data-id="${ed.id}" ${a?.ok ? "" : "disabled"}>Amplia di una campata</button></div>`;
    h += `<p class="pnota">${a && !a.ok ? `Non si può: ${esc(a.motivo ?? "")}. ` : ""}Costa circa ${giornate} giornate e ${kgM}; si costruisce sul lato lungo, un pezzo alla volta.</p>`;
    return h;
  }

  function disegna() {
    if (panel.hidden || !cosa) return;
    const e = eco;
    const f = JSON.stringify([cosa, e?.posti, e?.aie, e?.animali, e?.greggi, edifici.find((q) => q.id === cosa!.id)]);
    if (f === firma) return;
    const ed0 = cosa.kind === "edificio" ? edifici.find((q) => q.id === cosa!.id) : undefined;
    // la striscia della campata può liberarsi o occuparsi: si richiede la prova quando cambia qualcosa
    const fp = ed0 && !ed0.cant && !ed0.campataCant && DATI.edifici[ed0.tipo]?.campata ? JSON.stringify([ed0, edifici.length]) : "";
    if (fp && fp !== firmaProva) send({ t: "amplia", id: ed0!.id, prova: true });
    firmaProva = fp;
    firma = f;
    if (!e) { body.innerHTML = "<p>Questa era non ha ancora l'economia.</p>"; return; }
    if (cosa.kind === "gregge") {
      const g = e.greggi?.find((q) => q.id === cosa!.id);
      titolo.textContent = "Pascolo";
      body.innerHTML = g ? `<p>${g.adulti} ${NOMI_SPECIE[g.specie] ?? g.specie} adulti e ${g.giovani} giovani${g.cani ? ` · ${g.cani} cani` : ""}${g.stazzoCapi >= 0 ? ` · lo stazzo ne tiene ${g.stazzoCapi}` : ""}</p>
        <p>${g.alPascolo ? "Ora sono al pascolo" : "Ora sono allo stazzo"} · cibo dell'ultimo mese: ${Math.round(g.quotaCibo * 100)}% del bisogno</p>
        <p class="pnota">Pastori e fienagione qui arrivano col prossimo passo.</p>` : "<p>Questo gregge non c'è più.</p>";
      return;
    }
    if (cosa.kind === "posto") {
      const p = e.posti.find((q) => q.id === cosa!.id);
      titolo.textContent = "Posto di lavoro";
      body.innerHTML = p ? bloccoPosto(p, e) : "<p>Questo posto è stato chiuso.</p>";
      return;
    }
    const ed = edifici.find((q) => q.id === cosa!.id);
    if (!ed) { body.innerHTML = "<p>Questo edificio non c'è più.</p>"; return; }
    const d = DATI.edifici[ed.tipo];
    titolo.textContent = d?.nome ?? ed.tipo;
    if (ed.demolizione) {
      const k = ed.cant ?? ed.campataCant!, p = e.posti.find((q) => q.edificio === ed.id);
      body.innerHTML = `<p>Si demolisce${ed.cant ? "" : " (prima le campate)"}: si smonta ${esc(k.nome)}, ${Math.round((1 - k.quota) * 100)}% · restano ${k.fase} fasi dopo questa. Non serve più a niente; alla fine la terra è libera e torna metà del legno [Ipotesi].</p>${p ? bloccoPosto(p, e) : ""}<p class="pnota">Chiudere il posto ferma la demolizione e l'edificio resta com'era.</p>`;
      return;
    }
    if (ed.cant) {
      const p = e.posti.find((q) => q.edificio === ed.id);
      body.innerHTML = `<p>In cantiere: fase ${ed.cant.fase + 1} di ${ed.cant.nFasi} (${esc(ed.cant.nome)}), ${Math.round(ed.cant.quota * 100)}%${ed.cant.fermo.length ? ` · fermo: ${esc(ed.cant.fermo.join(", "))}` : ""}</p>${p ? bloccoPosto(p, e) : ""}`;
      return;
    }
    const c = capienzaEdificio(DATI, { id: ed.id, tipo: ed.tipo, x: ed.x, y: ed.y, rot: ed.rot as Rotazione, cantiere: null, stato: 1, campate: ed.campate ?? 0 } as Edificio);
    const righe: string[] = [];
    if (c.ciboKg) righe.push(`tiene ${kg(c.ciboKg)} di cibo`);
    if (c.legnaKg) righe.push(`tiene ${kg(c.legnaKg)} di legna`);
    if (c.fienoKg) righe.push(`tiene ${kg(c.fienoKg)} di fieno`);
    if (c.capiBovini) righe.push(`ripara ${c.capiBovini} buoi`);
    const st = Object.entries(c.capiStazzo).filter(([, n]) => n > 0).map(([sp, n]) => `${n} ${sp}`);
    if (st.length) righe.push(`stazzo per ${st.join(" o ")}`);
    let aia = "";
    if (ed.aia) {
      const a = ed.aia;
      aia = `<p>Sull'aia: covoni ${kg(a.covoniKg)}${a.aiata ? ` · aiata di ${kg(a.aiata.kg)}: ${FASI_AIA[a.aiata.fase]} (${Math.round(a.aiata.quota * 100)}%)` : ""} · grano ${kg(a.granoKg)} (al granaio alla prossima giornata) · paglia ${kg(a.pagliaKg)} · pula ${kg(a.pulaKg)}</p>${rigaAnimaliAia(ed.id, e)}`;
    }
    const demol = confermaDemol === ed.id
      ? `<div class="prow"><button data-a="demolisciOk" data-id="${ed.id}">Sì, demolisci</button><button data-a="demolisciNo">No</button></div><p class="pnota">Smetterà subito di servire${ed.aia ? " (i covoni sull'aia si perdono, il grano già battuto va al granaio)" : ""}.</p>`
      : `<div class="prow"><button data-a="demolisci" data-id="${ed.id}">Demolisci</button></div>`;
    body.innerHTML = `${righe.length ? `<p>Capienza: ${righe.join(" · ")}</p>` : ""}${aia}${bloccoCampate(ed, e)}${!righe.length && !aia && !d?.campata ? "<p>Finito.</p>" : ""}${demol}`;
  }

  return {
    /** risposta del nucleo al tocco */
    apri(c: null | { kind: "edificio" | "posto" | "gregge"; id: number }) {
      if (!c) return false;
      cosa = c; firma = ""; firmaProva = ""; confermaDemol = 0; panel.hidden = false; disegna();
      return true;
    },
    economia(e: EconomiaInfo | null) { eco = e; disegna(); },
    edifici(l: EdificioInfo[]) { edifici = l; disegna(); },
    /** esito della prova (o del comando) di ampliamento */
    esitoDemolisci(m: { id: number; ok: boolean; motivo?: string }) { if (!m.ok) { amplia = null; firma = ""; } disegna(); },
    esitoAmplia(m: { id: number; ok: boolean; motivo?: string; prova: boolean }) {
      amplia = m.prova ? { id: m.id, ok: m.ok, motivo: m.motivo } : (m.ok ? null : { id: m.id, ok: false, motivo: m.motivo });
      firma = ""; disegna();
    },
    chiudi,
  };
}
