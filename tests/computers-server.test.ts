/** What the server does for a computer whose agents may use some keys. */
import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS, type ComputerInfo, type ComputerKeys } from "../src/shared/protocol";
import { call, DAY, rows, sealed, signup, start } from "./server";

beforeEach(() => {
  vi.useRealTimers();
  start();
});

const token = () => randomBytes(32).toString("base64url");
const hash = (t: string) => createHash("sha256").update(t).digest("base64url");
const id = () => randomBytes(16).toString("base64url");
const add = (session: string, t = token(), computer = id()) => call<{ computers: ComputerInfo[] }>("POST", "/computers", { id: computer, tokenHash: hash(t), rev: 1, keys: sealed(1) }, session);
const own = (t: string, method = "GET") => call<ComputerKeys>(method, "/computer", undefined, undefined, { authorization: `Computer ${t}` });
const list = async (session: string) => (await call<{ computers: ComputerInfo[] }>("GET", "/computers", undefined, session)).body.computers;

describe("a connected computer", () => {
  it("gets its own keys, and the newest ones", async () => {
    const { token: session } = await signup();
    const [t, c] = [token(), id()];
    expect((await add(session, t, c)).body.computers).toMatchObject([{ id: c, rev: 1, lastUsedAt: null }]);
    expect((await own(t)).body).toEqual({ rev: 1, keys: sealed(1) });
    expect((await list(session))[0].lastUsedAt).toBeGreaterThan(Date.now() - 5000);

    expect((await call("PUT", `/computers/${c}`, { rev: 2, keys: sealed(2) }, session)).status).toBe(200);
    expect((await own(t)).body).toEqual({ rev: 2, keys: sealed(2) });
    for (const rev of [1, 2]) expect((await call("PUT", `/computers/${c}`, { rev, keys: sealed(9) }, session)).body.error).toBe("older");
    expect((await own(t)).body).toEqual({ rev: 2, keys: sealed(2) });
  });

  it("can do nothing else with what it signs in with", async () => {
    const { token: session, accountId } = await signup();
    const t = token();
    await add(session, t);
    for (const [method, path] of [["GET", "/sync"], ["GET", "/computers"], ["GET", "/passkeys"], ["GET", "/vaults"], ["DELETE", "/account"], ["POST", "/logout"]]) {
      expect((await call(method, path, undefined, t)).status, path).toBe(401);
      expect((await call(method, path, undefined, undefined, { authorization: `Computer ${t}` })).status, path).toBe(401);
    }
    // Nor is a session any good there.
    expect((await own(session)).status).toBe(401);
    expect(JSON.stringify(rows("computers"))).not.toContain(t);
    expect(rows("computers")).toMatchObject([{ account_id: accountId, token_hash: hash(t) }]);
  });

  it("is cut off at once, from either side, and with the account", async () => {
    const { token: session } = await signup();
    const [t, c] = [token(), id()];
    await add(session, t, c);
    expect((await call("DELETE", `/computers/${c}`, undefined, session)).body).toEqual({ computers: [] });
    expect((await own(t)).body.error).toBe("disconnected");
    expect((await call("PUT", `/computers/${c}`, { rev: 5, keys: sealed(1) }, session)).body.error).toBe("unknown-computer");

    const second = token();
    await add(session, second);
    expect((await own(second, "DELETE")).status).toBe(200);
    expect([await list(session), (await own(second)).status]).toEqual([[], 401]);

    const third = token();
    await add(session, third);
    expect((await call("DELETE", "/account", undefined, session)).status).toBe(200);
    expect([rows("computers"), (await own(third)).status]).toEqual([[], 401]);
  });

  it("belongs to one account", async () => {
    const [a, b] = [await signup(), await signup()];
    const [t, c] = [token(), id()];
    await add(a.token, t, c);
    expect(await list(b.token)).toEqual([]);
    expect((await call("PUT", `/computers/${c}`, { rev: 9, keys: sealed(9) }, b.token)).status).toBe(404);
    expect((await call("DELETE", `/computers/${c}`, undefined, b.token)).status).toBe(404);
    expect((await add(b.token, token(), c)).body.error).toBe("taken");
    expect((await add(b.token, t)).body.error).toBe("taken");
    expect((await own(t)).body).toEqual({ rev: 1, keys: sealed(1) });
  });

  it("turns away what isn't one", async () => {
    const { token: session } = await signup();
    const good = { id: id(), tokenHash: hash(token()), rev: 1, keys: sealed(1) };
    for (const change of [{ id: "short" }, { tokenHash: "x" }, { rev: 0 }, { rev: "1" }, { keys: null }, { keys: { iv: "!", ct: "!" } }, { keys: { iv: "AAAA", ct: "A".repeat(LIMITS.computerKeys + 4) } }])
      expect((await call("POST", "/computers", { ...good, ...change }, session)).status, JSON.stringify(change).slice(0, 40)).toBeGreaterThanOrEqual(400);
    expect((await call("POST", "/computers", good)).status).toBe(401);
    for (let i = 0; i < LIMITS.computers; i++) expect((await add(session)).status).toBe(200);
    expect((await add(session)).body.error).toBe("too-many-computers");
  });

  it("is noted as used at most once an hour", async () => {
    const { token: session } = await signup();
    const t = token();
    await add(session, t);
    await own(t);
    const first = (await list(session))[0].lastUsedAt!;
    vi.useFakeTimers({ now: first + 60_000, toFake: ["Date"] });
    await own(t);
    expect((await list(session))[0].lastUsedAt).toBe(first);
    vi.setSystemTime(first + DAY);
    await own(t);
    expect((await list(session))[0].lastUsedAt).toBe(first + DAY);
  });
});
