// Interfaccia del banco di prova (fasi 0-1): grafica, telecamera, misure. Nessuna regola di gioco qui:
// tutto ciò che cambia il mondo passa come comando al nucleo nel Web Worker.
import { cuociRilievo, soleRilievo } from "./render/rilievo_luce";
import "./render/gradazione"; // prima di ogni materiale
import * as THREE from "three";
import { AgentsRenderer } from "./render/agents";
import { OrbitCam } from "./render/camera";
import { Carta } from "./render/carta";
import { ALTEZZE, altezzaDi, inquadraRegione, inquadraTutto, type Altezza } from "./render/altezze";
import { Orizzonte } from "./render/orizzonte";
import { MercatoRenderer } from "./render/mercato";
import { PoderiRenderer } from "./render/poderi";
import { OfficineRenderer } from "./render/officine";
import { TIPI_NUOVI } from "./render/officine_geo";
import { Territorio, type PaccoLargo, type PaccoTerritorio } from "./core/territorio";
import { Riquadri } from "./render/riquadri";
import { Massi } from "./render/roccia";
import { MontiLontani } from "./render/monti_lontani";
import { Vie } from "./render/vie";
import { Viaggiatori, type CarovanaVista } from "./render/viaggiatori";
import type { QualeCarovana } from "./core/carovana";
import { creaAvvio } from "./ui/avvio";
import { creaSegui } from "./ui/segui";
import { creaSchedaCarovana } from "./ui/carovana";
import { dataDelGiorno } from "./ui/data";
import { Erba } from "./render/erba";
import { CampiRenderer } from "./render/campi";
import { LuciRenderer, type FuocoDisegno } from "./render/luci";
import { AlberiRenderer, type StatoBosco } from "./render/alberi";
import { AbitantiRenderer } from "./render/abitanti";
import { AnimaliRenderer, FAUNA_DISEGNO } from "./render/animali";
import { Scena, telefono } from "./render/scena";
import { TerrainRenderer } from "./render/terrain";
import { WorksRenderer } from "./render/works";
import { creaPannelloPersone } from "./ui/persone";
import { creaSchedaAbitante } from "./ui/abitante";
import { creaSchedaLuogo } from "./ui/luogo";
import { EvidenziaZona } from "./render/evidenzia";
import { creaBarra } from "./ui/barra";
import { EdificiRenderer, ID_FUORI } from "./render/edifici";
import { BasamentiRenderer } from "./render/basamenti";
import { pannelloProva, ProvaPendio } from "./prova/pendio";
import { folla } from "./prova/folla";
import { aggiungiGente, leggera } from "./prova/leggera";
import { RecintiRenderer } from "./render/recinti";
import { creaPannelloEdifici } from "./ui/edifici";
import { creaPannelloPonti } from "./ui/ponti";
import { PontiRenderer } from "./render/ponti";
import { soleATerra } from "./render/ombre_terra";
import { Chiatte } from "./render/chiatte";
import datiChiatte from "../data/ponti/chiatte.json";
import type { PonteInfo } from "./core/ponti";
import type { EdificioInfo } from "./core/edifici_mondo";
import type { EconomiaInfo, FromWorker, FullState, ToWorker } from "./sim/protocol";
import { distanzaCelle, ettariCelle, MAX_LATO_AREA, MIN_CELLE_ZONA } from "./core/area";
import { controllaPoligono, Poligono, semplifica } from "./core/poligono";
import { ETA_REGIA } from "./core/era";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const toastEl = $("toast");
let toastTimer = 0;
function toast(msg: string, ms = 2600) {
  toastEl.textContent = msg; toastEl.style.display = "block";
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (toastEl.style.display = "none"), ms);
}

const avvio = creaAvvio($("loading"), $("loadinfo"), $("loadbar")); // barra del caricamento iniziale (src/ui/avvio.ts)

