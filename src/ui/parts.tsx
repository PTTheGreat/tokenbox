import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, OfflineError } from "../core/api";
import type { Used } from "../core/find";
import type { Item } from "../core/items";
import { PasskeyError } from "../core/passkey";
import { detectKey, getProvider } from "../core/providers";
import { Account, BadRecoveryCodeError, UnsyncedError, WrongVaultError, type Need } from "../core/session";
import type { Vault } from "../core/vault";
import { dict, type Lang, type T } from "./i18n";
import { Icon } from "./icons";
import type { Platform } from "./platform";

export interface Ctx {
  t: T;
  lang: Lang;
  setLang: (l: Lang) => void;
  platform: Platform;
  account: Account;
  toast: (msg: string) => void;
  /** Copies, says so, and remembers that this key was used. */
  copy: (text: string, id?: string) => Promise<boolean>;
  used: Used;
  /** The open vault, for its settings. */
  vault: { current: Vault | null };
}

const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

/** Language, toasts, copying and the account: what every window of the app shares. */
export function Provide({ platform, children }: { platform: Platform; children: ReactNode }) {
  const [lang, setLangState] = useState(platform.lang.initial);
  const [message, setMessage] = useState<{ text: string; n: number } | null>(null);
  const [used, setUsed] = useState<Used>({});
  const account = useMemo(() => new Account(platform.api, platform.cache, platform.session?.renew), [platform]);
  const vault = useRef<Vault | null>(null);
  const t = dict[lang];

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);
  useEffect(() => void platform.used.load().then(setUsed), [platform]);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => setMessage(null), 2600);
    return () => clearTimeout(id);
  }, [message]);
  const toast = useCallback((text: string) => setMessage((p) => ({ text, n: (p?.n ?? 0) + 1 })), []);

  const ctx = useMemo<Ctx>(
    () => ({
      t,
      lang,
      setLang: (l) => {
        platform.lang.save(l);
        setLangState(l);
      },
      platform,
      account,
      toast,
      used,
      vault,
      copy: async (text, id) => {
        const seconds = platform.clearsClipboard ? (vault.current?.settings.clipboardSeconds ?? 30) : 0;
        try {
          await platform.copy(text, seconds);
        } catch {
          toast(t.copy_failed);
          return false;
        }
        toast(seconds ? t.copied_clear(seconds) : t.copied);
        if (id) {
          void platform.used.mark(id);
          setUsed((u) => ({ ...u, [id]: Date.now() }));
        }
        return true;
      },
    }),
    [t, lang, platform, account, toast, used],
  );
  return (
    <AppCtx.Provider value={ctx}>
      {children}
      <div className="toast-wrap" role="status">{message && <div className="toast" key={message.n}>{message.text}</div>}</div>
    </AppCtx.Provider>
  );
}

export function explain(e: unknown, t: T): string {
  if (e instanceof PasskeyError) return t[`e_${e.code}`];
  if (e instanceof OfflineError) return t.e_offline;
  if (e instanceof BadRecoveryCodeError) return t.e_bad_code;
  if (e instanceof WrongVaultError) return t.e_wrong_vault;
  if (e instanceof UnsyncedError) return t.e_unsynced;
  if (e instanceof ApiError) {
    const known: Record<string, string> = {
      "unknown-passkey": t.e_unknown_passkey,
      "slow-down": t.e_slow_down,
      "last-passkey": t.e_last_passkey,
      "too-many-passkeys": t.e_too_many_passkeys,
      "too-many-computers": t.e_too_many_computers,
      "unknown-computer": t.e_unknown_computer,
    };
    if (known[e.code]) return known[e.code];
  }
  console.error(e);
  return t.e_failed;
}

