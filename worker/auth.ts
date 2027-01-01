import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON, WebAuthnCredential } from "@simplewebauthn/server";
import { CHALLENGE_LIFE, LIMITS, SESSION_LIFE, type PasskeyInfo, type SessionResponse, type SignupOptions, type SignupRequest } from "../src/shared/protocol";
import type { Env } from "./index";
import { passkeyProvider } from "./providers";
import { HttpError, assert, b64url, fromB64url, isB64Url, isSealed, randomToken, sha256 } from "./http";

const MINUTE = 60_000;
/** Changing how the vault can be opened needs a passkey check this recent. */
const FRESH = 5 * MINUTE;

export interface Session {
  accountId: string;
  verifiedAt: number;
  tokenHash: string;
}

type Purpose = "signup" | "login" | "add";

async function newChallenge(env: Env, purpose: Purpose, accountId = ""): Promise<string> {
  const challenge = randomToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM challenges WHERE expires_at < ?").bind(now),
    env.DB.prepare("INSERT INTO challenges (challenge, purpose, account_id, expires_at) VALUES (?, ?, ?, ?)").bind(challenge, purpose, accountId, now + CHALLENGE_LIFE),
  ]);
  return challenge;
}

/** Each challenge works once, for the purpose and account it was made for. Gives it back if it was good. */
const spend = (env: Env, challenge: string, purpose: Purpose, accountId = "") =>
  env.DB.prepare("DELETE FROM challenges WHERE challenge = ? AND purpose = ? AND account_id = ? AND expires_at > ? RETURNING challenge").bind(challenge, purpose, accountId, Date.now());

const origins = (env: Env) => env.ORIGINS.split(",");

interface ClientData {
  challenge: string;
  origin?: string;
  topOrigin?: string;
}

/** What the browser says it signed. The signature over it is checked afterwards, by the library. */
function clientData(response: AuthenticationResponseJSON): ClientData {
  try {
    const c = JSON.parse(new TextDecoder().decode(fromB64url(response.response.clientDataJSON))) as ClientData;
    if (typeof c.challenge === "string") return c;
  } catch {
    /* malformed: fall through */
  }
  throw new HttpError(401, "passkey-rejected");
}

/**
 * The extension's save card sits inside other sites' pages, and the browser reports whose page it was.
 * Any page will do there, because `origin` still has to be the extension itself, whose code asks for
 * the passkey. The website never runs inside another page, so there a frame is refused.
 */
const pageAroundCard = (c: ClientData) => (c.origin?.startsWith("chrome-extension://") ? c.topOrigin : undefined);

async function verifyNewPasskey(env: Env, response: RegistrationResponseJSON, purpose: Purpose, accountId: string) {
  try {
    const v = await verifyRegistrationResponse({
      response,
      expectedChallenge: async (c) => (await spend(env, c, purpose, accountId).first()) !== null,
      expectedOrigin: origins(env),
      expectedRPID: env.RP_ID,
      requireUserVerification: true,
    });
    if (v.verified) return v.registrationInfo;
  } catch {
    /* malformed or forged: fall through */
  }
  throw new HttpError(400, "passkey-rejected");
}

function insertPasskey(env: Env, accountId: string, info: Awaited<ReturnType<typeof verifyNewPasskey>>, transports: unknown, keyWrap: unknown) {
  const now = Date.now();
  const known = Array.isArray(transports) ? transports.filter((t) => typeof t === "string").slice(0, 8) : [];
  return env.DB.prepare(
    "INSERT INTO passkeys (id, account_id, public_key, counter, transports, provider, synced, key_wrap, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    info.credential.id,
    accountId,
    b64url(info.credential.publicKey),
    info.credential.counter,
    JSON.stringify(known),
    passkeyProvider(info.aaguid),
    info.credentialBackedUp ? 1 : 0,
    JSON.stringify(keyWrap),
    now,
    now,
  );
}

/**
 * Signs the account in, along with whatever else has to be written. One trip to the database, all or nothing.
 * `verifiedAt` is what changing the ways in goes by.
 */
