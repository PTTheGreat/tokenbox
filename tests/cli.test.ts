/** The terminal tool's own parts. tests/e2e-agents.mjs runs the whole of it. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mask } from "../src/cli/mask";

const KEY = "made-up-key-0123456789";

describe("hiding keys in what a program prints", () => {
  const through = async (chunks: (string | Buffer)[], vars: Record<string, string> = { SOME_KEY: KEY }) => {
    const m = mask(vars);
    for (const c of chunks) m.write(c);
    m.end();
    return Buffer.concat(await m.toArray()) as Buffer;
  };

  it("finds them wherever the output happens to be cut", async () => {
    const text = `a ${KEY} b ${KEY}${KEY} made-up-`;
    for (let i = 0; i <= text.length; i++) expect(String(await through([text.slice(0, i), text.slice(i)]))).toBe("a [SOME_KEY] b [SOME_KEY][SOME_KEY] made-up-");
    expect(String(await through([...text]))).toBe("a [SOME_KEY] b [SOME_KEY][SOME_KEY] made-up-");
  });

  it("leaves everything else as it is, byte by byte", async () => {
    const bytes = Buffer.from(Array.from({ length: 1024 }, (_, i) => (i * 7) % 256));
    expect(await through([bytes.subarray(0, 300), bytes.subarray(300)])).toEqual(bytes);
    expect(String(await through(["密钥", "🐿️"]))).toBe("密钥🐿️");
  });

  it("takes the longer of two that start the same, and no short values", async () => {
    expect(String(await through([`${KEY}-more ${KEY} 3000`], { SHORT: KEY, LONG: `${KEY}-more`, PORT: "3000" }))).toBe("[LONG] [SHORT] 3000");
  });
});

describe("the agents' settings", () => {
  let home: string;
  let set: typeof import("../src/cli/agents");
  const [cursor, codex] = [() => join(home, ".cursor/mcp.json"), () => join(home, ".codex/config.toml")];
  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), "keysquirrel-cli-"));
    vi.stubEnv("HOME", home);
    vi.stubEnv("PATH", "");
    vi.stubEnv("CODEX_HOME", "");
    vi.resetModules();
    set = await import("../src/cli/agents");
    mkdirSync(join(home, ".cursor"));
    mkdirSync(join(home, ".codex"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true });
  });

  it("leaves everything else in them alone", () => {
    const before = '# mine\nmodel = "x"\n\n[mcp_servers.other]\nargs = [\n  "a",\n]\n\n[tools]\nweb = true\n';
    writeFileSync(codex(), before);
    expect(set.setAgents(true)).toEqual({ done: ["Codex", "Cursor"], failed: [] });
    set.setAgents(true);
    const now = readFileSync(codex(), "utf8");
    expect(now.startsWith(before)).toBe(true);
    expect(now.slice(before.length)).toMatch(/^\n\[mcp_servers\.keysquirrel\]\ncommand = "[^"]+"\nargs = \["[^"]+","mcp"\]\n$/);
    writeFileSync(codex(), `${now}\n[after]\na = 1\n`);
    set.setAgents(false);
    expect(readFileSync(codex(), "utf8")).toBe(`${before}\n[after]\na = 1\n`);
    expect(JSON.parse(readFileSync(cursor(), "utf8"))).toEqual({ mcpServers: {} });
  });

  it("doesn't touch a file it can't read", () => {
    const odd = '{\n  // with a comment\n  "mcpServers": {}\n}\n';
    writeFileSync(cursor(), odd);
    expect(set.setAgents(true)).toEqual({ done: ["Codex"], failed: ["Cursor"] });
    expect(readFileSync(cursor(), "utf8")).toBe(odd);
  });
});
