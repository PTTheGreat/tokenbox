/**
 * The on-device copy of the vault, so it opens instantly and works offline.
 * It holds exactly what the server holds: ciphertext. Two adapters ship today,
 * IndexedDB for the web app and chrome.storage.local for the extension.
 */
import type { Plan, Sealed, VaultInfo, WireRecord } from "../shared/protocol";

export interface CacheMeta {
  accountId: string;
  rpId: string;
  /** Vault key under each passkey used on this device, by credential id. */
  keyWraps: Record<string, Sealed>;
  recoveryWrap: Sealed;
  /** Server change counter up to which this copy is complete. */
  seq: number;
  /** This device's sign-in, encrypted under the vault key. `since` is when the server last checked its passkey. */
  session?: Sealed & { since: number };
  /** The account's other vaults, as the server last listed them. */
  vaults?: VaultInfo[];
  /** What the account may hold, as the server last said. */
  plan?: Plan;
}

export interface CachedRecord extends WireRecord {
  /** 1 while an edit made here hasn't reached the server yet. */
  dirty: 0 | 1;
}

/** What goes with the copy of a vault beyond the first. Its key is in the first one's `vaults`. */
export interface OtherMeta {
  seq: number;
}

export interface Cache<M extends OtherMeta = CacheMeta> {
  readMeta(): Promise<M | null>;
  writeMeta(m: M): Promise<void>;
  records(): Promise<CachedRecord[]>;
  put(records: CachedRecord[]): Promise<void>;
  /** From the first vault's copy: the copy of another of the account's vaults. */
  other(vaultId: string): Cache<OtherMeta>;
  /** Clearing the first vault's copy clears the others too: without it nothing opens them. */
  clear(): Promise<void>;
}

export class MemoryCache<M extends OtherMeta = CacheMeta> implements Cache<M> {
  meta: M | null = null;
  map = new Map<string, CachedRecord>();
  others = new Map<string, MemoryCache<OtherMeta>>();
  async readMeta() {
    return this.meta && structuredClone(this.meta);
  }
  async writeMeta(m: M) {
    this.meta = structuredClone(m);
  }
  async records() {
    return [...this.map.values()].map((r) => ({ ...r }));
  }
  async put(records: CachedRecord[]) {
    for (const r of records) this.map.set(r.id, { ...r });
  }
  other(vaultId: string) {
    const held = this.others.get(vaultId) ?? new MemoryCache<OtherMeta>();
    this.others.set(vaultId, held);
    return held;
  }
  async clear() {
    for (const c of this.others.values()) await c.clear();
    this.meta = null;
    this.map.clear();
  }
}

// ---------- IndexedDB (web) ----------

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function result<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IndexedDbCache<M extends OtherMeta = CacheMeta> implements Cache<M> {
  private opening: Promise<IDBDatabase> | null = null;
  private others = new Map<string, IndexedDbCache<OtherMeta>>();

  /** Each vault has a database of its own. The first one's keeps the name it always had. */
  constructor(private vaultId?: string) {}

  private db() {
    return (this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(this.vaultId ? `keysquirrel:${this.vaultId}` : "keysquirrel", 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("meta");
        r.result.createObjectStore("records", { keyPath: "id" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  }
  async readMeta() {
    const db = await this.db();
    return ((await result(db.transaction("meta").objectStore("meta").get("vault"))) as M | undefined) ?? null;
  }
  async writeMeta(m: M) {
    const tx = (await this.db()).transaction("meta", "readwrite");
    tx.objectStore("meta").put(m, "vault");
    await done(tx);
  }
  async records() {
    const db = await this.db();
    return (await result(db.transaction("records").objectStore("records").getAll())) as CachedRecord[];
  }
  async put(records: CachedRecord[]) {
    if (!records.length) return;
    const tx = (await this.db()).transaction("records", "readwrite");
    for (const r of records) tx.objectStore("records").put(r);
    await done(tx);
  }
  other(vaultId: string) {
    const held = this.others.get(vaultId) ?? new IndexedDbCache<OtherMeta>(vaultId);
    this.others.set(vaultId, held);
    return held;
  }
  async clear() {
    const meta = (await this.readMeta()) as Partial<CacheMeta> | null;
    for (const v of meta?.vaults ?? []) await this.other(v.id).clear();
    const tx = (await this.db()).transaction(["meta", "records"], "readwrite");
    tx.objectStore("meta").clear();
    tx.objectStore("records").clear();
    await done(tx);
  }
}

// ---------- chrome.storage.local (extension) ----------

export class ChromeCache<M extends OtherMeta = CacheMeta> implements Cache<M> {
  private metaKey: string;
  private prefix: string;
  /** The names of everything that goes when this copy does. */
  private own: string[];

  /** The first vault keeps the names it always had. */
  constructor(vaultId?: string) {
    const at = vaultId ? `ks:v:${vaultId}:` : "ks:";
    this.metaKey = `${at}meta`;
    this.prefix = `${at}r:`;
    this.own = vaultId ? [at] : [this.metaKey, this.prefix, "ks:v:"];
  }
  async readMeta() {
    return ((await chrome.storage.local.get(this.metaKey))[this.metaKey] as M | undefined) ?? null;
  }
  async writeMeta(m: M) {
    await chrome.storage.local.set({ [this.metaKey]: m });
  }
  async records() {
    const all = await chrome.storage.local.get(null);
    return Object.entries(all).flatMap(([k, v]) => (k.startsWith(this.prefix) ? [v as CachedRecord] : []));
  }
  async put(records: CachedRecord[]) {
    await chrome.storage.local.set(Object.fromEntries(records.map((r) => [this.prefix + r.id, r])));
  }
  other(vaultId: string) {
    return new ChromeCache<OtherMeta>(vaultId);
  }
  async clear() {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((k) => this.own.some((o) => k.startsWith(o))));
  }
}
