// Esecuzione del banco strategico con le misure richieste: tempo, memoria, coerenza (libro dei conti a ogni
// stagione), determinismo (due corse uguali; salvataggio a metà e ripresa uguale alla corsa intera).
import datiItalia from "../../data/strategia/italia_753.json";
import regole from "../../data/strategia/regole_eta_regia.json";
import economia from "../../data/economia/eta_regia.json";
import type { EconomiaDati } from "../core/economy";
import { avanza, carica, contesto, crea, fmtAnno, fotografa, impronta, salva, verificaConti, totG, type Contesto, type DatiMondo, type Difesa, type Stato, NOMI_STAGIONE } from "./mondo";

export interface Opzioni { anni: number; seme: number; scala?: number; controlli?: boolean }
export interface Risultato {
  S: Stato; C: Contesto; anni: number; seme: number; scala: number;
  ms: number; msPerAnno: number; heapMB: number; salvataggioKB: number; impronta: string;
  determinismo: { stessaCorsa: boolean; ripresa: boolean } | null;
  stagioniControllate: number; errori: string[]; riassunto: string; sintesi: string;
}

/** Copie del mondo spostate a est, senza contatti tra loro: misura come cresce il costo con più insediamenti. */
export function datiScalati(scala: number): DatiMondo {
  const D = datiItalia as unknown as DatiMondo;
  if (scala <= 1) return D;
  const out: DatiMondo = { popoli: [], insediamenti: [], sitiLiberi: [], affinita: [], eventiStorici: [] };
  for (let k = 0; k < scala; k++) {
    const suf = k ? ` ${k + 1}` : "", sp = k * 10;
    out.popoli.push(...D.popoli.map((p) => ({ ...p, id: p.id + suf, capitale: p.capitale + suf })));
    out.insediamenti.push(...D.insediamenti.map((i) => ({ ...i, nome: i.nome + suf, popolo: i.popolo + suf, lon: i.lon + sp })));
    out.sitiLiberi.push(...D.sitiLiberi.map((s) => ({ ...s, nome: s.nome + suf, lon: s.lon + sp })));
    out.affinita.push(...D.affinita.map((a) => ({ ...a, a: a.a + suf, b: a.b + suf })));
    out.eventiStorici.push(...D.eventiStorici.map((e) => ({ ...e, sito: e.sito + suf, popolo: e.popolo + suf, da: e.da + suf })));
    (out.fiumi ??= []).push(...(D.fiumi ?? []).map((f) => ({ ...f, punti: f.punti.map(([la, lo]) => [la, lo + sp] as [number, number]), passaggi: f.passaggi.map((g) => ({ ...g, lon: g.lon + sp })) })));
  }
  return out;
}

