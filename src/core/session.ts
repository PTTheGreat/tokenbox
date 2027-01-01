/**
 * Everything between "I touched the sensor" and "here is my open vault":
 * creating, opening, recovering and changing how a vault can be opened.
 */
import { CHALLENGE_LIFE, type PasskeyInfo, type Plan, type SessionResponse, type SignupOptions } from "../shared/protocol";
import { Api, ApiError, OfflineError } from "./api";
import { MemoryCache, type Cache, type CacheMeta } from "./cache";
import { newRecoveryCode, passkeyWrappingKey, recoveryAuth, recoveryWrappingKey, unwrapVaultKey, wrapVaultKey } from "./crypto";
import { randomBytes, wipe } from "./encoding";
import { createPasskey, PasskeyError, usePasskey } from "./passkey";
import { signedIn, Vault, type BackupFile } from "./vault";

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
  /** Opened from this device's own copy, with a touch the server can check too. See `prove`. */
  proof?: Proof;
}

/** What the server needs to see that a passkey was touched just now. */
export interface Proof {
  id: string;
  response: unknown;
}

/** How long a renewed session is left alone, so that opening the vault ten times a day doesn't renew it ten times. */
const RENEW_AFTER = 12 * 60 * 60_000;

export interface LoginOptions {
  challenge: string;
  rpId: string;
}

interface AddOptions extends LoginOptions {
  exclude: string[];
}

/** What a button on screen is going to need from the server. */
export type Need = "open" | "create" | "confirm" | "add";

/**
 * A passkey prompt needs a one-time number from the server. Asking for it after the click would leave
 * the person waiting for the network, so it's asked for while the button is on screen, and kept until used.
 */
class Ahead<T> {
  private asked: Promise<T> | null = null;
  private at = 0;
  private answer: T | null = null;

  constructor(private ask: () => Promise<T>) {}

  private get fresh() {
    return Date.now() - this.at < CHALLENGE_LIFE * 0.8;
  }

  get ready(): T | null {
    return this.fresh ? this.answer : null;
  }

  get(): Promise<T> {
    if (this.asked && this.fresh) return this.asked;
    const asked = this.ask();
    this.asked = asked;
    this.at = Date.now();
    this.answer = null;
    asked.then(
      (v) => void (this.asked === asked && (this.answer = v)),
      () => void (this.asked === asked && (this.asked = null)),
    );
    return asked;
  }

  /** Fetched by another window of the extension. */
  take(answer: T, at: number) {
    this.asked = Promise.resolve(answer);
    this.answer = answer;
    this.at = at;
  }

  get since() {
    return this.at;
  }

  /** It works once. One whose prompt was cancelled is still good. */
  used() {
    this.asked = this.answer = null;
  }
}

/** Signed in, and opened with a passkey before. A device that came in with the recovery code may have neither its passkey nor its wrapped key yet. */
const canOpenHere = (meta: CacheMeta | null): meta is CacheMeta => signedIn(meta) && Object.keys(meta.keyWraps).length > 0;

const passkeyLabel = () => `KeySquirrel · ${new Date().toLocaleDateString()}`;

export class Account {
  private login = new Ahead(() => this.api.call<LoginOptions>("POST", "/login/options"));
  private signup = new Ahead(() => this.api.call<SignupOptions>("POST", "/signup/options"));
  private adding = new Ahead(() => this.api.call<AddOptions>("POST", "/passkeys/new", {}));
  /** The last prompt here was turned down: perhaps the passkey to use isn't one this device knows. */
  private declined = false;
  /** Told when the person has done their part, and the rest is up to us. */
  touched = new Set<() => void>();
  /** Told when the passkey that opens the vault on this device turns out to have been removed elsewhere. */
  removed = new Set<() => void>();

  constructor(
    private api: Api,
    private cache: Cache,
    /** Gives a renewed session to the extension's other windows. */
    private share: (token: string) => Promise<void> = async () => {},
  ) {}

  private ask = async (...opts: Parameters<typeof usePasskey>) => this.after(await usePasskey(...opts));
  private make = async (...opts: Parameters<typeof createPasskey>) => this.after(await createPasskey(...opts));
  private after<T>(answer: T): T {
    for (const fn of this.touched) fn();
    return answer;
  }

  /** Get ready for a click. Resolves once the prompt can appear at once. */
  async prepare(need: Need): Promise<void> {
    if (need === "create") await this.signup.get();
    else if (need === "add") await this.adding.get();
    else if (need === "confirm") await this.login.get();
    else {
      const meta = await this.cache.readMeta();
      if (!canOpenHere(meta) || Date.now() - meta.session!.since > RENEW_AFTER) await this.login.get();
    }
  }