/** How to put the terminal tool on a computer. There is no address yet while the front page is built: scripts/site.ts fills it in. */
export function Commands() {
  const { t, platform, toast } = useApp();
  const site = platform.base || (typeof location === "undefined" ? "{{site}}" : location.origin);
  return [`npm install -g ${site}/download/keysquirrel.tgz`, "keysquirrel connect"].map((c) => (
    <div className="command" key={c}>
      <code>{c}</code>
      <IconButton label={`${t.copy}: ${c}`} onClick={() => void navigator.clipboard.writeText(c).then(() => toast(t.copied))}><Icon.Copy /></IconButton>
    </div>
  ));
}

/** The website's own pages. They follow the language of the app you came from. */
export function DocLink({ to, children }: { to: "privacy" | "security" | "support"; children?: ReactNode }) {
  const { t, lang, platform } = useApp();
  return <a href={`${platform.base}/${to}?lang=${lang}`} target={platform.kind === "web" ? undefined : "_blank"} rel="noreferrer">{children ?? t[`doc_${to}`]}</a>;
}

/**
 * While a passkey button is on screen, keep what its prompt needs at hand, so the prompt appears on the click itself.
 * False while that is still on its way. The extension's popup does it for the window that will ask.
 */
export function useReady(need: Need | null): boolean {
  const { platform, account } = useApp();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!need || (platform.authWindow && need !== "open")) return;
    let last = -Infinity;
    const prepare = () => {
      if (document.visibilityState !== "visible" || performance.now() - last < 5_000) return;
      last = performance.now();
      account.prepare(need).then(
        () => {
          setReady(true);
          const number = platform.authWindow && account.prepared;
          if (number) void platform.relay?.put("number", number);
        },
        // The click asks again, and explains.
        () => {},
      );
    };
    prepare();
    // What was fetched goes stale on a page left open. Signs of someone coming back bring a new one.
    const signs = ["pointermove", "pointerdown", "keydown", "focus"] as const;
    for (const s of signs) window.addEventListener(s, prepare, { passive: true });
    document.addEventListener("visibilitychange", prepare);
    return () => {
      for (const s of signs) window.removeEventListener(s, prepare);
      document.removeEventListener("visibilitychange", prepare);
    };
  }, [need, platform, account]);
  return ready;
}

/** Run one async action at a time and keep its error for display. */
export function useAction() {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

const logos = import.meta.glob<string>("./logos/*.svg", { eager: true, query: "?url", import: "default" });

function hue(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}

/** The platform's logo, or its first letter when there isn't one. */
export function PlatformLogo({ of, size = 36 }: { of: Pick<Item, "provider" | "service">; size?: number }) {
  const p = getProvider(of.provider);
  const src = p && logos[`./logos/${p.id}.svg`];
  const name = p?.name ?? of.service;
  return (
    <span className="plogo" style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }} aria-hidden>
      {src ? (
        <img src={src} width={size * 0.56} height={size * 0.56} alt="" />
      ) : name ? (
        <b style={{ color: p?.color ?? `oklch(0.5 0.13 ${hue(name)})`, fontSize: size * 0.46 }}>{[...name][0].toUpperCase()}</b>
      ) : (
        <Icon.Key width={size * 0.5} height={size * 0.5} />
      )}
    </span>
  );
}

/** The way a provider's own dashboard shows a key: the public prefix, then the last four. */
export function maskKey(secret: string, dots = 4): string {
  const s = secret.trim();
  // Key files end the same way for everyone.
  if (s.includes("\n") || s.startsWith("{")) return "•".repeat(dots + 4);
  if (s.length <= 8) return "•".repeat(Math.max(s.length, 1));
  return `${detectKey(s).prefix}${"•".repeat(dots)}${s.slice(-4)}`;
}
export const lastFour = (secret: string) => maskKey(secret, 0).slice(-4);

/** Keeps password managers from offering to save an API key as a password. */
export const NOT_A_PASSWORD = { autoComplete: "off", autoCapitalize: "off", spellCheck: false, "data-1p-ignore": true, "data-lpignore": "true", "data-bwignore": true } as const;