// ---------- scena ----------
const canvas = $<HTMLCanvasElement>("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); // MSAA: sui telefoni (GPU a tasselli) costa poco e serve ai bordi di foglie e canne
const dpr = window.devicePixelRatio || 1;
const RES = [1, 1.5, 2].filter((r) => r <= Math.max(1, dpr));
let resIdx = telefono ? 0 : Math.min(1, RES.length - 1); // telefono: 1× (1,5× costa 2,25 volte i pixel)
// risoluzione dinamica sul telefono: sotto 27 fps si abbassa (fino al 60%), sopra 40 risale; il pulsante Risoluzione resta la base
let dinScala = 1, dinUltimo = 0, dinCambia = false; // il cambio si applica all'inizio del fotogramma: ridimensionare la tela dopo il disegno la lascia vuota (lampo chiaro)
const applicaRes = () => renderer.setPixelRatio(RES[resIdx] * dinScala);
applicaRes();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 2, 14000);
let oraTesto = "";
const MOMENTO: Record<string, string> = { notte: "notte", alba: "alba", giorno: "", rientro: "si torna a casa", sera: "sera" };
const scena = new Scena(renderer, scene, camera); // cielo, luce, ombre, nebbia (src/render/scena.ts)
let edifici: EdificiRenderer | null = null; // capanne, granai… e loro cantieri (src/render/edifici.ts), stato dal nucleo
let edificiLista: EdificioInfo[] | null = null;
let ponti: PontiRenderer | null = null; // ponti di legno (src/render/ponti.ts), stato dal nucleo
let pontiLista: PonteInfo[] = [];
let chiatte: Chiatte | null = null; // chiatte del villaggio e quelle sulle strade (src/render/chiatte.ts)
let tevereCm = 0;
let chiatteMsg: Extract<FromWorker, { t: "chiatte" }> | null = null;
const mostraChiatte = () => { if (chiatte && chiatteMsg && terrain) chiatte.imposta(chiatteMsg.lista, (x, y) => terrain!.toScene(x, y), chiatteMsg.livelloCm / 100, chiatteMsg.diLa, datiChiatte.livelloPienaCm / 100); };
/** su cosa poggia chi cammina: terra, piano del ponte o della chiatta */
/** quota dell'acqua (m), o del terreno dove è asciutto */
const quotaAcqua = (x: number, z: number) => { if (!terrain) return 0; const c = terrain.cell(...terrain.toGrid(x, z)); return c.h / 100 + c.w / 1000; };
const pianoDi = (x: number, z: number) => (terrain ? Math.max(terrain.heightAt(x, z), ponti?.quota(x, z) ?? -Infinity, chiatte?.quota(x, z) ?? -Infinity) : 0);
let officine: OfficineRenderer | null = null; // cave, botteghe e deposito un passo alla volta, merci in viaggio (src/render/officine.ts)
let ultimeOfficine: import("./sim/officine").OfficinaInfo[] = [];
let poderi: PoderiRenderer | null = null; // capanne finite, tutte diverse, e orti di casa (src/render/poderi.ts)
let mercato: MercatoRenderer | null = null; // banchi del mercato comune con la merce che c'è davvero (src/render/mercato.ts)
let provaPendio: ProvaPendio | null = null;
let basamenti: BasamentiRenderer | null = null; // pietre a secco ai bordi degli edifici spianati sui pendii
let alberi: AlberiRenderer | null = null; // alberi e canneti del bosco (src/render/alberi.ts), stato dal nucleo
let fauna: AnimaliRenderer | null = null; // selvaggina vicina e lupi (src/sim/fauna_moto.ts), pacco animali/fauna.json
let ultimaFauna: import("./sim/greggi_moto").StatoMotoGreggi | null = null;
let vistaMandata = { x: 1e9, y: 1e9 };
let animali: AnimaliRenderer | null = null; // capi delle greggi animati (src/render/animali.ts), posizioni dal worker
let ultimiCampi: import("./sim/protocol").CampoCelle[] = []; // campi a celle da 10 m dal nucleo
let ultimiAlLavoro: import("./sim/animali_lavoro_moto").AnimaleAlLavoro[] = []; // buoi, asini, cavalli al lavoro (arriva prima di "greggi")
let ultimiGreggi: import("./sim/greggi_moto").StatoMotoGreggi | null = null; // ultime posizioni dei capi dal worker
let campi: CampiRenderer | null = null; // terra dei campi per stato e colture che crescono (src/render/campi.ts)
let ultimoGiorno = -1;
let orizzonte: Orizzonte | null = null; // terra oltre il bordo dell'area (src/render/orizzonte.ts)
let recinti: RecintiRenderer | null = null; // staccionate dei pascoli (src/render/recinti.ts)
let luci: LuciRenderer | null = null; // fiamme e bagliore dei fuochi di notte (src/render/luci.ts)
let ultimiFuochi: FuocoDisegno[] = [];
let ultimoAnno = -753; // anno del calendario (negativo = a.C.), dal messaggio di stato
let erba: Erba | null = null; // erba e canne lette dallo strato vegetazione (src/render/erba.ts)

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// ---------- nucleo ----------
// Sul telefono il file del nucleo a volte non arriva e la barra restava ferma al 26% senza dire niente (utente, 2026-12-28).
// Ora il nucleo saluta appena parte: se tace o dà errore si riprova, l'ultima volta leggendo il file e avviandolo dalla memoria.
const nuovoNucleo = () => new Worker(new URL("./sim/worker.ts", import.meta.url), { type: "module" }); // scritto così: Vite lo riconosce
let worker = nuovoNucleo();
let nucleoVivo = false, nucleoPronto = false, tentativi = 1, attesaNucleo = 0, motivoNucleo = "", ripresa = false;
let inizioNucleo: { base: ArrayBuffer; seed: number } | null = null;
const send = (m: ToWorker) => worker.postMessage(m);
function collega(w: Worker) {
  w.onmessage = (e) => { if (w === worker) { if (!nucleoVivo) { nucleoVivo = true; clearTimeout(attesaNucleo); } riceviNucleo(e); } };
  w.onerror = (e) => {
    if (w !== worker) return; const testo = e.message || "il file del motore non si carica";
    if (nucleoPronto) { toast(`Errore nel nucleo: ${testo}`, 8000); return; }
    motivoNucleo = testo; void riprovaNucleo();
  };
  clearTimeout(attesaNucleo); attesaNucleo = window.setTimeout(() => { if (!nucleoVivo) { motivoNucleo ||= "il motore non risponde"; void riprovaNucleo(); } }, 20000);
}
async function riprovaNucleo() {
  if (ripresa) return; ripresa = true; clearTimeout(attesaNucleo); worker.terminate(); nucleoVivo = false;
  if (tentativi >= 4) { avvio.errore(`Il motore del gioco non parte: ${motivoNucleo}. Controlla la connessione, chiudi la pagina e riaprila.`); return; }
  await new Promise((ok) => window.setTimeout(ok, 1200 * tentativi)); tentativi++;
  try {
    const pagina = document.querySelector('script[src$="main.js"]') ? new URL("./worker.js", document.baseURI) : null; // solo nelle pagine di prova
    let nuovo: Worker | null = null;
    if (tentativi >= 3 && pagina) {
      const r = await fetch(pagina, { cache: "reload" }); if (!r.ok) throw new Error(`file del motore: errore ${r.status}`);
      const testo = (await r.text()).replace(/(["'])\.\/([\w.-]+\.js)\1/g, (_, q, f) => q + new URL(f, pagina).href + q); // i pezzi vicini vanno chiamati per intero
      nuovo = new Worker(URL.createObjectURL(new Blob([testo], { type: "text/javascript" })), { type: "module" });
    }
    worker = nuovo ?? nuovoNucleo(); ripresa = false; collega(worker);
    if (inizioNucleo) send({ t: "init", ...inizioNucleo });
  } catch (err) { motivoNucleo = (err as Error).message; ripresa = false; void riprovaNucleo(); }
}
let terrain: TerrainRenderer | null = null;
let works: WorksRenderer | null = null;
let orbit: OrbitCam | null = null;
let coreMem = 0;
let gridSize = 0;
let agents: AgentsRenderer | null = null;
let ultimaEconomia: import("./sim/protocol").EconomiaInfo | null = null;
let idAbitanti: Uint32Array = new Uint32Array(0); // id dell'ultimo messaggio "abitanti", per il tocco

const riceviNucleo = (e: MessageEvent<FromWorker>) => {
  const m = e.data;
  switch (m.t) {
    case "ready": nucleoPronto = true; inizioNucleo = null; avvio.segna("terreno"); start(m); break;
    case "loaded": conVecchio = inArrivo; terrain?.setState(m); if (terrain) cuociRilievo(terrain); massi?.svuota(); works?.setState(m); toast("Salvataggio caricato"); break;
    case "patch": terrain?.patch(m.x0, m.y0, m.w, m.h, m.height, m.water, m.veg, m.opera, m.soil); works?.patch(m.x0, m.y0, m.w, m.h); break;
    case "bosco": boscoStato = m.stato; alberi?.imposta(m.stato); break;
    case "animaliLavoro": ultimiAlLavoro = m.lista; animali?.impostaLavoroLista(m.lista); break;
    case "campi": ultimiCampi = m.lista; edifici?.raccolto(m.lista); campi?.imposta(m.lista); break; // biche di covoni (thread edifici); terra per stato e colture (campi.ts)
    case "greggi": ultimiGreggi = m.stato; animali?.imposta(ultimiGreggi); break;
    case "fauna": ultimaFauna = m.stato; fauna?.imposta(m.stato); break;
    case "fuochi": ultimiFuochi = m.lista; luci?.imposta(m.lista); break;
    case "edifici": edificiLista = m.lista; mostraEdifici(); liberaDiscese(); luogo.edifici(m.lista); break;
    case "ponti": pontiLista = m.lista; ponti?.imposta(m.lista); luogo.ponti(m.lista); break;
    case "chiatte": chiatteMsg = m; mostraChiatte(); break;
    case "chiattaEsito": {
      if (m.prova) { if (mode === "chiatta" && rive.length === 2) pannelloPonti.chiatta(m.scheda); }
      else if (m.scheda.ok) { toast("Cantiere del traghetto aperto: 8 persone. Tocca la riva per cambiarle", 6000); barra.attivo({ mode: "guarda" }); setMode("guarda"); }
      else pannelloPonti.chiatta(m.scheda);
      break;
    }
    case "ponteEsito": {
      if (m.prova) {
        if (mode !== "ponte" || rive.length < 2) break;
        pannelloPonti.esito(m.scheda); ponti?.anteprima(m.scheda.disegno ?? null, m.scheda.ok);
      } else if (m.scheda.ok) {
        toast("Cantiere del ponte aperto: 20 persone, una campata alla volta. Tocca il ponte per cambiare le persone. Serve molta legna: apri un taglio del bosco", 8000);
        barra.attivo({ mode: "guarda" }); setMode("guarda");
      } else pannelloPonti.esito(m.scheda);
      break;
    }
    case "edificioEsito": {
      if (m.prova) {
        if (mode !== "edifici" || !posaEdificio || posaEdificio.x !== m.x || posaEdificio.y !== m.y || pannelloEdifici.scelta().tipo !== m.tipo || pannelloEdifici.scelta().rot !== m.rot) break;
        posaEdificio.ok = m.ok;
        edifici?.anteprima(m.tipo, m.qui?.x ?? m.x, m.qui?.y ?? m.y, m.qui?.rot ?? m.rot, m.ok);
        pannelloEdifici.esito(m.ok, m.motivo ?? "Si può costruire qui");
      } else {
        pannelloEdifici.esito(m.ok, m.ok ? "Cantiere aperto: le persone ci vanno al prossimo passo di lavoro (tocca il cantiere per persone e animali)" : m.motivo ?? "Non si può costruire qui");
        if (m.ok) { edifici?.anteprima(null); posaEdificio = null; }
      }
      break;
    }
    case "water": terrain?.waterPatch(m.x0, m.y0, m.w, m.h, m.water); break;
    case "status": {
      coreMem = m.memBytes;
      ultimoAnno = m.anno;
      const anno = m.anno < 0 ? `${-m.anno} a.C.` : `${m.anno} d.C.`;
      $("date").textContent = `${dataDelGiorno(m.giorno)} ${anno}${oraTesto}${m.temporale ? " · temporale" : m.pioggia > 0 ? " · piove" : ""}${m.paused ? " ⏸" : ""}`;
      alberi?.giorno(m.giorno); // stagione delle foglie
      terrain?.giorno(m.giorno); erba?.giorno(m.giorno); orizzonte?.giorno(m.giorno); // prato verde in primavera, paglia d'estate
      ultimoGiorno = m.giorno; campi?.giorno(m.giorno); // crescita delle colture
      $("core").textContent = `${mb(coreMem)} · ${m.stepMs.toFixed(2)} ms/tick`;
      $("acqua").textContent = `${m.acquaMs.toFixed(1)} ms/tick (max ${m.acquaMax.toFixed(0)}) · ${m.zone} zone · ${m.tratti} tratti`
        + (m.acquaPersaM3 > 0 ? ` · ⚠ persi ${m.acquaPersaM3} m³ (celle piene oltre 65 m)` : "");
      $("foro").textContent = `Palude del Foro: ${num(m.foro.ora)} ha allagati (all'inizio ${num(m.foro.inizio)})`;
      if (m.economia) {
        const pas = m.economia.posti.filter((p) => p.tipo === "pascolo" && p.zona && p.zona.length > 2).map((p) => ({ id: p.id, zona: p.zona! }));
        campi?.pascoli(pas); recinti?.imposta(pas);
      }
      ultimaEconomia = m.economia; persone.aggiorna(m.economia); luogo.economia(m.economia);
      if (m.economia?.fuoco && m.economia.fuoco.fuoriZonaHa > fuocoVisto) {
        fuocoVisto = m.economia.fuoco.fuoriZonaHa;
        toast(`🔥 Il fuoco del debbio è uscito dalla zona: ${fuocoVisto.toLocaleString("it-IT", { maximumFractionDigits: 2 })} ha di bosco bruciati. D'estate e col vento il debbio è rischioso`, 7000);
      }
      disegnaPosti(m.economia);
      if (tevere0 === null) tevere0 = m.tevereCm; riquadri?.livello((m.tevereCm - tevere0) / 100); chiatte?.livello((m.tevereCm - tevere0) / 100); tevereCm = m.tevereCm; // fuori dalla mappa il fiume sale e scende insieme
      scena.pioggia(m.pioggia, m.nuvole, m.temporale); terrain?.torbida(m.torbida); $("cielo").textContent = (m.pioggia ? `pioggia, ${m.pioggia} mm oggi` : "asciutto") + (m.torbida >= 0.1 ? " · fiumi torbidi" : "");
      $("tevere").textContent = `${(m.tevereCm / 100).toFixed(2).replace(".", ",")} m${m.speed > 1 ? ` · tempo ×${m.speed}` : ""}`;
      break;
    }
    case "carovana": ultimeCarovane[m.quale] = m; mostraCarovana(m); break;
    case "officine": ultimeOfficine = m.lista; officine?.imposta(m.lista); luogo.officine(m.lista); break;
    case "trasporti": officine?.viaggi(m.lista); break;
    case "zattereOpera": ponti?.opera(m.lista); break;
    case "saved": onSaved(m.json); break;
    case "hash": toast(`Impronta dello stato al tick ${m.tick}: ${m.hash}`, 5000); break;
    case "abitanti":
      idAbitanti = m.id.slice();
      abitanti.imposta(m);
      break;
    case "abitanteInfo": scheda.mostra(m.info); break;
    case "toccato": {
      if (m.celle && m.cosa) { celleZone.set(`${m.cosa.kind}:${m.cosa.id}`, { celle: m.celle, size: m.size! }); if (celleZone.size > 6) celleZone.delete(celleZone.keys().next().value!); }
      if (m.hover) { sottoMouse = m.cosa ? `${m.cosa.kind}:${m.cosa.id}` : ""; aggiornaEvidenza(); break; }
      selezionata = m.cosa ? `${m.cosa.kind}:${m.cosa.id}` : "";
      schedaCarovana.chiudi();
      if (luogo.apri(m.cosa)) scheda.chiudi(); else luogo.chiudi(); // toccare altrove spegne il giallo
      aggiornaEvidenza();
      break;
    }
    case "quartiereEsito": {
      if (lavTipo !== "case" || !lavZona) break;
      if (!m.ok) { toast(`Zona non valida: ${m.motivo ?? ""}`, 5000); clearLav(); break; }
      caseEntrano = m.entrano;
      lavN = Math.max(1, Math.min(40, m.entrano, m.servono || 1));
      $("lavinfo").textContent = m.entrano ? `Zona per abitazioni: ci stanno ${m.entrano >= 500 ? "500 e più" : m.entrano} capanne · ne servono ${m.servono} adesso` : "Zona per abitazioni: qui non ci sta nessuna capanna col suo orto (zona piccola, campi, acqua, opere o terra troppo ripida)";
      $("lavn").textContent = `${lavN} capanne`;
      $("lavok").toggleAttribute("disabled", m.entrano <= 0);
      break;
    }
    case "avviso": toast(m.testo.replace(/^barca nuova possibile: (.*)$/, "Ora $1. La ordini toccando il traghetto").replace(/^mercanti in viaggio dalla (.*)$/, "Carovana dei metalli dalla $1: arriva a Roma tra un minuto. Segui → Carovana dei metalli").replace(/^mercanti in viaggio (.*)$/, "Mercanti $1: arrivano a Roma tra poco. Segui → Mercanti di Veio").replace(/^comando lavoro rifiutato: /, "Non si può: ").replace(/^campo/, "Campo"), 5000); break;
    case "demolisciEsito":
      luogo.esitoDemolisci(m);
      toast(m.ok ? "Demolizione avviata: le persone del posto smontano dall'alto in basso" : `Demolizione rifiutata: ${m.motivo ?? ""}`);
      break;
    case "ampliaEsito":
      luogo.esitoAmplia(m);
      if (!m.prova) toast(m.ok ? "Campata in cantiere: le persone del posto la costruiscono un pezzo alla volta" : `Ampliamento rifiutato: ${m.motivo ?? ""}`);
      break;
    case "info": if (m.msg.startsWith("Abitanti: percorsi")) avvio.segna("percorsi"); if (m.msg && !avvio.attivo) toast(m.msg, 3000); break;
    case "giorno": {
      // giorno e notte (thread casa): cielo e luce seguono l'ora della giornata simbolica
      const G = ETA_REGIA.case?.giorno;
      if (G) scena.cielo(m.ora, m.giornoAnno, G, m.luna);
      if (avvio.attivo && !fermoPerAvvio) { fermoPerAvvio = true; send({ t: "pause", paused: true }); } // luce fatta: il tempo riparte quando si vede
      luci?.momento(m.momento);
      chiatte?.giornata(m.momento, tevereCm >= datiChiatte.livelloPienaCm);
      const h = Math.floor(m.ora), mi = Math.floor((m.ora - h) * 60 / 15) * 15;
      oraTesto = ` · ${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")} ${MOMENTO[m.momento] ?? ""}`;
      break;
    }
    case "fulmine": if (terrain && !carta?.piena) { const [x, z] = terrain.toScene(m.x, m.y); scena.fulmine(x, terrain.heightAt(x, z), z); } break;
    case "agents":
      if (!agents) { agents = new AgentsRenderer(500); scene.add(agents.group); }
      agents.setSnapshot(m.data, m.count, performance.now());
      break;
    case "error":
      if (m.msg.startsWith("Abitanti")) avvio.segna("percorsi"); else if (!nucleoPronto) avvio.errore(`Il motore del gioco si è fermato: ${m.msg}`);
      toast(`Errore: ${m.msg}`, 8000);
      break;
  }
};
collega(worker);

// ---------- mondo oltre la mappa del Palatino ----------
let territorio: Territorio | null = null; // quote, fiumi, boschi, strade e villaggi (src/core/territorio.ts)
let montiLontani: MontiLontani | null = null;
let massi: Massi | null = null; // pietre grigie sulle pareti (src/render/roccia.ts)
let riquadri: Riquadri | null = null;     // terreno a riquadri da 3 km che si prepara mentre ci si muove (src/render/riquadri.ts)
let vie: Vie | null = null;
let carta: Carta | null = null;           // vista lontanissima, tutto da Roma a Veio (src/render/carta.ts)
let viaggiatori: Viaggiatori | null = null;
type MsgCarovana = Extract<FromWorker, { t: "carovana" }>;
const ultimeCarovane: Partial<Record<QualeCarovana, MsgCarovana>> = {}; // possono arrivare prima del territorio
const mostraCarovana = (m: MsgCarovana) => { if (viaggiatori) (m.quale === "veio" ? viaggiatori.carovana : viaggiatori.metalli)?.imposta(m.stato, m.prossimaGiorno, m.senzaFabbro); };
let qualeMandata: QualeCarovana = "veio";
let tempoMandato: number | null = null, tCarovana = 0;
let tevere0: number | null = null;
let caseFuori: EdificioInfo[] = [];   // capanne degli altri villaggi entro VICINE m dal punto guardato
let caseTutte: { x: number; z: number; e: EdificioInfo }[] = [];
const VICINE = 9500, caseDa = { x: 1e9, z: 1e9 };
/** gli altri villaggi si danno al disegno solo quando ci si avvicina: sono centinaia di capanne */
function scegliCase() {
  if (!orbit || Math.hypot(orbit.target.x - caseDa.x, orbit.target.z - caseDa.z) < 1500) return;
  caseDa.x = orbit.target.x; caseDa.z = orbit.target.z;
  const v = caseTutte.filter((c) => Math.hypot(c.x - caseDa.x, c.z - caseDa.z) < VICINE).map((c) => c.e);
  if (v.length !== caseFuori.length || v[0] !== caseFuori[0]) { caseFuori = v; mostraEdifici(); }
}
/** discese al fiume: centro dello spiazzo e del pontile, in metri di scena; lì niente canne né alberi */
let discese: [number, number][] = [];
function liberaDiscese() {
  if (!terrain) return; const t = terrain, prima = JSON.stringify(discese);
  discese = (edificiLista ?? []).filter((e) => e.tipo === "discesa_fiume").flatMap((e) => { const [x, z] = t.toScene(e.x, e.y), a = (-(e.rot & 3) * Math.PI) / 2; return [0, 5, 9].map((k): [number, number] => [x + Math.sin(a) * k, z + Math.cos(a) * k]); });
  if (JSON.stringify(discese) !== prima) chiatte?.onRive?.();
}
function mostraEdifici() {
  if (!edificiLista) return;
  const tutti = caseFuori.length ? [...edificiLista, ...caseFuori] : edificiLista;
  edifici?.imposta(tutti); basamenti?.imposta(tutti.filter((e) => !TIPI_NUOVI.includes(e.tipo))); poderi?.imposta(tutti); mercato?.imposta(edificiLista); officine?.edifici(edificiLista); luci?.impostaCase(edificiLista);
}
async function caricaTerritorio() {
  const prendi = async <T>(f: string) => { const r = await fetch(new URL(`./territorio/${f}.json`, document.baseURI).href); if (!r.ok) throw new Error(`${f} ${r.status}`); return (await r.json()) as T; };
  const largo = prendi<PaccoLargo>("tirreno").catch((err) => { console.warn("territorio largo:", err); return null; }); // senza, resta Roma-Veio
  const T = await Territorio.leggi(await prendi<PaccoTerritorio>("roma_veio")); avvio.segna("territorio", 0.5);
  const L = await largo; if (L) await T.allarga(L);
  territorio = T; avvio.segna("territorio");
  apriTerritorio();
}
/** collega il territorio alla scena: serve sia il terreno di gioco sia il pacchetto, in qualunque ordine arrivino */
function apriTerritorio() {
  if (!territorio || !terrain || !orbit || riquadri) return;
  const T = territorio, t = terrain;
  T.bordo = (x, z) => t.heightAt(x, z);
  t.oltre = T;
  vie = new Vie(T.strade); t.usaVie(vie);
  riquadri = new Riquadri(t, T); scene.add(riquadri.group);
  montiLontani = new MontiLontani(); scene.add(montiLontani.mesh);
  massi = new Massi((x, z) => t.heightAt(x, z), (x, z) => {
    if (x > 582 && x < 650 && z > -42 && z < 80) return false; // prova del pendio: niente massi sopra le case
    if (Territorio.dentro(x, z)) { const [gx, gy] = t.toGrid(x, z), i = Math.floor(gy) * t.state.size + Math.floor(gx); return t.state.water[i] < 50 && !t.state.opera[i]; }
    const a = T.acqua(x, z), s = T.riva(x, z); return T.strada(x, z) > 7 && !(a && a.d < 2) && !(s && s.d < 5);
  }); scene.add(massi.group);
  if (orizzonte) { scene.remove(orizzonte.mesh); orizzonte.mesh.geometry.dispose(); orizzonte = null; }
  orbit.limiti = T.limiti;
  const modelli = ["capanna_ovale", "capanna_rettangolare", "capanna_grande"];
  caseTutte = T.dati.case.map(([x, z, m, rot], i) => { const [gx, gy] = t.toGrid(x, z); return { x, z, e: { id: ID_FUORI + i, tipo: modelli[m], x: gx, y: gy, rot: rot as EdificioInfo["rot"], cant: null } }; });
  scegliCase();
  chiatte!.strade(T, datiChiatte.larghezzaFiumeM, datiChiatte.vicinoM);
  viaggiatori = new Viaggiatori(scene, t, T, new URL("./", document.baseURI).href, chiatte!, datiChiatte.larghezzaFiumeM, pianoDi, ([x, y]) => t.toScene(x, y), (p) => { vie?.aggiungi(p); chiatte?.strada(p); });
  if (boscoStato) alberi?.imposta(boscoStato); // il bosco si ridisegna anche oltre il bordo
  for (const m of Object.values(ultimeCarovane)) mostraCarovana(m);
  segui.apri(T, viaggiatori); segui.onCarovana = apriCarovana;
  carta = new Carta(T); segui.onCitta = (x, z) => orbit?.vai("lontano", { x, z, yaw: orbit.yaw });
  lavoriCarta = carta.lavori(); // la prepara il caricamento iniziale, un pezzo alla volta
  arredaCarta();
}
/** alberi e capanne della vista lontanissima: servono la carta e i modelli, in qualunque ordine arrivino */
let alberiPronti = false, edificiPronti = false, cartaAlberi = false, cartaCitta = false;
function arredaCarta() {
  if (!carta) return;
  if (alberiPronti && alberi && !cartaAlberi) { cartaAlberi = true; carta.alberi(alberi.impostori); }
  if (edificiPronti && edifici && !cartaCitta) { cartaCitta = true; carta.citta(edifici).catch((err) => console.warn("carta:", err)); }
}
caricaTerritorio().catch((err) => { avvio.segna("territorio"); avvio.segna("mappa"); toast(`Territorio intorno a Roma non caricato: ${err.message}`, 6000); });

async function scaricaBase(nome: string): Promise<ArrayBuffer> {
  const url = new URL(`./terrain/${nome}.b64.txt`, document.baseURI).href;
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`terreno non trovato (${res.status})`);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    avvio.segna("terreno", Math.min(0.8, got / 900000));
  }
  const txt = new Uint8Array(got); let o = 0;
  for (const p of parts) { txt.set(p, o); o += p.length; }
  const bin = atob(new TextDecoder().decode(txt).trim());
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
async function loadBase() { inizioNucleo = { base: await scaricaBase("palatino_base"), seed: 753 }; if (!ripresa) send({ t: "init", ...inizioNucleo }); }
/** Un salvataggio porta con sé il nome del suo terreno: quelli fino alla versione 82 continuano sul vecchio, più dolce. */
let conVecchio = false, inArrivo = false;
async function caricaPartita(json: string) {
  const vecchio = /"id":"palatino_base_v2"/.test(json.slice(0, 400));
  try {
    send({ t: "load", json, vecchio, ...(vecchio !== conVecchio ? { base: await scaricaBase(vecchio ? "palatino_base_v2" : "palatino_base") } : {}) });
    inArrivo = vecchio; // vale quando il nucleo conferma
    if (vecchio) toast("Partita iniziata prima dei nuovi colli: il terreno resta quello di allora", 6000);
  } catch (err) { toast(`Partita non caricata: ${(err as Error).message}`, 6000); }
}
loadBase().catch((err) => { avvio.errore(`Impossibile caricare il terreno: ${err.message}`); });

/** il villaggio sul Palatino: circa 370 m a est del centro dell'area (metri di scena) */
const VILLAGGIO = { x: 370, z: 0 };
const segui = creaSegui((t) => toast(t, 5000)); // seguire carovana, schiera, fiume o strada (src/ui/segui.ts)
const schedaCarovana = creaSchedaCarovana((c) => segui.seguiCarovana(c));
function apriCarovana(c: CarovanaVista) { if (c.attiva) { scheda.chiudi(); luogo.chiudi(); schedaCarovana.apri(c); } }
let boscoStato: StatoBosco | null = null; // ultimo stato del bosco mandato dal nucleo (può arrivare prima della scena)

function start(s: FullState) {
  gridSize = s.size;
  terrain = new TerrainRenderer(s, scena.ambiente);
  scene.add(terrain.group);
  erba = new Erba(terrain);
  scene.add(erba.mesh);
  luci = new LuciRenderer(terrain);
  scene.add(luci.mesh);
  if (ultimiFuochi.length) luci.imposta(ultimiFuochi);
  if (edificiLista) luci.impostaCase(edificiLista);
  campi = new CampiRenderer(terrain);
  scene.add(campi.group);
  recinti = new RecintiRenderer(terrain, terrain.toGrid(VILLAGGIO.x, VILLAGGIO.z));
  scene.add(recinti.mesh);
  { const c = campi, e = erba; e.altezza = (ix, iy) => (c.pascolo(ix, iy) ? 0.5 : 1); e.escludi = (ix, iy) => c.stato(ix, iy) >= 2; c.onCambio = () => e.rifai(); }
  if (ultimiCampi) campi.imposta(ultimiCampi);
  if (ultimoGiorno >= 0) campi.giorno(ultimoGiorno);
  cuociRilievo(terrain);
  alberi = new AlberiRenderer(terrain);
  scene.add(alberi.group);
  if (boscoStato) alberi.imposta(boscoStato);
  alberi.carica(new URL("./alberi/alberi.json", document.baseURI).href)
    // i programmi della scheda grafica si preparano tutti ora: compilarli quando un albero appare per la prima volta fa scattare il gioco
    .then(() => { avvio.segna("alberi", 0.5); alberi!.cuoci(renderer, scene.environment); alberi!.preparaTutte(); alberiPronti = true; arredaCarta(); })
    .catch((err) => toast(`Alberi non caricati: ${err.message}`, 6000)).finally(() => avvio.segna("alberi"));
  animali = new AnimaliRenderer(terrain); animali.suolo = pianoDi;
  animali.aBordo = (k, av, l) => { const q = chiatte?.aBordo(k, av, l); return q ? [(q.x + 1500) / 2, (1500 - q.z) / 2] : null; };
  scene.add(animali.group);
  if (ultimiAlLavoro.length) animali.impostaLavoroLista(ultimiAlLavoro);
  const greggi = animali.carica(new URL("./animali/animali.json", document.baseURI).href)
    .catch((err) => toast(`Animali non caricati: ${err.message}`, 6000)).finally(() => avvio.segna("animali", 0.5));
  fauna = new AnimaliRenderer(terrain, FAUNA_DISEGNO);
  scene.add(fauna.group);
  if (ultimaFauna) fauna.imposta(ultimaFauna);
  const selvaggina = fauna.carica(new URL("./animali/fauna.json", document.baseURI).href)
    .catch((err) => toast(`Selvaggina non caricata: ${err.message}`, 6000));
  void Promise.all([greggi, selvaggina]).finally(() => avvio.segna("animali")); if (leggera) avvio.segna("animali");
  edifici = new EdificiRenderer(terrain);
  edifici.prepara(renderer);
  scene.add(edifici.group);
  if (edificiLista) edifici.imposta(edificiLista);
  basamenti = new BasamentiRenderer(terrain, new URL("./", document.baseURI).href);
  scene.add(basamenti.group);
  if (edificiLista) basamenti.imposta(edificiLista.filter((e) => !TIPI_NUOVI.includes(e.tipo)));
  { const ed = edifici, p = poderi = new PoderiRenderer(terrain, new URL("./", document.baseURI).href, (o, e) => ed.posa(o, e.tipo, e.x, e.y, e.rot));
    ed.rifatti = (t) => p.edificio(t); const m = mercato = new MercatoRenderer(terrain, p); ed.altrove = (e) => p.prende(e) || m.prende(e); scene.add(p.group, m.group); m.registra(ed); if (erba) { const e = erba, prima = e.escludi; e.escludi = (ix, iy) => p.coltivata(ix, iy) || !!prima?.(ix, iy); p.onCambio = () => e.rifai(); } }
  if (edificiLista) { poderi.imposta(edificiLista); mercato!.imposta(edificiLista); }
  { const p = poderi, ed = edifici; officine = new OfficineRenderer(terrain, p, abitanti, new URL("./", document.baseURI).href); scene.add(officine.group);
    const o = officine, prima = ed.altrove; ed.altrove = (e) => o.prende(e) || !!prima?.(e); ed.fattiDaCodice = (t) => o.modelloFinito(t) ?? (t === "discesa_fiume" ? p.edificio(t)![0] : null);
    if (edificiLista) o.edifici(edificiLista); o.imposta(ultimeOfficine);
    if (erba) { const e = erba, prima2 = e.escludi; e.escludi = (ix, iy) => o.occupata(ix, iy) || !!prima2?.(ix, iy); o.onCambio = () => e.rifai(); } }
  if (erba) { const e = erba, b = basamenti, prima3 = e.escludi; e.escludi = (ix, iy) => b.coperta(ix, iy) || !!prima3?.(ix, iy); b.onCambio = () => e.rifai(); }
  { const pp = provaPendio = new ProvaPendio(terrain, poderi, new URL("./", document.baseURI).href); scene.add(pp.group); if (erba) { const e = erba, prima4 = e.escludi; e.escludi = (ix, iy) => pp.coperta(ix, iy) || !!prima4?.(ix, iy); } }
  edifici.carica(new URL("./edifici/edifici.json", document.baseURI).href).then(() => { pannelloEdifici.impostaIcone(edifici!.icone()); edifici!.raccolto(ultimiCampi); edificiPronti = true; arredaCarta(); }).catch((err) => toast(`Edifici non caricati: ${err.message}`, 6000)).finally(() => avvio.segna("edifici"));
  works = new WorksRenderer(s, (x, y) => terrain!.toScene(x, y), terrain.cellMeters);
  scene.add(works.group);
  ponti = new PontiRenderer((x, y) => terrain!.toScene(x, y), (x, z) => terrain!.heightAt(x, z), quotaAcqua);
  scene.add(ponti.group); ponti.imposta(pontiLista);
  chiatte = new Chiatte((x, z) => (Territorio.dentro(x, z) || !territorio ? terrain!.heightAt(x, z) : territorio.quota(x, z)), new URL("./", document.baseURI).href); scene.add(chiatte.group); mostraChiatte();
  chiatte.onFuochi = (f) => luci?.impostaLiberi([...f, ...(provaPendio?.fuochi ?? [])]);
  if (provaPendio) luci?.impostaLiberi(provaPendio.fuochi);
  ponti.onSgombro = () => chiatte?.onRive?.();
  chiatte.onRive = () => { if (alberi) alberi.sgombro = (x, z) => !!chiatte?.sgombro(x, z) || !!ponti?.sgombro(x, z) || discese.some((d) => Math.hypot(d[0] - x, d[1] - z) < 6) || (x > 584 && x < 720 && z > -80 && z < 100); if (alberi && boscoStato) alberi.imposta(boscoStato); };
  const half = (s.size * s.cellCm) / 200;
  orizzonte = new Orizzonte(terrain, half); scene.add(orizzonte.mesh);
  orbit = new OrbitCam(camera, (x, z) => terrain!.heightAt(x, z), half);
  orbit.target.set(VILLAGGIO.x, 0, VILLAGGIO.z);
  orbit.dist = ALTEZZE.medio.dist; orbit.pitch = ALTEZZE.medio.pitch;
  pannelloProva((v) => { orbit!.vai("vicino", v); orbit!.mira(v.pitch); }, leggera ? {
    apri: () => {
      aggiungiGente(); toast("Carico la gente, poi ti ci porto", 6000);
      const t = window.setInterval(() => { if (abitanti.posti()?.length) { clearInterval(t); vaiDa("Gente"); } }, 500);
      const u = window.setInterval(() => { if (animali?.posti()) { clearInterval(u); toast("Animali pronti: tocca «Animali» per vederli", 5000); } }, 500);
    }, vaiA: (chi) => vaiDa(chi) } : null);
  const vaiDa = (chi: "Gente" | "Animali") => {
    const p = chi === "Gente" ? abitanti.posti() : animali?.posti(), c = p && folla(p, (x, z) => {
      const b = boscoStato; if (!b) return 0;
      const i0 = Math.floor((x + half) / b.cellaM), j0 = Math.floor((half - z) / b.cellaM); let n = 0; // alberi cresciuti entro 25 m
      for (let j = Math.max(0, j0 - 2); j <= Math.min(b.ny - 1, j0 + 2); j++) for (let i = Math.max(0, i0 - 2); i <= Math.min(b.nx - 1, i0 + 2); i++) n += b.conta[1][j * b.nx + i] + b.conta[2][j * b.nx + i] + b.conta[3][j * b.nx + i];
      return n;
    });
    if (!c) { toast(p ? "In questo momento non c'è nessuno in giro" : `${chi}: sto ancora caricando`); return; }
    orbit!.vai("vicino", { x: c.x, z: c.z, yaw: orbit!.yaw, dist: 24 }); orbit!.mira(0.5);
  };
  { const t = window.setInterval(() => { if ($("loading").classList.contains("via")) { clearInterval(t); window.setTimeout(() => [...document.querySelectorAll<HTMLButtonElement>("#prova button")].find((b) => b.textContent === "Tutto")?.click(), 1200); } }, 300); }
  apriTerritorio();
  // solo per i controlli automatici: pagina aperta con #debug
  if (location.hash.includes("debug")) (window as unknown as { __roma: unknown }).__roma = { send, orbit, terrain, scena, renderer, scene, parti: frameParts, get works() { return works; }, get trasporti() { return officine?.dove() ?? []; }, get ponti() { return pontiLista; }, get chiatte() { return chiatte; }, get pontiR() { return ponti; }, alberi, get abitanti() { return abitanti; }, camera, get animali() { return animali; }, get fauna() { return fauna; }, get edifici() { return edifici; }, get officine() { return officine; }, get basamenti() { return basamenti; }, get erba() { return erba; }, get edificiLista() { return edificiLista; }, get campi() { return ultimiCampi; }, get campiR() { return campi; }, get recinti() { return recinti; }, get riquadri() { return riquadri; }, get carta() { return carta; }, apriCarovana, get territorio() { return territorio; }, get viaggiatori() { return viaggiatori; }, segui, get luci() { return luci; }, get evidenza() { return evidenza; }, get economia() { return ultimaEconomia; } };
  requestAnimationFrame(frame);
}

// ---------- 120 figure di prova (7.000 triangoli ciascuna, come la misura del proprietario) ----------
let figures: THREE.Group | null = null;
function toggleFigures(on: boolean) {
  if (on && !figures && orbit && terrain) {
    figures = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.5, 60, 60); // 60×58×2 + 120 ≈ 7.080 triangoli
    geo.scale(0.6, 1.8, 0.45);
    const mat = new THREE.MeshLambertMaterial({ color: 0xb07a4a });
    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(geo, mat);
      const x = orbit.target.x + ((i % 12) - 6) * 2.5, z = orbit.target.z + (Math.floor(i / 12) - 5) * 2.5;
      m.position.set(x, terrain.heightAt(x, z) + 0.9, z);
      figures.add(m);
    }
    scene.add(figures);
    toast("Prova di peso: 120 sagome da 7.000 triangoli, non sono soldati", 4000);
  } else if (!on && figures) {
    scene.remove(figures);
    (figures.children[0] as THREE.Mesh).geometry.dispose();
    figures = null;
  }
}