  /** The extension's popup prepares for the window that will ask for the passkey. */
  get prepared(): { options: LoginOptions; at: number } | null {
    return this.login.ready && { options: this.login.ready, at: this.login.since };
  }
  set prepared(p: { options: LoginOptions; at: number } | null) {
    if (p) this.login.take(p.options, p.at);
  }

  /** Keep the local copy if it belongs to this account, otherwise start clean. */
  private async remember(s: SessionResponse, keyWraps: CacheMeta["keyWraps"]): Promise<void> {
    const old = await this.cache.readMeta();
    const same = old?.accountId === s.accountId;
    if (old && !same) {
      for (const copy of [this.cache, ...(old.vaults ?? []).map((v) => this.cache.other(v.id))]) {
        if ((await copy.records()).some((r) => r.dirty)) throw new UnsyncedError();
      }
      await this.cache.clear();
    }
    await this.cache.writeMeta({
      accountId: s.accountId,
      rpId: s.rpId,
      recoveryWrap: s.recoveryWrap,
      keyWraps: { ...(same ? old.keyWraps : {}), ...keyWraps },
      seq: same ? old.seq : 0,
      vaults: same ? old.vaults : undefined,
      plan: same ? old.plan : undefined,
    });
  }

  private async open(accountId: string, rawKey: Bytes): Promise<Opened> {
    return { vault: await Vault.open(this.cache, accountId, rawKey), rawKey };
  }

  /** Open with the server's answer, and stay signed in on this device. */
  private async enter(s: SessionResponse, rawKey: Bytes, keyWraps: CacheMeta["keyWraps"]): Promise<Opened> {
    this.api.token = s.token;
    // Asked for on behalf of whichever vault was open before.
    this.adding.used();
    await this.remember(s, keyWraps);
    const opened = await this.open(s.accountId, rawKey);
    await opened.vault.keepSession(s.token);
    return opened;
  }

  async create(): Promise<Opened & { recoveryCode: string }> {
    const { accountId, challenge, rpId } = await this.signup.get();
    const pk = await this.make({ rpId, challenge, accountId, label: passkeyLabel() });
    this.signup.used();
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
    return { ...(await this.enter(s, rawKey, { [pk.response.id]: s.keyWrap! })), recoveryCode };
  }

  /**
   * Open with one touch. A device that is signed in opens its own copy without waiting for the network,
   * and syncs afterwards. Otherwise the server is asked first, and the local copy is for when it can't be reached.
   */
  async signIn(): Promise<Opened> {
    const meta = await this.cache.readMeta();
    if (canOpenHere(meta)) return this.unlockHere(meta);
    let options: LoginOptions;
    try {
      options = await this.login.get();
    } catch (e) {
      if (e instanceof OfflineError) return this.unlockOffline();
      throw e;
    }
    return this.signInWith(await this.ask(options), options.rpId);
  }

  private async unlockHere(meta: CacheMeta): Promise<Opened> {
    // With a number from the server at hand, this touch will do for the server too. Without one, it isn't waited for.
    const ready = this.login.ready;
    // Asking only for passkeys this device knows brings up the fingerprint prompt directly.
    // After a "no" any passkey will do, once the server can check it.
    const any = this.declined && ready;
    const pk = await this.ask({ rpId: meta.rpId, challenge: ready?.challenge, only: any ? undefined : Object.keys(meta.keyWraps) }).catch((e: unknown) => {
      if (e instanceof PasskeyError && e.code === "cancelled") {
        this.declined = true;
        void this.login.get().catch(() => {});
      }
      throw e;
    });
    this.declined = false;
    if (ready) this.login.used();
    // Offering to add a passkey here takes a sign-in of the last few minutes.
    if (any && (!meta.keyWraps[pk.id] || pk.elsewhere)) return this.signInWith(pk, meta.rpId);
    try {
      const opened = await this.unlockWith(pk.id, pk.prf);
      this.api.token = await opened.vault.session();
      return ready ? { ...opened, proof: { id: pk.id, response: pk.response } } : opened;
    } finally {
      wipe(pk.prf);
    }
  }

  /**
   * Show the server the touch that just opened the vault. Only this renews the session: the old one ends, so a stolen
   * copy of it is worth nothing from then on. The new one can sync, and can't change the ways in.
   */
  async prove(vault: Vault, { id, response }: Proof): Promise<void> {
    try {
      const s = await this.api.call<SessionResponse>("POST", "/login", { response, renew: true }, true);
      if (!vault.locked && s.accountId === vault.accountId) await this.replaceSession(vault, s.token);
    } catch (e) {
      // Anything else leaves the session as it was. The next touch tries again.
      if (e instanceof ApiError && e.code === "unknown-passkey") await this.forgetPasskey(id);
    }
  }

