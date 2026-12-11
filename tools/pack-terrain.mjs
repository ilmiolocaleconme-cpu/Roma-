// Le pagine claude.ai servono solo tipi di file noti: il terreno binario viaggia come testo base64.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
mkdirSync("public/terrain", { recursive: true });
const bin = readFileSync("data/terrain/palatino_base.bin");
writeFileSync("public/terrain/palatino_base.b64.txt", bin.toString("base64"));
console.log(`terreno impacchettato: ${bin.length} byte`);
