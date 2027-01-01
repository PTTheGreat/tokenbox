import { LIMITS, type PullResponse, type PushResponse } from "../shared/protocol";
import { ApiError, OfflineError, type Api } from "./api";
import type { Cache, OtherMeta } from "./cache";
import { updateComputers } from "./computers";
import type { Vault } from "./vault";

export type SyncState = "idle" | "syncing" | "synced" | "offline" | "signed-out" | "error";

/** `other` names a vault beyond the first. Send what changed here, fetch what changed elsewhere, merge, repeat until both sides agree. */
export async function syncOnce<M extends OtherMeta>(api: Api, cache: Cache<M>, vault: Vault<M>, other?: string): Promise<void> {
  for (let round = 0; round < 5; round++) {
    const outbox = await vault.outbox();
    for (let i = 0; i < outbox.length; i += LIMITS.pushBatch) {
      const batch = outbox.slice(i, i + LIMITS.pushBatch);
      const { accepted, conflicts } = await api.call<PushResponse>("POST", other ? `/sync?vault=${other}` : "/sync", { records: batch.map(({ id, rev, iv, ct }) => ({ id, rev, iv, ct })) });
      await vault.markSynced(batch.filter((r) => accepted.includes(r.id)));
      await vault.applyRemote(conflicts);
    }
    for (let more = true; more; ) {
      const meta = await cache.readMeta();
      if (!meta) return;
      const page = await api.call<PullResponse>("GET", `/sync?since=${meta.seq}${other ? `&vault=${other}` : ""}`);
      await vault.applyRemote(page.records);
      // Re-read: other code may have written meta while the request was out.
      const now = await cache.readMeta();
      if (!now || vault.locked) return;
      if (page.seq > now.seq) await cache.writeMeta({ ...now, seq: page.seq });
      more = page.more;
    }
    if (vault.pending === 0) return;
  }
}

/** The first vault, and with it the connected computers, which get what changed in their keys. */
export async function syncAll(api: Api, cache: Cache, vault: Vault): Promise<void> {
  await syncOnce(api, cache, vault);
  if (vault.locked) return;
  const told = await updateComputers(api, vault).catch((e) => {
    // The vault itself is in sync. What only concerns a computer waits for the next round.
    if (!(e instanceof ApiError) || e.status === 401) throw e;
    console.error(e);
    return false;
  });
  if (told && !vault.locked) await syncOnce(api, cache, vault);
}

/** Keeps a vault in sync while it's open. */
export class Syncer {
  state: SyncState = "idle";
  lastSynced: number | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  private timer: ReturnType<typeof setInterval>;
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private unsubscribe: () => void;

  constructor(
    private api: Api,
    private cache: Cache,
    private vault: Vault,
    private onChange: () => void,
  ) {
    this.unsubscribe = vault.subscribe(() => {
      if (vault.pending === 0) return;
      clearTimeout(this.debounce);
      this.debounce = setTimeout(() => void this.run(), 400);
    });
    this.timer = setInterval(() => document.visibilityState === "visible" && void this.run(), 10_000);
    window.addEventListener("online", this.run);
    document.addEventListener("visibilitychange", this.onVisible);
  }

  private onVisible = () => document.visibilityState === "visible" && void this.run();

  private set(state: SyncState) {
    if (this.stopped) return;
    this.state = state;
    this.onChange();
  }

  run = (): Promise<void> => {
    if (this.stopped) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.go().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.run();
      }
    });
    return this.running;
  };

  private async go() {
    const token = (this.api.token ??= await this.vault.session());
    if (!token) {
      // Unlocked without a network: once it's back, syncing needs one more touch.
      this.set(navigator.onLine ? "signed-out" : "offline");
      return;
    }
    if (this.state !== "synced") this.set("syncing");
    try {
      await syncAll(this.api, this.cache, this.vault);
      this.lastSynced = Date.now();
      this.set("synced");
    } catch (e) {
      if (this.vault.locked) return;
      if (e instanceof OfflineError) this.set("offline");
      else if (e instanceof ApiError && e.status === 401) {
        // Another window may have signed in again, which ends the session they shared.
        const kept = await this.vault.session();
        this.api.token = kept === token ? null : kept;
        if (this.api.token) return void (this.again = true);
        await this.vault.keepSession(null);
        this.set("signed-out");
      } else {
        console.error(e);
        this.set("error");
      }
    }
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.debounce);
    this.unsubscribe();
    window.removeEventListener("online", this.run);
    document.removeEventListener("visibilitychange", this.onVisible);
  }
}
