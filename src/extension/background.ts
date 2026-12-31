/**
 * KeySquirrel extension service worker. It never opens the vault and makes no network requests.
 * It passes questions from pages to the cards that ask them, expires the memory-only session,
 * and clears the clipboard.
 */
import { belongTogether, join, type Capture } from "../core/capture";
import { CARDS_KEY, cardsOn, CLIP_ALARM, DRAFT, KEEP, LAST_KEY, LOCK_ALARM, SESSION_KEY, SWEEP_ALARM, TICKET, tickets, type FillTicket, type LastSaved, type Message, type SaveTicket, type Ticket, type ToPage } from "./messages";

/** Set by vite.extension.config.ts: the site this extension signs in to. */
declare const __SITE__: string;

const zh = chrome.i18n.getUILanguage().startsWith("zh");

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "save", title: zh ? "保存到 KeySquirrel" : "Save to KeySquirrel", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "fill", title: zh ? "从 KeySquirrel 填入" : "Fill from KeySquirrel", contexts: ["editable"] });
  });
  // An update forgets the scripts that were registered.
  void coverSites();
  // Nothing runs on any page until this has been read and agreed to.
  if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?full=1") });
});
// Keep the session and the tickets out of reach of content scripts. This is the default, made explicit.
void chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
void chrome.action.setBadgeBackgroundColor({ color: "#11342a" });
void chrome.action.setBadgeTextColor({ color: "#ffffff" });

async function openPopup() {
  try {
    await chrome.action.openPopup();
  } catch {
    // Older browsers, or no window in focus: the toolbar button still works.
  }
}

// ---------- questions from pages ----------

/** One at a time, so two copies in quick succession don't overwrite each other. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

const store = (t: Ticket) => chrome.storage.session.set({ [TICKET + t.id]: t });

async function drop(id: string) {
  await chrome.storage.session.remove(TICKET + id);
  await sweep();
}

const saving = async (tab: number) => (await tickets()).find((t): t is SaveTicket => t.kind === "save" && t.tab === tab);

/** Forget what nobody answered in ten minutes, and show how many keys are still waiting. */
async function sweep() {
  const live = await tickets();
  const all = Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith(TICKET) || k.startsWith(DRAFT));
  const stale = all.filter((k) => !live.some((t) => k.endsWith(t.id)));
  if (stale.length) await chrome.storage.session.remove(stale);
  const waiting = live.filter((t) => t.kind === "save").length;
  await chrome.action.setBadgeText({ text: waiting ? String(waiting) : "" });
  if (live.length) await chrome.alarms.create(SWEEP_ALARM, { periodInMinutes: 1 });
  else await chrome.alarms.clear(SWEEP_ALARM);
}

/** What's waiting on this tab, plus what was just copied. */
async function keep(keys: Capture[], tab: number, frame: number, host: string, asked?: boolean): Promise<string> {
  const now = Date.now();
  const open = await saving(tab);
  let next: SaveTicket;
  if (open) {
    const have = [...open.keys];
    for (const k of keys) {
      if (have.some((h) => h.secret === k.secret || h.parts.some((p) => p.value === k.secret))) continue;
      const half = have.findIndex((h) => keys.length === 1 && belongTogether(h, k));
      if (half >= 0) have[half] = join(have[half], k);
      else have.push(k);
    }
    next = { ...open, frame, at: now, keys: have };
  } else {
    const last = (await chrome.storage.session.get(LAST_KEY))[LAST_KEY] as LastSaved | undefined;
    const joins = last?.tab === tab && now - last.at < KEEP && keys.length === 1 && !keys[0].secret.startsWith(last.key.secret) && belongTogether(last.key, keys[0]) ? last : undefined;
    next = { id: crypto.randomUUID(), kind: "save", tab, frame, host, at: now, keys, joins, asked };
  }
  await store(next);
  await sweep();
  return next.id;
}

async function fromPage(m: Message & { type: "copied" | "field" }, sender: chrome.runtime.MessageSender): Promise<string | null> {
  const tab = sender.tab?.id;
  const frame = sender.frameId ?? 0;
  if (tab === undefined) return null;
  if (!m.asked && !(await cardsOn())) return null;
  if (m.type === "copied") {
    const id = await keep(m.keys, tab, 0, m.host, m.asked);
    if (frame === 0) return id;
    // Consoles built from frames can be too cramped for a card, so the whole page shows it if it can.
    if (await tell(tab, 0, { type: "show", ticket: id })) return null;
    const t = await saving(tab);
    if (t) await store({ ...t, frame });
    return id;
  }
  // Nothing to fill from before there's a vault.
  if (!m.asked && !(await chrome.storage.local.get("ks:meta"))["ks:meta"]) return null;
  for (const t of await tickets()) if (t.kind === "fill" && t.tab === tab) await chrome.storage.session.remove(TICKET + t.id);
  const ticket: FillTicket = { id: crypto.randomUUID(), kind: "fill", tab, frame, host: m.host, at: Date.now(), variable: m.variable, label: m.label, both: m.both };
  await store(ticket);
  return ticket.id;
}

async function tell(tab: number, frameId: number, m: ToPage): Promise<unknown> {
  try {
    return (await chrome.tabs.sendMessage(tab, m, { frameId })) ?? true;
  } catch {
    return null;
  }
}

