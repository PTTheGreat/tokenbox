/**
 * Runs in the pages of the listed platforms, and wherever else you allow it. It watches for two
 * things: a key being copied, and an empty field that asks for one. What it finds goes to the
 * extension and nowhere else. It can't reach the network or the vault; those stay in the card,
 * a page of the extension's own that the site around it can't look into.
 */
import { classifyField, findKeys, platformFor, siteName, type Capture } from "../core/capture";
import type { Message, ToPage } from "./messages";

type Box = HTMLInputElement | HTMLTextAreaElement;
interface Field {
  el: HTMLElement;
  /** The other half of a NAME = value row. */
  name?: Box;
  value?: Box;
  variable: string;
  label: string;
}

// Injected again, after an update or from the right-click menu: the newer copy takes over.
const world = globalThis as { ksStop?: () => void };
world.ksStop?.();
const running = new AbortController();
world.ksStop = () => running.abort();
function on<K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, capture = false) {
  addEventListener(type, fn, { capture, passive: type === "scroll", signal: running.signal });
}

const isBox = (el: unknown): el is Box => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|password|)$/.test(el.type));
const words = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const up = (el: Element): Element | null => el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null;

function focused(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

async function send<T>(m: Message): Promise<T | null> {
  try {
    return await chrome.runtime.sendMessage<Message, T>(m);
  } catch {
    // The extension was updated or removed while this page stayed open.
    return null;
  }
}

// ---------- a key was copied ----------

let pressed: Element | null = null;
let named = "";
/** A page may both select the text and copy it, so the same key twice within a second is one copy. */
let last = "";

/** The closest words to what was pressed, leaving out the key and the button's own "Copy". */
function wordsNear(text: string): string {
  const at = pressed?.isConnected ? pressed : (getSelection()?.anchorNode?.parentElement ?? focused());
  for (let el = at, depth = 0; el && depth < 8; el = up(el), depth++) {
    const said = words(`${el.getAttribute("aria-label") ?? ""} ${(el as HTMLElement).innerText ?? el.textContent ?? ""}`.replaceAll(text, " "));
    if (/\p{L}{2}/u.test(said) && !/^(copy|copied|复制|已复制|拷贝)?( (copy|copied|复制|已复制|拷贝))*\W*$/i.test(said)) return said.slice(0, 160);
  }
  return "";
}

function selected(): string {
  const el = focused();
  if (isBox(el)) return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
  return String(getSelection() ?? "");
}

function here(): Pick<Capture, "service" | "url"> {
  const name = document.querySelector<HTMLMetaElement>('meta[property="og:site_name"], meta[name="application-name"]')?.content;
  return { service: siteName(location.host, { name, title: document.title }), url: location.origin + location.pathname };
}

function copied(text: string, asked = false) {
  // Only what a person just did.
  if (!asked && (!navigator.userActivation.isActive || text === last)) return;
  const label = wordsNear(text);
  const dialog = document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]');
  const near = { host: location.host, label, around: `${document.title} ${location.pathname} ${words(dialog?.textContent).slice(0, 600)}` };
  let keys = findKeys(text, near);
  // Asked for by hand, so it's a key even if it doesn't look like one.
  if (!keys.length && asked && text.trim()) keys = [{ secret: text.trim(), env: "", ...platformFor(text.trim(), location.host) }];
  // Anything else is none of our business, and isn't kept.
  if (!keys.length) return;
  last = text;
  setTimeout(() => (last = ""), 1000);
  const about = { ...here(), label: label.length <= 40 ? label.replace(/[:：*]\s*$/, "") : "", name: keys.length === 1 ? named : "", parts: [] };
  void send<string>({ type: "copied", keys: keys.map((k) => ({ ...k, ...about })), host: location.host, asked }).then((ticket) => ticket && show(ticket));
  named = "";
}

on("pointerdown", (e) => void (pressed = e.composedPath()[0] as Element), true);
document.addEventListener("ks:copied", (e) => copied(String((e as CustomEvent).detail)), { signal: running.signal });

let copying = "";
on(
  "copy",
  () => {
    copying = selected();
    // By then the page has had its say about what really goes on the clipboard.
    setTimeout(() => {
      const text = copying;
      copying = "";
      if (text) copied(text);
    });
  },
  true,
);
on("copy", (e) => void (copying = e.clipboardData?.getData("text/plain") || copying));

// ---------- a field wants a key ----------

