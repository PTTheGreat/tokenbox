import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";
import { EXTENSION_KEY, PRODUCTION_HOST } from "./site.config.ts";

const here = (p: string) => resolve(import.meta.dirname, p);
const version = (JSON.parse(readFileSync(here("package.json"), "utf8")) as { version: string }).version;
/** In the toolbar the squirrel stands by itself: at 16 pixels a background only gets in its way. */
const toolbar = { 16: "icons/toolbar-16.png", 32: "icons/toolbar-32.png" };
const icons = { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" };

/** `npm run pack` sets this for the package that goes to the Chrome Web Store. */
const STORE = process.env.STORE === "1";

/** What the store and Chrome's own pages show. The summary may have 132 characters at most. */
const LOCALES = {
  en: { name: "KeySquirrel: API Key Vault", summary: "Keep the API keys you only see once. Offers to save a key as you copy it, fills it in later, and opens with a passkey." },
  zh_CN: { name: "KeySquirrel：API key 保险箱", summary: "只显示一次的 API key，替你收好。复制新 key 时问你要不要存，要用时点一下就填好。端到端加密，用 passkey 打开。" },
};

const manifest = (site: string) => ({
  manifest_version: 3,
  name: "__MSG_name__",
  short_name: "KeySquirrel",
  version,
  description: "__MSG_summary__",
  default_locale: "en",
  // Fixes the id, because the server only accepts one extension. The store adds this by itself and wants it left out.
  key: STORE ? undefined : EXTENSION_KEY,
  minimum_chrome_version: "130",
  action: { default_popup: "popup.html", default_title: "KeySquirrel", default_icon: toolbar },
  icons,
  background: { service_worker: "background.js", type: "module" },
  // The card is drawn on top of a page but stays the extension's own. Its address changes every session, so pages can't look for it.
  web_accessible_resources: [{ resources: ["card.html"], matches: ["https://*/*", "http://*/*"], use_dynamic_url: true }],
  permissions: ["storage", "contextMenus", "alarms", "offscreen", "clipboardWrite", "scripting", "activeTab"],
  // Needed to use the site's passkeys and reach its sync API. The only access it has when installed.
  host_permissions: [`${new URL(site).protocol}//${new URL(site).hostname}/*`],
  // Asked for later, once someone has read what it's for: the platforms' sites (SITES in src/core/providers.ts),
  // one site they add, or every site. Listed as required, each new platform would switch the extension off for
  // everyone until they agreed again.
  optional_host_permissions: ["https://*/*", "http://*/*"],
  content_security_policy: {
    extension_pages: `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src ${site}; object-src 'none'; base-uri 'none'; form-action 'none'`,
  },
  commands: { _execute_action: { suggested_key: { default: "Ctrl+Shift+K", mac: "Command+Shift+K" } } },
});

/** What runs in a web page has to be one plain script, so these are built apart from the rest. */
async function script(entry: string): Promise<string> {
  const built = await build({ configFile: false, publicDir: false, logLevel: "warn", build: { write: false, target: "es2022", lib: { entry: here(entry), formats: ["iife"], name: "ks" } } });
  const [chunk] = (built as { output: { type: string; code?: string }[] }[])[0].output;
  return chunk.code!;
}

function extensionFiles(site: string): Plugin {
  return {
    name: "keysquirrel-extension-files",
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(manifest(site), null, 2) });
      for (const [locale, text] of Object.entries(LOCALES)) {
        const messages = Object.fromEntries(Object.entries(text).map(([k, message]) => [k, { message }]));
        this.emitFile({ type: "asset", fileName: `_locales/${locale}/messages.json`, source: JSON.stringify(messages, null, 2) });
      }
      for (const f of [...Object.values(icons), ...Object.values(toolbar)]) this.emitFile({ type: "asset", fileName: f, source: readFileSync(here(`public/${f}`)) });
      for (const name of ["page", "hook"]) this.emitFile({ type: "asset", fileName: `${name}.js`, source: await script(`src/extension/${name}.ts`) });
    },
  };
}

// Chrome and Edge (Manifest V3). Load dist-extension/ as an unpacked extension.
// `--mode preview` makes one for the site on this computer, whatever the production domain is.
export default defineConfig(({ mode }) => {
  /** The one site the extension talks to and uses passkeys for. */
  const site = PRODUCTION_HOST && mode !== "preview" ? `https://${PRODUCTION_HOST}` : "http://localhost:5173";
  return {
    root: here("src/extension"),
    base: "./",
    publicDir: false,
    define: { __SITE__: JSON.stringify(site) },
    plugins: [react(), extensionFiles(site)],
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
  };
});
