// Mette i modelli degli edifici in file di testo che il gioco scarica (i glb in base64: le pagine di prova non servono .bin).
// Caricamento per tipo (pacco v2): public/edifici/edifici.json è l'indice, piccolo, con le icone e i mucchi del cantiere
//   { versione: 2, indice: {tipo: "t/<tipo>.json"}, mucchi: glb base64, icone: {tipo: png base64} }
// e ogni tipo (campate comprese) ha il suo file public/edifici/t/<tipo>.json = { props: glb base64, cantiere?: glb base64 },
// scaricato solo quando nel mondo c'è un edificio di quel tipo o il giocatore lo sceglie nel vassoio.
// Uso: node tools/edifici_pacco.mjs [cartella, predefinita prova-edifici/asset]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2] ?? "prova-edifici/asset";
const b64 = (p) => readFileSync(p).toString("base64");
const tipi = readdirSync(join(dir, "props")).filter((f) => f.endsWith(".glb")).map((f) => f.slice(0, -4)).sort();
const icone = Object.fromEntries(readdirSync(join(dir, "icons")).filter((f) => f.endsWith(".png")).sort().map((f) => [f.slice(0, -4), b64(join(dir, "icons", f))]));
rmSync("public/edifici/t", { recursive: true, force: true });
mkdirSync("public/edifici/t", { recursive: true });
const indice = {};
let tot = 0;
for (const t of tipi) {
  const c = join(dir, "cantieri", `${t}.glb`);
  const f = JSON.stringify({ props: b64(join(dir, "props", `${t}.glb`)), ...(existsSync(c) ? { cantiere: b64(c) } : {}) });
  writeFileSync(`public/edifici/t/${t}.json`, f); indice[t] = `t/${t}.json`; tot += f.length;
}
const out = JSON.stringify({ versione: 2, indice, mucchi: b64(join(dir, "cantieri", "mucchi.glb")), icone });
writeFileSync("public/edifici/edifici.json", out);
console.log(`public/edifici/edifici.json: indice ${(out.length / 1024).toFixed(0)} KB, ${tipi.length} tipi in public/edifici/t/ (${(tot / 1024).toFixed(0)} KB in tutto, scaricati a richiesta)`);