// se il telefono toglie la scheda grafica alla pagina (memoria), lo diciamo invece di lasciare uno schermo vuoto
canvas.addEventListener("webglcontextlost", () => toast("La scheda grafica si è fermata (memoria del telefono): ricarica la pagina se non riparte", 8000));

// ---------- misure ----------
const frameTimes: number[] = [];
/** per ogni fotogramma: quanto ha impiegato ogni parte (ms), per sapere chi causa il fotogramma peggiore */
const frameParts: Record<string, number>[] = [];
let lastFrame = performance.now(), lastStats = 0;
function mb(b: number) { return `${(b / 1048576).toFixed(1)} MB`; }
function updateStats(now: number) {
  while (frameTimes.length && frameTimes[0] < now - 5000) { frameTimes.shift(); frameParts.shift(); }
  if (now - lastStats < 500) return;
  lastStats = now;
  const recent = frameTimes.filter((t) => t > now - 1000).length;
  $("fps").textContent = String(recent);
  if (telefono && now - dinUltimo > 2000 && frameTimes.length > 30) {
    const prima = dinScala;
    if (recent < 27 && dinScala > 0.6) dinScala = Math.max(0.6, dinScala - 0.1);
    else if (recent > 40 && dinScala < 1) dinScala = Math.min(1, dinScala + 0.1);
    if (dinScala !== prima) { dinUltimo = now; dinCambia = true; }
  }
  let worst = 0;
  let wi = -1;
  for (let i = 1; i < frameTimes.length; i++) if (frameTimes[i] - frameTimes[i - 1] > worst) { worst = frameTimes[i] - frameTimes[i - 1]; wi = i - 1; }
  // la parte più lenta del fotogramma peggiore; se il codice è stato veloce il tempo è andato alla scheda grafica o al sistema
  let causa = "";
  if (wi >= 0 && frameParts[wi]) {
    const [k, v] = Object.entries(frameParts[wi]).sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    causa = v >= 8 ? ` · ${k} ${Math.round(v)} ms` : " · grafica/sistema";
  }
  $("fpsmin").textContent = worst ? `${Math.round(1000 / worst)} fps${causa}` : "–";
  $("ms").textContent = `${(1000 / Math.max(1, recent)).toFixed(1)} ms · ${+(RES[resIdx] * dinScala).toFixed(2)}×`;
  $("tris").textContent = renderer.info.render.triangles.toLocaleString("it-IT");
  $("calls").textContent = String(renderer.info.render.calls);
  const pm = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  $("heap").textContent = pm ? mb(pm.usedJSHeapSize) : "non disponibile";
  $("geo").textContent = terrain ? mb(terrain.geometryBytes) : "–";
}

