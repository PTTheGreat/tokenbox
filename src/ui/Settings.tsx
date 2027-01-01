import { useEffect, useRef, useState } from "react";
import type { PasskeyInfo, Plan } from "../shared/protocol";
import { readPaste, type Line } from "../core/capture";
import { wipe } from "../core/encoding";
import { openBackup } from "../core/session";
import type { BackupFile, Vault } from "../core/vault";
import { Agents } from "./Agents";
import { RecoveryCodeDialog } from "./Gate";
import { Icon } from "./icons";
import { Button, Confirm, Dialog, DocLink, ErrorNote, IconButton, Switch, download, fmtDay, useAction, useApp, useReady } from "./parts";
import type { Cards, Platform } from "./platform";

type Ask = { kind: "remove"; pk: PasskeyInfo } | { kind: "recovery" } | { kind: "delete" } | { kind: "backup"; file: BackupFile };

export function Settings({ vault, plan, keys, onUpgrade, onGone, onEnv }: { vault: Vault; plan: Plan | null; keys: number; onUpgrade: () => void; onGone: () => void; onEnv: (lines: Line[]) => void }) {
  const { t, lang, setLang, platform, account, toast } = useApp();
  const [passkeys, setPasskeys] = useState<PasskeyInfo[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const add = useAction();
  const act = useAction();
  const file = useRef<HTMLInputElement>(null);
  const settings = vault.settings;

  useEffect(() => {
    account.passkeys().then(setPasskeys, () => setOffline(true));
  }, [account]);

  /** Everything here that changes access starts with a fresh touch. */
  const withKey = async (fn: (rawKey: Uint8Array<ArrayBuffer>) => Promise<void>) => {
    const rawKey = await account.confirm(vault);
    try {
      await platform.session?.save(rawKey, platform.api.token, settings.autoLockMinutes);
      await fn(rawKey);
    } finally {
      wipe(rawKey);
    }
  };
  const close = () => {
    setAsk(null);
    setTyped("");
    act.setError("");
  };

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    try {
      const data = JSON.parse(text) as BackupFile;
      if (data.format === "keysquirrel-backup" && data.version === 1 && Array.isArray(data.records)) return setAsk({ kind: "backup", file: data });
    } catch {
      const r = readPaste(text);
      if (r && "env" in r) return onEnv(r.env);
    }
    toast(t.import_bad);
  };

  const name = (pk: PasskeyInfo) => pk.provider || "Passkey";
  const manage = platform.openFull;
  useReady(manage ? null : "confirm");

  return (
    <div className="page-in">
      <header className="page-head"><h1>{t.settings}</h1></header>

      <section className="group">
        <h2>{t.ways_in}</h2>
        <div className="card set">
          <div className="set-row">
            <div><b>{t.passkeys}</b><p>{offline ? t.need_network : t.passkeys_b}</p></div>
            {manage ? (
              <Button className="small" onClick={manage}>{t.full_page}</Button>
            ) : (
              <Button
                className="small"
                busy={add.busy}
                disabled={!passkeys}
                onClick={() =>
                  void add.run(() =>
                    withKey(async (rawKey) => {
                      setPasskeys(await account.addPasskey(vault.accountId, rawKey));
                      toast(t.pk_added_ok);
                    }),
                  )
                }
              >
                <Icon.Plus />{add.busy ? t.waiting : t.pk_add}
              </Button>
            )}
          </div>
          <ErrorNote>{add.error}</ErrorNote>
          {passkeys?.map((pk) => (
            <div className="set-row sub" key={pk.id}>
              <span className="pk"><Icon.Passkey /></span>
              <div><b>{name(pk)}</b><p>{pk.synced ? t.pk_synced : t.pk_local} · {t.pk_used(fmtDay(pk.lastUsedAt, lang, t))}</p></div>
              {!manage && passkeys.length > 1 && <Button className="small ghost" onClick={() => setAsk({ kind: "remove", pk })}>{t.pk_remove}</Button>}
            </div>
          ))}
          {!manage && (
            <div className="set-row">
              <div><b>{t.recovery}</b><p>{t.recovery_b}</p></div>
              <Button className="small" disabled={!passkeys} onClick={() => setAsk({ kind: "recovery" })}>{t.recovery_new}</Button>
            </div>
          )}
        </div>
      </section>

      {plan && (plan.plan === "lifetime" || plan.limit != null) && (
        <section className="group">
          <h2>{t.up_t}</h2>
          <div className="card set">
            <div className="set-row">
              <div><b>{plan.limit == null ? t.up_have : t.up_used(keys, plan.limit)}</b>{plan.limit != null && <p>{t.up_what}</p>}</div>
              {plan.limit != null && <Button className="small" onClick={onUpgrade}>{t.up_see}</Button>}
            </div>
          </div>
        </section>
      )}

      {platform.cards && <OnPages cards={platform.cards} />}

      <Agents vault={vault} />

      <section className="group">
        <h2>{t.protect}</h2>
        <div className="card set">
          <label className="set-row">
            <b>{t.auto_lock}</b>
            <select value={settings.autoLockMinutes} onChange={(e) => void vault.saveSettings({ autoLockMinutes: Number(e.target.value) })}>
              {[1, 5, 10, 30, 60, 240].map((n) => <option key={n} value={n}>{t.minutes(n)}</option>)}
            </select>
          </label>
          {platform.clearsClipboard && (
            <label className="set-row">
              <b>{t.clipboard}</b>
              <select value={settings.clipboardSeconds} onChange={(e) => void vault.saveSettings({ clipboardSeconds: Number(e.target.value) })}>
                {[15, 30, 60, 120, 0].map((n) => <option key={n} value={n}>{t.seconds(n)}</option>)}
              </select>
            </label>
          )}
          <label className="set-row">
            <b>{t.language}</b>
            <select value={lang} onChange={(e) => setLang(e.target.value as "zh" | "en")}><option value="zh">中文</option><option value="en">English</option></select>
          </label>
        </div>
      </section>

      <section className="group">
        <h2>{t.data}</h2>
        <div className="card set">
          <div className="set-row">
            <div><b>{t.export}</b><p>{t.export_b}</p></div>
            <Button className="small" aria-label={t.export} onClick={async () => download(`keysquirrel-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await vault.backup()))}><Icon.Download /></Button>
          </div>
          <div className="set-row">
            <div><b>{t.import}</b><p>{t.import_b}</p></div>
            <Button className="small" aria-label={t.import} onClick={() => file.current?.click()}><Icon.Upload /></Button>
            <input ref={file} type="file" hidden onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          {!manage && (
            <div className="set-row">
              <div><b className="bad">{t.delete_all}</b><p>{t.delete_all_b}</p></div>
              <Button className="small ghost bad" disabled={!passkeys} onClick={() => setAsk({ kind: "delete" })}>{t.delete}</Button>
            </div>
          )}
        </div>
      </section>

      <p className="docs"><DocLink to="privacy" /><DocLink to="security" /><DocLink to="support" /></p>

      {ask?.kind === "remove" && (
        <Confirm title={t.pk_remove_t(name(ask.pk))} body={t.pk_remove_b} go={t.pk_remove} danger busy={act.busy} error={act.error} onClose={close}
          onGo={() => void act.run(() => withKey(async () => { setPasskeys(await account.removePasskey(ask.pk.id)); close(); }))} />
      )}
      {ask?.kind === "recovery" && (
        <Confirm title={t.recovery_new_t} body={t.recovery_new_b} go={t.recovery_new} busy={act.busy} error={act.error} onClose={close}
          onGo={() => void act.run(() => withKey(async (rawKey) => { setCode(await account.newRecoveryCode(vault.accountId, rawKey)); close(); }))} />
      )}
      {ask?.kind === "delete" && (
        <Confirm title={t.delete_all_t} body={t.delete_all_b} go={t.delete_all_go} danger busy={act.busy} error={act.error} disabled={typed.trim().toLowerCase() !== t.delete_word} onClose={close}
          onGo={() => void act.run(() => withKey(async () => { await account.deleteEverything(); onGone(); }))}>
          <label className="f"><span>{t.delete_all_type}</span><input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></label>
        </Confirm>
      )}
      {ask?.kind === "backup" && (
        <Dialog title={t.import} onClose={close} narrow>
          <form onSubmit={(e) => {
            e.preventDefault();
            void act.run(async () => {
              const other = await openBackup(ask.file, typed);
              const r = await vault.importFrom(other);
              other.lock();
              close();
              toast(t.import_done(r.added, r.updated));
            });
          }}>
            <label className="f"><span>{t.import_code}</span><input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" spellCheck={false} /></label>
            <ErrorNote>{act.error}</ErrorNote>
            <footer><Button onClick={close}>{t.cancel}</Button><Button type="submit" className="primary" busy={act.busy} disabled={!typed}>{t.import}</Button></footer>
          </form>
        </Dialog>
      )}
      {code && <RecoveryCodeDialog code={code} onDone={() => setCode(null)} />}
    </div>
  );
}

const siteOf = (pattern: string) => pattern.replace(/^\w+:\/\//, "").replace(/\/\*$/, "");

/** Where the extension's cards appear. */
function OnPages({ cards }: { cards: NonNullable<Platform["cards"]> }) {
  const { t } = useApp();
  const [now, setNow] = useState<Cards | null>(null);
  const reload = () => void cards.load().then(setNow);
  useEffect(reload, [cards]);
  if (!now) return null;
  return (
    <section className="group">
      <h2>{t.on_pages}</h2>
      <div className="card set">
        <div className="set-row">
          <div><b>{t.cards_on}</b><p>{t.cards_on_b}</p></div>
          <Switch on={now.on} label={t.cards_on} onChange={(on) => void cards.setOn(on).then(reload)} />
        </div>
        {now.on && now.missing > 0 && (
          <div className="set-row">
            <div><b>{t.cards_missing(now.missing)}</b><p>{t.cards_missing_b}</p></div>
            <Button className="small" onClick={() => void cards.setOn(true).then(reload)}>{t.turn_on}</Button>
          </div>
        )}
        {now.on && (
          <div className="set-row">
            <div><b>{t.cards_all}</b><p>{t.cards_all_b}</p></div>
            <Switch on={now.everywhere} label={t.cards_all} onChange={(on) => void cards.setEverywhere(on).then(reload)} />
          </div>
        )}
        {now.on && !now.everywhere && now.added.map((site) => (
          <div className="set-row sub" key={site}>
            <b>{siteOf(site)}</b>
            <IconButton label={t.pk_remove} onClick={() => void cards.remove(site).then(reload)}><Icon.Close /></IconButton>
          </div>
        ))}
      </div>
    </section>
  );
}
