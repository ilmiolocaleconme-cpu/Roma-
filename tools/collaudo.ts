// Collaudo automatico (proposta del thread edifici, 2026-12-15): una partita di N anni con tutto acceso e un giocatore
// "prudente" che all'inizio fa le cose ovvie (taglio legna, aia, granaio, legnaia, fienile, prato da fieno, capanne nuove).
// Elenca: cosa si rompe (eccezioni, impronta diversa dopo salva/carica), cosa non succede mai, cosa non ha effetto.
// npm run collaudo -- --anni 3 --seme 1 [--md docs/collaudo_1.md]
import { readFileSync, writeFileSync } from "node:fs";
import { expandBase, parseBase } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { scavaRuscelli } from "../src/core/ruscelli";
import { loadWorld, saveWorld } from "../src/core/save";
import { World } from "../src/core/world";
import { poligonoInCelle, type Poligono } from "../src/core/poligono";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const anni = Number(arg("anni", "3")), seme = Number(arg("seme", "1")), md = arg("md", "");
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const J = (n: string) => JSON.parse(readFileSync(new URL(`../data/terrain/${n}`, import.meta.url), "utf8"));
// lo stesso mondo del gioco, coi ruscelli e la fonte: senza, la prova misurava un villaggio che non esiste
const { grid, acque } = scavaRuscelli(expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), J("palatino_acque.json"), J("palatino_ruscelli.json"));
const DAY = ETA_REGIA.tickPerGiorno, BASE_ID = "palatino_base_v1";

// --qualita 0.35: fonti, ruscelli e Tevere tutti sporchi così (caso peggiore dell'acqua cattiva)
if (arg("qualita", "")) for (const k of ["fonte", "ruscello", "tevere"] as const) ETA_REGIA.acquaBere!.punti[k].qualita = Number(arg("qualita", ""));
let mortiAcqua = 0, malate = 0, passiAcqua = 0;
const w = new World(grid, ETA_REGIA, seme, acque);
w.cantieriAttivi = true;
const e = w.economia!, E = w.edifici!, G = w.greggi!, S = w.size;
const rotti: string[] = [], azioni: string[] = [];
const fai = (c: Parameters<World["enqueue"]>[0]) => { w.enqueue(c); w.step(); };

