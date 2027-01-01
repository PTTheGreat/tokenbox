import { useEffect, useRef, useState } from "react";
import type { Need } from "../core/session";
import { Icon } from "./icons";
import { Button, Confirm, Dialog, DocLink, ErrorNote, download, fmtDate, useAction, useApp, useReady } from "./parts";
import type { Intent } from "./platform";
import { Squirrel } from "./Squirrel";

type Go = () => Promise<void>;

export function LangSwitch() {
  const { lang, setLang } = useApp();
  return (
    <button type="button" className="quiet" lang={lang === "zh" ? "en" : "zh-CN"} onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
      {lang === "zh" ? "English" : "中文"}
    </button>
  );
}

/** The one button that matters. In the extension's popup it opens a window for the passkey prompt. */
export function PasskeyButton({ label, onGo, intent, needs = intent === "recover" ? undefined : intent, className = "primary big", onError, icon = true }: { label: string; onGo: Go; intent?: Intent; needs?: Need; className?: string; onError?: (e: string) => void; icon?: boolean }) {
  const { t, platform, account } = useApp();
  const a = useAction();
  const ready = useReady(needs ?? null);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!a.busy) return;
    const done = () => setTouched(true);
    account.touched.add(done);
    return () => {
      account.touched.delete(done);
      setTouched(false);
    };
  }, [a.busy, account]);
  // The sign-in window was opened by pressing this very button in the popup, so carry straight on.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !intent || platform.intent !== intent) return;
    started.current = true;
    void a.run(onGo);
  });
  useEffect(() => onError?.(a.error), [a.error, onError]);
  return (
    <>
      <Button className={className} busy={a.busy} onClick={() => (intent && platform.authWindow ? platform.authWindow(intent) : void a.run(onGo))}>
        {icon && <Icon.Passkey width={20} height={20} />}
        {a.busy ? (touched ? t.opening : ready ? t.waiting : t.connecting) : label}
      </Button>
      {!onError && <ErrorNote>{a.error}</ErrorNote>}
    </>
  );
}

/** Locked: the squirrel is asleep on your keys. */
export function Unlock({ onOpen, onRecover, onForget }: { onOpen: Go; onRecover: () => void; onForget: Go }) {
  const { t, platform } = useApp();
  const [forget, setForget] = useState<number | null>(null);
  return (
    <main className="gate forest">
      <div className="gate-lang"><LangSwitch /></div>
      <div className="gate-card">
        <Squirrel pose="asleep" width={208} />
        <h1>KeySquirrel</h1>
        {!navigator.onLine && <p>{t.offline_ok}</p>}
        <PasskeyButton label={t.unlock} intent="open" onGo={onOpen} />
      </div>
      <div className="gate-links">
        <button type="button" className="quiet" onClick={() => (platform.authWindow ? platform.authWindow("recover") : onRecover())}>{t.use_code}</button>
        <button type="button" className="quiet" onClick={async () => setForget((await platform.cache.records()).filter((r) => r.dirty).length)}>{t.other_vault}</button>
        {platform.kind === "web" && <a className="quiet" href="/">{t.about}</a>}
      </div>
      {forget !== null && (
        <Confirm title={t.other_vault} body={forget ? t.other_vault_pending(forget) : t.other_vault_sure} go={t.remove_copy} danger={forget > 0} onGo={() => void onForget()} onClose={() => setForget(null)} />
      )}
    </main>
  );
}

