// Web Worker che ospita il nucleo: passo fisso di 10 tick al secondo, indipendente dagli fps.
import { officine, trasporti } from "./officine";
import { acquaioli } from "./acquaioli";
import { decidiRicostruzioneNav } from "./navDecisione";
import { CantieriPonte, PALI_VIA, viaggiCantieri } from "./cantiere_ponte";
import { expandBase, Grid, parseBase } from "../core/base";
import { ETA_REGIA } from "../core/era";
import { loadWorld, saveWorld } from "../core/save";
import { scavaRuscelli, type RuscelliDati } from "../core/ruscelli";
import ruscelliJson from "../../data/terrain/palatino_ruscelli.json";
import { TILE, type AcqueData } from "../core/water";
import { CAUSE, CONTRIBUTI, type Causa, type Contributo } from "../core/terra";
import { CAUSA_TESTO, PARTI_MESE_BOSCO, World } from "../core/world";
import { elencaAbitanti } from "../core/abitanti";
import { firmaMete, meteAbitanti } from "./mete";
import { NOME_CANTIERE } from "../core/cantieri_terra";
import { MotoGreggi, tickTraghetto, type GreggeDaMuovere } from "./greggi_moto";
import { momento, oraDelGiornoNotteVeloce } from "../core/giorno";
import { FIENO_TUTTO_ANNO, type SpecieGregge } from "../core/greggi";
import { MotoLavoro, type PostoConAnimali } from "./animali_lavoro_moto";
import { SPECIE_LAVORO, type SpecieLavoro } from "../core/animali_lavoro";
import { poligonoInCelle } from "../core/poligono";
import { quotaTrasportoTerra } from "../core/cantieri_terra";
import { capienzaEdificio, celleImpronta, impronta } from "../core/edifici";
import acqueJson from "../../data/terrain/palatino_acque.json";
import type { QualeCarovana } from "../core/carovana";
import type { AbitanteInfo, EconomiaInfo, FromWorker, StatoBosco, ToWorker } from "./protocol";
import type * as Nav from "./nav";
import { capanneServono, fattoreNascite, puoDividersi } from "../core/case";
import { MotoFauna } from "./fauna_moto";
import { distanzaSegmenti, schedaPonte } from "../core/ponti";
import type { Passaggio, PassoGreggi } from "../core/chiatte";
import { lineCells } from "../core/works";

export const BASE_ID = "palatino_base_v3", BASE_VECCHIA = "palatino_base_v2";
let ACQUE = acqueJson as AcqueData, baseId = BASE_ID;
/** terreno di partenza: quello di adesso ha colli rilevati e ruscelli; quello vecchio serve solo ai salvataggi fino alla versione 82 */
function preparaBase(id: string, buf: ArrayBuffer): Grid {
  const g = expandBase(parseBase(buf), FINE_CELL_CM);
  if (id === BASE_VECCHIA) { ACQUE = acqueJson as AcqueData; baseId = id; return g; }
  const r = scavaRuscelli(g, acqueJson as AcqueData, ruscelliJson as unknown as RuscelliDati); ACQUE = r.acque; baseId = BASE_ID;
  return r.grid;
}
const FINE_CELL_CM = 200;

const ctx = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };

let grid: Grid | null = null;
let world: World | null = null;
let paused = false;
let last = 0;
let acc = 0;
let stepMsAvg = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let lastStatus = 0;
let lastWater = 0;
let speed = 1;
/** si accompagna la carovana: quota della velocità normale; vale solo mentre cammina (carovana ferma o arrivata = tempo normale) */
let ritmoSegui: number | null = null, qualeSegui: QualeCarovana = "veio";
let tickMsPrima = 100, motoAcc = 0;
const accompagna = (w: World) => { const c = ritmoSegui === null ? null : w.carovanaDi(qualeSegui); return !!c && c.fase !== "sosta"; };
const tickAlSecondo = (w: World) => w.era.tickPerSecondo * (accompagna(w) ? ritmoSegui! : speed);
let waterMsAvg = 0;
let waterMsMax = 0;

// ---- prova di folla (Recast), caricata solo quando serve ----
// zona di 1 km intorno al Palatino, campionata ogni 4 m
const NAV_REGION = { gx0: 685, gy0: 500, cells: 500, step: 2 };
let nav: typeof Nav | null = null;
let navMesh: import("recast-navigation").NavMesh | null = null;
let navStats = { buildMs: 0, tris: 0, tiles: 0 };
let navDirty = false;
let crowd: Nav.CrowdTest | null = null;

async function setCrowd(count: number) {
  if (!world) return;
  if (crowd) { crowd.destroy(); crowd = null; }
  if (count <= 0) { post({ t: "agents", data: new Float32Array(0), count: 0 }); sendCrowdInfo(); return; }
  post({ t: "crowdInfo", count, buildMs: 0, tris: 0, tiles: 0, stepMs: 0, loading: true });
  nav ??= await import("./nav");
  await nav.initNav();
  if (!navMesh || navDirty) {
    navMesh?.destroy();
    const r = nav.buildNavMesh(world.size, world.cellCm, world.height, world.water, NAV_REGION);
    if (!r.navMesh) throw new Error(`navmesh non costruita: ${r.stats.error}`);
    navMesh = r.navMesh; navStats = r.stats; navDirty = false;
  }
  crowd = new nav.CrowdTest(navMesh, count, { x: 370, z: 0 }, 80, 753);
  sendCrowdInfo();
}
// ---- abitanti: folla di tutto il villaggio su una navmesh dell'intera mappa (celle 2 m, campionata ogni 8 m) ----
const NAV_MAPPA = { gx0: 0, gy0: 0, cells: 1499, step: 4 };
let navMappa: import("recast-navigation").NavMesh | null = null;
let navMappaSporca = false;
let navMappaPasso: number | null = null; // economia.passo quando è stata costruita l'ultima navmesh
let navMappaSubito = false; // un ponte è cambiato: si ricostruisce senza aspettare il passo
let popolo: Nav.Popolo | null = null;
let popoloFirma = "";
let popoloCarico = false;
let ultimoAbitanti = 0;

async function avviaPopolo() {
  if (popoloCarico || !world) return;
  popoloCarico = true;
  try {
    nav ??= await import("./nav");
    await nav.initNav();
    costruisciPopolo();
  } finally { popoloCarico = false; }
}

/** ponti aperti in metri di scena, per i percorsi */
function pontiNav(w: World): Nav.PonteNav[] {
  const m = w.cellCm / 100, half = (w.size * m) / 2;
  return (w.ponti?.aperti() ?? []).map((p) => ({ ax: (p.a[0] + 0.5) * m - half, az: half - (p.a[1] + 0.5) * m, bx: (p.b[0] + 0.5) * m - half, bz: half - (p.b[1] + 0.5) * m,
    y: p.pianoCm / 100, largM: p.progetto.larghezzaCm / 100, rampeM: [p.rampeCm[0] / 100, p.rampeCm[1] / 100] }));
}
const cantieriPonte = new CantieriPonte();
let pontiVisti = "", pontiVersione = 0;
function sendPonti(forza = false) {
  const P = world?.ponti; if (!P) return;
  if (P.versione !== pontiVersione) { pontiVersione = P.versione; navMappaSporca = true; navMappaSubito = true; }
  const lista = P.info(); for (const i of lista) { const p = P.lista.find((q) => q.id === i.id)!; if (!p.pila) continue; const v = cantieriPonte.avanza.visto(world!, p), K = Math.floor(v + 1e-9), q = i.parti[K], z = i.parti.some((x) => x.tipo === "zattera");
    let f = Math.floor((v - K) * 30) / 30; if (q?.tipo === "pali" && z) { const N = i.file[q.k].pali; f = v - K < PALI_VIA ? 0.1 : PALI_VIA + ((1 - PALI_VIA) * Math.floor(((v - K - PALI_VIA) / (1 - PALI_VIA)) * N + 1e-6)) / N; } // i pali interi; quello in corso lo disegna la zattera
    i.fatto = i.fatto.map((_, k) => (k < K ? 1 : k > K ? 0 : Math.max(0, Math.min(1, f)))); } // cresce lungo la giornata
  const f = JSON.stringify(lista);
  if (!forza && f === pontiVisti) return;
  pontiVisti = f; post({ t: "ponti", lista });
}
let chiatteViste = "";
/** persone del villaggio che stanno sulla chiatta (le disegna src/render/chiatte.ts, non la folla) */
function traghettatoriDi(w: World, posto: number): number[] { return w.economia ? elencaAbitanti(w.economia).filter((a) => a.posto === posto && a.fase === "traghetto").map((a) => a.id) : []; }
function sendChiatte(forza = false) {
  const w = world, C = w?.chiatte; if (!w || !C) return;
  const e = w.economia, livelloCm = w.waterSim.riverLevel, lista = C.info(e, livelloCm).map((c) => ({ ...c, uomini: traghettatoriDi(w, c.posto) })), diLa = !C.lista.length || !e ? 0 : e.posti.reduce((n, p) => n + (p.extraPonteM ? e.assegnati.reduce((t, a) => t + (a.posto === p.id ? a.n : 0), 0) : 0), 0);
  const f = JSON.stringify([lista, livelloCm, diLa]); if (!forza && f === chiatteViste) return;
  chiatteViste = f; post({ t: "chiatte", lista, livelloCm, diLa });
}
/** la strada nella mappa si calcola una volta per passaggio */
let viaVista: { mondo: World; chiave: string; via: ReturnType<World["viaCarovane"]> } | null = null;
function viaDi(w: World, p: Passaggio) {
  const chiave = `${p.tipo}${p.id}`;
  if (viaVista?.mondo !== w || viaVista.chiave !== chiave) viaVista = { mondo: w, chiave, via: w.viaCarovane(p) };
  return viaVista.via;
}

function costruisciPopolo() {
  const w = world!;
  if (!nav || !w.economia) return;
  const t0 = performance.now();
  const r = nav.buildNavMesh(w.size, w.cellCm, w.height, w.water, NAV_MAPPA, 2, pontiNav(w));
  if (!r.navMesh) throw new Error(`navmesh degli abitanti non costruita: ${r.stats.error}`);
  const partenze = popolo?.posizioni() ?? null;
  popolo?.destroy(); navMappa?.destroy();
  navMappa = r.navMesh; navMappaSporca = false; navMappaSubito = false; navMappaPasso = w.economia.passo;
  const T = w.economia.dati.lavoro.trasporto;
  popolo = new nav.Popolo(navMappa, w.size, w.cellCm / 100, { x: T?.villaggioM[0] ?? 370, z: T?.villaggioM[1] ?? 0 }, 800, partenze);
  popoloFirma = "";
  sincronizzaPopolo(true);
  post({ t: "info", msg: `Abitanti: percorsi pronti in ${Math.round(performance.now() - t0)} ms` });
}

/** dal nucleo alla folla: chi c'è e in quale posto lavora (solo quando cambia) */
function sincronizzaPopolo(forza = false) {
  const w = world, e = w?.economia;
  if (!popolo || !w || !e) return;
  const firma = firmaMete(w);
  if (!forza && firma === popoloFirma) return;
  popoloFirma = firma;
  popolo.sincronizza(meteAbitanti(w));
}