// ---------- right-click, on any site ----------

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab?.id === undefined) return;
  const frame = info.frameId ?? 0;
  const ask = (): Promise<unknown> => tell(tab.id!, frame, { type: "menu", what: info.menuItemId as "save" | "fill" });
  if (await ask()) return;
  try {
    // The click itself is the permission, for this page and this visit only.
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frame] }, files: ["page.js"] });
    await ask();
  } catch {
    // Pages that can't be scripted, such as a PDF: hand it to the popup instead.
    const text = info.selectionText?.trim();
    if (info.menuItemId !== "save" || !text) return;
    const url = info.pageUrl && URL.canParse(info.pageUrl) ? new URL(info.pageUrl) : null;
    await keep([{ secret: text.slice(0, 4096), provider: "", service: "", env: "", label: "", name: "", url: url?.protocol === "https:" ? url.origin + url.pathname : "", sure: false, parts: [] }], tab.id, 0, url?.host ?? "");
    await openPopup();
  }
});

// ---------- the sites it runs on ----------

const SCRIPTS = ["ks-page", "ks-hook"];

/** Follows what you've allowed, in our own switch and in Chrome's. Turned off means nothing runs. */
const coverSites = () =>
  serial(async () => {
    const have = (await chrome.scripting.getRegisteredContentScripts({ ids: SCRIPTS })).map((s) => s.id);
    if (have.length) await chrome.scripting.unregisterContentScripts({ ids: have });
    // Not on our own site: keys copied out of the vault aren't new.
    const own = `${new URL(__SITE__).protocol}//${new URL(__SITE__).hostname}/*`;
    const matches = ((await chrome.permissions.getAll()).origins ?? []).filter((o) => o !== own);
    if (!matches.length || !(await cardsOn())) return;
    const common = { matches, excludeMatches: [own], allFrames: true, runAt: "document_start" as const, persistAcrossSessions: true };
    await chrome.scripting.registerContentScripts([
      { ...common, id: SCRIPTS[0], js: ["page.js"] },
      { ...common, id: SCRIPTS[1], js: ["hook.js"], world: "MAIN" },
    ]);
  });

chrome.permissions.onAdded.addListener(async (p) => {
  // Chrome's question may have closed the popup it came from, so the answer is noted here.
  await chrome.storage.local.set({ [CARDS_KEY]: true });
  await coverSites();
  // Pages already open join in without a reload.
  for (const tab of await chrome.tabs.query({ url: p.origins ?? [] })) {
    if (tab.id === undefined || tab.url?.startsWith(`${__SITE__}/`)) continue;
    const target = { tabId: tab.id, allFrames: true };
    await chrome.scripting.executeScript({ target, files: ["page.js"] }).catch(() => {});
    await chrome.scripting.executeScript({ target, files: ["hook.js"], world: "MAIN" }).catch(() => {});
  }
});
chrome.permissions.onRemoved.addListener(() => void coverSites());

// ---------- messages and timers ----------

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === LOCK_ALARM) await chrome.storage.session.remove(SESSION_KEY);
  if (a.name === CLIP_ALARM) await clearClipboard();
  if (a.name === SWEEP_ALARM) await sweep();
});

chrome.runtime.onMessage.addListener((msg: Message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  switch (msg.type) {
    case "hello":
      serial(async () => {
        const t = sender.tab?.id === undefined ? undefined : await saving(sender.tab.id);
        if (!t || t.ignored) return null;
        await store({ ...t, frame: 0 });
        return t.id;
      }).then(reply, () => reply(null));
      return true;
    case "copied":
    case "field":
      serial(() => fromPage(msg, sender)).then(reply, () => reply(null));
      return true;
    case "gone":
      void serial(async () => {
        const t = (await tickets()).find((x) => x.id === msg.ticket);
        if (!t || t.tab !== sender.tab?.id) return;
        // An ignored key stays behind the toolbar button for a while. Nobody should lose one to a missed card.
        if (t.kind === "fill" || msg.why === "closed") return drop(t.id);
        await store({ ...t, ignored: true });
        if (msg.why === "blocked") await openPopup();
      });
      return;
  }
  // The rest is only for the extension's own pages.
  if (!sender.url?.startsWith("chrome-extension://")) return;
  switch (msg.type) {
    case "answered":
      void serial(() => drop(msg.ticket));
      break;
    case "clear-clipboard-in":
      // Alarms can't be shorter than 30 seconds. A worker stays alive long enough for a shorter timer.
      if (msg.seconds < 30) setTimeout(() => void clearClipboard(), msg.seconds * 1000);
      else void chrome.alarms.create(CLIP_ALARM, { when: Date.now() + msg.seconds * 1000 });
      break;
    case "lock-at":
      void chrome.alarms.create(LOCK_ALARM, { when: msg.when });
      break;
    case "sites":
      void coverSites();
      break;
    case "cancel-lock":
      void chrome.alarms.clear(LOCK_ALARM);
      break;
    case "opened":
      void (async () => {
        const from = sender.tab && (await chrome.windows.get(sender.tab.windowId));
        if (from?.type === "popup") await chrome.windows.remove(from.id!);
        if (!msg.popup) return;
        await new Promise((r) => setTimeout(r, 200));
        await openPopup();
      })();
  }
});

async function clearClipboard() {
  const url = chrome.runtime.getURL("offscreen.html");
  const open = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] });
  if (!open.length) {
    await chrome.offscreen.createDocument({ url, reasons: [chrome.offscreen.Reason.CLIPBOARD], justification: "Clear a copied API key from the clipboard" });
  }
  await chrome.runtime.sendMessage({ target: "offscreen" });
  await chrome.offscreen.closeDocument();
}
