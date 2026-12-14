// Mette i modelli degli alberi (un .glb compresso per specie + .json con fasi e QA) in un solo file
// public/alberi/alberi.json che il gioco scarica con una richiesta: { glb: {specie: base64}, meta: {specie: {...}} }.
// Uso: node tools/alberi_pacco.mjs [cartella dei modelli, predefinita prova-alberi/asset/trees]
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2] ?? "prova-alberi/asset/trees";
const glb = {}, meta = {};
for (const f of readdirSync(dir).sort()) {
  const id = f.replace(/\.(glb|json)$/, "");
  if (f.endsWith(".glb")) glb[id] = readFileSync(join(dir, f)).toString("base64");
  if (f.endsWith(".json")) { const m = JSON.parse(readFileSync(join(dir, f), "utf8")); meta[id] = { tipo: m.tipo, sempreverde: m.sempreverde ?? false, legname: m.legname ?? null, fasi: m.fasi.map((x) => ({ fase: x.fase, altezza_m: x.altezza_m })) }; }
}
mkdirSync("public/alberi", { recursive: true });
const out = JSON.stringify({ glb, meta });
writeFileSync("public/alberi/alberi.json", out);
console.log(`public/alberi/alberi.json: ${Object.keys(glb).length} specie, ${(out.length / 1024).toFixed(0)} KB`);