const NOME_FASE: Record<string, string> = { pulizia: "pulisce il campo", aratura2: "ara di traverso", erpicatura: "rompe le zolle", aratura: "ara", semina: "semina", sarchiatura: "sarchia", mietitura: "miete", trebbiatura: "trebbia", taglio: "taglia legna", fienagione: "falcia il fieno", pascolo: "bada al gregge", piantagione: "pianta", cura: "pota e zappa", raccoltaFrutti: "raccoglie", bottega: "lavora in bottega", traghetto: "traghetta", acqua: "porta l'acqua alla cisterna" };
function infoCantiere(w: World, p: import("../core/economy").Posto) {
  const k = w.cantieri.get(p.id), ed = k ? undefined : w.edifici?.edificioDelPosto(p.id);
  const dm = ed && w.edifici ? w.edifici.infoDemol(ed, w.economia) : null;
  if (dm && ed && w.edifici) {
    const nome = w.edifici.dati.edifici[ed.tipo].nome;
    return { nome: `Demolizione di ${dm.campata ? "una campata di " : ""}${nome} — si smonta: ${dm.nome}`, fatto: (dm.nFasi - 1 - dm.fase + dm.quota) / dm.nFasi,
      strato: dm.nFasi - dm.fase, strati: dm.nFasi, restaGiornate: Math.ceil(p.cantiere?.restaGiornate ?? 0), traccia: [], chiusa: true };
  }
  if (ed?.cantiere && w.edifici) {
    const pr = w.edifici.prev.get(ed.id)!, f = pr.fasi[ed.cantiere.fase], nome = w.edifici.dati.edifici[ed.tipo].nome;
    const fatte = pr.fasi.slice(0, ed.cantiere.fase).reduce((s, q) => s + q.giornate, 0) + ed.cantiere.giornateFase;
    const fermo = w.edifici.fermo.get(ed.id) ?? [];
    return { nome: `${nome}${f ? ` — ${f.nome}` : ""}${fermo.length ? ` (fermo: ${fermo.join(", ")})` : ""}`, fatto: fatte / Math.max(1e-9, pr.giornateTotali),
      strato: ed.cantiere.fase + 1, strati: pr.fasi.length, restaGiornate: Math.ceil(p.cantiere?.restaGiornate ?? 0),
      traccia: (p.zona ?? []).map(([x, y]) => [x, y] as [number, number]), chiusa: true };
  }
  const ponte = k ? undefined : w.ponti?.delPosto(p.id);
  if (ponte) {
    const i = w.ponti!.info().find((q) => q.id === ponte.id)!, pr = w.ponti!.prev.get(ponte.id)!, s = ponte.cantiere!;
    return { nome: `${i.nome}, ${Math.round(i.lunghezzaCm / 100)} m — ${i.fase}${i.fermo.length ? ` (fermo: ${i.fermo.join(", ")})` : ""}`,
      fatto: (pr.fasi.slice(0, s.fase).reduce((t, f) => t + f.giornate, 0) + s.giornateFase) / pr.giornateTotali, strato: s.fase + 1, strati: pr.fasi.length,
      restaGiornate: Math.ceil(pr.fasi.slice(s.fase).reduce((t, f) => t + f.giornate, 0) - s.giornateFase), traccia: [ponte.a, ponte.b], chiusa: false };
  }
  const ch = k ? null : w.chiatte?.cantiereDi(p.id);
  if (ch) {
    const { pr, s, c } = ch, fermo = w.chiatte!.fermo.get(c.id) ?? [], nome = w.chiatte!.barca(ch.tipo).nome;
    return { nome: `${nome[0].toUpperCase()}${nome.slice(1)} — ${pr.fasi[s.fase].nome}${fermo.length ? ` (fermo: ${fermo.join(", ")})` : ""}`, fatto: (pr.fasi.slice(0, s.fase).reduce((t, f) => t + f.giornate, 0) + s.giornateFase) / pr.giornateTotali,
      strato: s.fase + 1, strati: pr.fasi.length, restaGiornate: Math.ceil(p.cantiere?.restaGiornate ?? 0), traccia: [c.a, c.b], chiusa: false };
  }
  return { nome: k ? NOME_CANTIERE[k.tipo] ?? k.tipo : "Cantiere", fatto: k ? k.fatte / Math.max(1, k.celle.length * k.strati) : 1, strato: k ? Math.min(k.strati, Math.floor(k.fatte / Math.max(1, k.celle.length)) + 1) : 0, strati: k?.strati ?? 0,
    restaGiornate: Math.ceil(p.cantiere?.restaGiornate ?? 0), traccia: k ? k.traccia.map(([x, y]) => [x, y] as [number, number]) : [],
    chiusa: !!k && (k.tipo === "scava" || k.tipo === "alza" || k.tipo === "rivesti") };
}
/** chi guida oggi il cantiere (solo edifici e ponti) e quanto ne sa in media chi ci lavora */
function guidaCantiere(w: World, p: import("../core/economy").Posto): { guida?: string; esperienza?: number } {
  const e = w.economia!, m = e.mestiereDi(p), v = e.esperienzaSquadra(p.id, m);
  return e.cantiereGuidato?.(p.id) ? { guida: m, ...(v !== null ? { esperienza: Math.round(v) } : {}) } : {};
}
function nomePosto(p: import("../core/economy").Posto): string {
  if (p.tipo === "cantiere") return `Cantiere: ${infoCantiere(world!, p).nome} (n. ${p.id})`;
  if (p.tipo === "bottega") return `${world!.era.mestieri?.mestieri[p.mestiere!]?.nome ?? "Bottega"} (n. ${p.id})`;
  if (p.tipo === "traghetto") return `Traghetto (n. ${p.id})`;
  if (p.tipo === "acqua") return `Acquaioli della cisterna ${p.edificio} (n. ${p.id})`;
  const n = p.tipo === "campo" ? `Campo di ${p.coltura}` : p.tipo === "pascolo" ? "Pascolo" : p.tipo === "fieno" ? "Prato da fieno" : p.tipo === "coltura" ? (p.pianta === "olivo" ? "Oliveto" : "Vigna") : p.disbosca ? (p.debbio ? "Debbio" : "Disboscamento") : "Taglio del bosco";
  return `${n} (n. ${p.id})`;
}
function infoAbitante(id: number): AbitanteInfo | null {
  const e = world?.economia;
  if (!e) return null;
  const a = elencaAbitanti(e).find((q) => q.id === id);
  if (!a) return null;
  const f = e.famiglie.find((q) => q.id === a.famiglia)!;
  const p = a.posto > 0 ? e.posti.find((q) => q.id === a.posto) : undefined;
  const mestiere = p ? e.mestiereDi(p) : null;
  return { id, tipo: a.tipo, famiglia: f.id, famigliaPersone: f.uomini + f.donne + f.anziani + f.bambini,
    posto: p ? p.id : 0, postoNome: p ? nomePosto(p) : "", fase: a.fase ? NOME_FASE[a.fase] ?? a.fase : null,
    diretto: a.diretto, alVillaggio: a.diretto && a.posto === 0,
    mestiere, esperienza: mestiere ? Math.round(e.esperienzaDi(f, mestiere)) : null, adulto: a.tipo <= 1,
    posti: e.posti.filter((q) => !q.finito).map((q) => ({ id: q.id, nome: nomePosto(q), zona: !!q.zona })) };
}

