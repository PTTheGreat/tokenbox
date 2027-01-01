import type { Api } from "../core/api";
import type { Cache } from "../core/cache";
import type { Used } from "../core/find";
import type { Account, Proof } from "../core/session";
import type { Lang } from "./i18n";

type Bytes = Uint8Array<ArrayBuffer>;

export type Intent = "open" | "create" | "recover";

/** What one open window of the app hears from the others. In the extension, opening one opens them all. */
export type News = { type: "wrote"; ids: string[] } | { type: "opened" } | { type: "locked" } | { type: "gone" };

/** The page behind the extension's popup. */
export interface Site {
  host: string;
  /** Present when cards don't appear there yet and could: asks the browser for access to this one site. */
  add?: () => Promise<boolean>;
}

/** Where the extension's save and fill cards appear. */
export interface Cards {
  /** What it reads has been explained, and answered with yes or no. */
  asked: boolean;
  on: boolean;
  everywhere: boolean;
  /** Platforms it knows but may not run on, such as ones that came with an update. */
  missing: number;
  /** Sites added by hand, as match patterns. */
  added: string[];
}

export interface Relayed {
  /** From the popup to the sign-in window: the number the passkey prompt needs. */
  number: NonNullable<Account["prepared"]>;
  /** From the sign-in window, which closes at once, to whoever opens the vault next. */
  proof: Proof;
}

/** What differs between the website and the browser extension. */
export interface Platform {
  kind: "web" | "extension";
  /** Small popup: always the phone layout. */
  compact?: boolean;
  api: Api;
  cache: Cache;
  /** Where the vault lives on the web, for the recovery kit. */
  site: string;
  /** What to put in front of the website's own paths, such as "/privacy". */
  base: string;
  lang: { initial: Lang; save(l: Lang): void };
  /** When each key was last copied or filled. Stays on this device, and only sorts the list. */
  used: { load(): Promise<Used>; mark(id: string): Promise<void> };
  /** Other windows of the app share the same local copy. */
  tell(n: News): void;
  listen(fn: (n: News) => void): () => void;
  /** Extension popup: open the same app in a tab. */
  openFull?: () => void;
  /** Extension: keeps the vault open between popups, in memory only. */
  session?: {
    load(): Promise<{ rawKey: Bytes; token: string | null } | null>;
    save(rawKey: Bytes, token: string | null, minutes: number): Promise<void>;
    /** The session was renewed while the vault is open. */
    renew(token: string): Promise<void>;
    clear(): Promise<void>;
  };
  /** Extension: what one of its windows got ready for the next, in memory only. Each is taken once. */
  relay?: {
    put<K extends keyof Relayed>(what: K, value: Relayed[K]): Promise<void>;
    take<K extends keyof Relayed>(what: K): Promise<Relayed[K] | null>;
  };
  /** Extension popup: it closes when the passkey prompt takes focus, so signing in gets its own window. */
  authWindow?: (intent: Intent) => void;
  /** Extension sign-in window: what it was opened to do. */
  intent?: Intent;
  /** Extension sign-in window: the vault is open, so the window has done its job. */
  onOpened?: () => void;
  /** Website: the vault was just locked, and a newer version of the app is waiting. */
  onLocked?: () => void;
  /** The extension clears the clipboard after `seconds`. A web page isn't allowed to once it loses focus. */
  copy(text: string, seconds: number): Promise<void>;
  clearsClipboard?: boolean;
  /** Extension popup: the page it was opened over. */
  here?: Site;
  /** Extension popup: copying is usually all you came for. */
  done?: () => void;
  /** Extension: where its cards appear. */
  cards?: { load(): Promise<Cards>; /** False when Chrome's own question was answered with no. */ setOn(on: boolean): Promise<boolean>; setEverywhere(on: boolean): Promise<void>; remove(site: string): Promise<void> };
}
