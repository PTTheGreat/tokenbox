/** Paying once on the iPhone: what the server believes, and what follows from it. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../src/core/api";
import { MemoryCache } from "../src/core/cache";
import { roomFor } from "../src/core/plan";
import { Account } from "../src/core/session";
import type { Plan } from "../src/shared/protocol";
import { APPLE_ROOT, readSigned, signer } from "../worker/apple";
import { shop, YEAR } from "./apple";
import { call, configure, DAY, rows, signup, start } from "./server";
import real from "./vectors/apple-chain.json";

const ours = vi.hoisted(() => ({ root: "" }));
// The server under test trusts our own App Store instead of Apple's. Everything else about the check is real.
vi.mock("../worker/apple", async (load) => {
  const real = await load<typeof import("../worker/apple")>();
  return { ...real, readSigned: (jws: unknown, root = ours.root) => real.readSigned(jws, root) };
});

let apple: Awaited<ReturnType<typeof shop>>;
beforeAll(async () => {
  apple = await shop();
  ours.root = apple.root;
});
beforeEach(() => {
  vi.useRealTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  start();
});

let n = 0;
const bought = (change: object = {}) => ({
  bundleId: "dev.keysquirrel.app",
  productId: "dev.keysquirrel.app.lifetime",
  type: "Non-Consumable",
  inAppOwnershipType: "PURCHASED",
  originalTransactionId: `20000000${++n}`,
  environment: "Production",
  ...change,
});
const claim = async (token: string, t: object) => call<Plan>("POST", "/purchase/apple", { signedTransaction: await apple.sign(t) }, token);
const plan = async (token: string) => (await call<Plan>("GET", "/plan", undefined, token)).body;
const notify = async (notificationType: string, t: object) =>
  call("POST", "/apple/notifications", { signedPayload: await apple.sign({ notificationType, data: { bundleId: "dev.keysquirrel.app", signedTransactionInfo: await apple.sign(t) } }) });

const LIFETIME = { plan: "lifetime", limit: null };
const UNLIMITED = { plan: "free", limit: null };
const open = (at = Date.now() - 1000) => configure({ SALE_STARTS: new Date(at).toISOString() });

describe("the plan", () => {
  it("limits nobody until the sale starts, and never those who were here before", async () => {
    const early = await signup();
    expect(await plan(early.token)).toEqual(UNLIMITED);
    const at = Date.now() + DAY;
    open(at);
    expect(await plan(early.token)).toEqual(UNLIMITED);
    vi.useFakeTimers({ now: at + 1000, toFake: ["Date"] });
    expect(await plan(early.token)).toEqual(LIFETIME);
    const late = await signup();
    expect(await plan(late.token)).toEqual({ plan: "free", limit: 20 });
    configure({ FREE_KEYS: "30" });
    expect(await plan(late.token)).toEqual({ plan: "free", limit: 30 });
    expect((await call("GET", "/plan")).status).toBe(401);
  });
});

describe("a purchase", () => {
  it("lifts the limit, and can be handed in again and again", async () => {
    open();
    const { token } = await signup();
    const t = bought();
    for (let i = 0; i < 3; i++) expect(await claim(token, t)).toEqual({ status: 200, body: LIFETIME });
    expect(await plan(token)).toEqual(LIFETIME);
    expect(rows("purchases")).toHaveLength(1);
    // Nothing that could be looked up at Apple.
    expect(JSON.stringify(rows("purchases"))).not.toContain(t.originalTransactionId);
  });

  it("opens one account at a time, and another once that one is gone", async () => {
    open();
    const [a, b] = [await signup(), await signup()];
    const t = bought();
    await claim(a.token, t);
    expect(await claim(b.token, t)).toEqual({ status: 409, body: { error: "purchase-elsewhere" } });
    expect(await plan(b.token)).toEqual({ plan: "free", limit: 20 });
    expect(await plan(a.token)).toEqual(LIFETIME);
    await call("DELETE", "/account", undefined, a.token);
    expect(rows("purchases")).toEqual([]);
    expect((await claim(b.token, t)).body).toEqual(LIFETIME);
  });

  it("ends with a refund, whichever of the two we hear of first", async () => {
    open();
    const { token } = await signup();
    const t = bought();
    await claim(token, t);
    expect((await notify("REFUND", { ...t, revocationDate: Date.now() })).status).toBe(200);
    expect(await plan(token)).toEqual({ plan: "free", limit: 20 });
    // The receipt from before the refund still looks fine.
    expect(await claim(token, t)).toEqual({ status: 410, body: { error: "refunded" } });
    await notify("REFUND_REVERSED", t);
    expect(await plan(token)).toEqual(LIFETIME);

    const early = bought();
    await notify("REFUND", early);
    expect((await claim(token, early)).status).toBe(410);
    expect((await claim(token, bought({ revocationDate: Date.now() }))).status).toBe(410);
  });

  it("stays refunded after the account is deleted", async () => {
    open();
    const [a, b] = [await signup(), await signup()];
    const t = bought();
    await claim(a.token, t);
    await notify("REFUND", t);
    await call("DELETE", "/account", undefined, a.token);
    expect(rows("purchases")).toEqual([expect.objectContaining({ account_id: null })]);
    expect((await claim(b.token, t)).status).toBe(410);
  });

  it("must be for this app and this product, and the person's own", async () => {
    open();
    const { token } = await signup();
    for (const wrong of [{ bundleId: "com.example" }, { productId: "dev.keysquirrel.app.other" }, { type: "Consumable" }, { inAppOwnershipType: "FAMILY_SHARED" }, { originalTransactionId: undefined }]) {
      expect(await claim(token, bought(wrong))).toEqual({ status: 400, body: { error: "bad-receipt" } });
    }
    expect((await claim(token, bought({ environment: "Sandbox" }))).status).toBe(200);
    expect(rows("purchases")).toEqual([expect.objectContaining({ source: "apple-sandbox" })]);
  });

  it("takes notifications it has no use for, and only from Apple", async () => {
    for (const type of ["TEST", "ONE_TIME_CHARGE", "CONSUMPTION_REQUEST"]) expect((await notify(type, bought())).status).toBe(200);
    expect(rows("purchases")).toEqual([]);
    const other = await shop();
    const forged = await other.sign({ notificationType: "REFUND", data: { signedTransactionInfo: await other.sign(bought()) } });
    for (const signedPayload of [forged, "a.b.c", "", undefined, 5]) expect((await call("POST", "/apple/notifications", { signedPayload })).status).toBe(400);
  });
});

describe("Apple's signature", () => {
  const good = { hello: "there" };
  const read = (jws: unknown, root = apple.root) => readSigned(jws, root).then((p) => p as object, (e: { code?: string }) => e.code);

  it("is accepted from Apple's root only", async () => {
    expect(await read(await apple.sign(good))).toMatchObject(good);
    expect(await read(await apple.sign(good), APPLE_ROOT)).toBe("bad-receipt");
    const other = await shop();
    expect(await read(await other.sign(good))).toBe("bad-receipt");
    // Someone else's certificates with the real root put on top.
    expect(await read(await other.sign(good, { chain: [other.chain[0], other.chain[1], apple.chain[2]] }))).toBe("bad-receipt");
    expect(await read(await other.sign(good, { chain: [other.chain[0], apple.chain[1], apple.chain[2]] }))).toBe("bad-receipt");
    // The real certificates, and a signature by another key.
    const stranger = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    expect(await read(await apple.sign(good, { key: stranger.privateKey }))).toBe("bad-receipt");
  });

  it("knows the certificates Apple really uses", async () => {
    const at = new Date(real.at * 1000);
    expect((await signer(real.x5c, at)).subject).toContain("Mac App Store and iTunes Store Receipt Signing");
    await expect(signer(real.x5c, new Date("2040-01-01"))).rejects.toThrow("chain");
    await expect(signer([real.x5c[1], real.x5c[1], real.x5c[2]], at)).rejects.toThrow("purpose");
    // Ours, under Apple's root.
    await expect(signer([...apple.chain.slice(0, 2).map((c) => Buffer.from(c.rawData).toString("base64")), real.x5c[2]], at)).rejects.toThrow("chain");
  });

  it("covers every byte", async () => {
    const jws = await apple.sign(good);
    const [head, , signature] = jws.split(".");
    const other = Buffer.from(JSON.stringify({ hello: "you", signedDate: Date.now() })).toString("base64url");
    expect(await read(`${head}.${other}.${signature}`)).toBe("bad-receipt");
    expect(await read(`${jws}.x`)).toBe("bad-receipt");
    for (const alg of ["none", "HS256", "RS256"]) expect(await read(await apple.sign(good, { alg }))).toBe("bad-receipt");
    expect(await read(await apple.sign(good, { chain: apple.chain.slice(0, 2) }))).toBe("bad-receipt");
  });

  it("needs certificates made for this, and valid on the day", async () => {
    const wrongLeaf = await shop({ leafMark: "1.2.3" });
    const wrongMiddle = await shop({ middleMark: "1.2.3" });
    for (const s of [wrongLeaf, wrongMiddle]) expect(await read(await s.sign(good), s.root)).toBe("bad-receipt");
    const old = await shop({ from: Date.now() - 3 * YEAR, to: Date.now() - YEAR });
    expect(await read(await old.sign(good), old.root)).toBe("bad-receipt");
    // Bought back then, handed in today.
    expect(await read(await old.sign({ ...good, signedDate: Date.now() - 2 * YEAR }), old.root)).toMatchObject(good);
    for (const signedDate of [undefined, "soon", null]) expect(await read(await apple.sign({ ...good, signedDate }))).toBe("bad-receipt");
  });
});

describe("on the device", () => {
  it("counts down only when the server says so, and remembers while offline", async () => {
    const { accountId, token } = await signup();
    let online = true;
    const api = {
      token,
      call: async (method: string, path: string, body?: unknown) => {
        if (!online) throw new TypeError("Failed to fetch");
        const r = await call(method, path, body, token);
        if (r.status !== 200) throw new ApiError(r.status, r.body.error!);
        return r.body;
      },
    } as unknown as Api;
    const cache = new MemoryCache();
    await cache.writeMeta({ accountId, rpId: "localhost", keyWraps: {}, recoveryWrap: { iv: "", ct: "" }, seq: 7 });
    const account = new Account(api, cache);

    expect(roomFor(await account.knownPlan(), 500)).toBe(Infinity);
    expect(roomFor(await account.plan(), 500)).toBe(Infinity);
    configure({ SALE_STARTS: new Date(Date.now() - DAY).toISOString() });
    expect(roomFor(await account.plan(), 18)).toBe(2);
    online = false;
    await expect(account.plan()).rejects.toThrow();
    expect([18, 20, 25].map((n) => roomFor({ plan: "free", limit: 20 }, n))).toEqual([2, 0, 0]);
    expect(await account.knownPlan()).toEqual({ plan: "free", limit: 20 });
    online = true;
    await claim(token, bought());
    expect(roomFor(await account.plan(), 500)).toBe(Infinity);
    expect(await cache.readMeta()).toMatchObject({ seq: 7, plan: LIFETIME });
  });
});
