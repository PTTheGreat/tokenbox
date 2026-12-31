import { useEffect, useMemo, useRef, useState } from "react";
import { analyze, type Issue } from "../core/health";
import { detectKey, getProvider, parseDotenv, providerFromEnvName } from "../core/providers";
import { blankItem, WrongPasswordError, type BackupFile, type Item, type Vault } from "../core/vault";
import { Icon } from "./icons";
import { Modal, PasswordInput, ProviderAvatar, RecoveryKeyView, StrengthMeter, download, useApp } from "./parts";

export function HealthView({ items, onOpen }: { items: Item[]; onOpen: (id: string) => void }) {
  const { t } = useApp();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  useEffect(() => {
    analyze(items).then(setIssues);
  }, [items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const order: Issue["kind"][] = ["expired", "expiring", "duplicate", "old", "no-purpose"];
  const counts = order.map((k) => [k, issues?.filter((i) => i.kind === k).length ?? 0] as const);
  const score = issues ? Math.max(0, 100 - issues.reduce((s, i) => s + (i.kind === "expired" ? 15 : i.kind === "duplicate" ? 8 : i.kind === "expiring" ? 6 : i.kind === "old" ? 4 : 2), 0)) : 100;

  return (
    <div className="page">
      <header className="page-head">
        <h2>{t.health_title}</h2>
        <p className="muted">{t.health_body}</p>
      </header>
      <div className="health-summary">
        <div className={"score " + (score >= 85 ? "good" : score >= 60 ? "fair" : "poor")}>
          <svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.9" /><circle cx="18" cy="18" r="15.9" className="arc" strokeDasharray={`${score} 100`} /></svg>
          <b>{score}</b>
        </div>
        <div className="health-cards">
          {counts.map(([k, n]) => (
            <div key={k} className={"hc " + k + (n ? " has" : "")}><b>{n}</b><span>{t.issue[k]}</span></div>
          ))}
        </div>
      </div>
      {issues && issues.length === 0 && <p className="ok"><Icon.Check />{t.health_ok}</p>}
      {order.map((k) => {
        const list = issues?.filter((i) => i.kind === k) ?? [];
        if (!list.length) return null;
        return (
          <section key={k} className="panel">
            <h3 className="panel-title"><Icon.Alert width={16} height={16} />{t.issue[k]}</h3>
            {list.map((i) => {
              const it = byId.get(i.itemId)!;
              return (
                <button key={k + i.itemId} className="issue-row" onClick={() => onOpen(i.itemId)}>
                  <ProviderAvatar id={it.provider} size={28} />
                  <span className="grow">{it.title}</span>
                  <span className="muted small">
                    {i.kind === "expired" ? t.expired_ago(i.days!) : i.kind === "expiring" ? t.expires_in(i.days!) : i.kind === "duplicate" ? i.related!.map((r) => byId.get(r)?.title).join(", ") : ""}
                  </span>
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

export function SettingsView({ vault, onChanged, onErased, onImport }: { vault: Vault; onChanged: () => void; onErased: () => void; onImport: () => void }) {
  const { t, lang, setLang, toast } = useApp();
  const s = vault.settings;
  const [modal, setModal] = useState<null | "pw" | "recovery" | "erase">(null);

  async function update(patch: Partial<typeof s>) {
    await vault.saveSettings({ ...s, ...patch });
    onChanged();
  }

  async function exportBackup() {
    const b = await vault.exportBackup();
    download(`tokenbox-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 1));
  }

  return (
    <div className="page">
      <header className="page-head"><h2>{t.settings_title}</h2></header>

      <section className="panel">
        <h3 className="panel-title">{t.s_security}</h3>
        <div className="setting">
          <span>{t.s_autolock}</span>
          <select value={s.autoLockMinutes} onChange={(e) => update({ autoLockMinutes: +e.target.value })}>
            {[1, 2, 5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{t.minutes(n)}</option>)}
          </select>
        </div>
        <div className="setting">
          <span>{t.s_clipboard}</span>
          <select value={s.clipboardSeconds} onChange={(e) => update({ clipboardSeconds: +e.target.value })}>
            {[10, 30, 60, 90].map((n) => <option key={n} value={n}>{t.seconds(n)}</option>)}
            <option value={0}>{t.off}</option>
          </select>
        </div>
        <label className="setting">
          <span>{t.s_lock_hidden}</span>
          <input type="checkbox" className="switch" checked={s.lockWhenHidden} onChange={(e) => update({ lockWhenHidden: e.target.checked })} />
        </label>
        <div className="setting">
          <span>{t.s_change_pw}</span>
          <button className="btn secondary small" onClick={() => setModal("pw")}>{t.edit}</button>
        </div>
        <div className="setting">
          <span>{t.s_new_recovery}<small className="muted block">{t.s_new_recovery_body}</small></span>
          <button className="btn secondary small" onClick={() => setModal("recovery")}>{t.generate}</button>
        </div>
      </section>

      <section className="panel">
        <h3 className="panel-title">{t.s_data}</h3>
        <div className="setting">
          <span>{t.s_export}<small className="muted block">{t.s_export_body}</small></span>
          <button className="btn secondary small" onClick={exportBackup}><Icon.Download />{t.export_btn}</button>
        </div>
        <div className="setting">
          <span>{t.s_import}</span>
          <button className="btn secondary small" onClick={onImport}><Icon.Upload />{t.import_title}</button>
        </div>
        <div className="setting">
          <span>{t.s_language}</span>
          <select value={lang} onChange={(e) => { setLang(e.target.value as "zh" | "en"); void update({ language: e.target.value as "zh" | "en" }); }}>
            <option value="zh">简体中文</option>
            <option value="en">English</option>
          </select>
        </div>
      </section>

      <section className="panel about">
        <h3 className="panel-title"><Icon.Shield width={16} height={16} />{t.s_about}</h3>
        <p>{t.s_about_body(vault.kdf.m, vault.kdf.t)}</p>
      </section>

      <section className="panel danger-zone">
        <h3 className="panel-title">{t.s_danger}</h3>
        <div className="setting">
          <span>{t.s_erase}<small className="muted block">{t.s_erase_body}</small></span>
          <button className="btn danger small" onClick={() => setModal("erase")}>{t.delete}</button>
        </div>
      </section>

      {modal === "pw" && <ChangePassword vault={vault} onDone={() => { setModal(null); toast(t.pw_changed); }} onClose={() => setModal(null)} />}
      {modal === "recovery" && <NewRecovery vault={vault} onClose={() => setModal(null)} />}
      {modal === "erase" && (
        <ConfirmPassword
          title={t.s_erase}
          label={t.s_erase_confirm}
          danger
          vault={vault}
          onClose={() => setModal(null)}
          onConfirmed={async () => { await vault.destroy(); onErased(); }}
        />
      )}
    </div>
  );
}

function ChangePassword({ vault, onDone, onClose }: { vault: Vault; onDone: () => void; onClose: () => void }) {
  const { t } = useApp();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t.s_change_pw} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (next.length < 10) return setErr(t.pw_too_short);
          setBusy(true);
          try {
            await vault.changePassword(cur, next);
            onDone();
          } catch (ex) {
            setErr(ex instanceof WrongPasswordError ? t.wrong_password : String(ex));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field"><span>{t.current_password}</span><PasswordInput value={cur} onChange={setCur} autoFocus /></label>
        <label className="field"><span>{t.new_password}</span><PasswordInput value={next} onChange={setNext} autoComplete="new-password" /></label>
        <StrengthMeter password={next} />
        <p className="error">{err || "\u00a0"}</p>
        <button className="btn primary block" disabled={busy}>{t.save}</button>
      </form>
    </Modal>
  );
}

function NewRecovery({ vault, onClose }: { vault: Vault; onClose: () => void }) {
  const { t, platform } = useApp();
  const [pw, setPw] = useState("");
  const [key, setKey] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal title={t.s_new_recovery} onClose={onClose}>
      {key ? (
        <>
          <p>{t.recovery_body}</p>
          <RecoveryKeyView value={key} />
          <button className="btn secondary block" onClick={() => platform.copy(key, 60)}><Icon.Copy />{t.copy}</button>
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              setKey(await vault.rotateRecoveryKey(pw));
            } catch {
              setErr(t.wrong_password);
            }
          }}
        >
          <p className="muted">{t.s_new_recovery_body}</p>
          <label className="field"><span>{t.current_password}</span><PasswordInput value={pw} onChange={setPw} autoFocus /></label>
          <p className="error">{err || "\u00a0"}</p>
          <button className="btn primary block">{t.generate}</button>
        </form>
      )}
    </Modal>
  );
}

function ConfirmPassword(props: { title: string; label: string; vault: Vault; danger?: boolean; onClose: () => void; onConfirmed: () => void }) {
  const { t } = useApp();
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await props.vault.verifyPassword(pw)) props.onConfirmed();
          else setErr(t.wrong_password);
        }}
      >
        <label className="field"><span>{props.label}</span><PasswordInput value={pw} onChange={setPw} autoFocus /></label>
        <p className="error">{err || "\u00a0"}</p>
        <button className={"btn block " + (props.danger ? "danger" : "primary")}>{t.delete}</button>
      </form>
    </Modal>
  );
}

export function ImportDialog({ vault, onClose, onDone }: { vault: Vault; onClose: () => void; onDone: () => void }) {
  const { t, toast } = useApp();
  const [tab, setTab] = useState<"env" | "backup">("env");
  const [env, setEnv] = useState("");
  const [file, setFile] = useState<BackupFile | null>(null);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => parseDotenv(env), [env]);

  async function importEnv() {
    for (const { name, value } of parsed) {
      const d = detectKey(value);
      const provider = d.providers[0] ?? providerFromEnvName(name) ?? "custom";
      await vault.save(blankItem({ provider, title: `${getProvider(provider).name} · ${name}`, secret: value, notes: `Imported from .env (${name})` }));
    }
    toast(t.import_done(parsed.length, 0));
    onDone();
  }

  async function importBackup() {
    if (!file) return;
    try {
      const r = await vault.importBackup(file, pw);
      toast(t.import_done(r.added, r.updated));
      onDone();
    } catch (ex) {
      setErr(ex instanceof WrongPasswordError ? t.wrong_password : String(ex));
    }
  }

  return (
    <Modal title={t.import_title} onClose={onClose} wide>
      <div className="tabs">
        <button className={tab === "env" ? "on" : ""} onClick={() => setTab("env")}>.env</button>
        <button className={tab === "backup" ? "on" : ""} onClick={() => setTab("backup")}>{t.import_backup}</button>
      </div>
      {tab === "env" ? (
        <>
          <label className="field">
            <span>{t.import_env}</span>
            <textarea className="mono" rows={7} value={env} placeholder={t.import_env_ph} onChange={(e) => setEnv(e.target.value)} spellCheck={false} />
          </label>
          {parsed.length > 0 && (
            <ul className="import-preview">
              {parsed.map((p, i) => {
                const prov = detectKey(p.value).providers[0] ?? providerFromEnvName(p.name) ?? "custom";
                return <li key={i}><ProviderAvatar id={prov} size={20} /><code>{p.name}</code><span className="muted">{getProvider(prov).name}</span></li>;
              })}
            </ul>
          )}
          <button className="btn primary block" disabled={!parsed.length} onClick={importEnv}>
            {parsed.length ? t.import_preview(parsed.length) : t.do_import}
          </button>
        </>
      ) : (
        <>
          <button className="btn secondary block" onClick={() => fileRef.current?.click()}><Icon.Upload />{file ? `✓ ${new Date(file.exportedAt).toLocaleString()}` : t.choose_file}</button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const data = JSON.parse(await f.text());
                if (data?.format !== "tokenbox-backup") throw new Error();
                setFile(data);
                setErr("");
              } catch {
                setErr("Not a TokenBox backup");
              }
            }}
          />
          <label className="field"><span>{t.import_backup_pw}</span><PasswordInput value={pw} onChange={setPw} /></label>
          <p className="error">{err || "\u00a0"}</p>
          <button className="btn primary block" disabled={!file || !pw} onClick={importBackup}>{t.do_import}</button>
        </>
      )}
    </Modal>
  );
}
