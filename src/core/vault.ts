import {
  deriveRecoveryKey,
  derivePasswordKey,
  generateRecoveryKey,
  importVaultKey,
  newKdfParams,
  newVaultKeyBytes,
  open,
  openJson,
  seal,
  sealJson,
  uuid,
  type KdfParams,
} from "./crypto";
import { randomBytes, toB64, wipe } from "./encoding";
import { MemoryStorage, type EncryptedRecord, type VaultHeader, type VaultStorage } from "./storage";

export type Environment = "" | "dev" | "staging" | "prod";

export interface ExtraField {
  id: string;
  label: string;
  value: string;
  secret: boolean;
}

export interface PastSecret {
  secret: string;
  replacedAt: string;
}

export interface Item {
  id: string;
  provider: string;
  title: string;
  secret: string;
  /** what it's for: the single most-forgotten fact about an API key */
  purpose: string;
  project: string;
  environment: Environment;
  account: string;
  baseUrl: string;
  tags: string[];
  notes: string;
  fields: ExtraField[];
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  /** when the key was issued by the provider (defaults to the day it was saved) */
  issuedAt?: string;
  expiresAt?: string;
  lastCopiedAt?: string;
  /** previous secrets, kept when a key is rotated */
  history: PastSecret[];
  archived?: boolean;
}

export interface Settings {
  autoLockMinutes: number;
  clipboardSeconds: number;
  lockWhenHidden: boolean;
  language: "zh" | "en";
}

export const DEFAULT_SETTINGS: Settings = {
  autoLockMinutes: 5,
  clipboardSeconds: 30,
  lockWhenHidden: false,
  language: "zh",
};

export interface BackupFile {
  format: "tokenbox-backup";
  version: 1;
  exportedAt: string;
  header: VaultHeader;
  records: EncryptedRecord[];
}

const AAD_PW = "tokenbox/vault-key/password";
const AAD_RECOVERY = "tokenbox/vault-key/recovery";
const AAD_SETTINGS = "tokenbox/settings";
const aadItem = (id: string) => `tokenbox/item/${id}`;

export class WrongPasswordError extends Error {
  constructor() {
    super("wrong-password");
  }
}