export function esegui(o: Opzioni): Risultato {
  const scala = o.scala ?? 1;
  const C = contesto(datiScalati(scala), regole, economia as unknown as EconomiaDati);
  const tFine = o.anni * 365;
  // 1) corsa misurata, senza controlli
  const h0 = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  const S = crea(C, o.seme);
  avanza(S, C, tFine);
  const ms = performance.now() - t0;
  const heapMB = (process.memoryUsage().heapUsed - h0) / 1048576;
  const testo = salva(S), imp = impronta(S);
  const errori: string[] = [];
  let determinismo: Risultato["determinismo"] = null, stagioni = 0;
  if (o.controlli) {
    // 2) stessa corsa con il libro dei conti controllato a ogni stagione
    const S2 = crea(C, o.seme), f0 = fotografa(S2), c0 = structuredClone(S2.conti);
    avanza(S2, C, tFine, (x) => { stagioni++; const e = verificaConti(x, f0, c0); if (e.length && errori.length < 20) errori.push(`${fmtAnno(annoDiS(C, x))}, ${NOMI_STAGIONE[stagioneDi(C, x)]}: ${e.join("; ")}`); });
    // 3) salvataggio a metà, ricarica da testo, ripresa
    const S3 = crea(C, o.seme);
    avanza(S3, C, Math.floor(tFine / 2));
    const S4 = carica(salva(S3));
    avanza(S4, C, tFine);
    determinismo = { stessaCorsa: impronta(S2) === imp, ripresa: impronta(S4) === imp };
    if (!determinismo.stessaCorsa) errori.push("due corse con lo stesso seme danno risultati diversi");
    if (!determinismo.ripresa) errori.push("salvare a metà e riprendere dà un risultato diverso");
  }
  const r: Risultato = { S, C, anni: o.anni, seme: o.seme, scala, ms, msPerAnno: ms / o.anni, heapMB, salvataggioKB: testo.length / 1024, impronta: imp, determinismo, stagioniControllate: stagioni, errori, riassunto: "", sintesi: "" };
  r.sintesi = sintesi(r);
  r.riassunto = [
    `Banco strategico: ${o.anni} anni, seme ${o.seme}, scala ×${scala} (${S.ins.length} luoghi, ${S.popoli.length} popoli)`,
    `tempo ${ms.toFixed(0)} ms (${r.msPerAnno.toFixed(2)} ms per anno) · memoria heap +${heapMB.toFixed(1)} MB · salvataggio ${r.salvataggioKB.toFixed(0)} kB · impronta ${imp}`,
    determinismo ? `determinismo: stessa corsa ${determinismo.stessaCorsa ? "uguale" : "DIVERSA"}, ripresa da salvataggio ${determinismo.ripresa ? "uguale" : "DIVERSA"}` : "",
    o.controlli ? `coerenza: ${stagioni} stagioni controllate, ${errori.length ? `${errori.length} ERRORI\n  ${errori.join("\n  ")}` : "nessuna merce, persona o soldato dal nulla"}` : "",
    r.sintesi,
  ].filter(Boolean).join("\n");
  return r;
}
const annoDiS = (C: Contesto, S: Stato) => C.annoInizio + Math.floor((C.giornoInizio + S.t) / 365);
const stagioneDi = (C: Contesto, S: Stato) => { const g = (C.giornoInizio + S.t) % 365; return g >= 334 ? 3 : g >= 243 ? 2 : g >= 151 ? 1 : g >= 59 ? 0 : 3; };

function sintesi(r: Risultato) {
  const { S } = r, ultimo = S.anni[S.anni.length - 1], primo = S.anni[0];
  const righe = S.popoli.map((p) => `${p.nome.padEnd(28)} ${String(primo.pop[p.id]).padStart(7)} → ${String(ultimo.pop[p.id]).padStart(7)} ab. · ${ultimo.insediamenti[p.id]} insed.${p.estinto ? " (scomparsi)" : ""}`);
  const conta = (t: string) => S.cronaca.filter((v) => v.tipo === t).length;
  return [
    `popolazione ${primo.pop.reduce((a, b) => a + b, 0)} → ${ultimo.pop.reduce((a, b) => a + b, 0)} · guerre ${conta("guerra")}, battaglie ${conta("battaglia") + conta("razzia") + conta("conquista") + conta("distruzione")}, conquiste ${conta("conquista")}, distruzioni ${conta("distruzione")}, colonie ${conta("fondazione")}, alleanze ${conta("alleanza")}, tregue ${conta("pace")}`,
    `morti di fame ${S.conti.mortiFame}, in guerra ${S.conti.mortiGuerra}, nati ${S.conti.nati}, morti ${S.conti.morti}`,
    ...righe,
  ].join("\n");
}

