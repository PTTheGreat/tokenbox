import type { VaultStorage } from "../core/storage";

/** What differs between the web app and the browser extension. */
export interface Platform {
  kind: "web" | "extension";
  /** fixed-size popup layout */
  compact?: boolean;
  /** open the same UI in a full browser tab (extension popup only) */
  openFull?: () => void;
  storage: VaultStorage;
  /** Memory-only cache of the vault key so the extension popup can reopen without a password. */
  session?: {
    load(): Promise<Uint8Array<ArrayBuffer> | null>;
    save(raw: Uint8Array, minutes: number): Promise<void>;
    clear(): Promise<void>;
  };
  /** Copy, then clear the clipboard after `seconds` if it still holds what we put there. */
  copy(text: string, seconds: number): Promise<void>;
  /** A value captured outside the UI (extension context menu), consumed once. */
  takePendingCapture?(): Promise<string | null>;
}

let clearTimer: ReturnType<typeof setTimeout> | undefined;

export async function webCopy(text: string, seconds: number) {
  await navigator.clipboard.writeText(text);
  clearTimeout(clearTimer);
  if (seconds > 0) {
    clearTimer = setTimeout(async () => {
      try {
        const now = await navigator.clipboard.readText();
        if (now === text) await navigator.clipboard.writeText("");
      } catch {
        // Reading the clipboard needs focus/permission. If we can't check, clear anyway:
        // leaving a secret on the clipboard is the worse outcome.
        try {
          await navigator.clipboard.writeText("");
        } catch {
          /* page not focused; nothing more we can do */
        }
      }
    }, seconds * 1000);
  }
}
