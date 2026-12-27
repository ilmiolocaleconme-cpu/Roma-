// Scheda di un luogo toccato sulla mappa in Guarda: un edificio (cantiere, aia, magazzino…) o la zona di un posto di lavoro.
// Da qui si assegnano persone e animali (animali all'aia: portano i covoni; al cantiere: portano i materiali).
// Non simula nulla: chiede al nucleo cosa c'è nella cella e mostra il riassunto che arriva con lo stato.
import type { OfficinaInfo } from "../sim/officine";
import datiEdifici from "../../data/edifici/eta_regia.json";
import { capienzaEdificio, type EdificiDati, type Edificio, type Rotazione } from "../core/edifici";
import type { EdificioInfo } from "../core/edifici_mondo";
import type { EconomiaInfo, ToWorker } from "../sim/protocol";
import type { PonteInfo } from "../core/ponti";
import datiPonti from "../../data/ponti/eta_regia.json";
import { testoCantierePonte, testoPonte } from "./ponti";
import { azionePosto, bloccoPosto, bottoneVieta, comeAcqua, doveBevono, esc, kg } from "./persone";

const DATI = datiEdifici as unknown as EdificiDati;
const NOMI_MAT: Record<string, string> = { legnoDuro: "legno duro", legnoTenero: "legno tenero", paglia: "paglia", argilla: "argilla", pietra: "pietra" };
const FASI_AIA = ["", "si stende", "si batte", "si spaglia", "si ventila"];

const NOMI_SPECIE: Record<string, string> = { pecora: "pecore", capra: "capre", maiale: "maiali", bue: "buoi", asino: "asini", cavallo: "cavalli" };

