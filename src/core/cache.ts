/**
 * The on-device copy of the vault, so it opens instantly and works offline.
 * It holds exactly what the server holds: ciphertext. Two adapters ship today,
 * IndexedDB for the web app and chrome.storage.local for the extension.
 */
import type { Sealed, WireRecord } from "../shared/protocol";

export interface CacheMeta {
  accountId: string;
  rpId: string;
  /** Vault key under each passkey used on this device, by credential id. */
  keyWraps: Record<string, Sealed>;
  recoveryWrap: Sealed;
  /** Server change counter up to which this copy is complete. */
  seq: number;
  /** This device's sign-in, encrypted under the vault key. `since` is when the server last checked a passkey, `used` when it last opened the vault. */
  session?: Sealed & { since: number; used: number };
}

export interface CachedRecord extends WireRecord {
  /** 1 while an edit made here hasn't reached the server yet. */
  dirty: 0 | 1;
}

export interface Cache {
  readMeta(): Promise<CacheMeta | null>;
  writeMeta(m: CacheMeta): Promise<void>;
  records(): Promise<CachedRecord[]>;
  put(records: CachedRecord[]): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryCache implements Cache {
  meta: CacheMeta | null = null;
  map = new Map<string, CachedRecord>();
  async readMeta() {
    return this.meta && structuredClone(this.meta);
  }
  async writeMeta(m: CacheMeta) {
    this.meta = structuredClone(m);
  }
  async records() {
    return [...this.map.values()].map((r) => ({ ...r }));
  }
  async put(records: CachedRecord[]) {
    for (const r of records) this.map.set(r.id, { ...r });
  }
  async clear() {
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

export class IndexedDbCache implements Cache {
  private opening: Promise<IDBDatabase> | null = null;

  private db() {
    return (this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("keysquirrel", 1);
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
    return ((await result(db.transaction("meta").objectStore("meta").get("vault"))) as CacheMeta | undefined) ?? null;
  }
  async writeMeta(m: CacheMeta) {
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
  async clear() {
    const tx = (await this.db()).transaction(["meta", "records"], "readwrite");
    tx.objectStore("meta").clear();
    tx.objectStore("records").clear();
    await done(tx);
  }
}

// ---------- chrome.storage.local (extension) ----------

const META_KEY = "ks:meta";
const RECORD_PREFIX = "ks:r:";

export class ChromeCache implements Cache {
  async readMeta() {
    return ((await chrome.storage.local.get(META_KEY))[META_KEY] as CacheMeta | undefined) ?? null;
  }
  async writeMeta(m: CacheMeta) {
    await chrome.storage.local.set({ [META_KEY]: m });
  }
  async records() {
    const all = await chrome.storage.local.get(null);
    return Object.entries(all).flatMap(([k, v]) => (k.startsWith(RECORD_PREFIX) ? [v as CachedRecord] : []));
  }
  async put(records: CachedRecord[]) {
    await chrome.storage.local.set(Object.fromEntries(records.map((r) => [RECORD_PREFIX + r.id, r])));
  }
  async clear() {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((k) => k === META_KEY || k.startsWith(RECORD_PREFIX)));
  }
}
