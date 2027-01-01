import type { Capture } from "../core/capture";

export const SESSION_KEY = "ks:session";
export const LANG_KEY = "ks:lang";
export const USED_KEY = "ks:used";
/** Whether cards may appear on web pages: true or false once someone has answered, missing until then. */
export const CARDS_KEY = "ks:cards";
export const LOCK_ALARM = "ks-lock";
export const CLIP_ALARM = "ks-clear-clipboard";
export const SWEEP_ALARM = "ks-sweep";

/** Kept in chrome.storage.session: memory only, gone when the browser quits. */
export interface SessionEntry {
  k: string;
  token: string | null;
  exp: number;
  minutes: number;
}

/** Handed from one window of the extension to the next, and only good for a few minutes. In the same place. */
export const RELAY = "ks:relay:";

/**
 * A question for the person, waiting on some page: save this key, or fill that field? Also in
 * chrome.storage.session, for ten minutes at most. Its id is what lets a card open it.
 */
interface Asked {
  id: string;
  tab: number;
  frame: number;
  host: string;
  at: number;
}
export interface SaveTicket extends Asked {
  kind: "save";
  keys: Capture[];
  /** Its other half, saved a moment ago. */
  joins?: LastSaved;
  /** From the right-click menu, so say so if it's already saved. */
  asked?: boolean;
  /** The card has had its minute, or couldn't be shown. It waits behind the toolbar button now. */
  ignored?: boolean;
}
export interface FillTicket extends Asked {
  kind: "fill";
  /** The variable name next to the field. */
  variable: string;
  label: string;
  /** The name is still empty, so fill that in too. */
  both: boolean;
}
export type Ticket = SaveTicket | FillTicket;
export const TICKET = "ks:t:";

/** What's been typed on a save card so far, in case the page takes it down. */
export interface Draft {
  title: string;
  tags: string[];
  /** "Save" was pressed, and signing in is happening in another window. */
  go?: boolean;
}
export const DRAFT = "ks:d:";

/** What was saved last from a tab, so that the second half of a pair can join it. */
export interface LastSaved {
  tab: number;
  at: number;
  item: string;
  title: string;
  /** With only the first six characters of the secret, which is enough to tell which half it was. */
  key: Capture;
}
export const LAST_KEY = "ks:last";

export const KEEP = 10 * 60_000;

export const cardsOn = async () => (await chrome.storage.local.get(CARDS_KEY))[CARDS_KEY] as boolean | undefined;

export async function tickets(): Promise<Ticket[]> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all).flatMap(([k, v]) => (k.startsWith(TICKET) && Date.now() - (v as Ticket).at < KEEP ? [v as Ticket] : []));
}

/** To the background. Only the first four can come from a web page. */
export type Message =
  /** A page finished loading: is a card still waiting on this tab? */
  | { type: "hello" }
  | { type: "copied"; keys: Capture[]; host: string; asked?: boolean }
  | { type: "field"; host: string; variable: string; label: string; both: boolean; asked?: boolean }
  | { type: "gone"; ticket: string; why: "ignored" | "closed" | "blocked" }
  | { type: "clear-clipboard-in"; seconds: number }
  | { type: "lock-at"; when: number }
  | { type: "cancel-lock" }
  /** The sign-in window is done: close it, and bring the popup back if that's where it came from. */
  | { type: "opened"; popup: boolean }
  | { type: "answered"; ticket: string }
  /** Cards were turned on or off, so what runs in web pages has to follow. */
  | { type: "sites" };

/** To the page a card is on. */
export type ToPage =
  | { type: "show"; ticket: string }
  | { type: "showing"; ticket: string }
  | { type: "size"; ticket: string; height: number }
  | { type: "close"; ticket: string }
  | { type: "fill"; ticket: string; value: string; name: string }
  | { type: "menu"; what: "save" | "fill" };