// ---------- il giocatore prudente: le mosse ovvie del primo giorno ----------
const q0 = w.quartieri[0]?.zona ?? [[S / 2, S / 2]];
const vx = Math.round(q0.reduce((s, p) => s + p[0], 0) / q0.length), vy = Math.round(q0.reduce((s, p) => s + p[1], 0) / q0.length);
const quadrato = (x: number, y: number, r: number): Poligono => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
function posaVicino(tipo: string): boolean {
  for (let r = 30; r < 400; r += 6)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = Math.round(vx + r * Math.cos(a)), y = Math.round(vy + r * Math.sin(a));
      if (x < 5 || y < 5 || x >= S - 5 || y >= S - 5) continue;
      if (!E.prova(w.mondoEdifici(), tipo, x, y, 0).ok) continue;
      const n = E.lista.length;
      fai({ tick: w.tick + 1, kind: "edificio", tipo, x, y, rot: 0 });
      if (E.lista.length > n) { azioni.push(`${tipo} a ${Math.round(Math.hypot(x - vx, y - vy) * 2)} m dal villaggio`); return true; }
    }
  azioni.push(`${tipo}: nessun posto trovato entro 800 m`);
  return false;
}
function zonaVicino(cerca: (i: number) => boolean, r: number, prova: (z: Poligono) => boolean): Poligono | null {
  for (let d = 40; d < 900; d += 8)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = Math.round(vx + d * Math.cos(a)), y = Math.round(vy + d * Math.sin(a));
      if (x < r + 1 || y < r + 1 || x >= S - r - 1 || y >= S - r - 1 || !cerca(y * S + x)) continue;
      const z = quadrato(x, y, r);
      if (prova(z)) return z;
    }
  return null;
}
const nPosti = () => e.posti.length;
// 1 taglio della legna nel bosco più vicino (quadrato di 60 m)
{
  const z = zonaVicino((i) => w.veg[i] === 3, 15, (z) => { const n = nPosti(); fai({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "bosco", lavoratori: 15, zona: z } }); return nPosti() > n; });
  azioni.push(z ? "taglio del bosco 60×60 m, 15 persone" : "taglio del bosco: nessuna zona trovata");
}
// 2 edifici: aia, granaio, legnaia, fienile
for (const t of ["aia", "granaio_pali", "legnaia", "fienile"]) posaVicino(t);
// 3 prato da fieno sul pascolo delle pecore
{
  const g = G.greggi.find((q) => q.specie === "pecora");
  const n = nPosti();
  if (g?.zona) fai({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "fieno", lavoratori: 20, zona: g.zona } });
  azioni.push(nPosti() > n ? `prato da fieno sul pascolo delle pecore (${e.posti[e.posti.length - 1].ettari.toFixed(1)} ha)` : "prato da fieno: rifiutato");
}
// 3b una vigna piccola sulla terra libera accanto alla radura (40×40 m, 10 persone; l'olivo nel 753 a.C. non c'è)
{
  const n = nPosti();
  zonaVicino((i) => w.veg[i] === 1, 10, (z) => { if (w.ettariCelle("coltura", poligonoInCelle(z, S)) < 0.12) return false; fai({ tick: w.tick + 1, kind: "lavoro", op: { op: "crea", tipo: "coltura", pianta: "vite", lavoratori: 10, zona: z } }); return nPosti() > n; });
  azioni.push(nPosti() > n ? `vigna di ${e.posti[e.posti.length - 1].ettari.toFixed(2)} ha, 10 persone` : "vigna: nessuna terra libera trovata");
}
// 4 quartiere nuovo accanto alla radura con 6 capanne
{
  const z = zonaVicino(() => true, 20, (z) => { const p = w.provaQuartiere(z); return p.ok && p.entrano >= 6; });
  if (z) { fai({ tick: w.tick + 1, kind: "quartiere", op: { op: "crea", zona: z, capanne: 6 } }); azioni.push("zona per abitazioni con 6 capanne"); }
  else azioni.push("zona per abitazioni: nessun posto con 6 capanne");
}

// 5 botteghe (npm run collaudo -- --botteghe 1): tutte quelle dei mestieri, più i carbonai all'aperto
if (arg("botteghe", "0") === "1") {
  for (const t of ["fucina", "bottega_carpentiere", "fornace", "conceria", "tintoria"]) posaVicino(t);
  fai({ tick: w.tick + 1, kind: "lavoro", op: { op: "mestiere", mestiere: "carbonaio", lavoratori: 3 } });
  azioni.push("3 carbonai");
}
// 6 cave, botteghe nuove, deposito e minatori (--cave 1)
if (arg("cave", "0") === "1") {
  for (const t of ["cava_tufo", "cava_argilla", "canestraio", "caseificio", "torchio", "tessitoria", "carbonaia", "deposito"]) posaVicino(t);
  fai({ tick: w.tick + 1, kind: "lavoro", op: { op: "mestiere", mestiere: "minatore", lavoratori: 4 } }); azioni.push("4 minatori");
}

// 7 acqua (--cisterne N): cisterne attorno alle case
for (let k = 0; k < Number(arg("cisterne", "0")); k++) posaVicino("cisterna");
let daMandare = Number(arg("acquaioli", "0")); // --acquaioli N: gente e 4 asini alla prima cisterna, appena finita

// ---------- la partita ----------
type Anno = { pop: number; famiglie: number; nati: number; morti: number; fame: number; freddo: number; mietuto: number; trebbiato: number; persoSenzaAia: number;
  legna: number; fienoMax: number; fienoUsato: number; lupi: number; mortiFameGreggi: number; occupati: number; adulti: number; passi: number; giorniCibo: number };
