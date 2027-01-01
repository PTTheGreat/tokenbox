/**
 * KeySquirrel for agents, over the Model Context Protocol. An agent starts this by itself and keeps it running. It
 * isn't one of the agent's own commands, so a sandbox around those doesn't keep it from a browser or the network.
 *
 * It speaks the protocol of 2026-07-28, and the handshake of the versions before it. No tool ever returns a key's value:
 * keys go to the programs that use them, and not through the conversation.
 */
import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import type { SharedKey, Want } from "../core/computers";
import { SECOND, SITE, Stop, VERSION, which } from "./common";
import { askFor, type Waiting } from "./connect";
import { fill } from "./env";
import { describe, load, pick, search } from "./keys";
import { read } from "./store";

const NEW = "2026-07-28";
const OLD = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const info = { name: "keysquirrel", title: "KeySquirrel", version: VERSION };

/** An agent started from the Dock can have a PATH without this tool in it. */
const me = () => (which("keysquirrel") ? "keysquirrel" : [process.execPath, process.argv[1]].map((s) => JSON.stringify(s)).join(" "));

const INSTRUCTIONS = `KeySquirrel holds the API keys and tokens this person saved. Whenever a command, script, test or config needs one, call list_keys instead of asking them to paste it. If it isn't there, call request_key: their browser opens and they allow it with a touch. Then run the command with it: keysquirrel run --use "<purpose>" -- <command>. If the project reads a .env file, call fill_env_file. Never print, log or commit a key's value.`;

const howTo = () => `To use a key, either:
- Run a command with it: ${me()} run --use "<purpose>" -- <command>
  The key is in that command's environment under its variable name. Repeat --use for more keys. Add --as NAME after a --use if the code expects another name.
  Your own shell doesn't have the variable. To use it on the command line, let an inner shell expand it: ${me()} run --use "<purpose>" -- sh -c 'curl -H "Authorization: Bearer $OPENAI_API_KEY" https://...'
- Call fill_env_file when the project loads its keys from a .env file, or when the person will start it themselves.
- For an MCP server's config, use "${me().replaceAll('"', "'")}" as its command, with ["run", "--use", "<purpose>", "--", "<command>", ...], instead of writing the key there.
Output of run has keys replaced by [VARIABLE_NAME]. Choose by purpose. If several fit, ask the person which one.`;

