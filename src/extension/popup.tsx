import { createRoot } from "react-dom/client";
import { ChromeStorage } from "../core/storage";
import { fromB64, toB64 } from "../core/encoding";
import { App } from "../ui/App";
import type { Platform } from "../ui/platform";
import { CAPTURE_KEY, SESSION_KEY, type SessionEntry } from "./messages";
import "../ui/styles.css";

const full = new URLSearchParams(location.search).has("full");

const platform: Platform = {
  kind: "extension",
  compact: !full,
  storage: new ChromeStorage(),
  session: {
    // The vault key is cached only in chrome.storage.session: memory-only, cleared when the
    // browser quits, and expired by an alarm after the auto-lock interval.
    async load() {
      const v = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as SessionEntry | undefined;
      if (!v || v.exp < Date.now()) {
        await chrome.storage.session.remove(SESSION_KEY);
        return null;
      }
      const exp = Date.now() + v.minutes * 60_000;
      await chrome.storage.session.set({ [SESSION_KEY]: { ...v, exp } });
      chrome.runtime.sendMessage({ type: "schedule-lock", when: exp });
      return fromB64(v.k);
    },
    async save(raw, minutes) {
      const exp = Date.now() + minutes * 60_000;
      const entry: SessionEntry = { k: toB64(raw), exp, minutes };
      await chrome.storage.session.set({ [SESSION_KEY]: entry });
      chrome.runtime.sendMessage({ type: "schedule-lock", when: exp });
    },
    async clear() {
      await chrome.storage.session.remove(SESSION_KEY);
      chrome.runtime.sendMessage({ type: "cancel-lock" });
    },
  },
  async copy(text, seconds) {
    await navigator.clipboard.writeText(text);
    if (seconds > 0) chrome.runtime.sendMessage({ type: "schedule-clipboard-clear", seconds });
  },
  async takePendingCapture() {
    const v = (await chrome.storage.session.get(CAPTURE_KEY))[CAPTURE_KEY] as string | undefined;
    if (v) await chrome.storage.session.remove(CAPTURE_KEY);
    return v ?? null;
  },
  openFull: full ? undefined : () => chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?full=1") }),
};

createRoot(document.getElementById("root")!).render(<App platform={platform} />);