const annate: Anno[] = [];
const contatori: Record<string, number> = {};
const conta = (k: string, n = 1) => { contatori[k] = (contatori[k] ?? 0) + n; };
const greggi0 = Object.fromEntries(G.greggi.map((g) => [g.specie, g.adulti + g.giovani]));
let ultimoPasso = e.passo, ultimoMese = w.greggiMese, reg = w.registro.length;
const finiti0 = E.lista.filter((b) => !b.cantiere).length;
for (let a = 0; a < anni; a++) {
  const y: Anno = { pop: 0, famiglie: 0, nati: 0, morti: 0, fame: 0, freddo: 0, mietuto: 0, trebbiato: 0, persoSenzaAia: 0, legna: 0, fienoMax: 0, fienoUsato: 0, lupi: 0, mortiFameGreggi: 0, occupati: 0, adulti: 0, passi: 0, giorniCibo: 0 };
  for (let t = 0; t < DAY * 365; t++) {
    if (daMandare && w.tick % 257 === 5) { const c = E.lista.find((b) => b.tipo === "cisterna" && !b.cantiere); if (c) { w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "acquaioli", edificio: c.id, lavoratori: daMandare } }); w.step(); w.enqueue({ tick: w.tick + 1, kind: "lavoro", op: { op: "animali", id: w.acquaioliDi(c.id)!.id, specie: "asino", n: 4 } }); w.step(); t += 2; daMandare = 0; } }
    try { w.step(); } catch (err) { rotti.push(`anno ${a + 1}, tick ${w.tick}: ${(err as Error).message}`); break; }
    if (e.passo !== ultimoPasso) {
      ultimoPasso = e.passo;
      const u = w.ultimoEsito!;
      y.nati += u.nati; y.morti += u.morti; y.fame += u.mortiFame; y.freddo += u.mortiFreddo; mortiAcqua += u.mortiAcqua; passiAcqua++; for (const f of e.acqua?.famiglie.values() ?? []) if ((f.male ?? 0) >= 0.05) malate++; y.passi++;
      y.mietuto += u.lavoro.raccoltoKg; y.trebbiato += u.lavoro.trebbiatoKg; y.persoSenzaAia += u.lavoro.persoSenzaAiaKg; y.legna += u.lavoro.legnaKg;
      y.occupati += u.lavoro.occupati; y.adulti += u.lavoro.adulti;
      if (w.animali && w.animali.assegnati.size) conta("passi con animali al lavoro");
    }
    if (w.greggiMese !== ultimoMese && w.ultimoMeseGreggi) {
      ultimoMese = w.greggiMese;
      const m = w.ultimoMeseGreggi;
      y.fienoUsato += m.fienoUsatoKg; y.lupi += m.mortiLupi; y.mortiFameGreggi += m.mortiDiFame;
    }
    y.fienoMax = Math.max(y.fienoMax, e.fienoKg);
  }
  y.pop = e.popolazione(); y.famiglie = e.famiglie.length;
  const s = e.scorteTotali(), K = e.dati.kcalKg, kcal = e.famiglie.reduce((t, f) => t + e.kcalFamiglia(f), 0);
  y.giorniCibo = kcal ? Math.round((s.farro * K.farro + s.fave * K.fave) / kcal) : 0;
  annate.push(y);
  for (const r of w.registro.slice(reg)) {
    if (/famiglie nuove/.test(r.testo)) conta("famiglie nuove (divisioni o immigrati)", Number(r.testo.match(/^(\d+)/)?.[1] ?? 1));
    if (/finit/.test(r.testo)) conta("righe di registro 'finito'");
    if (/fuoco|incendi/i.test(r.testo)) conta("fuoco");
    if (/bruciat/.test(r.testo)) conta("capanne bruciate", Number(r.testo.match(/(\d+) capanne/)?.[1] ?? 1));
    if (/riparato/.test(r.testo)) conta("capanne riparate", Number(r.testo.match(/^(\d+)/)?.[1] ?? 1));
    if (/crollati/.test(r.testo)) conta("edifici crollati", Number(r.testo.match(/^(\d+)/)?.[1] ?? 1));
  }
  reg = w.registro.length;
  // salva e ricarica a ogni fine anno: l'impronta deve restare uguale
  try {
    const w2 = loadWorld(JSON.parse(JSON.stringify(saveWorld(w, BASE_ID))), grid, ETA_REGIA, BASE_ID, acque);
    if (w2.stateHash() !== w.stateHash()) rotti.push(`anno ${a + 1}: impronta diversa dopo salva/carica`);
  } catch (err) { rotti.push(`anno ${a + 1}: salva/carica fallito: ${(err as Error).message}`); }
  if (rotti.length) break;
}

