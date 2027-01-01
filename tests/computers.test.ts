/** Handing keys to a computer: only the one that asked can open the answer, and it stays up to date afterwards. */
import { describe, expect, it } from "vitest";
import { ApiError, type Api } from "../src/core/api";
import { bundle, changeComputer, connect, connected, disconnect, fitting, give, openBundle, platformOf, readAnswer, readRequest, requestHash, updateComputers, type Hello } from "../src/core/computers";
import { newPair, publicPart } from "../src/core/crypto";
import { randomBytes, toB64Url } from "../src/core/encoding";
import type { ComputerKeys, NewComputer } from "../src/shared/protocol";
import { MemoryCache } from "../src/core/cache";
import { blankItem } from "../src/core/items";
import { Vault } from "../src/core/vault";

const KEYS = ["first", "second", "third"].map((s) => `made-up-${s}-value`);

/** As much of the server as this needs. The real one is in computers-server.test.ts. */
function server() {
  const rows = new Map<string, NewComputer>();
  const sent: string[] = [];
  const call = async (method: string, path: string, body?: unknown) => {
    sent.push(JSON.stringify(body ?? ""));
    const id = path.split("/")[2];
    if (method === "POST") rows.set((body as NewComputer).id, body as NewComputer);
    if (method === "GET") return { computers: [...rows.values()].map(({ id, rev }) => ({ id, rev, createdAt: 0, lastUsedAt: null })) };
    if (method === "PUT") {
      const row = rows.get(id);
      if (!row) throw new ApiError(404, "unknown-computer");
      if (row.rev >= (body as ComputerKeys).rev) throw new ApiError(409, "older");
      Object.assign(row, body);
    }
    if (method === "DELETE" && !rows.delete(id)) throw new ApiError(404, "unknown-computer");
    return {};
  };
  return { rows, sent, api: { call } as unknown as Api };
}

async function setUp() {
  const cache = new MemoryCache();
  await cache.writeMeta({ accountId: "acct", rpId: "localhost", keyWraps: {}, recoveryWrap: { iv: "", ct: "" }, seq: 0 });
  const vault = await Vault.open(cache, "acct", randomBytes(32));
  const ids: string[] = [];
  for (const [i, secret] of KEYS.entries()) ids.push((await vault.save(blankItem({ title: `purpose ${i}`, secret, notes: "private note", createdAt: `2026-01-0${i + 1}T00:00:00.000Z` }))).id);
  const edit = (id: string, patch: object) => vault.save({ ...vault.get(id)!, ...patch });
  const s = server();
  const pair = await newPair();
  const request: Hello = { pub: toB64Url(await publicPart(pair)), port: 50123, state: "s".repeat(22), name: "laptop" };
  const join = async (items: string[]) => {
    const url = new URL(await connect(s.api, vault, request, "laptop", items));
    return { url, text: url.searchParams.get("answer")! };
  };
  return { vault, ids, edit, ...s, pair, request, join };
}

describe("connecting", () => {
  it("gives the tool what it needs, and the keys that were chosen", async () => {
    const { ids, pair, request, join, rows, sent } = await setUp();
    const { url, text } = await join([ids[0], ids[2]]);
    expect([url.hostname, url.port, url.pathname]).toEqual(["127.0.0.1", "50123", "/connected"]);
    const answer = await readAnswer(pair, request.state, text);
    const row = rows.get(answer.id)!;
    const { keys } = await openBundle(answer.key, answer.id, row);
    expect(keys.map((k) => k.title).sort()).toEqual(["purpose 0", "purpose 2"]);
    expect(JSON.stringify(keys)).not.toContain("private note");
    // Neither the server nor the browser's history can read any of it.
    for (const s of [...KEYS, "purpose", "laptop", answer.key, answer.token]) expect(sent.join() + url).not.toContain(s);
  });

  it("gives an answer nobody else can open", async () => {
    const { ids, pair, request, join } = await setUp();
    const { text } = await join(ids);
    await expect(readAnswer(await newPair(), request.state, text)).rejects.toThrow();
    await expect(readAnswer(pair, "t".repeat(22), text)).rejects.toThrow();
    await expect(readAnswer(pair, request.state, text.slice(0, -8) + "AAAAAAAA")).rejects.toThrow();
  });

  it("reads only requests the tool would make", async () => {
    const { request } = await setUp();
    expect(readRequest(requestHash(request))).toEqual(request);
    const bad: unknown[] = [{ port: 80 }, { port: 70000 }, { port: "50123@evil.example" }, { state: "short" }, { state: "a/b".repeat(10) }, { pub: "AAAA" }];
    for (const b of bad) expect(readRequest(requestHash({ ...request, ...(b as object) }))).toBeNull();
    const want = { what: "Firecrawl", why: "to fetch prices", who: "Claude Code" };
    expect(readRequest(requestHash({ ...request, want }))).toEqual({ ...request, want });
    expect(readRequest(requestHash({ id: "a".repeat(22), want }))).toEqual({ id: "a".repeat(22), want });
    expect(readRequest(requestHash({ id: "a".repeat(22), want: { ...want, what: " " } }))).toBeNull();
    expect(readRequest(requestHash({ id: "../sync", want }))).toBeNull();
    expect(readRequest(requestHash({ id: "a".repeat(22), want: { what: "a\u202e\n b".padEnd(500, "c"), why: "", who: "" } }))).toMatchObject({ want: { what: "a b".padEnd(80, "c") } });
    for (const hash of ["", "#get", "#connect=", "#connect=e30", "#connect=!!"]) expect(readRequest(hash)).toBeNull();
  });
});

