export const SESSION_KEY = "tb:session";
export const CAPTURE_KEY = "tb:capture";
export const LOCK_ALARM = "tb-lock";
export const CLIP_ALARM = "tb-clear-clipboard";

/** Kept in chrome.storage.session: memory only, gone when the browser quits. */
export interface SessionEntry {
  k: string;
  token: string | null;
  exp: number;
  minutes: number;
}

export type Message =
  | { type: "clear-clipboard-in"; seconds: number }
  | { type: "lock-at"; when: number }
  | { type: "cancel-lock" }
  /** The sign-in window is done: close it and bring the popup back. */
  | { type: "opened" };
