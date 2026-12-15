// Mette i modelli degli edifici in un solo file public/edifici/edifici.json che il gioco scarica con una richiesta:
// { props: {tipo: glb base64}, cantieri: {tipo|mucchi: glb base64}, icone: {tipo: png base64} }.
// Uso: node tools/edifici_pacco.mjs [cartella, predefinita prova-edifici/asset]
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2] ?? "prova-edifici/asset";
const leggi = (sub, ext) => Object.fromEntries(readdirSync(join(dir, sub)).filter((f) => f.endsWith(ext)).sort()
  .map((f) => [f.slice(0, -ext.length), readFileSync(join(dir, sub, f)).toString("base64")]));
const pacco = { props: leggi("props", ".glb"), cantieri: leggi("cantieri", ".glb"), icone: leggi("icons", ".png") };
mkdirSync("public/edifici", { recursive: true });
const out = JSON.stringify(pacco);
writeFileSync("public/edifici/edifici.json", out);
console.log(`public/edifici/edifici.json: ${Object.keys(pacco.props).length} edifici, ${(out.length / 1024).toFixed(0)} KB`);
