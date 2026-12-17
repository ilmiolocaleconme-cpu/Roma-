// npm run strategia -- [--anni 100] [--seme 1] [--semi 1] [--scala 1] [--md docs/strategia/cronologia_753.md]
// Banco di prova strategico: 100 anni di Italia centrale senza grafica. Misura tempo, memoria, coerenza e determinismo.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { esegui, cronologiaMd } from "../src/strategia/banco";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const anni = Number(arg("anni", "100")), seme = Number(arg("seme", "1")), semi = Number(arg("semi", "1")), scala = Number(arg("scala", "1"));
const md = arg("md", "");
const r = esegui({ anni, seme, scala, controlli: true });
console.log(r.riassunto);
if (semi > 1) {
  for (let s = seme + 1; s < seme + semi; s++) { const x = esegui({ anni, seme: s, scala, controlli: true }); console.log(`\n--- seme ${s}\n${x.sintesi}`); }
}
if (md) { mkdirSync(dirname(md), { recursive: true }); writeFileSync(md, cronologiaMd(r)); console.log(`\ncronologia scritta in ${md}`); }
if (r.errori.length) process.exit(1);
