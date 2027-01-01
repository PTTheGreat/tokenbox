/** More than one vault in an account: the real client core against the real server code. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../src/core/api";
import { ChromeCache, MemoryCache } from "../src/core/cache";
import { importKey, newRecoveryCode, openJson, recoveryWrappingKey, sealJson, unwrapOtherKey, wrapOtherKey, wrapVaultKey } from "../src/core/crypto";
import { fromB64, randomBytes, toB64, toB64Url } from "../src/core/encoding";
import { blankItem, type Doc } from "../src/core/items";
import { Account, UnsyncedError } from "../src/core/session";
import { syncOnce } from "../src/core/sync";
import { Vault } from "../src/core/vault";
import { Vaults } from "../src/core/vaults";
import { LIMITS, type Sealed, type VaultInfo, type WireRecord } from "../src/shared/protocol";
import { call, DAY, login, migrate, rec, rows, sealed, signup, start } from "./server";

beforeEach(() => {
  vi.useRealTimers();
  start();
});

const newId = () => toB64Url(randomBytes(16));
const pull = (token: string, vault = "") => call<{ records: unknown[]; seq: number }>("GET", `/sync?since=0${vault && `&vault=${vault}`}`, undefined, token);
const push = (token: string, vault: string, ...records: unknown[]) => call<{ accepted: string[]; conflicts: unknown[] }>("POST", `/sync${vault && `?vault=${vault}`}`, { records }, token);
const list = (token: string) => call<{ vaults: VaultInfo[] }>("GET", "/vaults", undefined, token);
const make = (token: string, id: unknown = newId(), keyWrap: unknown = sealed(3)) => call<{ vaults: VaultInfo[] }>("POST", "/vaults", { id, keyWrap }, token);

describe("server", () => {
  it("keeps each vault's records and counter to itself, even with the same record ids", async () => {
    const { token, accountId } = await signup();
    expect((await list(token)).body).toEqual({ vaults: [] });
    const [a, b] = [newId(), newId()];
    await make(token, a);
    const { body } = await make(token, b, sealed(4));
    expect(body.vaults).toHaveLength(2);
    expect(body.vaults.find((v) => v.id === b)).toEqual({ id: b, role: "owner", epoch: 1, keyWrap: sealed(4), createdAt: expect.any(Number) });
    for (const [vault, n] of [["", 11], [a, 22], [b, 33]] as const) expect((await push(token, vault, rec("x", 1, n))).body).toEqual({ accepted: ["x"], conflicts: [] });
    expect((await push(token, a, rec("x", 2, 44), rec("y", 1))).body.accepted).toEqual(["x", "y"]);
    expect((await push(token, a, rec("x", 2, 55))).body).toEqual({ accepted: [], conflicts: [rec("x", 2, 44)] });
    expect((await pull(token)).body).toMatchObject({ records: [rec("x", 1, 11)], seq: 1 });
    expect((await pull(token, b)).body).toMatchObject({ records: [rec("x", 1, 33)], seq: 1 });
    expect((await pull(token, a)).body.records).toEqual([rec("x", 2, 44), rec("y", 1)]);
    // Naming the first vault is the same as naming none.
    expect((await pull(token, accountId)).body).toEqual((await pull(token)).body);
  });

  it("treats anyone else's vault as if it weren't there", async () => {
    const mine = await signup();
    const other = await signup();
    const id = newId();
    await make(mine.token, id);
    await push(mine.token, id, rec("x", 1));
    await push(mine.token, "", rec("x", 1));
    const before = [rows("records"), rows("vault_records"), rows("vaults"), rows("members")];
    for (const vault of [id, mine.accountId, newId(), "records", "' OR 1=1 --"]) {
      const at = encodeURIComponent(vault);
      for (const r of [await pull(other.token, at), await push(other.token, at, rec("x", 2, 99))]) expect(r).toEqual({ status: 404, body: { error: "unknown-vault" } });
    }
    for (const vault of [id, mine.accountId, newId()]) expect((await call("DELETE", `/vaults/${vault}`, undefined, other.token)).status).toBe(404);
    expect((await list(other.token)).body.vaults).toEqual([]);
    expect([rows("records"), rows("vault_records"), rows("vaults"), rows("members")]).toEqual(before);
    for (const path of [`/sync?since=0&vault=${id}`, "/vaults"]) expect((await call("GET", path)).status).toBe(401);
  });

  it("makes a vault once, under an id nobody has", async () => {
    const mine = await signup();
    const other = await signup();
    for (const bad of ["", "short", "x".repeat(23), "../../../../../../../..", 5, null]) expect((await make(mine.token, bad)).status).toBe(400);
    expect((await make(mine.token, newId(), { iv: "<b>", ct: "x" })).status).toBe(400);
    const id = newId();
    await make(mine.token, id, sealed(3));
    // The first answer got lost, so the device asks again.
    expect((await make(mine.token, id, sealed(9))).body.vaults).toEqual([expect.objectContaining({ id, keyWrap: sealed(3) })]);
    for (const taken of [id, mine.accountId, other.accountId]) expect(await make(other.token, taken)).toEqual({ status: 409, body: { error: "taken" } });
    for (let i = 1; i < LIMITS.vaults; i++) expect((await make(mine.token)).status).toBe(200);
    expect(await make(mine.token)).toEqual({ status: 409, body: { error: "too-many-vaults" } });
    expect((await make(other.token)).status).toBe(200);
  });

  it("deletes a vault with all that's in it, right after a passkey check only", async () => {
    const { token, pk, accountId } = await signup();
    const [gone, kept] = [newId(), newId()];
    for (const id of [gone, kept]) {
      await make(token, id);
      await push(token, id, rec("x", 1));
    }
    await push(token, "", rec("x", 1));
    vi.useFakeTimers({ now: Date.now() + DAY, toFake: ["Date"] });
    expect((await call("DELETE", `/vaults/${gone}`, undefined, token)).status).toBe(403);
    const fresh = (await login(pk)).body.token;
    // The first vault isn't one of these. It goes with the account.
    expect((await call("DELETE", `/vaults/${accountId}`, undefined, fresh)).status).toBe(404);
    expect((await call<{ vaults: VaultInfo[] }>("DELETE", `/vaults/${gone}`, undefined, fresh)).body.vaults.map((v) => v.id)).toEqual([kept]);
    expect((await pull(fresh, gone)).status).toBe(404);
    expect(rows("vault_records")).toHaveLength(1);
    expect((await pull(fresh)).body.records).toHaveLength(1);
  });

  it("deleting the account leaves nothing of any vault, and nothing of others is touched", async () => {
    const mine = await signup();
    const other = await signup();
    for (const { token } of [mine, other]) {
      const id = newId();
      await make(token, id);
      await push(token, id, rec("x", 1));
      await push(token, "", rec("x", 1));
    }
    const tables = ["accounts", "passkeys", "sessions", "records", "vaults", "members", "vault_records"];
    expect(tables.map((t) => rows(t).length)).toEqual(tables.map(() => 2));
    expect((await call("DELETE", "/account", undefined, mine.token)).status).toBe(200);
    expect(tables.map((t) => rows(t).length)).toEqual(tables.map(() => 1));
    expect(JSON.stringify(tables.map(rows))).not.toContain(mine.accountId);
  });

  it("changes nothing for an account from before", async () => {
    start(["0001_init.sql"]);
    const { token, pk, accountId } = await signup();
    await push(token, "", rec("a", 1), rec("b", 1));
    await push(token, "", rec("a", 2));
    const tables = ["accounts", "passkeys", "records", "sessions"];
    const [before, answer] = [tables.map(rows), await pull(token)];
    migrate(["0002_vaults.sql"]);
    expect(tables.map(rows)).toEqual(before);
    expect(await pull(token)).toEqual(answer);
    expect((await push(token, "", rec("a", 3))).body.accepted).toEqual(["a"]);
    expect((await login(pk)).body.accountId).toBe(accountId);
    expect((await make(token)).status).toBe(200);
    expect((await pull(token)).body.records).toHaveLength(2);
  });
});

/** One of the person's devices, with the first vault open. */
async function device(accountId: string, token: string, key: Uint8Array<ArrayBuffer>, cache = new MemoryCache()) {
  const api = {
    token,
    call: async (method: string, path: string, body?: unknown) => {
      const r = await call(method, path, body, token);
      if (r.status !== 200) throw new ApiError(r.status, r.body.error!);
      return r.body;
    },
  } as unknown as Api;
  await cache.writeMeta({ accountId, rpId: "localhost", keyWraps: {}, recoveryWrap: { iv: "", ct: "" }, seq: 0 });
  const first = await Vault.open(cache, accountId, key.slice());
  return { cache, first, vaults: new Vaults(api, cache, first), sync: () => syncOnce(api, cache, first) };
}