// ---------------------------------------------------------------- cronologia leggibile
export function cronologiaMd(r: Risultato): string {
  const { S, C } = r, out: string[] = [];
  const a0 = C.annoInizio, a1 = a0 + r.anni;
  out.push(`# Cronologia simulata dell'Italia centrale, ${fmtAnno(a0)} – ${fmtAnno(a1)}`, "");
  out.push(`Banco di prova strategico senza grafica (seme ${r.seme}). **Questa è una storia simulata, non la storia vera**: le regole sono uguali per tutti i popoli (Roma compresa), i numeri di partenza sono quasi tutti [Ipotesi]. Serve a vedere se le regole producono una storia plausibile e senza nulla creato dal nulla.`, "");
  out.push("## Misure", "");
  out.push("| Misura | Valore |", "| --- | --- |");
  out.push(`| Popoli / luoghi (insediamenti + siti liberi) | ${S.popoli.length} / ${S.ins.length} |`);
  out.push(`| Tempo per ${r.anni} anni (Node, server) | ${r.ms.toFixed(0)} ms (${r.msPerAnno.toFixed(2)} ms per anno) |`);
  out.push(`| Memoria heap usata dalla corsa | ${r.heapMB.toFixed(1)} MB (indicativa, il garbage collector non è forzato) |`);
  out.push(`| Salvataggio a fine corsa (JSON, cronaca compresa) | ${r.salvataggioKB.toFixed(0)} kB |`);
  if (r.determinismo) out.push(`| Determinismo: due corse con lo stesso seme | ${r.determinismo.stessaCorsa ? "identiche" : "DIVERSE"} (impronta ${r.impronta}) |`, `| Determinismo: salva a metà, ricarica, riprendi | ${r.determinismo.ripresa ? "identico alla corsa intera" : "DIVERSO"} |`);
  out.push(`| Coerenza (merci, persone, soldati) controllata a ogni stagione | ${r.stagioniControllate} stagioni, ${r.errori.length ? `${r.errori.length} errori` : "nessun errore"} |`, "");
  out.push("## Popolazione per popolo, ogni 10 anni", "");
  const passi = S.anni.filter((_, k) => k % 10 === 0 || k === S.anni.length - 1);
  out.push(`| Popolo | ${passi.map((a) => fmtAnno(a.anno)).join(" | ")} |`, `| --- | ${passi.map(() => "---").join(" | ")} |`);
  for (const p of S.popoli) out.push(`| ${p.nome} | ${passi.map((a) => `${a.pop[p.id]} (${a.insediamenti[p.id]})`).join(" | ")} |`);
  out.push("", "Tra parentesi il numero di insediamenti. Comprende i soldati in campagna.", "");
  out.push("## Opere alla fine dei 100 anni", "");
  out.push("Fortificazioni dell'età regia: palizzata, fossato, terrapieno (le mura in pietra vengono più tardi). Numero di insediamenti con l'opera in buono stato (oltre metà).", "");
  out.push("| Popolo | Insediamenti | Palizzata | Fossato | Terrapieno | Strade aperte |", "| --- | --- | --- | --- | --- | --- |");
  for (const p of S.popoli) {
    const ins = S.ins.filter((i) => i.attivo && i.popolo === p.id), n = (d: Difesa) => ins.filter((i) => i.difese[d] > 0.5).length;
    out.push(`| ${p.nome} | ${ins.length} | ${n("palizzata")} | ${n("fossato")} | ${n("terrapieno")} | ${S.strade.filter((x) => x.popolo === p.id).length} |`);
  }
  out.push("", `Strade battute aperte: ${S.strade.length}, in tutto ${S.strade.reduce((a, x) => a + x.km, 0)} km.`, "");
  for (const x of S.strade) out.push(`- ${fmtAnno(x.anno)}: ${S.ins[x.a].nome} – ${S.ins[x.b].nome}, ${x.km} km (${S.popoli[x.popolo].nome})`);
  out.push("");
  if (C.passaggi.length) {
    out.push("### Passaggi sul Tevere", "", "| Passaggio | Tipo | Ponte alla fine | Primo ponte |", "| --- | --- | --- | --- |");
    C.passaggi.forEach((g, k) => {
      const primo = S.cronaca.find((v) => v.tipo === "ponte" && v.testo.includes(g.nome) && v.testo.includes("costruiscono"));
      out.push(`| ${g.nome} | ${g.tipo} | ${S.passaggi[k].ponte >= 0.5 ? `sì (${Math.round(S.passaggi[k].ponte * 100)}%)` : S.passaggi[k].ponte > 0 ? `in rovina (${Math.round(S.passaggi[k].ponte * 100)}%)` : "no"} | ${primo ? fmtAnno(primo.anno) : "—"} |`);
    });
    out.push("", "Il fiume si passa solo a guadi, traghetti e ponti; da dicembre a maggio i guadi in piena costano giorni. La tradizione pone il primo ponte di Roma, il Sublicio, sotto Anco Marzio verso il 640 a.C. [Probabile]: un ponte molto più antico qui è un segnale che le regole lo rendono troppo facile.", "");
  }
  out.push("## Eventi, decennio per decennio", "");
  out.push("Sono riportati gli eventi principali (guerre, conquiste, alleanze, tregue, colonie, prime rotte commerciali, strade, fortificazioni delle città maggiori, carestie gravi). Le battaglie minori e le razzie sono contate a fine decennio.", "");
  for (let d = a0; d < a1; d += 10) {
    const dec = S.cronaca.filter((v) => v.anno >= d && v.anno < d + 10);
    if (!dec.length) continue;
    out.push(`### ${fmtAnno(d)} – ${fmtAnno(d + 9)}`, "");
    const minori: Record<string, number> = {};
    for (const v of dec) {
      if (v.peso >= 3 || (v.peso >= 2 && !["battaglia", "razzia", "carestia"].includes(v.tipo))) out.push(`- **${fmtAnno(v.anno)}** — ${v.testo}`);
      else minori[v.tipo] = (minori[v.tipo] ?? 0) + 1;
    }
    const m = Object.entries(minori).map(([k, n]) => `${n} ${nomeTipo(k, n)}`);
    if (m.length) out.push(`- Inoltre: ${m.join(", ")}.`);
    const fine = S.anni.find((a) => a.anno === d + 9) ?? S.anni[S.anni.length - 1];
    if (fine) out.push(`- Fine decennio: ${fine.pop.reduce((a, b) => a + b, 0)} abitanti in tutto, ${fine.guerre} guerre in corso, scambi dell'ultimo anno per un valore di ${Math.round(fine.scambiValore)} (unità di farro).`);
    out.push("");
  }
  out.push("## Confronto con la tradizione (solo come controllo di plausibilità)", "");
  out.push("La tradizione liviana per questo secolo racconta: Romolo in guerra con Caenina, Antemnae e Crustumerium, poi con i Sabini di Tito Tazio (che si fondono con i Romani), poi con Fidene e Veio; Numa in pace; Tullo Ostilio che distrugge Alba Longa e ne porta gli abitanti a Roma (metà del VII secolo); Cuma fondata dai Greci intorno al 740-725 a.C. [Probabile per Cuma; la tradizione su Roma è leggenda con un fondo storico incerto]. Il banco non contiene nessuno di questi eventi tranne la fondazione di Cuma: se eventi simili emergono, le regole producono il tipo giusto di storia; se non emergono, non è un errore, ma va guardato perché.", "");
  const roma = S.popoli.find((p) => p.chiave === "roma");
  if (roma) {
    const vRoma = S.cronaca.filter((v) => v.tipo !== "commercio" && (v.testo.includes(roma.nome) || /\bRoma\b/.test(v.testo)));
    out.push(`Eventi che toccano Roma in questa corsa (commercio escluso): ${vRoma.length}.`, "");
    for (const v of vRoma.slice(0, 30)) out.push(`- ${fmtAnno(v.anno)}: ${v.testo}`);
    out.push("");
  }
  out.push("## Limiti noti di questa versione", "");
  out.push("- Solo il Tevere è un ostacolo (Aniene e gli altri fiumi no); i ponti non si distruggono in guerra; i nemici non bloccano i passaggi.");
  out.push("- La legna serve solo alle opere; quella dei focolari è data per raccolta a parte. Il bosco non si consuma.");
  out.push("- Tecniche dall'uso: palizzate → carpenteria → travi squadrate → ponte di legno; soglie di esperienza e diffusione ai vicini sono [Ipotesi], tarate sul Sublicio (~640 a.C.).");
  out.push("- Territori fissi: ogni insediamento ha la terra di un cerchio grande metà della distanza dal vicino più vicino; non si disbosca e i confini non si spostano.");
  out.push("- Le leghe (Latini, Etruschi del sud) sono trattate come un solo popolo; in realtà erano città indipendenti [Probabile].");
  out.push("- Niente rivolte interne, personaggi, religione, malattie; il commercio non rivende merci comprate altrove.");
  out.push("- Sanniti e popoli interni non raggiungono il sale del mare Adriatico, che è fuori mappa: la loro carenza di sale è un effetto del bordo della mappa.");
  out.push("");
  return out.join("\n");
}
const nomeTipo = (k: string, n: number) => ({ battaglia: n > 1 ? "battaglie respinte" : "battaglia respinta", razzia: n > 1 ? "razzie" : "razzia", carestia: n > 1 ? "carestie locali" : "carestia locale", ponte: n > 1 ? "riparazioni di ponti" : "riparazione di un ponte", difesa: n > 1 ? "fortificazioni di villaggi minori completate o riparate" : "fortificazione di un villaggio minore",
  bottega: n > 1 ? "botteghe del carpentiere aperte o riparate" : "bottega del carpentiere aperta o riparata", sequestro: n > 1 ? "carovane sequestrate" : "carovana sequestrata", migrazione: n > 1 ? "migrazioni interne" : "migrazione interna", capitale: "cambi di capitale", abbandono: "abbandoni" } as Record<string, string>)[k] ?? k;
export { totG };
