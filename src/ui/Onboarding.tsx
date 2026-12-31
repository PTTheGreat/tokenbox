import { useRef, useState, type FormEvent } from "react";
import { Vault, WrongPasswordError, type BackupFile } from "../core/vault";
import { passwordScore } from "../core/health";
import { Icon } from "./icons";
import { PasswordInput, RecoveryKeyView, StrengthMeter, TrustBar, download, useApp } from "./parts";

function Brand() {
  const { t } = useApp();
  return (
    <div className="brand-hero">
      <Icon.Logo width={56} height={56} className="logo" />
      <h1>TokenBox</h1>
      <p>{t.tagline}</p>
    </div>
  );
}

export function Setup({ onReady, onRestored }: { onReady: (v: Vault) => void; onRestored: () => void }) {
  const { t, platform, lang, toast } = useApp();
  const [step, setStep] = useState<"welcome" | "password" | "recovery">("welcome");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [created, setCreated] = useState<{ vault: Vault; recoveryKey: string } | null>(null);
  const [ack, setAck] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const tooShort = pw.length < 10;
  const mismatch = pw2.length > 0 && pw !== pw2;

  async function create(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (tooShort || pw !== pw2) return;
    setBusy(true);
    try {
      const res = await Vault.create(platform.storage, pw);
      setCreated(res);
      setPw("");
      setPw2("");
      setStep("recovery");
    } finally {
      setBusy(false);
    }
  }

  async function restore(file: File) {
    const data = JSON.parse(await file.text()) as BackupFile;
    if (data?.format !== "tokenbox-backup") return toast("Not a TokenBox backup");
    await platform.storage.replaceAll(data.header, data.records);
    onRestored();
  }

  function kit() {
    if (!created) return;
    const date = new Date().toLocaleString(lang === "zh" ? "zh-CN" : "en-US");
    download(
      "TokenBox-Emergency-Kit.html",
      `<!doctype html><meta charset="utf-8"><title>TokenBox Emergency Kit</title>
<style>body{font:15px/1.6 -apple-system,system-ui,sans-serif;max-width:640px;margin:48px auto;color:#0f172a;padding:0 24px}
.k{font:600 20px/1.5 ui-monospace,Menlo,monospace;letter-spacing:.04em;background:#f1f5f9;border:1px dashed #94a3b8;border-radius:12px;padding:20px;text-align:center}
h1{font-size:22px}.muted{color:#64748b}.box{border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin-top:24px}</style>
<h1>🔐 TokenBox Emergency Kit</h1>
<p class="muted">${date}</p>
<p>${lang === "zh" ? "如果忘记了主密码，在解锁页点“忘记主密码？”，输入下面的恢复密钥即可重新设置主密码。" : "If you forget your master password, choose “Forgot your master password?” on the unlock screen and enter this Recovery Key."}</p>
<div class="k">${created.recoveryKey}</div>
<div class="box"><b>${lang === "zh" ? "主密码（可手写）" : "Master password (write by hand)"}</b><br><br>______________________________________</div>
<p class="muted">${lang === "zh" ? "请打印或离线保存此文件，不要放进 TokenBox 本身，也不要发给任何人。" : "Print it or keep it offline. Don't store it inside TokenBox and never share it."}</p>`,
      "text/html",
    );
  }

  if (step === "welcome")
    return (
      <div className="onboard">
        <div className="card">
          <Brand />
          <h2 className="center">{t.welcome_title}</h2>
          <p className="lead">{t.welcome_body}</p>
          <ul className="points">
            <li><Icon.Shield /><span>{t.welcome_p1}</span></li>
            <li><Icon.WifiOff /><span>{t.welcome_p2}</span></li>
            <li><Icon.Check /><span>{t.welcome_p3}</span></li>
          </ul>
          <button className="btn primary block" onClick={() => setStep("password")}>{t.get_started}</button>
          <button className="btn ghost block" onClick={() => fileRef.current?.click()}><Icon.Upload />{t.restore_backup}</button>
          <input ref={fileRef} type="file" accept=".json,.tokenbox" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
        </div>
        <TrustBar />
      </div>
    );

  if (step === "password")
    return (
      <div className="onboard">
        <form className="card" onSubmit={create}>
          <button type="button" className="link back" onClick={() => setStep("welcome")}><Icon.Back />{t.back}</button>
          <div className="step-icon"><Icon.Lock width={26} height={26} /></div>
          <h2 className="center">{t.create_pw_title}</h2>
          <p className="lead">{t.create_pw_body}</p>
          <label className="field">
            <span>{t.master_password}</span>
            <PasswordInput value={pw} onChange={setPw} autoFocus autoComplete="new-password" invalid={touched && tooShort} />
          </label>
          <StrengthMeter password={pw} />
          <label className="field">
            <span>{t.confirm_password}</span>
            <PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" invalid={mismatch} />
          </label>
          <p className="error">{touched && tooShort ? t.pw_too_short : mismatch ? t.pw_mismatch : "\u00a0"}</p>
          <button className="btn primary block" disabled={busy || tooShort || pw !== pw2 || passwordScore(pw) < 1}>
            {busy ? t.creating : t.continue}
          </button>
        </form>
        <TrustBar />
      </div>
    );

  return (
    <div className="onboard">
      <div className="card">
        <div className="step-icon gold"><Icon.Key width={26} height={26} /></div>
        <h2 className="center">{t.recovery_title}</h2>
        <p className="lead">{t.recovery_body}</p>
        <RecoveryKeyView value={created?.recoveryKey ?? ""} />
        <div className="row gap">
          <button className="btn secondary grow" onClick={kit}><Icon.Download />{t.download_kit}</button>
          <button
            className="btn secondary grow"
            onClick={async () => {
              await platform.copy(created!.recoveryKey, 60);
              setCopied(true);
            }}
          >
            <Icon.Copy />{copied ? t.copied : t.copy}
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>{t.recovery_ack}</span>
        </label>
        <button className="btn primary block" disabled={!ack} onClick={() => created && onReady(created.vault)}>
          {t.open_vault}
        </button>
      </div>
      <TrustBar />
    </div>
  );
}

