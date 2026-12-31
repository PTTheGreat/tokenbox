import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { wipe } from "../core/encoding";
import { Account, type Opened } from "../core/session";
import { Syncer } from "../core/sync";
import type { Vault } from "../core/vault";
import { AddHere, Recover, RecoveryCode, Unlock, Welcome } from "./Gate";
import { dict, initialLang, rememberLang, type Lang } from "./i18n";
import { Landing } from "./Landing";
import { AppCtx } from "./parts";
import type { Platform } from "./platform";
import { Shell } from "./Shell";

type Stage =
  | { at: "loading" | "welcome" | "locked" | "recover" }
  | { at: "code"; opened: Opened; code: string }
  | { at: "add-here"; opened: Opened; why: "scanned" | "recovered" }
  | { at: "open"; vault: Vault; syncer: Syncer };

type TabMessage = { type: "wrote"; ids: string[] } | { type: "locked" } | { type: "gone" };

const SKIP_ADD = "tb:skip-add";

export function App({ platform }: { platform: Platform }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [stage, setStage] = useState<Stage>({ at: "loading" });
  const [toastMsg, setToast] = useState<{ text: string; n: number } | null>(null);
  const [, redraw] = useState(0);
  const account = useMemo(() => new Account(platform.api, platform.cache), [platform]);
  const tabs = useMemo(() => new BroadcastChannel("tokenbox"), []);
  const t = dict[lang];

  const open = stage.at === "open" ? stage : null;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  const toast = useCallback((text: string) => setToast((p) => ({ text, n: (p?.n ?? 0) + 1 })), []);
  useEffect(() => {
    if (!toastMsg) return;
    const id = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(id);
  }, [toastMsg]);

  /** The raw key is wiped here: from now on only a non-extractable copy exists. */
  const enter = useCallback(
    async ({ vault, rawKey }: Opened) => {
      await platform.session?.save(rawKey, platform.api.token, vault.settings.autoLockMinutes);
      wipe(rawKey);
      if (platform.onOpened) return platform.onOpened();
      vault.onWrite = (ids) => tabs.postMessage({ type: "wrote", ids } satisfies TabMessage);
      const syncer = new Syncer(platform.api, platform.cache, vault, () => redraw((n) => n + 1));
      setStage({ at: "open", vault, syncer });
      void syncer.run();
    },
    [platform, tabs],
  );

  const close = useCallback(
    async (next: "locked" | "welcome", tell: boolean) => {
      const cur = openRef.current;
      if (cur) {
        cur.syncer.stop();
        cur.vault.lock();
      }
      setStage({ at: next });
      if (tell) tabs.postMessage({ type: next === "locked" ? "locked" : "gone" } satisfies TabMessage);
      await platform.session?.clear();
      await account.signOut();
    },
    [account, platform, tabs],
  );
  const lock = useCallback(() => void close("locked", true), [close]);

  // First load: straight in if the extension still has the vault open.
  useEffect(() => {
    void (async () => {
      const meta = await platform.cache.readMeta();
      if (platform.intent === "recover") return setStage({ at: "recover" });
      const kept = platform.intent ? null : await platform.session?.load();
      if (meta && kept) return enter(await account.resume(kept.rawKey, kept.token));
      setStage({ at: meta ? "locked" : "welcome" });
    })();
  }, [account, enter, platform]);

  // Other tabs share the same local copy.
  useEffect(() => {
    tabs.onmessage = (e: MessageEvent<TabMessage>) => {
      const cur = openRef.current;
      if (e.data.type === "wrote") void cur?.vault.refresh(e.data.ids);
      else if (cur) void close(e.data.type === "locked" ? "locked" : "welcome", false);
      else if (e.data.type === "gone") setStage({ at: "welcome" });
    };
  }, [tabs, close]);

  // Auto-lock. Checked against the clock, so a laptop that slept through it locks on waking.
  const vault = open?.vault;
  useEffect(() => {
    if (!vault) return;
    let last = Date.now();
    const seen = () => (last = Date.now());
    const check = () => {
      if (!vault.locked && Date.now() - last > vault.settings.autoLockMinutes * 60_000) lock();
    };
    const timer = setInterval(check, 5_000);
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, seen, { passive: true });
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, seen);
      document.removeEventListener("visibilitychange", check);
    };
  }, [vault, lock]);

  const ctx = useMemo(
    () => ({
      t,
      lang,
      setLang: (l: Lang) => {
        rememberLang(l);
        setLangState(l);
      },
      platform,
      account,
      toast,
      copy: (text: string) => {
        const seconds = platform.clearsClipboard ? (openRef.current?.vault.settings.clipboardSeconds ?? 30) : 0;
        platform.copy(text, seconds).then(
          () => toast(seconds ? t.copied_clear(seconds) : t.copied),
          () => toast(t.copy_failed),
        );
      },
    }),
    [t, lang, platform, account, toast],
  );

  const create = async () => {
    const { recoveryCode, ...opened } = await account.create();
    setStage({ at: "code", opened, code: recoveryCode });
  };
  const signIn = async () => {
    const opened = await account.signIn();
    if (opened.elsewhere && !localStorage.getItem(SKIP_ADD)) setStage({ at: "add-here", opened, why: "scanned" });
    else await enter(opened);
  };
  const toRecover = () => setStage({ at: "recover" });

  let view: React.ReactNode = null;
  switch (stage.at) {
    case "welcome":
      view = platform.kind === "web" ? <Landing onCreate={create} onOpen={signIn} onRecover={toRecover} /> : <Welcome onCreate={create} onOpen={signIn} onRecover={toRecover} />;
      break;
    case "locked":
      view = (
        <Unlock
          onOpen={signIn}
          onRecover={toRecover}
          onForget={async () => {
            await platform.cache.clear();
            await close("welcome", true);
          }}
        />
      );
      break;
    case "recover":
      view = (
        <Recover
          onBack={async () => setStage({ at: (await platform.cache.readMeta()) ? "locked" : "welcome" })}
          onCode={async (code) => setStage({ at: "add-here", opened: await account.recover(code), why: "recovered" })}
        />
      );
      break;
    case "code":
      view = <RecoveryCode code={stage.code} onDone={() => void enter(stage.opened)} />;
      break;
    case "add-here":
      view = (
        <AddHere
          why={stage.why}
          onAdd={async () => {
            await account.addPasskey(stage.opened.vault.accountId, stage.opened.rawKey);
            toast(t.pk_added_ok);
            await enter(stage.opened);
          }}
          onSkip={() => {
            if (stage.why === "scanned") localStorage.setItem(SKIP_ADD, "1");
            void enter(stage.opened);
          }}
        />
      );
      break;
    case "open":
      view = <Shell vault={stage.vault} syncer={stage.syncer} onLock={lock} onGone={() => void close("welcome", true)} />;
  }

  return (
    <AppCtx.Provider value={ctx}>
      <div className={platform.compact ? "app compact" : "app"}>{view}</div>
      <div className="toast-wrap" role="status">{toastMsg && <div className="toast" key={toastMsg.n}>{toastMsg.text}</div>}</div>
    </AppCtx.Provider>
  );
}
