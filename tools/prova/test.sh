#!/bin/bash
# Lancia i test senza npm (dove `npm ci` non è possibile), con un vitest finto sopra node:test.
# Uso: tools/prova/test.sh CARTELLA_THREE CARTELLA_PERCORSI CARTELLA_USCITA [tests/uno.test.ts ...]     senza nomi = tutti (circa 5 minuti)
# I test che usano src/sim/nav.ts girano con nav.js della pagina. ponti_nav e nav hanno bisogno della libreria vera: li prova solo la CI.
# Il finto vitest non conosce tutto (es. expect.arrayContaining): un errore "is not a function" è del finto, non del gioco.
QUI=$(cd "$(dirname "$0")/../.." && pwd); T=$(realpath "$1"); N=$(realpath "$2"); mkdir -p "$3"; U=$(realpath "$3"); shift 3; cd "$QUI"
ES=${ESBUILD:-/opt/npm-tools/node_modules/.bin/esbuild}
trap 'rm -f "$QUI"/tests/_prova_*' EXIT
for f in ${@:-tests/*.test.ts}; do n=$(basename "$f" .test.ts)
  sed "s#\"../src/sim/nav\"#\"$N/nav.js\"#" "$f" > "tests/_prova_$n.ts"
  "$ES" "tests/_prova_$n.ts" --bundle --platform=node --format=esm --outfile="tests/_prova_$n.mjs" --alias:vitest="$QUI/tools/prova/finto_vitest/index.js" --alias:three/examples/jsm="$T/examples/jsm" --alias:three="$T/build/three.module.js" --external:recast-navigation --log-level=error || echo "NON COMPILA $n"
done
ls tests/_prova_*.mjs | xargs -P 2 -I{} sh -c 'timeout 1500 node --test --test-reporter=tap {} > "'"$U"'/$(basename {} .mjs).tap" 2>&1'
echo "FALLITI:"; grep -l "^not ok" "$U"/*.tap | xargs -r -n1 basename; grep -h "^ *error:" "$U"/*.tap | sort | uniq -c