describe("on the device", () => {
  it("carries another vault to the person's other devices, and keeps it apart from the first", async () => {
    const { accountId, token } = await signup();
    const key = randomBytes(32);
    const [a, b] = [await device(accountId, token, key), await device(accountId, token, key)];
    const work = await a.vaults.create();
    await work.rename("工作保险箱");
    const item = await work.save(blankItem({ title: "deploy bot", secret: "only-in-work" }));
    await a.first.save(blankItem({ id: item.id, title: "mine", secret: "only-in-first" }));
    await Promise.all([a.vaults.sync(work), a.sync()]);

    expect(await b.vaults.known()).toEqual([]);
    const [info] = await b.vaults.refresh();
    const there = await b.vaults.open(info);
    await Promise.all([b.vaults.sync(there), b.sync()]);
    expect(there.name).toBe("工作保险箱");
    expect(there.items().map((i) => i.secret)).toEqual(["only-in-work"]);
    expect(b.first.items().map((i) => i.secret)).toEqual(["only-in-first"]);

    // Both replace the key before hearing from each other, and neither loses it.
    await work.save({ ...work.get(item.id)!, secret: "from-a" });
    await there.save({ ...there.get(item.id)!, secret: "from-b" });
    for (const [d, v] of [[a, work], [b, there], [a, work]] as const) await d.vaults.sync(v);
    for (const v of [work, there]) expect([v.get(item.id)!.secret, ...v.get(item.id)!.history.map((h) => h.secret)].sort()).toEqual(["from-a", "from-b", "only-in-work"]);

    // Opens from this device's copy without asking anyone.
    there.lock();
    expect((await b.vaults.open((await b.vaults.known())[0])).get(item.id)).toEqual(work.get(item.id));

    const seen = JSON.stringify([rows("vaults"), rows("members"), rows("vault_records"), rows("records"), b.cache, [...b.cache.map.values()], [...b.cache.other(info.id).map.values()]]);
    for (const s of ["工作", "deploy", "only-in", "from-a", "from-b"]) expect(seen).not.toContain(s);
  });

  it("forgets its copy once the vault is deleted elsewhere", async () => {
    const { accountId, token } = await signup();
    const key = randomBytes(32);
    const [a, b] = [await device(accountId, token, key), await device(accountId, token, key)];
    const work = await a.vaults.create();
    await work.save(blankItem({ secret: "s" }));
    await a.vaults.sync(work);
    const there = await b.vaults.open((await b.vaults.refresh())[0]);
    await b.vaults.sync(there);
    expect(b.cache.other(work.accountId).map.size).toBe(1);
    expect(await a.vaults.remove(work.accountId)).toEqual([]);
    await expect(b.vaults.sync(there)).rejects.toMatchObject({ status: 404 });
    expect(await b.vaults.refresh()).toEqual([]);
    expect(await b.cache.other(work.accountId).readMeta()).toBeNull();
    expect(b.cache.other(work.accountId).map.size).toBe(0);
    expect(await b.cache.readMeta()).toMatchObject({ accountId, vaults: [] });
  });

  it("opens only a key this account wrapped, for that vault and that turn of the key", async () => {
    const { accountId, token } = await signup();
    const me = await device(accountId, token, randomBytes(32));
    await me.vaults.create();
    await me.vaults.create();
    const [x, y] = await me.vaults.known();
    await expect(me.vaults.open({ ...x, keyWrap: y.keyWrap })).rejects.toThrow();
    await expect(me.vaults.open({ ...x, epoch: 2 })).rejects.toThrow();
    // A server that wants to read along can only wrap a key it knows under a key it knows.
    const planted = await wrapOtherKey(await importKey(randomBytes(32)), randomBytes(32), accountId, x.id, 1);
    await expect(me.vaults.open({ ...x, keyWrap: planted })).rejects.toThrow();
    await expect(me.vaults.open(x)).resolves.toBeTruthy();
  });

  it("won't take a record from one vault for another's", async () => {
    const { accountId, token } = await signup();
    const me = await device(accountId, token, randomBytes(32));
    const [x, y] = [await me.vaults.create(), await me.vaults.create()];
    const { id } = await x.save(blankItem({ secret: "s" }));
    const [r] = await me.cache.other(x.accountId).records();
    await y.applyRemote([r]);
    await me.first.applyRemote([r]);
    expect([x.get(id)?.secret, y.get(id), me.first.get(id)]).toEqual(["s", undefined, undefined]);
  });

  it("leaves with the first vault, unless it holds edits that never reached the server", async () => {
    const { accountId, token } = await signup();
    const me = await device(accountId, token, randomBytes(32));
    const work = await me.vaults.create();
    await work.save(blankItem({ secret: "only copy" }));
    const code = newRecoveryCode();
    const recoveryWrap = await wrapVaultKey(await recoveryWrappingKey(code, "other"), randomBytes(32), "other", "recovery");
    const other = new Account({ token: null, call: async () => ({ token: "t", accountId: "other", rpId: "localhost", recoveryWrap }) } as unknown as Api, me.cache);
    await expect(other.recover(code)).rejects.toThrow(UnsyncedError);
    await me.vaults.sync(work);
    await other.recover(code);
    expect(me.cache.other(work.accountId).map.size).toBe(0);
    expect((await me.cache.readMeta())!.vaults).toBeUndefined();
  });

  it("keeps the vaults apart in the extension's storage, and clears them together", async () => {
    const held: Record<string, unknown> = { "ks:lang": "zh" };
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (k: string | null) => (k === null ? { ...held } : k in held ? { [k]: held[k] } : {}),
          set: async (o: object) => void Object.assign(held, structuredClone(o)),
          remove: async (ks: string[]) => ks.forEach((k) => delete held[k]),
        },
      },
    });
    const first = new ChromeCache();
    const [a, b] = [newId(), newId()];
    const r = (n: number) => ({ ...rec("x", 1, n), dirty: 0 as const });
    await first.writeMeta({ accountId: "acct", rpId: "localhost", keyWraps: {}, recoveryWrap: sealed(), seq: 5 });
    await first.put([r(1)]);
    // The names an installed extension already uses.
    expect(Object.keys(held).sort()).toEqual(["ks:lang", "ks:meta", "ks:r:x"]);
    for (const [id, n] of [[a, 2], [b, 3]] as const) {
      await first.other(id).writeMeta({ seq: n });
      await first.other(id).put([r(n)]);
    }
    expect([await first.records(), await first.other(a).records(), await first.other(b).records()]).toEqual([[r(1)], [r(2)], [r(3)]]);
    await first.other(a).clear();
    expect([await first.other(a).readMeta(), await first.other(b).readMeta(), (await first.readMeta())?.seq]).toEqual([null, { seq: 3 }, 5]);
    await first.clear();
    expect(held).toEqual({ "ks:lang": "zh" });
    vi.unstubAllGlobals();
  });
});