function describe(el: Box) {
  const by = el.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => (el.getRootNode() as Document | ShadowRoot).getElementById(id)?.textContent);
  let label = words([...(el.labels ?? []), ...(by ? [{ textContent: by.join(" ") }] : [])].map((l) => l.textContent).join(" "));
  // Plenty of forms put the label next to the field without connecting the two.
  for (let p = up(el), depth = 0; !label && p && depth < 3; p = up(p), depth++) label = words(p.textContent).length <= 60 ? words(p.textContent) : "";
  const attrs = ["aria-label", "placeholder", "name", "id", "autocomplete", "data-testid"].map((a) => el.getAttribute(a) ?? "").join(" ");
  return { label, attrs, kind: classifyField({ label, attrs }) };
}

/** The nearest field of the other kind in the same row, group or form. */
function partner(el: Box, kind: "variable" | "value"): Box | undefined {
  for (let p = up(el), depth = 0; p && depth < 10; p = up(p), depth++) {
    const all = [...p.querySelectorAll<HTMLElement>("input, textarea")].filter(isBox);
    const at = all.indexOf(el);
    const side = kind === "variable" ? all.slice(at + 1) : all.slice(0, Math.max(at, 0)).reverse();
    const found = side.find((b) => describe(b).kind === (kind === "variable" ? "value" : "variable"));
    if (found) return found;
  }
}

function read(el: Element | null): Field | null {
  if (!isBox(el) || el.disabled || el.readOnly) return null;
  const { label, attrs, kind } = describe(el);
  const text = `${label} ${attrs}`;
  if (kind === "secret") return { el, value: el, variable: "", label: text };
  if (kind !== "variable" && kind !== "value") return null;
  const other = partner(el, kind);
  if (!other) return null;
  const [name, value] = kind === "variable" ? [el, other] : [other, el];
  return { el, name, value, variable: name.value, label: text };
}

const dismissed = new WeakSet<Element>();

function ask(field: Field, byHand = false) {
  const both = !!field.name && !field.name.value;
  void send<string>({ type: "field", host: location.host, variable: field.variable, label: field.label, both, asked: byHand }).then((ticket) => {
    if (ticket && focused() === field.el) show(ticket, field);
  });
}

on("focusin", (e) => {
  const el = e.composedPath()[0] as Element;
  if (card?.field && card.field.el !== el) hide("closed");
  // The page may put the cursor there itself when a form opens, so wait for it to settle.
  setTimeout(() => {
    if (!navigator.userActivation.hasBeenActive || focused() !== el || dismissed.has(el) || card?.field?.el === el) return;
    const field = read(el);
    if (field && !(field.value as Box).value && (field.el as Box).value === "") ask(field);
  }, 60);
});

on(
  "input",
  (e) => {
    const el = e.composedPath()[0] as Element;
    if (filling) return;
    if (card?.field?.el === el) hide("closed");
    // What you call a key while making it is the best name for it here too.
    if (isBox(el) && el.type !== "password" && el.value.length < 80) {
      const { kind } = describe(el);
      if (kind === "name" || (kind === "variable" && !partner(el, "variable"))) named = el.value.trim();
    }
  },
  true,
);

let filling = false;
function put(el: Element, text: string) {
  filling = true;
  if (isBox(el)) {
    // Through the prototype, so that React and friends notice the change.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertFromPaste", data: text }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    (el as HTMLElement).focus();
    document.execCommand("insertText", false, text);
  }
  filling = false;
}

// ---------- the card ----------

interface Card {
  ticket: string;
  host: HTMLElement;
  frame: HTMLIFrameElement;
  field?: Field;
  height: number;
  timers: number[];
}
let card: Card | null = null;

const WIDTH = 384;

function place(c: Card) {
  const s = c.host.style;
  if (!c.field) {
    s.width = `min(${WIDTH}px, 100vw)`;
    s.inset = "4px 4px auto auto";
    return;
  }
  // Under the field, or above it when there's no room below. The frame has a margin for its shadow.
  const r = c.field.el.getBoundingClientRect();
  const width = Math.min(WIDTH, innerWidth);
  const left = Math.min(Math.max(r.left - 12, 0), innerWidth - width);
  const below = r.bottom - 4 + c.height <= innerHeight || r.top < c.height;
  s.width = `${width}px`;
  s.inset = `${below ? r.bottom - 4 : r.top + 4 - c.height}px auto auto ${left}px`;
}

