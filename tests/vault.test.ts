import { afterEach, describe, expect, it, vi } from "vitest";
import type { PullResponse, PushResponse, WireRecord } from "../src/shared/protocol";
import { ApiError, type Api } from "../src/core/api";
import { MemoryCache } from "../src/core/cache";
import { newRecoveryCode, passkeyWrappingKey, recoveryAuth, recoveryWrappingKey, unwrapVaultKey, wrapVaultKey } from "../src/core/crypto";
import { randomBytes } from "../src/core/encoding";
import { analyze } from "../src/core/health";
import { blankItem, complete, isUnnamed, merge, platformName, toDotenv, variables, type Doc, type Item } from "../src/core/items";
import { Account, UnsyncedError, openBackup } from "../src/core/session";
import { Syncer, syncOnce } from "../src/core/sync";
import { Vault } from "../src/core/vault";

const ACCOUNT = "acct";

/** Same acceptance rule as worker/sync.ts: a record must directly follow the revision held. */
class FakeServer {
  rows = new Map<string, WireRecord & { seq: number }>();
  seq = 0;
  dropNextReply = false;
  call = async (method: string, path: string, body?: { records: WireRecord[] }): Promise<PullResponse | PushResponse> => {
    if (method === "GET") {
      const since = Number(path.split("since=")[1]);
      const rows = [...this.rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
      const page = rows.slice(0, 3);
      return { records: page.map(({ seq: _, ...r }) => r), seq: page.at(-1)?.seq ?? since, more: rows.length > page.length };
    }
    const accepted: string[] = [];
    const conflicts: WireRecord[] = [];
    for (const r of body!.records) {
      const held = this.rows.get(r.id);
      if (r.rev === (held?.rev ?? 0) + 1) {
        this.rows.set(r.id, { ...r, seq: ++this.seq });
        accepted.push(r.id);
      } else if (held) conflicts.push({ id: held.id, rev: held.rev, iv: held.iv, ct: held.ct });
    }
    if (this.dropNextReply) {
      this.dropNextReply = false;
      throw new Error("connection lost");
    }
    return { accepted, conflicts };
  };
}

async function device(server: FakeServer, key: Uint8Array<ArrayBuffer>) {
  const cache = new MemoryCache();
  await cache.writeMeta({ accountId: ACCOUNT, rpId: "localhost", keyWraps: {}, recoveryWrap: { iv: "", ct: "" }, seq: 0 });
  const vault = await Vault.open(cache, ACCOUNT, key.slice());
  return { cache, vault, sync: () => syncOnce({ call: server.call } as unknown as Api, cache, vault) };
}

const tick = () => new Promise((r) => setTimeout(r, 3));

describe("vault", () => {
  it("writes nothing readable to the device or the server", async () => {
    const server = new FakeServer();
    const a = await device(server, randomBytes(32));
    await a.vault.save(blankItem({ title: "博客机器人", secret: "sk-proj-SUPERSECRET", provider: "openai", notes: "summaries" }));
    await a.sync();
    const seen = JSON.stringify([...a.cache.map.values(), ...server.rows.values()]);
    for (const s of ["博客", "SUPERSECRET", "openai", "summaries"]) expect(seen).not.toContain(s);
  });

  it("hides content length up to the padding block", async () => {
    const a = await device(new FakeServer(), randomBytes(32));
    const one = await a.vault.save(blankItem({ secret: "x", notes: "" }));
    const two = await a.vault.save(blankItem({ secret: "x".repeat(40), notes: "short note" }));
    expect(a.cache.map.get(one.id)!.ct.length).toBe(a.cache.map.get(two.id)!.ct.length);
  });

  it("reopens from the encrypted copy", async () => {
    const key = randomBytes(32);
    const a = await device(new FakeServer(), key);
    const it1 = await a.vault.save(blankItem({ secret: "s1" }));
    a.vault.lock();
    expect(() => a.vault.items()).toThrow("locked");
    expect((await Vault.open(a.cache, ACCOUNT, key)).get(it1.id)?.secret).toBe("s1");
  });

  it("ignores records that were swapped or relabelled", async () => {
    const key = randomBytes(32);
    const a = await device(new FakeServer(), key);
    const x = await a.vault.save(blankItem({ secret: "x" }));
    const y = await a.vault.save(blankItem({ secret: "y" }));
    const [rx, ry] = [a.cache.map.get(x.id)!, a.cache.map.get(y.id)!];
    a.cache.map.set(x.id, { ...ry, id: x.id });
    a.cache.map.set(y.id, { ...ry, rev: 7 });
    expect((await Vault.open(a.cache, ACCOUNT, key)).items()).toHaveLength(0);
    a.cache.map.set(x.id, rx);
    expect((await Vault.open(a.cache, "other-account", key)).items()).toHaveLength(0);
  });
});

describe("opening", () => {
  it("each passkey and the recovery code unwrap the same key, and only with the right secret", async () => {
    const key = randomBytes(32);
    const [prfA, prfB] = [randomBytes(32), randomBytes(32)];
    const wrapA = await wrapVaultKey(await passkeyWrappingKey(prfA, ACCOUNT), key, ACCOUNT, "passkey");
    expect(await unwrapVaultKey(await passkeyWrappingKey(prfA, ACCOUNT), wrapA, ACCOUNT, "passkey")).toEqual(key);
    await expect(passkeyWrappingKey(prfB, ACCOUNT).then((k) => unwrapVaultKey(k, wrapA, ACCOUNT, "passkey"))).rejects.toThrow();

    const code = newRecoveryCode();
    expect(code).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
    const wrapR = await wrapVaultKey(await recoveryWrappingKey(code, ACCOUNT), key, ACCOUNT, "recovery");
    const typed = code.toLowerCase().replaceAll("-", " ").replaceAll("o", "0");
    expect(await unwrapVaultKey(await recoveryWrappingKey(typed, ACCOUNT), wrapR, ACCOUNT, "recovery")).toEqual(key);
    expect(await recoveryAuth(typed)).toBe(await recoveryAuth(code));
    await expect(recoveryAuth("AAAA-BBBB")).rejects.toThrow("bad-recovery-code");
  });

  it("opens a backup with the recovery code alone", async () => {
    const key = randomBytes(32);
    const a = await device(new FakeServer(), key);
    const code = newRecoveryCode();
    const meta = (await a.cache.readMeta())!;
    await a.cache.writeMeta({ ...meta, recoveryWrap: await wrapVaultKey(await recoveryWrappingKey(code, ACCOUNT), key, ACCOUNT, "recovery") });
    await a.vault.save(blankItem({ title: "kept", secret: "s" }));
    const file = JSON.parse(JSON.stringify(await a.vault.backup()));
    await expect(openBackup(file, newRecoveryCode())).rejects.toThrow();
    const b = await device(new FakeServer(), randomBytes(32));
    expect(await b.vault.importFrom(await openBackup(file, code))).toEqual({ added: 1, updated: 0 });
    expect(await b.vault.importFrom(await openBackup(file, code))).toEqual({ added: 0, updated: 0 });
    expect(b.vault.items()[0].title).toBe("kept");
  });
});

describe("switching vaults on one device", () => {
  it("won't throw away edits that never reached the server", async () => {
    const mine = await device(new FakeServer(), randomBytes(32));
    const { id } = await mine.vault.save(blankItem({ secret: "only copy" }));
    const code = newRecoveryCode();
    const recoveryWrap = await wrapVaultKey(await recoveryWrappingKey(code, "other"), randomBytes(32), "other", "recovery");
    const api = { token: null, call: async () => ({ token: "t", accountId: "other", rpId: "localhost", recoveryWrap }) } as unknown as Api;
    const account = new Account(api, mine.cache);
    await expect(account.recover(code)).rejects.toThrow(UnsyncedError);
    expect(mine.cache.map.has(id)).toBe(true);

    await mine.sync();
    expect((await account.recover(code)).vault.accountId).toBe("other");
    expect(mine.cache.map.size).toBe(0);
  });
});

describe("staying signed in", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const open = async () => {
    const key = randomBytes(32);
    return { ...(await device(new FakeServer(), key)), key };
  };

  it("keeps the session on the device, readable only with the vault open", async () => {
    const { vault, cache, key } = await open();
    await vault.keepSession("TOKEN");
    expect(JSON.stringify(cache.meta)).not.toContain("TOKEN");
    expect(await vault.session()).toBe("TOKEN");
    expect(await (await Vault.open(cache, ACCOUNT, key)).session()).toBe("TOKEN");
    expect(await (await Vault.open(cache, ACCOUNT, randomBytes(32))).session()).toBeNull();
    vault.lock();
    expect(await vault.session()).toBeNull();
  });

  it("lasts 30 days from the last checked passkey", async () => {
    const { vault } = await open();
    const start = Date.now();
    await vault.keepSession("TOKEN");
    const on = (day: number) => vi.useFakeTimers({ now: start + day * 86_400_000, toFake: ["Date"] });
    on(29);
    expect(await vault.session()).toBe("TOKEN");
    on(31);
    expect(await vault.session()).toBeNull();
  });

  it("takes over a newer session from another window, and forgets one that was ended", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("navigator", { onLine: true });
    const { vault, cache } = await open();
    const good = new Set(["SECOND"]);
    const api = {
      token: "FIRST" as string | null,
      async call() {
        if (!good.has(this.token!)) throw new ApiError(401, "signed-out");
        return { records: [], seq: 0, more: false };
      },
    };
    const syncer = new Syncer(api as unknown as Api, cache, vault, () => {});
    await vault.keepSession("SECOND");
    await syncer.run();
    await vi.waitFor(() => expect(syncer.state).toBe("synced"));
    expect(api.token).toBe("SECOND");

    good.clear();
    await syncer.run();
    expect(syncer.state).toBe("signed-out");
    expect(cache.meta!.session).toBeUndefined();
    syncer.stop();
  });
});

