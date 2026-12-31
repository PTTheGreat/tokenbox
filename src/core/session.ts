/**
 * Everything between "I touched the sensor" and "here is my open vault":
 * creating, opening, recovering and changing how a vault can be opened.
 */
import type { PasskeyInfo, SessionResponse, SignupOptions } from "../shared/protocol";
import { Api, ApiError, OfflineError } from "./api";
import { MemoryCache, type Cache, type CacheMeta } from "./cache";
import { newRecoveryCode, passkeyWrappingKey, recoveryAuth, recoveryWrappingKey, unwrapVaultKey, wrapVaultKey } from "./crypto";
import { randomBytes, wipe } from "./encoding";
import { createPasskey, usePasskey } from "./passkey";
import { Vault, type BackupFile } from "./vault";

type Bytes = Uint8Array<ArrayBuffer>;

export class WrongVaultError extends Error {}
export class BadRecoveryCodeError extends Error {}
/** This device still holds edits to another vault that never reached the server. */
export class UnsyncedError extends Error {}

export interface Opened {
  vault: Vault;
  /** Needed to add a passkey, and for the extension's memory-only session. The caller wipes it. */
  rawKey: Bytes;
  /** Opened with a passkey that lives on another device, such as a phone that scanned a QR code. */
  elsewhere?: boolean;
}

const passkeyLabel = () => `KeySquirrel · ${new Date().toLocaleDateString()}`;

export class Account {
  constructor(
    private api: Api,
    private cache: Cache,
  ) {}

  /** Keep the local copy if it belongs to this account, otherwise start clean. */
  private async remember(s: SessionResponse, keyWraps: CacheMeta["keyWraps"]): Promise<void> {
    const old = await this.cache.readMeta();
    const same = old?.accountId === s.accountId;
    if (old && !same) {
      if ((await this.cache.records()).some((r) => r.dirty)) throw new UnsyncedError();
      await this.cache.clear();
    }
    await this.cache.writeMeta({
      accountId: s.accountId,
      rpId: s.rpId,
      recoveryWrap: s.recoveryWrap,
      keyWraps: { ...(same ? old.keyWraps : {}), ...keyWraps },
      seq: same ? old.seq : 0,
    });
  }

  private async open(accountId: string, rawKey: Bytes): Promise<Opened> {
    return { vault: await Vault.open(this.cache, accountId, rawKey), rawKey };
  }

  async create(): Promise<Opened & { recoveryCode: string }> {
    const { accountId, challenge, rpId } = await this.api.call<SignupOptions>("POST", "/signup/options");
    const pk = await createPasskey({ rpId, challenge, accountId, label: passkeyLabel() });
    const rawKey = randomBytes(32);
    const recoveryCode = newRecoveryCode();
    const s = await this.api.call<SessionResponse>("POST", "/signup", {
      accountId,
      response: pk.response,
      keyWrap: await wrapVaultKey(await passkeyWrappingKey(pk.prf, accountId), rawKey, accountId, "passkey"),
      recoveryAuth: await recoveryAuth(recoveryCode),
      recoveryWrap: await wrapVaultKey(await recoveryWrappingKey(recoveryCode, accountId), rawKey, accountId, "recovery"),
    });
    wipe(pk.prf);
    this.api.token = s.token;
    await this.remember(s, { [pk.response.id]: s.keyWrap! });
    return { ...(await this.open(accountId, rawKey)), recoveryCode };
  }

  /** Sign in and unlock with one touch. Falls back to the local copy when there's no network. */
  async signIn(): Promise<Opened> {
    let options: { challenge: string; rpId: string };
    try {
      options = await this.api.call("POST", "/login/options");
    } catch (e) {
      if (e instanceof OfflineError) return this.unlockOffline();
      throw e;
    }
    const pk = await usePasskey(options);
    try {
      const s = await this.api.call<SessionResponse>("POST", "/login", { response: pk.response });
      const rawKey = await unwrapVaultKey(await passkeyWrappingKey(pk.prf, s.accountId), s.keyWrap!, s.accountId, "passkey");
      this.api.token = s.token;
      await this.remember(s, { [pk.id]: s.keyWrap! });
      return { ...(await this.open(s.accountId, rawKey)), elsewhere: pk.elsewhere };
    } catch (e) {
      if (e instanceof OfflineError) return await this.unlockWith(pk.id, pk.prf);
      if (e instanceof ApiError && e.code === "unknown-passkey") {
        await PublicKeyCredential.signalUnknownCredential?.({ rpId: options.rpId, credentialId: pk.id }).catch(() => {});
      }
      throw e;
    } finally {
      wipe(pk.prf);
    }
  }

  private async unlockOffline(): Promise<Opened> {
    const meta = await this.cache.readMeta();
    if (!meta) throw new OfflineError("offline");
    const pk = await usePasskey({ rpId: meta.rpId, only: Object.keys(meta.keyWraps) });
    return this.unlockWith(pk.id, pk.prf);
  }

