/**
 * TokenBox extension service worker.
 * - Never sees vault contents. It only expires the memory-only session key,
 *   clears the clipboard, and passes a context-menu selection to the popup.
 * - Requests no host permissions and makes no network requests.
 */
import { CAPTURE_KEY, CLIP_ALARM, LOCK_ALARM, SESSION_KEY } from "./messages";

const MENU_ID = "tokenbox-save-selection";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: chrome.i18n.getUILanguage().startsWith("zh") ? "保存到 TokenBox" : "Save to TokenBox",
    contexts: ["selection"],
  });
  // Keep the session key out of reach of content scripts (the default, made explicit).
  chrome.storage.session.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  await chrome.storage.session.set({ [CAPTURE_KEY]: info.selectionText.trim().slice(0, 4096) });
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?full=1") });
  }
});

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === LOCK_ALARM) await chrome.storage.session.remove(SESSION_KEY);
  if (a.name === CLIP_ALARM) await clearClipboard();
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === "schedule-clipboard-clear") {
    // alarms have a 30s floor; use a timer for shorter delays while the worker is alive
    const ms = Math.max(1, msg.seconds) * 1000;
    if (ms < 30_000) setTimeout(clearClipboard, ms);
    else chrome.alarms.create(CLIP_ALARM, { when: Date.now() + ms });
    reply(true);
  }
  if (msg?.type === "schedule-lock") {
    chrome.alarms.create(LOCK_ALARM, { when: msg.when });
    reply(true);
  }
  if (msg?.type === "cancel-lock") {
    chrome.alarms.clear(LOCK_ALARM);
    reply(true);
  }
});

async function clearClipboard() {
  const url = chrome.runtime.getURL("offscreen.html");
  const existing = await chrome.runtime.getContexts?.({ contextTypes: ["OFFSCREEN_DOCUMENT" as chrome.runtime.ContextType], documentUrls: [url] });
  if (!existing?.length) {
    await chrome.offscreen.createDocument({ url, reasons: ["CLIPBOARD" as chrome.offscreen.Reason], justification: "Clear a copied API key from the clipboard" });
  }
  await chrome.runtime.sendMessage({ target: "offscreen", type: "clear-clipboard" });
}