describe("opening with a touch", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A browser whose passkeys answer with a fixed PRF output each, and a server that knows them all. */
  async function signedInDevice() {
    const { cache, vault } = await device(new FakeServer(), randomBytes(32));
    const rawKey = randomBytes(32);
    const passkeys = new Map([["aaaa", randomBytes(32)], ["bbbb", randomBytes(32)]]);
    const wrap = async (id: string) => wrapVaultKey(await passkeyWrappingKey(passkeys.get(id)!.slice(), ACCOUNT), rawKey, ACCOUNT, "passkey");
    vault.lock();
    await cache.writeMeta({ ...cache.meta!, keyWraps: { aaaa: await wrap("aaaa") } });
    await (await Vault.open(cache, ACCOUNT, rawKey)).keepSession("KEPT");

    const asked: PublicKeyCredentialRequestOptions[] = [];
    const browser = { answer: "aaaa" as string | null };
    vi.stubGlobal("window", { PublicKeyCredential: {} });
    vi.stubGlobal("PublicKeyCredential", {});
    vi.stubGlobal("navigator", {
      credentials: {
        async get({ publicKey }: { publicKey: PublicKeyCredentialRequestOptions }) {
          asked.push(publicKey);
          if (!browser.answer) throw new DOMException("no", "NotAllowedError");
          const first = passkeys.get(browser.answer)!.slice().buffer;
          return { id: browser.answer, rawId: new ArrayBuffer(3), type: "public-key", authenticatorAttachment: "platform", response: {}, getClientExtensionResults: () => ({ prf: { results: { first } } }) };
        },
      },
    });
    const calls: string[] = [];
    const sent: { path: string; body?: unknown; token: string | null }[] = [];
    const api: { token: string | null; removed: boolean; call(method: string, path: string, body?: unknown, keepalive?: boolean, token?: string | null): Promise<unknown> } = {
      token: null,
      removed: false,
      async call(_: string, path: string, body?: unknown, _keepalive = false, token: string | null = api.token) {
        calls.push(path);
        sent.push({ path, body, token });
        if (path === "/login" && api.removed) throw new ApiError(404, "unknown-passkey");
        if (path === "/login/options") return { challenge: "AAAA", rpId: "localhost" };
        if (path === "/login") return { token: "NEW", accountId: ACCOUNT, rpId: "localhost", keyWrap: await wrap(browser.answer!), recoveryWrap: { iv: "", ct: "" } };
        return {};
      },
    };
    return { cache, browser, asked, calls, sent, api, account: new Account(api as unknown as Api, cache) };
  }

  it("asks the server nothing first on a device that's signed in", async () => {
    const { account, asked, calls, api } = await signedInDevice();
    await account.prepare("open");
    const { vault, proof } = await account.signIn();
    expect(proof).toBeUndefined();
    expect(vault.items()).toEqual([]);
    expect(asked).toHaveLength(1);
    expect(asked[0].allowCredentials).toHaveLength(1);
    expect(api.token).toBe("KEPT");
    expect(calls).toEqual([]);
  });

  it("shows the server the same touch when its number was ready, and ends the old session", async () => {
    const { account, asked, calls, sent, api, cache } = await signedInDevice();
    await cache.writeMeta({ ...cache.meta!, session: { ...cache.meta!.session!, since: Date.now() - 86_400_000 } });
    await account.prepare("open");
    const { vault, proof } = await account.signIn();
    expect(asked).toHaveLength(1);
    expect(asked[0].allowCredentials).toHaveLength(1);
    expect(calls).toEqual(["/login/options"]);
    await account.prove(vault, proof!);
    expect(sent.slice(1)).toMatchObject([{ path: "/login", body: { renew: true }, token: "KEPT" }, { path: "/logout", token: "KEPT" }]);
    expect(api.token).toBe("NEW");
    expect(await vault.session()).toBe("NEW");
    expect(cache.meta!.session!.since).toBeGreaterThan(Date.now() - 5_000);
  });

  it("won't open again on a device whose passkey was removed elsewhere", async () => {
    const { account, api, cache } = await signedInDevice();
    await cache.writeMeta({ ...cache.meta!, session: { ...cache.meta!.session!, since: Date.now() - 86_400_000 } });
    await account.prepare("open");
    const { vault, proof } = await account.signIn();
    let told = 0;
    account.removed.add(() => void told++);
    api.removed = true;
    await account.prove(vault, proof!);
    expect(told).toBe(1);
    expect(cache.meta).toMatchObject({ keyWraps: {}, session: undefined });
  });

  it("takes a passkey it hasn't seen after the one it knows was turned down", async () => {
    const { account, asked, calls, browser, api, cache } = await signedInDevice();
    browser.answer = null;
    await expect(account.signIn()).rejects.toThrow("cancelled");
    await tick();
    browser.answer = "bbbb";
    await account.signIn();
    expect(asked[1].allowCredentials).toBeUndefined();
    expect(calls).toEqual(["/login/options", "/login"]);
    expect(api.token).toBe("NEW");
    expect(Object.keys(cache.meta!.keyWraps)).toEqual(["aaaa", "bbbb"]);
  });

  it("signs in with the server after the recovery code, when no passkey has opened it here yet", async () => {
    const { account, calls, cache } = await signedInDevice();
    await cache.writeMeta({ ...cache.meta!, keyWraps: {} });
    await account.prepare("open");
    expect(calls).toEqual(["/login/options"]);
    await account.signIn();
    expect(calls).toEqual(["/login/options", "/login"]);
  });
});