describe("a set of keys", () => {
  it("can't be changed, renamed or passed off as another revision", async () => {
    const { ids, pair, request, join, rows } = await setUp();
    const { id, key } = await readAnswer(pair, request.state, (await join(ids)).text);
    const row = rows.get(id)!;
    await expect(openBundle(key, id, { ...row, rev: 2 })).rejects.toThrow();
    await expect(openBundle(key, "another", row)).rejects.toThrow();
    await expect(openBundle(key, id, { ...row, keys: { ...row.keys, ct: "AAAA" + row.keys.ct.slice(4) } })).rejects.toThrow();
  });

  it("has the favorite first, then the newest, and nothing archived", async () => {
    const { vault, ids, edit } = await setUp();
    await edit(ids[1], { favorite: true });
    await edit(ids[2], { archived: true });
    expect(bundle(vault, ids).keys.map((k) => k.id)).toEqual([ids[1], ids[0]]);
  });
});

describe("afterwards", () => {
  it("sends new keys when a chosen one changes, and only then", async () => {
    const { vault, ids, edit, pair, request, join, rows, api, sent } = await setUp();
    const { id, key } = await readAnswer(pair, request.state, (await join([ids[0]])).text);
    const before = sent.length;
    expect(await updateComputers(api, vault)).toBe(false);
    await edit(ids[1], { title: "not one of its keys" });
    expect(await updateComputers(api, vault)).toBe(false);
    expect(sent.length).toBe(before);
    await edit(ids[0], { title: "renamed" });
    expect(await updateComputers(api, vault)).toBe(true);
    expect(rows.get(id)!.rev).toBe(2);
    expect((await openBundle(key, id, rows.get(id)!)).keys[0].title).toBe("renamed");
    await vault.remove(ids[0]);
    await updateComputers(api, vault);
    expect((await openBundle(key, id, rows.get(id)!)).keys).toEqual([]);
  });

  it("goes past what another device has just sent", async () => {
    const { vault, ids, pair, request, join, rows, api } = await setUp();
    const { id, key } = await readAnswer(pair, request.state, (await join([ids[0]])).text);
    rows.get(id)!.rev = 7;
    await changeComputer(api, vault, vault.computers()[0], "desk", [ids[1]]);
    expect(rows.get(id)!.rev).toBe(8);
    expect((await openBundle(key, id, rows.get(id)!)).keys.map((k) => k.id)).toEqual([ids[1]]);
    expect(vault.computers()).toMatchObject([{ name: "desk", rev: 8 }]);
  });

  it("forgets a computer that has left, and one that's disconnected", async () => {
    const { vault, ids, join, rows, api } = await setUp();
    await join([ids[0]]);
    await join([ids[1]]);
    expect((await connected(api, vault)).length).toBe(2);
    const [one, two] = vault.computers();
    rows.delete(one.id);
    expect((await connected(api, vault)).map((c) => c.id)).toEqual([two.id]);
    await disconnect(api, vault, two.id);
    expect([vault.computers().length, rows.size]).toEqual([0, 0]);
  });

  it("gives one more key to a computer that asks, and says so even when it had it", async () => {
    const { vault, ids, pair, request, join, rows, api } = await setUp();
    const { id, key } = await readAnswer(pair, request.state, (await join([ids[0]])).text);
    await give(api, vault, id, ids[2]);
    expect((await openBundle(key, id, rows.get(id)!)).keys.map((k) => k.id)).toEqual([ids[2], ids[0]]);
    await give(api, vault, id, ids[2]);
    expect(rows.get(id)!.rev).toBe(3);
    rows.delete(id);
    await expect(give(api, vault, id, ids[1])).rejects.toThrow("unknown-computer");
    await expect(give(api, vault, "someone-else", ids[1])).rejects.toThrow("unknown-computer");
  });
});

describe("what an agent asks for", () => {
  const item = (title: string, provider: string, more = {}) => blankItem({ title, provider, secret: `x-${title}`, createdAt: "2026-01-01T00:00:00.000Z", ...more });
  const blog = item("blog summaries", "openai");
  const bot = item("support bot", "openai", { createdAt: "2026-02-01T00:00:00.000Z" });
  const prices = item("daily prices", "firecrawl");
  const own = item("intranet", "", { service: "Acme" });
  const titles = (what: string) => fitting([blog, bot, prices, own], what).map((i) => i.title);

  it("is found by platform, variable and purpose", () => {
    expect(titles("Firecrawl")).toEqual(["daily prices"]);
    expect(titles("FIRECRAWL_API_KEY")).toEqual(["daily prices"]);
    expect(titles("an OpenAI API key")).toEqual(["support bot", "blog summaries"]);
    expect(titles("blog summaries")).toEqual(["blog summaries"]);
    expect(titles("the key for blog summaries")).toEqual(["blog summaries"]);
    expect(titles("acme")).toEqual(["intranet"]);
    expect(titles("Stripe")).toEqual([]);
  });

  it("tells which platform a new key would be from", () => {
    expect([platformOf("Stripe secret key")?.id, platformOf("ANTHROPIC_API_KEY")?.id, platformOf("DeepSeek")?.id, platformOf("the weather service")?.id]).toEqual(["stripe", "anthropic", "deepseek", undefined]);
  });
});
