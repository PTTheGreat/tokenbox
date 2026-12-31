import { createContext, useContext, useState, type ReactNode } from "react";
import { getProvider } from "../core/providers";
import { passwordScore } from "../core/health";
import type { Lang, T } from "./i18n";
import type { Platform } from "./platform";
import { Icon } from "./icons";

export interface Ctx {
  t: T;
  lang: Lang;
  setLang: (l: Lang) => void;
  platform: Platform;
  toast: (msg: string) => void;
}

export const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

export function ProviderAvatar({ id, size = 36 }: { id: string; size?: number }) {
  const p = getProvider(id);
  const letter = p.id === "custom" ? "" : p.name.charAt(0).toUpperCase();
  return (
    <span className="avatar" style={{ background: p.color, width: size, height: size, fontSize: size * 0.44 }} aria-hidden>
      {letter || <Icon.Key width={size * 0.5} height={size * 0.5} />}
    </span>
  );
}

export function TrustBar({ compact = false }: { compact?: boolean }) {
  const { t } = useApp();
  return (
    <div className={"trust" + (compact ? " compact" : "")}>
      <span><Icon.Device width={14} height={14} />{t.trust_local}</span>
      <span><Icon.Shield width={14} height={14} />{t.trust_zk}</span>
      <span><Icon.WifiOff width={14} height={14} />{t.trust_offline}</span>
    </div>
  );
}

export function PasswordInput(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  autoComplete?: string;
  id?: string;
  invalid?: boolean;
}) {
  const [show, setShow] = useState(false);
  const { t } = useApp();
  return (
    <div className={"pw-input" + (props.invalid ? " invalid" : "")}>
      <input
        id={props.id}
        type={show ? "text" : "password"}
        value={props.value}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        autoComplete={props.autoComplete ?? "current-password"}
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => props.onChange(e.target.value)}
      />
      <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? t.hide : t.reveal}>
        {show ? <Icon.EyeOff /> : <Icon.Eye />}
      </button>
    </div>
  );
}

export function StrengthMeter({ password }: { password: string }) {
  const { t } = useApp();
  const s = passwordScore(password);
  return (
    <div className="strength" data-score={s}>
      <div className="bars">{[1, 2, 3, 4].map((i) => <i key={i} className={i <= s ? "on" : ""} />)}</div>
      <span>{password ? t.strength[s] : "\u00a0"}</span>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon.Close /></button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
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

export function fmtDate(iso: string | undefined, lang: Lang) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function RecoveryKeyView({ value }: { value: string }) {
  return (
    <div className="recovery-key" data-testid="recovery-key" aria-label={value}>
      {value.split("-").map((g, i) => <span key={i}>{g}</span>)}
    </div>
  );
}
