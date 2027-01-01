/**
 * Computers whose programs may use some of the keys. Each gets one sealed bundle, which the person's own devices
 * make and replace. What the computer signs in with reads that bundle, and can't reach the vault.
 */
import { LIMITS, type ComputerInfo, type ComputerKeys, type NewComputer, type Sealed } from "../src/shared/protocol";
import type { Session } from "./auth";
import { assert, isB64Url, isSealed, sha256 } from "./http";
import type { Env } from "./index";

const HOUR = 3_600_000;

const isRev = (rev: unknown): rev is number => Number.isSafeInteger(rev) && (rev as number) > 0;
const pack = ({ iv, ct }: Sealed) => JSON.stringify({ iv, ct });

export async function listComputers(env: Env, s: Session): Promise<{ computers: ComputerInfo[] }> {
  const { results } = await env.DB.prepare("SELECT id, rev, created_at, last_used_at FROM computers WHERE account_id = ? ORDER BY created_at, id")
    .bind(s.accountId)
    .all<{ id: string; rev: number; created_at: number; last_used_at: number | null }>();
  return { computers: results.map((r) => ({ id: r.id, rev: r.rev, createdAt: r.created_at, lastUsedAt: r.last_used_at })) };
}

export async function addComputer(env: Env, s: Session, body: NewComputer) {
  assert(isB64Url(body.id, 22) && body.id.length === 22 && isB64Url(body.tokenHash, 43) && body.tokenHash.length === 43 && isRev(body.rev));
  assert(isSealed(body.keys, LIMITS.computerKeys), 413, "too-many-keys");
  const { computers } = await listComputers(env, s);
  assert(computers.length < LIMITS.computers, 409, "too-many-computers");
  const r = await env.DB.prepare("INSERT INTO computers (id, account_id, token_hash, rev, keys, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(body.id, s.accountId, body.tokenHash, body.rev, pack(body.keys), Date.now())
    .run();
  assert(r.meta.changes > 0, 409, "taken");
  return listComputers(env, s);
}

/** Two devices can notice the same change at once. The later revision stays, and the other is told. */
export async function replaceKeys(env: Env, s: Session, id: string, body: ComputerKeys) {
  assert(isRev(body.rev));
  assert(isSealed(body.keys, LIMITS.computerKeys), 413, "too-many-keys");
  const r = await env.DB.prepare("UPDATE computers SET rev = ?1, keys = ?2 WHERE id = ?3 AND account_id = ?4 AND rev < ?1").bind(body.rev, pack(body.keys), id, s.accountId).run();
  if (r.meta.changes > 0) return {};
  const there = await env.DB.prepare("SELECT 1 FROM computers WHERE id = ? AND account_id = ?").bind(id, s.accountId).first();
  assert(there, 404, "unknown-computer");
  assert(false, 409, "older");
}

export async function removeComputer(env: Env, s: Session, id: string) {
  const r = await env.DB.prepare("DELETE FROM computers WHERE id = ? AND account_id = ?").bind(id, s.accountId).run();
  assert(r.meta.changes > 0, 404, "unknown-computer");
  return listComputers(env, s);
}

// ---------- asked by the computer itself ----------

async function itself(env: Env, request: Request) {
  const token = request.headers.get("authorization")?.match(/^Computer ([\w-]{43})$/)?.[1];
  assert(token, 401, "disconnected");
  const row = await env.DB.prepare("SELECT id, rev, keys, last_used_at FROM computers WHERE token_hash = ?")
    .bind(await sha256(token))
    .first<{ id: string; rev: number; keys: string; last_used_at: number | null }>();
  assert(row, 401, "disconnected");
  const { success } = await env.SYNC_LIMIT.limit({ key: row.id });
  assert(success, 429, "slow-down");
  return row;
}

export async function ownKeys(env: Env, request: Request): Promise<ComputerKeys> {
  const row = await itself(env, request);
  const now = Date.now();
  if (now - (row.last_used_at ?? 0) > HOUR) await env.DB.prepare("UPDATE computers SET last_used_at = ? WHERE id = ?").bind(now, row.id).run();
  return { rev: row.rev, keys: JSON.parse(row.keys) as Sealed };
}

export async function leave(env: Env, request: Request) {
  const row = await itself(env, request);
  await env.DB.prepare("DELETE FROM computers WHERE id = ?").bind(row.id).run();
  return {};
}
