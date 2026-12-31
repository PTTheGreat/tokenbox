import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Web app / PWA build. Relative base so it can be served from any sub-path (e.g. GitHub Pages).
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { outDir: "dist", sourcemap: false, target: "es2022" },
  test: { environment: "node" },
});
