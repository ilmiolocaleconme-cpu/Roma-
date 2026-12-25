// Prova delle botteghe: costruisce tutti gli edifici di produzione con cantieri veri e dice, per ognuno, cosa produce, cosa
// viaggia fino al deposito, quanto spesso lavora davvero e perché si ferma. Serve prima e dopo ogni modifica alla filiera.
// npm run botteghe -- [--anni 2] [--seme 1] [--legna 60000] [--materie 1]
// --legna: kg di legna regalati all'inizio (qui nessuno apre zone di taglio, quindi col tempo finisce: è voluto)
// --materie 1: a metà del primo anno regala uva, olive, latte, pelli, minerali… così si vedono anche le ricette rare
import { readFileSync } from "node:fs";
import { expandBase, parseBase, VEG } from "../src/core/base";
import { ETA_REGIA } from "../src/core/era";
import { World } from "../src/core/world";
import { cellaDelPasso, passoAttivo, PASSI } from "../src/sim/officine";
import { meteAbitanti } from "../src/sim/mete";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const anni = Number(arg("anni", "2")), seme = Number(arg("seme", "1")), legna = Number(arg("legna", "60000")), materie = arg("materie", "0") === "1";
const raw = readFileSync(new URL("../data/terrain/palatino_base.bin", import.meta.url));
const acque = JSON.parse(readFileSync(new URL("../data/terrain/palatino_acque.json", import.meta.url), "utf8"));
const nuovo = () => { const w = new World(expandBase(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 200), ETA_REGIA, seme, acque); w.cantieriAttivi = true; return w; };
const SETT = ETA_REGIA.tickPerGiorno * 7, TIPI = Object.keys(PASSI);
const tondo = (o: Record<string, number>) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v < 10 ? Math.round(v * 10) / 10 : Math.round(v)])));
const piu = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

// ---------- 1. partita nuova senza toccare niente ----------
{
  const w = nuovo(), F = w.economia!.filiera!, E = w.edifici!, S = w.size;
  let viaggi = 0;
  const g = () => meteAbitanti(w).filter((q) => w.economia!.posti.find((p) => p.id === q.posto)?.mestiere === "raccoglitore");
  console.log("PARTITA NUOVA — edifici:", [...new Set(E.lista.map((b) => b.tipo))].join(", "));
  for (let i = 0; i < 120; i++) w.step();
  const r = g()[0]; console.log("raccoglitori mandati a:", r?.celle ? VEG[w.veg[r.celle[0]]] : "nessun posto");
  console.log("dove si può costruire (quota della mappa):");
  for (const t of TIPI) {
    let ok = 0, n = 0; const no: Record<string, number> = {};
    for (let y = 20; y < S - 20; y += 14) for (let x = 20; x < S - 20; x += 14) { n++; const p = E.prova(w.mondoEdifici(), t, x, y, 0) as { ok: boolean; motivo?: string }; if (p.ok) ok++; else piu(no, String(p.motivo)); }
    const primo = Object.entries(no).sort((a, b) => b[1] - a[1])[0];
    console.log(`  ${t.padEnd(20)}${String(Math.round((ok / n) * 100)).padStart(3)}%  ${primo ? `(no: ${primo[0]})` : ""}`);
  }
  for (let i = 0; i < SETT * 8; i++) { w.step(); if (F.trasporti.viaggi.length) viaggi++; }
  console.log(`dopo 8 settimane senza costruire: prodotto ${tondo(F.prodotto)}, tick con qualcuno in viaggio ${viaggi}`);
}

