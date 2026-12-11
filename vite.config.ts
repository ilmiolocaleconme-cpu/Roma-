import { defineConfig } from "vite";

// base relativa: la build funziona servita da qualunque cartella (pagina claude.ai, GitHub Pages, file locale con server)
export default defineConfig({
  base: "./",
  build: { target: "es2020", assetsInlineLimit: 0, chunkSizeWarningLimit: 800 },
  worker: { format: "es" },
});