const KEY = { type: "string", description: "Which key: its purpose as list_keys gives it, or its last four characters." };
const TOOLS = [
  {
    name: "list_keys",
    title: "List keys",
    description: "Lists the API keys and tokens the person allows on this computer, with purpose, platform, tags, variable names and last four characters, and says how to use them. Never returns a key's value.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "request_key",
    title: "Ask for a key",
    description: "Asks the person for a key that list_keys doesn't have. Opens KeySquirrel in their browser, where they choose one or save a new one, and waits for up to 45 seconds. If they haven't answered by then, call it again with the same arguments to go on waiting.",
    inputSchema: {
      type: "object",
      properties: {
        what: { type: "string", description: 'The platform or variable name, such as "Firecrawl" or "OPENAI_API_KEY".' },
        why: { type: "string", description: "What it's for, in one short sentence in the person's language. They see it." },
      },
      required: ["what", "why"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "fill_env_file",
    title: "Fill a .env file",
    description: "Writes keys into a project's .env file without showing them to you. Keeps the file out of Git, and updates it when a key is replaced in KeySquirrel. Other lines stay as they are.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "Absolute path of the file, such as /path/to/project/.env or .env.local or .dev.vars." },
        keys: {
          type: "array",
          minItems: 1,
          items: { type: "object", properties: { key: KEY, variable: { type: "string", description: "The name the code reads, if it isn't the key's usual one." } }, required: ["key"], additionalProperties: false },
        },
      },
      required: ["file", "keys"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const KNOWN: [RegExp, string][] = [[/claude.?code/i, "Claude Code"], [/codex/i, "Codex"], [/cursor/i, "Cursor"], [/^claude/i, "Claude"], [/windsurf/i, "Windsurf"], [/gemini/i, "Gemini"], [/visual studio code|vscode/i, "VS Code"]];
let who = "";
const meet = (client: unknown) => {
  const name = (client as { name?: unknown } | undefined)?.name;
  if (typeof name === "string") who = KNOWN.find(([re]) => re.test(name))?.[1] ?? name;
};

// ---------- the tools ----------

/** One question at a time is open in the person's browser. Asking the same again goes on waiting for it. */
let asked: { what: string; before: Set<string>; waiting: Waiting } | null = null;

async function listKeys(): Promise<string> {
  if (!read(SITE)) return "This computer isn't connected to KeySquirrel yet, so there are no keys here. Call request_key for the one you need: the person connects this computer and allows that key in one step.";
  const keys = await load();
  return keys.length ? `${JSON.stringify(describe(keys), null, 1)}\n\n${howTo()}` : "The person hasn't allowed any keys on this computer. Call request_key for the one you need.";
}

async function requestKey(what: string, why: string): Promise<string> {
  const given = (keys: SharedKey[], among: SharedKey[]) => `Allowed:\n${JSON.stringify(describe(keys, among), null, 1)}\n\n${howTo()}`;
  if (asked?.what !== what) {
    const keys = read(SITE) ? await load().catch(() => []) : [];
    const there = search(keys, what);
    if (there.length) return `No need to ask, this is already allowed here. ${given(there, keys)}`;
    asked = { what, before: new Set(keys.map((k) => k.id)), waiting: await askFor({ what, why, who } satisfies Want) };
    process.stderr.write(`${asked.waiting.url}\n`);
  }
  const { before, waiting } = asked;
  let timer: NodeJS.Timeout;
  const pause = new Promise<null>((ok) => (timer = setTimeout(() => ok(null), 45 * SECOND)));
  let keys: SharedKey[] | null;
  try {
    keys = await Promise.race([waiting.answered, pause]).finally(() => clearTimeout(timer));
  } catch (e) {
    asked = null;
    throw e;
  }
  if (!keys) return `The person hasn't answered yet. KeySquirrel is open in their browser. If no browser opened, they can open this address on this computer: ${waiting.url}\nTell them you're waiting, then call request_key again with the same arguments.`;
  asked = null;
  const fresh = keys.filter((k) => !before.has(k.id));
  return given(fresh.length ? fresh : keys, keys);
}

async function fillFile(file: string, keys: { key: string; variable?: string }[]): Promise<string> {
  if (!isAbsolute(file)) throw new Stop("Give the file's absolute path.");
  const done = fill(file, pick(await load(), keys.map((k) => ({ use: k.key, as: k.variable }))));
  const open = done.names.filter((n) => /^(NEXT_PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC|PUBLIC|GATSBY)_/.test(n));
  return [
    `Wrote ${done.names.join(", ")} to ${done.file}. Don't read the values back.`,
    done.ignored && "Added the file to .gitignore.",
    open.length && `Careful: ${open.join(", ")} will be visible to everyone who opens the website, because of its name. Only do this with keys that are meant to be public, and call it from the server otherwise. Tell the person.`,
  ].filter(Boolean).join("\n");
}

async function call(name: unknown, args: Record<string, unknown>): Promise<string> {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (name === "list_keys") return listKeys();
  if (name === "request_key") {
    if (!text(args.what)) throw new Stop('Say which key is needed, in "what".');
    return requestKey(text(args.what), text(args.why));
  }
  if (name === "fill_env_file") {
    const keys = (Array.isArray(args.keys) ? args.keys : []).map((k: Record<string, unknown>) => ({ key: text(k?.key), variable: text(k?.variable) || undefined }));
    if (!text(args.file) || !keys.length || keys.some((k) => !k.key)) throw new Stop('Give "file", and at least one {"key": …} in "keys".');
    return fillFile(text(args.file), keys);
  }
  throw new RpcError(-32602, `Unknown tool: ${String(name)}`);
}

// ---------- the protocol ----------

class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
  }
}

interface Message {
  id?: string | number;
  method?: string;
  params?: Record<string, unknown> & { _meta?: Record<string, unknown> };
}

async function answer({ method, params = {} }: Message): Promise<object> {
  const meta = params._meta ?? {};
  const version = meta["io.modelcontextprotocol/protocolVersion"];
  const capabilities = { tools: {} };
  if (method === "initialize") {
    meet(params.clientInfo);
    return { protocolVersion: OLD.includes(String(params.protocolVersion)) ? params.protocolVersion : OLD[0], capabilities, serverInfo: info, instructions: INSTRUCTIONS };
  }
  if (version !== undefined) {
    meet(meta["io.modelcontextprotocol/clientInfo"]);
    if (version !== NEW && !OLD.includes(String(version))) throw new RpcError(-32022, "Unsupported protocol version", { supported: [NEW, ...OLD], requested: version });
  }
  const cached = { resultType: "complete", ttlMs: 3_600_000, cacheScope: "private" };
  switch (method) {
    case "server/discover":
      return { ...cached, supportedVersions: [NEW, ...OLD], capabilities, _meta: { "io.modelcontextprotocol/serverInfo": info }, instructions: INSTRUCTIONS };
    case "ping":
      return {};
    case "tools/list":
      return { ...cached, tools: TOOLS };
    case "tools/call": {
      const done = (text: string, isError = false) => ({ resultType: "complete", content: [{ type: "text", text }], isError });
      try {
        return done(await call(params.name, (params.arguments ?? {}) as Record<string, unknown>));
      } catch (e) {
        if (e instanceof RpcError) throw e;
        return done(e instanceof Stop ? e.message : `Something went wrong: ${String(e)}`, true);
      }
    }
  }
  throw new RpcError(-32601, `Unknown method: ${String(method)}`);
}

export async function serve() {
  const send = (m: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  const cancelled = new Set<unknown>();
  // A new session is a good moment to bring .env files up to date.
  if (read(SITE)) void load().catch(() => {});
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let m: Message;
    try {
      m = JSON.parse(line) as Message;
    } catch {
      send({ id: null, error: { code: -32700, message: "Parse error" } });
      continue;
    }
    if (m.method === "notifications/cancelled") cancelled.add(m.params?.requestId);
    if (m.id === undefined || !m.method) continue;
    // Not one after the other: a question to the person can take a while.
    void answer(m)
      .then((result) => ({ result }), (e: RpcError) => ({ error: { code: e.code ?? -32603, message: e.message, data: e.data } }))
      .then((r) => cancelled.delete(m.id) || send({ id: m.id, ...r }));
  }
  process.exit(0);
}