// ---------- caricamento iniziale ----------
let lavoriCarta: Generator<void> | null = null, fermoPerAvvio = false, programmi: "no" | "in corso" | "pronti" = "no";
let provati = 0, buoni = 0, primaProva = 0, primoGiro = 0;
/** finché la tela è coperta non si disegna: tutto il tempo va ai lavori. Poi si prova a vuoto finché i fotogrammi sono regolari */
function carica(now: number): boolean {
  primoGiro ||= now;
  const fine = performance.now() + 24;
  if (lavoriCarta) {
    let g = 0; while (performance.now() < fine) { g++; if (lavoriCarta.next().done) { lavoriCarta = null; avvio.segna("mappa"); break; } }
    if (g) avanzCarta += g; avvio.segna("mappa", Math.min(0.95, avanzCarta / 190));
  }
  if (now - primoGiro > 25000) avvio.segna("percorsi"); // la gente può cominciare a muoversi dopo
  if (riquadri && orbit) { orbit.apply(); do riquadri.update(camera.position); while (riquadri.inAttesa && performance.now() < fine + 10); }
  if (!avvio.pronto && !avvio.scaduto) return true;
  if (programmi === "no") {
    programmi = "in corso"; avvio.segna("scena", 0.1);
    // un disegno a vuoto della mappa lontana: tessiture e programmi arrivano alla scheda grafica adesso, non al primo volo
    if (carta) { carta.update(60000, camera.fov, 1, window.innerHeight); carta.disegna(renderer, camera); }
    Promise.race([renderer.compileAsync(scene, camera), new Promise((ok) => window.setTimeout(ok, 12000))]).catch(() => {}).then(() => { programmi = "pronti"; avvio.segna("scena", 0.4); });
  }
  if (programmi !== "pronti") return true;
  // prova generale, ancora coperta: si apre dopo 15 fotogrammi di fila sotto i 45 ms, o comunque dopo 6 secondi
  if (!provati++) primaProva = now;
  buoni = provati > 3 && now - lastFrame < 45 && !riquadri?.inAttesa ? buoni + 1 : 0;
  avvio.segna("scena", 0.4 + 0.55 * Math.max(buoni / 15, (now - primaProva) / 6000));
  if (buoni >= 15 || now - primaProva > 6000 || avvio.scaduto) {
    avvio.segna("scena"); avvio.apri(); frameTimes.length = frameParts.length = 0; dinUltimo = now; if (dinScala !== 1) { dinScala = 1; dinCambia = true; }
    if (fermoPerAvvio && !paused) send({ t: "pause", paused: false });
    iniziaDallAlto();
  }
  return false;
}
let avanzCarta = 0;

function frame(now: number) {
  requestAnimationFrame(frame);
  if (avvio.attivo) { if (!orbit || !terrain) return; if (carica(now)) { lastFrame = now; return; } }
  frameTimes.push(now);
  const parts: Record<string, number> = {}; frameParts.push(parts);
  const prevFrame = lastFrame; lastFrame = now;
  if (!orbit || !terrain) return;
  if (dinCambia) { dinCambia = false; applicaRes(); resize(); }
  if (heldRot) { if (heldRot[0]) segui.giraAMano(); orbit.rotate(heldRot[0], heldRot[1]); }
  const dtV = Math.min(0.1, (now - prevFrame) / 1000);
  if (chiatte && animali) chiatte.greggi = animali.traghetti();
  viaggiatori?.aggiorna(dtV, camera, paused ? 0 : segui.ritmo, (officine?.dove() ?? []).map(([, x, z]) => ({ x, z })));
  if (carta) segui.rilievo = carta.rilievo;
  segui.passo(dtV, orbit);
  // accompagnando la carovana il tempo rallenta; quando la si lascia (in qualunque modo) torna normale
  const quale = segui.conCarovana?.quale ?? qualeMandata;
  if (segui.tempo !== tempoMandato || quale !== qualeMandata) { tempoMandato = segui.tempo; qualeMandata = quale; send({ t: "segui", ritmo: tempoMandato, quale }); }
  if (now - tCarovana > 400) { tCarovana = now; schedaCarovana.aggiorna(segui.conCarovana); }
  orbit.passo(dtV);
  orbit.apply();
  segnaAltezza();
  let t0 = performance.now();
  const passo = (nome: string) => { const t = performance.now(); parts[nome] = (parts[nome] ?? 0) + t - t0; t0 = t; };
  scegliCase();
  soleATerra(scena.versoLuce, scena.luceGiorno); soleRilievo(scena.versoLuce);
  carta?.update(orbit.dist, camera.fov, scena.luceGiorno, window.innerHeight);
  if (carta?.piena) { // da lontanissimo si disegna solo la carta: il mondo vicino resta fermo dov'era, la partita va avanti
    { const a = orbit.arrivo, d = a?.dist ?? orbit.dist; if (d < 12000) alberi?.anticipa(a ?? orbit.target, now / 1000); } passo("alberi"); // non mentre si sale: lassù il bosco non serve
    carta.disegna(renderer, camera); passo("disegno"); updateStats(now); return;
  }
  terrain.update(camera.position); passo("terreno");
  riquadri?.update(camera.position); massi?.update(camera.position); if (montiLontani && scene.fog) { montiLontani.mesh.visible = camera.position.y < 2500; montiLontani.update(camera.position, (scene.fog as THREE.Fog).color); } vie?.update(orbit.target.x, orbit.target.z); passo("riquadri");
  terrain.animate(now / 1000); passo("acqua");
  scena.update(orbit.target, orbit.dist, now / 1000, dtV); passo("luce");
  erba?.update(orbit.target, orbit.dist, now / 1000); passo("erba");
  campi?.update(orbit.target, orbit.dist); passo("campi");
  recinti?.update(camera.position); alberi?.impostori.luce(scena.luceGiorno); alberi?.anello(terrain.chiome.value);
  luci?.update(orbit.target, now / 1000, scena.luceGiorno, canvas.height); passo("luci");
  alberi?.update(camera, orbit.target, now / 1000); passo("alberi");
  const dtA = Math.min(0.1, (now - prevFrame) / 1000);
  const svelto = (segui.conCarovana?.info?.fase ?? "sosta") !== "sosta" ? 1 : speed; // a tempo rallentato la gente va al suo passo
  if (animali) animali.ritmo = svelto;
  animali?.aggiorna(camera, dtA);
  if (fauna) { fauna.ritmo = svelto; fauna.aggiorna(camera, dtA); }
  // la selvaggina si muove intorno al punto guardato: si dice al worker quando ci si sposta di più di 100 m
  if (terrain && Territorio.dentro(orbit.target.x, orbit.target.z) && Math.hypot(orbit.target.x - vistaMandata.x, orbit.target.z - vistaMandata.y) > 100) {
    vistaMandata = { x: orbit.target.x, y: orbit.target.z };
    const [gx, gy] = terrain.toGrid(orbit.target.x, orbit.target.z); send({ t: "vista", x: gx, y: gy });
  }
  passo("animali");
  edifici?.update(camera); poderi?.update(camera); mercato?.update(camera); basamenti?.update(camera.position); provaPendio?.update(camera.position); passo("edifici");
  works?.update(); passo("opere");
  agents?.update(now); passo("soldati");
  abitanti.aggiorna(Math.min(0.1, (now - tAbitanti) / 1000), camera); tAbitanti = now; passo("abitanti");
  officine?.update(camera, paused ? 0 : dtV, now / 1000, scena.luceGiorno, canvas.height); passo("botteghe");
  ponti?.aggiorna(paused ? 0 : dtV, now / 1000);
  renderer.render(scene, camera); if (carta && carta.alfa > 0) carta.disegna(renderer, camera); passo("disegno");
  updateStats(now);
}
void lastFrame;

// ---------- input: mouse e dita ----------
type Mode = "guarda" | "scava" | "alza" | "fossato" | "opere" | "botola" | "rivesti" | "lavoro" | "edifici" | "ponte" | "chiatta";
let mode: Mode = "guarda";
const pts = new Map<number, { x: number; y: number }>();
let gesture: { kind: "none" | "pan" | "tool" | "pinch" | "rotate" | "mouserot"; cx: number; cy: number; d: number; lastTool: number } =
  { kind: "none", cx: 0, cy: 0, d: 0, lastTool: 0 };
const raycaster = new THREE.Raycaster();

function centroid() {
  let x = 0, y = 0; for (const p of pts.values()) { x += p.x; y += p.y; }
  return { x: x / pts.size, y: y / pts.size };
}
function spread() {
  const a = [...pts.values()]; return a.length < 2 ? 0 : Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
}
function regroup(mouseButton = 0) {
  const c = centroid();
  const kind = pts.size === 0 ? "none" : pts.size === 1 ? (mouseButton === 2 ? "mouserot" : mode === "guarda" ? "pan" : "tool") : pts.size === 2 ? "pinch" : "rotate";
  gesture = { kind, cx: c.x, cy: c.y, d: spread(), lastTool: gesture.lastTool };
}

// ---------- fossato: si disegna col dito, poi si conferma ----------
let ditch: [number, number][] = [];
let ditchLine: THREE.Line | null = null;
const DITCH_W = [200, 400, 600], DITCH_D = [100, 150, 200];
let ditchW = 1, ditchD = 1;
/** quote del fondo scelte con le maniglie del profilo (cm); null = automatico dalla profondità */
let bedA: number | null = null, bedB: number | null = null;
/** il prossimo trascinamento allunga il tracciato invece di ricominciare */
let appendNext = false;
/** fine dell'ultimo fossato scavato, per proseguirlo */
let lastDug: { end: [number, number]; bedCm: number } | null = null;
const MAX_SCAVO_CM = 1500;
const clampBed = (b: number, h: number) => Math.max(h - MAX_SCAVO_CM, Math.min(h - 20, Math.round(b)));
const metri = (cm: number) => `${(cm / 100).toLocaleString("it-IT")} m`;
function groundAt(px: number, py: number): [number, number] | null {
  if (!terrain) return null;
  const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(terrain.meshes().filter((m) => m.visible), false)[0];
  if (!hit) return null;
  const [gx, gy] = terrain.toGrid(hit.point.x, hit.point.z);
  return gx < 0 || gy < 0 || gx >= gridSize || gy >= gridSize ? null : [gx, gy];
}
function ditchLength() { let l = 0; for (let k = 1; k < ditch.length; k++) l += Math.hypot(ditch[k][0] - ditch[k - 1][0], ditch[k][1] - ditch[k - 1][1]); return l * 2; }
function drawDitch() {
  if (!terrain) return;
  if (ditchLine) { scene.remove(ditchLine); ditchLine.geometry.dispose(); ditchLine = null; }
  if (ditch.length < 2) return;
  // un vertice ogni 2 m lungo il tracciato, appoggiato sul terreno
  const v: number[] = [];
  for (let k = 1; k < ditch.length; k++) {
    const [ax, ay] = ditch[k - 1], [bx, by] = ditch[k];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay)));
    for (let j = k === 1 ? 0 : 1; j <= n; j++) {
      const [x, z] = terrain.toScene(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n);
      v.push(x, terrain.heightAt(x, z) + 0.8, z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  ditchLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffd23a, depthTest: false }));
  ditchLine.renderOrder = 3;
  scene.add(ditchLine);
}
/** Quote lungo il tracciato e fondo previsto, con la stessa regola del nucleo (world.applyDitch). */
function ditchProfile() {
  const depth = DITCH_D[ditchD];
  const acc = [0];
  for (let k = 1; k < ditch.length; k++) acc.push(acc[k - 1] + Math.round(Math.hypot(ditch[k][0] - ditch[k - 1][0], ditch[k][1] - ditch[k - 1][1])));
  const len = Math.max(1, acc[acc.length - 1]);
  const c0 = terrain!.cell(ditch[0][0], ditch[0][1]), last = ditch[ditch.length - 1], c1 = terrain!.cell(last[0], last[1]);
  const chosen = bedA !== null;
  const bedStart = chosen ? clampBed(bedA!, c0.h) : c0.h - depth;
  const bedEnd = bedB !== null ? clampBed(bedB, c1.h) : clampBed(Math.min(c1.h - depth, bedStart - Math.ceil(len / 5)), c1.h);
  const pts: { d: number; h: number; s: number | null; bed: number }[] = [];
  for (let k = 1; k < ditch.length; k++) {
    const [ax, ay] = ditch[k - 1], [bx, by] = ditch[k];
    const seg = acc[k] - acc[k - 1], n = Math.max(1, seg);
    for (let j = k === 1 ? 0 : 1; j <= n; j++) {
      const c = terrain!.cell(Math.round(ax + ((bx - ax) * j) / n), Math.round(ay + ((by - ay) * j) / n));
      const along = acc[k - 1] + (seg * j) / n;
      pts.push({ d: along * 2, h: c.h / 100, s: c.w >= 50 ? c.h / 100 + c.w / 1000 : null, bed: Math.min(c.h, bedStart + ((bedEnd - bedStart) * along) / len) / 100 });
    }
  }
  return { pts, bedStart: bedStart / 100, bedEnd: bedEnd / 100, bedStartCm: bedStart, bedEndCm: bedEnd, c0, c1, lenM: len * 2, chosen };
}
const num = (m: number) => m.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
function drawProfile() {
  if (!terrain || ditch.length < 2) return;
  const p = ditchProfile();
  const Wd = 520, Hd = 120, pad = 4;
  let lo = Infinity, hi = -Infinity;
  for (const q of p.pts) { lo = Math.min(lo, q.bed, q.h); hi = Math.max(hi, q.h, q.s ?? -Infinity); }
  lo -= 2; hi += 0.5;
  if (dragRange) { lo = Math.min(lo, dragRange.lo); hi = Math.max(hi, dragRange.hi); }
  profRange = { lo, hi, Hd, pad };
  const X = (d: number) => pad + ((Wd - 2 * pad) * d) / Math.max(1, p.lenM);
  const Y = (z: number) => pad + ((Hd - 2 * pad) * (hi - z)) / (hi - lo);
  const line = (f: (q: (typeof p.pts)[number]) => number) => p.pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(f(q)).toFixed(1)}`).join("");
  let water = "";
  let open = false;
  for (const q of p.pts) {
    if (q.s !== null) { water += `${open ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.s).toFixed(1)}`; open = true; } else open = false;
  }
  // linee orizzontali ogni metro (ogni 5 m se il dislivello è grande)
  const step = hi - lo > 25 ? 5 : 1;
  let grid = "";
  for (let z = Math.ceil(lo / step) * step; z <= hi; z += step) grid += `<line x1="0" x2="${Wd}" y1="${Y(z).toFixed(1)}" y2="${Y(z).toFixed(1)}"/>${z % (step * 5) === 0 || step === 5 ? `<text x="2" y="${(Y(z) - 2).toFixed(1)}">${z} m</text>` : ""}`;
  const ground = `${line((q) => q.h)}L${X(p.lenM)},${Hd}L${X(0)},${Hd}Z`;
  const yA = Y(p.bedStart), yB = Y(p.bedEnd), xA = X(0), xB = X(p.lenM);
  const handles = `<g class="h"><circle cx="${xA}" cy="${yA}" r="9"/><circle cx="${xB}" cy="${yB}" r="9"/>`
    + `<text x="${xA + 12}" y="${yA + 4}">${num(p.bedStart)} m</text><text x="${xB - 12}" y="${yB + 4}" text-anchor="end">${num(p.bedEnd)} m</text></g>`;
  $("ditchsvg").innerHTML = `<g class="g">${grid}</g><path class="t" d="${ground}"/><path class="w" d="${water}"/><path class="b" d="${line((q) => q.bed)}"/>${handles}`;
  // spiegazione in parole
  const s0 = p.c0.w >= 50 ? p.c0.h / 100 + p.c0.w / 1000 : null, s1 = p.c1.w >= 50 ? p.c1.h / 100 + p.c1.w / 1000 : null;
  let cut = 0; for (const q of p.pts) cut = Math.max(cut, q.h - q.bed);
  const msgs: string[] = [];
  const slope = Math.round(((p.bedStart - p.bedEnd) * 1000) / p.lenM);
  msgs.push(`Fondo da ${num(p.bedStart)} m a ${num(p.bedEnd)} m (${slope > 0 ? `scende di ${slope}` : slope < 0 ? `sale di ${-slope}` : "piano, 0"} cm ogni 10 m). Scavo più profondo: ${num(cut)} m.`);
  if (slope <= 0) msgs.push("⚠ Il fondo non scende verso l'arrivo: l'acqua andrà verso l'inizio o resterà ferma.");
  if (s0 === null) msgs.push("Inizio su terreno asciutto: il fossato raccoglie solo l'acqua che gli arriva.");
  else if (s0 <= p.bedStart) msgs.push(`⚠ L'acqua all'inizio è a ${num(s0)} m, sotto il fondo: non entrerà. Scegli un fondo più profondo.`);
  else msgs.push(`Prende l'acqua all'inizio (pelo a ${num(s0)} m, ${num(s0 - p.bedStart)} m sopra il fondo).`);
  if (s1 === null) msgs.push("⚠ Finisce su terreno asciutto: l'acqua si fermerà in fondo al fossato.");
  else if (s1 >= (s0 ?? Infinity)) msgs.push(`⚠ All'arrivo l'acqua è a ${num(s1)} m, non più bassa dell'inizio: non scorrerà.`);
  else msgs.push(`Scarica nell'acqua all'arrivo (pelo a ${num(s1)} m).`);
  $("ditchinfo").textContent = msgs.join(" ");
  $("ditchd").textContent = bedA !== null ? "Fondo: a mano" : `Fondo ${metri(DITCH_D[ditchD])}`;
}