async function startSession(env: Env, accountId: string, writes: D1PreparedStatement[] = [], verifiedAt = Date.now()): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await env.DB.batch([
    ...writes,
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    env.DB.prepare("INSERT INTO sessions (token_hash, account_id, verified_at, expires_at) VALUES (?, ?, ?, ?)").bind(await sha256(token), accountId, verifiedAt, now + SESSION_LIFE),
  ]);
  return token;
}

export async function requireSession(env: Env, request: Request, fresh = false): Promise<Session> {
  const token = request.headers.get("authorization")?.match(/^Bearer ([\w-]{43})$/)?.[1];
  assert(token, 401, "signed-out");
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare("SELECT account_id, verified_at FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(tokenHash, Date.now())
    .first<{ account_id: string; verified_at: number }>();
  assert(row, 401, "signed-out");
  if (fresh) assert(row.verified_at > Date.now() - FRESH, 403, "verify-again");
  return { accountId: row.account_id, verifiedAt: row.verified_at, tokenHash };
}

// ---------- sign up / sign in ----------

export async function signupOptions(env: Env): Promise<SignupOptions> {
  const accountId = randomToken(16);
  return { accountId, challenge: await newChallenge(env, "signup", accountId), rpId: env.RP_ID };
}

export async function signup(env: Env, body: SignupRequest): Promise<SessionResponse> {
  assert(isB64Url(body.accountId, 22) && isB64Url(body.recoveryAuth, 43) && isSealed(body.keyWrap) && isSealed(body.recoveryWrap));
  const response = body.response as RegistrationResponseJSON;
  const info = await verifyNewPasskey(env, response, "signup", body.accountId);
  const token = await startSession(env, body.accountId, [
    env.DB.prepare("INSERT INTO accounts (id, created_at, recovery_hash, recovery_wrap) VALUES (?, ?, ?, ?)").bind(
      body.accountId,
      Date.now(),
      await sha256(body.recoveryAuth),
      JSON.stringify(body.recoveryWrap),
    ),
    insertPasskey(env, body.accountId, info, response.response?.transports, body.keyWrap),
  ]);
  return { token, accountId: body.accountId, rpId: env.RP_ID, keyWrap: body.keyWrap, recoveryWrap: body.recoveryWrap };
}

export async function loginOptions(env: Env) {
  return { challenge: await newChallenge(env, "login"), rpId: env.RP_ID };
}

/** With `renew`, the touch opened the vault on a device that was signed in already, and nobody asked to change the ways in. So it can't. */
export async function login(env: Env, body: { response: AuthenticationResponseJSON; renew?: boolean }): Promise<SessionResponse> {
  const id = body.response?.id;
  assert(isB64Url(id, 1400));
  const said = clientData(body.response);
  const [found, spent] = await env.DB.batch([
    env.DB.prepare(
      "SELECT p.account_id, p.public_key, p.counter, p.transports, p.key_wrap, a.recovery_wrap FROM passkeys p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?",
    ).bind(id),
    spend(env, said.challenge, "login"),
  ]);
  const row = found.results[0] as { account_id: string; public_key: string; counter: number; transports: string; key_wrap: string; recovery_wrap: string } | undefined;
  assert(row, 404, "unknown-passkey");
  let counter: number;
  let synced: boolean;
  try {
    const v = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: (c) => c === said.challenge && spent.results.length === 1,
      expectedOrigin: origins(env),
      expectedTopOrigin: pageAroundCard(said),
      expectedRPID: env.RP_ID,
      credential: { id, publicKey: fromB64url(row.public_key), counter: row.counter, transports: JSON.parse(row.transports) as WebAuthnCredential["transports"] },
      requireUserVerification: true,
    });
    assert(v.verified);
    counter = v.authenticationInfo.newCounter;
    synced = v.authenticationInfo.credentialBackedUp;
  } catch {
    throw new HttpError(401, "passkey-rejected");
  }
  const used = env.DB.prepare("UPDATE passkeys SET counter = ?, synced = ?, last_used_at = ? WHERE id = ?").bind(counter, synced ? 1 : 0, Date.now(), id);
  return {
    token: await startSession(env, row.account_id, [used], Date.now() - (body.renew ? FRESH : 0)),
    accountId: row.account_id,
    rpId: env.RP_ID,
    keyWrap: JSON.parse(row.key_wrap),
    recoveryWrap: JSON.parse(row.recovery_wrap),
  };
}

