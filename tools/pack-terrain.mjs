// Le pagine claude.ai servono solo tipi di file noti: il terreno binario viaggia come testo base64.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
mkdirSync("public/terrain", { recursive: true });
// il secondo serve solo a riaprire le partite cominciate prima della versione 83
for (const nome of ["palatino_base", "palatino_base_v2"]) {
  const bin = readFileSync(`data/terrain/${nome}.bin`);
  writeFileSync(`public/terrain/${nome}.b64.txt`, bin.toString("base64"));
  console.log(`terreno impacchettato: ${nome}, ${bin.length} byte`);
}
