import { defineConfig } from "vite";
// Pagina di prova separata dal gioco: tutti i modelli e le icone vengono incorporati nel JavaScript,
// così la pagina pubblicata non deve servire file .glb.
export default defineConfig({
  root: __dirname,
  base: "./",
  build: { outDir: "../dist-prova-grafica", emptyOutDir: true, assetsInlineLimit: 50_000_000, chunkSizeWarningLimit: 5000 },
  assetsInclude: ["**/*.glb"],
});