// ---------- resoconto ----------
const finiti = E.lista.filter((b) => !b.cantiere);
const greggi1 = Object.fromEntries(G.greggi.map((g) => [g.specie, g.adulti + g.giovani]));
const mai: string[] = [], senzaEffetto: string[] = [], problemi: string[] = [];
const tot = (k: keyof Anno) => annate.reduce((t, y) => t + y[k], 0);
if (!contatori["famiglie nuove (divisioni o immigrati)"]) mai.push("nessuna famiglia nuova: né divisioni né immigrati (servono capanne libere)");
if (finiti.length <= finiti0) mai.push("nessun edificio finito dai cantieri");
if (!tot("trebbiato")) mai.push("nessuna trebbiatura");
if (!tot("fienoUsato")) mai.push("le greggi non hanno mai mangiato fieno");
if (!tot("lupi")) mai.push("nessun capo preso dai lupi");
if (!contatori["passi con animali al lavoro"]) mai.push("nessun animale da lavoro assegnato (il giocatore prudente non li assegna: va fatto a mano)");
if (!contatori["fuoco"] && !contatori["capanne bruciate"]) mai.push("nessun fuoco (né debbio né focolari)");
if (!contatori["capanne riparate"]) mai.push(`nessuna capanna riparata (si ripara sotto lo stato 0,6: con usura 8%/anno arriva dopo ~5 anni)`);
if (!contatori["capanne bruciate"]) mai.push("nessuna capanna bruciata dal focolare");
const st = E.lista.filter((b) => !b.cantiere && b.famiglia !== undefined).map((b) => b.stato);
const statoMedio = st.length ? st.reduce((a, b) => a + b, 0) / st.length : 1;
senzaEffetto.push("usura: solo le capanne si riparano; granai, legnaie, aie e fienili invecchiano senza che nessuno li ripari (manca un lavoro di manutenzione)");
senzaEffetto.push("fauna selvatica (caccia, danni ai campi, lupi veri): nel codice ma non agganciata al mondo");
senzaEffetto.push(`vigne: uva raccolta ${w.prodottiColture.uvaKg} kg, persa ${w.prodottiColture.persoKg} kg, vino in scorta ${e.vinoL} L`);
senzaEffetto.push("letame e pula: si producono ma non servono ancora a niente; gli scudi servono solo per lo scambio; il lino ha la ricetta ma nessun campo");
const FI = e.filiera;
if (FI) for (const [id, m] of Object.entries(FI.mestieri.mestieri)) if (!Object.keys(FI.prodotto).some((k) => k.startsWith(`${id}.`))) mai.push(`${m.nome}: non ha prodotto niente`);
if (tot("fame") > 0) problemi.push(`${tot("fame")} morti di fame in ${annate.length} anni`);
if (tot("freddo") > 0) problemi.push(`${tot("freddo")} morti di freddo in ${annate.length} anni`);
if (tot("persoSenzaAia") > 0) problemi.push(`${Math.round(tot("persoSenzaAia"))} kg di grano persi trebbiando senza aia`);
if (tot("mortiFameGreggi") > 0) problemi.push(`${tot("mortiFameGreggi")} capi delle greggi morti di fame`);
for (const sp of Object.keys(greggi0)) if ((greggi1[sp] ?? 0) < greggi0[sp] * 0.6) problemi.push(`${sp}: da ${greggi0[sp]} a ${greggi1[sp] ?? 0} capi`);

