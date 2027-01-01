import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { pages } from "./scripts/pages.ts";
import { found, landing, terminal, trial } from "./scripts/site.ts";

/** Writes sw.js with the list of files this build needs offline. */
function offline(): Plugin {
  return {
    name: "keysquirrel-offline",
    apply: "build",
    applyToEnvironment: (env) => env.name === "client",
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter((f) => /\.(js|css|svg)$/.test(f) || /geist.*-latin-wght.*\.woff2$/.test(f));
      const files = ["/", "/app", "/page.js", "/manifest.webmanifest", "/icons/icon.svg", ...built.filter((f) => !f.endsWith(".svg")).map((f) => `/${f}`)];
      const later = built.filter((f) => f.endsWith(".svg")).map((f) => `/${f}`);
      const source = readFileSync(new URL("src/web/sw.js", import.meta.url), "utf8");
      const version = createHash("sha256").update(source + files.join() + later.join()).digest("hex").slice(0, 10);
      this.emitFile({ type: "asset", fileName: "sw.js", source: source.replace("__VERSION__", version).replace("__FILES__", JSON.stringify(files)).replace("__LATER__", JSON.stringify(later)) });
    },
  };
}

// The website and its server, together. `npm run dev` runs both, with a local database.
export default defineConfig(({ mode }) => ({
  plugins: [react(), cloudflare(), pages(), landing(), found(), trial(mode), terminal(mode), offline()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: { target: "es2022", assetsInlineLimit: 0 },
}));