/** ponte o barca fra il pascolo e il riparo, se stanno su due rive diverse; aCorsa = capi di quella specie in una corsa */
function passoGregge(w: World, passi: PassoGreggi[], sp: SpecieGregge, da: [number, number], a: [number, number]): (PassoGreggi & { aCorsa: number }) | null {
  const r1 = w.rivaDi(da), r2 = w.rivaDi(a); if (!r1 || !r2 || r1 === r2) return null;
  const p = passi.find((q) => { const x = w.rivaDi(q.a), y = w.rivaDi(q.b); return (x === r1 && y === r2) || (x === r2 && y === r1); });
  return p ? { ...p, aCorsa: sp === "bue" || sp === "asino" || sp === "cavallo" ? p.grandi : p.capi } : null;
}
/** riparo notturno di un gregge (World.ripariGreggi): edificio sulla cella del recinto, distanza dal centro del pascolo */
function riparoGregge(w: World, g: { recinto: [number, number]; zona: [number, number][] | null; specie: SpecieGregge; adulti: number; giovani: number }): { riparo: string | null; riparoM: number; passa: { ponte: boolean; capi: number; corse: number } | null } {
  const ed = w.edifici?.lista.find((b) => !b.cantiere && b.x === g.recinto[0] && b.y === g.recinto[1]);
  let cx = g.recinto[0], cy = g.recinto[1];
  if (g.zona?.length) { cx = g.zona.reduce((a, v) => a + v[0], 0) / g.zona.length; cy = g.zona.reduce((a, v) => a + v[1], 0) / g.zona.length; }
  const p = g.zona?.length ? passoGregge(w, w.passiGreggi(), g.specie, [Math.round(cx), Math.round(cy)], g.recinto) : null;
  return { passa: p && { ponte: p.ponte, capi: p.ponte ? 0 : p.aCorsa, corse: p.ponte ? 0 : Math.ceil((g.adulti + g.giovani) / Math.max(1, p.aCorsa)) }, riparo: ed ? w.edifici!.dati.edifici[ed.tipo].nome : null, riparoM: Math.round(Math.hypot(g.recinto[0] - cx, g.recinto[1] - cy) * w.cellCm / 100) };
}
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
/** una riga per la scheda: nascite, età adulta, fieno (dati di data/greggi; regole di greggi.ts) */
function allevamentoGregge(w: World, g: { specie: SpecieGregge; adulti: number }): string {
  const s = w.greggi!.dati.specie[g.specie], m = s.nascite.mesi, L = w.greggi!.dati.estateLibera;
  const quando = m.length ? `nascono tra ${MESI[m[0]]} e ${MESI[m[m.length - 1]]}` : "non nascono";
  const anni = s.mesiDaGiovane % 12 === 0 ? `${s.mesiDaGiovane / 12} anni` : `${s.mesiDaGiovane} mesi`;
  const piccoli = g.specie === "cavallo" ? "puledri" : g.specie === "bue" ? "vitelli" : g.specie === "asino" ? "asinelli" : "piccoli";
  return `I ${piccoli} ${quando} e diventano adulti a ${anni}.` + (g.adulti < 2 ? " Con meno di 2 adulti non ne nasce nessuno." : "") +
    (g.specie === "cavallo" ? " Hanno il fieno prima di tutti, e dall'autunno se ne tiene da parte per loro fino a febbraio." : FIENO_TUTTO_ANNO.includes(g.specie) ? " Hanno il fieno dopo i cavalli e prima degli altri, se l'erba non basta." : " Il fieno lo hanno d'inverno, dopo cavalli, buoi e asini.") +
    (L?.mesi.length ? ` Da ${MESI[L.mesi[0]]} a ${MESI[L.mesi[L.mesi.length - 1]]} mangiano anche fuori: al pascolo chiedono solo il ${Math.round(L.quotaPascolo * 100)}% del bisogno.` : "");
}
/** dalla sera all'alba le greggi stanno nel recinto (rientro compreso: i pastori le riportano prima del buio) */
function notteGreggi(w: World): boolean { const m = w.momentoDelGiorno(); return !!m && m.momento !== "giorno" && m.momento !== "alba"; }
// greggi: il nucleo tiene i conteggi, qui si muovono i singoli capi solo per il disegno (niente salvataggio né impronta)
/** tick che mancano al rientro della sera (Infinity = è già sera, o l'era non ha le ore) */
let rientro = { giorno: -1, tick: 0 };
function ticksAlRientro(w: World): number {
  const D = w.era.case?.giorno, [ora, T] = w.giornata(); if (!D || !T) return Infinity;
  const giorno = w.calendar().giorno;
  if (rientro.giorno !== giorno) { let t = 0; while (t < T) { const m = momento(oraDelGiornoNotteVeloce(t, T, giorno, D), giorno, D); if (m === "rientro" || m === "sera") break; t += 5; } rientro = { giorno, tick: t }; }
  const m = rientro.tick - ora; return m > 0 ? m : Infinity;
}
let moto: MotoGreggi | null = null, firmaGreggi = "", tickGreggi = 0;
const celleZonaGreggi = new Map<string, Int32Array>();
function aggiornaGreggi(forza = false) {
  const w = world, G = w?.greggi;
  if (!w || !G) { moto = null; return; }
  if (!moto || forza) { moto = new MotoGreggi(w.size, w.cellCm / 100, G.dati.specie, (c) => w.rivaDi(c)); firmaGreggi = ""; }
  // gli animali al lavoro escono dal gregge (il primo della loro specie) e si muovono con il loro posto
  const alLavoro = new Map<number, number>();
  if (w.animali) for (const sp of SPECIE_LAVORO) { const g = G.greggi.find((q) => q.specie === sp); if (g) alLavoro.set(g.id, w.animali.alLavoro(sp)); }
  const passi = w.passiGreggi(); moto.impostaPassi(passi);
  const firma = JSON.stringify([passi.map((p) => [p.chiave, p.capi, p.grandi]), G.greggi.map((g) => [g.id, g.adulti + g.giovani - (alLavoro.get(g.id) ?? 0), g.alPascolo, g.zona, g.recinto, g.acquaM])]);
  aggiornaLavoro(forza);
  if (firma !== firmaGreggi) {
    firmaGreggi = firma;
    const lista: GreggeDaMuovere[] = G.greggi.map((g) => {
      const k = g.zona ? JSON.stringify(g.zona) : "";
      let celle = k ? celleZonaGreggi.get(k) ?? null : null;
      if (k && !celle) { celle = poligonoInCelle(g.zona!, w.size); celleZonaGreggi.set(k, celle); }
      const capi = Math.max(0, g.adulti + g.giovani - (alLavoro.get(g.id) ?? 0));
      // chi pasce oltre il fiume e dorme di qua parte prima: le barche devono finire prima del buio
      const p = celle?.length ? passoGregge(w, passi, g.specie, [celle[celle.length >> 1] % w.size, Math.floor(celle[celle.length >> 1] / w.size)], g.recinto) : null;
      const anticipo = p && !p.ponte ? Math.min(600, tickTraghetto(capi, p.aCorsa, p.tick)) : 0;
      return { id: g.id, specie: g.specie, anticipo, capi, celleZona: celle, recinto: g.recinto, alPascolo: g.alPascolo, acqua: g.alPascolo ? w.acquaGregge(g)?.cella : undefined };
    });
    const prima = !moto.stato().n;
    moto.imposta(lista);
    if (prima) for (let t = 0; t < 400; t++) moto.tick(); // già sparsi al pascolo quando si apre la pagina
  }
}
// buoi, asini e cavalli al lavoro: posizione e gesto (ara, traina, basto) per il disegno, ogni 10 tick con le greggi
let motoLavoro: MotoLavoro | null = null, firmaLavoro = "";
function aggiornaLavoro(forza = false) {
  const w = world, A = w?.animali, e = w?.economia, G = w?.greggi;
  if (!w || !A || !e || !G) { motoLavoro = null; return; }
  const m = w.cellCm / 100, half = (w.size * m) / 2, T = e.dati.lavoro.trasporto;
  const vx = T ? (T.villaggioM[0] + half) / m : w.size / 2, vy = T ? (half - T.villaggioM[1]) / m : w.size / 2;
  if (!motoLavoro || forza) {
    const primo: Partial<Record<SpecieLavoro, number>> = {};
    for (const sp of SPECIE_LAVORO) { const g = G.greggi.find((q) => q.specie === sp); if (g) primo[sp] = g.id; }
    motoLavoro = new MotoLavoro(m, primo, [vx, vy - 25 / m]); // catasta 25 m a nord, come per la legna a spalla
    firmaLavoro = "";
  }
  const posti: PostoConAnimali[] = [];
  const box = (z: [number, number][]): [number, number, number, number] => {
    const xs = z.map((v) => v[0]), ys = z.map((v) => v[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  for (const [id, squadra] of [...A.assegnati].sort((a, b) => a[0] - b[0])) {
    if (id < 0) {
      // animali dell'aia: vanno e tornano tra il campo che sta portando i covoni e l'aia
      const ed = w.edifici?.lista.find((b) => b.id === -id); if (!ed || !w.edifici) continue;
      const im = impronta(w.edifici.dati.edifici[ed.tipo], ed.x, ed.y, ed.rot), centro: [number, number] = [im.x0 + im.w / 2, im.y0 + im.h / 2];
      const campo = e.posti.find((q) => q.tipo === "campo" && q.zona?.length && q.covoniKg > 0 && e.aiaDelPosto.get(q.id)?.aia === -id
        && e.fasi.some((f) => f.posto === q.id && f.fase === "trebbiatura"));
      posti.push(campo ? { posto: id, lavoro: "trasporto", riquadro: box(campo.zona!), squadra: { ...squadra }, meta: centro }
        : { posto: id, lavoro: null, riquadro: [im.x0 - 4, im.y0 - 4, im.x0 + im.w + 4, im.y0 + im.h + 4], squadra: { ...squadra } });
      continue;
    }
    const p = e.posti.find((q) => q.id === id); if (!p || p.tipo === "acqua") continue; // gli animali dell'acqua li muove acquaioli.ts
    const fase = e.fasi.find((f) => f.posto === id)?.fase ?? null;
    let riquadro: [number, number, number, number] = [vx + 10, vy + 10, vx + 20, vy + 20];
    if (p.zona?.length) riquadro = box(p.zona);
    const kt = w.cantieri.get(id);
    if (kt && kt.celle.length) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const i of kt.celle) { const x = i % w.size, y = (i / w.size) | 0; a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
      riquadro = [a, b, c, d];
    }
    if (p.tipo === "cantiere") {
      // cantiere: portano i materiali raccolti intorno (dal lato del villaggio) fino al cantiere
      const fermo = !p.cantiere || p.cantiere.restaGiornate <= 0;
      const cx = (riquadro[0] + riquadro[2]) / 2, cy = (riquadro[1] + riquadro[3]) / 2, d = Math.hypot(vx - cx, vy - cy) || 1, r = Math.min(d, (kt ? e.dati.lavoro.cantieri?.distanzaTerraM ?? 60 : 300) / m);
      const sx = cx + ((vx - cx) / d) * r, sy = cy + ((vy - cy) / d) * r;
      posti.push(fermo ? { posto: id, lavoro: null, riquadro, squadra: { ...squadra } }
        : { posto: id, lavoro: "trasporto", riquadro: [sx - 3, sy - 3, sx + 3, sy + 3], squadra: { ...squadra }, meta: [cx, cy] });
      continue;
    }
    const lavoro = fase === "aratura" ? "aratura" : fase === "taglio" && !(p.disbosca && p.debbio) && p.distanzaM > 0 ? "trasporto" : null;
    posti.push({ posto: id, lavoro, riquadro, squadra: { ...squadra } });
  }
  const firma = JSON.stringify(posti);
  if (firma !== firmaLavoro) { firmaLavoro = firma; motoLavoro.imposta(posti); }
}
function sendLavoro() {
  if (!motoLavoro) return;
  post({ t: "animaliLavoro", lista: motoLavoro.stato() });
}
// campi a celle da 10 m (piano "Campi visibili"): stato di ogni cella e covoni, mandato quando cambia il lavoro
let firmaCampi = "";
function sendCampi(forza = false) {
  const w = world, e = w?.economia;
  if (!w || !e) return;
  const campi = e.posti.filter((p) => p.tipo === "campo" && p.zona);
  const f = JSON.stringify(campi.map((p) => [p.id, p.ettari, p.pulitoHa, p.aratoHa, p.arato2Ha, p.erpicatoHa, p.seminatoHa, p.sarchiatoHa, p.raccoltoHa, p.covoniKg, p.stoppie, p.zona!.length]));
  if (!forza && f === firmaCampi) return;
  firmaCampi = f;
  const lista: import("./protocol").CampoCelle[] = [];
  const buf: ArrayBuffer[] = [];
  for (const p of campi) {
    const s = w.statoCampo(p); if (!s) continue;
    lista.push({ posto: p.id, coltura: p.coltura!, fase: e.fasi.find((q) => q.posto === p.id)?.fase ?? null, x0: s.x0, y0: s.y0, w: s.w, h: s.h, cellaM: (s.k * w.cellCm) / 100, stati: s.stati, covoniKg: s.covoniKg });
    buf.push(s.stati.buffer as ArrayBuffer, s.covoniKg.buffer as ArrayBuffer);
  }
  post({ t: "campi", lista }, buf);
}

// fauna selvatica: il nucleo tiene i conteggi per zona; qui si muove un campione vicino a dove si guarda (solo disegno)
const FAUNA_CAMPIONE = 80, FAUNA_RAGGIO_M = 450;
let motoFauna: MotoFauna | null = null, firmaFauna = "", tickFauna = 0;
let vista: { x: number; y: number } | null = null; // celle: punto guardato dalla telecamera
function aggiornaFauna(forza = false) {
  const w = world, F = w?.fauna;
  if (!w || !F) { motoFauna = null; return; }
  if (!motoFauna || forza) { motoFauna = new MotoFauna(w.size, w.cellCm / 100, F.dati); firmaFauna = ""; }
  const m = w.cellCm / 100, c = vista ?? { x: w.size / 2, y: w.size / 2 };
  const firma = `${w.faunaMese}:${Math.round(c.x / 50)}:${Math.round(c.y / 50)}`;
  if (firma === firmaFauna) return;
  firmaFauna = firma;
  const r = FAUNA_RAGGIO_M / m, camp = F.campione(c.x, c.y, r, FAUNA_CAMPIONE, w.terrenoFauna());
  // il branco di lupi (quando passa) sul bordo della mappa più vicino al punto guardato, se è nel raggio
  let lupi: { x: number; y: number; n: number } | null = null;
  if (F.lupiPresenti) {
    const S = w.size, d = [c.x, S - 1 - c.x, c.y, S - 1 - c.y], k = d.indexOf(Math.min(...d)), bordo = 20;
    const p = k === 0 ? { x: bordo, y: c.y } : k === 1 ? { x: S - 1 - bordo, y: c.y } : k === 2 ? { x: c.x, y: bordo } : { x: c.x, y: S - 1 - bordo };
    if (Math.hypot(p.x - c.x, p.y - c.y) < r) lupi = { ...p, n: F.dati.lupi.branco };
  }
  const prima = !motoFauna.stato().n;
  motoFauna.imposta(camp, lupi);
  if (prima) for (let t = 0; t < 200; t++) motoFauna.tick({ n: 0, x: new Float32Array(0), y: new Float32Array(0) });
}
function tickFaunaMoto() {
  const w = world;
  if (!w || !motoFauna) return;
  // chi cammina nel mondo fa scappare la selvaggina: posizioni degli abitanti in celle
  let persone = { n: 0, x: new Float32Array(0), y: new Float32Array(0) };
  if (popolo && tickFauna % 5 === 0) {
    const s = popolo.istantanea(), m = w.cellCm / 100, half = (w.size * m) / 2;
    persone = { n: s.n, x: new Float32Array(s.n), y: new Float32Array(s.n) };
    for (let i = 0; i < s.n; i++) { persone.x[i] = (s.xz[i * 2] + half) / m; persone.y[i] = (half - s.xz[i * 2 + 1]) / m; }
    ultimePersone = persone;
  } else persone = ultimePersone;
  motoFauna.tick(persone);
  if (++tickFauna % 10 === 0) { aggiornaFauna(); const stato = motoFauna.stato(); post({ t: "fauna", stato }, [stato.specie.buffer, stato.x.buffer, stato.y.buffer, stato.dir.buffer, stato.azione.buffer]); }
}
let ultimePersone = { n: 0, x: new Float32Array(0), y: new Float32Array(0) };

function sendGreggi() {
  sendLavoro();
  if (!moto) return;
  const stato = moto.stato();
  post({ t: "greggi", stato }, [stato.specie.buffer, stato.x.buffer, stato.y.buffer, stato.dir.buffer, stato.azione.buffer]);
}

let firmaEdifici = "";
function sendEdifici(forza = false) {
  if (!world?.edifici) return;
  const lista = world.edifici.info(world.economia);
  dettagliCase(world, lista);
  const scale = world.edifici.scale(world.mondoEdifici()); for (const q of lista) { const s = scale.get(q.id); if (s) q.scala = s; }
  dettagliMagazzini(world, lista);
  dettagliMercato(world, lista);
  dettagliAcqua(world, lista);
  const f = JSON.stringify(lista);
  if (!forza && f === firmaEdifici) return;
  firmaEdifici = f;
  post({ t: "edifici", lista });
  sendFuochi();
}

/**
 * Cosa c'è dentro ogni magazzino (richiesta utente 2026-12-22). Le scorte comuni sono un monte unico nel nucleo:
 * si riempiono prima gli edifici, poi il granaio di partenza o la catasta all'aperto, e ogni edificio ne tiene
 * la parte della sua capienza (granai: cibo comune e semente; legnaie: legna al coperto; fienili: fieno; stalle: buoi).
 */
function dettagliMagazzini(w: World, lista: import("../core/edifici_mondo").EdificioInfo[]) {
  const e = w.economia, E = w.edifici;
  if (!e || !E) return;
  const cap = new Map(E.lista.map((ed) => [ed.id, capienzaEdificio(E.dati, ed)]));
  const tot = { cibo: 0, legna: 0, fieno: 0, buoi: 0 };
  for (const c of cap.values()) { tot.cibo += c.ciboKg; tot.legna += c.legnaKg; tot.fieno += c.fienoKg; tot.buoi += c.capiBovini; }
  let buoi = 0; for (const g of w.greggi?.greggi ?? []) if (g.specie === "bue") buoi += g.adulti;
  const dentro = {
    cibo: Math.min(tot.cibo, e.granaio.farro + e.granaio.fave + e.semente.farro + e.semente.fave),
    legna: e.legnaComune().coperta, fieno: Math.min(tot.fieno, e.fienoKg), buoi: Math.min(tot.buoi, buoi),
  };
  const parte = (q: number, c: number, t: number) => (t > 0 ? Math.round((q * c) / t) : 0);
  for (const ed of lista) {
    const c = cap.get(ed.id);
    if (!c || ed.cant || ed.demolizione) continue;
    const r: { voce: string; qta: number; cap: number; unita: "kg" | "capi" }[] = [];
    if (c.ciboKg) r.push({ voce: "cibo (farro e fave, semente compresa)", qta: parte(dentro.cibo, c.ciboKg, tot.cibo), cap: c.ciboKg, unita: "kg" });
    if (c.legnaKg) r.push({ voce: "legna", qta: parte(dentro.legna, c.legnaKg, tot.legna), cap: c.legnaKg, unita: "kg" });
    if (c.fienoKg) r.push({ voce: "fieno", qta: parte(dentro.fieno, c.fienoKg, tot.fieno), cap: c.fienoKg, unita: "kg" });
    if (c.capiBovini) r.push({ voce: "buoi al riparo", qta: Math.floor((dentro.buoi * c.capiBovini) / Math.max(1, tot.buoi)), cap: c.capiBovini, unita: "capi" });
    if (r.length) ed.contenuto = r;
  }
}

/** comandi rifiutati dal nucleo (registro): al giocatore come avviso, così sa perché non è successo niente */
let registroVisto = 0;
/** fulmini del giorno in corso; null = da rileggere (partita nuova o caricata) */
let fulminiOggi: import("../core/pioggia").Fulmine[] | null = null;
function sendAvvisi() {
  const R = world?.registro;
  if (!R) return;
  for (; registroVisto < R.length; registroVisto++) if (/^piano del ponte|^ponte: (il piano|questo|sta passando)|^mercanti in viaggio|rifiutat|^cisterna |vasca |di sete|^acqua cattiva|vietato berci|si può bere|nel bosco:|disboscamento finito|barca nuova possibile|zona ridisegnata|se ne va|terra assegnata/.test(R[registroVisto].testo)) post({ t: "avviso", testo: R[registroVisto].testo });
}

/** falò e fiaccole per il disegno della luce di notte (thread animali): solo quando cambiano */
let firmaFuochi = "";
function sendFuochi() {
  if (!world?.edifici) return;
  const lista = world.edifici.luci(world.cellCm / 100);
  const f = JSON.stringify(lista);
  if (f === firmaFuochi) return;
  firmaFuochi = f;
  post({ t: "fuochi", lista });
}

/** "12 kg di farro, 3 cesti": solo le quantità che si vedono */
function elencoMerci(w: World, o: Record<string, number>): string {
  const M = w.era.mestieri?.merci ?? {}, nome = (m: string) => (m === "fave" ? "fave" : (M[m]?.nome ?? m).replace(/ \(.*\)/, ""));
  return Object.entries(o).filter(([, q]) => q >= 0.1).map(([m, q]) => `${(q < 10 ? Math.round(q * 10) / 10 : Math.round(q)).toLocaleString("it-IT")}${m === "latte" ? " litri di" : m === "calzari" ? " paia di" : M[m]?.unita === "pezzi" ? "" : " kg di"} ${nome(m)}`).join(", ");
}
/** scheda della capanna (richiesta utente 2026-12-15 "le case devono dare informazioni se cliccate") */
function dettagliCase(w: World, lista: import("../core/edifici_mondo").EdificioInfo[]) {
  const e = w.economia, D = w.era.case, E = w.edifici;
  if (!e || !D || !E) return;
  const punti = new Map(w.puntiAcqua().map((p) => [p.chiave, p])), mese = w.meseAnno(), legnaGiorno = e.dati.legnaKgFamigliaGiorno[mese] ?? 0;
  for (const ed of lista) {
    const h = ed.casa;
    if (!h) continue;
    const f = e.famiglie.find((q) => q.id === h.famiglia);
    if (!f) continue;
    const kcal = e.kcalFamiglia(f), cibo = f.scorte.farro * e.dati.kcalKg.farro + f.scorte.fave * e.dati.kcalKg.fave;
    h.dispensa = { farro: Math.round(f.scorte.farro), fave: Math.round(f.scorte.fave), legna: Math.round(f.scorte.legna) };
    h.giorniCibo = kcal > 0 ? Math.floor(cibo / kcal) : 0;
    const acq = e.acqua?.famiglie.get(f.id), casa = e.case.get(f.id);
    if (acq && casa) { const p = acq.prese[0] && punti.get(acq.prese[0].chiave), V = e.dati.lavoro.trasporto;
      h.acqua = { nome: p?.nome ?? "", m: Math.round((p?.strada(casa)?.m ?? 0) * (V?.fattorePercorso ?? 1)), litri: acq.prese.reduce((t, q) => t + q.litri, 0), ore: deci(acq.ore), copertura: acq.copertura, giorniSenza: acq.giorniSenza, ...bonta(w, p, casa), male: Math.round((acq.male ?? 0) * w.era.acquaBere!.sporca.malattia.malusLavoro * 100), chiave: p?.chiave ?? "" }; }
    const T = e.terra, conto = T?.conti.get(f.id);
    if (T) { h.terraHa = Math.round(T.terraDi(f.id) / 100) / 100; h.malcontento = Math.round(conto?.malcontento ?? 0); h.giornate = Math.round(conto?.giornate ?? 0); h.dovute = T.giornateDovute(f);
      const k = conto && T.causaPrincipale(conto); h.causa = k ? CAUSA_TESTO[k] : null; }
    const MK = e.mercato, cm = MK?.case.get(f.id);
    if (MK && cm) {
      const lotto = E.lista.find((q) => q.id === ed.id)?.lotto, v = (o: Record<string, number>) => elencoMerci(w, o);
      h.orto = { m2: lotto ? Math.round(lotto[2] * lotto[3] * (w.cellCm / 100) ** 2) : 0, prodotto: cm.prodotto, prodotti: Object.entries(MK.dati.orto.prodotti).map(([id, p]) => ({ id, nome: p.nome, ...(id !== cm.prodotto && MK.postiLiberi(id, w.era.annoInizio + Math.floor(w.giorniPassati() / 365), e.famiglie.length) <= 0 ? { pieno: true } : {}) })) };
      h.beni = v(cm.beni); h.paga = v(cm.paga); h.preso = v(cm.preso); h.dato = v(cm.dato); h.tenore = Math.round(cm.tenore); h.livello = MK.livello(cm.tenore);
    }
    h.giorniLegna = legnaGiorno > 0 ? Math.floor(f.scorte.legna / legnaGiorno) : 999;
    h.lavoro = e.assegnati.filter((a) => a.famiglia === f.id && a.n > 0).map((a) => {
      const p = e.posti.find((q) => q.id === a.posto);
      return { nome: p ? nomePosto(p) : `posto ${a.posto}`, n: a.n, m: p ? Math.round(e.distanzaDa(p, f.id)) : 0 };
    });
    h.stato = E.lista.find((q) => q.id === ed.id)?.stato ?? 1;
    const persone = f.uomini + f.donne + f.anziani + f.bambini;
    h.crescita = puoDividersi(f as unknown as Parameters<typeof puoDividersi>[0], h.personeMax, D) ? "dividersi" : fattoreNascite(persone, h.personeMax, D) < 1 ? "piena" : "spazio";
  }
}

/** scheda e banchi del mercato comune: la merce che c'è davvero (mercato.ts), una voce per merce, la più di valore prima */
function dettagliMercato(w: World, lista: import("../core/edifici_mondo").EdificioInfo[]) {
  const MK = w.economia?.mercato, M = MK && w.mercatoComune(); if (!MK) return;
  for (const ed of lista) {
    if (ed.cant || !w.edifici!.dati.edifici[ed.tipo]?.funzione.banchi) continue;
    const inUso = M?.id === ed.id, per = new Map<string, { q: number; famiglie: number; tesoro: boolean }>();
    if (inUso) for (const [fam, b] of MK.banchi) for (const [m, q] of Object.entries(b)) { const v = per.get(m) ?? { q: 0, famiglie: 0, tesoro: false }; v.q += q; if (fam) v.famiglie++; else v.tesoro = true; per.set(m, v); }
    ed.mercato = { inUso, fase: inUso ? MK.fase : "", portano: inUso ? [...MK.banchi.keys()].filter((f) => f > 0).length : 0, giorni: Math.round(365 / w.economia!.dati.passiPerAnno), ultimo: inUso ? elencoMerci(w, MK.ultimo) : "",
      banchi: [...per].filter(([, v]) => v.q >= 0.1).sort((a, b) => b[1].q * MK.valore(b[0]) - a[1].q * MK.valore(a[0])).map(([m, v]) => ({ merce: m, nome: elencoMerci(w, { [m]: v.q }), q: Math.round(v.q * 10) / 10, famiglie: v.famiglie, tesoro: v.tesoro })) };
  }
}

type Toccato = { kind: "edificio" | "posto" | "gregge" | "quartiere" | "ponte"; id: number };
/** cosa c'è nella cella toccata: prima un edificio (anche in cantiere), poi il cantiere di un'opera di terra,
 *  poi la zona di un posto di lavoro, poi un pascolo. Con le celle da evidenziare (DECISO utente 2026-12-15). */
function toccato(x: number, y: number): null | (Toccato & { celle: () => Int32Array }) {
  const w = world; if (!w || x < 0 || y < 0 || x >= w.size || y >= w.size) return null;
  const S = w.size, i = y * S + x, ed = w.edifici?.cella[i] ?? 0;
  if (ed > 0 && w.edifici) {
    const E = w.edifici, b = E.lista.find((q) => q.id === ed)!;
    return { kind: "edificio", id: ed, celle: () => Int32Array.from(celleImpronta(impronta(E.dati.edifici[b.tipo], b.x, b.y, b.rot, (b.campate ?? 0) + (b.campataCantiere ? 1 : 0)), S)) };
  }
  const ponte = w.ponti?.vicino(x, y, w.cellCm / 100);
  if (ponte) {
    const pid = w.ponti!.posto.get(ponte.id), celle = () => Int32Array.from(lineCells([ponte.a, ponte.b], S));
    return pid !== undefined ? { kind: "posto", id: pid, celle } : { kind: "ponte", id: ponte.id, celle };
  }
  const cm = w.cellCm / 100, ch = w.chiatte?.lista.find((c) => distanzaSegmenti([x, y], [x, y], c.a, c.b) * cm <= 6);
  if (ch) return { kind: "posto", id: ch.posto, celle: () => Int32Array.from(lineCells([ch.a, ch.b], S)) };
  for (const [pid, k] of w.cantieri) if (k.celle.includes(i)) return { kind: "posto", id: pid, celle: () => k.celle.slice() };
  const dentro = (z: [number, number][]) => {
    const xs = z.map((v) => v[0]), ys = z.map((v) => v[1]);
    return !(x < Math.min(...xs) || x > Math.max(...xs) || y < Math.min(...ys) || y > Math.max(...ys)) && poligonoInCelle(z, S).includes(i);
  };
  const e = w.economia;
  // i posti più in alto nella lista sono quelli disegnati per ultimi: vincono se le zone si sovrappongono
  if (e) for (const p of [...e.posti].reverse()) {
    if (!p.zona?.length || p.tipo === "cantiere") continue;
    if (dentro(p.zona)) { const z = p.zona; return { kind: "posto", id: p.id, celle: () => poligonoInCelle(z, S) }; }
  }
  for (const g of w.greggi?.greggi ?? []) if (g.zona && dentro(g.zona)) { const z = g.zona; return { kind: "gregge", id: g.id, celle: () => poligonoInCelle(z, S) }; }
  for (const q of [...w.quartieri].reverse()) if (dentro(q.zona)) { const z = q.zona; return { kind: "quartiere", id: q.id, celle: () => poligonoInCelle(z, S) }; }
  return null;
}
/** ultima zona mandata da evidenziare: le celle si rimandano solo se cambia */
let ultimaEvid = "";

// produzioni: passi, piazzali e viaggi letti dal nucleo (officine.ts); si mandano solo quando cambiano
let firmaOfficine = "", ultimeOfficine = 0;
function sendOfficine(now: number, forza = false) {
  const w = world; if (!w || (!forza && now - ultimeOfficine < 700)) return;
  ultimeOfficine = now;
  const lista = officine(w), f = JSON.stringify(lista, (k, v) => (k === "q" ? Math.round(v * 24) : v));
  if (!forza && f === firmaOfficine) return;
  firmaOfficine = f; post({ t: "officine", lista });
}
let zattereViste = false, paloVisto = "", viaggiOra: ReturnType<typeof trasporti> = [];
/** merci in viaggio, comprese quelle per i piazzali dei ponti */
function inViaggio(w: World) { const V = trasporti(w); V.push(...viaggiCantieri(w, new Set(V.map((v) => v.persona)))); V.push(...acquaioli(w)); return V; }
/** chi porta le merci esce dalla folla: cammina sulla strada del suo viaggio */
function conPortatori(w: World, s: Omit<ReturnType<Nav.Popolo["istantanea"]>, "su">) {
  viaggiOra = inViaggio(w); const V = viaggiOra.filter((v) => !v.bestia);
  if (!V.length) return s;
  const via = new Set(V.map((v) => v.persona)), m = w.cellCm / 100, half = (w.size * m) / 2, tieni: number[] = [];
  for (let i = 0; i < s.n; i++) if (!via.has(s.id[i])) tieni.push(i);
  const n = tieni.length + V.length, o = { n, id: new Uint32Array(n), xz: new Float32Array(n * 2), y: new Float32Array(n).fill(NaN), stato: new Uint8Array(n), tipo: new Uint8Array(n), dir: new Float32Array(n), mestiere: new Uint8Array(n), lavoro: new Uint8Array(n) };
  tieni.forEach((i, k) => { o.id[k] = s.id[i]; o.xz[k * 2] = s.xz[i * 2]; o.xz[k * 2 + 1] = s.xz[i * 2 + 1]; o.y[k] = s.y[i]; o.stato[k] = s.stato[i]; o.tipo[k] = s.tipo[i]; o.dir[k] = s.dir[i]; o.mestiere[k] = s.mestiere[i]; o.lavoro[k] = s.lavoro[i]; });
  V.forEach((v, j) => { const k = tieni.length + j, lato = v.mezzo === "persona" ? 0 : 1.3; // con le bestie cammina di fianco
    o.id[k] = v.persona; o.xz[k * 2] = (v.x + 0.5) * m - half - v.dy * lato; o.xz[k * 2 + 1] = half - (v.y + 0.5) * m - v.dx * lato; o.stato[k] = v.gesto ? 2 : 1; o.lavoro[k] = v.gesto ?? 0; o.tipo[k] = v.tipo; o.dir[k] = Math.atan2(v.dx, -v.dy); });
  return o;
}
function sendAbitanti() {
  if (!popolo) { if (world) post({ t: "trasporti", lista: inViaggio(world) }); return; }
  const { su, ...q } = popolo.istantanea(); for (let i = 0; i < q.n; i++) if (!su[i]) q.y[i] = NaN; // al disegno serve la quota solo di chi è sulla scala
  const s = world ? conPortatori(world, q) : q;
  if (world) { const Z = cantieriPonte.muovi(world, s); if (Z.length || zattereViste) { zattereViste = Z.length > 0; post({ t: "zattereOpera", lista: Z }); }
    const pv = Z.map((z) => `${z.ponte}:${z.palo?.k}:${z.palo?.i}`).join(); if (pv !== paloVisto) { paloVisto = pv; sendPonti(); }
    // chi porta qualcosa dal piazzale all'opera lo ha in spalla
    for (const m of cantieriPonte.mani) viaggiOra.push({ posto: 5_000_000_000 + m.persona, persona: m.persona, tipo: 0, mezzo: "persona", carico: true, merce: m.merce, kg: 0, x: 0, y: 0, dx: 1, dy: 0 });
    post({ t: "trasporti", lista: viaggiOra }); }
  if (nav && world) { const P = pontiNav(world); if (P.length) nav.sulPiano(s.xz, P); }
  post({ t: "abitanti", ...s, stepMs: popolo.stepMs }, [s.id.buffer, s.xz.buffer, s.y.buffer, s.stato.buffer, s.tipo.buffer, s.dir.buffer, s.mestiere.buffer, s.lavoro.buffer]);
}

function sendCrowdInfo() {
  post({ t: "crowdInfo", count: crowd?.agents.length ?? 0, ...navStats, stepMs: crowd?.stepMs ?? 0 });
}

function post(m: FromWorker, tr: Transferable[] = []) { ctx.postMessage(m, tr); }

function sendFull(t: "ready" | "loaded") {
  const w = world!;
  const m = { t, size: w.size, cellCm: w.cellCm, height: w.height.slice(), water: w.water.slice(), soil: w.soil.slice(), veg: w.veg.slice(), opera: w.opera.slice() };
  post(m, [m.height.buffer, m.water.buffer, m.soil.buffer, m.veg.buffer, m.opera.buffer]);
}

function flushDirty() {
  const w = world!;
  for (const r of w.takeDirty()) {
    navDirty = true; // la navmesh si ricostruisce alla prossima folla (prova: niente aggiornamento per blocchi)
    navMappaSporca = true; // quella degli abitanti alla prossima giornata di lavoro
    const bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1;
    const height = new Int32Array(bw * bh), water = new Uint16Array(bw * bh), veg = new Uint8Array(bw * bh), opera = new Uint8Array(bw * bh), soil = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      const src = (r.y0 + y) * w.size + r.x0;
      height.set(w.height.subarray(src, src + bw), y * bw);
      water.set(w.water.subarray(src, src + bw), y * bw);
      veg.set(w.veg.subarray(src, src + bw), y * bw);
      opera.set(w.opera.subarray(src, src + bw), y * bw); soil.set(w.soil.subarray(src, src + bw), y * bw);
    }
    post({ t: "patch", x0: r.x0, y0: r.y0, w: bw, h: bh, height, water, veg, opera, soil }, [height.buffer, water.buffer, veg.buffer, opera.buffer, soil.buffer]);
  }
}

/** Invia alla grafica solo l'acqua dei riquadri che si sono mossi (al massimo 2-3 volte al secondo). */
function flushWater() {
  const w = world!;
  for (const t of w.waterSim.takeChangedTiles()) {
    const x0 = (t % w.waterSim.tiles) * TILE, y0 = Math.floor(t / w.waterSim.tiles) * TILE;
    const bw = Math.min(TILE, w.size - x0), bh = Math.min(TILE, w.size - y0);
    const water = new Uint16Array(bw * bh);
    for (let y = 0; y < bh; y++) { const src = (y0 + y) * w.size + x0; water.set(w.water.subarray(src, src + bw), y * bw); }
    post({ t: "water", x0, y0, w: bw, h: bh, water }, [water.buffer]);
  }
}

/** Acqua nella palude del Foro (quadrato di 160 m intorno alla fonte) rispetto al terreno di partenza, in %. */
/** Palude del Foro: ettari della zona allagata (almeno 5 cm d'acqua, Tevere escluso) collegata alla fonte di Giuturna,
 *  entro 400 m dalla fonte. Si conta l'area, non il volume: il numero dice quanta terra è sott'acqua. */
let foroInizio = -1;
function paludeHa(W: Uint16Array): number {
  const w = world!, f = ACQUE.sorgenti[0];
  if (!f) return 0;
  const S = w.size, seen = new Uint8Array(S * S), q = [f.y * S + f.x];
  seen[q[0]] = 1;
  let n = 0;
  while (q.length) {
    const i = q.pop()!; n++;
    const x = i % S, y = (i / S) | 0;
    if (Math.abs(x - f.x) >= 200 || Math.abs(y - f.y) >= 200) continue;
    for (const j of [i - 1, i + 1, i - S, i + S]) if (!seen[j] && W[j] >= 50 && !w.waterSim.river[j]) { seen[j] = 1; q.push(j); }
  }
  return Math.round((n * (w.cellCm / 100) ** 2) / 100) / 100; // ettari, 2 decimali
}
function foroHa(): { ora: number; inizio: number } {
  if (foroInizio < 0) foroInizio = paludeHa(world!.base.water);
  return { ora: paludeHa(world!.water), inizio: foroInizio };
}

/** capanne che servirebbero adesso: famiglie senza casa + coppie pronte a dividersi − capanne libere */
function caseServono(w: World) {
  const E = w.edifici, e = w.economia, D = w.era.case;
  if (!E || !e || !D) return null;
  const capanne = E.capanneAbitabili(), assegnate = new Map<number, number>();
  for (const c of capanne) if (c.famiglia !== undefined) assegnate.set(c.famiglia, c.id);
  return capanneServono(e.famiglie as unknown as Parameters<typeof capanneServono>[0], capanne, assegnate, D);
}
function filieraInfo(w: World): EconomiaInfo["filiera"] {
  const e = w.economia, f = e?.filiera;
  if (!e || !f) return null;
  const M = f.mestieri, arrivo = (k: string) => f.attese.reduce((t, a) => t + (a.merce === k ? a.kg : 0), 0);
  const note = new Set([...Object.keys(f.merci), ...f.attese.map((a) => a.merce)]);
  const voci = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${Math.round(v * 10) / 10}${M.merci[k].unita === "kg" ? " kg di" : ""} ${M.merci[k].nome}`).join(", ");
  return {
    merci: Object.keys(M.merci).filter((k) => note.has(k) && !M.merci[k].attrezzo && k !== "vino" && k !== "olio").map((k) => ({ gruppo: M.gruppi?.[M.merci[k].gruppo ?? ""] ?? "Altro", nome: M.merci[k].nome, unita: M.merci[k].unita, n: Math.round((f.merci[k] ?? 0) * 10) / 10, arrivo: Math.round(arrivo(k) * 10) / 10, obiettivo: Math.round(f.obiettivo(e, k)) })),
    attrezzi: Object.keys(M.attrezzi.usatoDa).map((k) => ({ nome: M.merci[k].nome, n: Math.round(f.parco[k]?.n ?? 0), stato: Math.round((f.parco[k]?.stato ?? 0) * 100) / 100, servono: Math.round(f.obiettivo(e, k)) })),
    uso: f.voci().map(([k, u]) => ({ nome: u.nome, copertura: Math.round(f.copertura(k, e) * 100) / 100 })),
    macinato: Math.round(f.macinato * 100) / 100, companatico: Math.round(f.quotaCompanatico * 1000) / 1000,
    casa: f.casa.ricette.map((id) => M.mestieri.lavoroDiCasa.ricette[id].nome.toLowerCase()).join(", "),
    commercio: f.commercioAttivo, scambio: f.ultimoScambio ? `presi ${voci(f.ultimoScambio.comprato)}, dati ${voci(f.ultimoScambio.venduto)}` : null,
    armi: armiInfo(e),
    daAvviare: Object.entries(M.mestieri).filter(([id, m]) => m.luogo.tipo === "zona" && !e.posti.some((p) => p.mestiere === id)).map(([id, m]) => ({ id, nome: m.nome })),
  };
}
function armiInfo(e: import("../core/economy").Economia): NonNullable<EconomiaInfo["filiera"]>["armi"] {
  const f = e.filiera!, A = f.dati.armi;
  if (!A) return null;
  const n = (m: string[]) => m.reduce((t, k) => t + Math.round(f.merci[k] ?? 0), 0), pastori = e.posti.reduce((t, p) => t + (p.tipo === "pascolo" ? p.pastori ?? 0 : 0), 0);
  return { armi: n(A.beni), scudi: n(A.scudi), dipinti: n(["scudoDipinto"]), uomini: e.famiglie.reduce((t, x) => t + x.uomini, 0), pastori, lupiMeno: Math.round((1 - f.fattoreLupi(pastori)) * 100) / 100 };
}
function bottegaInfo(e: import("../core/economy").Economia, p: import("../core/economy").Posto) {
  const f = e.filiera, m = f?.mestieri.mestieri[p.mestiere!];
  if (!f || !m) return {};
  const es = f.esiti.get(p.id), fatte = es ? es.ricette.map((id) => m.ricette[id]?.nome ?? m.riparazione?.nome ?? id).join(", ") : "";
  return { bottega: { nome: m.nome, edificio: p.edificio ?? null, max: p.postiMax ?? null, ricetta: p.ricetta ?? null, ricette: Object.entries(m.ricette).map(([id, q]) => ({ id, nome: q.nome })), ultima: fatte, ferma: es?.fermo ?? null } };
}
const deci = (n: number) => Math.round(n * 10) / 10;
function terraInfo(w: World): EconomiaInfo["terra"] {
  const e = w.economia, t = e?.terra;
  if (!e || !t) return null;
  const D = t.dati, misura = Math.round(D.campoFamigliaHa * 10000), pesi = new Map<Causa, number>();
  let mal = 0, scontente = 0, fam = 0, poche = 0;
  for (const f of e.famiglie) {
    const c = t.conti.get(f.id), m2 = t.terraDi(f.id);
    fam += m2; if (m2 < misura) poche++;
    if (!c) continue;
    mal += c.malcontento; if (c.malcontento >= D.partenze.soglia) scontente++;
    for (const k of CAUSE) pesi.set(k, (pesi.get(k) ?? 0) + c.cause[k]);
  }
  const causa = [...pesi].sort((a, b) => b[1] - a[1])[0];
  return { contributo: t.contributo, granaio: t.granaio, percento: Object.fromEntries(CONTRIBUTI.map((k) => [k, Math.round(D.contributi[k] * 100)])) as Record<Contributo, number>,
    famiglieHa: deci(fam / 10000), comuneHa: deci(e.posti.reduce((s, p) => s + t.comuneM2(p), 0) / 10000), misuraHa: D.campoFamigliaHa, poveraDiTerra: poche,
    malcontento: Math.round(mal / Math.max(1, e.famiglie.length)), scontente, soglia: D.partenze.soglia, causa: causa && causa[1] > 0 ? CAUSA_TESTO[causa[0]] : null, giornateDovute: D.giornateDovuteAdultoAnno, resaFamiglia: D.resaFamiglia };
}
/** acqua da bere del villaggio: i conti li ha già fatti il nucleo, qui si sommano */
/** qualità dell'acqua di un punto per chi la prende da `casa`, in parole del pannello */
function bonta(w: World, p: ReturnType<World["puntiAcqua"]>[number] | undefined, casa: { x: number; y: number }): { qualita: number; sicura: number; perche: string[] } {
  const b = p?.bonta(casa); return { qualita: Math.round((b?.qualita ?? 1) * 100), sicura: Math.round(w.era.acquaBere!.sporca.sicura * 100), perche: b?.perche ?? [] };
}
function acquaInfo(w: World): EconomiaInfo["acqua"] {
  const e = w.economia, A = e?.acqua; if (!e || !A || !e.famiglie.length) return null;
  const punti = new Map(w.puntiAcqua().map((p) => [p.chiave, p])), per = new Map<string, { famiglie: number; litri: number; qualita: number; perche: string[] }>(), g = e.dati.lavoro.giorniLavoroPerAdulto;
  let bisognoL = 0, portataL = 0, ore = 0, resa = 0, adulti = 0, assetate = 0, giorniSenza = 0, bestieL = 0, malate = 0; const centro = w.centroVillaggio();
  for (const f of e.famiglie) {
    const q = A.famiglie.get(f.id), n = f.uomini + f.donne; bisognoL += A.bisogno(f); adulti += n; resa += A.resa(f, g) * n; if (!q) continue; if ((q.male ?? 0) >= 0.05) malate++;
    ore += q.ore; if (q.copertura < 0.999) assetate++; giorniSenza = Math.max(giorniSenza, q.giorniSenza);
    q.prese.forEach((p, k) => { const v = per.get(p.chiave) ?? { famiglie: 0, litri: 0, qualita: 100, perche: [] }; v.litri += p.litri; const c = bonta(w, punti.get(p.chiave), e.case.get(f.id) ?? centro); if (c.qualita < v.qualita) { v.qualita = c.qualita; v.perche = c.perche; } portataL += p.litri; if (!k) v.famiglie++; per.set(p.chiave, v); });
  }
  for (const k of A.vietati) if (!per.has(k) && punti.has(k)) per.set(k, { famiglie: 0, litri: 0, ...bonta(w, punti.get(k), centro) });
  for (const q of w.greggi?.greggi ?? []) bestieL += (q.adulti + q.giovani * 0.5) * (A.dati.bisogno.bestia[q.specie] ?? 0);
  let cisterne = 0, scortaL = 0, scortaCapL = 0, pozziBassi = 0;
  for (const b of w.edifici?.lista ?? []) { if (b.acquaL !== undefined && !b.cantiere && b.stato > 0) { cisterne++; scortaL += b.acquaL; scortaCapL += w.edifici!.dati.edifici[b.tipo].funzione.acquaLitri ?? 0; } if (b.pozzo && b.stato > 0 && w.cannaPozzo(b).acquaCm < A.dati.pozzo.colonnaPienaCm / 4) pozziBassi++; }
  return { cisterne, scortaL: Math.round(scortaL / 100) * 100, scortaCapL, scortaGiorni: Math.floor(scortaL / Math.max(1, bisognoL)), pozziBassi, bisognoL, bestieL: Math.round(bestieL), portataL, ore: deci(ore / e.famiglie.length), lavoro: Math.round((resa / Math.max(1, adulti) - 1) * 100), assetate, giorniSenza, malate, sicura: Math.round(A.dati.sporca.sicura * 100),
    punti: [...per].sort((a, b) => b[1].litri - a[1].litri).map(([k, v]) => { const p = punti.get(k); return { nome: p?.nome ?? "un punto che non c'è più", tipo: p?.tipo ?? "fonte", famiglie: v.famiglie, litri: v.litri, dal: p && p.litriGiorno < 1e8 ? p.litriGiorno : -1, chiave: k, vietato: A.vietati.has(k), qualita: v.qualita, perche: v.perche }; }) };
}
/** scheda di pozzi e cisterne: quanta acqua danno e a chi */
function dettagliAcqua(w: World, lista: import("../core/edifici_mondo").EdificioInfo[]) {
  const A = w.economia?.acqua; if (!A) return;
  for (const p of w.puntiAcqua()) {
    const ed = p.chiave[0] === "e" ? lista.find((q) => `e${q.id}` === p.chiave) : undefined; if (!ed) continue;
    let presi = 0, famiglie = 0; for (const f of A.famiglie.values()) for (const q of f.prese) if (q.chiave === p.chiave) { presi += q.litri; famiglie++; }
    const b = w.edifici!.lista.find((q) => q.id === ed.id)!, F = w.edifici!.dati.edifici[b.tipo].funzione, c = b.pozzo ? w.cannaPozzo(b) : null;
    ed.acqua = { litriGiorno: p.litriGiorno, presi, famiglie, ...bonta(w, p, b), vietato: A.vietati.has(p.chiave), chiave: p.chiave, ...(F.acquaLitri ? { vasca: { litri: Math.round((b.acquaL ?? 0) / 100) * 100, cap: F.acquaLitri, raccoltaM2: w.raccoltaM2(b), riservaL: A.dati.cisterna.riservaL } } : {}),
      ...(c ? { canna: { profondoM: deci(c.profondoM), acquaM: deci(c.acquaCm / 100), cattiva: c.cattiva } } : {}) };
  }
}
function economiaInfo(w: World): EconomiaInfo | null {
  const e = w.economia;
  if (!e) return null;
  let uomini = 0, donne = 0, anziani = 0, bambini = 0, kcal = 0;
  for (const f of e.famiglie) { uomini += f.uomini; donne += f.donne; anziani += f.anziani; bambini += f.bambini; kcal += e.kcalFamiglia(f); }
  const s = e.scorteTotali(), D = e.dati;
  const kcalScorte = s.farro * D.kcalKg.farro + s.fave * D.kcalKg.fave;
  const u = w.ultimoEsito, terra = terraInfo(w);
  return {
    quartieri: w.quartieri.map((q) => {
      const c = w.capanneDelQuartiere(q), fin = c.filter((k) => k.finita), ab = fin.filter((k) => k.famiglia !== undefined).length;
      return { id: q.id, capanne: fin.length, inCantiere: c.length - fin.length, abitate: ab, libere: fin.length - ab };
    }),
    caseServono: caseServono(w) ?? undefined,
    passo: e.passo, giorniPasso: e.giorniPasso().giorni,
    animali: w.animali && w.greggi ? (() => {
      const A = w.animali!, adulti = { bue: 0, asino: 0, cavallo: 0 };
      for (const g of w.greggi!.greggi) if (g.specie === "bue" || g.specie === "asino" || g.specie === "cavallo") adulti[g.specie] += g.adulti;
      return { adulti, alLavoro: { bue: A.alLavoro("bue"), asino: A.alLavoro("asino"), cavallo: A.alLavoro("cavallo") }, cavalliDaSoma: A.cavalliDaSoma };
    })() : null,
    greggi: (w.greggi?.greggi ?? []).map((g) => ({ id: g.id, specie: g.specie, adulti: g.adulti, giovani: g.giovani, cani: g.cani, stazzoCapi: g.stazzoCapi, quotaCibo: g.quotaCibo, alPascolo: g.alPascolo, acquaM: g.acquaM, quotaAcqua: g.quotaAcqua })),
    filiera: filieraInfo(w),
    mercato: e.mercato ? (() => {
      const MK = e.mercato!, t = e.famiglie.map((f) => MK.casa(f.id).tenore);
      return { scambi: elencoMerci(w, MK.ultimo), pagatoKg: Math.round(e.terra?.ultimo.pagatoKg ?? 0), tenore: Math.round(t.reduce((a, b) => a + b, 0) / Math.max(1, t.length)),
        livelli: MK.dati.tenore.livelli.map((l) => ({ nome: l.nome, n: t.filter((x) => MK.livello(x) === l.nome).length })), valoreGiornata: MK.dati.paga.valoreGiornata };
    })() : null,
    terra,
    acqua: acquaInfo(w),
    fuoco: w.fuoco && w.bosco ? { accese: w.fuoco.inCorso(), fuoriZonaHa: (w.ultimoIncendio.fuoriZona * w.bosco.dati.cellaM ** 2) / 10000 } : null,
    popolazione: uomini + donne + anziani + bambini, famiglie: e.famiglie.length, adulti: uomini + donne, occupati: e.occupatiOra(),
    uomini, donne, anziani, bambini, scorte: s, granaio: { ...e.granaio },
    paglia: Math.round(e.pagliaDisponibile()), granoSulleAie: e.aie.reduce((t, a) => t + a.grano.farro + a.grano.fave, 0),
    aie: e.aie.map((A) => ({ id: A.id, animali: { bue: 0, asino: 0, cavallo: 0, ...w.animali?.assegnati.get(-A.id) },
      campi: [...e.aiaDelPosto.values()].filter((r) => r.aia === A.id).length,
      covoniKg: A.covoni.farro + A.covoni.fave + (A.aiata?.kg ?? 0), granoKg: A.grano.farro + A.grano.fave, pagliaKg: A.pagliaKg })),
    giorniDiCibo: kcal > 0 ? Math.floor(kcalScorte / kcal) : 0,
    magazzini: (() => {
      const M = e.dati.magazzini, L = e.legnaComune(), pers = uomini + donne + anziani + bambini;
      return {
        cibo: { case: s.farro + s.fave - e.granaio.farro - e.granaio.fave - e.semente.farro - e.semente.fave, capCase: pers * M.capienzaCasaKgPerPersona, comune: e.granaio.farro + e.granaio.fave,
          semente: e.semente.farro + e.semente.fave, capComune: M.capienzaGranaioKg + e.capienzaEdifici.ciboKg, granaiEdifici: e.capienzaEdifici.ciboKg },
        legna: { case: s.legna - e.granaio.legna, coperta: L.coperta, capCoperta: L.capCoperta, aperta: L.aperta, capAperta: Number.isFinite(L.capAperta) ? L.capAperta : -1, oltre: L.oltre },
        paglia: { aie: e.aie.reduce((t, A) => t + A.pagliaKg, 0), sciolta: e.pagliaKg }, pula: e.aie.reduce((t, A) => t + (A.pulaKg ?? 0), 0),
        covoniSulleAie: e.aie.reduce((t, A) => t + A.covoni.farro + A.covoni.fave + (A.aiata?.kg ?? 0), 0),
        fieno: { kg: e.fienoKg, capFienili: w.edifici ? w.edifici.capienze().fienoKg : 0 },
        vino: e.vinoL, olio: e.olioKg,
      };
    })(),
    posti: e.posti.map((p) => ({ id: p.id, tipo: p.tipo, ...(p.tipo === "fieno" ? { falciatoHa: Math.round((p.falciatoHa ?? 0) * 10) / 10 } : {}),
      ...(p.tipo === "coltura" && w.colture ? (() => {
        const C = w.colture!, c = C.coltura(p.colturaId!);
        if (!c) return {};
        const D = C.dati[c.tipo], m = e.colturePermanenti?.lavoroMese(p) ?? null;
        return { vigna: { pianta: c.tipo, piante: c.piante, anni: Math.floor(c.mesi / 12), fase: C.fase(c), daPiantare: Math.ceil(c.daPiantare ?? 0), piantaTot: Math.ceil(c.ha * (D.giornatePiantaHa ?? 0)),
          cura: Math.round(C.quotaCura(c) * 100) / 100, fruttoAppeso: c.fruttoAppeso, lavoroMese: m?.fase ?? null, giornateMese: Math.ceil(m?.voluto ?? 0), fatteMese: Math.floor(p.fattoMese ?? 0),
          primoFruttoAnni: D.anniPrimoFrutto, mesiPianta: D.mesiPianta ?? [], mesiRaccolta: D.mesiRaccolta } };
      })() : {}), coltura: p.coltura, ettari: p.ettari, voluti: p.lavoratoriVoluti, priorita: p.priorita,
      pulitoHa: Math.round(p.pulitoHa * 10) / 10, arato2Ha: Math.round(p.arato2Ha * 10) / 10, erpicatoHa: Math.round(p.erpicatoHa * 10) / 10,
      aratoHa: Math.round(p.aratoHa * 10) / 10, seminatoHa: Math.round(p.seminatoHa * 10) / 10, sarchiatoHa: Math.round(p.sarchiatoHa * 10) / 10,
      raccoltoHa: Math.round(p.raccoltoHa * 10) / 10, covoniKg: p.covoniKg, distanzaM: p.distanzaM, zona: p.zona ? p.zona.map(([x, y]) => [x, y] as [number, number]) : undefined,
      resa: p.tipo === "bosco" ? e.legnaPerGiorno(p) / D.lavoro.bosco.legnaKgPerGiornoLavoro : e.fattoreCammino(p),
      disbosca: !!p.disbosca, debbio: !!p.debbio, ...(p.perCampo !== undefined ? { perCampo: p.perCampo } : {}), animali: { bue: 0, asino: 0, cavallo: 0, ...w.animali?.assegnati.get(p.id) }, legnaRestaKg: p.tipo === "bosco" && p.zona && w.bosco ? Math.round(w.legnaNellaZona(p)) : null,
      edificio: p.tipo === "cantiere" ? w.edifici?.edificioDelPosto(p.id)?.id ?? null : null,
      ...(p.tipo === "cantiere" && w.edifici?.inDemolizione(w.edifici.edificioDelPosto(p.id)?.id ?? 0) ? { demolizione: true } : {}),
      ...(p.tipo === "pascolo" && w.greggi ? (() => {
        const g = w.greggi!.greggi.find((q) => q.id === p.gregge);
        return g ? { pascolo: { gregge: g.id, specie: g.specie, adulti: g.adulti, giovani: g.giovani, cani: g.cani, consigliati: w.greggi!.pastoriVoluti(g), pastori: p.pastori ?? 0, quotaCibo: g.quotaCibo, acquaM: g.acquaM, quotaAcqua: g.quotaAcqua, stazzoCapi: g.stazzoCapi, ...riparoGregge(w, g), allevamento: allevamentoGregge(w, g) } } : {};
      })() : {}),
      portaTerra: p.tipo === "cantiere" && !!w.cantieri.get(p.id) && quotaTrasportoTerra(e.dati, w.cantieri.get(p.id)!.tipo) > 0,
      ...(p.tipo === "campo" && e.terra && terra ? { terra: { famiglieHa: deci(p.ettari - e.terra.comuneM2(p) / 10000), comuneHa: deci(e.terra.comuneM2(p) / 10000), famiglie: e.terra.quote.get(p.id)?.size ?? 0, daDare: terra.poveraDiTerra } } : {}),
      ...(p.tipo === "bottega" ? bottegaInfo(e, p) : {}),
      ...(p.tipo === "acqua" ? { acqua: (() => { const g = w.giroAcquaioli(p), b = w.edifici?.lista.find((q) => q.id === p.edificio); return { cisterna: p.edificio!, fonte: p.fonte ?? "tevere", nome: g?.nome ?? null, m: g?.m ?? 0, litri: g?.litri ?? 0, versati: p.litri ?? 0, minuti: g?.minuti ?? 0, guide: g?.guide ?? 0, aSpalla: g?.aSpalla ?? 0, asini: g?.bestie.asino ?? 0, buoi: g?.bestie.bue ?? 0, piena: !!b && (b.acquaL ?? 0) >= (w.edifici!.dati.edifici[b.tipo].funzione.acquaLitri ?? 0), max: p.postiMax ?? 0, ...bonta(w, w.fonteAcquaioli(p)?.punto, b ?? { x: 0, y: 0 }) }; })() } : {}),
      ...(p.tipo !== "pascolo" && e.isolato?.(p) ? { isolato: true } : {}),
      ...(p.tipo === "traghetto" && w.chiatte?.delPosto(p.id) ? { traghetto: { ...(() => { const c = w.chiatte!.delPosto(p.id)!, L = w.chiatte!.scelte(e, c); return { barca: L.find((b) => b.id === c.tipo)!, altre: L.slice(L.findIndex((b) => b.id === c.tipo) + 1), nuova: w.chiatte!.info(e, w.waterSim.riverLevel).find((q) => q.id === c.id)!.nuova }; })(), famiglia: p.famiglia ?? null, aiutano: [...new Set(e.assegnati.filter((a) => a.posto === p.id && a.famiglia !== p.famiglia).map((a) => a.famiglia))], pedaggio: Math.round(p.pedaggio ?? 0), accesi: !!w.chiatte.delPosto(p.id)!.accesi, presenti: p.traghettatori ?? 0, ferma: w.chiatte.ferma(w.chiatte.delPosto(p.id)!, e, w.waterSim.riverLevel) } } : {}),
      ...(p.cantiere ? { cantiere: { ...infoCantiere(w, p), ...guidaCantiere(w, p) } } : {}) })),
    ultimo: u ? { copertura: u.copertura, freddo: u.freddo, nati: u.nati, morti: u.morti, mortiFame: u.mortiFame, mortiFreddo: u.mortiFreddo, mortiSete: u.mortiSete, mortiAcqua: u.mortiAcqua,
      seminatoHa: u.lavoro.seminatoHa, raccoltoKg: u.lavoro.raccoltoKg, persoHa: u.lavoro.persoHa, legnaKg: u.lavoro.legnaKg, sementeMancante: u.lavoro.sementeMancante,
      aratoHa: u.lavoro.aratoHa, sarchiatoHa: u.lavoro.sarchiatoHa, trebbiatoKg: u.lavoro.trebbiatoKg, persoCovoniKg: u.lavoro.persoCovoniKg, persoSenzaAiaKg: u.lavoro.persoSenzaAiaKg,
      perditeKg: u.perditeKg.farro + u.perditeKg.fave, fuoriCapienzaKg: u.fuoriCapienzaKg, camminoGiorni: Math.round(u.lavoro.camminoGiorni), boscoVuoto: u.lavoro.boscoVuoto } : null,
  };
}

/** il bosco cambia solo con il lavoro (passi di economia) e a fine mese: si manda solo allora */
let boscoFirma = "";
function sendBosco(forza = false) {
  const b = world?.bosco;
  if (!world || !b) return;
  const firma = `${world.economia?.passo ?? 0}:${world.boscoMese}:${world.boscoParte}`;
  if (!forza && (firma === boscoFirma || world.boscoParte < PARTI_MESE_BOSCO)) return;
  boscoFirma = firma;
  const stato: StatoBosco = { nx: b.nx, ny: b.ny, cellaM: b.dati.cellaM, specieIds: b.dati.specie.map((s) => s.id),
    specie: b.specie.slice(), conta: b.conta.map((c) => c.slice()), ceppi: b.ceppi.slice(),
    piantati: b.piantati.filter((a) => !a.tagliato).map((a) => ({ xCm: a.xCm, yCm: a.yCm, specie: a.specie, fase: b.fasePiantato(a) })),
    // vigne e oliveti in filari (solo disegno: una vite ogni 2,5 m su filari a 3 m, gli olivi tutti)
    ...(world.colture?.colture.length ? { colture: world.colture.colture.flatMap((c) => { const f = world!.colture!.fase(c); return world!.colture!.perDisegno(c, world!.size, world!.cellCm).map((q) => ({ tipo: c.tipo, fase: f, xCm: q.xCm, yCm: q.yCm })); }) } : {}) };
  post({ t: "bosco", stato }, [stato.specie.buffer, ...stato.conta.map((c) => c.buffer), stato.ceppi.buffer]);
}

/** carovana per il disegno e la scheda: posizione con la frazione di tick, così a tempo rallentato non va a scatti */
const inviate: Record<QualeCarovana, { t: number; firma: string }> = { veio: { t: 0, firma: "" }, metalli: { t: 0, firma: "" } };
function sendCarovana(now: number, forza = false) { sendUna("veio", now, forza); sendUna("metalli", now, forza); }
function sendUna(quale: QualeCarovana, now: number, forza: boolean) {
  const w = world; if (!w) return;
  const c = w.carovanaDi(quale), I = inviate[quale];
  if (!c) {
    const f = w.economia?.filiera, senzaFabbro = quale === "metalli" && !!f?.commercioAttivo && !f.haFabbro(w.economia!);
    const p = quale === "veio" ? w.prossimaCarovana() : w.prossimaMetalli(), firma = `-${p}${senzaFabbro}`;
    if (!forza && firma === I.firma) return;
    I.firma = firma;
    post({ t: "carovana", quale, senzaFabbro, stato: null, prossimaGiorno: p === null ? null : giornoAnno(w, p) }); return;
  }
  const firma = `${c.fase}${c.aspetta}${paused}${accompagna(w)}${speed}`;
  if (!forza && firma === I.firma && now - I.t < 100) return;
  I.firma = firma; I.t = now;
  const tps = paused ? 0 : tickAlSecondo(w), verso = c.fase === "andata" ? -1 : c.fase === "ritorno" ? 1 : 0, q = c.passo(), tr = c.traversata(), corse = tr && !c.aspetta ? 1 / c.corsa!.tick : 0;
  const fraz = Math.min(1, acc / tickMsPrima);
  post({ t: "carovana", quale, senzaFabbro: false, prossimaGiorno: null, stato: { fase: c.fase, quota: Math.min(1, Math.max(0, c.quota() + (tr ? 0 : verso * q * fraz))), velQuota: tr ? 0 : verso * q * tps,
    passaggio: { ...c.passaggio, via: viaDi(w, c.passaggio), quotaFiume: c.quotaFiume }, traversata: tr && { ...tr, aspetta: c.aspetta, t: tr.t + corse * fraz, vel: corse * tps, velNormale: corse * w.era.tickPerSecondo }, velNormale: q * w.era.tickPerSecondo,
    restaS: tps > 0 ? (c.resta() - fraz) / tps : null, giornoFine: giornoAnno(w, w.tick + c.resta()),
    carico: elencoMerci(w, c.carico), preso: c.scambio && elencoMerci(w, c.scambio.comprato), dato: c.scambio && elencoMerci(w, c.scambio.venduto) } });
}
const giornoAnno = (w: World, tick: number) => (Math.floor(tick / w.era.tickPerGiorno) + w.era.giornoInizio) % w.era.giorniPerAnno + 1;

/** persone, greggi e selvaggina che si muovono per il disegno: un decimo di secondo di movimento (niente stato del nucleo) */
function muovi(w: World) {
  if (popolo) popolo.step(1 / w.era.tickPerSecondo);
  if (w.fauna) { if (!motoFauna) aggiornaFauna(); tickFaunaMoto(); }
  if (moto) { moto.tick(notteGreggi(w), ticksAlRientro(w)); motoLavoro?.tick(); if (++tickGreggi % 10 === 0) { aggiornaGreggi(); sendGreggi(); } else if (tickGreggi % 5 === 0 && moto.inBarca) sendGreggi(); }
  if (crowd) {
    crowd.step(1 / w.era.tickPerSecondo);
    const data = crowd.snapshot();
    post({ t: "agents", data, count: crowd.agents.length }, [data.buffer]);
  }
}

function loop() {
  const w = world;
  if (!w) return;
  const now = performance.now();
  const lento = accompagna(w), tickMs = 1000 / tickAlSecondo(w);
  // cambia il ritmo: la parte di tick già passata resta la stessa, così la carovana non salta
  if (tickMs !== tickMsPrima) { acc *= tickMs / tickMsPrima; tickMsPrima = tickMs; }
  // col tempo rallentato la gente e le bestie continuano a muoversi al loro passo: rallentano solo giorni, lavori e acqua
  if (lento && !paused) { motoAcc = Math.min(500, motoAcc + now - last); while (motoAcc >= 100) { muovi(w); motoAcc -= 100; } } else motoAcc = 0;
  if (!paused) {
    acc += now - last;
    let n = 0;
    const max = 5 * speed;
    while (acc >= tickMs && n < max) {
      const t0 = performance.now();
      w.step();
      { const T = w.era.tickPerGiorno, k = w.tick % T; if (k === 0 || !fulminiOggi) fulminiOggi = w.cieloOggi().fulmini; for (const f of fulminiOggi) if (f.t === k) post({ t: "fulmine", x: Math.floor((f.x * w.size) / 1000), y: Math.floor((f.y * w.size) / 1000) }); }
      waterMsAvg = waterMsAvg * 0.95 + w.waterSim.tickMs * 0.05;
      if (w.waterSim.tickMs > waterMsMax) waterMsMax = w.waterSim.tickMs;
      if (lento || w.tick % 10 === 0) {
        const md = w.momentoDelGiorno();
        if (md) { popolo?.momento(md.momento); post({ t: "giorno", ora: md.ora, giornoAnno: w.calendar().giorno, momento: md.momento, luna: w.cieloOggi().luna }); }
      }
      if (w.tick % w.era.tickPerGiorno === 0) { sendCampi(); if (moto) aggiornaGreggi(); }
      if (!lento) muovi(w);
      stepMsAvg = stepMsAvg * 0.95 + (performance.now() - t0) * 0.05;
      acc -= tickMs; n++;
    }
    if (acc > tickMs * max) acc = 0; // non recuperare all'infinito dopo una pausa del browser
  }
  last = now;
  flushDirty();
  sendBosco();
  if (popolo) {
    // terreno cambiato: nuova navmesh al cambio di passo dell'economia (~3 min di gioco); un ponte messo o tolto subito (costa ~2 s sul server)
    if (w.economia && decidiRicostruzioneNav({ sporca: navMappaSporca, pontiCambiati: navMappaSubito, passoAttuale: w.economia.passo, passoUltimo: navMappaPasso }) !== "no") costruisciPopolo();
    sincronizzaPopolo();
  }
  if (now - ultimoAbitanti > 200) { ultimoAbitanti = now; sendAbitanti(); }
  sendOfficine(now);
  sendAvvisi();
  sendCarovana(now);
  if (now - lastWater > 400) { lastWater = now; flushWater(); }
  if (now - lastStatus > 500) {
    lastStatus = now;
    const c = w.calendar();
    if (crowd) sendCrowdInfo();
    sendEdifici(); sendPonti(); sendChiatte();
    post({ t: "status", tick: w.tick, anno: c.anno, giorno: c.giorno, stepMs: stepMsAvg, memBytes: w.memoryBytes() * 2, paused,
      acquaMs: waterMsAvg, acquaMax: waterMsMax, zone: w.waterSim.lastActive, tratti: w.waterSim.canali.length, tevereCm: w.waterSim.riverLevel, pioggia: w.pioggiaOggi(), ...(({ nuvole, temporale }) => ({ nuvole, temporale }))(w.cieloOggi()), torbida: Math.round(w.torbida() * 100) / 100, speed, foro: foroHa(), acquaPersaM3: Math.round((w.waterSim.persaMm * (w.cellCm / 100) ** 2) / 1000), economia: economiaInfo(w) });
    waterMsMax = 0;
  }
}

ctx.onmessage = (e) => {
  const m = e.data;
  try {
    switch (m.t) {
      case "init": {
        grid = preparaBase(BASE_ID, m.base);
        world = new World(grid, ETA_REGIA, m.seed, ACQUE); fulminiOggi = null; registroVisto = world.registro.length;
        world.cantieriAttivi = true; // nel gioco le opere di terra le fanno le persone
        world.waterSim.takeChangedTiles();
        sendFull("ready");
        sendBosco(true);
        aggiornaGreggi(true); sendGreggi(); aggiornaFauna(true);
        sendCampi(true);
        sendEdifici(true); sendPonti(true); sendChiatte(true); sendOfficine(0, true);
        sendCarovana(performance.now(), true);
        avviaPopolo().catch((err) => post({ t: "error", msg: `Abitanti: ${err instanceof Error ? err.message : String(err)}` }));
        last = performance.now();
        if (!timer) timer = setInterval(loop, 25);
        break;
      }
      case "cmd":
        if (!world) return;
        world.enqueue({ tick: world.tick + 1, kind: m.kind, x: m.x | 0, y: m.y | 0, raggio: m.raggio | 0, cm: m.cm | 0 });
        if (paused) { world.step(); flushDirty(); }
        break;
      case "fossato": {
        if (!world) return;
        const punti = (Array.isArray(m.punti) ? m.punti : []).slice(0, 256)
          .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .map((p) => [p[0] | 0, p[1] | 0] as [number, number]);
        if (punti.length < 2) { post({ t: "error", msg: "Il fossato ha bisogno di almeno due punti" }); return; }
        world.enqueue({ tick: world.tick + 1, kind: "fossato", punti, larghezzaCm: m.larghezzaCm | 0, profonditaCm: m.profonditaCm | 0,
          ...(Number.isFinite(m.fondoInizioCm) && Number.isFinite(m.fondoFineCm) ? { fondoInizioCm: Math.round(m.fondoInizioCm!), fondoFineCm: Math.round(m.fondoFineCm!) } : {}) });
        if (paused) { world.step(); flushDirty(); }
        break;
      }
      case "opera": {
        if (!world) return;
        const punti = (Array.isArray(m.punti) ? m.punti : []).slice(0, 256)
          .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .map((p) => [p[0] | 0, p[1] | 0] as [number, number]);
        if (punti.length < 2) { post({ t: "error", msg: "L'opera ha bisogno di almeno due punti" }); return; }
        world.enqueue({ tick: world.tick + 1, kind: "opera", punti, tipo: m.tipo, altezzaCm: m.altezzaCm | 0,
          ...(Number.isFinite(m.cimaCm) ? { cimaCm: Math.round(m.cimaCm!) } : {}),
          ...(Number.isFinite(m.boccaCm) ? { boccaCm: Math.round(m.boccaCm!) } : {}) });
        if (paused) { world.step(); flushDirty(); }
        break;
      }
      case "paratoia":
        if (!world) return;
        world.enqueue({ tick: world.tick + 1, kind: "paratoia", x: m.x | 0, y: m.y | 0 });
        if (paused) { world.step(); flushDirty(); }
        break;
      case "rivesti":
        if (!world) return;
        world.enqueue({ tick: world.tick + 1, kind: "rivesti", x: m.x | 0, y: m.y | 0 });
        if (paused) { world.step(); flushDirty(); }
        break;
      case "vista": vista = { x: m.x, y: m.y }; break;
      case "lavoro":
        if (!world || !m.op || typeof m.op !== "object") return;
        world.enqueue({ tick: world.tick + 1, kind: "lavoro", op: m.op });
        if (paused) { world.step(); sendAvvisi(); }
        sincronizzaPopolo();
        break;
      case "quartiere": {
        if (!world || !m.op || typeof m.op !== "object") return;
        if (m.op.op === "prova") {
          const r = world.provaQuartiere(m.op.zona);
          post({ t: "quartiereEsito", ok: r.ok, entrano: r.ok ? r.entrano : 0, servono: caseServono(world)?.totale ?? 0, ...(r.ok ? {} : { motivo: r.motivo }) });
          return;
        }
        world.enqueue({ tick: world.tick + 1, kind: "quartiere", op: m.op });
        if (paused) world.step();
        sincronizzaPopolo(); sendEdifici();
        break;
      }
      case "ponte": {
        if (!world?.ponti) return;
        const n = (v: unknown) => (Number.isFinite(v) ? Math.round(v as number) : undefined), q = (c: unknown): [number, number] => (Array.isArray(c) ? [c[0] | 0, c[1] | 0] : [-1, -1]);
        const a = q(m.a), b = q(m.b), scelte = { campate: n(m.campate), larghezzaCm: n(m.larghezzaCm), ...(typeof m.tipo === "string" ? { tipo: m.tipo } : {}) };
        const r = world.ponti.prova(world.mondoPonti(), a, b, scelte);
        post({ t: "ponteEsito", prova: !!m.prova, scheda: schedaPonte(r, world.ponti.dati) });
        if (!m.prova && r.ok) {
          world.enqueue({ tick: world.tick + 1, kind: "ponte", a, b, ...scelte });
          if (paused) world.step();
          sincronizzaPopolo(); sendPonti();
        }
        break;
      }
      case "pianoPonte": {
        if (!world?.ponti) return;
        world.enqueue({ tick: world.tick + 1, kind: "pianoPonte", id: m.id | 0, togli: !!m.togli });
        if (paused) world.step();
        sincronizzaPopolo(); sendPonti();
        break;
      }
      case "chiatta": {
        if (!world?.chiatte) return;
        const q = (c: unknown): [number, number] => (Array.isArray(c) ? [c[0] | 0, c[1] | 0] : [-1, -1]), a = q(m.a), b = q(m.b), scheda = world.chiatte.prova(world.mondoPonti(), a, b, m.barca);
        post({ t: "chiattaEsito", prova: !!m.prova, scheda });
        if (!m.prova && scheda.ok) {
          world.enqueue({ tick: world.tick + 1, kind: "chiatta", a, b, barca: scheda.barca });
          if (paused) world.step();
          sincronizzaPopolo(); sendChiatte();
        }
        break;
      }
      case "speed": speed = m.x === 5 ? 5 : 1; break; // il tick in corso si riscala nel ciclo
      case "segui": ritmoSegui = typeof m.ritmo === "number" && m.ritmo > 0 && m.ritmo <= 1 ? m.ritmo : null; qualeSegui = m.quale === "metalli" ? "metalli" : "veio"; break;
      case "pause": paused = m.paused; last = performance.now(); break;
      case "save": {
        if (!world) return;
        const json = JSON.stringify(saveWorld(world, baseId));
        post({ t: "saved", json, bytes: json.length });
        break;
      }
      case "load": {
        if (!grid) return;
        const id = m.vecchio ? BASE_VECCHIA : BASE_ID, prima = { grid, acque: ACQUE, id: baseId };
        try {
          if (m.base) grid = preparaBase(id, m.base);
          world = loadWorld(JSON.parse(m.json), grid, ETA_REGIA, baseId, ACQUE); fulminiOggi = null;
        } catch (err) { grid = prima.grid; ACQUE = prima.acque; baseId = prima.id; throw err; }
        foroInizio = -1; registroVisto = world.registro.length;
        world.takeDirty();
        world.waterSim.takeChangedTiles();
        navDirty = true;
        sendFull("loaded");
        sendBosco(true);
        aggiornaGreggi(true); sendGreggi(); aggiornaFauna(true);
        sendCampi(true);
        sendEdifici(true); sendPonti(true); sendChiatte(true); sendOfficine(0, true);
        sendCarovana(performance.now(), true);
        popolo?.destroy(); popolo = null; navMappa?.destroy(); navMappa = null;
        avviaPopolo().catch((err) => post({ t: "error", msg: `Abitanti: ${err instanceof Error ? err.message : String(err)}` }));
        break;
      }
      case "crowd":
        setCrowd(m.count).catch((err) => post({ t: "error", msg: `Folla: ${err instanceof Error ? err.message : String(err)}` }));
        break;
      case "crowdGo":
        crowd?.moveAll(m.x, m.z);
        break;
      case "edificio":
      case "edificioProva": {
        if (!world?.edifici) { post({ t: "edificioEsito", prova: m.t === "edificioProva", tipo: String(m.tipo), x: m.x | 0, y: m.y | 0, rot: m.rot & 3, ok: false, motivo: "edifici non disponibili" }); return; }
        const tipo = String(m.tipo), x = m.x | 0, y = m.y | 0, rot = (m.rot | 0) & 3;
        const q = world.aggancia(tipo, x, y, rot as 0 | 1 | 2 | 3), es = world.edifici.prova(world.mondoEdifici(), tipo, q.x, q.y, q.rot, m.sostegno);
        post({ t: "edificioEsito", prova: m.t === "edificioProva", tipo, x, y, rot, qui: q, ok: es.ok, ...(es.ok ? (es.sostegno ? { sostegno: es.sostegno } : {}) : { motivo: es.motivo }) });
        if (m.t === "edificio" && es.ok) {
          world.enqueue({ tick: world.tick + 1, kind: "edificio", tipo, x, y, rot, ...(m.sostegno ? { sostegno: m.sostegno } : {}) });
          if (paused) { world.step(); flushDirty(); }
          sincronizzaPopolo(); sendEdifici();
        }
        break;
      }
      case "amplia": {
        const id = m.id | 0, prova = !!m.prova;
        if (!world?.edifici) { post({ t: "ampliaEsito", id, prova, ok: false, motivo: "edifici non disponibili" }); break; }
        const es = world.edifici.provaAmplia(world.mondoEdifici(), id);
        post({ t: "ampliaEsito", id, prova, ok: es.ok, ...(es.ok ? {} : { motivo: es.motivo }) });
        if (!prova && es.ok) {
          world.enqueue({ tick: world.tick + 1, kind: "amplia", id });
          if (paused) { world.step(); flushDirty(); }
          sincronizzaPopolo(); sendEdifici();
        }
        break;
      }
      case "fuoco": {
        // passa dalla coda dei comandi (determinismo): il nucleo controlla che sia un fuoco
        if (!world?.edifici) break;
        world.enqueue({ tick: world.tick + 1, kind: "fuoco", id: m.id | 0, acceso: !!m.acceso });
        if (paused) { world.step(); flushDirty(); }
        sendEdifici();
        break;
      }
      case "demolisci": {
        const id = m.id | 0;
        if (!world?.edifici) { post({ t: "demolisciEsito", id, ok: false, motivo: "edifici non disponibili" }); break; }
        const es = world.edifici.provaDemolisci(world.mondoEdifici(), id);
        post({ t: "demolisciEsito", id, ok: es.ok, ...(es.ok ? {} : { motivo: es.motivo }) });
        if (es.ok) {
          world.enqueue({ tick: world.tick + 1, kind: "demolisci", id });
          if (paused) { world.step(); flushDirty(); }
          sincronizzaPopolo(); sendEdifici();
        }
        break;
      }
      case "abitante":
        post({ t: "abitanteInfo", info: infoAbitante(m.id | 0) });
        break;
      case "tocca": {
        const c = toccato(m.x | 0, m.y | 0), hover = !!m.hover;
        const chiave = c ? `${c.kind}:${c.id}` : "";
        // al passaggio del mouse arrivano molte domande uguali: le celle viaggiano solo se la zona cambia (al tocco sempre)
        const celle = c && (!hover || chiave !== ultimaEvid) ? c.celle() : null;
        if (c) ultimaEvid = chiave;
        post({ t: "toccato", cosa: c ? { kind: c.kind, id: c.id } : null, hover, ...(celle ? { celle, size: world!.size } : {}) }, celle ? [celle.buffer] : []);
        break;
      }
      case "hash":
        if (world) post({ t: "hash", hash: world.stateHash(), tick: world.tick });
        break;
    }
  } catch (err) {
    post({ t: "error", msg: err instanceof Error ? err.message : String(err) });
  }
};
ctx.postMessage({ t: "info", msg: "" }); // il saluto: il nucleo è partito (vedi collega() in main.ts)
