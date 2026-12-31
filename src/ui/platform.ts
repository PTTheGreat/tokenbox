import type { Api } from "../core/api";
import type { Cache } from "../core/cache";

type Bytes = Uint8Array<ArrayBuffer>;

export type Intent = "open" | "create" | "recover";

/** What differs between the website and the browser extension. */
export interface Platform {
  kind: "web" | "extension";
  /** Small popup: always the phone layout. */
  compact?: boolean;
  api: Api;
  cache: Cache;
  /** Where the vault lives on the web, for the recovery kit. */
  site: string;
  /** Extension popup: open the same app in a tab. */
  openFull?: () => void;
  /** Extension: keeps the vault open between popups, in memory only. */
  session?: {
    load(): Promise<{ rawKey: Bytes; token: string | null } | null>;
    save(rawKey: Bytes, token: string | null, minutes: number): Promise<void>;
    clear(): Promise<void>;
  };
  /** Extension popup: it closes when the passkey prompt takes focus, so signing in gets its own window. */
  authWindow?: (intent: Intent) => void;
  /** Extension sign-in window: what it was opened to do. */
  intent?: Intent;
  /** Extension sign-in window: the vault is open, so the window has done its job. */
  onOpened?: () => void;
  /** The extension clears the clipboard after `seconds`. A web page isn't allowed to once it loses focus. */
  copy(text: string, seconds: number): Promise<void>;
  clearsClipboard?: boolean;
  /** Text captured outside the app (extension context menu), handed over once. */
  takeCapture?(): Promise<string | null>;
}
