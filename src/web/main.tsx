import { createRoot } from "react-dom/client";
import { Api } from "../core/api";
import { IndexedDbCache } from "../core/cache";
import type { Used } from "../core/find";
import { App } from "../ui/App";
import { guessLang } from "../ui/i18n";
import type { News, Platform } from "../ui/platform";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "../ui/styles.css";

const LANG_KEY = "ks:lang";
const USED_KEY = "ks:used";
const loadUsed = () => JSON.parse(localStorage.getItem(USED_KEY) ?? "{}") as Used;
const tabs = new BroadcastChannel("keysquirrel");

const platform: Platform = {
  kind: "web",
  api: new Api(""),
  cache: new IndexedDbCache(),
  site: location.host,
  base: "",
  // public/page.js has already chosen: the address, then what was picked before, then the browser.
  lang: { initial: guessLang(document.documentElement.dataset.lang), save: (l) => localStorage.setItem(LANG_KEY, l) },
  used: { load: async () => loadUsed(), mark: async (id) => localStorage.setItem(USED_KEY, JSON.stringify({ ...loadUsed(), [id]: Date.now() })) },
  tell: (n) => tabs.postMessage(n),
  listen(fn) {
    const heard = (e: MessageEvent<News>) => fn(e.data);
    tabs.addEventListener("message", heard);
    return () => tabs.removeEventListener("message", heard);
  },
  copy: (text) => navigator.clipboard.writeText(text),
};

// Ask the browser not to drop the offline copy when storage runs low.
void navigator.storage?.persist?.().catch(() => {});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  // The page only accepts script URLs from named Trusted Types policies (see public/_headers).
  const policy = (window as { trustedTypes?: { createPolicy(name: string, rules: { createScriptURL: () => string }): { createScriptURL(s: string): string } } }).trustedTypes?.createPolicy(
    "keysquirrel-sw",
    { createScriptURL: () => "/sw.js" },
  );
  // A newer version arrived while this one was open. Locking is the moment nobody is in the middle of something.
  const before = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => (platform.onLocked = before ? () => location.reload() : undefined));
  navigator.serviceWorker.register(policy?.createScriptURL("") ?? "/sw.js").catch(console.error);
}

createRoot(document.getElementById("root")!).render(<App platform={platform} />);
