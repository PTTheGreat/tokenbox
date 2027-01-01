import { useCallback, useEffect, useRef, useState } from "react";
import { wipe } from "../core/encoding";
import type { Opened } from "../core/session";
import { Syncer } from "../core/sync";
import type { Vault } from "../core/vault";
import { AddHere, Recover, RecoveryCode, Unlock, Welcome } from "./Gate";
import { Landing } from "./Landing";
import { Provide, useApp } from "./parts";
import type { Platform } from "./platform";
import { Shell } from "./Shell";

type Stage =
  | { at: "loading" | "welcome" | "locked" | "recover" }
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
  const { t, platform, account, toast, vault: current } = useApp();
  const [stage, setStage] = useState<Stage>({ at: "loading" });
  const [, redraw] = useState(0);

  const open = stage.at === "open" ? stage : null;
  const openRef = useRef(open);
  openRef.current = open;
  current.current = open?.vault ?? null;
  const waiting = useRef(false);
  waiting.current = stage.at === "locked" || stage.at === "welcome";

  /** The raw key is wiped here: from now on only a non-extractable copy exists. */
  const enter = useCallback(
    async ({ vault, rawKey }: Opened) => {
      waiting.current = false;
      await platform.session?.save(rawKey, platform.api.token, vault.settings.autoLockMinutes);
      wipe(rawKey);
      if (platform.onOpened) return platform.onOpened();
      vault.onWrite = (ids) => platform.tell({ type: "wrote", ids });
      const syncer = new Syncer(platform.api, platform.cache, vault, () => redraw((n) => n + 1));
      setStage({ at: "open", vault, syncer });
      void syncer.run();
    },
    [platform],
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

  /** Straight in if the extension still has the vault open. */
  const look = useCallback(async () => {
    const meta = await platform.cache.readMeta();
    if (platform.intent === "recover") return setStage({ at: "recover" });
    const kept = platform.intent ? null : await platform.session?.load();
    if (meta && kept) return enter(await account.resume(kept.rawKey, kept.token));
    setStage({ at: meta ? "locked" : "welcome" });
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

  switch (stage.at) {
    case "loading":
      return null;
    case "welcome":
      return platform.kind === "web" ? <Landing onCreate={create} onOpen={signIn} onRecover={toRecover} /> : <Welcome onCreate={create} onOpen={signIn} onRecover={toRecover} />;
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
      return <Shell vault={stage.vault} syncer={stage.syncer} onLock={lock} onGone={() => void close("welcome", true)} />;
  }
}
