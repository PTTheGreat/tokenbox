import { createRoot } from "react-dom/client";
import { Api } from "../core/api";
import { IndexedDbCache } from "../core/cache";
import { App } from "../ui/App";
import type { Platform } from "../ui/platform";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "../ui/styles.css";

const platform: Platform = {
  kind: "web",
  api: new Api(""),
  cache: new IndexedDbCache(),
  site: location.host,
  copy: (text) => navigator.clipboard.writeText(text),
};

// Ask the browser not to drop the offline copy when storage runs low.
void navigator.storage?.persist?.().catch(() => {});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  // The page only accepts script URLs from named Trusted Types policies (see public/_headers).
  const policy = (window as { trustedTypes?: { createPolicy(name: string, rules: { createScriptURL: () => string }): { createScriptURL(s: string): string } } }).trustedTypes?.createPolicy(
    "tokenbox-sw",
    { createScriptURL: () => "/sw.js" },
  );
  navigator.serviceWorker.register(policy?.createScriptURL("") ?? "/sw.js").catch(console.error);
}

createRoot(document.getElementById("root")!).render(<App platform={platform} />);
