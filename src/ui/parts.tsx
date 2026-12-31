import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, OfflineError } from "../core/api";
import { PasskeyError } from "../core/passkey";
import { detectKey, getProvider } from "../core/providers";
import { BadRecoveryCodeError, UnsyncedError, WrongVaultError, type Account } from "../core/session";
import type { Lang, T } from "./i18n";
import { Icon } from "./icons";
import type { Platform } from "./platform";

export interface Ctx {
  t: T;
  lang: Lang;
  setLang: (l: Lang) => void;
  platform: Platform;
  account: Account;
  toast: (msg: string) => void;
  copy: (text: string) => void;
}

export const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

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
    };
    if (known[e.code]) return known[e.code];
  }
  console.error(e);
  return t.e_failed;
}

/** Run one async action at a time and keep its error for display. */
export function useAction() {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => {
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

export function ProviderLogo({ id, size = 36 }: { id: string; size?: number }) {
  const p = getProvider(id);
  const src = logos[`./logos/${p.id}.svg`];
  return (
    <span className="plogo" style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }} aria-hidden>
      {src ? (
        <img src={src} width={size * 0.56} height={size * 0.56} alt="" />
      ) : p.id === "custom" ? (
        <Icon.Key width={size * 0.5} height={size * 0.5} />
      ) : (
        <b style={{ color: p.color, fontSize: size * 0.46 }}>{p.name.charAt(0)}</b>
      )}
    </span>
  );
}

/** The way a provider's own dashboard shows a key: the public prefix, then the last four. */
export function maskKey(secret: string, dots = 4): string {
  const s = secret.trim();
  if (s.length <= 8) return "•".repeat(Math.max(s.length, 1));
  return `${detectKey(s).prefix}${"•".repeat(dots)}${s.slice(-4)}`;
}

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
      <p className="muted">{props.body}</p>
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
