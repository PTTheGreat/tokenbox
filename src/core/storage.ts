/**
 * Storage only ever sees ciphertext. Two adapters ship today:
 * IndexedDB for the web app and chrome.storage.local for the extension.
 */
import type { KdfParams, Sealed } from "./crypto";

export interface VaultHeader {
  format: "tokenbox-vault";
  version: 1;
  createdAt: string;
  kdf: KdfParams;
  /** Vault Key wrapped by the master-password key. AAD: "tokenbox/vault-key/password" */
  wrappedByPassword: Sealed;
  /** Vault Key wrapped by the recovery key. AAD: "tokenbox/vault-key/recovery" */
  wrappedByRecovery: Sealed;
  recoverySalt: string;
  /** Encrypted vault settings blob. AAD: "tokenbox/settings" */
  settings?: Sealed;
}

export interface EncryptedRecord extends Sealed {
  id: string;
  /** Monotonic revision for conflict-free merges of backups. Not secret. */
  rev: number;
}

export interface VaultStorage {
  readHeader(): Promise<VaultHeader | null>;
  writeHeader(h: VaultHeader): Promise<void>;
  listRecords(): Promise<EncryptedRecord[]>;
  putRecord(r: EncryptedRecord): Promise<void>;
  deleteRecord(id: string): Promise<void>;
  /** Atomically replace everything (used by restore & password change). */
  replaceAll(h: VaultHeader, records: EncryptedRecord[]): Promise<void>;
  destroy(): Promise<void>;
}

// ---------- In-memory (tests) ----------

export class MemoryStorage implements VaultStorage {
  header: VaultHeader | null = null;
  records = new Map<string, EncryptedRecord>();
  async readHeader() {
    return this.header ? structuredClone(this.header) : null;
  }
  async writeHeader(h: VaultHeader) {
    this.header = structuredClone(h);
  }
  async listRecords() {
    return [...this.records.values()].map((r) => ({ ...r }));
  }
  async putRecord(r: EncryptedRecord) {
    this.records.set(r.id, { ...r });
  }
  async deleteRecord(id: string) {
    this.records.delete(id);
  }
  async replaceAll(h: VaultHeader, records: EncryptedRecord[]) {
    this.header = structuredClone(h);
    this.records = new Map(records.map((r) => [r.id, { ...r }]));
  }
  async destroy() {
    this.header = null;
    this.records.clear();
  }
}

// ---------- IndexedDB (web / PWA) ----------

const DB_NAME = "tokenbox";
const META = "meta";
const RECORDS = "records";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class IndexedDbStorage implements VaultStorage {
  private dbp: Promise<IDBDatabase> | null = null;
  constructor(private name = DB_NAME) {}

  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        const open = indexedDB.open(this.name, 1);
        open.onupgradeneeded = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
          if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS, { keyPath: "id" });
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
    }
    return this.dbp;
  }

  async readHeader() {
    const db = await this.db();
    return ((await req(db.transaction(META).objectStore(META).get("header"))) as VaultHeader) ?? null;
  }
  async writeHeader(h: VaultHeader) {
    const db = await this.db();
    const tx = db.transaction(META, "readwrite");
    tx.objectStore(META).put(h, "header");
    await txDone(tx);
  }
  async listRecords() {
    const db = await this.db();
    return (await req(db.transaction(RECORDS).objectStore(RECORDS).getAll())) as EncryptedRecord[];
  }
  async putRecord(r: EncryptedRecord) {
    const db = await this.db();
    const tx = db.transaction(RECORDS, "readwrite");
    tx.objectStore(RECORDS).put(r);
    await txDone(tx);
  }
  async deleteRecord(id: string) {
    const db = await this.db();
    const tx = db.transaction(RECORDS, "readwrite");
    tx.objectStore(RECORDS).delete(id);
    await txDone(tx);
  }
  async replaceAll(h: VaultHeader, records: EncryptedRecord[]) {
    const db = await this.db();
    const tx = db.transaction([META, RECORDS], "readwrite");
    tx.objectStore(META).put(h, "header");
    const rs = tx.objectStore(RECORDS);
    rs.clear();
    for (const r of records) rs.put(r);
    await txDone(tx);
  }
  async destroy() {
    const db = await this.db();
    const tx = db.transaction([META, RECORDS], "readwrite");
    tx.objectStore(META).clear();
    tx.objectStore(RECORDS).clear();
    await txDone(tx);
  }
}

// ---------- chrome.storage.local (extension) ----------

const H_KEY = "tb:header";
const R_PREFIX = "tb:r:";

export class ChromeStorage implements VaultStorage {
  private get area() {
    return chrome.storage.local;
  }
  async readHeader() {
    const v = await this.area.get(H_KEY);
    return (v[H_KEY] as VaultHeader) ?? null;
  }
  async writeHeader(h: VaultHeader) {
    await this.area.set({ [H_KEY]: h });
  }
  async listRecords() {
    const all = await this.area.get(null);
    return Object.entries(all)
      .filter(([k]) => k.startsWith(R_PREFIX))
      .map(([, v]) => v as EncryptedRecord);
  }
  async putRecord(r: EncryptedRecord) {
    await this.area.set({ [R_PREFIX + r.id]: r });
  }
  async deleteRecord(id: string) {
    await this.area.remove(R_PREFIX + id);
  }
  async replaceAll(h: VaultHeader, records: EncryptedRecord[]) {
    const all = await this.area.get(null);
    const stale = Object.keys(all).filter((k) => k.startsWith(R_PREFIX));
    const next: Record<string, unknown> = { [H_KEY]: h };
    for (const r of records) next[R_PREFIX + r.id] = r;
    await this.area.set(next);
    const keep = new Set(Object.keys(next));
    const remove = stale.filter((k) => !keep.has(k));
    if (remove.length) await this.area.remove(remove);
  }
  async destroy() {
    const all = await this.area.get(null);
    await this.area.remove(Object.keys(all).filter((k) => k === H_KEY || k.startsWith(R_PREFIX)));
  }
}
