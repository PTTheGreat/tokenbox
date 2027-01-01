/** keysquirrel: gives programs in the terminal, coding agents above all, the keys they may use. See docs/agents.md. */
import { spawn } from "node:child_process";
import { constants } from "node:os";
import { basename } from "node:path";
import { createInterface } from "node:readline/promises";
import type { Want } from "../core/computers";
import { agentsHere, setAgents, snippet } from "./agents";
import { note, say, SITE, Stop, t, VERSION, which, windows } from "./common";
import { announce, askFor, connect, leave } from "./connect";
import { empty, fill, usual } from "./env";
import { describe, load, pick, table, usable, type Use } from "./keys";
import { mask } from "./mask";
import { serve } from "./mcp";
import { helper, HELPER } from "./net";
import { file, read } from "./store";

async function list(args: string[]) {
  const keys = await load();
  if (args.includes("--json")) return say(JSON.stringify(describe(keys), null, 2));
  say(keys.length ? table(keys) : t.none(SITE));
}

/** `--use` and `--as` may come before or after the rest, up to `--`. */
function options(args: string[], flags: string[] = []) {
  const uses: Use[] = [];
  const on = new Set<string>();
  let at = 0;
  for (; at < args.length && args[at].startsWith("--") && args[at] !== "--"; at++) {
    const [flag, given] = args[at].split(/=(.*)/s);
    if (flags.includes(flag)) {
      on.add(flag);
      continue;
    }
    if (flag !== "--use" && flag !== "--as") throw new Stop(t.unknown_flag(flag), 2);
    const value = given ?? args[++at];
    if (!value || value === "--" || (flag === "--as" && !uses.length)) throw new Stop(t.usage, 2);
    if (flag === "--use") uses.push({ use: value });
    else uses[uses.length - 1].as = value;
  }
  return { uses, on, rest: args.slice(args[at] === "--" ? at + 1 : at) };
}

/** On Windows, npm and its like are .cmd files, which only its shell can start. Every character that means something to it is escaped. */
function launch(cmd: string, args: string[]): [string, string[]] {
  if (!windows || !/\.cmd$/i.test(which(cmd) ?? cmd)) return [cmd, args];
  const plain = (s: string) => s.replace(/[()\][%!^"`<>&|;, *?]/g, "^$&");
  const quote = (s: string) => plain(`"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`);
  return [process.env.comspec || "cmd.exe", ["/d", "/s", "/c", `"${[plain(cmd), ...args.map(quote)].join(" ")}"`]];
}

/** With these set, the agent itself would switch from the person's subscription to paying by the key. */
const OWN_LOGIN: Record<string, string[]> = { claude: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"], codex: ["CODEX_API_KEY"] };

async function run(args: string[]) {
  const { uses, on, rest } = options(args, ["--show"]);
  const [cmd, ...more] = rest;
  if (!cmd) throw new Stop(t.usage, 2);
  const all = await load();
  const vars: Record<string, string> = {};
  for (const v of uses.length ? pick(all, uses) : all.flatMap(usable)) vars[v.name] ??= v.value;
  const program = basename(cmd).replace(/\.(exe|cmd)$/, "");
  const held = uses.length ? [] : (OWN_LOGIN[program] ?? []).filter((n) => n in vars);
  for (const n of held) delete vars[n];
  if (held.length) note(t.held(program, held.join(", ")));

  // What a person sees in their own terminal is theirs. What's piped on may end up in a conversation or a log.
  const through = [process.stdout, process.stderr].map((s) => !s.isTTY && !on.has("--show"));
  const child = spawn(...launch(cmd, more), { stdio: ["inherit", through[0] ? "pipe" : "inherit", through[1] ? "pipe" : "inherit"], env: { ...process.env, ...vars }, windowsVerbatimArguments: launch(cmd, more)[0] !== cmd });
  child.stdout?.pipe(mask(vars)).pipe(process.stdout);
  child.stderr?.pipe(mask(vars)).pipe(process.stderr);
  // When whoever reads the output has had enough, the program should hear of it.
  for (const s of [process.stdout, process.stderr]) s.on("error", () => child.kill("SIGPIPE"));
  // Ctrl+C reaches the program by itself. It decides what that means, and this waits for it.
  process.on("SIGINT", () => {});
  for (const s of ["SIGTERM", "SIGHUP"] as const) process.on(s, () => child.kill(s));
  process.exitCode = await new Promise<number>((ok, fail) => {
    child.on("error", (e: NodeJS.ErrnoException) => fail(e.code === "ENOENT" ? new Stop(t.not_found(cmd), 127) : e));
    child.on("close", (code, signal) => ok(code ?? 128 + (signal ? constants.signals[signal] : 0)));
  });
}

async function fillIn(args: string[]) {
  const first = args[0] && !args[0].startsWith("--") ? args.slice(0, 1) : [];
  const { uses, on, rest } = options(args.slice(first.length), ["--replace"]);
  const [path, extra] = [...first, ...rest];
  if (!uses.length || extra) throw new Stop(t.usage, 2);
  const done = fill(path ?? usual(process.cwd()), pick(await load(), uses), on.has("--replace"));
  say(t.env_done(done.file, done.names.join(", ")));
  if (done.ignored) say(t.env_ignored);
}

async function ask(args: string[]) {
  const at = args.indexOf("--why");
  const why = at < 0 ? "" : (args[at + 1] ?? "");
  const what = (at < 0 ? args : args.toSpliced(at, 2)).join(" ").trim();
  if (!what) throw new Stop(t.usage, 2);
  const waiting = await askFor({ what, why, who: t.terminal } satisfies Want);
  announce(waiting);
  say(table(await waiting.answered));
}

function agents() {
  const { done, failed } = setAgents(true);
  if (done.length) say(t.agents_done(done.join(t.comma)));
  say(failed.length ? t.agents_failed(failed.join(t.comma)) : t.agents_other);
  say(snippet());
}

async function first() {
  const waiting = await connect();
  announce(waiting);
  const keys = await waiting.answered;
  say(t.connected(keys.length));
  say(t.stored(file()));
  const here = agentsHere();
  if (!here.length || !process.stdin.isTTY) return say(t.agents_later);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const no = /^n/i.test((await rl.question(`\n${t.agents_ask(here.join(t.comma))}`)).trim());
  rl.close();
  if (no) return say(t.agents_later);
  const { done, failed } = setAgents(true);
  if (done.length) say(t.agents_done(done.join(t.comma)));
  if (failed.length) say(`${t.agents_failed(failed.join(t.comma))}\n${snippet()}`);
}

async function disconnect() {
  const kept = read(SITE);
  setAgents(false);
  if (!kept) throw new Stop(t.not_connected);
  empty(kept);
  say((await leave(kept)) ? t.disconnected : t.disconnected_here(SITE));
}

async function main([cmd = "help", ...args]: string[]) {
  switch (cmd) {
    case HELPER:
      return helper();
    case "connect":
      return first();
    case "list":
      return list(args);
    case "run":
      return run(args);
    case "fill":
      return fillIn(args);
    case "ask":
      return ask(args);
    case "agents":
      return agents();
    case "mcp":
      return serve();
    case "disconnect":
      return disconnect();
    case "--version":
    case "-v":
      return say(VERSION);
    case "help":
    case "--help":
    case "-h":
      return say(t.help(SITE));
  }
  throw new Stop(`${t.unknown(cmd)}\n\n${t.help(SITE)}`, 2);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  note(e instanceof Stop ? e.message : String(e));
  process.exitCode = e instanceof Stop ? e.code : 1;
});