export function LockScreen({ onUnlock, notice }: { onUnlock: (v: Vault, raw?: Uint8Array) => void; notice?: string }) {
  const { t, platform } = useApp();
  const [mode, setMode] = useState<"unlock" | "recover">("unlock");
  const [pw, setPw] = useState("");
  const [rk, setRk] = useState("");
  const [npw, setNpw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function unlock(e: FormEvent) {
    e.preventDefault();
    if (!pw) return;
    setBusy(true);
    setErr("");
    try {
      let raw: Uint8Array | undefined;
      const v = await Vault.unlock(platform.storage, pw, {
        onRawKey: platform.session ? (k) => (raw = k.slice()) : undefined,
      });
      setPw("");
      onUnlock(v, raw);
    } catch (ex) {
      setErr(ex instanceof WrongPasswordError ? t.wrong_password : String(ex));
    } finally {
      setBusy(false);
    }
  }

  async function recover(e: FormEvent) {
    e.preventDefault();
    if (npw.length < 10) return setErr(t.pw_too_short);
    setBusy(true);
    setErr("");
    try {
      const v = await Vault.recover(platform.storage, rk, npw);
      onUnlock(v);
    } catch (ex) {
      setErr(ex instanceof WrongPasswordError ? t.wrong_recovery : String(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="onboard lock">
      {mode === "unlock" ? (
        <form className="card" onSubmit={unlock}>
          <Brand />
          {notice && <p className="notice">{notice}</p>}
          <label className="field">
            <span>{t.master_password}</span>
            <PasswordInput value={pw} onChange={setPw} autoFocus invalid={!!err} />
          </label>
          <p className="error">{err || "\u00a0"}</p>
          <button className="btn primary block" disabled={busy || !pw}>
            <Icon.Lock />{busy ? t.unlocking : t.unlock}
          </button>
          <button type="button" className="link center-link" onClick={() => { setMode("recover"); setErr(""); }}>{t.forgot}</button>
        </form>
      ) : (
        <form className="card" onSubmit={recover}>
          <button type="button" className="link back" onClick={() => { setMode("unlock"); setErr(""); }}><Icon.Back />{t.back}</button>
          <div className="step-icon gold"><Icon.Key width={26} height={26} /></div>
          <h2 className="center">{t.recover_title}</h2>
          <label className="field">
            <span>{t.recovery_key}</span>
            <input className="mono" value={rk} onChange={(e) => setRk(e.target.value)} placeholder="TBX-XXXX-XXXX-…" spellCheck={false} autoCapitalize="characters" autoFocus />
          </label>
          <label className="field">
            <span>{t.new_password}</span>
            <PasswordInput value={npw} onChange={setNpw} autoComplete="new-password" />
          </label>
          <StrengthMeter password={npw} />
          <p className="error">{err || "\u00a0"}</p>
          <button className="btn primary block" disabled={busy || !rk || !npw}>{busy ? t.unlocking : t.recover}</button>
        </form>
      )}
      <TrustBar />
    </div>
  );
}
