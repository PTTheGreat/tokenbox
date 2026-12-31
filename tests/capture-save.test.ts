import { describe, expect, it } from "vitest";
import { addHalf, itemFrom, readPaste, replaceKey, type Capture } from "../src/core/capture";

const cap = (p: Partial<Capture>): Capture => ({ secret: "sk-or-v1-new", provider: "openrouter", service: "", env: "", label: "", name: "", url: "https://openrouter.ai/keys", sure: true, parts: [], ...p });

describe("replaceKey", () => {
  const old = { ...itemFrom(cap({ secret: "sk-or-v1-old", url: "https://openrouter.ai/old" }), "Blog", ["Work"]), notes: "keep me", expiresAt: "2026-01-01", archived: true };
  it("swaps the secret and keeps what the key is for", () => {
    const next = replaceKey(old, cap({}), "", ["Personal"]);
    expect(next).toMatchObject({ id: old.id, title: "Blog", secret: "sk-or-v1-new", notes: "keep me", tags: ["Work", "Personal"], url: "https://openrouter.ai/keys", archived: false });
    expect(next.expiresAt).toBeUndefined();
  });
  it("takes a new name when one was typed", () => expect(replaceKey(old, cap({}), " Site ", []).title).toBe("Site"));
  it("replaces the other half too, and leaves unrelated fields", () => {
    const pair = { ...old, fields: [{ id: "1", label: "Access key", value: "AKIAOLD", secret: true }, { id: "2", label: "Region", value: "us-east-1", secret: false }] };
    const next = replaceKey(pair, cap({ parts: [{ label: "Access key", value: "AKIANEW" }] }), "", []);
    expect(next.fields.map((f) => [f.label, f.value])).toEqual([["Access key", "AKIANEW"], ["Region", "us-east-1"]]);
  });
});

describe("addHalf", () => {
  const id = cap({ secret: "AKIAIOSFODNN7EXAMPLE", provider: "aws", label: "Access key" });
  const secret = cap({ secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", provider: "aws", label: "Secret access key", sure: false });
  const cut = (c: Capture) => ({ ...c, secret: c.secret.slice(0, 6) });
  it("makes the secret half the key, whichever was saved first", () => {
    for (const [a, b] of [[id, secret], [secret, id]]) {
      const saved = addHalf(itemFrom(a, "Uploads", ["Work"]), cut(a), b);
      expect(saved.secret).toBe(secret.secret);
      expect(saved.fields.map((f) => [f.label, f.value, f.secret])).toEqual([["Access key", id.secret, true]]);
      expect(saved).toMatchObject({ title: "Uploads", tags: ["Work"] });
    }
  });
});

describe("readPaste", () => {
  it("reads one key", () => expect(readPaste(` sk-ant-api03-${"aB3".repeat(20)}\n`)).toMatchObject({ item: { provider: "anthropic" } }));
  it("reads one NAME=value line", () => expect(readPaste("FIRECRAWL_API_KEY=fc-0123456789abcdef0123456789abcdef")).toMatchObject({ item: { provider: "firecrawl", env: "FIRECRAWL_API_KEY" } }));
  it("reads a .env", () => {
    const read = readPaste("# app\nA_KEY=abcdefgh1234\nB_KEY='zzzzyyyy9876'\nPORT=3000\n") as { env: { name: string }[] };
    expect(read.env.map((l) => l.name)).toEqual(["A_KEY", "B_KEY"]);
  });
  it("reads a key file whole", () => {
    const pem = "-----BEGIN PRIVATE KEY-----\nMIIEvQ\nIBADAN\n-----END PRIVATE KEY-----";
    expect(readPaste(pem)).toMatchObject({ item: { secret: pem } });
    expect(readPaste('{"type":"service_account","private_key":"x"}')).toMatchObject({ item: { provider: "google" } });
  });
  it("leaves ordinary text alone", () => {
    for (const s of ["", "hello there, how are you", "https://example.com/a/very/long/path/that/goes/on", "short"]) expect(readPaste(s)).toBeNull();
  });
});