export function creaSchedaLuogo(send: (m: ToWorker) => void, alChiudere: () => void = () => {},
  /** ridisegnare la zona di un posto (richiesta utente 2026-12-22): main entra nel disegno della zona per quel posto */
  ridisegna: (p: EconomiaInfo["posti"][number]) => void = () => {}) {
  const panel = document.getElementById("luogo")!;
  const body = document.getElementById("luogobody")!;
  const titolo = document.getElementById("luogotitolo")!;
  let cosa: null | { kind: "edificio" | "posto" | "gregge" | "quartiere" | "ponte"; id: number } = null;
  let eco: EconomiaInfo | null = null, edifici: EdificioInfo[] = [], ponti: PonteInfo[] = [], officine: OfficinaInfo[] = [];
  /** i passi della produzione in un edificio, con le quantità vere, e il viaggio verso il deposito */
  const bloccoPassi = (id: number) => {
    const o = officine.find((q) => q.ed === id); if (!o) return "";
    const lavora = o.passi.some((p) => p.attivo);
    return `<ol class="passi">${o.passi.map((p) => `<li class="${p.attivo ? "ora" : ""}"><span>${esc(p.nome)}${p.testo ? ` · <b>${esc(p.testo)}</b>` : ""}</span><i style="width:${Math.round(p.q * 100)}%"></i></li>`).join("")}</ol>${o.scavo ? `<p class="pnota">Il fondo della cava è sceso di ${(o.scavo * 0.45).toLocaleString("it-IT", { maximumFractionDigits: 1 })} m.</p>` : ""}${o.viaggio ? `<p>${esc(o.viaggio)}.</p>` : ""}${o.tipo === "deposito" ? "" : `<p class="pnota">${lavora ? "" : "Adesso non si lavora: è sera, oppure le scorte bastano o manca una materia. "}Le merci pronte partono dopo mezzogiorno: contano come scorta quando arrivano al deposito, o al centro del villaggio se il deposito non c'è.</p>`}`;
  };
  let firma = "", firmaProva = "", confermaDemol = 0;
  /** risposta del nucleo alla prova di ampliamento, per edificio */
  let amplia: null | { id: number; ok: boolean; motivo?: string } = null;
  /** capanne da far costruire nel quartiere aperto */
  let nCapanne = 0;

  const chiudi = () => { panel.hidden = true; cosa = null; alChiudere(); };
  document.getElementById("luogoX")!.addEventListener("click", chiudi);
  body.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.dataset.a === "amplia") { send({ t: "amplia", id: Number(b.dataset.id) }); b.disabled = true; return; }
    // demolire non si annulla senza perdere il lavoro: serve un secondo tocco di conferma
    if (b.dataset.a === "pianoPonte") { send({ t: "pianoPonte", id: Number(b.dataset.id), togli: b.dataset.togli === "1" }); b.disabled = true; setTimeout(() => { b.disabled = false; }, 1500); return; } // se il nucleo rifiuta (carovana in viaggio) si può riprovare
    if (b.dataset.a === "demolisci") { confermaDemol = Number(b.dataset.id); firma = ""; disegna(); return; }
    if (b.dataset.a === "demolisciOk") { send({ t: "demolisci", id: Number(b.dataset.id) }); confermaDemol = 0; b.disabled = true; return; }
    if (b.dataset.a === "capMeno" || b.dataset.a === "capPiu") { nCapanne = Math.max(1, Math.min(40, nCapanne + (b.dataset.a === "capPiu" ? 1 : -1))); firma = ""; disegna(); return; }
    if (b.dataset.a === "capOk" && cosa?.kind === "quartiere") { send({ t: "quartiere", op: { op: "capanne", id: cosa.id, n: nCapanne } }); b.disabled = true; return; }
    if (b.dataset.a === "quartTogli" && cosa?.kind === "quartiere") { send({ t: "quartiere", op: { op: "togli", id: cosa.id } }); chiudi(); return; }
    if (b.dataset.a === "ridisegna" && eco) { const p = eco.posti.find((q) => q.id === Number(b.dataset.id)); if (p) { ridisegna(p); chiudi(); } return; }
    if (b.dataset.a === "orto") { send({ t: "lavoro", op: { op: "orto", famiglia: Number(b.dataset.f), prodotto: b.dataset.p! } }); b.disabled = true; return; }
    if (b.dataset.a === "fuoco") { send({ t: "fuoco", id: Number(b.dataset.id), acceso: b.dataset.on === "1" }); b.disabled = true; return; }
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
    const f = JSON.stringify([cosa, e?.posti, e?.aie, e?.animali, e?.greggi, e?.quartieri, e?.caseServono, nCapanne, edifici.find((q) => q.id === cosa!.id)]);
    if (f === firma) return;
    const ed0 = cosa.kind === "edificio" ? edifici.find((q) => q.id === cosa!.id) : undefined;
    // la striscia della campata può liberarsi o occuparsi: si richiede la prova quando cambia qualcosa
    const fp = ed0 && !ed0.cant && !ed0.campataCant && DATI.edifici[ed0.tipo]?.campata ? JSON.stringify([ed0, edifici.length]) : "";
    if (fp && fp !== firmaProva) send({ t: "amplia", id: ed0!.id, prova: true });
    firmaProva = fp;
    firma = f;
    if (!e) { body.innerHTML = "<p>Questa era non ha ancora l'economia.</p>"; return; }
    if (cosa.kind === "ponte") {
      const id = cosa.id, p = ponti.find((q) => q.id === id);
      if (!p) { chiudi(); return; }
      titolo.textContent = p.nome;
      body.innerHTML = testoPonte(p, Object.fromEntries(Object.entries(datiPonti.calcolo.carichi).map(([k, v]) => [k, v.nome])));
      return;
    }
    if (cosa.kind === "gregge") {
      const g = e.greggi?.find((q) => q.id === cosa!.id);
      titolo.textContent = "Pascolo";
      body.innerHTML = g ? `<p>${g.adulti} ${NOMI_SPECIE[g.specie] ?? g.specie} adulti e ${g.giovani} giovani${g.cani ? ` · ${g.cani} cani` : ""}${g.stazzoCapi >= 0 ? ` · lo stazzo ne tiene ${g.stazzoCapi}` : ""}</p>
        <p>${g.alPascolo ? "Ora sono al pascolo" : "Ora sono allo stazzo"} · cibo dell'ultimo mese: ${Math.round(g.quotaCibo * 100)}% del bisogno${doveBevono(g)}</p>
        <p class="pnota">Pastori e fienagione qui arrivano col prossimo passo.</p>` : "<p>Questo gregge non c'è più.</p>";
      return;
    }
    if (cosa.kind === "quartiere") {
      const q = e.quartieri?.find((k) => k.id === cosa!.id), sv = e.caseServono;
      titolo.textContent = "Zona per abitazioni";
      if (!q) { body.innerHTML = "<p>Questa zona non c'è più.</p>"; return; }
      if (!nCapanne) nCapanne = Math.max(1, Math.min(40, sv?.totale || 1));
      body.innerHTML = `<p>${q.capanne} capanne finite (${q.abitate} abitate, ${q.libere} libere)${q.inCantiere ? ` · ${q.inCantiere} in cantiere` : ""}</p>
        ${sv ? `<p>Ne servono ancora ${sv.totale}: ${sv.senzaCasa} famiglie senza casa, ${sv.coppiePronte} coppie pronte a mettere su casa, ${sv.libere} capanne libere in tutto il villaggio. Gli immigrati arrivano solo se ci sono capanne libere.</p>` : ""}
        <div class="prow"><button data-a="capMeno" aria-label="Una capanna in meno" ${nCapanne <= 1 ? "disabled" : ""}>−1</button><span>${nCapanne} capanne</span><button data-a="capPiu" aria-label="Una capanna in più" ${nCapanne >= 40 ? "disabled" : ""}>+1</button><button data-a="capOk">Costruisci</button></div>
        <p class="pnota">Le famiglie scelgono dove posarle nella zona: le più vicine al centro prima, ognuna con accanto il suo orto recintato (20×20 m). Ognuna è un cantiere: si toccano per persone e animali.</p>
        <div class="prow"><button data-a="quartTogli">Togli la zona</button></div><p class="pnota">Le capanne restano dove sono.</p>`;
      return;
    }
    if (cosa.kind === "posto") {
      const p = e.posti.find((q) => q.id === cosa!.id), po = ponti.find((q) => q.posto === cosa!.id);
      titolo.textContent = po ? `${po.nome} in cantiere` : p?.bottega ? p.bottega.nome : p?.tipo === "traghetto" ? "Traghetto" : p?.tipo === "pascolo" ? "Pascolo" : p?.tipo === "fieno" ? "Prato da fieno" : p?.tipo === "coltura" ? (p.vigna?.pianta === "olivo" ? "Oliveto" : "Vigna") : "Posto di lavoro";
      const rid = p && p.zona && (p.tipo === "campo" || p.tipo === "bosco" || p.tipo === "fieno" || p.tipo === "pascolo")
        ? `<div class="prow"><button data-a="ridisegna" data-id="${p.id}">Ridisegna la zona</button></div><p class="pnota">Disegni il contorno nuovo col dito: il lavoro già fatto resta sulla parte che rimane.${p.tipo === "campo" && e.posti.some((q) => q.perCampo === p.id) ? " Il disboscamento del campo segue la zona nuova." : ""}</p>` : "";
      const pa = p?.pascolo;
      const notte = pa ? `<p>Di notte: ${pa.riparo ? `${pa.riparo} a ${pa.riparoM} m dal centro del pascolo` : "recinto di frasche al margine del pascolo (nessuno stazzo o stalla costruito con posto)"}. ${pa.passa ? (pa.passa.ponte ? "Passano il fiume sul ponte. " : `Passano il fiume in barca a turni: ${pa.passa.capi} per volta, ${pa.passa.corse} ${pa.passa.corse > 1 ? "corse" : "corsa"}; per questo partono prima di sera. `) : ""}I pastori ce le portano al tramonto e le riportano al pascolo all'alba.</p><p>${pa.allevamento}</p>` : "";
      const disb = notte + (p?.perCampo !== undefined ? `<p>Disbosca per il campo ${p.perCampo}: il prato liberato si ara subito; a lavoro finito queste persone passano al campo.</p>` : "");
      body.innerHTML = p ? (po ? testoCantierePonte(po) : "") + disb + bloccoPosto(p, e) + rid : "<p>Questo posto è stato chiuso.</p>";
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
    // magazzini: quanto c'è dentro adesso, su quanto ci sta (dal worker); senza, solo la capienza
    let dentro = "";
    if (ed.contenuto?.length) {
      const q = (n: number, u: string) => (u === "kg" ? kg(n) : `${n}`);
      dentro = `<p>Dentro: ${ed.contenuto.map((r) => `<b>${q(r.qta, r.unita)}</b> di ${q(r.cap, r.unita)} di ${esc(r.voce)} (${r.cap > 0 ? Math.round((r.qta / r.cap) * 100) : 0}%)`).join(" · ")}</p>`;
    } else {
      if (c.ciboKg) righe.push(`tiene ${kg(c.ciboKg)} di cibo`);
      if (c.legnaKg) righe.push(`tiene ${kg(c.legnaKg)} di legna`);
      if (c.fienoKg) righe.push(`tiene ${kg(c.fienoKg)} di fieno`);
      if (c.capiBovini) righe.push(`ripara ${c.capiBovini} buoi`);
    }
    const st = Object.entries(c.capiStazzo).filter(([, n]) => n > 0).map(([sp, n]) => `${n} ${sp}`);
    if (st.length) righe.push(`stazzo per ${st.join(" o ")} (le greggi non lo usano ancora: dormono nel loro recinto di partenza)`);
    let aia = "";
    if (ed.aia) {
      const a = ed.aia;
      aia = `<p>Sull'aia: covoni ${kg(a.covoniKg)}${a.aiata ? ` · aiata di ${kg(a.aiata.kg)}: ${FASI_AIA[a.aiata.fase]} (${Math.round(a.aiata.quota * 100)}%)` : ""} · grano ${kg(a.granoKg)} (al granaio alla prossima giornata) · paglia ${kg(a.pagliaKg)} · pula ${kg(a.pulaKg)}</p>${rigaAnimaliAia(ed.id, e)}`;
    }
    const demol = confermaDemol === ed.id
      ? `<div class="prow"><button data-a="demolisciOk" data-id="${ed.id}">Sì, demolisci</button><button data-a="demolisciNo">No</button></div><p class="pnota">Smetterà subito di servire${ed.aia ? " (i covoni sull'aia si perdono, il grano già battuto va al granaio)" : ""}.</p>`
      : `<div class="prow"><button data-a="demolisci" data-id="${ed.id}">Demolisci</button></div>`;
    let casa = "";
    if (ed.casa !== undefined) {
      const h = ed.casa;
      if (!h) casa = `<p>Libera: ci può andare una famiglia nuova (una coppia che si sposa o immigrati).</p>`;
      else {
        const tot = h.uomini + h.donne + h.anziani + h.bambini;
        casa = `<p>Ci abita una famiglia di ${tot} persone: ${h.uomini} uomini, ${h.donne} donne, ${h.anziani} anziani, ${h.bambini} bambini · posti ${h.personeMax}</p>`;
        if (h.dispensa) casa += `<p>In dispensa: farro ${kg(h.dispensa.farro)}, fave ${kg(h.dispensa.fave)}, legna ${kg(h.dispensa.legna)} · il cibo basta ${h.giorniCibo} giorni${(h.giorniCibo ?? 0) < 30 ? " (<b>poco</b>)" : ""}, la legna ${(h.giorniLegna ?? 0) >= 999 ? "per ora non serve" : `${h.giorniLegna} giorni`}${(h.giorniLegna ?? 999) < 15 ? " (<b>poca</b>: d'inverno si muore di freddo)" : ""}</p>`;
        if (h.acqua) casa += h.acqua.litri ? `<p>Acqua: ${h.acqua.litri} litri al giorno da ${esc(h.acqua.nome)}, ${h.acqua.m.toLocaleString("it-IT")} m di strada · ${h.acqua.ore.toLocaleString("it-IT")} ore al giorno${h.acqua.copertura < 0.999 ? ` · <b>basta per il ${Math.round(h.acqua.copertura * 100)}%</b>` : ""}<br>Com'è: ${comeAcqua(h.acqua)}${h.acqua.male >= 1 ? ` · <b>sono malati: lavorano il ${h.acqua.male}% in meno</b>` : ""}</p>` : `<p><b>Senz'acqua${h.acqua.giorniSenza ? ` da ${h.acqua.giorniSenza} giorni` : ""}</b>: nessun punto raggiungibile.</p>`;
        if (h.malcontento !== undefined) casa += `<p>Malcontento ${h.malcontento} su 100${h.causa && h.malcontento >= 20 ? `: ${esc(h.causa)}` : ""} · terra sua ${(h.terraHa ?? 0).toLocaleString("it-IT", { maximumFractionDigits: 2 })} ha · giornate per la comunità quest'anno ${h.giornate}, dovute ${h.dovute}</p>`;
        if (h.orto) casa += h.orto.m2 > 0 ? `<p>Orto recintato di ${h.orto.m2} m²: il prodotto è della famiglia.</p><div class="prow" style="flex-wrap:wrap">${h.orto.prodotti.map((q) => { const si = q.id === h.orto!.prodotto; return `<button data-a="orto" data-f="${h.famiglia}" data-p="${q.id}" aria-pressed="${si}" ${si || q.pieno ? "disabled" : ""}>${si ? "✓ " : ""}${esc(q.nome)}</button>`; }).join("")}</div>${h.orto.prodotti.some((q) => q.pieno) ? `<p class="pnota">Le produzioni spente le fanno solo poche famiglie, e per ora sono al completo.</p>` : ""}` : `<p>Senza orto: accanto non c'è posto.</p>`;
        if (h.tenore !== undefined) casa += `<p>Famiglia <b>${esc(h.livello ?? "")}</b> (tenore di vita ${h.tenore} su 100)${h.beni ? ` · ha da parte ${esc(h.beni)}` : ""}</p><p>Paga dell'ultima giornata fuori casa: ${esc(h.paga || "nessuna")}${h.preso ? ` · all'ultimo mercato ha preso ${esc(h.preso)} dando ${esc(h.dato ?? "")}` : ""}</p>`;
        if (h.lavoro) casa += h.lavoro.length ? `<p>Al lavoro: ${h.lavoro.map((l) => `${l.n} a ${esc(l.nome)}, ${l.m.toLocaleString("it-IT")} m da casa`).join(" · ")}</p>` : `<p>Nessuno al lavoro adesso.</p>`;
        if (h.crescita) casa += `<p>${h.crescita === "dividersi" ? "Stanno stretti: una coppia può mettere su casa, se c'è una capanna libera." : h.crescita === "piena" ? "<b>Casa piena</b>: nascono meno bambini. Servono capanne nuove." : "C'è posto: la famiglia può crescere."}</p>`;
        if (h.stato !== undefined) casa += `<p class="pnota">Capanna ${h.stato >= 0.7 ? "in buono stato" : h.stato >= 0.3 ? "da riparare" : "cadente"} (${Math.round(h.stato * 100)}%). Con l'usura le famiglie la riparano sotto il 60%.</p>`;
      }
    }
    let mercato = "";
    if (ed.mercato) {
      const m = ed.mercato, chi = (b: (typeof m.banchi)[number]) => [b.famiglie ? `${b.famiglie} ${b.famiglie === 1 ? "famiglia" : "famiglie"}` : "", b.tesoro ? "comunità" : ""].filter(Boolean).join(" e ");
      mercato = !m.inUso ? `<p>Il villaggio usa già un altro mercato: questo resta vuoto.</p>`
        : `<p>${m.fase === "andata" ? `<b>Giornata di mercato.</b> ${m.portano} famiglie stanno portando la merce ai banchi. Si scambia alla fine della giornata.` : m.fase === "ritorno" ? `<b>Scambi fatti.</b> Ognuno riporta a casa quello che ha preso e quello che non ha venduto.` : "Banchi vuoti: si tiene mercato una volta al mese."}</p>
          ${m.banchi.length ? `<p>Sui banchi:</p><ul style="margin:0;padding-left:18px">${m.banchi.map((b) => `<li>${esc(b.nome)} <small>(${chi(b)})</small></li>`).join("")}</ul>` : ""}
          ${m.ultimo ? `<p>Ultimi scambi: ${esc(m.ultimo)}.</p>` : ""}
          <p class="pnota">Si vende solo la merce portata qui a spalla: chi abita vicino porta di più. Finché è sui banchi non si può mangiare né usare. Se demolisci il mercato ognuno si riprende la sua, e si torna a barattare tra vicini.</p>`;
    }
    let fuoco = "";
    if (ed.fuoco) {
      const f = ed.fuoco, notti = f.legnaKgNotte > 0 ? Math.floor(e.granaio.legna / f.legnaKgNotte) : 0;
      fuoco = `<p>${f.spento ? "Spento da te." : f.acceso ? "Acceso: di notte fa luce" : "<b>Spento: manca la legna comune</b>"}${!f.spento && f.acceso ? ` per ${f.luceM} m intorno.` : ""}</p>
        <p>Brucia ${kg(f.legnaKgNotte)} di legna a notte dalla legna comune (ce n'è per ${notti.toLocaleString("it-IT")} notti di questo fuoco). Vicino allo stazzo tiene lontani i lupi; vicino alle capanne può appiccare il fuoco.</p>
        <div class="prow"><button data-a="fuoco" data-id="${ed.id}" data-on="${f.spento ? 1 : 0}">${f.spento ? "Accendi" : "Spegni"}</button></div>
        <p class="pnota">Riacceso, riparte dalla prossima giornata se c'è legna.</p>`;
    }
    if (ed.acqua) {
      const a = ed.acqua, l = (n: number) => `${n.toLocaleString("it-IT")} litri`, v = a.vasca, c = a.canna;
      if (v) dentro += `<p>In vasca <b>${l(v.litri)}</b> su ${l(v.cap)} (${Math.round((v.litri / v.cap) * 100)}%). Raccoglie la pioggia di ${Math.round(v.raccoltaM2)} m² attorno.</p>`;
      if (c) dentro += `<p>Canna di ${c.profondoM.toLocaleString("it-IT")} m, <b>${c.acquaM > 0 ? `${c.acquaM.toLocaleString("it-IT")} m d'acqua` : "secca"}</b> sul fondo.${c.cattiva ? " <b>Acqua cattiva</b>: la palude è troppo vicina." : ""}</p>`;
      dentro += `<p>Acqua ${comeAcqua(a)}${a.vietato ? " · <b>vietato berci</b>" : ""}</p><div class="prow">${bottoneVieta(a)}</div>`;
      if (a.litriGiorno >= 1e8) dentro += `<p>${a.famiglie ? `Ci ${a.famiglie === 1 ? "va una famiglia, prende" : `vanno ${a.famiglie} famiglie, prendono`} ${l(a.presi)} al giorno.` : "Per ora nessuna famiglia ci va a bere."}</p><p class="pnota">Qui la brocca si riempie più in fretta che sulla riva nuda, e gli acquaioli mandati al Tevere caricano in metà tempo. Il divieto sul Tevere vale anche qui.</p>`;
      else dentro += `<p>${v ? "" : `Può dare <b>${l(a.litriGiorno)}</b> al giorno. `}${a.famiglie ? `Ci ${a.famiglie === 1 ? "va una famiglia, prende" : `vanno ${a.famiglie} famiglie, prendono`} ${l(a.presi)} al giorno.` : "Per ora non ci va nessuno."}</p><p class="pnota">${v ? `Gli ultimi ${l(v.riservaL)} non si bevono: restano contro il fuoco. Due cisterne vicine si dividono la stessa pioggia.` : "L'acqua segue la falda: cala d'estate, risale con le piogge d'autunno."}${a.famiglie ? "" : " Chi ha acqua più comoda altrove non ci viene."}</p>`;
    }
    if (ed.acqua?.vasca) {
      const pa = e.posti.find((q) => q.acqua?.cisterna === ed.id);
      dentro += pa ? bloccoPosto(pa, e) : `<div class="prow"><button data-a="acquaioli" data-c="${ed.id}">Manda 2 persone a riempirla</button></div><p class="pnota">Prendono l'acqua al Tevere (o alla fonte, lo scegli dopo) e la versano qui. Con asini o buoi ne portano molta di più.</p>`;
    }
    const pb = e.posti.find((q) => q.bottega?.edificio === ed.id), bottega = pb ? bloccoPosto(pb, e) : "";
    body.innerHTML = `${bloccoPassi(ed.id)}${bottega}${casa}${mercato}${fuoco}${dentro}${righe.length ? `<p>Capienza: ${righe.join(" · ")}</p>` : ""}${aia}${bloccoCampate(ed, e)}${!righe.length && !aia && !bottega && !casa && !mercato && !fuoco && !dentro && !d?.campata && !officine.some((o) => o.ed === ed.id) ? "<p>Finito.</p>" : ""}${demol}`;
  }

  return {
    /** risposta del nucleo al tocco */
    apri(c: null | { kind: "edificio" | "posto" | "gregge" | "quartiere" | "ponte"; id: number }) {
      if (!c) return false;
      if (c.kind !== cosa?.kind || c.id !== cosa?.id) nCapanne = 0;
      cosa = c; firma = ""; firmaProva = ""; confermaDemol = 0; panel.hidden = false; disegna();
      return true;
    },
    economia(e: EconomiaInfo | null) { eco = e; disegna(); },
    edifici(l: EdificioInfo[]) { edifici = l; disegna(); },
    officine(l: OfficinaInfo[]) { officine = l; if (cosa?.kind === "edificio" && l.some((o) => o.ed === cosa!.id)) disegna(); },
    ponti(l: PonteInfo[]) { ponti = l; if (cosa?.kind === "ponte" || (cosa?.kind === "posto" && l.some((q) => q.posto === cosa!.id))) { firma = ""; disegna(); } },
    /** esito della prova (o del comando) di ampliamento */
    esitoDemolisci(m: { id: number; ok: boolean; motivo?: string }) { if (!m.ok) { amplia = null; firma = ""; } disegna(); },
    esitoAmplia(m: { id: number; ok: boolean; motivo?: string; prova: boolean }) {
      amplia = m.prova ? { id: m.id, ok: m.ok, motivo: m.motivo } : (m.ok ? null : { id: m.id, ok: false, motivo: m.motivo });
      firma = ""; disegna();
    },
    chiudi,
  };
}