// maniglie: si trascina in verticale il fondo all'inizio (metà sinistra del grafico) o alla fine (metà destra)
let profRange: { lo: number; hi: number; Hd: number; pad: number } | null = null;
let dragRange: { lo: number; hi: number } | null = null;
let dragEnd: "a" | "b" | null = null;
function profDrag(e: PointerEvent) {
  if (!dragEnd || !profRange || !terrain || ditch.length < 2) return;
  const svg = $("ditchsvg").getBoundingClientRect();
  const r = profRange;
  const yv = ((e.clientY - svg.top) / svg.height) * r.Hd;
  const z = r.hi - ((yv - r.pad) * (r.hi - r.lo)) / (r.Hd - 2 * r.pad); // metri
  const cm = Math.round(z * 10) * 10; // passi di 10 cm
  if (mode === "opere") { damTop = cm; drawDam(); return; }
  const p = ditchProfile();
  if (bedA === null || bedB === null) { bedA = p.bedStartCm; bedB = p.bedEndCm; }
  const last = ditch[ditch.length - 1];
  if (dragEnd === "a") bedA = clampBed(cm, terrain.cell(ditch[0][0], ditch[0][1]).h);
  else bedB = clampBed(cm, terrain.cell(last[0], last[1]).h);
  drawProfile();
}
$("ditchsvg").addEventListener("pointerdown", (e) => {
  if (!profRange) return;
  const svg = $("ditchsvg").getBoundingClientRect();
  dragEnd = e.clientX - svg.left < svg.width / 2 ? "a" : "b";
  dragRange = { lo: profRange.lo, hi: profRange.hi };
  $("ditchsvg").setPointerCapture(e.pointerId);
  profDrag(e);
});
$("ditchsvg").addEventListener("pointermove", profDrag);
for (const ev of ["pointerup", "pointercancel"]) $("ditchsvg").addEventListener(ev, () => { dragEnd = null; dragRange = null; if (mode === "opere") drawDam(); else drawProfile(); });

const DITCH_LEGEND = '<span class="lt">terreno</span><span class="lw">acqua</span><span class="lb">fondo del fossato: trascina i pallini gialli in su o in giù</span>';
function showDitchBar(show: boolean) {
  $("ditchbar").hidden = !show;
  $("ditchprof").hidden = !show;
  if (show) { $("ditchnext").hidden = true; $("ditchlegend").innerHTML = DITCH_LEGEND; }
  if (show) drawProfile();
  $("ditchlen").textContent = `${Math.round(ditchLength())} m`;
  $("ditchw").textContent = `Largo ${metri(DITCH_W[ditchW])}`;
  $("ditchd").textContent = bedA !== null ? "Fondo: a mano" : `Fondo ${metri(DITCH_D[ditchD])}`;
}
// ---------- opere: argine, palizzata, muro, paratoia ----------
let tapStart: { x: number; y: number } | null = null;
const WORK_T = [
  { tipo: "argine", nome: "Argine di terra" }, { tipo: "palizzata", nome: "Palizzata" },
  { tipo: "muro", nome: "Muro in pietra" }, { tipo: "paratoia", nome: "Paratoia" }, { tipo: "diga", nome: "Diga" },
] as const;
/** quota della cima della diga scelta con la maniglia (cm); null = la sponda più bassa */
let damTop: number | null = null;
const MAX_DIGA_CM = 1000;
function damProfile() {
  const acc = [0];
  for (let k = 1; k < ditch.length; k++) acc.push(acc[k - 1] + Math.hypot(ditch[k][0] - ditch[k - 1][0], ditch[k][1] - ditch[k - 1][1]));
  const pts: { d: number; h: number; s: number | null }[] = [];
  for (let k = 1; k < ditch.length; k++) {
    const [ax, ay] = ditch[k - 1], [bx, by] = ditch[k];
    const n = Math.max(1, Math.round(acc[k] - acc[k - 1]));
    for (let j = k === 1 ? 0 : 1; j <= n; j++) {
      const c = terrain!.cell(Math.round(ax + ((bx - ax) * j) / n), Math.round(ay + ((by - ay) * j) / n));
      pts.push({ d: (acc[k - 1] + ((acc[k] - acc[k - 1]) * j) / n) * 2, h: c.h, s: c.w >= 50 ? c.h + c.w / 10 : null });
    }
  }
  const lo = Math.min(...pts.map((q) => q.h));
  const def = Math.min(pts[0].h, pts[pts.length - 1].h);
  const top = Math.max(lo + 50, Math.min(lo + MAX_DIGA_CM, Math.round(damTop ?? def)));
  return { pts, lo, top, lenM: acc[acc.length - 1] * 2 };
}
function drawDam() {
  if (!terrain || ditch.length < 2) return;
  const p = damProfile();
  const Wd = 520, Hd = 120, pad = 4;
  let lo = p.lo / 100 - 1, hi = Math.max(p.top / 100, ...p.pts.map((q) => q.h / 100)) + 1;
  if (dragRange) { lo = Math.min(lo, dragRange.lo); hi = Math.max(hi, dragRange.hi); }
  hi = Math.max(hi, p.lo / 100 + MAX_DIGA_CM / 100 * 0.5);
  profRange = { lo, hi, Hd, pad };
  const X = (d: number) => pad + ((Wd - 2 * pad) * d) / Math.max(1, p.lenM);
  const Y = (z: number) => pad + ((Hd - 2 * pad) * (hi - z)) / (hi - lo);
  const ground = p.pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.h / 100).toFixed(1)}`).join("") + `L${X(p.lenM)},${Hd}L${X(0)},${Hd}Z`;
  let water = "", open = false;
  for (const q of p.pts) { if (q.s !== null) { water += `${open ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.s / 100).toFixed(1)}`; open = true; } else open = false; }
  const yT = Y(p.top / 100);
  // corpo della diga: dove il terreno è sotto la cima
  const body = p.pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(Math.max(q.h, p.top) / 100).toFixed(1)}`).join("")
    + [...p.pts].reverse().map((q) => `L${X(q.d).toFixed(1)},${Y(q.h / 100).toFixed(1)}`).join("") + "Z";
  $("ditchsvg").innerHTML = `<path class="t" d="${ground}"/><path class="d" d="${body}"/><path class="w" d="${water}"/>`
    + `<line class="c" x1="0" x2="${Wd}" y1="${yT}" y2="${yT}"/><g class="h"><circle cx="${Wd / 2}" cy="${yT}" r="9"/><text x="${Wd / 2 + 14}" y="${yT - 6}">cima ${num(p.top / 100)} m</text></g>`;
  $("ditchlegend").innerHTML = '<span class="lt">terreno</span><span class="lw">acqua</span><span class="ld">diga: trascina il pallino giallo per la quota della cima</span>';
  const hmax = (p.top - p.lo) / 100;
  const sopra = p.pts.filter((q) => q.h >= p.top).length;
  $("ditchinfo").textContent = `Cima orizzontale a ${num(p.top / 100)} m: alta ${num(hmax)} m nel punto più basso. Trattiene l'acqua fino a quella quota.`
    + (sopra === 0 ? " ⚠ Le estremità non toccano terreno più alto della cima: l'acqua può girarle intorno." : "");
}
const WORK_H = [100, 200, 300];
let workT = 0, workH = 1;
function gateNear(gx: number, gy: number): boolean {
  if (!terrain) return false;
  const st = terrain.state, S = st.size;
  for (let y = Math.max(0, gy - 4); y <= Math.min(S - 1, gy + 4); y++)
    for (let x = Math.max(0, gx - 4); x <= Math.min(S - 1, gx + 4); x++) { const o = st.opera[y * S + x]; if (o === 4 || o === 5 || (o >= 7 && o <= 14)) return true; }
  return false;
}
function showWorkBar(show: boolean) {
  $("workbar").hidden = !show;
  const diga = WORK_T[workT].tipo === "diga";
  $("workh").hidden = diga;
  if (show && diga) { $("ditchprof").hidden = false; drawDam(); }
  else if (mode === "opere") $("ditchprof").hidden = true;
  $("worklen").textContent = `${Math.round(ditchLength())} m`;
  $("workt").textContent = WORK_T[workT].nome;
  $("workh").textContent = `Alto ${metri(WORK_H[workH])}`;
}
$("workt").addEventListener("click", () => { workT = (workT + 1) % WORK_T.length; showWorkBar(true); });
$("workh").addEventListener("click", () => { workH = (workH + 1) % WORK_H.length; showWorkBar(true); });
$("workno").addEventListener("click", () => clearDitch());
$("workok").addEventListener("click", () => {
  if (ditch.length < 2) return;
  const t = WORK_T[workT];
  send({ t: "opera", punti: ditch, tipo: t.tipo, altezzaCm: WORK_H[workH], ...(t.tipo === "diga" ? { cimaCm: damProfile().top } : {}) });
  toast(`Cantiere aperto: ${t.nome.toLowerCase()} di ${Math.round(ditchLength())} m. Le persone ci lavorano dalla prossima giornata; tocca il cantiere per cambiarne il numero`, 5000);
  clearDitch();
});

// ---------- botola: scelta prima, anteprima agganciata all'opera, poi conferma ----------
/** botola in anteprima: cella, direzione dell'acqua (dalla tavola verso l'uscita) */
let hatch: { x: number; y: number; dx: number; dy: number } | null = null;
let hatchGhost: THREE.Group | null = null;
let hatchW = 1;
const HATCH_W = [100, 200, 300];
const terra = (o: number) => o === 1 || o === 6; // argine, diga
const costruitaUI = (o: number) => o === 1 || o === 2 || o === 3 || o === 6;
function hatchPlace(px: number, py: number) {
  const g = groundAt(px, py);
  if (!g || !terrain) return;
  const st = terrain.state, S = st.size, O = st.opera, H = st.height;
  // aggancio: la cella costruita più vicina entro 4 celle (8 m); se non c'è, terra alzata nel punto toccato
  let best = -1, bd = 17;
  for (let y = Math.max(0, g[1] - 4); y <= Math.min(S - 1, g[1] + 4); y++)
    for (let x = Math.max(0, g[0] - 4); x <= Math.min(S - 1, g[0] + 4); x++) {
      const d = (x - g[0]) ** 2 + (y - g[1]) ** 2;
      if (costruitaUI(O[y * S + x]) && d < bd) { bd = d; best = y * S + x; }
    }
  const cx = best >= 0 ? best % S : g[0], cy = best >= 0 ? (best / S) | 0 : g[1];
  let nx = 0, ny = 0;
  if (best >= 0) {
    // direzione dell'opera: asse principale delle celle dello stesso tipo intorno; la bocca va di traverso
    const o = O[best], same = (v: number) => (terra(o) ? terra(v) : v === o);
    let sxx = 0, syy = 0, sxy = 0, n = 0;
    for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
      if (x < 0 || y < 0 || x >= S || y >= S || !same(O[y * S + x])) continue;
      const ddx = x - cx, ddy = y - cy; sxx += ddx * ddx; syy += ddy * ddy; sxy += ddx * ddy; n++;
    }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); // asse lungo l'opera
    nx = -Math.sin(ang); ny = Math.cos(ang);
    if (terra(o) && n > 0) {
      // in un terrapieno largo la direzione di traverso è quella in cui il terreno scende di più
      const gx = H[cy * S + Math.min(S - 1, cx + 1)] - H[cy * S + Math.max(0, cx - 1)];
      const gy = H[Math.min(S - 1, cy + 1) * S + cx] - H[Math.max(0, cy - 1) * S + cx];
      if (Math.hypot(gx, gy) > 30) { const l = Math.hypot(gx, gy); nx = gx / l; ny = gy / l; }
    }
  } else {
    const gx = H[cy * S + Math.min(S - 1, cx + 1)] - H[cy * S + Math.max(0, cx - 1)];
    const gy = H[Math.min(S - 1, cy + 1) * S + cx] - H[Math.max(0, cy - 1) * S + cx];
    const l = Math.hypot(gx, gy);
    if (l < 1) { toast("Qui non c'è un'opera né un rialzo: avvicinati a un argine, una diga, un muro o una palizzata"); return; }
    nx = gx / l; ny = gy / l;
  }
  // verso: la tavola guarda la telecamera (dx, dy va dalla tavola verso l'uscita); ⇄ lo inverte
  const [camGx, camGy] = terrain.toGrid(camera.position.x, camera.position.z);
  if ((camGx - cx) * nx + (camGy - cy) * ny > 0) { nx = -nx; ny = -ny; }
  if (hatch && hatch.x === cx && hatch.y === cy) return;
  const keep = hatch ? Math.sign(hatch.dx * nx + hatch.dy * ny) || 1 : 1;
  hatch = { x: cx, y: cy, dx: nx * keep, dy: ny * keep };
  drawHatch();
}
function drawHatch() {
  if (hatchGhost) { scene.remove(hatchGhost); hatchGhost.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); hatchGhost = null; }
  if (!hatch || !terrain) return;
  const [x, z] = terrain.toScene(hatch.x, hatch.y);
  const y = terrain.state.height[hatch.y * terrain.state.size + hatch.x] / 100;
  // direzione in scena: x cresce con gx, z cala con gy
  const sx = hatch.dx, sz = -hatch.dy;
  const yaw = Math.atan2(sx, sz);
  const g = new THREE.Group();
  const mat = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false });
  const w = HATCH_W[hatchW] / 100 + 0.6;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, 0.4), mat(0x8a5a2b, 0.75)); frame.position.set(0, 1.1, 0); g.add(frame);
  const board = new THREE.Mesh(new THREE.BoxGeometry(w - 0.4, 1.4, 0.2), mat(0xffd23a, 0.85)); board.position.set(0, 0.7, -0.35); g.add(board);
  // freccia dell'acqua: entra dal lato della tavola, esce dall'altra parte
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.15, 7), mat(0x6fb6e8, 0.9)); shaft.position.set(0, 0.3, 0); g.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 4), mat(0x6fb6e8, 0.9)); head.rotation.x = Math.PI / 2; head.position.set(0, 0.3, 4.1); g.add(head);
  g.position.set(x, y, z); g.rotation.y = yaw; g.renderOrder = 4;
  for (const c of g.children) c.renderOrder = 4;
  hatchGhost = g; scene.add(g);
  $("hatchw").textContent = `Bocca ${metri(HATCH_W[hatchW])}`;
}
function botolaVicina(gx: number, gy: number): boolean {
  const st = terrain!.state, S = st.size;
  for (let y = Math.max(0, gy - 2); y <= Math.min(S - 1, gy + 2); y++)
    for (let x = Math.max(0, gx - 2); x <= Math.min(S - 1, gx + 2); x++) { const o = st.opera[y * S + x]; if (o >= 7 && o <= 14) return true; }
  return false;
}
function clearHatch() { hatch = null; drawHatch(); $("hatchbar").hidden = true; }
$("hatchflip").addEventListener("click", () => { if (hatch) { hatch.dx = -hatch.dx; hatch.dy = -hatch.dy; drawHatch(); } });
$("hatchw").addEventListener("click", () => { hatchW = (hatchW + 1) % HATCH_W.length; drawHatch(); });
$("hatchno").addEventListener("click", () => clearHatch());
$("hatchok").addEventListener("click", () => {
  if (!hatch) return;
  const b: [number, number] = [Math.round(hatch.x + hatch.dx * 8), Math.round(hatch.y + hatch.dy * 8)];
  send({ t: "opera", punti: [[hatch.x, hatch.y], b], tipo: "chiavica", altezzaCm: 0, boccaCm: HATCH_W[hatchW] });
  toast("Cantiere aperto: bocca con botola. Finita, sarà chiusa: toccala per aprirla o chiuderla", 5000);
  clearHatch();
});