  private async replaceSession(vault: Vault, token: string) {
    const old = this.api.token;
    await vault.keepSession(token);
    await this.share(token);
    this.api.token = token;
    if (old && old !== token) void this.api.call("POST", "/logout", {}, true, old).catch(() => {});
  }

  /** The server doesn't know this passkey any more: it was removed, or the vault was deleted. It shouldn't open what's left here either. */
  private async forgetPasskey(id: string) {
    const meta = await this.cache.readMeta();
    const { [id]: known, ...keyWraps } = meta?.keyWraps ?? {};
    if (!meta || !known) return;
    await PublicKeyCredential.signalUnknownCredential?.({ rpId: meta.rpId, credentialId: id }).catch(() => {});
    await this.cache.writeMeta({ ...meta, keyWraps, session: undefined });
    for (const fn of this.removed) fn();
  }

  private async signInWith(pk: Awaited<ReturnType<typeof usePasskey>>, rpId: string): Promise<Opened> {
    this.login.used();
    try {
      const s = await this.api.call<SessionResponse>("POST", "/login", { response: pk.response });
      const rawKey = await unwrapVaultKey(await passkeyWrappingKey(pk.prf, s.accountId), s.keyWrap!, s.accountId, "passkey");
      return { ...(await this.enter(s, rawKey, { [pk.id]: s.keyWrap! })), elsewhere: pk.elsewhere };
    } catch (e) {
      if (e instanceof OfflineError) return await this.unlockWith(pk.id, pk.prf);
      if (e instanceof ApiError && e.code === "unknown-passkey") {
        await this.forgetPasskey(pk.id);
        // On a device that never opened it there is nothing to forget, but the passkey is just as useless.
        await PublicKeyCredential.signalUnknownCredential?.({ rpId, credentialId: pk.id }).catch(() => {});
      }
      throw e;
    } finally {
      wipe(pk.prf);
    }
  }

  private async unlockOffline(): Promise<Opened> {
    const meta = await this.cache.readMeta();
    if (!meta) throw new OfflineError("offline");
    const pk = await this.ask({ rpId: meta.rpId, only: Object.keys(meta.keyWraps) });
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
    const opened = await this.open(meta.accountId, rawKey);
    this.api.token = token ?? (await opened.vault.session());
    return opened;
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
    return this.enter(s, rawKey, {});
  }

  /** End this device's session on the server. Locking doesn't: it only forgets the session until the next touch. */
  signOut(): Promise<unknown> {
    const told = this.api.token ? this.api.call("POST", "/logout", {}, true).catch(() => {}) : Promise.resolve();
    this.api.token = null;
    return told;
  }

  // ---------- what the account may hold ----------

  async knownPlan(): Promise<Plan | null> {
    return (await this.cache.readMeta())?.plan ?? null;
  }

  async plan(): Promise<Plan> {
    const plan = await this.api.call<Plan>("GET", "/plan");
    const meta = await this.cache.readMeta();
    if (meta && JSON.stringify(meta.plan) !== JSON.stringify(plan)) await this.cache.writeMeta({ ...meta, plan });
    return plan;
  }

  // ---------- changing how the vault opens ----------

  /**
   * Touch again before anything that changes access. Gives a fresh session and the raw vault key,
   * which the open vault itself doesn't keep.
   */
  async confirm(vault: Vault): Promise<Bytes> {
    const { accountId } = vault;
    const pk = await this.ask(await this.login.get());
    this.login.used();
    const s = await this.api.call<SessionResponse>("POST", "/login", { response: pk.response }).catch(async (e: unknown) => {
      if (e instanceof ApiError && e.code === "unknown-passkey") await this.forgetPasskey(pk.id);
      throw e;
    });
    if (s.accountId !== accountId) throw new WrongVaultError();
    await this.replaceSession(vault, s.token);
    const rawKey = await unwrapVaultKey(await passkeyWrappingKey(pk.prf, accountId), s.keyWrap!, accountId, "passkey");
    wipe(pk.prf);
    return rawKey;
  }

  passkeys = () => this.api.call<{ passkeys: PasskeyInfo[] }>("GET", "/passkeys").then((r) => r.passkeys);

  /** Needs a session verified in the last few minutes: right after `recover`, or after `confirm`. */
  async addPasskey(accountId: string, rawKey: Bytes): Promise<PasskeyInfo[]> {
    const { challenge, rpId, exclude } = await this.adding.get();
    const pk = await this.make({ rpId, challenge, accountId, label: passkeyLabel(), exclude });
    this.adding.used();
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
