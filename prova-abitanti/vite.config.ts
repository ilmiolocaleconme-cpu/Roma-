import { defineConfig } from "vite";
// Pagina di prova del disegno degli abitanti, separata dal gioco: usa src/render/abitanti.ts vero
// con un finto nucleo nella pagina (stesso formato del messaggio "abitanti" del Worker).
export default defineConfig({
  root: __dirname,
  base: "./",
  publicDir: "../public/persone",
  build: { outDir: "../dist-prova-abitanti", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