// ---------- the format, for other apps to check theirs against ----------

interface Vectors {
  accountId: string;
  /** The key of the account's first vault. */
  firstKey: string;
  vault: { id: string; epoch: number; key: string; keyWrap: Sealed };
  records: (WireRecord & { doc: Doc })[];
}

const FILE = "tests/vectors/vaults.json";
const aad = (v: Vectors["vault"], r: Pick<WireRecord, "id" | "rev">) => `keysquirrel/v1/record/${v.id}/${r.id}/${r.rev}`;

/** Again only when the format changes on purpose: GEN_VECTORS=1 npx vitest run tests/vaults.test.ts */
async function generate(): Promise<Vectors> {
  const accountId = "Qm9iIHRoZSBTcXVpcnJlbA";
  const firstKey = Uint8Array.from({ length: 32 }, (_, i) => 255 - i * 3);
  const key = Uint8Array.from({ length: 32 }, (_, i) => i * 5 + 2);
  const id = "VGVhbSBvZiBzcXVpcnJlbA";
  const vault = { id, epoch: 1, key: toB64(key), keyWrap: await wrapOtherKey(await importKey(firstKey.slice()), key.slice(), accountId, id, 1) };
  const at = "2027-01-01T08:00:00.000Z";
  const docs: [Doc, number][] = [
    [{ type: "vault", id: "vault", updatedAt: at, name: "工作" }, 2],
    [blankItem({ id: "11111111-2222-4333-8444-555555555555", title: "部署机器人", secret: "example-secret", createdAt: at, updatedAt: at, issuedAt: "2027-01-01" }), 3],
    [{ type: "deleted", id: "gone", updatedAt: at }, 1],
  ];
  const records = [];
  for (const [doc, rev] of docs) records.push({ id: doc.id, rev, ...(await sealJson(await importKey(key.slice()), doc, aad(vault, { id: doc.id, rev }))), doc });
  return { accountId, firstKey: toB64(firstKey), vault, records };
}