describe("sync", () => {
  async function pair() {
    const server = new FakeServer();
    const key = randomBytes(32);
    return { server, a: await device(server, key), b: await device(server, key) };
  }

  it("carries adds, edits, settings and deletions between devices", async () => {
    const { a, b } = await pair();
    const items = [];
    for (let i = 0; i < 8; i++) items.push(await a.vault.save(blankItem({ secret: `s${i}` })));
    await a.vault.saveSettings({ autoLockMinutes: 30 });
    await a.sync();
    await b.sync();
    expect(b.vault.items()).toHaveLength(8);
    expect(b.vault.settings.autoLockMinutes).toBe(30);

    await tick();
    await b.vault.save({ ...b.vault.get(items[0].id)!, title: "from b" });
    await b.vault.remove(items[1].id);
    await b.sync();
    await a.sync();
    expect(a.vault.get(items[0].id)!.title).toBe("from b");
    expect(a.vault.get(items[1].id)).toBeUndefined();
    expect(a.vault.pending + b.vault.pending).toBe(0);
  });

  it("never loses a key when both devices replace it offline", async () => {
    const { a, b } = await pair();
    const { id } = await a.vault.save(blankItem({ secret: "original" }));
    await a.sync();
    await b.sync();
    await tick();
    await a.vault.save({ ...a.vault.get(id)!, secret: "from-a" });
    await tick();
    await b.vault.save({ ...b.vault.get(id)!, secret: "from-b" });
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      expect(d.vault.get(id)!.secret).toBe("from-b");
      expect(d.vault.get(id)!.history.map((h) => h.secret).sort()).toEqual(["from-a", "original"]);
      expect(d.vault.pending).toBe(0);
    }
  });

  it("settles after a reply is lost on the way back", async () => {
    const { server, a, b } = await pair();
    const { id } = await a.vault.save(blankItem({ secret: "s", title: "one" }));
    server.dropNextReply = true;
    await expect(a.sync()).rejects.toThrow("connection lost");
    await tick();
    await a.vault.save({ ...a.vault.get(id)!, title: "two" });
    await a.sync();
    await b.sync();
    expect(b.vault.get(id)!.title).toBe("two");
    expect(a.vault.pending).toBe(0);
  });

  it("keeps an edit made while a push is in flight", async () => {
    const { server, a, b } = await pair();
    const { id } = await a.vault.save(blankItem({ secret: "s", title: "one" }));
    const call = server.call;
    server.call = async (m, p, body) => {
      const r = await call(m, p, body);
      server.call = call;
      await a.vault.save({ ...a.vault.get(id)!, title: "two" });
      return r;
    };
    await a.sync();
    await b.sync();
    expect(b.vault.get(id)!.title).toBe("two");
  });

  it("refuses to roll back to an older revision", async () => {
    const { server, a, b } = await pair();
    const { id } = await a.vault.save(blankItem({ secret: "s", title: "old" }));
    await a.sync();
    const old = { ...server.rows.get(id)! };
    await tick();
    await a.vault.save({ ...a.vault.get(id)!, title: "new" });
    await a.sync();
    await b.sync();
    await b.vault.applyRemote([old]);
    expect(b.vault.get(id)!.title).toBe("new");
  });

  it("shows another tab's edit after a refresh", async () => {
    const { a } = await pair();
    const tab = await Vault.open(a.cache, ACCOUNT, new Uint8Array(32));
    expect(tab.items()).toHaveLength(0);
    const key = randomBytes(32);
    const one = await device(new FakeServer(), key);
    const two = await Vault.open(one.cache, ACCOUNT, key);
    one.vault.onWrite = (ids) => void two.refresh(ids);
    const { id } = await one.vault.save(blankItem({ secret: "s" }));
    await two.refresh([]);
    expect(two.get(id)?.secret).toBe("s");
  });
});