function clearDitch() { ditch = []; appendNext = false; drawDitch(); showDitchBar(false); showWorkBar(false); $("ditchnext").hidden = true; }
function ditchPoint(px: number, py: number, first: boolean) {
  const g = groundAt(px, py);
  if (!g) return;
  if (first) {
    if (appendNext && ditch.length >= 1) { appendNext = false; bedB = null; showDitchBar(false); $("ditchprof").hidden = true; }
    else { ditch = [g]; bedA = bedB = null; damTop = null; showDitchBar(false); showWorkBar(false); return; }
  }
  const l = ditch[ditch.length - 1];
  if (!l || Math.hypot(g[0] - l[0], g[1] - l[1]) < 4 || ditch.length >= 256) return; // un punto ogni 8 m
  ditch.push(g);
  drawDitch();
}

// ---------- campi e taglio del bosco: zona disegnata a mano (DECISO utente), poi conferma ----------
let fuocoVisto = 0;
let lavTipo: "farro" | "fave" | "bosco" | "disbosca" | "debbio" | "case" | "fieno" | "vite" | "olivo" | "pascolo" = "farro";
/** zona per abitazioni: capanne che ci stanno (risposta del nucleo) */
let caseEntrano = 0;
/** punti del dito (celle) mentre si disegna; zona chiusa e semplificata dopo */
let lavTratto: [number, number][] = [];
let lavZona: Poligono | null = null;
let lavLine: THREE.Line | null = null;
let lavN = 10;
/** posto di cui si sta ridisegnando la zona (0 = si crea un posto nuovo) */
let lavModifica = 0;
const ettari = (h: number) => h.toLocaleString("it-IT", { maximumFractionDigits: 2 });
const LAV_NOME = { farro: "Campo di farro", fave: "Campo di fave", bosco: "Taglio del bosco", disbosca: "Disboscamento", debbio: "Debbio", case: "Zona per abitazioni", fieno: "Prato da fieno", vite: "Vigna", olivo: "Oliveto" };
/** linea appoggiata sul terreno lungo i vertici (celle), un punto ogni ~4 m; chiusa = torna al primo */
function lineaSulTerreno(p: [number, number][], colore: number, chiusa: boolean, alto = 1.2): THREE.Line {
  const t = terrain!, v: number[] = [];
  const n = p.length, lati = chiusa ? n : n - 1;
  for (let k = 0; k < lati; k++) {
    const [ax, ay] = p[k], [bx, by] = p[(k + 1) % n];
    const m = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 2));
    for (let j = 0; j < m; j++) { const [x, z] = t.toScene(ax + ((bx - ax) * j) / m, ay + ((by - ay) * j) / m); v.push(x, t.heightAt(x, z) + alto, z); }
  }
  if (!chiusa && n) { const [x, z] = t.toScene(p[n - 1][0], p[n - 1][1]); v.push(x, t.heightAt(x, z) + alto, z); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  const mat = new THREE.LineBasicMaterial({ color: colore, depthTest: false, transparent: true, opacity: 0.95 });
  const l = chiusa ? new THREE.LineLoop(g, mat) : new THREE.Line(g, mat);
  l.renderOrder = 3;
  return l;
}
function drawLav() {
  if (lavLine) { scene.remove(lavLine); lavLine.geometry.dispose(); (lavLine.material as THREE.Material).dispose(); lavLine = null; }
  if (!terrain) return;
  if (lavZona) lavLine = lineaSulTerreno(lavZona, 0xffffff, true, 1.5);
  else if (lavTratto.length >= 2) lavLine = lineaSulTerreno(lavTratto, 0xffffff, false, 1.5);
  if (lavLine) scene.add(lavLine);
}
function clearLav() { lavTratto = []; lavZona = null; lavModifica = 0; drawLav(); $("lavbar").hidden = true; }
/** fine del tratto: si chiude da solo sul primo punto, si semplifica (al massimo 32 vertici) e si controlla come farà il nucleo */
function chiudiTratto() {
  if (!terrain) return;
  const st = terrain.state;
  const z = semplifica(lavTratto);
  const r = controllaPoligono(z, st.size, { minCelle: MIN_CELLE_ZONA, maxLato: MAX_LATO_AREA });
  if (!r.ok) {
    clearLav();
    toast(lavTratto.length < 3 ? "Disegna col dito il contorno della zona: si chiude da solo quando alzi il dito" : `Zona non valida: ${r.motivo}. Ridisegnala`, 5000);
    return;
  }
  lavZona = r.p; lavTratto = [];
  drawLav();
  if (lavTipo === "pascolo") {
    const lordo = (r.celle.length * (st.cellCm / 100) ** 2) / 10000;
    $("lavinfo").textContent = `Pascolo nuovo: ${ettari(lordo)} ha disegnati (l'erba vera la conta il gioco: niente acqua, opere o bosco fitto)`;
    $("lavn").textContent = `${lavN} pastori`;
    $("lavok").toggleAttribute("disabled", false);
    $("lavbar").hidden = false;
    return;
  }
  if (lavTipo === "case") {
    // quante capanne ci stanno lo sa solo il nucleo (posa come le famiglie): si chiede e si aspetta quartiereEsito
    caseEntrano = 0;
    $("lavinfo").textContent = "Zona per abitazioni: conto quante capanne ci stanno…";
    $("lavn").textContent = `${lavN} capanne`;
    $("lavok").toggleAttribute("disabled", true);
    $("lavbar").hidden = false;
    send({ t: "quartiere", op: { op: "prova", zona: r.p } });
    return;
  }
  const tipo = lavTipo === "bosco" || lavTipo === "disbosca" || lavTipo === "debbio" ? "bosco" : "campo";
  // stima con le stesse regole del nucleo (senza contare i fossati scavati: lo fa il nucleo)
  const ha = ettariCelle(tipo, r.celle, st.cellCm, st.opera, st.veg, st.water);
  const T = ETA_REGIA.economia?.lavoro.trasporto;
  const d = distanzaCelle(r.celle, st.size, st.cellCm, T);
  const lordo = (r.celle.length * (st.cellCm / 100) ** 2) / 10000;
  let costo = "";
  if (T) {
    const viaggio = (2 * d) / (T.velocitaMh * T.oreLavoro); // parte della giornata
    if (lavTipo === "debbio") costo = " · la legna brucia sul posto";
    else if (tipo === "bosco") {
      const k = ETA_REGIA.economia!.lavoro.bosco.legnaKgPerGiornoLavoro, kg = 1 / (1 / k + viaggio / T.caricoLegnaKg);
      costo = ` · ${Math.round(kg)} kg di legna al giorno a persona (vicino ${k})`;
    } else if (lavTipo === "vite" || lavTipo === "olivo") {
      const C = ETA_REGIA.colture![lavTipo];
      costo = ` · ${Math.round(ha * C.piantePerHa).toLocaleString("it-IT")} ${lavTipo === "vite" ? "viti" : "olivi"} · piantarle ~${Math.round(ha * (C.giornatePiantaHa ?? 0)).toLocaleString("it-IT")} giornate · primo frutto dopo ${C.anniPrimoFrutto} anni`;
    } else costo = ` · ${Math.round(Math.min(1, viaggio) * 100)}% della giornata in cammino${lavTipo === "fieno" ? ` · ~${Math.round(ha * 1500).toLocaleString("it-IT")} kg di fieno a maggio-giugno` : ""}`;
  }
  $("lavinfo").textContent = `${LAV_NOME[lavTipo]}: ${ettari(ha)} ha utili su ${ettari(lordo)} · ${Math.round(d).toLocaleString("it-IT")} m dal villaggio${costo}`;
  // campo su alberi o macchia: metà delle persone disbosca, l'altra metà ara il prato man mano che si libera (DECISO utente)
  const haBosco = lavTipo === "farro" || lavTipo === "fave" ? ettariCelle("bosco", r.celle, st.cellCm, st.opera, st.veg, st.water) : 0;
  if (haBosco > 0) $("lavinfo").textContent += ` · ${ettari(haBosco)} ha di alberi e macchia: prima si disboscano, il prato liberato si ara subito`;
  $("lavn").textContent = `${lavN} persone`;
  $("lavok").toggleAttribute("disabled", ha <= 0 && haBosco <= 0);
  $("lavbar").hidden = false;
  if (ha <= 0 && haBosco <= 0) toast(tipo === "bosco" ? "Nessun bosco nella zona" : lavTipo === "farro" || lavTipo === "fave" ? "Nessuna terra libera e asciutta nella zona (acqua, opere o edifici)" : "Nessuna terra libera e asciutta nella zona: bosco, macchia e canneto qui non vanno bene. Per un campo invece si disbosca da solo", 6000);
}
$("lavmeno").addEventListener("click", () => {
  if (lavTipo === "case") { lavN = Math.max(1, lavN - 1); $("lavn").textContent = `${lavN} capanne`; return; }
  lavN = Math.max(0, lavN - 5); $("lavn").textContent = `${lavN} persone`;
});
$("lavpiu").addEventListener("click", () => {
  if (lavTipo === "case") { lavN = Math.min(Math.max(1, Math.min(40, caseEntrano)), lavN + 1); $("lavn").textContent = `${lavN} capanne`; return; }
  lavN = Math.min(5000, lavN + 5); $("lavn").textContent = `${lavN} persone`;
});
$("lavno").addEventListener("click", () => clearLav());
$("lavok").addEventListener("click", () => {
  const zona = lavZona;
  if (!zona) return;
  if (lavModifica) {
    send({ t: "lavoro", op: { op: "zona", id: lavModifica, zona } });
    toast("Zona ridisegnata", 2500);
    clearLav(); return;
  }
  if (lavTipo === "case") {
    send({ t: "quartiere", op: { op: "crea", zona, capanne: lavN } });
    toast(`${lavN} capanne in cantiere: tocca la zona per costruirne altre, tocca una capanna per persone e animali`, 4000);
    clearLav(); return;
  }
  if (lavTipo === "pascolo") { clearLav(); return; } // un pascolo nuovo nasce solo con un gregge: qui si ridisegna e basta
  if (lavTipo === "fieno") { send({ t: "lavoro", op: { op: "crea", tipo: "fieno", lavoratori: lavN, zona } }); toast("Prato da fieno creato: si falcia a maggio e giugno", 3000); clearLav(); return; }
  if (lavTipo === "vite" || lavTipo === "olivo") {
    send({ t: "lavoro", op: { op: "crea", tipo: "coltura", pianta: lavTipo, lavoratori: lavN, zona } });
    toast(lavTipo === "vite" ? "Vigna da piantare: le talee si mettono a dimora a novembre, febbraio o marzo; uva dal terzo anno" : "Oliveto da piantare: si pianta in autunno o a inizio primavera; olive dal sesto anno", 5000);
    clearLav(); return;
  }
  send({ t: "lavoro", op: lavTipo === "bosco" || lavTipo === "disbosca" || lavTipo === "debbio" ? { op: "crea", tipo: "bosco", lavoratori: lavN, zona, disbosca: lavTipo !== "bosco", debbio: lavTipo === "debbio" } : { op: "crea", tipo: "campo", coltura: lavTipo, lavoratori: lavN, zona } });
  toast(`${LAV_NOME[lavTipo]} creato: toccalo sulla mappa per persone e animali`, 3000);
  clearLav();
});
// ---------- zona evidenziata (DECISO utente 2026-12-15): niente linee dopo la conferma, giallo chiarissimo al passaggio del mouse o al tocco ----------
const evidenza = new EvidenziaZona(scene, () => terrain);
/** celle delle ultime zone ricevute dal nucleo, per chiave "tipo:id" */
const celleZone = new Map<string, { celle: Int32Array; size: number }>();
let selezionata = "", sottoMouse = "", ultimoHover = 0;
/** sotto il mouse vince; altrimenti resta colorata la zona con la scheda aperta */
function aggiornaEvidenza() {
  const k = sottoMouse || selezionata, c = k ? celleZone.get(k) : undefined;
  if (k && c) evidenza.mostra(k, c.celle, c.size); else evidenza.togli();
}
canvas.addEventListener("pointerleave", () => { if (sottoMouse) { sottoMouse = ""; aggiornaEvidenza(); } });
/** DECISO utente 2026-12-15: dopo la conferma le zone (campi, taglio, cantieri, opere) non hanno più la linea tracciata:
 *  si vedono solo colorate sotto il mouse o al tocco (vedi aggiornaEvidenza). */
