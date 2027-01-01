import { useCallback, useEffect, useRef, useState } from "react";
import { wipe } from "../core/encoding";
import type { Opened } from "../core/session";
import type { Vault } from "../core/vault";
import { useApp, useReady } from "../ui/parts";

/** The vault as a card finds it: not made yet, locked, or open. */
export type Door = { at: "loading" | "none" | "locked" } | { at: "open"; vault: Vault };

/** Follows what happens in the extension's other windows, and opens the vault here when asked. */
export function useDoor(): { door: Door; open: () => Promise<Vault> } {
  const { platform, account, vault: current } = useApp();
  const [door, setDoor] = useState<Door>({ at: "loading" });
  const now = useRef<Vault | null>(null);

  const enter = useCallback(
    async ({ vault, rawKey, proof }: Opened) => {
      now.current = current.current = vault;
      await platform.session!.save(rawKey, platform.api.token, vault.settings.autoLockMinutes);
      wipe(rawKey);
      setDoor({ at: "open", vault });
      void Promise.resolve(proof ?? platform.relay!.take("proof")).then((touch) => touch && account.prove(vault, touch));
      return vault;
    },
    [platform, account, current],
  );
  useEffect(() => {
    const out = () => void platform.session!.clear();
    account.removed.add(out);
    return () => void account.removed.delete(out);
  }, [platform, account]);
  useReady(door.at === "locked" ? "open" : null);
  const look = useCallback(async () => {
    const meta = await platform.cache.readMeta();
    const kept = meta && (await platform.session!.load());
    if (kept) await enter(await account.resume(kept.rawKey, kept.token));
    else setDoor({ at: meta ? "locked" : "none" });
  }, [platform, account, enter]);

  useEffect(() => void look(), [look]);
  useEffect(
    () =>
      platform.listen((n) => {
        if (n.type === "wrote") return void now.current?.refresh(n.ids);
        if (n.type === "opened") return void (now.current ?? look());
        now.current?.lock();
        now.current = current.current = null;
        setDoor({ at: n.type === "locked" ? "locked" : "none" });
      }),
    [platform, current, look],
  );

  return { door, open: async () => enter(await account.signIn()) };
}
