/**
 * Cross-platform test vectors for the iOS app. The Swift core must open everything in
 * ios/TokenBoxCore/Tests/TokenBoxCoreTests/Resources/vectors.json, and this test makes sure the
 * TypeScript core still does too, so a format change on either side fails loudly.
 *
 * Regenerate (only when the format changes on purpose): GEN_IOS_VECTORS=1 npx vitest run tests/ios-vectors.test.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Sealed, WireRecord } from "../src/shared/protocol";
import { MemoryCache } from "../src/core/cache";
import {
  importKey,
  openJson,
  passkeyWrappingKey,
  recoveryAuth,
  recoveryWrappingKey,
  sealJson,
  unwrapVaultKey,
  wrapVaultKey,
} from "../src/core/crypto";
import { fromB64, toB64 } from "../src/core/encoding";
import { blankItem, complete, isUnnamed, merge, platformName, toDotenv, variables, type Doc, type Item, type Variable } from "../src/core/items";
import { PROVIDERS, RULES, detectKey } from "../src/core/providers";
import { byRecent, matches } from "../src/core/find";
import { Vault } from "../src/core/vault";

const FILE = join(__dirname, "../ios/TokenBoxCore/Tests/TokenBoxCoreTests/Resources/vectors.json");
const FROM_SWIFT = join(__dirname, "../ios/TokenBoxCore/Tests/TokenBoxCoreTests/Resources/from-swift.json");
const PROVIDERS_FILE = join(__dirname, "../ios/TokenBoxCore/Sources/TokenBoxCore/Resources/providers.json");

interface Vectors {
  accountId: string;
  prf: string;
  vaultKey: string;
  keyWrap: Sealed;
  recoveryCode: string;
  /** Same code typed sloppily: lower case, 0 for O, 1 for I, spaces. */
  recoveryCodeTyped: string;
  recoveryAuth: string;
  recoveryWrap: Sealed;
  records: (WireRecord & { doc: Doc })[];
  merge: { a: Doc; b: Doc; merged: Doc };
  detect: { secret: string; providers: string[]; prefix: string }[];
  /** Display and export helpers, which must give the same answers on both sides. */
  names: { item: Item; platformName: string; isUnnamed: boolean; variables: Variable[]; dotenv: string }[];
  /** A record from before service/env/url existed, and what complete() makes of it. */
  legacy: { doc: Doc; completed: Doc };
  /** Search and ordering, as in src/core/find.ts. */
  find: { items: Item[]; queries: { q: string; ids: string[] }[]; used: Record<string, number>; recent: string[] };
}

const aad = (accountId: string, id: string, rev: number) => `keysquirrel/v1/record/${accountId}/${id}/${rev}`;

