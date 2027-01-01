import { SESSION_LIFE, type Sealed, type VaultInfo, type WireRecord } from "../shared/protocol";
import type { Cache, CachedRecord, CacheMeta, OtherMeta } from "./cache";
import { importKey, openJson, sealJson, unwrapOtherKey, wrapOtherKey } from "./crypto";
import { complete, DEFAULT_SETTINGS, merge, withHistory, type Computer, type Doc, type Item, type Settings } from "./items";

export interface BackupFile {
  format: "keysquirrel-backup";
  version: 1;
  exportedAt: string;
  accountId: string;
  recoveryWrap: Sealed;
  records: WireRecord[];
}

const aad = (accountId: string, id: string, rev: number) => `keysquirrel/v1/record/${accountId}/${id}/${rev}`;
const sessionAad = (accountId: string) => `keysquirrel/v1/session/${accountId}`;

/** Whether this device is still signed in, as far as it knows. Reading the sign-in itself takes the vault key. */
export const signedIn = (meta: CacheMeta | null): meta is CacheMeta & { session: object } => !!meta?.session && Date.now() < meta.session.since + SESSION_LIFE;

/**
 * An open vault: the vault key as a non-extractable CryptoKey, and the decrypted records.
 * Every write is encrypted, saved on the device and marked for sync before it returns.
 */
export class Vault<M extends OtherMeta = CacheMeta> {
  private docs = new Map<string, Doc>();
  /** id → the revision we hold, whether the server has it yet, and its nonce, which no two encryptions share. */
  private revs = new Map<string, { rev: number; dirty: boolean; iv: string }>();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  /** Bumped on every change, for React. */
  version = 0;
  /** Told which records were written, so other open tabs can re-read them. */
  onWrite?: (ids: string[]) => void;

  private constructor(
    private cache: Cache<M>,
    /** The vault's id, which for the first vault is the account's. */
    readonly accountId: string,
    private key: CryptoKey | null,
  ) {}