export function blankItem(partial: Partial<Item> = {}): Item {
  const now = new Date().toISOString();
  return {
    id: uuid(),
    provider: "custom",
    title: "",
    secret: "",
    purpose: "",
    project: "",
    environment: "",
    account: "",
    baseUrl: "",
    tags: [],
    notes: "",
    fields: [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    issuedAt: now.slice(0, 10),
    history: [],
    ...partial,
  };
}

export interface UnlockOptions {
  /** extension only: receive the raw vault key to cache in memory-only session storage */
  onRawKey?: (raw: Uint8Array) => void;
}

/**
 * An unlocked vault. Holds a non-extractable AES key and the decrypted items in memory.
 * Call lock() to drop both.
 */
export class Vault {
  private key: CryptoKey | null;
  private items = new Map<string, Item>();
  private revs = new Map<string, number>();
  settings: Settings = { ...DEFAULT_SETTINGS };

  private constructor(
    private storage: VaultStorage,
    private header: VaultHeader,
    key: CryptoKey,
  ) {
    this.key = key;
  }

  // ---------- lifecycle ----------

  static async exists(storage: VaultStorage): Promise<boolean> {
    return (await storage.readHeader()) !== null;
  }

  /** Create a new vault. Returns the vault and the one-time recovery key to show the user. */
  static async create(
    storage: VaultStorage,
    password: string,
    kdf: Partial<Omit<KdfParams, "alg" | "salt">> = {},
  ): Promise<{ vault: Vault; recoveryKey: string }> {
    const params = newKdfParams(kdf);
    const recoveryKey = generateRecoveryKey();
    const recoverySalt = toB64(randomBytes(16));
    const raw = newVaultKeyBytes();
    try {
      const pwKey = await derivePasswordKey(password, params);
      const rcKey = await deriveRecoveryKey(recoveryKey, recoverySalt);
      const header: VaultHeader = {
        format: "tokenbox-vault",
        version: 1,
        createdAt: new Date().toISOString(),
        kdf: params,
        wrappedByPassword: await seal(pwKey, raw, AAD_PW),
        wrappedByRecovery: await seal(rcKey, raw, AAD_RECOVERY),
        recoverySalt,
      };
      const vault = new Vault(storage, header, await importVaultKey(raw));
      header.settings = await sealJson(vault.key!, vault.settings, AAD_SETTINGS);
      await storage.replaceAll(header, []);
      return { vault, recoveryKey };
    } finally {
      wipe(raw);
    }
  }

  static async unlock(storage: VaultStorage, password: string, opts: UnlockOptions = {}): Promise<Vault> {
    const header = await storage.readHeader();
    if (!header) throw new Error("no-vault");
    const pwKey = await derivePasswordKey(password, header.kdf);
    let raw: Uint8Array<ArrayBuffer>;
    try {
      raw = await open(pwKey, header.wrappedByPassword, AAD_PW);
    } catch {
      throw new WrongPasswordError();
    }
    return Vault.fromRaw(storage, header, raw, opts);
  }

  /** Unlock with the recovery key, then immediately set a new master password. */
  static async recover(storage: VaultStorage, recoveryKey: string, newPassword: string): Promise<Vault> {
    const header = await storage.readHeader();
    if (!header) throw new Error("no-vault");
    let raw: Uint8Array<ArrayBuffer>;
    try {
      const rcKey = await deriveRecoveryKey(recoveryKey, header.recoverySalt);
      raw = await open(rcKey, header.wrappedByRecovery, AAD_RECOVERY);
    } catch {
      throw new WrongPasswordError();
    }
    try {
      const params = newKdfParams({ m: header.kdf.m, t: header.kdf.t, p: header.kdf.p });
      const pwKey = await derivePasswordKey(newPassword, params);
      header.kdf = params;
      header.wrappedByPassword = await seal(pwKey, raw, AAD_PW);
      await storage.writeHeader(header);
      return await Vault.fromRaw(storage, header, raw.slice());
    } finally {
      wipe(raw);
    }
  }

  /** Re-open from a raw key held in memory-only session storage (extension). */
  static async resume(storage: VaultStorage, raw: Uint8Array<ArrayBuffer>): Promise<Vault> {
    const header = await storage.readHeader();
    if (!header) throw new Error("no-vault");
    return Vault.fromRaw(storage, header, raw);
  }

  private static async fromRaw(
    storage: VaultStorage,
    header: VaultHeader,
    raw: Uint8Array<ArrayBuffer>,
    opts: UnlockOptions = {},
  ): Promise<Vault> {
    try {
      // Verify the key against the authenticated settings blob before trusting it.
      const key = await importVaultKey(raw);
      const vault = new Vault(storage, header, key);
      if (header.settings) {
        try {
          vault.settings = { ...DEFAULT_SETTINGS, ...(await openJson<Settings>(key, header.settings, AAD_SETTINGS)) };
        } catch {
          throw new WrongPasswordError();
        }
      }
      opts.onRawKey?.(raw);
      await vault.reload();
      return vault;
    } finally {
      wipe(raw);
    }
  }

  async reload() {
    const key = this.requireKey();
    const records = await this.storage.listRecords();
    const items = new Map<string, Item>();
    const revs = new Map<string, number>();
    for (const r of records) {
      try {
        items.set(r.id, await openJson<Item>(key, r, aadItem(r.id)));
        revs.set(r.id, r.rev);
      } catch {
        // A record that fails authentication was tampered with or corrupted; skip it.
        console.warn("TokenBox: skipped unreadable record", r.id);
      }
    }
    this.items = items;
    this.revs = revs;
  }

  lock() {
    this.key = null;
    for (const it of this.items.values()) {
      it.secret = "";
      for (const f of it.fields) f.value = "";
      it.history = [];
    }
    this.items.clear();
  }

  get locked() {
    return this.key === null;
  }

  private requireKey(): CryptoKey {
    if (!this.key) throw new Error("locked");
    return this.key;
  }

  // ---------- items ----------

  list(): Item[] {
    this.requireKey();
    return [...this.items.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  get(id: string): Item | undefined {
    return this.items.get(id);
  }

  async save(item: Item): Promise<Item> {
    const key = this.requireKey();
    const prev = this.items.get(item.id);
    const next: Item = { ...item, updatedAt: new Date().toISOString() };
    if (prev && prev.secret && prev.secret !== next.secret) {
      next.history = [{ secret: prev.secret, replacedAt: next.updatedAt }, ...(prev.history ?? [])].slice(0, 10);
    }
    const rev = (this.revs.get(item.id) ?? 0) + 1;
    const sealed = await sealJson(key, next, aadItem(next.id));
    await this.storage.putRecord({ id: next.id, rev, ...sealed });
    this.items.set(next.id, next);
    this.revs.set(next.id, rev);
    return next;
  }

  /** Update bookkeeping fields without touching rotation history. */
  async touch(id: string, patch: Partial<Pick<Item, "lastCopiedAt" | "favorite" | "archived">>) {
    const it = this.items.get(id);
    if (!it) return;
    const key = this.requireKey();
    const next = { ...it, ...patch };
    const rev = (this.revs.get(id) ?? 0) + 1;
    await this.storage.putRecord({ id, rev, ...(await sealJson(key, next, aadItem(id))) });
    this.items.set(id, next);
    this.revs.set(id, rev);
  }

  async remove(id: string) {
    this.requireKey();
    await this.storage.deleteRecord(id);
    this.items.delete(id);
    this.revs.delete(id);
  }

  // ---------- settings & credentials ----------

  async saveSettings(s: Settings) {
    const key = this.requireKey();
    this.settings = { ...s };
    this.header.settings = await sealJson(key, this.settings, AAD_SETTINGS);
    await this.storage.writeHeader(this.header);
  }

  async verifyPassword(password: string): Promise<boolean> {
    try {
      const k = await derivePasswordKey(password, this.header.kdf);
      wipe(await open(k, this.header.wrappedByPassword, AAD_PW));
      return true;
    } catch {
      return false;
    }
  }

  async changePassword(current: string, next: string) {
    const pwKey = await derivePasswordKey(current, this.header.kdf);
    let raw: Uint8Array<ArrayBuffer>;
    try {
      raw = await open(pwKey, this.header.wrappedByPassword, AAD_PW);
    } catch {
      throw new WrongPasswordError();
    }
    try {
      const params = newKdfParams({ m: this.header.kdf.m, t: this.header.kdf.t, p: this.header.kdf.p });
      const nextKey = await derivePasswordKey(next, params);
      this.header.kdf = params;
      this.header.wrappedByPassword = await seal(nextKey, raw, AAD_PW);
      await this.storage.writeHeader(this.header);
    } finally {
      wipe(raw);
    }
  }

  /** Issue a new recovery key (the old one stops working). Requires the master password. */
  async rotateRecoveryKey(password: string): Promise<string> {
    const pwKey = await derivePasswordKey(password, this.header.kdf);
    let raw: Uint8Array<ArrayBuffer>;
    try {
      raw = await open(pwKey, this.header.wrappedByPassword, AAD_PW);
    } catch {
      throw new WrongPasswordError();
    }
    try {
      const recoveryKey = generateRecoveryKey();
      const recoverySalt = toB64(randomBytes(16));
      const rcKey = await deriveRecoveryKey(recoveryKey, recoverySalt);
      this.header.recoverySalt = recoverySalt;
      this.header.wrappedByRecovery = await seal(rcKey, raw, AAD_RECOVERY);
      await this.storage.writeHeader(this.header);
      return recoveryKey;
    } finally {
      wipe(raw);
    }
  }

  // ---------- backup ----------

  /** The encrypted backup is the vault exactly as stored: useless without the master password. */
  async exportBackup(): Promise<BackupFile> {
    this.requireKey();
    return {
      format: "tokenbox-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      header: structuredClone(this.header),
      records: await this.storage.listRecords(),
    };
  }

  /**
   * Merge a backup into this vault. The backup is decrypted with its own password
   * (it may come from another device), and each item is re-encrypted under this vault's key.
   * Newer `updatedAt` wins. Returns how many items were added or updated.
   */
  async importBackup(file: BackupFile, password: string): Promise<{ added: number; updated: number }> {
    if (file?.format !== "tokenbox-backup") throw new Error("bad-backup");
    const mem = new MemoryStorage();
    await mem.replaceAll(file.header, file.records);
    const other = await Vault.unlock(mem, password);
    let added = 0;
    let updated = 0;
    try {
      for (const it of other.list()) {
        const mine = this.items.get(it.id);
        if (!mine) {
          await this.saveRaw(it);
          added++;
        } else if (it.updatedAt > mine.updatedAt) {
          await this.saveRaw(it);
          updated++;
        }
      }
    } finally {
      other.lock();
    }
    return { added, updated };
  }

  private async saveRaw(item: Item) {
    const key = this.requireKey();
    const rev = (this.revs.get(item.id) ?? 0) + 1;
    await this.storage.putRecord({ id: item.id, rev, ...(await sealJson(key, item, aadItem(item.id))) });
    this.items.set(item.id, structuredClone(item));
    this.revs.set(item.id, rev);
  }

  /** Delete the vault and all its data from this device. */
  async destroy() {
    await this.storage.destroy();
    this.lock();
  }

  get kdf() {
    return this.header.kdf;
  }
  get createdAt() {
    return this.header.createdAt;
  }
}
