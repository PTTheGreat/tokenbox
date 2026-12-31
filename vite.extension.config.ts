import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { PRODUCTION_HOST } from "./site.config.ts";

const here = (p: string) => resolve(import.meta.dirname, p);
const version = (JSON.parse(readFileSync(here("package.json"), "utf8")) as { version: string }).version;
const icons = { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" };

/** The one site the extension may talk to and use passkeys for. */
const SITE = PRODUCTION_HOST ? `https://${PRODUCTION_HOST}` : "http://localhost:5173";

const manifest = {
  manifest_version: 3,
  name: "TokenBox",
  version,
  description: "A vault for your API keys and tokens. Opens with a passkey, syncs end-to-end encrypted.",
  // Pins the id of the unpacked build, because the server only accepts known extension ids. Public key only.
  key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtlUvUhQkHdlJLmF+igdWmeMTAhaBsmaM/3nXb7VzcYzc3hDaJEiJAkRfbQSZgEtMaZQMUMpw3j/tczO2mXu1lv6+cqwLGMyL81HmrQQ+GwsYA8JS5Q98qE47wyBJHNywldTdsc2MOPGBsqQugbitBkKcaabzAjf3qSPsE3Jt2tsU/t9iaSLMuweo1t3lzlnbO+uauOvRE3A5NlUMs1b/FIg2RFltfjMzymUPfDlBcYYZFNhOCZhrlhDyDgO2ScEX+eraf7AU/bynRq6tuirclZ7WxPchxphZNS7SAOtAK6cmlddkIsMmgUkFOSbdh5F2+mktC+iS3oqHcgYGhmhGowIDAQAB",
  minimum_chrome_version: "122",
  action: { default_popup: "popup.html", default_title: "TokenBox", default_icon: icons },
  icons,
  background: { service_worker: "background.js", type: "module" },
  permissions: ["storage", "contextMenus", "alarms", "offscreen", "clipboardWrite"],
  // Needed to use the site's passkeys and reach its sync API. No other site is readable.
  host_permissions: [PRODUCTION_HOST ? `https://${PRODUCTION_HOST}/*` : "http://localhost/*"],
  content_security_policy: {
    extension_pages: `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src ${SITE}; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  },
  commands: { _execute_action: { suggested_key: { default: "Ctrl+Shift+K", mac: "Command+Shift+K" } } },
};

function extensionFiles(): Plugin {
  return {
    name: "tokenbox-extension-files",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(manifest, null, 2) });
      for (const f of Object.values(icons)) this.emitFile({ type: "asset", fileName: f, source: readFileSync(here(`public/${f}`)) });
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
      input: { popup: here("src/extension/popup.html"), offscreen: here("src/extension/offscreen.html"), background: here("src/extension/background.ts") },
      output: { entryFileNames: (c) => (c.name === "background" ? "background.js" : "assets/[name]-[hash].js") },
    },
  },
});