const T = { createdAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z", id: "n" };

function namedSamples(): Item[] {
  return [
    blankItem({ ...T, provider: "openai", title: "OpenAI", secret: "sk-proj-abc" }),
    blankItem({ ...T, provider: "openai", title: "blog summaries", secret: "sk-proj-abc", env: "BLOG_OPENAI_KEY" }),
    blankItem({ ...T, provider: "", service: "My Crawler", title: "", secret: "abc def#1" }),
    blankItem({ ...T, provider: "", service: "", title: "x", secret: "plain" }),
    blankItem({ ...T, provider: "aws", title: "deploy bot", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", fields: [{ id: "a", label: "Access key ID", value: "AKIAIOSFODNN7EXAMPLE", secret: false }, { id: "b", label: "Region", value: "us-east-1", secret: false }, { id: "c", label: "", value: "", secret: false }] }),
    blankItem({ ...T, provider: "aws", title: "AWS", secret: "AKIAIOSFODNN7EXAMPLE", env: "" }),
    blankItem({ ...T, provider: "", service: "Ünïcode 服务", title: "", secret: 'a"b' }),
  ];
}

function findSamples(): Vectors["find"] {
  const items = namedSamples().map((it, i) => ({ ...it, id: `f${i}`, updatedAt: `2026-12-0${i + 1}T00:00:00.000Z`, tags: i % 2 ? ["工作"] : ["个人"] }));
  const used = { f1: Date.parse("2026-12-20T00:00:00.000Z"), f4: Date.parse("2026-12-10T00:00:00.000Z") };
  const queries = ["openai", "工作", "abc", "Region us-east", "BLOG_OPENAI", "mple", "akia", "服务", "deploy bot", "nothing-here"].map((q) => ({
    q,
    ids: items.filter((it) => matches(it, q.toLowerCase())).map((it) => it.id),
  }));
  return { items, queries, used, recent: byRecent(items, used).map((it) => it.id) };
}

async function generate(): Promise<Vectors> {
  const accountId = "Qm9iIHRoZSBTcXVpcnJlbA";
  const prf = Uint8Array.from({ length: 32 }, (_, i) => i * 7 + 1);
  const vaultKey = Uint8Array.from({ length: 32 }, (_, i) => 255 - i * 3);
  const recoveryCode = "ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567";
  const key = await importKey(vaultKey.slice());

  const item = blankItem({
    id: "11111111-2222-4333-8444-555555555555",
    title: "博客机器人",
    provider: "openai",
    secret: "sk-proj-AAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    tags: ["work"],
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-02T08:00:00.000Z",
    issuedAt: "2026-12-01",
    fields: [{ id: "f1", label: "Org ID", value: "org-123", secret: false }],
    history: [{ secret: "sk-old", replacedAt: "2026-12-02T08:00:00.000Z" }],
  });
  // A field this version doesn't know about must survive a round trip through the app.
  const future = { ...item, id: "future", futureField: { nested: [1, 2, 3] } } as unknown as Doc;
  const tomb: Doc = { type: "deleted", id: "gone", updatedAt: "2026-12-03T00:00:00.000Z" };
  const settings: Doc = { type: "settings", id: "settings", updatedAt: "2026-12-03T00:00:00.000Z", autoLockMinutes: 5, clipboardSeconds: 60 };

  const records = [];
  for (const [doc, rev] of [
    [item, 3],
    [future, 1],
    [tomb, 2],
    [settings, 1],
  ] as const) {
    records.push({ id: doc.id, rev, ...(await sealJson(key, doc, aad(accountId, doc.id, rev))), doc });
  }

  const a = { ...item, secret: "sk-a", updatedAt: "2026-12-05T00:00:00.000Z", history: [] } satisfies Item;
  const b = { ...item, secret: "sk-b", title: "other", updatedAt: "2026-12-04T00:00:00.000Z", history: [{ secret: "sk-z", replacedAt: "2026-11-01T00:00:00.000Z" }] } satisfies Item;

  const legacy = { type: "item", id: "old", provider: "openai", title: "old one", secret: "sk-old-1", purpose: "kept as is", tags: [], createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", history: [] } as unknown as Doc;
  const samples = ["sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123", "sk-proj-abcdefghijklmnopqrstuvwxyz", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "sk-0123456789abcdef0123456789abcdef", "just-a-password", "short"];

  return {
    accountId,
    prf: toB64(prf),
    vaultKey: toB64(vaultKey),
    keyWrap: await wrapVaultKey(await passkeyWrappingKey(prf.slice(), accountId), vaultKey.slice(), accountId, "passkey"),
    recoveryCode,
    recoveryCodeTyped: " abcd efgh ijkl mnop qrst uvwx yz23 4567 ".replace(/o/g, "0").replace(/i/g, "1"),
    recoveryAuth: await recoveryAuth(recoveryCode),
    recoveryWrap: await wrapVaultKey(await recoveryWrappingKey(recoveryCode, accountId), vaultKey.slice(), accountId, "recovery"),
    records,
    merge: { a, b, merged: merge(a, b) },
    detect: samples.map((secret) => ({ secret, ...detectKey(secret) })),
    names: namedSamples().map((item) => ({ item, platformName: platformName(item), isUnnamed: isUnnamed(item), variables: variables(item), dotenv: toDotenv(variables(item)) })),
    legacy: { doc: legacy, completed: complete(legacy) },
    find: findSamples(),
  };
}

describe("iOS test vectors", () => {
  it("are present (or regenerated on request)", async () => {
    if (process.env.GEN_IOS_VECTORS || !existsSync(FILE)) {
      mkdirSync(dirname(FILE), { recursive: true });
      writeFileSync(FILE, JSON.stringify(await generate(), null, 2) + "\n");
    }
    mkdirSync(dirname(PROVIDERS_FILE), { recursive: true });
    const rules = RULES.map((r) => ({ re: r.re.source, flags: r.re.flags, providers: r.providers, prefix: r.prefix?.source }));
    const providers = JSON.stringify({ providers: PROVIDERS, rules }, null, 2) + "\n";
    if (!existsSync(PROVIDERS_FILE) || readFileSync(PROVIDERS_FILE, "utf8") !== providers) writeFileSync(PROVIDERS_FILE, providers);
  });

  it("still open with the TypeScript core", async () => {
    const v = JSON.parse(readFileSync(FILE, "utf8")) as Vectors;
    const fromPasskey = await unwrapVaultKey(await passkeyWrappingKey(fromB64(v.prf), v.accountId), v.keyWrap, v.accountId, "passkey");
    expect(toB64(fromPasskey)).toBe(v.vaultKey);
    expect(await recoveryAuth(v.recoveryCodeTyped)).toBe(v.recoveryAuth);
    const fromRecovery = await unwrapVaultKey(await recoveryWrappingKey(v.recoveryCodeTyped, v.accountId), v.recoveryWrap, v.accountId, "recovery");
    expect(toB64(fromRecovery)).toBe(v.vaultKey);

    const key = await importKey(fromB64(v.vaultKey));
    for (const r of v.records) expect(await openJson(key, r, aad(v.accountId, r.id, r.rev))).toEqual(r.doc);

    const cache = new MemoryCache();
    await cache.put(v.records.map(({ doc: _, ...r }) => ({ ...r, dirty: 0 as const })));
    const vault = await Vault.open(cache, v.accountId, fromB64(v.vaultKey));
    expect(vault.items().map((i) => i.id).sort()).toEqual(["11111111-2222-4333-8444-555555555555", "future"]);

    expect(merge(v.merge.a, v.merge.b)).toEqual(v.merge.merged);
    for (const n of v.names) {
      expect(platformName(n.item)).toBe(n.platformName);
      expect(isUnnamed(n.item)).toBe(n.isUnnamed);
      expect(variables(n.item)).toEqual(n.variables);
      expect(toDotenv(variables(n.item))).toBe(n.dotenv);
    }
    expect(complete(v.legacy.doc)).toEqual(v.legacy.completed);
    for (const q of v.find.queries) expect(v.find.items.filter((it) => matches(it, q.q.toLowerCase())).map((it) => it.id)).toEqual(q.ids);
    expect(byRecent(v.find.items, v.find.used).map((it) => it.id)).toEqual(v.find.recent);
    for (const d of v.detect) {
      expect(detectKey(d.secret).providers).toEqual(d.providers);
      expect(detectKey(d.secret).prefix).toBe(d.prefix);
    }
  });

  it("open what the Swift core made", async () => {
    const f = JSON.parse(readFileSync(FROM_SWIFT, "utf8")) as {
      accountId: string;
      record: WireRecord & { doc: Doc };
      prf: string;
      keyWrap: Sealed;
      recoveryCode: string;
      recoveryAuth: string;
      recoveryWrap: Sealed;
    };
    const v = JSON.parse(readFileSync(FILE, "utf8")) as Vectors;
    const fromPasskey = await unwrapVaultKey(await passkeyWrappingKey(fromB64(f.prf), f.accountId), f.keyWrap, f.accountId, "passkey");
    expect(toB64(fromPasskey)).toBe(v.vaultKey);
    expect(await recoveryAuth(f.recoveryCode)).toBe(f.recoveryAuth);
    const fromRecovery = await unwrapVaultKey(await recoveryWrappingKey(f.recoveryCode, f.accountId), f.recoveryWrap, f.accountId, "recovery");
    expect(toB64(fromRecovery)).toBe(v.vaultKey);
    const doc = await openJson(await importKey(fromPasskey), f.record, aad(f.accountId, f.record.id, f.record.rev));
    expect(doc).toEqual(f.record.doc);
    expect((doc as Item).title).toBe("从 iPhone 保存");
  });
});