/** First run in the extension. The website has a landing page instead. */
export function Welcome({ onCreate, onOpen, onRecover }: { onCreate: Go; onOpen: Go; onRecover: () => void }) {
  const { t, platform } = useApp();
  const [error, setError] = useState("");
  return (
    <main className="gate forest">
      <div className="gate-lang"><LangSwitch /></div>
      <div className="gate-card">
        <Squirrel width={150} />
        <h1>{t.hero_1}<br />{t.hero_2}</h1>
        <PasskeyButton label={t.create} intent="create" onGo={onCreate} onError={setError} />
        <PasskeyButton label={t.open_mine} intent="open" onGo={onOpen} className="big outline" onError={setError} icon={false} />
        <ErrorNote>{error}</ErrorNote>
        <p className="l-safe"><Icon.Lock width={17} height={17} /><span>{t.safe} <DocLink to="security">{t.safe_how}</DocLink></span></p>
      </div>
      <div className="gate-links">
        <button type="button" className="quiet" onClick={() => (platform.authWindow ? platform.authWindow("recover") : onRecover())}>{t.have_code}</button>
      </div>
    </main>
  );
}

function CodeCard({ code, onDone, done }: { code: string; onDone: () => void; done: string }) {
  const { t, lang, platform, copy } = useApp();
  const [ack, setAck] = useState(false);
  return (
    <>
      <div className="code-grid" data-testid="recovery-code" aria-label={code}>
        {code.split("-").map((g, i) => <span key={i} aria-hidden>{g}</span>)}
      </div>
      <div className="row">
        <Button onClick={() => void copy(code)}><Icon.Copy />{t.code_copy}</Button>
        <Button onClick={() => download(t.kit_name, t.kit(code, platform.site, fmtDate(Date.now(), lang)), "text/plain")}><Icon.Download />{t.code_save}</Button>
      </div>
      <label className="check">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>{t.code_ack}</span>
      </label>
      <Button className="primary big" disabled={!ack} onClick={onDone}>{done}</Button>
    </>
  );
}

export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const { t } = useApp();
  return (
    <main className="gate">
      <div className="gate-card wide">
        <h1>{t.code_title}</h1>
        <p className="muted">{t.code_body}</p>
        <CodeCard code={code} onDone={onDone} done={t.code_done} />
      </div>
    </main>
  );
}

export function RecoveryCodeDialog({ code, onDone }: { code: string; onDone: () => void }) {
  const { t } = useApp();
  return (
    <Dialog title={t.code_title} onClose={() => {}} narrow>
      <p className="muted">{t.code_body} {t.code_replaced}</p>
      <CodeCard code={code} onDone={onDone} done={t.close} />
    </Dialog>
  );
}

export function Recover({ onBack, onCode }: { onBack: () => void; onCode: (code: string) => Promise<void> }) {
  const { t } = useApp();
  const [code, setCode] = useState("");
  const a = useAction();
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
  return (
    <main className="gate">
      <form
        className="gate-card wide"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(() => onCode(clean));
        }}
      >
        <h1>{t.recover_title}</h1>
        <p className="muted">{t.recover_body}</p>
        <textarea
          className="code-input"
          rows={2}
          value={clean.replace(/(.{4})(?=.)/g, "$1 ")}
          onChange={(e) => {
            setCode(e.target.value);
            a.setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          aria-label={t.recovery}
          autoFocus
          spellCheck={false}
          autoCapitalize="characters"
          autoComplete="off"
          data-1p-ignore
        />
        <ErrorNote>{a.error}</ErrorNote>
        <Button type="submit" className="primary big" busy={a.busy} disabled={clean.length !== 32}>{a.busy ? t.opening : t.recover_go}</Button>
        <button type="button" className="quiet" onClick={onBack}>{t.back}</button>
      </form>
    </main>
  );
}

export function AddHere({ why, onAdd, onSkip }: { why: "scanned" | "recovered"; onAdd: Go; onSkip: () => void }) {
  const { t } = useApp();
  return (
    <main className="gate">
      <div className="gate-card">
        <span className="badge-ok"><Icon.Passkey width={28} height={28} /></span>
        <h1>{t.add_here_title}</h1>
        <p className="muted">{why === "scanned" ? t.add_here_scanned : t.add_here_recovered}</p>
        <PasskeyButton label={t.add_here_go} needs="add" onGo={onAdd} />
        <button type="button" className="quiet" onClick={onSkip}>{t.add_here_skip}</button>
      </div>
    </main>
  );
}
