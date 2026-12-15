// Mette i modelli degli animali (greggi e lavoro; fauna selvatica a parte) (un .glb compresso per specie + .json con le clip) in un solo file
// public/animali/animali.json che il gioco scarica con una richiesta: { glb: {specie: base64}, meta: {specie: {clip}} }.
// Uso: node tools/animali_pacco.mjs [cartella dei modelli, predefinita prova-animali/asset/animals]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2] ?? "prova-animali/asset/animals";
// due pacchi: greggi e lavoro (sempre), fauna selvatica (scaricato a parte, solo quando serve)
const PACCHI = {
  "public/animali/animali.json": ["pecora", "capra", "maiale", "bue", "asino", "cavallo", "cane"], // SPECIE_DISEGNO in src/render/animali.ts
  "public/animali/fauna.json": ["capriolo", "cinghiale", "cervo", "lepre", "volpe", "lupo"],     // FAUNA_DISEGNO
};
mkdirSync("public/animali", { recursive: true });
for (const [file, SPECIE] of Object.entries(PACCHI)) {
  const glb = {}, meta = {};
  for (const id of SPECIE) {
    glb[id] = readFileSync(join(dir, `${id}.glb`)).toString("base64");
    const m = JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8"));
    meta[id] = { clip: m.clip, altezza_garrese_m: m.altezza_garrese_m };
  }
  const out = JSON.stringify({ glb, meta });
  writeFileSync(file, out);
  console.log(`${file}: ${SPECIE.length} specie, ${(out.length / 1024).toFixed(0)} KB`);
}
