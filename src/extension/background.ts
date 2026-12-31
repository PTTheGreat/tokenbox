/**
 * TokenBox extension service worker. It never reads the vault and makes no network requests.
 * It expires the memory-only session, clears the clipboard, and hands a selected key to the popup.
 */
import { CAPTURE_KEY, CLIP_ALARM, LOCK_ALARM, SESSION_KEY, type Message } from "./messages";

const MENU_ID = "tokenbox-save-selection";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: chrome.i18n.getUILanguage().startsWith("zh") ? "保存到 TokenBox" : "Save to TokenBox",
    contexts: ["selection"],
  });
});
// Keep the session out of reach of content scripts. This is the default, made explicit.
void chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

async function openPopup() {
  try {
    await chrome.action.openPopup();
  } catch {
    // Older browsers, or no window in focus: the toolbar button still works.
  }
}

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  await chrome.storage.session.set({ [CAPTURE_KEY]: info.selectionText.trim().slice(0, 4096) });
  await openPopup();
});

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === LOCK_ALARM) await chrome.storage.session.remove(SESSION_KEY);
  if (a.name === CLIP_ALARM) await clearClipboard();
});

chrome.runtime.onMessage.addListener((msg: Message, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  switch (msg.type) {
    case "clear-clipboard-in":
      // Alarms can't be shorter than 30 seconds. A worker stays alive long enough for a shorter timer.
      if (msg.seconds < 30) setTimeout(() => void clearClipboard(), msg.seconds * 1000);
      else void chrome.alarms.create(CLIP_ALARM, { when: Date.now() + msg.seconds * 1000 });
      break;
    case "lock-at":
      void chrome.alarms.create(LOCK_ALARM, { when: msg.when });
      break;
    case "cancel-lock":
      void chrome.alarms.clear(LOCK_ALARM);
      break;
    case "opened":
      void (async () => {
        if (sender.tab?.windowId !== undefined) await chrome.windows.remove(sender.tab.windowId);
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