function disegnaPosti(_e: EconomiaInfo | null) { /* niente linee */ }

function useTool(px: number, py: number) {
  if (!terrain || mode === "guarda") return;
  if (mode === "fossato" || mode === "opere") { ditchPoint(px, py, false); return; }
  if (mode === "botola") { hatchPlace(px, py); return; }
  if (mode === "ponte" || mode === "chiatta" || mode === "rivesti") return; // le rive si scelgono al rilascio del tocco
  if (mode === "edifici") return; // l'edificio si posa al rilascio del tocco
  if (mode === "lavoro") {
    const g = groundAt(px, py), l = lavTratto[lavTratto.length - 1];
    if (g && l && Math.hypot(g[0] - l[0], g[1] - l[1]) >= 1.5 && lavTratto.length < 2000) { lavTratto.push(g); drawLav(); }
    return;
  }
  const now = performance.now();
  if (now - gesture.lastTool < 120) return;
  gesture.lastTool = now;
  const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(terrain.meshes().filter((m) => m.visible), false)[0];
  if (!hit) return;
  const [gx, gy] = terrain.toGrid(hit.point.x, hit.point.z);
  if (gx < 0 || gy < 0 || gx >= gridSize || gy >= gridSize) return;
  send({ t: "cmd", kind: mode, x: gx, y: gy, raggio: 6, cm: 60 });
}

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
let tocco: { x: number; y: number; t: number } | null = null;
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  regroup(e.pointerType === "mouse" ? e.button : 0);
  tocco = gesture.kind === "pan" ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
  if (gesture.kind === "tool") {
    if (mode === "fossato" || mode === "opere") { tapStart = { x: e.clientX, y: e.clientY }; ditchPoint(e.clientX, e.clientY, true); }
    else if (mode === "botola") { tapStart = { x: e.clientX, y: e.clientY }; hatchPlace(e.clientX, e.clientY); }
    else if (mode === "edifici" || mode === "ponte" || mode === "chiatta" || mode === "rivesti") tapStart = { x: e.clientX, y: e.clientY };
    else if (mode === "lavoro") { const g = groundAt(e.clientX, e.clientY); lavTratto = g ? [g] : []; lavZona = null; $("lavbar").hidden = true; drawLav(); }
    else useTool(e.clientX, e.clientY);
  }
});
canvas.addEventListener("pointermove", (e) => {
  const p = pts.get(e.pointerId);
  // PC: il mouse che passa sopra una zona la colora (senza aprire la scheda), al massimo ~8 domande al secondo
  if (!p && e.pointerType === "mouse" && e.buttons === 0 && mode === "guarda") {
    const ora = performance.now();
    if (ora - ultimoHover > 120) {
      ultimoHover = ora;
      const g = groundAt(e.clientX, e.clientY);
      if (g) send({ t: "tocca", x: g[0], y: g[1], hover: true }); else if (sottoMouse) { sottoMouse = ""; aggiornaEvidenza(); }
    }
  }
  if (!p || !orbit) return;
  p.x = e.clientX; p.y = e.clientY;
  const c = centroid();
  const dx = c.x - gesture.cx, dy = c.y - gesture.cy;
  switch (gesture.kind) {
    case "pan": segui.lascia(); orbit.pan(dx, dy, window.innerHeight); break;
    case "tool": useTool(e.clientX, e.clientY); break;
    case "pinch": {
      const d = spread();
      if (gesture.d > 0 && d > 0) orbit.zoom(gesture.d / d);
      if (!segui.attivo) orbit.pan(dx, dy, window.innerHeight); // pizzicando mentre si segue qualcuno non lo si perde
      gesture.d = d;
      break;
    }
    case "rotate": case "mouserot": segui.giraAMano(); orbit.rotate(-dx * 0.006, dy * 0.004); break;
  }
  gesture.cx = c.x; gesture.cy = c.y;
});
const up = (e: PointerEvent) => {
  const wasTool = gesture.kind === "tool";
  const wasPan = gesture.kind === "pan";
  pts.delete(e.pointerId); regroup();
  // in Guarda: un tocco breve su una botola o una paratoia la apre o la chiude, senza cambiare modalità
  if (wasPan && tocco && pts.size === 0 && performance.now() - tocco.t < 400 && Math.hypot(e.clientX - tocco.x, e.clientY - tocco.y) < 10) {
    const g = groundAt(tocco.x, tocco.y);
    const chi = orbit ? toccaAbitante(tocco.x, tocco.y) : null;
    const T = territorio, t = terrain;
    const cv = mode === "guarda" && T && t ? viaggiatori?.toccaCarovana(tocco.x, tocco.y, camera, (x, z) => (Territorio.dentro(x, z) ? t.heightAt(x, z) : T.quota(x, z))) : null;
    const ch = !cv && mode === "guarda" && camera ? chiatte?.tocca(tocco.x, tocco.y, camera) : null;
    if (cv) apriCarovana(cv);
    else if (ch && ch.id !== null) { luogo.chiudi(); schedaCarovana.chiudi(); scheda.apri(ch.id); }
    else if (ch && ch.di !== "Roma") toast(`Chiatta di ${ch.di}, l'insediamento più vicino. ${!ch.ci ? "Con la piena i traghettatori sono tornati a casa." : ch.dorme ? "Di notte i traghettatori dormono nella capanna." : "I traghettatori sono suoi e il pedaggio va a loro."}`, 6000);
    else if (chi !== null) { luogo.chiudi(); schedaCarovana.chiudi(); abitanti.evidenzia(chi); scheda.apri(chi); }
    else if (g && gateNear(g[0], g[1])) { send({ t: "paratoia", x: g[0], y: g[1] }); toast("Apro o chiudo"); }
    // altrimenti: edificio o zona di un posto di lavoro sotto il dito → scheda con persone e animali
    else if (g && mode === "guarda") send({ t: "tocca", x: g[0], y: g[1] });
  }
  tocco = null;
  if (wasTool && (mode === "scava" || mode === "alza")) toast(`Cantiere di ${mode === "scava" ? "scavo" : "riporto"}: la terra cambia man mano che le persone ci lavorano (tocca il cantiere per il numero)`, 4000);
  if (wasTool && mode === "fossato") {
    if (ditch.length >= 2) showDitchBar(true);
    else { clearDitch(); toast("Trascina il dito lungo il percorso del fossato"); }
  }
  if (wasTool && mode === "botola") {
    // tocco breve su una botola già costruita: la apre o la chiude invece di metterne un'altra
    const moved = tapStart ? Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) : 99;
    const g = tapStart ? groundAt(tapStart.x, tapStart.y) : null;
    if (moved < 10 && g && terrain && botolaVicina(g[0], g[1])) { clearHatch(); send({ t: "paratoia", x: g[0], y: g[1] }); toast("Apro o chiudo la botola"); }
    else if (hatch) $("hatchbar").hidden = false;
  }
  if (wasTool && mode === "rivesti" && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 14) { const g = groundAt(tapStart.x, tapStart.y); if (g) send({ t: "rivesti", x: g[0], y: g[1] }); }
  if (wasTool && mode === "lavoro") chiudiTratto();
  if (wasTool && (mode === "ponte" || mode === "chiatta") && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 14) {
    const g = groundAt(tapStart.x, tapStart.y);
    if (!g) toast("Tocca il terreno");
    else {
      if (rive.length !== 1) { rive = []; ponti?.anteprima(null); }
      rive.push(g); ponti?.punti(rive);
      if (rive.length === 1) pannelloPonti.messaggio("Ora tocca la riva di fronte.");
      else if (mode === "chiatta") send({ t: "chiatta", prova: true, a: rive[0], b: rive[1] });
      else send({ t: "ponte", prova: true, a: rive[0], b: rive[1], tipo: tipoPonte });
    }
  }
  if (wasTool && mode === "edifici") {
    // tocco: la cella toccata è il centro dell'edificio (niente spostamenti automatici)
    const g = tapStart ? groundAt(tapStart.x, tapStart.y) : null, sc = pannelloEdifici.scelta();
    if (!g) toast("Tocca il terreno");
    else if (!sc.tipo) toast("Scegli prima un edificio nel pannello");
    else { posaEdificio = { x: g[0], y: g[1], ok: null }; edifici?.anteprima(sc.tipo, g[0], g[1], sc.rot, null); send({ t: "edificioProva", tipo: sc.tipo, x: g[0], y: g[1], rot: sc.rot }); }
  }
  if (wasTool && mode === "opere") {
    if (ditch.length >= 2) showWorkBar(true);
    else {
      // tocco breve: apre o chiude la paratoia lì vicino
      const g = tapStart ? groundAt(tapStart.x, tapStart.y) : null;
      clearDitch();
      if (g && gateNear(g[0], g[1])) { send({ t: "paratoia", x: g[0], y: g[1] }); toast("Apro o chiudo la paratoia o la botola"); }
      else toast("Trascina il dito lungo l'opera; tocca una paratoia o una botola per aprirla o chiuderla");
    }
  }
};
canvas.addEventListener("pointerup", up);
canvas.addEventListener("pointercancel", up);
canvas.addEventListener("wheel", (e) => { e.preventDefault(); orbit?.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });

// ---------- pulsanti ----------
let heldRot: [number, number] | null = null;
function holdButton(id: string, rot: [number, number]) {
  const b = $(id);
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); heldRot = rot; });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => (heldRot = null));
}
// le altezze della vista (src/render/altezze.ts)
const bAlt = [...document.querySelectorAll<HTMLButtonElement>("#altezze [data-a]")];
let daDove: { x: number; z: number; yaw: number } | null = null, regione = inquadraRegione(1); // dove si era prima di salire
let tutto = false, dettoTutto = false;
/** la partita comincia dalla vista lontanissima (richiesta utente 2026-12-25). Fino all'apertura si guarda il villaggio, così è già pronto quando si scende */
function iniziaDallAlto() {
  if (!orbit || !carta) return; // senza territorio si resta sul villaggio
  daDove = { x: orbit.target.x, z: orbit.target.z, yaw: orbit.yaw };
  regione = inquadraRegione(camera.aspect);
  orbit.target.x = regione.x; orbit.target.z = regione.z; orbit.yaw = regione.yaw; orbit.dist = regione.dist; orbit.pitch = ALTEZZE.lontanissimo.pitch;
  toast("Tocca Medio per scendere sul villaggio, o ancora Lontanissimo per vedere il mare e le miniere", 6000); dettoTutto = true;
}
function vaiA(a: Altezza) {
  if (!orbit) return;
  const o = orbit, su = altezzaDi(o.dist) === "lontanissimo";
  if (a === "lontanissimo") {
    if (!carta) { toast("Il territorio intorno a Roma non è stato caricato"); return; }
    segui.lascia(); if (!su) daDove = { x: o.target.x, z: o.target.z, yaw: o.yaw };
    // la seconda volta si sale ancora: tutto il territorio, dal mare alle miniere
    const gia = su && !tutto && Math.hypot(o.target.x - regione.x, o.target.z - regione.z) < 300; tutto = gia;
    regione = gia ? inquadraTutto(camera.aspect) : inquadraRegione(camera.aspect); o.vai(a, regione);
    if (!gia && !dettoTutto) { dettoTutto = true; toast("Tocca ancora Lontanissimo per salire fino a vedere il mare e le miniere", 4500); }
  } else {
    // si torna dove si era, a meno che nel frattempo non si sia spostata la vista
    const fermo = su && daDove && Math.hypot(o.target.x - regione.x, o.target.z - regione.z) < 300;
    o.vai(a, fermo ? daDove : null); daDove = null;
  }
}
for (const b of bAlt) b.addEventListener("click", () => vaiA(b.dataset.a as Altezza));
$("cielobtn").addEventListener("click", () => {
  if (!orbit) return; if (altezzaDi(orbit.dist) === "lontanissimo") { vaiA("vicino"); return; }
  segui.lascia(); if (orbit.guardaCielo() && !dettoCielo) { dettoCielo = true; toast("Gira la vista con due dita per cercare la luna. Tocca ancora Cielo per tornare giù", 4500); }
});
let dettoCielo = false;
let altezzaOra = "";
function segnaAltezza() {
  const a = altezzaDi(orbit!.dist); if (a === altezzaOra) return;
  altezzaOra = a; for (const b of bAlt) b.setAttribute("aria-pressed", String(b.dataset.a === a));
}
holdButton("rotl", [0.025, 0]); holdButton("rotr", [-0.025, 0]);
holdButton("tiltu", [0, 0.015]); holdButton("tiltd", [0, -0.015]);

/** rive toccate per il ponte (celle) */
let rive: [number, number][] = [];
/** ultimo tipo di ponte guardato: resta scelto toccando altre rive */
let tipoPonte = "pali";
const pannelloPonti = creaPannelloPonti((campate, larghezzaCm, tipo) => { tipoPonte = tipo; if (rive.length === 2) send({ t: "ponte", prova: true, a: rive[0], b: rive[1], campate, larghezzaCm, tipo }); },
  (campate, larghezzaCm, tipo) => { if (rive.length === 2) send({ t: "ponte", prova: false, a: rive[0], b: rive[1], campate, larghezzaCm, tipo }); },
  () => { barra.attivo({ mode: "guarda" }); setMode("guarda"); },
  (barca, prova) => { if (rive.length === 2) send({ t: "chiatta", prova, a: rive[0], b: rive[1], barca }); });

