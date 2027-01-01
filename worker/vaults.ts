import { LIMITS, type NewVault, type VaultInfo } from "../src/shared/protocol";
import type { Session } from "./auth";
import { assert, isB64Url, isSealed } from "./http";
import type { Env } from "./index";

/** Where a vault's records are. These names go into SQL, so they only ever come from here. */
export type Place = { id: string } & ({ records: "records"; vault: "account_id"; counter: "accounts" } | { records: "vault_records"; vault: "vault_id"; counter: "vaults" });

/** The vault a request is about: the account's first when it names none, as older apps don't. Anyone else's is as good as missing. */
export async function place(env: Env, s: Session, id: string | null): Promise<Place> {
  if (id === null || id === s.accountId) return { id: s.accountId, records: "records", vault: "account_id", counter: "accounts" };
  const member = await env.DB.prepare("SELECT 1 FROM members WHERE vault_id = ? AND account_id = ?").bind(id, s.accountId).first();
  assert(member, 404, "unknown-vault");
  return { id, records: "vault_records", vault: "vault_id", counter: "vaults" };
}

/** The first vault isn't in the list: every account has it, and its key is with the passkeys. */
export async function listVaults(env: Env, s: Session): Promise<{ vaults: VaultInfo[] }> {
  const { results } = await env.DB.prepare("SELECT vault_id, role, epoch, key_wrap, created_at FROM members WHERE account_id = ? ORDER BY created_at, vault_id")
    .bind(s.accountId)
    .all<{ vault_id: string; role: "owner"; epoch: number; key_wrap: string; created_at: number }>();
  return { vaults: results.map((r) => ({ id: r.vault_id, role: r.role, epoch: r.epoch, keyWrap: JSON.parse(r.key_wrap), createdAt: r.created_at })) };
}

export async function createVault(env: Env, s: Session, body: NewVault) {
  assert(isB64Url(body.id, 22) && body.id.length === 22 && isSealed(body.keyWrap));
  const { vaults } = await listVaults(env, s);
  // Asked again because the first answer got lost.
  if (vaults.some((v) => v.id === body.id)) return { vaults };
  assert(vaults.length < LIMITS.vaults, 409, "too-many-vaults");
  const taken = await env.DB.prepare("SELECT 1 FROM vaults WHERE id = ?1 UNION SELECT 1 FROM accounts WHERE id = ?1").bind(body.id).first();
  assert(!taken, 409, "taken");
  const now = Date.now();
  // Both or neither: if the id were taken in between, the first would fail and nobody would join that vault.
  await env.DB.batch([
    env.DB.prepare("INSERT INTO vaults (id, created_at) VALUES (?, ?)").bind(body.id, now),
    env.DB.prepare("INSERT INTO members (vault_id, account_id, role, epoch, key_wrap, created_at) VALUES (?, ?, 'owner', 1, ?, ?)").bind(
      body.id,
      s.accountId,
      JSON.stringify({ iv: body.keyWrap.iv, ct: body.keyWrap.ct }),
      now,
    ),
  ]);
  return listVaults(env, s);
}

/** Takes its records and keys with it. The first vault only goes with the account. */
export async function deleteVault(env: Env, s: Session, id: string) {
  const r = await env.DB.prepare("DELETE FROM vaults WHERE id = ?1 AND EXISTS (SELECT 1 FROM members WHERE vault_id = ?1 AND account_id = ?2 AND role = 'owner')")
    .bind(id, s.accountId)
    .run();
  assert(r.meta.changes > 0, 404, "unknown-vault");
  return listVaults(env, s);
}
