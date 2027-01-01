import { Api } from "../core/api";
import { ChromeCache } from "../core/cache";
import type { CacheMeta } from "../core/cache";
import { fromB64, toB64 } from "../core/encoding";
import { isKnownSite, SITE_MATCHES } from "../core/providers";
import { guessLang } from "../ui/i18n";
import type { Intent, News, Platform, Site } from "../ui/platform";
import { CARDS_KEY, cardsOn, LANG_KEY, RELAY, SESSION_KEY, USED_KEY, type Message, type SessionEntry } from "./messages";

/** Set by vite.extension.config.ts: the site this extension signs in to. */
declare const __SITE__: string;

const OWN = `${new URL(__SITE__).protocol}//${new URL(__SITE__).hostname}/*`;

/** Every site at once, as Chrome's own prompt words it. */
export const EVERYWHERE = ["https://*/*", "http://*/*"];

export const send = (m: Message) => void chrome.runtime.sendMessage(m).catch(() => {});
export const page = (query: string) => chrome.runtime.getURL(`popup.html?${query}`);

export const signInWindow = (intent: Intent, from: "popup" | "card") => chrome.windows.create({ url: page(`auth=${intent}&from=${from}`), type: "popup", width: 440, height: 720, focused: true });

async function readSession(): Promise<SessionEntry | undefined> {
  const s = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as SessionEntry | undefined;
  if (!s || s.exp > Date.now()) return s;
  await chrome.storage.session.remove(SESSION_KEY);
}

/** What the popup, the full page and the cards have in common. */
export async function extensionPlatform(): Promise<Platform> {
  const kept = await chrome.storage.local.get([LANG_KEY]);
  const api = new Api(__SITE__);
  return {
    kind: "extension",
    api,
    cache: new ChromeCache(),
    site: new URL(__SITE__).host,
    base: __SITE__,
    lang: { initial: guessLang(kept[LANG_KEY]), save: (l) => void chrome.storage.local.set({ [LANG_KEY]: l }) },
    used: {
      load: async () => ((await chrome.storage.local.get(USED_KEY))[USED_KEY] as Record<string, number> | undefined) ?? {},
      async mark(id) {
        const all = ((await chrome.storage.local.get(USED_KEY))[USED_KEY] as Record<string, number> | undefined) ?? {};
        await chrome.storage.local.set({ [USED_KEY]: { ...all, [id]: Date.now() } });
      },
    },
    // Storage itself says what changed. A card's own channels are cut off from the rest of the extension.
    tell() {},
    listen(fn: (n: News) => void) {
      const heard = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === "session" && changes[SESSION_KEY]) {
          const { oldValue: was, newValue: now } = changes[SESSION_KEY] as { oldValue?: SessionEntry; newValue?: SessionEntry };
          if (now) api.token = now.token;
          if (!now || !was) fn({ type: now ? "opened" : "locked" });
        }
        if (area !== "local") return;
        const meta = changes["ks:meta"];
        if (meta && !(meta.newValue as CacheMeta | undefined)) return fn({ type: "gone" });
        const ids = Object.entries(changes).flatMap(([k, c]) => (k.startsWith("ks:r:") && c.newValue ? [k.slice(5)] : []));
        if (ids.length) fn({ type: "wrote", ids });
      };
      chrome.storage.onChanged.addListener(heard);
      return () => chrome.storage.onChanged.removeListener(heard);
    },
    session: {
      async load() {
        const s = await readSession();
        return s ? { rawKey: fromB64(s.k), token: s.token } : null;
      },
      async save(rawKey, token, minutes) {
        const exp = Date.now() + minutes * 60_000;
        await chrome.storage.session.set({ [SESSION_KEY]: { k: toB64(rawKey), token, exp, minutes } satisfies SessionEntry });
        send({ type: "lock-at", when: exp });
      },
      async renew(token) {
        const s = await readSession();
        if (s) await chrome.storage.session.set({ [SESSION_KEY]: { ...s, token } satisfies SessionEntry });
      },
      async clear() {
        await chrome.storage.session.remove(SESSION_KEY);
        send({ type: "cancel-lock" });
      },
    },
    relay: {
      put: (what, value) => chrome.storage.session.set({ [RELAY + what]: value }),
      async take(what) {
        const value = (await chrome.storage.session.get(RELAY + what))[RELAY + what];
        await chrome.storage.session.remove(RELAY + what);
        return (value as never) ?? null;
      },
    },
    async copy(text, seconds) {
      await navigator.clipboard.writeText(text);
      if (seconds > 0) send({ type: "clear-clipboard-in", seconds });
    },
    clearsClipboard: true,
    cards: {
      async load() {
        const [on, { origins = [] }] = await Promise.all([cardsOn(), chrome.permissions.getAll()]);
        const everywhere = EVERYWHERE.every((o) => origins.includes(o));
        const known = SITE_MATCHES.filter((m) => origins.includes(m)).length;
        return {
          asked: on !== undefined,
          on: !!on && (everywhere || origins.length > 1),
          everywhere,
          missing: everywhere ? 0 : SITE_MATCHES.length - known,
          added: origins.filter((o) => o !== OWN && !SITE_MATCHES.includes(o) && !EVERYWHERE.includes(o)),
        };
      },
      async setOn(on) {
        // Chrome only listens right after a click, so its question comes before anything else.
        const ok = !on || (await chrome.permissions.request({ origins: SITE_MATCHES }));
        await chrome.storage.local.set({ [CARDS_KEY]: on && ok });
        send({ type: "sites" });
        return ok;
      },
      setEverywhere: async (on) => void (await chrome.permissions[on ? "request" : "remove"]({ origins: EVERYWHERE })),
      remove: async (site) => void (await chrome.permissions.remove({ origins: [site] })),
    },
  };
}

const KEY_PAGE = /api|token|key|secret|credential|developer|密钥|令牌|凭证/i;

/** The page behind the popup, and whether cards could be offered there. */
export async function siteBehind(): Promise<Site | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.url || !URL.canParse(tab.url)) return;
  const url = new URL(tab.url);
  if (!/^https?:$/.test(url.protocol)) return;
  const origins = [`${url.protocol}//${url.hostname}/*`];
  if (url.origin === new URL(__SITE__).origin) return;
  const covered = await chrome.permissions.contains({ origins });
  const looksRight = isKnownSite(url.host) || /^(console|dash|dashboard|platform|app|developers?|cloud|account)\./.test(url.host) || KEY_PAGE.test(`${url.pathname} ${tab.title ?? ""}`);
  return { host: url.host, add: !covered && looksRight ? () => chrome.permissions.request({ origins }) : undefined };
}
