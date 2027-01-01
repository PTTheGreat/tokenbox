import type { Plan } from "../src/shared/protocol";
import { APP, LIFETIME, readSigned, type Notification, type Transaction } from "./apple";
import type { Session } from "./auth";
import { assert, sha256 } from "./http";
import type { Env } from "./index";

/**
 * Nobody is limited until the sale starts, and whoever was here before it never is. The limit itself is kept by the
 * apps: which records are keys is something this server can't see.
 */
export async function plan(env: Env, s: Session): Promise<Plan> {
  const row = await env.DB.prepare("SELECT created_at, EXISTS (SELECT 1 FROM purchases WHERE account_id = ?1 AND refunded_at IS NULL) AS paid FROM accounts WHERE id = ?1")
    .bind(s.accountId)
    .first<{ created_at: number; paid: number }>();
  assert(row, 401, "signed-out");
  const start = env.SALE_STARTS ? Date.parse(env.SALE_STARTS) : Infinity;
  const selling = Date.now() >= start;
  if (row.paid || (selling && row.created_at < start)) return { plan: "lifetime", limit: null };
  return { plan: "free", limit: selling ? Number(env.FREE_KEYS) : null };
}

const idOf = (t: Transaction) => sha256(`apple/${t.originalTransactionId}`);
const sourceOf = (t: Transaction) => (t.environment === "Production" ? "apple" : "apple-sandbox");

async function readTransaction(jws: unknown): Promise<Transaction> {
  const t = await readSigned<Transaction>(jws);
  assert(t.bundleId === APP && t.productId === LIFETIME && t.type === "Non-Consumable" && typeof t.originalTransactionId === "string", 400, "bad-receipt");
  return t;
}

/**
 * The app hands in what the App Store gave it, often more than once. A purchase opens the account it was first handed
 * in from, until that account is deleted: then it's free to open another.
 */
export async function claimApple(env: Env, s: Session, body: { signedTransaction?: unknown }): Promise<Plan> {
  const t = await readTransaction(body.signedTransaction);
  assert(t.inAppOwnershipType === "PURCHASED", 400, "bad-receipt");
  assert(!t.revocationDate, 410, "refunded");
  const id = await idOf(t);
  await env.DB.prepare(
    `INSERT INTO purchases (id, account_id, source, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET account_id = excluded.account_id WHERE account_id IS NULL AND refunded_at IS NULL`,
  )
    .bind(id, s.accountId, sourceOf(t), Date.now())
    .run();
  const held = await env.DB.prepare("SELECT account_id, refunded_at FROM purchases WHERE id = ?").bind(id).first<{ account_id: string | null; refunded_at: number | null }>();
  assert(!held?.refunded_at, 410, "refunded");
  assert(held?.account_id === s.accountId, 409, "purchase-elsewhere");
  return plan(env, s);
}

/** Apple tells us about refunds here. It proves it's Apple by its signature, and tries again for days if we fail. */
export async function appleNotification(env: Env, body: { signedPayload?: unknown }) {
  const n = await readSigned<Notification>(body.signedPayload);
  const refund = n.notificationType === "REFUND";
  if (!refund && n.notificationType !== "REFUND_REVERSED") return {};
  const t = await readTransaction(n.data?.signedTransactionInfo);
  // It may come before the app has handed in the purchase, or after the account is gone.
  await env.DB.prepare(
    `INSERT INTO purchases (id, source, created_at, refunded_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (id) DO UPDATE SET refunded_at = excluded.refunded_at`,
  )
    .bind(await idOf(t), sourceOf(t), Date.now(), refund ? Date.now() : null)
    .run();
  return {};
}