// ---------- 2. tutte le botteghe, coi cantieri veri ----------
const w = nuovo(), e = w.economia!, F = e.filiera!, E = w.edifici!, S = w.size;
e.granaio.legna += legna;
F.prodotto["lavoroDiCasa.vasiImpasto"] = 400; // apre il vasaio
for (const t of ["deposito", ...TIPI.filter((x) => x !== "deposito")]) {
  let fatto = false;
  for (let r = 30; r < 700 && !fatto; r += 4) for (let a = 0; a < 40 && !fatto; a++) {
    const x = Math.round(S / 2 + 185 + r * Math.cos((a / 40) * 2 * Math.PI)), y = Math.round(S / 2 + r * Math.sin((a / 40) * 2 * Math.PI));
    if (x < 9 || y < 9 || x > S - 9 || y > S - 9 || !E.prova(w.mondoEdifici(), t, x, y, 0).ok) continue;
    w.enqueue({ kind: "edificio", tick: w.tick + 1, tipo: t, x, y, rot: 0 }); w.step(); fatto = true;
  }
  if (!fatto) console.log("nessun posto per", t);
}
const giunto: Record<string, number> = {}, consegna = F.consegna.bind(F);
F.consegna = (q, o) => { for (const [m, n] of Object.entries(o)) piu(giunto, m, n); consegna(q, o); };
const visti = new Set<object>(), T: Record<string, { stati: Record<string, number>; mezzi: Record<string, number>; prodotti: Record<string, number>; alPasso: [number, number] }> = {};
const di = (t: string) => (T[t] ??= { stati: {}, mezzi: {}, prodotti: {}, alPasso: [0, 0] });
const bottega = (id: number) => { const p = e.posti.find((q) => q.id === id); return p?.tipo === "bottega" && p.edificio !== undefined ? E.lista.find((b) => b.id === p.edificio) : undefined; };
for (let i = 1; i <= SETT * 52 * anni; i++) {
  if (materie && i === SETT * 25) for (const [m, q] of Object.entries({ lana: 160, latte: 900, uva: 2400, olive: 900, pelliOvine: 500, pelliBovine: 300, corteccia: 500, cuoio: 45, robbia: 60, guado: 160, mineraleFerro: 80, mineraleRame: 40, stagno: 1, fibre: 60, tessuto: 26 })) F.aggiungi(m, q);
  w.step();
  for (const v of F.trasporti.viaggi) if (!visti.has(v)) { visti.add(v); const b = bottega(v.posto); if (b) piu(di(b.tipo).mezzi, v.mezzo); }
  if (i % 211 === 0 && w.momentoDelGiorno()?.momento === "giorno") for (const q of meteAbitanti(w)) {
    const b = bottega(q.posto), k = b && !b.cantiere && PASSI[b.tipo] ? passoAttivo(w, b.tipo) : -1; if (!b || k < 0 || !q.celle?.length) continue;
    const [cx, cy] = cellaDelPasso(w, b, PASSI[b.tipo][k].pos), d = Math.min(...Array.from(q.celle, (c) => Math.hypot((c % S) - cx, Math.floor(c / S) - cy))) * (w.cellCm / 100);
    di(b.tipo).alPasso[1]++; if (d < 3) di(b.tipo).alPasso[0]++;
  }
  if (i % SETT === SETT - 1) for (const b of E.lista) {
    const p = e.posti.find((q) => q.tipo === "bottega" && q.edificio === b.id), es = p && F.esiti.get(p.id); if (!p || b.cantiere) continue;
    const q = Object.values(es?.prodotti ?? {}).reduce((t, x) => t + x, 0);
    for (const [m, n] of Object.entries(es?.prodotti ?? {})) piu(di(b.tipo).prodotti, m, n);
    piu(di(b.tipo).stati, es?.ricette.length ? (q > 0.01 ? "produce" : "lavora ma non esce quasi niente") : es?.fermo ?? "nessuno al lavoro");
  }
}
console.log(`\nTUTTE LE BOTTEGHE — ${anni} anni, seme ${seme}. Settimane per stato (fotografia di fine settimana: chi finisce prima risulta fermo)`);
for (const [t, r] of Object.entries(T)) console.log(`${t}\n  settimane ${JSON.stringify(r.stati)}\n  viaggi ${JSON.stringify(r.mezzi)} · persone mandate al passo giusto ${r.alPasso[0]} su ${r.alPasso[1]}`);
console.log("arrivato al deposito:", tondo(giunto)); console.log("ancora nei piazzali:", JSON.stringify([...F.trasporti.piazzali.values()]));
console.log(`legna rimasta ${Math.round(e.granaio.legna)} kg · riserva intoccabile ${F.dati.riservaLegnaKgFamiglia * e.famiglie.length} kg · persone ${e.popolazione()}`);