  static async open<M extends OtherMeta>(cache: Cache<M>, accountId: string, rawKey: Uint8Array<ArrayBuffer>): Promise<Vault<M>> {
    const v = new Vault<M>(cache, accountId, await importKey(rawKey));
    for (const r of await cache.records()) {
      const doc = await v.decrypt(r);
      if (!doc) continue;
      v.docs.set(r.id, doc);
      v.revs.set(r.id, { rev: r.rev, dirty: r.dirty === 1, iv: r.iv });
    }
    return v;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  private changed() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  lock() {
    this.key = null;
    this.docs.clear();
    this.revs.clear();
    this.listeners.clear();
  }

  get locked() {
    return this.key === null;
  }

  private requireKey(): CryptoKey {
    if (!this.key) throw new Error("locked");
    return this.key;
  }

  /** null when a record fails authentication: it was tampered with or damaged, so it is never shown. */
  private async decrypt(r: WireRecord): Promise<Doc | null> {
    try {
      return complete(await openJson<Doc>(this.requireKey(), r, aad(this.accountId, r.id, r.rev)));
    } catch (e) {
      if (!this.key) throw e;
      console.warn("KeySquirrel: ignored a record that failed authentication", r.id);
      return null;
    }
  }

  private async encrypt(doc: Doc, rev: number): Promise<CachedRecord> {
    return { id: doc.id, rev, dirty: 1, ...(await sealJson(this.requireKey(), doc, aad(this.accountId, doc.id, rev))) };
  }

  private async store(records: CachedRecord[], docs: Doc[]) {
    await this.cache.put(records);
    records.forEach((r, i) => {
      this.docs.set(r.id, docs[i]);
      this.revs.set(r.id, { rev: r.rev, dirty: r.dirty === 1, iv: r.iv });
    });
    this.changed();
    this.onWrite?.(records.map((r) => r.id));
  }

  /** Another tab wrote these: take its version from the shared cache. */
  refresh(ids: string[]) {
    return this.serial(async () => {
      let news = false;
      for (const r of await this.cache.records()) {
        const held = this.revs.get(r.id);
        if (!ids.includes(r.id) || (held?.iv === r.iv && held.dirty === (r.dirty === 1))) continue;
        const doc = await this.decrypt(r);
        if (!doc) continue;
        news = true;
        this.docs.set(r.id, doc);
        this.revs.set(r.id, { rev: r.rev, dirty: r.dirty === 1, iv: r.iv });
      }
      if (news) this.changed();
    });
  }

  /** Writes run one at a time so revisions can't interleave. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  private write(docs: Doc[]) {
    return this.serial(async () => {
      const records: CachedRecord[] = [];
      for (const doc of docs) {
        const held = this.revs.get(doc.id);
        // Several edits before a sync are still one step ahead of the server.
        const rev = held ? (held.dirty ? held.rev : held.rev + 1) : 1;
        records.push(await this.encrypt(doc, rev));
      }
      await this.store(records, docs);
    });
  }

  // ---------- items ----------

  items(): Item[] {
    this.requireKey();
    return [...this.docs.values()].filter((d) => d.type === "item").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  get(id: string): Item | undefined {
    const d = this.docs.get(id);
    return d?.type === "item" ? d : undefined;
  }

  async save(item: Item): Promise<Item> {
    const next = withHistory(this.get(item.id), { ...item, updatedAt: new Date().toISOString() });
    await this.write([next]);
    return next;
  }

  async saveMany(items: Item[]) {
    await this.write(items);
  }

  async remove(id: string) {
    await this.write([{ type: "deleted", id, updatedAt: new Date().toISOString() }]);
  }

  get settings(): Settings {
    const s = this.docs.get("settings");
    return s?.type === "settings" ? { ...DEFAULT_SETTINGS, ...s } : DEFAULT_SETTINGS;
  }

  async saveSettings(patch: Partial<Pick<Settings, "autoLockMinutes" | "clipboardSeconds">>) {
    await this.write([{ ...this.settings, ...patch, updatedAt: new Date().toISOString() }]);
  }

  /** Only vaults beyond the first have one. */
  get name(): string {
    const d = this.docs.get("vault");
    return d?.type === "vault" ? d.name : "";
  }

  async rename(name: string) {
    await this.write([{ type: "vault", id: "vault", updatedAt: new Date().toISOString(), name }]);
  }

  computers(): Computer[] {
    this.requireKey();
    return [...this.docs.values()].filter((d) => d.type === "computer").sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  async saveComputer(computer: Computer) {
    await this.write([{ ...computer, updatedAt: new Date().toISOString() }]);
  }

  // ---------- sync ----------

  get pending(): number {
    return [...this.revs.values()].filter((r) => r.dirty).length;
  }

  /** Records waiting to be sent. Another tab's unseen edits are left for that tab to send. */
  async outbox(): Promise<CachedRecord[]> {
    return (await this.cache.records()).filter((r) => r.dirty && this.revs.get(r.id)?.rev === r.rev);
  }

  /** The server took these. An edit made while the request was in flight stays queued, one step further on. */
  markSynced(sent: CachedRecord[]) {
    return this.serial(async () => {
      const now = new Map((await this.cache.records()).map((r) => [r.id, r]));
      const out: CachedRecord[] = [];
      const docs: Doc[] = [];
      for (const s of sent) {
        const cur = now.get(s.id);
        const doc = this.docs.get(s.id);
        if (!cur || !doc) continue;
        docs.push(doc);
        out.push(cur.ct === s.ct ? { ...cur, dirty: 0 } : await this.encrypt(doc, s.rev + 1));
      }
      await this.store(out, docs);
    });
  }

  /** Take in records from the server, merging any that were also edited here. */
  applyRemote(records: WireRecord[]) {
    return this.serial(async () => {
      const out: CachedRecord[] = [];
      const docs: Doc[] = [];
      for (const r of records) {
        const held = this.revs.get(r.id);
        // Never go backwards: an older revision than one we've seen is stale, or a replay.
        if (held && r.rev < (held.dirty ? held.rev : held.rev + 1)) continue;
        const theirs = await this.decrypt(r);
        if (!theirs) continue;
        const mine = this.docs.get(r.id);
        const merged = held?.dirty && mine ? merge(mine, theirs) : theirs;
        const same = JSON.stringify(merged) === JSON.stringify(theirs);
        docs.push(merged);
        out.push(same ? { ...r, dirty: 0 } : await this.encrypt(merged, r.rev + 1));
      }
      if (out.length) await this.store(out, docs);
    });
  }

  // ---------- staying signed in ----------

  /** This device's session with the server. It rests encrypted, so it's worth nothing while the vault is locked. */
  async session(this: Vault): Promise<string | null> {
    const meta = await this.cache.readMeta();
    if (!signedIn(meta) || !this.key) return null;
    return openJson<string>(this.key, meta.session, sessionAad(this.accountId)).catch(() => null);
  }

  /** Called right after a passkey or the recovery code was checked by the server, or with null once it says we're signed out. */
  async keepSession(this: Vault, token: string | null) {
    const session = token ? { ...(await sealJson(this.requireKey(), token, sessionAad(this.accountId))), since: Date.now() } : undefined;
    const meta = await this.cache.readMeta();
    if (meta) await this.cache.writeMeta({ ...meta, session });
  }

  // ---------- the account's other vaults ----------

  wrapKey(this: Vault, vaultId: string, epoch: number, rawKey: Uint8Array<ArrayBuffer>): Promise<Sealed> {
    return wrapOtherKey(this.requireKey(), rawKey, this.accountId, vaultId, epoch);
  }

  unwrapKey(this: Vault, { id, epoch, keyWrap }: VaultInfo): Promise<Uint8Array<ArrayBuffer>> {
    return unwrapOtherKey(this.requireKey(), keyWrap, this.accountId, id, epoch);
  }

  // ---------- backup ----------

  /** The vault as stored. Useless without the recovery code. */
  async backup(this: Vault): Promise<BackupFile> {
    const meta = await this.cache.readMeta();
    return {
      format: "keysquirrel-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      accountId: this.accountId,
      recoveryWrap: meta!.recoveryWrap,
      records: (await this.cache.records()).map(({ id, rev, iv, ct }) => ({ id, rev, iv, ct })),
    };
  }

  /** Add everything from another open vault that is missing or newer. */
  async importFrom(other: Vault): Promise<{ added: number; updated: number }> {
    let added = 0;
    let updated = 0;
    const write: Item[] = [];
    for (const it of other.items()) {
      const mine = this.docs.get(it.id);
      if (!mine) added++;
      else if (it.updatedAt > mine.updatedAt) updated++;
      else continue;
      write.push(mine ? (merge(it, mine) as Item) : it);
    }
    if (write.length) await this.write(write);
    return { added, updated };
  }
}
