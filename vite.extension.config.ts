import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";
import { PRODUCTION_HOST } from "./site.config.ts";
import { SITE_MATCHES } from "./src/core/providers.ts";

const here = (p: string) => resolve(import.meta.dirname, p);
const version = (JSON.parse(readFileSync(here("package.json"), "utf8")) as { version: string }).version;
/** In the toolbar the squirrel stands by itself: at 16 pixels a background only gets in its way. */
const toolbar = { 16: "icons/toolbar-16.png", 32: "icons/toolbar-32.png" };
const icons = { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" };

/** The one site the extension talks to and uses passkeys for. */
const SITE = PRODUCTION_HOST ? `https://${PRODUCTION_HOST}` : "http://localhost:5173";

const onPlatforms = { matches: SITE_MATCHES, run_at: "document_start", all_frames: true };

const manifest = {
  manifest_version: 3,
  name: "KeySquirrel",
  version,
  description: "Pops up when you copy a new API key, keeps it encrypted, and fills it in where it's needed. Opens with a passkey.",
  // Pins the id of the unpacked build, because the server only accepts known extension ids. Public key only.
  key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtlUvUhQkHdlJLmF+igdWmeMTAhaBsmaM/3nXb7VzcYzc3hDaJEiJAkRfbQSZgEtMaZQMUMpw3j/tczO2mXu1lv6+cqwLGMyL81HmrQQ+GwsYA8JS5Q98qE47wyBJHNywldTdsc2MOPGBsqQugbitBkKcaabzAjf3qSPsE3Jt2tsU/t9iaSLMuweo1t3lzlnbO+uauOvRE3A5NlUMs1b/FIg2RFltfjMzymUPfDlBcYYZFNhOCZhrlhDyDgO2ScEX+eraf7AU/bynRq6tuirclZ7WxPchxphZNS7SAOtAK6cmlddkIsMmgUkFOSbdh5F2+mktC+iS3oqHcgYGhmhGowIDAQAB",
  minimum_chrome_version: "130",
  action: { default_popup: "popup.html", default_title: "KeySquirrel", default_icon: toolbar },
  icons,
  background: { service_worker: "background.js", type: "module" },
  // What runs in web pages, and only on the platforms' own sites: see src/extension/page.ts.
  content_scripts: [
    { ...onPlatforms, js: ["page.js"] },
    { ...onPlatforms, js: ["hook.js"], world: "MAIN" },
  ],
  // The card is drawn on top of a page but stays the extension's own. Its address changes every session, so pages can't look for it.
  web_accessible_resources: [{ resources: ["card.html"], matches: ["https://*/*", "http://*/*"], use_dynamic_url: true }],
  permissions: ["storage", "contextMenus", "alarms", "offscreen", "clipboardWrite", "scripting", "activeTab"],
  // Needed to use the site's passkeys and reach its sync API.
  host_permissions: [PRODUCTION_HOST ? `https://${PRODUCTION_HOST}/*` : "http://localhost/*"],
  // Asked for one site at a time, or for all of them, only when someone turns that on.
  optional_host_permissions: ["https://*/*", "http://*/*"],
  content_security_policy: {
    extension_pages: `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src ${SITE}; object-src 'none'; base-uri 'none'; form-action 'none'`,
  },
  commands: { _execute_action: { suggested_key: { default: "Ctrl+Shift+K", mac: "Command+Shift+K" } } },
};

/** What runs in a web page has to be one plain script, so these are built apart from the rest. */
async function script(entry: string): Promise<string> {
  const built = await build({ configFile: false, publicDir: false, logLevel: "warn", build: { write: false, target: "es2022", lib: { entry: here(entry), formats: ["iife"], name: "ks" } } });
  const [chunk] = (built as { output: { type: string; code?: string }[] }[])[0].output;
  return chunk.code!;
}

function extensionFiles(): Plugin {
  return {
    name: "keysquirrel-extension-files",
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(manifest, null, 2) });
      for (const f of [...Object.values(icons), ...Object.values(toolbar)]) this.emitFile({ type: "asset", fileName: f, source: readFileSync(here(`public/${f}`)) });
      for (const name of ["page", "hook"]) this.emitFile({ type: "asset", fileName: `${name}.js`, source: await script(`src/extension/${name}.ts`) });
    },
  };
}

// Chrome and Edge (Manifest V3). Load dist-extension/ as an unpacked extension.
export default defineConfig({
  root: here("src/extension"),
  base: "./",
  publicDir: false,
  define: { __SITE__: JSON.stringify(SITE) },
  plugins: [react(), extensionFiles()],
  build: {
    outDir: here("dist-extension"),
    emptyOutDir: true,
    target: "es2022",
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { popup: here("src/extension/popup.html"), card: here("src/extension/card.html"), offscreen: here("src/extension/offscreen.html"), background: here("src/extension/background.ts") },
      output: { entryFileNames: (c) => (c.name === "background" ? "background.js" : "assets/[name]-[hash].js") },
    },
  },
});