async function opens(file: string) {
  const v = JSON.parse(readFileSync(file, "utf8")) as Vectors;
  const key = await unwrapOtherKey(await importKey(fromB64(v.firstKey)), v.vault.keyWrap, v.accountId, v.vault.id, v.vault.epoch);
  expect(toB64(key)).toBe(v.vault.key);
  for (const r of v.records) expect(await openJson(await importKey(key.slice()), r, aad(v.vault, r))).toEqual(r.doc);
  // And the way the app does it, from the encrypted copy.
  const cache = new MemoryCache();
  await cache.put(v.records.map(({ doc: _, ...r }) => ({ ...r, dirty: 0 })));
  return Vault.open(cache, v.vault.id, key);
}

it("still opens the published test vectors", async () => {
  if (process.env.GEN_VECTORS || !existsSync(FILE)) writeFileSync(FILE, JSON.stringify(await generate(), null, 2) + "\n");
  const vault = await opens(FILE);
  expect(vault.name).toBe("工作");
  expect(vault.items().map((i) => i.secret)).toEqual(["example-secret"]);
});

it("opens a vault made by the iPhone app", async () => {
  const vault = await opens("tests/vectors/from-swift-vaults.json");
  expect(vault.name).toBe("从 iPhone 建的");
  expect(vault.items()).toHaveLength(1);
});
