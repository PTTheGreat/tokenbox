/** The real server code against SQLite, with a passkey authenticator written out by hand. */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResponse, SignupOptions } from "../src/shared/protocol";
import worker from "../worker/index";

const RP = "localhost";
const ORIGIN = "http://localhost:5173";
const EXTENSION = "chrome-extension://khahlfjmocjpegfaobgfenkfjbkamdin";

// ---------- D1 on node:sqlite ----------

function d1(db: DatabaseSync) {
  const prepare = (sql: string) => {
    const make = (args: unknown[]) => {
      const run = () => {
        const st = db.prepare(sql);
        // D1's ?1 ?2 are positional by number.
        const params = args as never[];
        if (/^\s*(SELECT)|RETURNING/i.test(sql)) return { results: st.all(...params) as never[], meta: { changes: 0 } };
        return { results: [], meta: { changes: Number(st.run(...params).changes) } };
      };
      return { bind: (...a: unknown[]) => make(a), run: async () => run(), all: async () => run(), first: async () => run().results[0] ?? null, exec: run };
    };
    return make([]);
  };
  return {
    prepare,
    async batch(stmts: { exec(): unknown }[]) {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => s.exec());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

let env: Record<string, unknown>;
beforeEach(() => {
  vi.useRealTimers();
  const db = new DatabaseSync(":memory:");
  for (const m of ["0001_init", "0002_waitlist"]) db.exec(readFileSync(`migrations/${m}.sql`, "utf8"));
  const limit = { limit: async () => ({ success: true }) };
  env = { DB: d1(db), AUTH_LIMIT: limit, SYNC_LIMIT: limit, RP_ID: RP, ORIGINS: `${ORIGIN},${EXTENSION}` };
});

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const req = new Request(`http://localhost:5173/api${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await (worker.fetch as unknown as (r: Request, e: unknown) => Promise<Response>)(req, env);
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
}

// ---------- authenticator ----------

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest();
const u16 = (n: number) => Buffer.from([n >> 8, n & 255]);
const cborBytes = (b: Uint8Array) => Buffer.concat([b.length < 256 ? Buffer.from([0x58, b.length]) : Buffer.concat([Buffer.from([0x59]), u16(b.length)]), b]);
const cborText = (s: string) => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);

class Passkey {
  id = randomBytes(16);
  private key: KeyObject;
  private cose: Buffer;
  origin = ORIGIN;
  /** Set when the passkey is used inside another site's page. */
  topOrigin?: string;
  rp = RP;
  /** user present + verified, backed up */
  flags = 0x1d;
  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.key = privateKey;
    const { x, y } = publicKey.export({ format: "jwk" });
    this.cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21]), cborBytes(Buffer.from(x!, "base64url")), Buffer.from([0x22]), cborBytes(Buffer.from(y!, "base64url"))]);
  }
  private client = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: !!this.topOrigin, topOrigin: this.topOrigin }));
  create(challenge: string) {
    const auth = Buffer.concat([sha(this.rp), Buffer.from([this.flags | 0x40]), Buffer.alloc(4), Buffer.alloc(16), u16(this.id.length), this.id, this.cose]);
    const attestation = Buffer.concat([Buffer.from([0xa3]), cborText("fmt"), cborText("none"), cborText("attStmt"), Buffer.from([0xa0]), cborText("authData"), cborBytes(auth)]);
    const id = this.id.toString("base64url");
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: this.client("webauthn.create", challenge).toString("base64url"), attestationObject: attestation.toString("base64url"), transports: ["internal"] } };
  }
  get(challenge: string) {
    const auth = Buffer.concat([sha(this.rp), Buffer.from([this.flags]), Buffer.alloc(4)]);
    const client = this.client("webauthn.get", challenge);
    const id = this.id.toString("base64url");
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: client.toString("base64url"), authenticatorData: auth.toString("base64url"), signature: sign("sha256", Buffer.concat([auth, sha(client)]), this.key).toString("base64url") } };
  }
}

const DAY = 86_400_000;
const sealed = (n = 1) => ({ iv: "AAAAAAAAAAAAAAAA", ct: Buffer.alloc(24, n).toString("base64") });
const rec = (id: string, rev: number, n = rev) => ({ id, rev, ...sealed(n) });
const auth43 = () => randomBytes(32).toString("base64url");

async function signup(pk = new Passkey()) {
  const { body: o } = await call<SignupOptions>("POST", "/signup/options");
  const recoveryAuth = auth43();
  const r = await call<SessionResponse>("POST", "/signup", { accountId: o.accountId, response: pk.create(o.challenge), keyWrap: sealed(7), recoveryAuth, recoveryWrap: sealed(8) });
  return { pk, r, recoveryAuth, token: r.body.token, accountId: o.accountId };
}
async function login(pk: Passkey) {
  const { body } = await call<{ challenge: string }>("POST", "/login/options");
  return call<SessionResponse>("POST", "/login", { response: pk.get(body.challenge) });
}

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

describe("team waitlist", () => {
  it("keeps one row per email and updates it when asked again", async () => {
    expect((await call("POST", "/waitlist", { email: " Dev@Example.COM ", size: "6-20", today: "a shared doc", lang: "en" })).status).toBe(200);
    expect((await call("POST", "/waitlist", { email: "dev@example.com", size: "21-100" })).status).toBe(200);
    const rows = await (env.DB as ReturnType<typeof d1>).prepare("SELECT email, team_size, today, lang FROM waitlist").all();
    expect(rows.results).toEqual([{ email: "dev@example.com", team_size: "21-100", today: "", lang: "zh" }]);
  });

  it("refuses a bad email or team size", async () => {
    expect((await call("POST", "/waitlist", { email: "not-an-email", size: "2-5" })).status).toBe(400);
    expect((await call("POST", "/waitlist", { email: "a@b.co", size: "lots" })).status).toBe(400);
  });
});
