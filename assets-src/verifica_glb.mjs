// Controllo dopo la compressione: ogni livello di dettaglio deve poggiare a quota 0 (±1 cm), nodo compreso.
// La compressione meshopt sposta scala e traslazione nel nodo: questo controllo le include.
// Uso: node verifica_glb.mjs <cartella_glb>   (servono @gltf-transform/core, @gltf-transform/extensions, meshoptimizer)
import fs from "node:fs";
import path from "node:path";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const dir = process.argv[2];
let fail = 0;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".glb")).sort()) {
  const doc = await io.read(path.join(dir, f));
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    const b = getBounds(node);
    const ok = Math.abs(b.min[1]) <= 0.01;
    if (!ok) fail++;
    console.log(`${ok ? "PASS" : "FAIL"} ${f} ${node.getName()}: base a ${b.min[1].toFixed(3)} m, altezza ${(b.max[1] - b.min[1]).toFixed(3)} m`);
  }
}
process.exit(fail ? 1 : 0);
