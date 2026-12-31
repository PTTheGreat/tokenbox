import { createRoot } from "react-dom/client";
import { Api } from "../core/api";
import { ChromeCache } from "../core/cache";
import { fromB64, toB64 } from "../core/encoding";
import { App } from "../ui/App";
import type { Intent, Platform } from "../ui/platform";
import { CAPTURE_KEY, SESSION_KEY, type Message, type SessionEntry } from "./messages";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "../ui/styles.css";

/** Set by vite.extension.config.ts: the site this extension signs in to. */
declare const __SITE__: string;

const params = new URLSearchParams(location.search);
const intent = params.get("auth") as Intent | null;
const full = params.has("full");
const popup = !intent && !full;
const send = (m: Message) => void chrome.runtime.sendMessage(m).catch(() => {});
const page = (query: string) => chrome.runtime.getURL(`popup.html?${query}`);

const platform: Platform = {
  kind: "extension",
  compact: popup,
  api: new Api(__SITE__),
  cache: new ChromeCache(),
  site: new URL(__SITE__).host,
  session: {
    async load() {
      const s = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as SessionEntry | undefined;
      if (!s) return null;
      if (s.exp < Date.now()) {
        await chrome.storage.session.remove(SESSION_KEY);
        return null;
      }
      return { rawKey: fromB64(s.k), token: s.token };
    },
    async save(rawKey, token, minutes) {
      const exp = Date.now() + minutes * 60_000;
      await chrome.storage.session.set({ [SESSION_KEY]: { k: toB64(rawKey), token, exp, minutes } satisfies SessionEntry });
      send({ type: "lock-at", when: exp });
    },
    async clear() {
      await chrome.storage.session.remove(SESSION_KEY);
      send({ type: "cancel-lock" });
    },
  },
  authWindow: popup
    ? (i) => {
        void chrome.windows.create({ url: page(`auth=${i}`), type: "popup", width: 440, height: 720, focused: true }).then(() => window.close());
      }
    : undefined,
  intent: intent ?? undefined,
  onOpened: intent ? () => send({ type: "opened" }) : undefined,
  openFull: popup ? () => void chrome.tabs.create({ url: page("full=1") }).then(() => window.close()) : undefined,
  async copy(text, seconds) {
    await navigator.clipboard.writeText(text);
    if (seconds > 0) send({ type: "clear-clipboard-in", seconds });
  },
  clearsClipboard: true,
  async takeCapture() {
    const text = (await chrome.storage.session.get(CAPTURE_KEY))[CAPTURE_KEY] as string | undefined;
    if (text) await chrome.storage.session.remove(CAPTURE_KEY);
    return text ?? null;
  },
};

createRoot(document.getElementById("root")!).render(<App platform={platform} />);
