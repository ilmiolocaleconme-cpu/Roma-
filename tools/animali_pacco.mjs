// Mette i modelli degli animali delle greggi (un .glb compresso per specie + .json con le clip) in un solo file
// public/animali/animali.json che il gioco scarica con una richiesta: { glb: {specie: base64}, meta: {specie: {clip}} }.
// Uso: node tools/animali_pacco.mjs [cartella dei modelli, predefinita prova-animali/asset/animals]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2] ?? "prova-animali/asset/animals";
const SPECIE = ["pecora", "capra", "maiale", "bue", "asino", "cavallo", "cane"]; // stesse di SPECIE_DISEGNO in src/render/animali.ts
const glb = {}, meta = {};
for (const id of SPECIE) {
  glb[id] = readFileSync(join(dir, `${id}.glb`)).toString("base64");
  const m = JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8"));
  meta[id] = { clip: m.clip, altezza_garrese_m: m.altezza_garrese_m };
}
mkdirSync("public/animali", { recursive: true });
const out = JSON.stringify({ glb, meta });
writeFileSync("public/animali/animali.json", out);
console.log(`public/animali/animali.json: ${SPECIE.length} specie, ${(out.length / 1024).toFixed(0)} KB`);