// scambi coi mercanti: totali dalle righe del registro ("mercanti da Veio: presi … in cambio di …")
const scambi: { presi: Record<string, number>; dati: Record<string, number>; n: number } = { presi: {}, dati: {}, n: 0 };
for (const r of w.registro) {
  const m = r.testo.match(/^mercanti (?:da Veio|dalla Tolfa): presi (.*) in cambio di (.*)$/); if (!m) continue;
  scambi.n++;
  for (const [o, t] of [[scambi.presi, m[1]], [scambi.dati, m[2]]] as const) for (const v of t.split(/, (?=[\d.]+ )/)) { const q = v.match(/^([\d.]+) (?:kg di )?(.*)$/); if (q) o[q[2]] = (o[q[2]] ?? 0) + Number(q[1]); }
}
const elenco = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`).join(", ") || "niente";

const righe = [
  `# Collaudo automatico: ${annate.length} anni, seme ${seme}`,
  "",
  "Partita con tutto acceso (case, campi, greggi con pastori, edifici, cantieri). Mosse del giocatore all'inizio:",
  ...azioni.map((a) => `- ${a}`),
  "",
  "## Anno per anno",
  "| anno | persone | famiglie | nati | morti (fame, freddo) | mietuto kg | trebbiato kg | legna kg | fieno max kg | fieno mangiato kg | adulti al lavoro | cibo per giorni |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...annate.map((y, i) => `| ${i + 1} | ${y.pop} | ${y.famiglie} | ${y.nati} | ${y.morti} (${y.fame}, ${y.freddo}) | ${Math.round(y.mietuto)} | ${Math.round(y.trebbiato)} | ${Math.round(y.legna)} | ${y.fienoMax} | ${y.fienoUsato} | ${y.adulti ? Math.round((y.occupati / y.adulti) * 100) : 0}% | ${y.giorniCibo} |`),
  "",
  `Capanne: stato medio ${(statoMedio * 100).toFixed(0)}% · bruciate ${contatori["capanne bruciate"] ?? 0} · riparate ${contatori["capanne riparate"] ?? 0} · edifici crollati ${contatori["edifici crollati"] ?? 0}.`,
  "",
  `Greggi: ${Object.keys(greggi0).map((k) => `${k} ${greggi0[k]}→${greggi1[k] ?? 0}`).join(", ")}. Edifici finiti: ${finiti0}→${finiti.length}, in cantiere ${E.lista.length - finiti.length}.`,
  "",
  ...(FI ? ["## Filiera", `Prodotto: ${Object.entries(FI.prodotto).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ")}.`, "",
    `Attrezzi: ${Object.entries(FI.parco).map(([k, p]) => `${k} ${Math.round(p.n)} (stato ${Math.round(p.stato * 100)}%)`).join(", ")}. In uso: ${FI.voci().map(([k, u]) => `${u.nome} ${Math.round(FI.copertura(k, e) * 100)}%`).join(", ")}.`, ""] : []),
  `Merci: ${FI ? Object.entries(FI.merci).map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`).join(", ") : ""}.`, "",
  `Mercanti (Veio e Tolfa): ${scambi.n} scambi; presi ${elenco(scambi.presi)}; dati ${elenco(scambi.dati)}.`, "",
  `Acqua cattiva: morti ${mortiAcqua}, famiglie malate in media ${(malate / Math.max(1, passiAcqua)).toFixed(1)}.`, "",
  "## Si rompe",
  ...(rotti.length ? rotti.map((r) => `- ${r}`) : ["- niente: nessun errore, salva/carica identico a ogni fine anno"]),
  "",
  "## Problemi (in ordine di gravità)",
  ...(problemi.length ? problemi.map((r) => `- ${r}`) : ["- nessuno"]),
  "",
  "## Non succede mai",
  ...(mai.length ? mai.map((r) => `- ${r}`) : ["- tutto succede almeno una volta"]),
  "",
  "## C'è ma non ha effetto",
  ...senzaEffetto.map((r) => `- ${r}`),
];
console.log(righe.join("\n"));
if (md) writeFileSync(md, righe.join("\n") + "\n");
