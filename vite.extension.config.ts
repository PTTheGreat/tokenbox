import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const here = (p: string) => resolve(import.meta.dirname, p);

/** Emit manifest.json and icons next to the bundle. */
function extensionAssets(): Plugin {
  return {
    name: "tokenbox-extension-assets",
    generateBundle() {
      const pkg = JSON.parse(readFileSync(here("package.json"), "utf8"));
      const manifest = JSON.parse(readFileSync(here("src/extension/manifest.json"), "utf8"));
      manifest.version = pkg.version;
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(manifest, null, 2) });
      for (const s of [16, 32, 48, 128]) {
        this.emitFile({ type: "asset", fileName: `icons/icon-${s}.png`, source: readFileSync(here(`public/icons/icon-${s}.png`)) });
      }
    },
  };
}

// Chrome / Edge (Manifest V3) build. Load dist-extension/ as an unpacked extension.
export default defineConfig({
  root: here("src/extension"),
  base: "./",
  publicDir: false,
  plugins: [react(), extensionAssets()],
  build: {
    outDir: here("dist-extension"),
    emptyOutDir: true,
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      input: {
        popup: here("src/extension/popup.html"),
        offscreen: here("src/extension/offscreen.html"),
        background: here("src/extension/background.ts"),
      },
      output: {
        entryFileNames: (c) => (c.name === "background" ? "background.js" : "assets/[name]-[hash].js"),
      },
    },
  },
});