describe("merge", () => {
  const at = (n: number, p: Partial<Item>) => blankItem({ id: "1", updatedAt: new Date(n).toISOString(), ...p });
  it("is the same in either order", () => {
    const x = at(1, { secret: "a", history: [{ secret: "0", replacedAt: new Date(0).toISOString() }] });
    const y = at(2, { secret: "b" });
    const both = [merge(x, y), merge(y, x)] as Item[];
    for (const m of both) expect([m.secret, m.history.map((h) => h.secret)]).toEqual(["b", ["a", "0"]]);
  });
});

describe("health", () => {
  it("flags duplicates, expiry and keys nobody will recognise", async () => {
    const now = Date.parse("2026-06-01T00:00:00Z");
    const issues = await analyze(
      [
        blankItem({ id: "1", secret: "dup", title: "x", issuedAt: "2026-05-01" }),
        blankItem({ id: "2", secret: "dup", title: "y", issuedAt: "2026-05-01", expiresAt: "2026-05-20" }),
        blankItem({ id: "3", secret: "z", title: "OpenAI", provider: "openai", issuedAt: "2025-01-01", expiresAt: "2026-06-05" }),
      ],
      now,
    );
    expect(issues.map((i) => `${i.itemId}:${i.kind}`).sort()).toEqual(["1:duplicate", "2:duplicate", "2:expired", "3:expiring", "3:old", "3:unnamed"]);
  });
});

