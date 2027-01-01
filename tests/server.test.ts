/** The real server code. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResponse, SignupOptions } from "../src/shared/protocol";
import { auth43, call, DAY, EXTENSION, login, Passkey, rec, sealed, signup, start } from "./server";

beforeEach(() => {
  vi.useRealTimers();
  start();
});

describe("signing in", () => {
  it("signs up, then in, and hands back only this passkey's wrapped key", async () => {
    const { pk, r, accountId } = await signup();
    expect(r.status).toBe(200);
    const again = await login(pk);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ accountId, keyWrap: sealed(7), recoveryWrap: sealed(8) });
  });

  it("refuses a replayed, foreign, stale or invented challenge", async () => {
    const { pk } = await signup();
    const { body } = await call<{ challenge: string }>("POST", "/login/options");
    const response = pk.get(body.challenge);
    expect((await call("POST", "/login", { response })).status).toBe(200);
    expect((await call("POST", "/login", { response })).status).toBe(401);
    const { body: other } = await call<SignupOptions>("POST", "/signup/options");
    expect((await call("POST", "/login", { response: pk.get(other.challenge) })).status).toBe(401);
    expect((await call("POST", "/login", { response: pk.get(auth43()) })).status).toBe(401);
    const { body: old } = await call<{ challenge: string }>("POST", "/login/options");
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
    expect((await call("POST", "/login", { response: pk.get(old.challenge) })).status).toBe(401);
  });

  it("lets the extension's card ask inside any page, and never the website", async () => {
    const { pk } = await signup();
    pk.topOrigin = "https://openrouter.ai";
    expect((await login(pk)).status).toBe(401);
    pk.origin = EXTENSION;
    expect((await login(pk)).status).toBe(200);
    pk.origin = "chrome-extension://someoneelsesextensionidaaaaaaaaaa";
    expect((await login(pk)).status).toBe(401);
  });

  it("refuses another site's origin, another domain, no user check, and someone else's key", async () => {
    const { pk } = await signup();
    for (const change of [{ origin: "https://keysquirre1.example" }, { rp: "keysquirre1.example" }, { flags: 0x19 }]) {
      const before = { origin: pk.origin, rp: pk.rp, flags: pk.flags };
      Object.assign(pk, change);
      expect((await login(pk)).status).toBe(401);
      Object.assign(pk, before);
    }
    const forged = new Passkey();
    forged.id = pk.id;
    expect((await login(forged)).status).toBe(401);
    expect((await login(new Passkey())).body.error).toBe("unknown-passkey");
    expect((await login(pk)).status).toBe(200);
  });

  it("opens with the recovery code's proof and nothing else", async () => {
    const { recoveryAuth, accountId } = await signup();
    expect((await call("POST", "/recover", { recoveryAuth: auth43() })).status).toBe(404);
    const ok = await call<SessionResponse>("POST", "/recover", { recoveryAuth });
    expect(ok.body).toMatchObject({ accountId, recoveryWrap: sealed(8) });
    expect(ok.body.keyWrap).toBeUndefined();
  });

  it("turns away other websites and missing or expired sessions", async () => {
    const { token } = await signup();
    expect((await call("GET", "/sync?since=0", undefined, token, { origin: "https://evil.example" })).status).toBe(403);
    expect((await call("GET", "/sync?since=0")).status).toBe(401);
    expect((await call("GET", "/sync?since=0", undefined, auth43())).status).toBe(401);
    expect((await call("GET", "/sync?since=0", undefined, token)).status).toBe(200);
    vi.useFakeTimers({ now: Date.now() + 31 * DAY, toFake: ["Date"] });
    expect((await call("GET", "/sync?since=0", undefined, token)).status).toBe(401);
  });

  it("stays signed in for 30 days after a passkey was checked, and nothing else extends it", async () => {
    const start = Date.now();
    const { token, pk } = await signup();
    const works = async (t: string) => (await call("GET", "/sync?since=0", undefined, t)).status === 200;
    const later = (days: number) => vi.useFakeTimers({ now: start + days * DAY, toFake: ["Date"] });
    later(25);
    expect(await works(token)).toBe(true);
    const { body } = await call<{ challenge: string }>("POST", "/login/options");
    const renewed = await call<SessionResponse>("POST", "/login", { response: pk.get(body.challenge), renew: true });
    later(31);
    expect(await works(token)).toBe(false);
    expect(await works(renewed.body.token)).toBe(true);
    later(56);
    expect(await works(renewed.body.token)).toBe(false);
  });

  it("can't change the ways in with a session that was only renewed", async () => {
    const { pk } = await signup();
    const { body } = await call<{ challenge: string }>("POST", "/login/options");
    const { body: s } = await call<SessionResponse>("POST", "/login", { response: pk.get(body.challenge), renew: true });
    expect((await call("GET", "/sync?since=0", undefined, s.token)).status).toBe(200);
    for (const r of [await call("POST", "/passkeys/new", {}, s.token), await call("DELETE", "/account", undefined, s.token)]) expect(r.body.error).toBe("verify-again");
  });
});

describe("changing the ways in", () => {
  const addTo = async (token: string, pk: Passkey) => {
    const o = await call<{ challenge: string }>("POST", "/passkeys/new", {}, token);
    return o.status === 200 ? call<{ passkeys: unknown[] }>("POST", "/passkeys", { response: pk.create(o.body.challenge), keyWrap: sealed(9) }, token) : o;
  };

  it("adds a passkey that opens the same vault with its own wrapped key", async () => {
    const { token, accountId } = await signup();
    const second = new Passkey();
    expect((await addTo(token, second)).status).toBe(200);
    expect((await login(second)).body).toMatchObject({ accountId, keyWrap: sealed(9) });
  });

  it("needs a passkey check from the last five minutes", async () => {
    const { token, pk } = await signup();
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000, toFake: ["Date"] });
    for (const r of [
      await addTo(token, new Passkey()),
      await call("DELETE", `/passkeys/${pk.id.toString("base64url")}`, undefined, token),
      await call("PUT", "/recovery", { recoveryAuth: auth43(), recoveryWrap: sealed() }, token),
      await call("DELETE", "/account", undefined, token),
    ]) {
      expect([r.status, r.body.error]).toEqual([403, "verify-again"]);
    }
    expect((await call("GET", "/sync?since=0", undefined, token)).status).toBe(200);
  });

  it("won't let one account's challenge or session touch another's passkeys", async () => {
    const a = await signup();
    const b = await signup();
    const o = await call<{ challenge: string }>("POST", "/passkeys/new", {}, a.token);
    const stolen = await call("POST", "/passkeys", { response: new Passkey().create(o.body.challenge), keyWrap: sealed() }, b.token);
    expect(stolen.status).toBe(400);
    await addTo(b.token, new Passkey());
    expect((await call("DELETE", `/passkeys/${b.pk.id.toString("base64url")}`, undefined, a.token)).status).toBe(409);
    expect((await login(b.pk)).status).toBe(200);
  });

  it("keeps the last passkey, and removing one signs other sessions out", async () => {
    const { token, pk } = await signup();
    const id = pk.id.toString("base64url");
    expect((await call("DELETE", `/passkeys/${id}`, undefined, token)).body.error).toBe("last-passkey");
    const second = new Passkey();
    await addTo(token, second);
    const mine = (await login(second)).body.token;
    expect((await call("DELETE", `/passkeys/${id}`, undefined, mine)).status).toBe(200);
    expect((await call("GET", "/sync?since=0", undefined, token)).status).toBe(401);
    expect((await call("GET", "/sync?since=0", undefined, mine)).status).toBe(200);
    expect((await login(pk)).status).toBe(404);
  });

  it("replacing the recovery code retires the old one", async () => {
    const { token, recoveryAuth } = await signup();
    const fresh = auth43();
    await call("PUT", "/recovery", { recoveryAuth: fresh, recoveryWrap: sealed(5) }, token);
    expect((await call("POST", "/recover", { recoveryAuth })).status).toBe(404);
    expect((await call("POST", "/recover", { recoveryAuth: fresh })).status).toBe(200);
  });
});

describe("sync", () => {
  it("accepts only the next revision and returns the current one otherwise", async () => {
    const { token } = await signup();
    const push = (...records: unknown[]) => call<{ accepted: string[]; conflicts: unknown[] }>("POST", "/sync", { records }, token);
    expect((await push(rec("a", 1), rec("b", 1))).body.accepted).toEqual(["a", "b"]);
    expect((await push(rec("a", 2))).body.accepted).toEqual(["a"]);
    expect((await push(rec("a", 2, 99), rec("b", 2))).body).toEqual({ accepted: ["b"], conflicts: [rec("a", 2)] });
    expect((await push(rec("a", 9))).body.accepted).toEqual([]);
    const all = await call<{ records: { id: string }[]; seq: number }>("GET", "/sync?since=0", undefined, token);
    expect(all.body.records.map((r) => r.id)).toEqual(["a", "b"]);
    expect((await call<{ records: unknown[] }>("GET", `/sync?since=${all.body.seq}`, undefined, token)).body.records).toEqual([]);
  });

  it("keeps accounts apart, even with the same record ids", async () => {
    const a = await signup();
    const b = await signup();
    await call("POST", "/sync", { records: [rec("x", 1, 11)] }, a.token);
    await call("POST", "/sync", { records: [rec("x", 1, 22)] }, b.token);
    expect((await call("GET", "/sync?since=0", undefined, a.token)).body.records).toEqual([rec("x", 1, 11)]);
    expect((await call("GET", "/sync?since=0", undefined, b.token)).body.records).toEqual([rec("x", 1, 22)]);
  });

  it("refuses malformed, oversized and duplicate records", async () => {
    const { token } = await signup();
    const push = async (records: unknown) => (await call("POST", "/sync", { records }, token)).status;
    for (const bad of [[], "x", [{ id: "a" }], [rec("../a", 1)], [rec("a", 0)], [rec("a", 1.5)], [rec("a", 1), rec("a", 1)], [{ id: "a", rev: 1, iv: "<b>", ct: "x" }]]) {
      expect([400, 413]).toContain(await push(bad));
    }
    expect(await push([{ ...rec("a", 1), ct: "A".repeat(64 * 1024 + 4) }])).toBe(413);
  });

  it("deleting the account removes everything", async () => {
    const { token, pk } = await signup();
    await call("POST", "/sync", { records: [rec("a", 1)] }, token);
    expect((await call("DELETE", "/account", undefined, token)).status).toBe(200);
    expect((await login(pk)).status).toBe(404);
    expect((await call("GET", "/sync?since=0", undefined, token)).status).toBe(401);
  });
});
