import { LIMITS, type PullResponse, type PushResponse, type WireRecord } from "../src/shared/protocol";
import type { Env } from "./index";
import type { Session } from "./auth";
import { assert, isSealed } from "./http";

export async function pull(env: Env, s: Session, since: number): Promise<PullResponse> {
  assert(Number.isSafeInteger(since) && since >= 0);
  const { results } = await env.DB.prepare("SELECT id, rev, seq, iv, ct FROM records WHERE account_id = ? AND seq > ? ORDER BY seq LIMIT ?")
    .bind(s.accountId, since, LIMITS.pullPage + 1)
    .all<WireRecord & { seq: number }>();
  const page = results.slice(0, LIMITS.pullPage);
  return {
    records: page.map(({ id, rev, iv, ct }) => ({ id, rev, iv, ct })),
    seq: page.at(-1)?.seq ?? since,
    more: results.length > page.length,
  };
}

/**
 * Accept each record only if it directly follows the revision we hold. Two devices editing the
 * same key at once can't overwrite each other: the second one gets the current version back,
 * merges on the device (the server can't read either side), and tries again.
 */
export async function push(env: Env, s: Session, body: { records: WireRecord[] }): Promise<PushResponse> {
  const { records } = body;
  assert(Array.isArray(records) && records.length > 0 && records.length <= LIMITS.pushBatch);
  const ids = new Set<string>();
  for (const r of records) {
    assert(typeof r.id === "string" && /^[\w-]{1,64}$/.test(r.id) && Number.isSafeInteger(r.rev) && r.rev > 0);
    assert(isSealed(r, LIMITS.recordSize), 413, "record-too-large");
    assert(!ids.has(r.id));
    ids.add(r.id);
  }
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM records WHERE account_id = ?").bind(s.accountId).first<{ n: number }>();
  assert((count?.n ?? 0) + records.length <= LIMITS.records, 409, "vault-full");

  const results = await env.DB.batch<{ id: string }>(
    records.flatMap((r) => [
      env.DB.prepare("UPDATE accounts SET seq = seq + 1 WHERE id = ?").bind(s.accountId),
      env.DB.prepare(
        `INSERT INTO records (account_id, id, rev, seq, iv, ct)
         SELECT ?1, ?2, ?3, (SELECT seq FROM accounts WHERE id = ?1), ?4, ?5
         WHERE ?3 = 1 + COALESCE((SELECT rev FROM records WHERE account_id = ?1 AND id = ?2), 0)
         ON CONFLICT (account_id, id) DO UPDATE SET rev = excluded.rev, seq = excluded.seq, iv = excluded.iv, ct = excluded.ct
         RETURNING id`,
      ).bind(s.accountId, r.id, r.rev, r.iv, r.ct),
    ]),
  );
  const accepted = results.flatMap((r) => r.results ?? []).map((r) => r.id);
  const rejected = records.filter((r) => !accepted.includes(r.id));
  const conflicts: WireRecord[] = [];
  if (rejected.length) {
    const rows = await env.DB.batch<WireRecord>(
      rejected.map((r) => env.DB.prepare("SELECT id, rev, iv, ct FROM records WHERE account_id = ? AND id = ?").bind(s.accountId, r.id)),
    );
    conflicts.push(...rows.flatMap((r) => r.results));
  }
  return { accepted, conflicts };
}