/** The recovery code is 160 random bits; what arrives here is a one-way derivation of it. */
export async function recover(env: Env, body: { recoveryAuth: string }): Promise<SessionResponse> {
  assert(isB64Url(body.recoveryAuth, 43));
  const row = await env.DB.prepare("SELECT id, recovery_wrap FROM accounts WHERE recovery_hash = ?")
    .bind(await sha256(body.recoveryAuth))
    .first<{ id: string; recovery_wrap: string }>();
  assert(row, 404, "unknown-recovery-code");
  return { token: await startSession(env, row.id), accountId: row.id, rpId: env.RP_ID, recoveryWrap: JSON.parse(row.recovery_wrap) };
}

export async function logout(env: Env, s: Session) {
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(s.tokenHash).run();
  return {};
}

// ---------- passkeys & recovery ----------

export async function listPasskeys(env: Env, s: Session): Promise<{ passkeys: PasskeyInfo[] }> {
  const { results } = await env.DB.prepare("SELECT id, provider, synced, created_at, last_used_at FROM passkeys WHERE account_id = ? ORDER BY created_at")
    .bind(s.accountId)
    .all<{ id: string; provider: string; synced: number; created_at: number; last_used_at: number }>();
  return { passkeys: results.map((r) => ({ id: r.id, provider: r.provider, synced: !!r.synced, createdAt: r.created_at, lastUsedAt: r.last_used_at })) };
}

export async function addPasskeyOptions(env: Env, s: Session) {
  const { passkeys } = await listPasskeys(env, s);
  assert(passkeys.length < LIMITS.passkeys, 409, "too-many-passkeys");
  return { challenge: await newChallenge(env, "add", s.accountId), rpId: env.RP_ID, exclude: passkeys.map((p) => p.id) };
}

export async function addPasskey(env: Env, s: Session, body: { response: RegistrationResponseJSON; keyWrap: unknown }) {
  assert(isSealed(body.keyWrap));
  const info = await verifyNewPasskey(env, body.response, "add", s.accountId);
  await insertPasskey(env, s.accountId, info, body.response.response?.transports, body.keyWrap).run();
  return listPasskeys(env, s);
}

export async function removePasskey(env: Env, s: Session, id: string) {
  const r = await env.DB.prepare("DELETE FROM passkeys WHERE id = ?1 AND account_id = ?2 AND (SELECT COUNT(*) FROM passkeys WHERE account_id = ?2) > 1")
    .bind(id, s.accountId)
    .run();
  assert(r.meta.changes === 1, 409, "last-passkey");
  // A removed passkey may belong to a lost device: sign every other session out.
  await env.DB.prepare("DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?").bind(s.accountId, s.tokenHash).run();
  return listPasskeys(env, s);
}

export async function replaceRecovery(env: Env, s: Session, body: { recoveryAuth: string; recoveryWrap: unknown }) {
  assert(isB64Url(body.recoveryAuth, 43) && isSealed(body.recoveryWrap));
  await env.DB.prepare("UPDATE accounts SET recovery_hash = ?, recovery_wrap = ? WHERE id = ?")
    .bind(await sha256(body.recoveryAuth), JSON.stringify(body.recoveryWrap), s.accountId)
    .run();
  return {};
}

export async function deleteAccount(env: Env, s: Session) {
  await env.DB.batch(
    [
      // Everything in them goes too.
      "DELETE FROM vaults WHERE id IN (SELECT vault_id FROM members WHERE account_id = ? AND role = 'owner')",
      "DELETE FROM records WHERE account_id = ?",
      "DELETE FROM passkeys WHERE account_id = ?",
      "DELETE FROM sessions WHERE account_id = ?",
      "DELETE FROM computers WHERE account_id = ?",
      // A refunded one stays, tied to nobody, so that its receipt can't be used again.
      "DELETE FROM purchases WHERE account_id = ? AND refunded_at IS NULL",
      "DELETE FROM accounts WHERE id = ?",
    ].map((q) => env.DB.prepare(q).bind(s.accountId)),
  );
  return {};
}
