import { createRoot } from "react-dom/client";
import { IndexedDbStorage } from "../core/storage";
import { App } from "../ui/App";
import { webCopy, type Platform } from "../ui/platform";
import "../ui/styles.css";

const platform: Platform = {
  kind: "web",
  storage: new IndexedDbStorage(),
  copy: webCopy,
};

// Ask the browser not to evict the vault under storage pressure.
navigator.storage?.persist?.().catch(() => {});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

createRoot(document.getElementById("root")!).render(<App platform={platform} />);
