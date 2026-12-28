// Ricompila src/sim/nav.ts senza npm: la libreria dei percorsi (Recast) si riprende da un nav.js già pubblicato, riesportandone i pezzi.
// Uso: node tools/prova/percorsi.mjs CARTELLA_PERCORSI     (riscrive nav.js; l'originale resta come nav_vecchio.js)
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const D = process.argv[2], v = `${D}/nav_vecchio.js`; if (!existsSync(v)) copyFileSync(`${D}/nav.js`, v);
const t = readFileSync(v, "utf8"), N = "([A-Za-z_$][\\w$]*)", trova = (r) => { const m = t.match(new RegExp(r)); if (!m) throw new Error(`non trovo ${r}`); return m[1]; };
const crowd = trova(`this\\.crowd=new ${N}\\(`), tegole = trova(`=${N}\\([^()]*,[^()]*,\\{cs:`), iniNome = trova(`${N} as initNav`), ini = trova(`${iniNome.replace("$", "\\$")}=\\(\\)=>[^=]*\\?\\?[^A-Za-z_$]*(?:${"[A-Za-z_$][\\w$]*="})?${N}\\(\\)`);
console.log({ crowd, tegole, ini });
writeFileSync(`${D}/recast_ripreso.js`, t.replace(/export\{[^}]*\};?\s*$/, `export{${crowd} as Crowd,${tegole} as generateTiledNavMesh,${ini} as init};`));
const es = process.env.ESBUILD ?? "/opt/npm-tools/node_modules/.bin/esbuild", r = `${D}/recast_ripreso.js`;
execFileSync(es, ["src/sim/nav.ts", "--bundle", "--minify", "--target=es2022", "--format=esm", `--alias:recast-navigation/generators=${r}`, `--alias:recast-navigation=${r}`, "--external:./worker-*.js", "--external:./recast-navigation.wasm*", `--outfile=${D}/nav.js`, "--log-level=warning"], { stdio: "inherit" });