export function Button({ busy, children, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button type="button" className={`btn ${className}`} aria-busy={busy || undefined} {...rest} disabled={rest.disabled || busy}>
      {children}
    </button>
  );
}

export function IconButton({ label, children, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className="error" role="alert">
      <Icon.Alert width={16} height={16} />
      <span>{children}</span>
    </p>
  );
}

export function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />;
}

/** Your own tags first, the most used in front, then two to start with. */
export function knownTags(items: Item[], t: T): string[] {
  const count = new Map<string, number>();
  for (const it of items) for (const tag of it.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
  return [...new Set([...[...count].sort((a, b) => b[1] - a[1]).map(([tag]) => tag), ...t.tag_defaults])];
}

/** Tap to add or take off; + for a new one. */
export function TagPicker({ value, known, onChange }: { value: string[]; known: string[]; onChange: (tags: string[]) => void }) {
  const { t } = useApp();
  const [typing, setTyping] = useState<string | null>(null);
  const shown = [...new Set([...known.slice(0, 6), ...value])];
  const add = (text: string) => {
    const tag = text.trim();
    setTyping(null);
    if (tag && !value.includes(tag)) onChange([...value, tag]);
  };
  return (
    <div className="picker" role="group" aria-label={t.tags}>
      {shown.map((tag) => (
        <button type="button" key={tag} className="tag" aria-pressed={value.includes(tag)} onClick={() => onChange(value.includes(tag) ? value.filter((x) => x !== tag) : [...value, tag])}>{tag}</button>
      ))}
      {typing === null ? (
        <button type="button" className="tag add" aria-label={t.tag_add} title={t.tag_add} onClick={() => setTyping("")}><Icon.Plus width={15} height={15} /></button>
      ) : (
        <input
          className="tag"
          autoFocus
          value={typing}
          placeholder={t.tag_new}
          aria-label={t.tag_new}
          list="all-tags"
          maxLength={24}
          onChange={(e) => (/[,，、]$/.test(e.target.value) ? add(e.target.value.slice(0, -1)) : setTyping(e.target.value))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              add(typing);
            } else if (e.key === "Escape") {
              e.stopPropagation();
              setTyping(null);
            }
          }}
          onBlur={() => add(typing)}
        />
      )}
      {known.length > 6 && <datalist id="all-tags">{known.slice(6).map((x) => <option key={x} value={x} />)}</datalist>}
    </div>
  );
}

/** Native dialog: focus trapping, Escape and the backdrop come from the browser. */
export function Dialog({ title, onClose, children, narrow }: { title: string; onClose: () => void; children: ReactNode; narrow?: boolean }) {
  const { t } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={narrow ? "narrow" : ""}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog-in">
        <header>
          <h2>{title}</h2>
          <IconButton label={t.close} onClick={onClose}><Icon.Close /></IconButton>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm(props: { title: string; body: ReactNode; go: string; danger?: boolean; busy?: boolean; error?: string; disabled?: boolean; cancel?: string; onGo: () => void; onClose: () => void; children?: ReactNode }) {
  const { t } = useApp();
  return (
    <Dialog title={props.title} onClose={props.onClose} narrow>
      {props.body && <p className="muted">{props.body}</p>}
      {props.children}
      <ErrorNote>{props.error}</ErrorNote>
      <footer>
        <Button onClick={props.onClose}>{props.cancel ?? t.cancel}</Button>
        <Button className={props.danger ? "danger" : "primary"} busy={props.busy} disabled={props.disabled} onClick={props.onGo}>{props.go}</Button>
      </footer>
    </Dialog>
  );
}

export function download(filename: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fmtDate(when: string | number | undefined, lang: Lang) {
  if (!when) return "";
  return new Date(when).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function fmtDay(when: number, lang: Lang, t: T) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(new Date()) - day(new Date(when))) / 86_400_000);
  return ago === 0 ? t.today : ago === 1 ? t.yesterday : `${fmtDate(when, lang)} `;
}
