export const SESSION_KEY = "tb:session";
export const CAPTURE_KEY = "tb:capture";
export const LOCK_ALARM = "tb-lock";
export const CLIP_ALARM = "tb-clear-clipboard";

export interface SessionEntry {
  k: string;
  exp: number;
  minutes: number;
}
