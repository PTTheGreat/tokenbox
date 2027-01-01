/** For tests: the real server code against SQLite, with a passkey authenticator written out by hand. */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { SessionResponse, SignupOptions } from "../src/shared/protocol";
import worker from "../worker/index";

const RP = "localhost";
const ORIGIN = "http://localhost:5173";
export const EXTENSION = "chrome-extension://khahlfjmocjpegfaobgfenkfjbkamdin";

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
let db: DatabaseSync;

const MIGRATIONS = readdirSync("migrations").sort();

/** Change the database the way a release does, file by file. */
export const migrate = (files = MIGRATIONS) => files.forEach((f) => db.exec(readFileSync(`migrations/${f}`, "utf8")));

/** An empty server. */
export function start(files = MIGRATIONS) {
  db = new DatabaseSync(":memory:");
  migrate(files);
  const limit = { limit: async () => ({ success: true }) };
  env = { DB: d1(db), AUTH_LIMIT: limit, SYNC_LIMIT: limit, RP_ID: RP, ORIGINS: `${ORIGIN},${EXTENSION}`, SALE_STARTS: "", FREE_KEYS: "20" };
}

export const configure = (change: Record<string, string>) => void Object.assign(env, change);

/** What the database really holds. */
export const rows = (table: string) => db.prepare(`SELECT * FROM ${table}`).all();

export async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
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

export class Passkey {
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

export const DAY = 86_400_000;
export const sealed = (n = 1) => ({ iv: "AAAAAAAAAAAAAAAA", ct: Buffer.alloc(24, n).toString("base64") });
export const rec = (id: string, rev: number, n = rev) => ({ id, rev, ...sealed(n) });
export const auth43 = () => randomBytes(32).toString("base64url");

export async function signup(pk = new Passkey()) {
  const { body: o } = await call<SignupOptions>("POST", "/signup/options");
  const recoveryAuth = auth43();
  const r = await call<SessionResponse>("POST", "/signup", { accountId: o.accountId, response: pk.create(o.challenge), keyWrap: sealed(7), recoveryAuth, recoveryWrap: sealed(8) });
  return { pk, r, recoveryAuth, token: r.body.token, accountId: o.accountId };
}
export async function login(pk: Passkey) {
  const { body } = await call<{ challenge: string }>("POST", "/login/options");
  return call<SessionResponse>("POST", "/login", { response: pk.get(body.challenge) });
}
