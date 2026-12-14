// npm run bilancio -- --anni 100 --semi 20 [--strategie prudente,avida] [--distanza 1500] [--json file]
import { writeFileSync } from "node:fs";
import datiEtaRegia from "../data/economia/eta_regia.json";
import type { EconomiaDati } from "../src/core/economy";
import { partita, rileva, STRATEGIE, Strategia } from "../src/core/bilancio";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const anni = Number(arg("anni", "100")), semi = Number(arg("semi", "20")), distanza = Number(arg("distanza", "0"));
const strategie = arg("strategie", Object.keys(STRATEGIE).join(",")).split(",") as Strategia[];
const dati = datiEtaRegia as unknown as EconomiaDati;
const t0 = performance.now();
const risultati: Record<string, unknown> = {};
for (const s of strategie) {
  const t = performance.now();
  const ps = Array.from({ length: semi }, (_, k) => partita(dati, s, k + 1, anni, distanza));
  const ms = performance.now() - t;
  const fin = ps.map((p) => p.anni[anni - 1].popolazione).sort((a, b) => a - b);
  const conta: Record<string, number> = {};
  const esempi: Record<string, string> = {};
  for (const p of ps) { const visti = new Set<string>(); for (const g of rileva(p)) { if (!visti.has(g.tipo)) conta[g.tipo] = (conta[g.tipo] ?? 0) + 1; visti.add(g.tipo); esempi[g.tipo] ??= `seme ${p.seme}: ${g.testo}`; } }
  const media = (f: (a: (typeof ps)[0]["anni"][0]) => number, da = 0, a = anni) => ps.reduce((t, p) => t + p.anni.slice(da, a).reduce((u, y) => u + f(y), 0) / (a - da), 0) / ps.length;
  const pop10 = ps.map((p) => p.anni[Math.min(9, anni - 1)].popolazione).sort((a, b) => a - b);
  console.log(`\n== ${s}: ${STRATEGIE[s]} (${semi} partite × ${anni} anni${distanza ? `, posti nuovi a ${distanza} m` : ""} in ${(ms / 1000).toFixed(2)} s)`);
  console.log(`popolazione iniziale ~${ps[0].anni[0].popolazione + 0} · dopo 10 anni mediana ${pop10[semi >> 1]} · alla fine min ${fin[0]}, mediana ${fin[semi >> 1]}, max ${fin[semi - 1]}`);
  console.log(`estinte ${ps.filter((p) => p.estinta).length}/${semi} · copertura cibo media ${(media((y) => y.copertura) * 100).toFixed(1)}% · morti di fame/anno ${media((y) => y.mortiFame).toFixed(1)} · di freddo/anno ${media((y) => y.mortiFreddo).toFixed(1)}`);
  console.log(`adulti al lavoro ${(media((y) => y.occupazione) * 100).toFixed(0)}% · scorte a fine anno: cibo ${media((y) => y.anniDiScorta.cibo).toFixed(2)} anni, legna ${media((y) => y.anniDiScorta.legna).toFixed(2)} anni · raccolto perso ${media((y) => y.persoHa).toFixed(1)} ha/anno`);
  for (const [k, n] of Object.entries(conta)) console.log(`  ⚠ ${k}: ${n}/${semi} partite — es. ${esempi[k]}`);
  if (!Object.keys(conta).length) console.log("  nessun segnale");
  risultati[s] = { ms, finale: fin, segnali: conta, esempi, partite: ps.map((p) => ({ seme: p.seme, estinta: p.estinta, pop: p.anni.map((y) => y.popolazione), copertura: p.anni.map((y) => +y.copertura.toFixed(3)) })) };
}
console.log(`\ntotale ${((performance.now() - t0) / 1000).toFixed(2)} s`);
const out = arg("json", "");
if (out) writeFileSync(out, JSON.stringify({ anni, semi, risultati }, null, 1));
