import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { readRequest } from "../core/computers";
import { wipe } from "../core/encoding";
import type { Opened } from "../core/session";
import { Syncer } from "../core/sync";
import type { Vault } from "../core/vault";
import { AddHere, Recover, RecoveryCode, Unlock, Welcome } from "./Gate";
import { Landing } from "./Landing";
import { Icon } from "./icons";
import { IconButton, Provide, useApp } from "./parts";
import type { Platform } from "./platform";
import { Shell } from "./Shell";

type Stage =
  | { at: "loading" | "welcome" | "locked" | "recover" }
  /** The website's front page, on a device that has a vault. Without one it's "welcome". */
  | { at: "home" }
  | { at: "code"; opened: Opened; code: string }
  | { at: "add-here"; opened: Opened; why: "scanned" | "recovered" }
  | { at: "open"; vault: Vault; syncer: Syncer };

const SKIP_ADD = "ks:skip-add";

export function App({ platform }: { platform: Platform }) {
  return (
    <Provide platform={platform}>
      <div className={platform.compact ? "app compact" : "app"}><Main /></div>
    </Provide>
  );
}

function Main() {
  const { t, lang, platform, account, toast, vault: current } = useApp();
  const [stage, setStage] = useState<Stage>({ at: "loading" });
  const [, redraw] = useState(0);
  /** Set when the terminal tool opened this page. */
  const [request, setRequest] = useState(() => (platform.kind === "web" ? readRequest(location.hash) : null));
  useEffect(() => {
    if (readRequest(location.hash)) history.replaceState(null, "", location.pathname);
  }, []);

  const open = stage.at === "open" ? stage : null;
  const openRef = useRef(open);
  openRef.current = open;
  current.current = open?.vault ?? null;
  const waiting = useRef(false);
  waiting.current = stage.at === "locked" || stage.at === "welcome";

  // The website introduces itself at "/", or at "/zh" and "/en" in that language. The vault lives at "/app".
  useLayoutEffect(() => {
    if (platform.kind !== "web" || stage.at === "loading") return;
    document.getElementById("still")?.remove();
    const front = stage.at === "home" || stage.at === "welcome";
    const path = location.pathname;
    const right = !front ? "/app" : path === "/app" ? "/" : /^\/(zh|en)$/.test(path) ? `/${lang}` : path;
    if (right !== path) history.replaceState(null, "", right);
    document.title = front ? t.page_title : "KeySquirrel";
  }, [platform, stage.at, t, lang]);

  /** The raw key is wiped here: from now on only a non-extractable copy exists. */
  const enter = useCallback(
    async ({ vault, rawKey, proof }: Opened) => {
      waiting.current = false;
      await platform.session?.save(rawKey, platform.api.token, vault.settings.autoLockMinutes);
      wipe(rawKey);
      if (platform.onOpened) {
        if (proof) await platform.relay?.put("proof", proof);
        return platform.onOpened();
      }
      vault.onWrite = (ids) => platform.tell({ type: "wrote", ids });
      const syncer = new Syncer(platform.api, platform.cache, vault, () => redraw((n) => n + 1));
      setStage({ at: "open", vault, syncer });
      void syncer.run();
      const touch = proof ?? (await platform.relay?.take("proof"));
      if (touch) await account.prove(vault, touch);
    },
    [account, platform],
  );

  const close = useCallback(
    async (next: "locked" | "welcome", tell: boolean) => {
      const cur = openRef.current;
      if (cur) {
        cur.syncer.stop();
        cur.vault.lock();
      }
      setStage({ at: next });
      if (tell) {
        platform.tell({ type: next === "locked" ? "locked" : "gone" });
        await platform.session?.clear();
      }
      // A locked vault stays signed in: its session rests encrypted, and the next touch opens both.
      if (next === "locked") platform.api.token = null;
      else await account.signOut();
      if (cur) platform.onLocked?.();
    },
    [account, platform],
  );
  const lock = useCallback(() => void close("locked", true), [close]);

  // Someone removed this device's passkey, or deleted the vault, from another device.
  useEffect(() => {
    const out = () => {
      if (!openRef.current) return;
      toast(t.e_unknown_passkey);
      lock();
    };
    account.removed.add(out);
    return () => void account.removed.delete(out);
  }, [account, lock, toast, t]);

  /** Straight in if the extension still has the vault open. */
  const look = useCallback(async () => {
    const meta = await platform.cache.readMeta();
    if (platform.intent === "recover") return setStage({ at: "recover" });
    if (platform.intent === "open") account.prepared = (await platform.relay?.take("number")) ?? null;
    const kept = platform.intent ? null : await platform.session?.load();
    if (meta && kept) return enter(await account.resume(kept.rawKey, kept.token));
    setStage({ at: !meta ? "welcome" : platform.kind === "web" && location.pathname !== "/app" ? "home" : "locked" });
  }, [account, enter, platform]);
  useEffect(() => void look(), [look]);

  useEffect(
    () =>
      platform.listen((n) => {
        const cur = openRef.current;
        if (n.type === "opened") {
          if (waiting.current && !platform.intent) void look();
        } else if (n.type === "wrote") void cur?.vault.refresh(n.ids);
        else if (cur) void close(n.type === "locked" ? "locked" : "welcome", false);
        else if (n.type === "gone") setStage({ at: "welcome" });
      }),
    [platform, close, look],
  );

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

  const screen = () => {
    switch (stage.at) {
      case "loading":
        return null;
      case "home":
      case "welcome":
        return platform.kind === "web" ? <Landing has={stage.at === "home"} onCreate={create} onOpen={signIn} onRecover={toRecover} /> : <Welcome onCreate={create} onOpen={signIn} onRecover={toRecover} />;
      case "locked":
        return (
          <Unlock
            onOpen={signIn}
            onRecover={toRecover}
            onForget={async () => {
              await platform.cache.clear();
              await close("welcome", true);
            }}
          />
        );
      case "recover":
        return (
          <Recover
            onBack={async () => setStage({ at: (await platform.cache.readMeta()) ? "locked" : "welcome" })}
            onCode={async (code) => setStage({ at: "add-here", opened: await account.recover(code), why: "recovered" })}
          />
        );
      case "code":
        return <RecoveryCode code={stage.code} onDone={() => void enter(stage.opened)} />;
      case "add-here":
        return (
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
      case "open":
        return <Shell vault={stage.vault} syncer={stage.syncer} request={request} onRequestDone={() => setRequest(null)} onLock={lock} onGone={() => void close("welcome", true)} />;
    }
  };
  return (
    <>
      {screen()}
      {request && !open && stage.at !== "loading" && (
        <p className="asked" role="status"><Icon.Terminal /><span>{request.want ? t.ag_waiting_for(request.want.who || t.ag_agent, request.want.what) : t.ag_waiting}</span><IconButton label={t.cancel} onClick={() => setRequest(null)}><Icon.Close /></IconButton></p>
      )}
    </>
  );
}