function setMode(m: Mode) {
    rive = []; ponti?.punti([]); ponti?.anteprima(null);
    if (m === "ponte" || m === "chiatta") pannelloPonti.apri(); else pannelloPonti.chiudi();
    if (m === "edifici") pannelloEdifici.apri();
    else if (mode === "edifici") { pannelloEdifici.chiudi(); edifici?.anteprima(null); posaEdificio = null; }
    mode = m;
    for (const o of document.querySelectorAll<HTMLButtonElement>("#modes button")) o.setAttribute("aria-pressed", String(o.dataset.mode === m));
    clearDitch(); clearHatch(); clearLav();
    if (works) works.segnali = mode === "botola";
    if (mode === "botola") toast("Tocca vicino a un argine, una diga, un muro o una palizzata: la botola si aggancia e si gira da sola. Trascinala per spostarla, poi Costruisci. Toccane una costruita per aprirla o chiuderla", 7000);
    if ((mode as Mode) === "botola" && terrain && terrain.contour.value < 0.5) { terrain.contour.value = 1; $("contour").setAttribute("aria-pressed", "true"); }
    if (mode === "rivesti") toast("Tocca uno scavo già fatto: le persone lo foderano d'argilla e la pioggia che raccoglie resta. È acqua ferma: non si beve", 6000);
    if (mode === "opere") toast("Trascina un dito per tracciare argine, palizzata, muro, paratoia o diga; poi scegli tipo e altezza. Tocca una paratoia per aprirla o chiuderla", 6000);
    if ((mode === "fossato" || mode === "opere") && terrain && terrain.contour.value < 0.5) { terrain.contour.value = 1; $("contour").setAttribute("aria-pressed", "true"); }
    if (mode === "fossato") toast("Trascina un dito dal punto più alto al più basso; poi scegli larghezza e profondità e premi Scava. Due dita muovono la telecamera", 6000);
    else if (mode === "lavoro") toast(lavTipo === "debbio"
      ? "Disegna col dito il contorno della zona: gli alberi si abbattono e si bruciano sul posto. Molto più veloce, ma niente legna, e il fuoco può uscire dalla zona: d'inverno è quasi sicuro, d'estate col vento no"
      : lavTipo === "disbosca"
      ? "Disegna col dito il contorno della zona da disboscare: si taglia tutto, si cavano i ceppi, e a lavoro finito la terra è libera per un campo"
      : lavTipo === "fieno"
      ? "Disegna col dito il contorno del prato da falciare (terra libera, come i campi). A maggio e giugno si falcia e il fieno va in scorta per le greggi d'inverno; nei fienili si guasta poco, all'aperto l'8% al mese"
      : lavTipo === "vite" || lavTipo === "olivo"
      ? `Disegna col dito il contorno ${lavTipo === "vite" ? "della vigna" : "dell'oliveto"} sulla terra libera, come un campo. Prima si pianta (serve lavoro nei mesi giusti), poi si cura ogni anno e si raccoglie: ${lavTipo === "vite" ? "vendemmia a settembre-ottobre" : "olive a novembre-dicembre"}. Il frutto diventa ${lavTipo === "vite" ? "vino" : "olio"} in scorta`
      : lavTipo === "case"
      ? "Disegna col dito il contorno della zona per le abitazioni: si chiude da solo. Poi scegli quante capanne costruire: ogni capanna nasce con accanto l'orto recintato della famiglia (20×20 m)"
      : lavTipo === "bosco"
      ? "Disegna col dito il contorno della zona sul bosco (verde scuro): si chiude da solo. Lì si taglia la legna e si porta al villaggio; più è lontano, più tempo va in viaggi"
      : "Disegna col dito il contorno del campo: si chiude da solo. Conta solo la terra libera e asciutta (prato), non bosco, macchia, canneto, acqua o opere. Più è lontano, più ore vanno in cammino", 7000);
    else if (mode === "scava" || mode === "alza") toast("Tocca o trascina con un dito per modificare; due dita muovono la telecamera");
}
for (const b of document.querySelectorAll<HTMLButtonElement>("#modes button")) b.addEventListener("click", () => setMode(b.dataset.mode as Mode));
// pannello di posa degli edifici (thread edifici): tipo, rotazione, Costruisci sulla cella toccata
let posaEdificio: { x: number; y: number; ok: boolean | null } | null = null;
const pannelloEdifici = creaPannelloEdifici((tipo, rot) => {
  if (!posaEdificio || !tipo) { edifici?.anteprima(null); return; }
  posaEdificio.ok = null;
  edifici?.anteprima(tipo, posaEdificio.x, posaEdificio.y, rot, null);
  send({ t: "edificioProva", tipo, x: posaEdificio.x, y: posaEdificio.y, rot });
}, (tipo, rot) => {
  if (!posaEdificio) { pannelloEdifici.esito(false, "Tocca sulla mappa il punto dove costruire"); return; }
  send({ t: "edificio", tipo, x: posaEdificio.x, y: posaEdificio.y, rot });
}, {}, () => { barra.attivo({ mode: "guarda" }); setMode("guarda"); });
// pulsanti laterali: Costruisci → Acqua / Terra / Strade (DECISO utente 2026-12-13)
const barra = creaBarra((a) => {
  if (a.mode === "opere") { const k = WORK_T.findIndex((t) => t.tipo === a.tipo); if (k >= 0) workT = k; }
  if (a.mode === "lavoro" && (a.tipo === "vite" || a.tipo === "olivo")) {
    const da = ETA_REGIA.colture?.[a.tipo].daAnno;
    if (da !== undefined && ultimoAnno < da) {
      toast(`L'olivo non c'è ancora nel Lazio: arriva dagli Etruschi intorno al ${-da} a.C. (olio e anfore in Etruria nel VII secolo). Si potrà piantare da allora`, 7000);
      barra.attivo({ mode: "guarda" }); setMode("guarda"); return;
    }
  }
  if (a.mode === "lavoro") { if ((a.tipo === "case") !== (lavTipo === "case")) lavN = 10; lavTipo = a.tipo; }
  setMode(a.mode);
}, () => $("personeBtn").click());
let paused = false;
$("pause").addEventListener("click", () => {
  paused = !paused; send({ t: "pause", paused });
  $("pause").setAttribute("aria-pressed", String(paused));
});
$("figs").addEventListener("click", () => {
  const on = $("figs").getAttribute("aria-pressed") !== "true";
  $("figs").setAttribute("aria-pressed", String(on)); toggleFigures(on);
});
$("res").addEventListener("click", () => {
  resIdx = (resIdx + 1) % RES.length; applicaRes(); resize();
  toast(`Risoluzione ${RES[resIdx]}× (schermo ${dpr}×)`);
});
$("hash").addEventListener("click", () => send({ t: "hash" }));
$("ditchw").addEventListener("click", () => { ditchW = (ditchW + 1) % DITCH_W.length; showDitchBar(true); });
$("ditchd").addEventListener("click", () => { ditchD = (ditchD + 1) % DITCH_D.length; bedA = bedB = null; showDitchBar(true); });
$("ditchno").addEventListener("click", clearDitch);
$("ditchmore").addEventListener("click", () => {
  appendNext = true;
  $("ditchprof").hidden = true; $("ditchbar").hidden = true; // lascia libero lo schermo per tracciare
  toast("Trascina di nuovo: il tracciato riparte dal suo ultimo punto", 3500);
});
$("ditchnext").addEventListener("click", () => {
  if (!lastDug) return;
  ditch = [lastDug.end]; bedA = lastDug.bedCm; bedB = null; appendNext = true;
  $("ditchnext").hidden = true;
  toast("Trascina dalla fine del fossato: il nuovo tratto parte alla stessa quota del fondo", 4000);
});
// grafica: interruttori per misurare quanto costano sul telefono
$("ombre").addEventListener("click", () => { scena.ombre = !scena.ombre; $("ombre").setAttribute("aria-pressed", String(scena.ombre)); });
$("greggiBtn").addEventListener("click", () => {
  // le greggi pascolano lontano dal villaggio: la telecamera va sul primo gregge
  const g = ultimiGreggi;
  if (!g || !g.n || !terrain || !orbit) { toast("Nessun capo da mostrare"); return; }
  const k = Math.min(g.n, 60); let x = 0, y = 0;
  for (let i = 0; i < k; i++) { x += g.x[i]; y += g.y[i]; }
  const p = terrain.toScene(x / k, y / k);
  orbit.target.set(p[0], 0, p[1]); orbit.dist = 70;
});
$("alberiBtn").addEventListener("click", () => {
  if (!alberi) return;
  alberi.attivo = !alberi.attivo; $("alberiBtn").setAttribute("aria-pressed", String(alberi.attivo));
});
$("erbaBtn").addEventListener("click", () => {
  if (!erba) return;
  erba.attiva = !erba.attiva; $("erbaBtn").setAttribute("aria-pressed", String(erba.attiva));
});
$("contour").addEventListener("click", () => {
  if (!terrain) return;
  const on = terrain.contour.value < 0.5;
  terrain.contour.value = on ? 1 : 0;
  $("contour").setAttribute("aria-pressed", String(on));
});
$("ditchok").addEventListener("click", () => {
  if (ditch.length < 2) return;
  const pr = ditchProfile();
  send({ t: "fossato", punti: ditch, larghezzaCm: DITCH_W[ditchW], profonditaCm: DITCH_D[ditchD],
    ...(bedA !== null || bedB !== null ? { fondoInizioCm: pr.bedStartCm, fondoFineCm: pr.bedEndCm } : {}) });
  lastDug = { end: ditch[ditch.length - 1], bedCm: pr.bedEndCm };
  toast(`Cantiere aperto: fossato di ${Math.round(ditchLength())} m, si scava dal primo punto. "Prosegui" lo allunga dalla sua fine`, 5000);
  clearDitch();
  $("ditchnext").hidden = false;
});
$("foroBtn").addEventListener("click", () => {
  if (!orbit || !terrain) return;
  const [x, z] = terrain.toScene(874, 883); // fonte di Giuturna, nel Foro
  orbit.target.set(x - 250, 0, z + 120); orbit.dist = 1000; orbit.pitch = 1.15; // Foro, Velabro e Tevere insieme
});
$("ponteBtn").addEventListener("click", () => {
  if (!orbit || !terrain) return;
  const p = pontiLista[0], c = p ? [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2] : [596, 707]; // senza ponti: la stretta del Tevere a valle dell'isola
  const [x, z] = terrain.toScene(c[0], c[1]);
  orbit.target.set(x, 0, z); orbit.dist = 90;
  // si guarda da una riva verso l'altra: sul telefono tutte e due restano a sinistra dei pulsanti
  if (!p) { orbit.yaw = Math.atan2(-34, 20); orbit.pitch = 0.95; orbit.dist = 95; const s = 14; orbit.target.x -= Math.cos(orbit.yaw) * s; orbit.target.z += Math.sin(orbit.yaw) * s; }
  if (!p) toast("Nessun ponte ancora: qui il Tevere è stretto. Costruisci → Strade → Ponte", 6000);
});
let speed = 1;
$("speed").addEventListener("click", () => {
  speed = speed === 1 ? 5 : 1;
  send({ t: "speed", x: speed });
  $("speed").textContent = `Velocità ${speed}×`;
  $("speed").setAttribute("aria-pressed", String(speed > 1));
});
for (const b of document.querySelectorAll("#menu button")) b.addEventListener("click", () => {
  $("menu").hidden = true; $("menubtn").setAttribute("aria-expanded", "false");
});
$("menubtn").addEventListener("click", () => {
  const m = $("menu"); m.hidden = !m.hidden;
  $("menubtn").setAttribute("aria-expanded", String(!m.hidden));
});
// misure: sul telefono partono ridotte a fps e data; un tocco le apre o le chiude
if (matchMedia("(pointer:coarse)").matches) $("stats").classList.add("compatto");
$("stats").addEventListener("click", () => $("stats").classList.toggle("compatto"));
$("stathide").addEventListener("click", () => {
  const hide = $("stathide").getAttribute("aria-pressed") !== "true";
  $("stathide").setAttribute("aria-pressed", String(hide));
  $("stats").style.display = hide ? "none" : "";
});

// ---------- salvataggi ----------
const QUICK_KEY = "roma.fase1.salvataggioRapido";
let saveTarget: "file" | "quick" = "file";
$("save").addEventListener("click", () => { saveTarget = "file"; send({ t: "save" }); });
$("qsave").addEventListener("click", () => { saveTarget = "quick"; send({ t: "save" }); });
$("load").addEventListener("click", () => $<HTMLInputElement>("file").click());
$("qload").addEventListener("click", () => {
  let json: string | null = null;
  try { json = localStorage.getItem(QUICK_KEY); } catch { /* memoria del browser non disponibile */ }
  if (json) void caricaPartita(json); else toast("Nessun salvataggio rapido su questo dispositivo");
});
$<HTMLInputElement>("file").addEventListener("change", async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) await caricaPartita(await f.text());
  (e.target as HTMLInputElement).value = "";
});

interface Downloads { save(r: { filename: string; data: string }): Promise<unknown> }
async function onSaved(json: string) {
  const kb = `${(json.length / 1024).toFixed(1)} kB`;
  if (saveTarget === "quick") {
    try { localStorage.setItem(QUICK_KEY, json); toast(`Salvato su questo dispositivo (${kb})`); }
    catch { toast("Questo browser non permette il salvataggio rapido: usa Salva file"); }
    return;
  }
  const name = `roma-fase1-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  const host = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (host?.use) {
    try {
      const d = (await host.use("downloads")) as Downloads | null;
      if (d) { await d.save({ filename: name, data: json }); toast(`File salvato (${kb})`); return; }
    } catch (err) {
      const code = (err as { code?: string }).code;
      toast(code === "declined" ? "Salvataggio annullato" : `Il file non si può salvare qui (${code ?? "errore"}): usa Salva rapido`, 5000);
      return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`File salvato (${kb})`);
}

// ---------- pannello Magazzini (ex Persone: economia) ----------
const scheda = creaSchedaAbitante(send, () => abitanti.evidenzia(null));
const luogo = creaSchedaLuogo(send, () => { selezionata = ""; aggiornaEvidenza(); }, (p) => {
  // ridisegnare una zona: stesso disegno dei posti nuovi, ma Conferma manda la zona nuova per quel posto
  if (p.tipo === "pascolo") {
    // pascolo: nessun attrezzo nella barra, si disegna con lo stesso tratto dei posti
    setMode("lavoro"); lavTipo = "pascolo"; lavN = p.voluti; lavModifica = p.id;
    toast("Disegna col dito il pascolo nuovo, poi Conferma: deve avere erba e non toccare campi o altri posti", 6000);
    return;
  }
  const tipo = p.tipo === "fieno" ? "fieno" : p.tipo === "bosco" ? (p.disbosca ? (p.debbio ? "debbio" : "disbosca") : "bosco") : p.coltura === "fave" ? "fave" : "farro";
  lavTipo = tipo; lavN = p.voluti; barra.attivo({ mode: "lavoro", tipo }); setMode("lavoro");
  lavModifica = p.id;
  toast("Disegna col dito il contorno nuovo della zona, poi Conferma: il lavoro già fatto resta sulla parte che rimane", 6000);
});
/** abitante più vicino al tocco sullo schermo (entro 28 px), dalla posizione interpolata del disegno */
function toccaAbitante(sx: number, sy: number, raggio = 28): number | null {
  let best: number | null = null, bd = raggio * raggio;
  const v3 = new THREE.Vector3();
  for (const id of idAbitanti) {
    if (!abitanti.posizione(id, v3)) continue;
    v3.y += 0.9; v3.project(camera);
    if (v3.z > 1) continue;
    const dx = (v3.x * 0.5 + 0.5) * innerWidth - sx, dy = (-v3.y * 0.5 + 0.5) * innerHeight - sy, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}
const persone = creaPannelloPersone(send, (id) => {
  // dal pannello Magazzini: la telecamera va sul posto e si apre la sua scheda
  const p = ultimaEconomia?.posti.find((q) => q.id === id);
  if (p?.zona?.length && terrain && orbit) {
    const cx = p.zona.reduce((t, v) => t + v[0], 0) / p.zona.length, cy = p.zona.reduce((t, v) => t + v[1], 0) / p.zona.length;
    const q = terrain.toScene(cx, cy); orbit.target.set(q[0], 0, q[1]); orbit.dist = Math.min(orbit.dist, 160);
  }
  $("persone").hidden = true;
  luogo.apri({ kind: "posto", id });
});

// ---------- abitanti del villaggio (solo disegno: src/render/abitanti.ts) ----------
// Posizioni, stato e tipo arrivano dal nucleo col messaggio "abitanti" (5 Hz): il blocco messaggi chiama abitanti.imposta(m),
// il blocco tocco sceglie l'abitante e chiama abitanti.evidenzia(id). Qui solo istanza e caricamento dei modelli.
const abitanti = new AbitantiRenderer(scene, pianoDi);
let tAbitanti = performance.now();
abitanti.carica(new URL("./persone/persone.json", document.baseURI).href)
  .catch((err) => toast(`Abitanti non caricati: ${err.message}`, 6000)).finally(() => avvio.segna("persone"));
if (leggera) avvio.segna("persone"); // prova sul telefono: gente e animali si aggiungono col pulsante
