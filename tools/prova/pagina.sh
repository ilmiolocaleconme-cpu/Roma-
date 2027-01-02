#!/bin/bash
# Costruisce la pagina di prova del gioco senza npm (serve solo dove `npm ci` non è possibile).
# Uso: tools/prova/pagina.sh CARTELLA_THREE CARTELLA_PERCORSI CARTELLA_USCITA "Titolo"
#   CARTELLA_THREE    copia di github.com/mrdoob/three.js, etichetta della versione in package.json (r170), con build, src, examples/jsm
#   CARTELLA_PERCORSI nav.js, recast-navigation.wasm-compat-C2U0Fs_l.js, worker-….js presi da una pagina già
#                     pubblicata. Se src/sim/nav.ts è cambiato: node tools/prova/percorsi.mjs CARTELLA_PERCORSI (lo ricompila)
set -e
QUI=$(cd "$(dirname "$0")/../.." && pwd); THREE=$(realpath "$1"); PERC=$(realpath "$2"); mkdir -p "$3"; P=$(realpath "$3"); TITOLO=$4
ES=${ESBUILD:-/opt/npm-tools/node_modules/.bin/esbuild}; cd "$QUI"
[ -e node_modules ] && { echo "c'è già node_modules: usa npm run build"; exit 1; }
MOD=$(mktemp -d); ln -s "$THREE" "$MOD/three"; ln -s "$MOD" node_modules
trap 'unlink "$QUI/node_modules"; rm -f "$QUI/src/_main_pagina.ts" "$QUI/src/sim/_worker_pagina.ts"' EXIT
node tools/pack-terrain.mjs; cp -r public/. "$P/"; cp "$PERC"/*.js "$P/"; rm -f "$P/nav_vecchio.js" "$P/recast_ripreso.js"
sed 's#"./sim/worker.ts"#"./worker.js"#' src/main.ts > src/_main_pagina.ts
sed 's#await import("./nav")#await import("./nav.js")#' src/sim/worker.ts > src/sim/_worker_pagina.ts
"$ES" src/_main_pagina.ts --bundle --minify --target=es2020 --format=esm --outfile="$P/main.js" --log-level=warning
"$ES" src/sim/_worker_pagina.ts --bundle --minify --target=es2022 --format=esm --external:./nav.js --outfile="$P/worker.js" --log-level=warning
sed "s#src=\"/src/main.ts\"#src=\"./main.js\"#;s#<title>.*</title>#<title>$TITOLO</title>#" index.html > "$P/index.html"
echo "pronta in $P"
