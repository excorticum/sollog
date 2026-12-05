import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  base: "./",
  publicDir: false,
  build: {
    outDir: "dist-mobile",
    emptyOutDir: true,
    rollupOptions: { input: resolve(import.meta.dirname, "mobile.html") },
  },
});
