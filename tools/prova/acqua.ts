// Misure sull'acqua del gioco, da lanciare prima e dopo ogni modifica.
// esbuild tools/prova/acqua.ts --bundle --platform=node --format=esm --outfile=/tmp/acqua.mjs && node /tmp/acqua.mjs clima|piene|falda   (dalla cartella del repository)
import { readFileSync } from "node:fs";
import { expandBase, parseBase } from "../../src/core/base";
import { faldaM } from "../../src/core/edifici";
import { ETA_REGIA } from "../../src/core/era";
import { scavaRuscelli } from "../../src/core/ruscelli";
import { World } from "../../src/core/world";

const J = (n: string) => JSON.parse(readFileSync(`data/terrain/${n}`, "utf8")), b = readFileSync("data/terrain/palatino_base.bin");
const R = scavaRuscelli(expandBase(parseBase(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), 200), J("palatino_acque.json"), J("palatino_ruscelli.json")), DAY = ETA_REGIA.tickPerGiorno;
const ha = (n: number) => ((n * 4) / 10000).toFixed(1);
const cosa = process.argv[2] ?? "piene";
if (cosa === "clima") {
  // due anni di sola terra e acqua: palude del Foro e due buche di 1,5 m partite vuote
  const nudo = { ...ETA_REGIA, economia: undefined, edifici: undefined, ponti: undefined, chiatte: undefined, mercato: undefined, case: undefined, greggi: undefined, filiera: undefined, terra: undefined, colture: undefined, fauna: undefined, animaliLavoro: undefined, mestieri: undefined, bosco: undefined, fuoco: undefined } as unknown as typeof ETA_REGIA;
  const w = new World(R.grid, nudo, 1, R.acque), S = w.size, F = J("palatino_acque.json").sorgenti[0];
  const foro = () => { let n = 0; for (let y = F.y - 190; y <= F.y + 190; y++) for (let x = F.x - 260; x <= F.x + 190; x++) { const i = y * S + x; if (w.water[i] >= 50 && !w.waterSim.river[i]) n++; } return ha(n); };
  const cerca = (suolo: number) => { for (let y = 200; y < 1300; y += 10) for (let x = 100; x < 1400; x += 10) { const i = y * S + x; let ok = w.height[i] > 900 && w.soil[i] === suolo; for (let a = -12; a <= 12 && ok; a += 4) for (let c = -12; c <= 12 && ok; c += 4) { const k = i + a * S + c; ok = !w.water[k] && Math.abs(w.height[k] - w.height[i]) < 40; } if (ok) return i; } return -1; };
  const buche = [["tufo", cerca(0)], ["terra di fiume", cerca(2)]] as const;
  for (const [, c] of buche) { const q = w.height[c]; for (let y = -5; y < 5; y++) for (let x = -5; x < 5; x++) w.height[c + y * S + x] = q - 150; }
  const mm = (c: number) => { let s = 0; for (let y = -5; y < 5; y++) for (let x = -5; x < 5; x++) s += w.water[c + y * S + x]; return Math.round(s / 100); };
  for (let d = 30; d <= 730; d += 30) { while (w.tick < d * DAY) w.step(); console.log(`giorno dell'anno ${w.calendar().giorno}: palude ${foro()} ha; ${buche.map(([n, c]) => `${n} ${mm(c)} mm`).join("; ")}; riquadri svegli ${w.waterSim.lastActive}`); }
} else {
  const w = new World(R.grid, ETA_REGIA, 1, R.acque), S = w.size, H = w.height; for (let i = 0; i < 300; i++) w.step();
  const E = w.edifici!;
  if (cosa === "piene") for (const l of [700, 800, 850, 900, 950, 1000, 1100, 1200, 1300]) {
    // celle più basse del livello e collegate al letto del Tevere
    const v = new Uint8Array(S * S), q: number[] = []; for (let i = 0; i < S * S; i++) if (w.waterSim.river[i]) { v[i] = 1; q.push(i); }
    let n = 0; while (q.length) { const i = q.pop()!, x = i % S; for (const j of [x ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) if (j >= 0 && j < S * S && !v[j] && H[j] < l) { v[j] = 1; n++; q.push(j); } }
    let campi = 0; for (const p of w.economia!.posti) if (p.tipo === "campo") for (const k of w.celleDelPosto(p) ?? []) if (v[k]) campi++;
    console.log(`Tevere a ${l / 100} m: allagati ${ha(n)} ha, campi ${ha(campi)} ha, edifici ${E.lista.filter((e) => v[e.y * S + e.x]).length} su ${E.lista.length}`);
  } else {
    let n = 0, ok = 0, max = 0; for (let y = 20; y < S - 20; y += 25) for (let x = 20; x < S - 20; x += 25) { if (w.water[y * S + x]) continue; n++; if (faldaM(E.dati, { x0: x, y0: y, w: 2, h: 2 }, w) <= 20) { ok++; max = Math.max(max, H[y * S + x]); } }
    console.log(`pozzo possibile nel ${Math.round((100 * ok) / n)}% dei punti asciutti, fino a quota ${Math.round(max / 100)} m`);
    const case_ = E.lista.filter((e) => e.famiglia !== undefined); for (const e of case_.slice(0, 4)) console.log(`${e.tipo}: quota ${H[e.y * S + e.x] / 100} m, falda a ${faldaM(E.dati, { x0: e.x, y0: e.y, w: 2, h: 2 }, w).toFixed(0)} m`);
    const d = case_.map((e) => { let m = 1e9; for (let y = 0; y < S; y += 2) for (let x = 0; x < S; x += 2) if (w.water[y * S + x] >= 50) m = Math.min(m, Math.hypot(x - e.x, y - e.y) * 2); return m; });
    console.log(`acqua più vicina alle ${case_.length} case: da ${Math.round(Math.min(...d))} a ${Math.round(Math.max(...d))} m in linea d'aria; persone ${w.economia!.popolazione()}`);
  }
}