describe("items", () => {
  it("fills in fields a record from an older app doesn't have", () => {
    const { service, env, url, ...old } = blankItem({ title: "博客", tags: ["工作"] });
    expect(complete(old as Doc)).toEqual({ ...old, service: "", env: "", url: "" });
  });

  it("turns a key into the variables its platform's docs use", () => {
    const names = (it: Partial<Item>) => variables(blankItem({ secret: "s", ...it })).map((v) => v.name);
    expect(names({ provider: "openrouter" })).toEqual(["OPENROUTER_API_KEY"]);
    expect(names({ provider: "openrouter", env: "BLOG_KEY" })).toEqual(["BLOG_KEY"]);
    expect(names({ service: "Scraping Bee" })).toEqual(["SCRAPING_BEE_API_KEY"]);
    expect(names({ service: "蜻蜓" })).toEqual(["API_KEY"]);
    expect(names({ provider: "aws", fields: [{ id: "f", label: "Access key", value: "AKIAIOSFODNN7EXAMPLE", secret: false }] })).toEqual(["AWS_SECRET_ACCESS_KEY", "AWS_ACCESS_KEY_ID"]);
    expect(names({ service: "Reddit", fields: [{ id: "f", label: "Client ID", value: "abc", secret: false }] })).toEqual(["REDDIT_API_KEY", "REDDIT_CLIENT_ID"]);
  });

  it("quotes values a shell would trip over", () => {
    expect(toDotenv([{ name: "A", value: "plain-1", label: "" }, { name: "B", value: "two words\n#x", label: "" }])).toBe('A=plain-1\nB="two words\\n#x"');
  });

  it("knows when a name says nothing", () => {
    expect(platformName({ provider: "", service: "OpenHub" })).toBe("OpenHub");
    expect(isUnnamed(blankItem({ provider: "openai", title: "OpenAI" }))).toBe(true);
    expect(isUnnamed(blankItem({ service: "OpenHub", title: "OpenHub" }))).toBe(true);
    expect(isUnnamed(blankItem({ provider: "openai", title: "博客机器人" }))).toBe(false);
  });
});