function show(ticket: string, field?: Field) {
  if (card?.ticket === ticket && card.host.isConnected) return;
  hide();
  const host = document.createElement("div");
  // A popover sits in the top layer, above the page's own dialogs and out of reach of its z-index.
  host.popover = "manual";
  Object.assign(host.style, { position: "fixed", margin: "0", border: "0", padding: "0", background: "none", overflow: "hidden", colorScheme: "normal", pointerEvents: "none", opacity: "0", maxWidth: "none", maxHeight: "none" });
  const frame = document.createElement("iframe");
  frame.title = "KeySquirrel";
  frame.allow = "publickey-credentials-get *; clipboard-write *";
  frame.src = chrome.runtime.getURL(`card.html#${ticket}`);
  // Only see-through when both sides agree on light or dark.
  Object.assign(frame.style, { display: "block", width: "100%", height: "100%", border: "0", colorScheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" });
  host.attachShadow({ mode: "closed" }).append(frame);
  const c: Card = { ticket, host, frame, field, height: 0, timers: [] };
  card = c;
  place(c);
  // Everything outside a modal dialog is out of reach, so go inside it.
  ([...document.querySelectorAll("dialog")].filter((d) => d.matches(":modal")).at(-1) ?? document.documentElement).append(host);
  host.showPopover();
  // Some sites forbid all outside frames. The toolbar popup takes over there.
  c.timers.push(window.setTimeout(() => !c.height && hide("blocked"), 4000));
  c.timers.push(
    window.setInterval(() => {
      if (field && !field.el.isConnected) return hide("closed");
      if (host.isConnected && host.matches(":popover-open")) return;
      // The page closed the dialog the card was in, or swept it away: put it back.
      card = null;
      stop(c);
      host.remove();
      show(ticket, field);
    }, 400),
  );
}

const stop = (c: Card) => c.timers.forEach(clearTimeout);

function hide(why?: "closed" | "blocked") {
  const c = card;
  if (!c) return;
  card = null;
  stop(c);
  if (why) {
    if (c.field) dismissed.add(c.field.el);
    void send({ type: "gone", ticket: c.ticket, why });
  }
  c.host.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(-6px)" }], { duration: c.height ? 140 : 0, easing: "ease-in", fill: "forwards" }).finished.then(() => c.host.remove(), () => c.host.remove());
}

function size(c: Card, height: number) {
  const first = !c.height;
  c.height = height;
  c.host.style.height = `${height}px`;
  place(c);
  if (!first) return;
  Object.assign(c.host.style, { opacity: "1", pointerEvents: "auto" });
  // So you can type what it's for right away. A field keeps the cursor, in case you'd rather type in it.
  if (!c.field) c.frame.focus({ preventScroll: true });
  const from = c.field ? "translateY(-4px)" : "translate(16px, -8px) scale(0.97)";
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) c.host.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: c.field ? 120 : 320, easing: "cubic-bezier(0.2, 0.9, 0.2, 1)" });
}

function hear(m: ToPage, sender: chrome.runtime.MessageSender, reply: (answer: unknown) => void) {
  if (sender.id !== chrome.runtime.id) return;
  if (m.type === "menu") {
    if (m.what === "save") return copied(selected(), true);
    const el = focused() as HTMLElement | null;
    const field = read(el) ?? (el && (isBox(el) || el.isContentEditable) ? { el, variable: "", label: isBox(el) ? describe(el).label : "" } : null);
    return field && ask(field, true);
  }
  if (m.type === "show") {
    show(m.ticket);
    return reply(true);
  }
  const c = card;
  if (m.type === "showing") return reply(c?.ticket === m.ticket && c.height > 0);
  if (c?.ticket !== m.ticket) return;
  if (m.type === "size") size(c, m.height);
  if (m.type === "close") {
    hide();
    if (c.field) {
      dismissed.add(c.field.el);
      c.field.el.focus();
    }
  }
  if (m.type === "fill" && c.field) {
    const { el, name, value } = c.field;
    dismissed.add(el);
    hide();
    if (name && !name.value) put(name, m.name);
    put(value ?? el, m.value);
    (value ?? el).focus();
    // It's filled now. If someone empties it, offering again is welcome.
    setTimeout(() => dismissed.delete(el), 500);
  }
}
chrome.runtime.onMessage.addListener(hear);
running.signal.addEventListener("abort", () => {
  hide();
  chrome.runtime?.onMessage?.removeListener(hear);
});

// Focus traps in the page's dialogs would pull the cursor straight back out of the card.
for (const type of ["focusin", "focusout", "focus", "blur"] as const) {
  on(type, (e) => card && (e.target === card.host || (e as FocusEvent).relatedTarget === card.host) && e.stopImmediatePropagation(), true);
}

on("pointerdown", (e) => card?.field && e.target !== card.host && e.composedPath()[0] !== card.field.el && hide("closed"), true);
on(
  "keydown",
  (e) => {
    if (!card?.field || focused() !== card.field.el) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      hide("closed");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopImmediatePropagation();
      card.frame.focus();
    } else if (e.key === "Tab") hide("closed");
  },
  true,
);
for (const type of ["scroll", "resize"] as const) on(type, () => card?.field && place(card), true);

// Making a key often ends with the page reloading. The card comes back if it was still waiting.
if (top === self) void send<string>({ type: "hello" }).then((ticket) => ticket && !card && show(ticket));