  private async unlockWith(credentialId: string, prf: Bytes): Promise<Opened> {
    const meta = await this.cache.readMeta();
    const wrap = meta?.keyWraps[credentialId];
    if (!meta || !wrap) throw new OfflineError("offline");
    return this.open(meta.accountId, await unwrapVaultKey(await passkeyWrappingKey(prf, meta.accountId), wrap, meta.accountId, "passkey"));
  }

  /** Extension: reopen from the memory-only session. */
  async resume(rawKey: Bytes, token: string | null): Promise<Opened> {
    const meta = await this.cache.readMeta();
    if (!meta) throw new Error("no-vault");
    this.api.token = token;
    return this.open(meta.accountId, rawKey);
  }

  /** Open with the recovery code. The next step for the person is `addPasskey` on this device. */
  async recover(code: string): Promise<Opened> {
    let auth: string;
    try {
      auth = await recoveryAuth(code);
    } catch {
      throw new BadRecoveryCodeError();
    }
    const s = await this.api.call<SessionResponse>("POST", "/recover", { recoveryAuth: auth }).catch((e: unknown) => {
      throw e instanceof ApiError && e.status === 404 ? new BadRecoveryCodeError() : e;
    });
    const rawKey = await unwrapVaultKey(await recoveryWrappingKey(code, s.accountId), s.recoveryWrap, s.accountId, "recovery");
    this.api.token = s.token;
    await this.remember(s, {});
    return this.open(s.accountId, rawKey);
  }

  async signOut() {
    if (this.api.token) await this.api.call("POST", "/logout", {}, true).catch(() => {});
    this.api.token = null;
  }

  // ---------- changing how the vault opens ----------

  /**
   * Touch again before anything that changes access. Gives a fresh session and the raw vault key,
   * which the open vault itself doesn't keep.
   */
  async confirm(accountId: string): Promise<Bytes> {
    const options = await this.api.call<{ challenge: string; rpId: string }>("POST", "/login/options");
    const pk = await usePasskey(options);
    const s = await this.api.call<SessionResponse>("POST", "/login", { response: pk.response });
    if (s.accountId !== accountId) throw new WrongVaultError();
    await this.signOut();
    this.api.token = s.token;
    const rawKey = await unwrapVaultKey(await passkeyWrappingKey(pk.prf, accountId), s.keyWrap!, accountId, "passkey");
    wipe(pk.prf);
    return rawKey;
  }

  passkeys = () => this.api.call<{ passkeys: PasskeyInfo[] }>("GET", "/passkeys").then((r) => r.passkeys);

  /** Needs a session verified in the last few minutes: right after `recover`, or after `confirm`. */
  async addPasskey(accountId: string, rawKey: Bytes): Promise<PasskeyInfo[]> {
    const { challenge, rpId, exclude } = await this.api.call<{ challenge: string; rpId: string; exclude: string[] }>("POST", "/passkeys/new", {});
    const pk = await createPasskey({ rpId, challenge, accountId, label: passkeyLabel(), exclude });
    const keyWrap = await wrapVaultKey(await passkeyWrappingKey(pk.prf, accountId), rawKey, accountId, "passkey");
    wipe(pk.prf);
    const { passkeys } = await this.api.call<{ passkeys: PasskeyInfo[] }>("POST", "/passkeys", { response: pk.response, keyWrap });
    const meta = await this.cache.readMeta();
    if (meta) await this.cache.writeMeta({ ...meta, keyWraps: { ...meta.keyWraps, [pk.response.id]: keyWrap } });
    return passkeys;
  }

  async removePasskey(id: string): Promise<PasskeyInfo[]> {
    const { passkeys } = await this.api.call<{ passkeys: PasskeyInfo[] }>("DELETE", `/passkeys/${id}`);
    const meta = await this.cache.readMeta();
    if (meta) {
      const { [id]: _gone, ...keyWraps } = meta.keyWraps;
      await this.cache.writeMeta({ ...meta, keyWraps });
      await PublicKeyCredential.signalUnknownCredential?.({ rpId: meta.rpId, credentialId: id }).catch(() => {});
    }
    return passkeys;
  }

  async newRecoveryCode(accountId: string, rawKey: Bytes): Promise<string> {
    const code = newRecoveryCode();
    const recoveryWrap = await wrapVaultKey(await recoveryWrappingKey(code, accountId), rawKey, accountId, "recovery");
    await this.api.call("PUT", "/recovery", { recoveryAuth: await recoveryAuth(code), recoveryWrap });
    const meta = await this.cache.readMeta();
    if (meta) await this.cache.writeMeta({ ...meta, recoveryWrap });
    return code;
  }

  async deleteEverything() {
    await this.api.call("DELETE", "/account");
    this.api.token = null;
    await this.cache.clear();
  }
}

export async function openBackup(file: BackupFile, code: string): Promise<Vault> {
  try {
    const rawKey = await unwrapVaultKey(await recoveryWrappingKey(code, file.accountId), file.recoveryWrap, file.accountId, "recovery");
    const mem = new MemoryCache();
    await mem.put(file.records.map((r) => ({ ...r, dirty: 0 })));
    const vault = await Vault.open(mem, file.accountId, rawKey);
    wipe(rawKey);
    return vault;
  } catch {
    throw new BadRecoveryCodeError();
  }
}
