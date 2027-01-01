/** What the website's build adds to the app itself: a landing page that shows before any script has run, and the extension to try out. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build, createServer, type Plugin } from "vite";
import { PRODUCTION_HOST } from "../site.config.ts";

const root = join(import.meta.dirname, "..");
const client = (env: { name: string }) => env.name === "client";

/**
 * "/" holds the landing page as plain HTML, in both languages, so it's readable on a slow network long before
 * the app has loaded. "/app" is the app alone: nobody should see the landing page flash by on the way to their vault.
 */
export function landing(): Plugin {
  return {
    name: "keysquirrel-landing",
    apply: "build",
    applyToEnvironment: client,
    enforce: "post",
    async generateBundle(_, bundle) {
      const page = bundle["index.html"];
      if (page?.type !== "asset") throw new Error("No index.html in this build");
      const empty = String(page.source);
      const names = new Map(Object.values(bundle).flatMap((f) => (f.type === "asset" ? f.originalFileNames.map((from) => [from, f.fileName] as const) : [])));
      const server = await createServer({ root, configFile: false, plugins: [react()], server: { middlewareMode: true, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, build: { assetsInlineLimit: 0 } });
      try {
        const { still } = (await server.ssrLoadModule("/src/web/still.tsx")) as typeof import("../src/web/still.tsx");
        const text = still().replace(/\/(src\/ui\/logos\/[\w-]+\.svg)/g, (_all, from: string) => {
          const built = names.get(from);
          if (!built) throw new Error(`${from} isn't in this build`);
          return `/${built}`;
        });
        const card = PRODUCTION_HOST ? `<meta property="og:url" content="https://${PRODUCTION_HOST}/" />\n    <meta property="og:image" content="https://${PRODUCTION_HOST}/og.png" />\n    ` : "";
        page.source = empty.replace("<title>", `${card}<title>`).replace('<div id="root"></div>', `<div id="root"></div>\n    <div id="still">${text}</div>`);
        this.emitFile({ type: "asset", fileName: "app.html", source: empty.replace(/<title>.*<\/title>/, "<title>KeySquirrel</title>") });
      } finally {
        await server.close();
      }
    },
  };
}

/** The extension as a folder to load by hand, for as long as it isn't in the Chrome Web Store. Always the same version as the site. */
export function trial(mode: string): Plugin {
  return {
    name: "keysquirrel-trial",
    apply: "build",
    applyToEnvironment: client,
    async generateBundle() {
      const dir = mkdtempSync(join(tmpdir(), "keysquirrel-trial-"));
      await build({ root, configFile: join(root, "vite.extension.config.ts"), mode, logLevel: "warn", build: { outDir: join(dir, "KeySquirrel"), emptyOutDir: true } });
      execFileSync("zip", ["-qrX", "trial.zip", "KeySquirrel"], { cwd: dir });
      this.emitFile({ type: "asset", fileName: "download/keysquirrel-extension.zip", source: readFileSync(join(dir, "trial.zip")) });
      rmSync(dir, { recursive: true });
    },
  };
}
